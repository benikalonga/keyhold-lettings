import {
  REPAIR_PRIORITIES,
  allocateOldestFirst,
  checkIncrease,
  completeRepairSchema,
  dueDate,
  increaseSchema,
  lateFee,
  moveOutSchema,
  receiveSchema,
  rentRunSchema,
  repairSchema,
  settleDeposit,
  startTenancySchema,
} from '@keyhold/shared';
import { randomUUID } from 'node:crypto';
import type { Conn } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const addMonths = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCMonth(t.getUTCMonth() + n);
  return addDays(t.toISOString().slice(0, 10), -1);
};

function requireRole(ctx: RequestContext, role: string): void {
  if (!ctx.roles.includes(role)) throw new DomainError(`Requires role ${role}`, 'FORBIDDEN');
}
function requireScope(ctx: RequestContext, portfolio: string): void {
  if (!ctx.scopes.includes(portfolio)) throw new DomainError(`Device is not scoped to ${portfolio}`, 'FORBIDDEN');
}

async function lockTenancy(conn: Conn, id: string, ctx: RequestContext) {
  const [t] = await conn.query('SELECT * FROM tenancies WHERE id = ? FOR UPDATE', [id]);
  if (!t) throw new NotFoundError('Tenancy');
  requireScope(ctx, t.portfolio);
  return t;
}

async function tenancyChange(conn: Conn, id: string): Promise<Change> {
  const [t] = await conn.query('SELECT * FROM tenancies WHERE id = ?', [id]);
  const charges = await conn.query('SELECT id, kind, period, due, amount, paid FROM charges WHERE tenancy_id = ? ORDER BY due', [id]);
  return {
    entity: 'tenancy', id, scope: t.portfolio,
    data: {
      id, unit: t.unit, tenantCode: t.tenant_code, startDate: t.start_date, endDate: t.end_date, rent: Number(t.rent), rentChangedOn: t.rent_changed_on,
      deposit: Number(t.deposit), dueDay: t.due_day, credit: Number(t.credit), status: t.status,
      charges: charges.map((c: Record<string, unknown>) => ({ id: c.id, kind: c.kind, period: c.period, due: c.due, amount: Number(c.amount), paid: Number(c.paid) })),
    },
  };
}

/** Apply a tenancy's credit (overpayments) to its outstanding charges. */
async function applyCredit(conn: Conn, tenancyId: string): Promise<void> {
  const [t] = await conn.query('SELECT credit FROM tenancies WHERE id = ?', [tenancyId]);
  if (Number(t.credit) <= 0) return;
  const open = await conn.query('SELECT id, due, amount - paid AS outstanding FROM charges WHERE tenancy_id = ? AND paid < amount', [tenancyId]);
  const { applied, credit } = allocateOldestFirst(open.map((c: Record<string, unknown>) => ({ id: String(c.id), due: String(c.due), outstanding: Number(c.outstanding) })), Number(t.credit));
  for (const a of applied) await conn.query('UPDATE charges SET paid = paid + ? WHERE id = ?', [a.amount, a.id]);
  await conn.query('UPDATE tenancies SET credit = ? WHERE id = ?', [credit, tenancyId]);
}

export const lettingCommands: CommandRegistry = {
  'tenancy.start': async (conn, raw, ctx) => {
    const d = startTenancySchema.parse(raw);
    requireRole(ctx, 'AGENT');
    const [u] = await conn.query('SELECT * FROM units WHERE code = ? FOR UPDATE', [d.unit]);
    if (!u) throw new NotFoundError(`Unit ${d.unit}`);
    requireScope(ctx, u.portfolio);
    const end = addMonths(d.startDate, d.months);
    const [overlap] = await conn.query("SELECT id FROM tenancies WHERE unit = ? AND status = 'ACTIVE' AND start_date <= ? AND end_date >= ?", [d.unit, end, d.startDate]);
    invariant(!overlap, `${d.unit} is already let for part of that period`);
    await conn.query(
      'INSERT INTO tenancies (id, unit, portfolio, tenant_code, start_date, end_date, rent, rent_changed_on, deposit, due_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [d.id, d.unit, u.portfolio, d.tenantCode, d.startDate, end, d.rent, d.startDate, d.deposit, d.dueDay],
    );
    return [await tenancyChange(conn, d.id)];
  },

  /** Monthly rent run (idempotent) plus late fees on earlier rent still unpaid after the grace period. */
  'rent.run': async (conn, raw, ctx) => {
    const d = rentRunSchema.parse(raw);
    requireRole(ctx, 'AGENT');
    if (!ctx.scopes.length) return [];
    const tenancies = await conn.query("SELECT * FROM tenancies WHERE portfolio IN (?) AND status = 'ACTIVE' AND DATE_FORMAT(start_date, '%Y-%m') <= ? AND DATE_FORMAT(end_date, '%Y-%m') >= ? FOR UPDATE", [ctx.scopes, d.month, d.month]);
    const changes: Change[] = [];
    for (const t of tenancies) {
      await conn.query("INSERT IGNORE INTO charges (id, tenancy_id, kind, period, due, amount) VALUES (?, ?, 'RENT', ?, ?, ?)", [randomUUID(), t.id, d.month, dueDate(d.month, t.due_day), t.rent]);
      const late = await conn.query("SELECT period, due, amount - paid AS overdue FROM charges WHERE tenancy_id = ? AND kind = 'RENT' AND paid < amount AND due < ?", [t.id, today()]);
      for (const c of late) {
        const fee = lateFee(Number(c.overdue), Math.floor((Date.parse(today()) - Date.parse(c.due)) / 86_400_000));
        if (fee > 0) await conn.query("INSERT IGNORE INTO charges (id, tenancy_id, kind, period, due, amount) VALUES (?, ?, 'LATE_FEE', ?, ?, ?)", [randomUUID(), t.id, c.period, today(), fee]);
      }
      await applyCredit(conn, t.id);
      changes.push(await tenancyChange(conn, t.id));
    }
    return changes;
  },

  'payment.receive': async (conn, raw, ctx) => {
    const d = receiveSchema.parse(raw);
    requireRole(ctx, 'AGENT');
    const t = await lockTenancy(conn, d.tenancyId, ctx);
    invariant(d.receivedOn <= today(), 'Payment date is in the future');
    const open = await conn.query('SELECT id, due, amount - paid AS outstanding FROM charges WHERE tenancy_id = ? AND paid < amount FOR UPDATE', [t.id]);
    const { applied, credit } = allocateOldestFirst(open.map((c: Record<string, unknown>) => ({ id: String(c.id), due: String(c.due), outstanding: Number(c.outstanding) })), d.amount);
    for (const a of applied) await conn.query('UPDATE charges SET paid = paid + ? WHERE id = ?', [a.amount, a.id]);
    await conn.query('UPDATE tenancies SET credit = credit + ? WHERE id = ?', [credit, t.id]);
    await conn.query('INSERT INTO rent_payments (id, tenancy_id, amount, received_on, allocation) VALUES (?, ?, ?, ?, ?)', [d.id, t.id, d.amount, d.receivedOn, JSON.stringify({ applied, credit })]);
    return [await tenancyChange(conn, t.id)];
  },

  'rent.increase': async (conn, raw, ctx) => {
    const d = increaseSchema.parse(raw);
    requireRole(ctx, 'MANAGER');
    const t = await lockTenancy(conn, d.tenancyId, ctx);
    invariant(t.status === 'ACTIVE', 'Tenancy has ended');
    invariant(d.effective > today(), 'Increases need notice: the effective date must be in the future');
    const problem = checkIncrease(Number(t.rent), d.newRent, t.rent_changed_on, d.effective);
    if (problem) throw new DomainError(problem);
    await conn.query('UPDATE tenancies SET rent = ?, rent_changed_on = ? WHERE id = ?', [d.newRent, d.effective, t.id]);
    return [await tenancyChange(conn, t.id)];
  },

  'repair.log': async (conn, raw, ctx) => {
    const d = repairSchema.parse(raw);
    const [u] = await conn.query('SELECT portfolio FROM units WHERE code = ?', [d.unit]);
    if (!u) throw new NotFoundError(`Unit ${d.unit}`);
    requireScope(ctx, u.portfolio);
    const target = addDays(today(), REPAIR_PRIORITIES[d.priority]);
    await conn.query('INSERT INTO repairs (id, unit, portfolio, category, priority, summary, target_date) VALUES (?, ?, ?, ?, ?, ?, ?)', [d.id, d.unit, u.portfolio, d.category, d.priority, d.summary, target]);
    return [{ entity: 'repair', id: d.id, scope: u.portfolio, data: { ...d, targetDate: target, status: 'OPEN', contractor: null, cost: null, tenantCaused: false } }];
  },

  'repair.complete': async (conn, raw, ctx) => {
    const d = completeRepairSchema.parse(raw);
    const [r] = await conn.query('SELECT * FROM repairs WHERE id = ? FOR UPDATE', [d.repairId]);
    if (!r) throw new NotFoundError('Repair');
    requireScope(ctx, r.portfolio);
    invariant(r.status === 'OPEN', 'Repair is already done');
    await conn.query("UPDATE repairs SET status = 'DONE', contractor = ?, cost = ?, tenant_caused = ? WHERE id = ?", [d.contractor, d.cost, d.tenantCaused ? 1 : 0, d.repairId]);
    const changes: Change[] = [{ entity: 'repair', id: r.id, scope: r.portfolio, data: { id: r.id, unit: r.unit, category: r.category, priority: r.priority, summary: r.summary, targetDate: r.target_date, status: 'DONE', contractor: d.contractor, cost: d.cost, tenantCaused: d.tenantCaused } }];
    if (d.tenantCaused && d.cost > 0) {
      const [t] = await conn.query("SELECT id FROM tenancies WHERE unit = ? AND status = 'ACTIVE' FOR UPDATE", [r.unit]);
      invariant(t, 'No active tenancy to recharge the repair to');
      await conn.query("INSERT INTO charges (id, tenancy_id, kind, period, due, amount) VALUES (?, ?, 'REPAIR', ?, ?, ?)", [randomUUID(), t.id, `R${r.id.slice(0, 6)}`, addDays(today(), 14), d.cost]);
      await applyCredit(conn, t.id);
      changes.push(await tenancyChange(conn, t.id));
    }
    return changes;
  },

  'moveout.settle': async (conn, raw, ctx) => {
    const d = moveOutSchema.parse(raw);
    requireRole(ctx, 'MANAGER');
    const t = await lockTenancy(conn, d.tenancyId, ctx);
    invariant(t.status === 'ACTIVE', 'Tenancy has already ended');
    invariant(d.endDate >= t.start_date, 'End date is before the tenancy started');
    const open = await conn.query('SELECT id, due, amount - paid AS outstanding FROM charges WHERE tenancy_id = ? AND paid < amount FOR UPDATE', [t.id]);
    const owed = open.reduce((s: number, c: { outstanding: number }) => s + Number(c.outstanding), 0);
    const arrears = d.deductions.filter((x) => x.kind === 'RENT_ARREARS').reduce((s, x) => s + x.amount, 0);
    invariant(arrears <= owed, `Arrears deduction exceeds what is owed (${owed})`);
    const result = settleDeposit(Number(t.deposit), d.deductions.map((x) => x.amount));
    // Arrears taken from the deposit settle the oldest charges.
    const covered = Math.min(arrears, Number(t.deposit));
    const { applied } = allocateOldestFirst(open.map((c: Record<string, unknown>) => ({ id: String(c.id), due: String(c.due), outstanding: Number(c.outstanding) })), covered);
    for (const a of applied) await conn.query('UPDATE charges SET paid = paid + ? WHERE id = ?', [a.amount, a.id]);
    await conn.query('INSERT INTO deposit_settlements (tenancy_id, deductions, refund, shortfall, settled_by) VALUES (?, ?, ?, ?, ?)', [t.id, JSON.stringify(d.deductions), result.refund, result.shortfall, ctx.actorId]);
    await conn.query("UPDATE tenancies SET status = 'ENDED', end_date = ? WHERE id = ?", [d.endDate, t.id]);
    const change = await tenancyChange(conn, t.id);
    change.data.settlement = { ...result, items: d.deductions };
    return [change];
  },
};

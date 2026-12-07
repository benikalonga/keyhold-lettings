import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { REPAIR_PRIORITIES, formatMinor, toMinor, type RepairPriority } from '@keyhold/shared';
import { Card, Empty, Field, PendingTag, Tag } from '../components/ui';
import { db, type Repair } from '../db/local';
import { queue, today } from '../sync/queue';

const CATEGORIES = ['PLUMBING', 'ELECTRICAL', 'HEATING', 'STRUCTURE', 'APPLIANCE', 'OTHER'] as const;

export function Repairs() {
  const units = useLiveQuery(() => db.units.toArray(), [], []);
  const repairs = useLiveQuery(() => db.repairs.toArray(), [], []);
  const [f, setF] = useState({ unit: '', category: 'PLUMBING' as (typeof CATEGORIES)[number], priority: 'ROUTINE' as RepairPriority, summary: '' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const id = crypto.randomUUID();
    const target = new Date(Date.now() + REPAIR_PRIORITIES[f.priority] * 86_400_000).toISOString().slice(0, 10);
    await queue('repair', 'log', { id, ...f }, { table: 'repairs', row: { id, ...f, targetDate: target, status: 'OPEN', contractor: null, cost: null, tenantCaused: false } });
    setF({ ...f, summary: '' });
  };
  const open = repairs.filter((r) => r.status === 'OPEN').sort((a, b) => a.targetDate.localeCompare(b.targetDate));
  return (
    <>
      <Card title="Open repairs">
        {open.length === 0 ? <Empty>No open repairs.</Empty> : <ul className="list">{open.map((r) => <RepairRow key={r.id} r={r} />)}</ul>}
      </Card>
      <Card title="Report a repair">
        <form className="form" onSubmit={submit}>
          <div className="form-row">
            <Field label="Unit"><select value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} required><option value="">Choose…</option>{units.map((u) => <option key={u.id}>{u.id}</option>)}</select></Field>
            <Field label="Category"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as typeof f.category })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Priority" hint={`Target: ${REPAIR_PRIORITIES[f.priority]} day(s)`}><select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as RepairPriority })}>{Object.keys(REPAIR_PRIORITIES).map((p) => <option key={p}>{p}</option>)}</select></Field>
          </div>
          <Field label="Summary"><input value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} minLength={3} maxLength={160} required /></Field>
          <button className="primary">Log repair</button>
        </form>
      </Card>
    </>
  );
}

function RepairRow({ r }: { r: Repair }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ contractor: '', cost: '', tenantCaused: false });
  const late = r.targetDate < today();
  return (
    <li style={{ display: 'block' }}>
      <div className="spread">
        <div><strong>{r.unit}</strong> · {r.category.toLowerCase()} · {r.summary} <PendingTag pending={r._pending} /><p className="muted">target {r.targetDate}</p></div>
        <div className="row"><Tag tone={r.priority === 'EMERGENCY' || late ? 'danger' : r.priority === 'URGENT' ? 'warn' : undefined}>{late ? 'overdue' : r.priority.toLowerCase()}</Tag><button className="small" onClick={() => setOpen(!open)}>Complete</button></div>
      </div>
      {open && (
        <form className="form" style={{ marginTop: '0.5rem' }} onSubmit={(e) => { e.preventDefault(); void queue('repair', 'complete', { repairId: r.id, contractor: f.contractor, cost: toMinor(f.cost || '0', 'USD'), tenantCaused: f.tenantCaused }); }}>
          <div className="form-row">
            <Field label="Contractor code"><input value={f.contractor} onChange={(e) => setF({ ...f, contractor: e.target.value.toUpperCase() })} placeholder="CONTRACTOR_01" required /></Field>
            <Field label="Cost"><input inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={f.tenantCaused} onChange={(e) => setF({ ...f, tenantCaused: e.target.checked })} /> Caused by the tenant: recharge {f.cost ? formatMinor(toMinor(f.cost, 'USD'), 'USD') : ''} to their account</label>
          <button className="primary">Mark done</button>
        </form>
      )}
    </li>
  );
}

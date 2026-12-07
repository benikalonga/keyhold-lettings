import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { DEPOSIT_CAP_MONTHS, depositCap, formatMinor, toMinor } from '@keyhold/shared';
import { Card, Field, PendingTag } from '../components/ui';
import { arrearsOf, db } from '../db/local';
import { queue, today } from '../sync/queue';

const money = (n: number) => formatMinor(n, 'USD');

export function Board() {
  const units = useLiveQuery(() => db.units.toArray(), [], []);
  const tenancies = useLiveQuery(() => db.tenancies.where('status').equals('ACTIVE').toArray(), [], []);
  const [selected, setSelected] = useState<string | null>(null);
  const now = today();
  return (
    <>
      <div className="page-head"><div><h1>Occupancy</h1><p>Tap a vacant unit to let it. Units in arrears are outlined in red.</p></div></div>
      <div className="units">
        {units.map((u) => {
          const t = tenancies.find((x) => x.unit === u.id);
          const arrears = t ? arrearsOf(t, now) : 0;
          const state = !t ? 'VACANT' : arrears > 0 ? 'ARREARS' : 'LET';
          return (
            <button key={u.id} className={`unit ${state}`} onClick={() => !t && setSelected(u.id)} style={{ textAlign: 'left' }}>
              <strong>{u.id}</strong>
              <span className="muted">{u.bedrooms} bed · {money(t?.rent ?? u.askingRent)}</span>
              {t ? <span>{t.tenantCode} · to {t.endDate} <PendingTag pending={t._pending} /></span> : <span className="muted">vacant</span>}
              {arrears > 0 && <span className="error">{money(arrears)} arrears</span>}
            </button>
          );
        })}
      </div>
      {selected && <StartTenancy unit={selected} asking={units.find((u) => u.id === selected)?.askingRent ?? 0} done={() => setSelected(null)} />}
    </>
  );
}

function StartTenancy({ unit, asking, done }: { unit: string; asking: number; done: () => void }) {
  const [f, setF] = useState({ tenant: '', start: today(), months: '12', rent: (asking / 100).toFixed(2), deposit: ((asking * 1.5) / 100).toFixed(2), dueDay: '1' });
  const rent = Number(f.rent) * 100;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const id = crypto.randomUUID();
    const data = { id, unit, tenantCode: f.tenant, startDate: f.start, months: Number(f.months), rent: toMinor(f.rent, 'USD'), deposit: toMinor(f.deposit, 'USD'), dueDay: Number(f.dueDay) };
    const end = new Date(`${f.start}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + data.months);
    end.setUTCDate(end.getUTCDate() - 1);
    await queue('tenancy', 'start', data, { table: 'tenancies', row: { ...data, endDate: end.toISOString().slice(0, 10), rentChangedOn: f.start, credit: 0, status: 'ACTIVE', charges: [] } });
    done();
  };
  return (
    <Card title={`Let ${unit}`} actions={<button className="ghost" onClick={done}>Cancel</button>}>
      <form className="form" onSubmit={submit}>
        <div className="form-row">
          <Field label="Tenant code"><input value={f.tenant} onChange={(e) => setF({ ...f, tenant: e.target.value.toUpperCase() })} placeholder="TENANT_0042" required /></Field>
          <Field label="Start"><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="Term (months)"><input type="number" min={1} max={60} value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="Monthly rent"><input inputMode="decimal" value={f.rent} onChange={(e) => setF({ ...f, rent: e.target.value })} /></Field>
          <Field label="Deposit" hint={`Cap: ${DEPOSIT_CAP_MONTHS} months = ${money(depositCap(Math.round(rent)))}`}><input inputMode="decimal" value={f.deposit} onChange={(e) => setF({ ...f, deposit: e.target.value })} /></Field>
          <Field label="Rent due day"><input type="number" min={1} max={31} value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: e.target.value })} /></Field>
        </div>
        <button className="primary">Start tenancy</button>
      </form>
    </Card>
  );
}

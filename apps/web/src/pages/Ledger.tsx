import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { INCREASE_CAP_BPS, checkIncrease, formatMinor, toMinor } from '@keyhold/shared';
import { Card, Empty, Field, Tag } from '../components/ui';
import { arrearsOf, db } from '../db/local';
import { useScope } from '../hooks/useScope';
import { queue, today } from '../sync/queue';

const money = (n: number) => formatMinor(n, 'USD');

export function Ledger() {
  const { hasRole } = useScope();
  const tenancies = useLiveQuery(() => db.tenancies.where('status').equals('ACTIVE').toArray(), [], []);
  const [id, setId] = useState('');
  const t = tenancies.find((x) => x.id === id) ?? tenancies[0];
  const [month, setMonth] = useState(today().slice(0, 7));
  const [pay, setPay] = useState({ amount: '', on: today() });
  const [inc, setInc] = useState({ rent: '', effective: '' });
  if (!t) return <Card><Empty>No active tenancies.</Empty></Card>;
  const receive = async (e: FormEvent) => { e.preventDefault(); await queue('payment', 'receive', { id: crypto.randomUUID(), tenancyId: t.id, amount: toMinor(pay.amount, 'USD'), receivedOn: pay.on }); setPay({ ...pay, amount: '' }); };
  const incProblem = inc.rent && inc.effective ? checkIncrease(t.rent, Math.round(Number(inc.rent) * 100), t.rentChangedOn, inc.effective) : null;
  return (
    <>
      <div className="page-head">
        <select value={t.id} onChange={(e) => setId(e.target.value)} style={{ width: 'auto' }}>{tenancies.map((x) => <option key={x.id} value={x.id}>{x.unit} · {x.tenantCode}</option>)}</select>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void queue('rent', 'run', { month }); }}>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }} />
          <button className="primary">Run rent for {month}</button>
        </form>
      </div>
      <Card title={`${t.unit} · ${money(t.rent)}/month · deposit ${money(t.deposit)}`} actions={arrearsOf(t, today()) > 0 ? <Tag tone="danger">{money(arrearsOf(t, today()))} arrears</Tag> : <Tag tone="ok">up to date</Tag>}>
        {t.charges.length === 0 ? <Empty>No charges yet: run the rent for a month.</Empty> : (
          <table>
            <thead><tr><th>Due</th><th>Charge</th><th className="num">Amount</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
            <tbody>{t.charges.map((c) => <tr key={c.id}><td>{c.due}</td><td>{c.kind.replace('_', ' ').toLowerCase()} {c.kind === 'RENT' ? c.period : ''}</td><td className="num">{money(c.amount)}</td><td className="num">{money(c.paid)}</td><td className="num">{money(c.amount - c.paid)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={4}>Credit on account</td><td className="num">{money(t.credit)}</td></tr></tfoot>
          </table>
        )}
      </Card>
      <div className="grid">
        <Card title="Receive a payment">
          <form className="form" onSubmit={receive}>
            <div className="form-row">
              <Field label="Amount"><input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} required /></Field>
              <Field label="Received"><input type="date" max={today()} value={pay.on} onChange={(e) => setPay({ ...pay, on: e.target.value })} /></Field>
            </div>
            <p className="muted">Applied to the oldest charges first; any excess stays as credit.</p>
            <button className="primary">Receive</button>
          </form>
        </Card>
        {hasRole('MANAGER') && (
          <Card title="Rent increase">
            <form className="form" onSubmit={(e) => { e.preventDefault(); void queue('rent', 'increase', { tenancyId: t.id, newRent: toMinor(inc.rent, 'USD'), effective: inc.effective }); }}>
              <div className="form-row">
                <Field label="New rent" hint={`Max +${INCREASE_CAP_BPS / 100} %, once per 12 months`}><input inputMode="decimal" value={inc.rent} onChange={(e) => setInc({ ...inc, rent: e.target.value })} required /></Field>
                <Field label="Effective"><input type="date" min={today()} value={inc.effective} onChange={(e) => setInc({ ...inc, effective: e.target.value })} required /></Field>
              </div>
              {incProblem && <p className="error">{incProblem}</p>}
              <button className="primary" disabled={!!incProblem}>Schedule increase</button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}

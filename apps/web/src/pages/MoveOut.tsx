import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { DEDUCTION_KINDS, formatMinor, settleDeposit, toMinor } from '@keyhold/shared';
import { Card, Empty, Field } from '../components/ui';
import { arrearsOf, db } from '../db/local';
import { useScope } from '../hooks/useScope';
import { queue, today } from '../sync/queue';

const money = (n: number) => formatMinor(n, 'USD');
type Kind = (typeof DEDUCTION_KINDS)[number];

export function MoveOut() {
  const { hasRole } = useScope();
  const active = useLiveQuery(() => db.tenancies.where('status').equals('ACTIVE').toArray(), [], []);
  const ended = useLiveQuery(() => db.tenancies.where('status').equals('ENDED').toArray(), [], []);
  const [id, setId] = useState('');
  const [end, setEnd] = useState(today());
  const [lines, setLines] = useState<Record<Kind, string>>({ CLEANING: '', DAMAGE: '', RENT_ARREARS: '', KEYS: '', UTILITIES: '' });
  const t = active.find((x) => x.id === id);
  const amounts = DEDUCTION_KINDS.map((k) => ({ kind: k, amount: lines[k] ? toMinor(lines[k], 'USD') : 0 })).filter((x) => x.amount > 0);
  const preview = t ? settleDeposit(t.deposit, amounts.map((a) => a.amount)) : null;
  return (
    <>
      {hasRole('MANAGER') ? (
        <Card title="Settle a move-out">
          <div className="form">
            <Field label="Tenancy">
              <select value={id} onChange={(e) => { setId(e.target.value); const x = active.find((y) => y.id === e.target.value); setLines({ ...lines, RENT_ARREARS: x ? (arrearsOf(x, today()) / 100).toFixed(2) : '' }); }}>
                <option value="">Choose…</option>{active.map((x) => <option key={x.id} value={x.id}>{x.unit} · {x.tenantCode}</option>)}
              </select>
            </Field>
            {t && (
              <>
                <Field label="End date"><input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
                <div className="form-row">{DEDUCTION_KINDS.map((k) => <Field key={k} label={k.replace('_', ' ').toLowerCase()}><input inputMode="decimal" value={lines[k]} onChange={(e) => setLines({ ...lines, [k]: e.target.value })} /></Field>)}</div>
                {preview && <p>Deposit {money(t.deposit)} − deductions {money(preview.deductions)} = <b>refund {money(preview.refund)}</b>{preview.shortfall > 0 && <span className="error"> · tenant still owes {money(preview.shortfall)}</span>}</p>}
                <button className="primary" onClick={() => void queue('moveout', 'settle', { tenancyId: t.id, endDate: end, deductions: amounts }).then(() => setId(''))}>Settle and end tenancy</button>
              </>
            )}
          </div>
        </Card>
      ) : <p className="muted">Move-out settlement needs the MANAGER role.</p>}
      <Card title="Ended tenancies">
        {ended.length === 0 ? <Empty>None yet.</Empty> : (
          <ul className="list">{ended.map((x) => <li key={x.id}><span>{x.unit} · {x.tenantCode} · ended {x.endDate}</span><span>{x.settlement ? `refund ${money(x.settlement.refund)}${x.settlement.shortfall ? ` · owes ${money(x.settlement.shortfall)}` : ''}` : ''}</span></li>)}</ul>
        )}
      </Card>
    </>
  );
}

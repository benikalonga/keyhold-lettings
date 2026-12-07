import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useSyncState } from '../hooks/useSyncState';
import { syncManager } from '../sync/manager';

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  primary?: boolean;
}

interface Props {
  title: string;
  scope: string;
  nav: NavItem[];
  children: ReactNode;
}

function SyncBadge() {
  const { state, pending, issues } = useSyncState();
  const label = state === 'offline' ? 'Offline' : state === 'syncing' ? 'Syncing' : state === 'error' ? 'Retry' : 'Synced';
  return (
    <button type="button" className={`sync sync-${state}`} onClick={() => syncManager.kick()} aria-label="Sync now">
      {label}
      {pending > 0 && <i>{pending} queued</i>}
      {issues > 0 && <i className="bad">{issues} failed</i>}
    </button>
  );
}

/** Desktop-first: fixed sidebar with grouped navigation; collapses to a top bar with scrollable tabs on small screens. */
export function Layout({ title, scope, nav, children }: Props) {
  return (
    <div className="shell">
      <aside className="side chrome">
        <div className="brand"><img src="/icon.svg" alt="" width={30} height={30} /><strong>{title}</strong></div>
        <nav>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              <span aria-hidden>{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <span className="scope">{scope}</span>
          <SyncBadge />
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}

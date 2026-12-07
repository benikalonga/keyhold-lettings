import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { useScope } from './hooks/useScope';
import { Board } from './pages/Board';
import { Ledger } from './pages/Ledger';
import { MoveOut } from './pages/MoveOut';
import { Repairs } from './pages/Repairs';
import { Settings } from './pages/Settings';
import { SyncIssues } from './pages/SyncIssues';

const NAV: NavItem[] = [
  { to: '/', label: 'Occupancy', icon: '⌂' },
  { to: '/ledger', label: 'Rent ledger', icon: '≡' },
  { to: '/repairs', label: 'Repairs', icon: '⚒' },
  { to: '/move-out', label: 'Move-out', icon: '⇥' },
  { to: '/device', label: 'Device & sync', icon: '⟳' },
];

export function App() {
  const { code } = useScope();
  return (
    <Layout title="Keyhold" scope={code} nav={NAV}>
      <Routes>
        <Route path="/" element={<Board />} />
        <Route path="/ledger" element={<Ledger />} />
        <Route path="/repairs" element={<Repairs />} />
        <Route path="/move-out" element={<MoveOut />} />
        <Route path="/device" element={<><SyncIssues /><Settings /></>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

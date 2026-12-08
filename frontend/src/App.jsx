import { lazy, Suspense } from 'react';
import Login from './pages/Login.jsx';

const Explorer = lazy(() => import('./pages/Explorer.jsx'));

// Flask serves this bundle for /login and /explorer.
export default function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path.startsWith('/explorer')) return <Suspense fallback={<div className="xp-loading">Loading…</div>}><Explorer /></Suspense>;
  return <Login />;
}

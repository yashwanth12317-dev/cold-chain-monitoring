import { lazy, Suspense } from 'react';

const Login = lazy(() => import('./pages/Login.jsx'));
const Explorer = lazy(() => import('./pages/Explorer.jsx'));
const Console = lazy(() => import('./console/Console.jsx'));
const Warehouse = lazy(() => import('./warehouse/Warehouse.jsx'));
const People = lazy(() => import('./pages/People.jsx'));
const Snap = lazy(() => import('./pages/Snap.jsx'));

// Flask serves this bundle for /, /login, /signup, /explorer, /warehouse and /people.
export default function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  let page;
  if (path.startsWith('/explorer')) page = new URLSearchParams(location.search).has('snap') ? <Snap /> : <Explorer />;
  else if (path.startsWith('/login') || path === '/signup') page = <Login />;
  else if (path === '/warehouse' || path.startsWith('/warehouse/')) page = <Warehouse />;
  else if (path === '/people') page = <People />;
  else page = <Console />;
  return <Suspense fallback={<div className="boot" aria-label="Loading"><span>❄</span></div>}>{page}</Suspense>;
}

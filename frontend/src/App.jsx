import { lazy, Suspense } from 'react';

const Login = lazy(() => import('./pages/Login.jsx'));
const Explorer = lazy(() => import('./pages/Explorer.jsx'));
const Console = lazy(() => import('./console/Console.jsx'));
const People = lazy(() => import('./pages/People.jsx'));
const Connect = lazy(() => import('./pages/Connect.jsx'));

// Flask serves this bundle for /, /login, /signup, /explorer, /warehouse, /people and /connect.
export default function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  let page;
  if (path.startsWith('/explorer')) page = <Explorer />;
  else if (path.startsWith('/login') || path === '/signup') page = <Login />;
  else if (path === '/people') page = <People />;
  else if (path === '/connect') page = <Connect />;
  else page = <Console />; // trucks and warehouses
  return <Suspense fallback={<div className="boot" aria-label="Loading"><span>❄</span></div>}>{page}</Suspense>;
}

import { lazy, Suspense } from 'react';

const Login = lazy(() => import('./pages/Login.jsx'));
const Explorer = lazy(() => import('./pages/Explorer.jsx'));
const Snap = lazy(() => import('./pages/Snap.jsx'));
const Shell = lazy(() => import('./ops/Shell.jsx'));

// Flask serves this bundle for /, /fleet, /warehouse, /people, /login, /signup and /explorer.
export default function App() {
  const path = window.location.pathname;
  let page;
  if (path.startsWith('/explorer')) page = new URLSearchParams(location.search).has('snap') ? <Snap /> : <Explorer />;
  else if (path.startsWith('/login') || path.startsWith('/signup')) page = <Login />;
  else page = <Shell />;
  return <Suspense fallback={<div className="boot" role="status">Loading FrostGuard</div>}>{page}</Suspense>;
}

import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';

// Routes served by Flask: /welcome (landing) and /login (sign-in).
export default function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path.startsWith('/login')) return <Login />;
  return <Landing />;
}

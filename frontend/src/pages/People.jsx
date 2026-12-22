import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { HoldButton, Skel } from '../console/motion.jsx';
import { send } from '../forms/Sheet.jsx';
import '../console/console.css';

const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// Owner only: approve new accounts and remove people.
export default function People() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => send('GET', '/api/people').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { document.title = 'People · FrostGuard'; load(); }, [load]);
  const act = async (method, p) => {
    setErr('');
    try { await send(method, `/api/people/${encodeURIComponent(p.username)}`); await load(); return true; } catch (e) { setErr(e.message); return false; }
  };
  const waiting = data?.people.filter((p) => p.status === 'waiting') || [], active = data?.people.filter((p) => p.status === 'active') || [];
  const Row = ({ p, on }) => (
    <li>
      <span className="who"><b>{p.name}</b><span>Login ID {p.username}, asked on {day(p.created)}</span></span>
      {!on && <button type="button" className="pill go" onClick={() => act('PUT', p)}>Approve</button>}
      <HoldButton tone="danger" label={`Hold to ${on ? 'remove' : 'decline'} ${p.name}`} holding="Keep holding…" done={on ? 'Removed' : 'Declined'} onConfirm={() => act('DELETE', p)}>{on ? 'Hold to remove' : 'Hold to decline'}</HoldButton>
    </li>
  );
  return (
    <MotionConfig reducedMotion="user">
      <div className="console v-fleet">
        <header className="bar"><a className="logo" href="/" aria-label="FrostGuard home"><span className="flake" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a><span /><div className="bar-r"><a className="to-wh" href="/">Back to trucks</a></div></header>
        <main className="page ppl">
          <div className="page-head"><h1>People</h1></div>
          {err && <div className="fg-alert" role="alert">{err}</div>}
          <h2>Waiting for you</h2>
          {!data ? <Skel style={{ width: '100%', height: 70 }} /> : waiting.length ? <ul className="ppl-list">{waiting.map((p) => <Row key={p.username} p={p} />)}</ul> : <p className="ppl-none">No one is waiting. New people can ask for an account from the sign-in page.</p>}
          <h2>Can sign in</h2>
          {data && <ul className="ppl-list"><li><span className="who"><b>You</b><span>Login ID {data.owner}, owner</span></span></li>{active.map((p) => <Row key={p.username} p={p} on />)}</ul>}
          <p className="fg-note" style={{ marginTop: 14 }}>People here can see everything, and add or edit trucks, trips and warehouses. Only you can remove trucks and warehouses or approve people.</p>
        </main>
      </div>
    </MotionConfig>
  );
}

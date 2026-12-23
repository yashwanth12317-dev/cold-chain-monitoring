import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { HoldButton, Skel } from '../console/motion.jsx';
import { send } from '../forms/Sheet.jsx';
import { IST } from '../lib/fleet.js';
import BackButton, { leavePage } from '../components/BackButton.jsx';
import '../console/console.css';

const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { timeZone: IST, day: 'numeric', month: 'long', year: 'numeric' });

// Owner only: see who has an account, and remove people.
export default function People() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => send('GET', '/api/people').then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { document.title = 'People · FrostGuard'; load(); }, [load]);
  const remove = async (p) => {
    setErr('');
    try { await send('DELETE', `/api/people/${encodeURIComponent(p.username)}`); await load(); return true; } catch (e) { setErr(e.message); return false; }
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className="console v-fleet">
        <header className="bar ppl-bar"><BackButton onClick={() => leavePage('/')} /><a className="logo" href="/" aria-label="FrostGuard home"><span className="flake" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a></header>
        <main className="page ppl">
          <div className="page-head"><h1>People</h1></div>
          {err && <div className="fg-alert" role="alert">{err}</div>}
          <h2>Can sign in</h2>
          {!data && !err && <Skel style={{ width: '100%', height: 70 }} />}
          {data && (
            <ul className="ppl-list">
              <li><span className="who"><b>You</b><span>{data.owner}, owner</span></span></li>
              {data.people.map((p) => (
                <li key={p.username}>
                  <span className="who"><b>{p.name}</b><span>{p.login}, joined on {day(p.created)}</span></span>
                  <HoldButton tone="danger" label={`Hold to remove ${p.name}`} holding="Keep holding…" done="Removed" onConfirm={() => remove(p)}>Hold to remove</HoldButton>
                </li>
              ))}
            </ul>
          )}
          <p className="fg-note" style={{ marginTop: 14 }}>New people join from the sign-in page. Each person has a private space: they can’t see your trucks, and you can’t see theirs. Removing a person deletes their trucks, trips and warehouses for good.</p>
        </main>
      </div>
    </MotionConfig>
  );
}

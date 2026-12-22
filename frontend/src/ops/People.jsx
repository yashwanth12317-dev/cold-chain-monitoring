import { useState } from 'react';
import { useLive } from './live.js';
import { ConfirmButton, LoadError, Skeleton } from './ui.jsx';
import { send } from '../forms/Sheet.jsx';
import { toast } from './nav.js';

const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// Owner only: approve new accounts and remove people.
export default function People() {
  const live = useLive('/api/people', 15000);
  const [busy, setBusy] = useState('');
  const act = async (method, p, done) => {
    setBusy(p.username);
    try { await send(method, `/api/people/${encodeURIComponent(p.username)}`); await live.reload(); toast(`${p.name} ${done}`); return true; } catch (e) { toast(e.message); return false; } finally { setBusy(''); }
  };
  const people = live.data?.people || [], waiting = people.filter((p) => p.status === 'waiting'), active = people.filter((p) => p.status === 'active');
  const row = (p, on) => (
    <li key={p.username}>
      <span className="r-main"><b>{p.name}</b><span>Login ID {p.username}, asked on {day(p.created)}</span></span>
      {!on && <button type="button" className="b primary" disabled={busy === p.username} onClick={() => act('PUT', p, 'can now sign in')}>{busy === p.username ? 'Approving…' : 'Approve'}</button>}
      <ConfirmButton ask={on ? 'Remove this person?' : 'Decline this request?'} yes={on ? 'Remove' : 'Decline'} label={`${on ? 'Remove' : 'Decline'} ${p.name}`} run={() => act('DELETE', p, on ? 'was removed' : 'was declined')}>{on ? 'Remove' : 'Decline'}</ConfirmButton>
    </li>
  );
  return (
    <main className="page narrow">
      <div className="head"><h1>People</h1></div>
      <LoadError live={live} what="People" />
      {!live.data ? !live.error && <Skeleton rows={4} /> : (
        <>
          <section className="box"><h2>Waiting for your approval</h2>{waiting.length ? <ul className="people">{waiting.map((p) => row(p, false))}</ul> : <p className="empty">No one is waiting. New people can ask for an account from the sign-in page.</p>}</section>
          <section className="box"><h2>Can sign in</h2><ul className="people"><li><span className="r-main"><b>You</b><span>Login ID {live.data.owner}, owner</span></span></li>{active.map((p) => row(p, true))}</ul></section>
          <p className="hint">People here can see everything, and add or edit trucks, trips and warehouses. Only you can remove trucks and warehouses, or approve people.</p>
        </>
      )}
    </main>
  );
}

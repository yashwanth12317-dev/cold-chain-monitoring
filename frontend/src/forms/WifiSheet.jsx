import { useCallback, useEffect, useRef, useState } from 'react';
import Sheet, { Field, send, useForm } from './Sheet.jsx';
import { Skel } from '../console/motion.jsx';
import '../pages/connect.css';

const signal = (r) => (r > -60 ? 'strong' : r > -75 ? 'good' : 'weak');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const WHY = {
  badpass: 'Wrong password. Check capital letters and try again.',
  notfound: 'The board can’t see this Wi-Fi. Check the name, and that it is 2.4 GHz.',
  noip: 'The password is right, but that Wi-Fi gave the board no address. Restart the hotspot or router.',
  nointernet: 'The board joined that Wi-Fi, but it has no internet.',
  inuse: 'The board is using this Wi-Fi now. Change to another one first.',
  lost: 'The board did not answer in time. Check in a minute which Wi-Fi it is on.',
};

// Shows which Wi-Fi a sensor's board is on, and changes it over the internet while the board is online.
export default function WifiSheet({ sensor, onClose }) {
  const url = `/api/sensors/${encodeURIComponent(sensor)}/wifi`;
  const form = useForm({ ssid: '', password: '' });
  const [w, setW] = useState(null);
  const [show, setShow] = useState(false);
  const [done, setDone] = useState('');
  const asked = useRef(false), alive = useRef(true);
  const load = useCallback(async () => { const j = await send('GET', url); if (alive.current) setW(j); return j; }, [url]);
  useEffect(() => {
    alive.current = true;
    const tick = () => load().catch(() => {});
    tick(); const t = setInterval(tick, 3000);
    return () => { alive.current = false; clearInterval(t); };
  }, [load]);
  const search = useCallback(() => send('POST', url, { do: 'scan' }).then(load).catch(() => {}), [url, load]);
  useEffect(() => { if (w?.online && !asked.current) { asked.current = true; search(); } }, [w?.online, search]);

  const { ssid, password } = form.v;
  const near = w?.networks || [], net = near.find((n) => n.ssid === ssid), saved = !!w?.saved?.includes(ssid);
  // Sends one change and waits until the board has told how it went.
  const change = (what, name, text) => form.run(async () => {
    setDone('');
    if (!name) throw { message: 'Pick a Wi-Fi, or type its name.', field: 'ssid' };
    const body = { do: what, ssid: name };
    if (what !== 'forget') {
      if (password) body.password = password;
      else if (!(what === 'join' && saved)) { if (!net || net.lock) throw { message: 'Type the Wi-Fi password.', field: 'password' }; body.password = ''; }
    }
    const { id } = await send('POST', url, body);
    for (let i = 0; i < 150 && alive.current; i++) {
      await wait(2000);
      const j = await load().catch(() => null);
      if (!j || j.busy?.id === id) continue;
      if (j.result?.id !== id) throw { message: WHY.lost };
      if (j.result.state !== 'ok') throw { message: `${WHY[j.result.state] || 'The board could not join. Move it closer to the router.'}${what === 'join' && j.result.state !== 'lost' && j.ssid ? ` It went back to ${j.ssid}.` : ''}` };
      form.set('password', ''); setShow(false); setDone(text);
      return;
    }
  });
  const ready = w?.linked && (w.online || form.busy);   // the board drops off for a moment while it changes
  const busy = form.busy || (w?.busy && w.busy.do !== 'scan');
  const searching = w?.busy?.do === 'scan' || !w?.networks;
  const rows = [...near, ...(w?.saved || []).filter((s) => !near.some((n) => n.ssid === s)).map((s) => ({ ssid: s, far: true }))];

  return (
    <Sheet title={`Wi-Fi for ${sensor}`} form={form} onClose={onClose} save={ready ? 'Change Wi-Fi' : null} saving="Changing…"
      onSubmit={() => change('join', ssid, `Done. The board is now on ${ssid}.`)}>
      {!w && !form.general && <><Skel style={{ width: '100%', height: 72, borderRadius: 16 }} /><Skel style={{ width: '100%', height: 160, borderRadius: 16 }} /></>}
      {w && !w.linked && (
        <div className="wf-now"><b>Link this board once</b><p>Plug the board into a computer with the USB cable, open the page below in Chrome and press <b>Find my board</b>. After that you can change its Wi-Fi here, without a cable.</p>
          <a className="pill go" href="/connect">Connect a device</a></div>
      )}
      {w?.linked && !ready && (
        <div className="wf-now"><b>This board is offline</b><p>The website can only reach a board that has internet. Its last Wi-Fi was <b>{w.ssid}</b>.</p>
          <p>At a new place, turn on a Wi-Fi it already knows, like your phone’s hotspot. The board joins it by itself, and then you can pick the new Wi-Fi here.{w.saved.length > 0 && <> It knows: <b>{w.saved.join(', ')}</b>.</>}</p>
          <a className="pill" href="/connect">Other ways to connect</a></div>
      )}
      {ready && (
        <>
          <div className="wf-now on"><span>Connected to</span><b>{w.ssid}</b><span>{signal(w.rssi)} signal</span></div>
          {done && <div className="cd-ok" role="status">{done}</div>}
          {form.busy && <div className="wf-wait" role="status">The board is working on it. This can take a minute. If it fails, the board goes back to {w.ssid}.</div>}
          <div className="cd-head"><h3 id="wf-near">Choose a Wi-Fi</h3><button type="button" className="pill" disabled={busy || searching} onClick={search}>{searching ? 'Searching…' : 'Search again'}</button></div>
          {rows.length > 0 && (
            <div className="cd-nets" role="group" aria-labelledby="wf-near">
              {rows.map((n) => (
                <button key={n.ssid} type="button" aria-pressed={ssid === n.ssid} disabled={busy} onClick={() => { form.set('ssid', n.ssid); form.set('password', ''); setDone(''); }}>
                  <b>{n.ssid}</b><span>{n.ssid === w.ssid ? 'Now' : n.login ? 'Needs a login, will not work' : n.far ? 'Saved, not near' : `${w.saved.includes(n.ssid) ? 'Saved, ' : ''}${signal(n.rssi)}${n.lock ? '' : ', no password'}`}</span>
                </button>
              ))}
            </div>
          )}
          <Field label="Wi-Fi name" {...form.bind('ssid')} maxLength={32} autoComplete="off" autoCapitalize="none" spellCheck={false} hint="Only 2.4 GHz Wi-Fi works." />
          <Field label="Wi-Fi password" type={show ? 'text' : 'password'} {...form.bind('password')} maxLength={63} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={saved ? 'Saved on the board' : ''} />
          <label className="cd-show"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
          <div className="wf-later"><p>Going somewhere else? Save that Wi-Fi or your phone’s hotspot now. The board joins it by itself when it gets there.</p>
            <button type="button" className="pill" disabled={busy} onClick={() => change('add', ssid, `Saved. The board joins ${ssid} when it is near.`)}>Save for later</button></div>
          {w.saved.length > 0 && <div><h3>Saved on the board</h3><ul className="cd-saved">{w.saved.map((s) => <li key={s}><b>{s}</b>{s === w.ssid ? <span>Now</span> : <button type="button" className="pill" disabled={busy} onClick={() => change('forget', s, `${s} is removed from the board.`)} aria-label={`Forget ${s}`}>Forget</button>}</li>)}</ul></div>}
        </>
      )}
    </Sheet>
  );
}

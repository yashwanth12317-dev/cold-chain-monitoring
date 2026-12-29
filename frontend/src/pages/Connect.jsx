import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Skel } from '../console/motion.jsx';
import { Field, send } from '../forms/Sheet.jsx';
import BackButton, { leavePage } from '../components/BackButton.jsx';
import { Board, usbWorks } from '../lib/board.js';
import { ago, fmtT } from '../lib/fleet.js';
import '../console/console.css';
import './connect.css';

const WHY = {
  badpass: 'Wrong password. Check capital letters and try again.',
  notfound: 'The board can’t see this Wi-Fi. Check the name, and that it is 2.4 GHz.',
  noip: 'The password is right, but the Wi-Fi gave the board no address. Restart the hotspot or router and try again.',
};
const signal = (r) => (r > -60 ? 'Strong' : r > -75 ? 'Good' : 'Weak');

function Row({ ok, name, value, help }) {
  return <li><span className={`st ${ok ? 'ok' : 'warn'}`}><i />{ok ? 'OK' : 'Check'}</span><b>{name}</b><span>{value}{help && <em>{help}</em>}</span></li>;
}

// What the board says about itself over the cable: a quick check of every part.
function Health({ s }) {
  const sent = s.saved_ago != null && s.saved_ago < 60;
  return (
    <ul className="cd-health">
      {!s.four_g && <Row ok={s.online} name="Wi-Fi" value={s.online ? `${s.ssid}, ${signal(s.rssi).toLowerCase()} signal` : 'Not connected'} help={!s.online && 'Choose a Wi-Fi below.'} />}
      <Row ok={s.temp != null} name="Temperature" value={s.temp != null ? `${fmtT(s.temp)}C` : 'No reading'} help={s.temp == null && 'Check the three wires of the temperature sensor.'} />
      <Row ok={s.gps === 'ok'} name="GPS" value={{ ok: 'Location found', searching: 'Looking for satellites', off: 'Not answering' }[s.gps]}
        help={{ searching: 'Normal indoors. Put the antenna under open sky.', off: 'Check that the 4G switch on the board is ON.' }[s.gps]} />
      <Row ok={s.battery != null} name="Battery" value={s.battery != null ? `${s.battery}%` : 'No reading'} help={s.battery == null && 'Check that the battery is in and its switch is ON.'} />
      <Row ok={sent} name="Data to website" value={s.saved_ago != null ? `Last sent ${ago(s.saved_ago)}` : 'Nothing sent yet'} help={!sent && s.online && s.code >= 400 && `The database refused it (${s.code}). Check the sensor ID and key.`} />
    </ul>
  );
}

function UsbSetup() {
  const board = useRef(null);
  const [status, setStatus] = useState(null);
  const [nets, setNets] = useState(null);
  const [busy, setBusy] = useState('');          // connect, scan, join, save or forget
  const [msg, setMsg] = useState(null);          // { ok, text }
  const [v, setV] = useState({ ssid: '', pass: '', id: '', key: '' });
  const [show, setShow] = useState(false);
  const set = (k) => (e) => { const x = e.target.value; setV((o) => ({ ...o, [k]: x })); };
  const working = useRef(false);

  const run = useCallback(async (name, work) => {
    if (working.current) return;
    working.current = true; setBusy(name); setMsg(null);
    try { await work(); } catch (e) { if (!e.cancelled) setMsg({ text: e.message || 'That did not work. Try again.' }); } finally { working.current = false; setBusy(''); }
  }, []);
  useEffect(() => () => { board.current?.close(); }, []);
  useEffect(() => {
    if (!status) return undefined;
    const t = setInterval(async () => { if (working.current || !board.current?.open) return; try { setStatus(await board.current.status()); } catch (e) { /* busy, next time */ } }, 3000);
    return () => clearInterval(t);
  }, [!status]);

  const search = async (fresh) => { setNets(null); try { setNets(await board.current.scan(fresh)); } catch (e) { setNets([]); throw e; } };
  // Gives the board the key that lets this website change its Wi-Fi later, without the cable.
  const [linked, setLinked] = useState('');
  const link = async (id) => {
    try { const j = await send('POST', `/api/sensors/${encodeURIComponent(id)}/link`); await board.current.save({ link: j.key }); setStatus(await board.current.status()); setLinked('ok'); } catch (e) { setLinked(e.message || 'Unknown problem.'); }
  };
  const connect = () => run('connect', async () => {
    const b = await Board.connect(() => { setStatus(null); setNets(null); setMsg({ text: 'The cable was unplugged. Plug the board in and connect again.' }); });
    board.current = b; setStatus(b.first); setV((o) => ({ ...o, id: b.first.id }));
    await link(b.first.id);
    if (!b.first.four_g) await search(true);
  });
  const net = nets?.find((n) => n.ssid === v.ssid);
  const saved = net?.saved || status?.saved.includes(v.ssid);
  const join = (e) => {
    e.preventDefault();
    run('join', async () => {
      if (!v.ssid) throw { message: 'Pick a Wi-Fi first.' };
      if (!v.pass && !saved && (!net || net.lock)) throw { message: 'Type the Wi-Fi password.' };
      if (v.pass && v.pass.length < 8) throw { message: 'A Wi-Fi password has at least 8 characters.' };
      const s = await board.current.join({ ssid: v.ssid, ...(v.pass || !saved ? { pass: v.pass } : {}) });
      setStatus(s);
      if (s.state !== 'ok') throw { message: WHY[s.state] || `Could not connect (reason ${s.reason}). Move the board closer to the router and try again.` };
      setV((o) => ({ ...o, pass: '' })); setShow(false);
      setMsg({ ok: true, text: `Connected to ${s.ssid}. The board remembers it, so you can unplug the cable.` });
    });
  };
  const saveId = (e) => {
    e.preventDefault();
    run('save', async () => {
      await board.current.save({ id: v.id, ...(v.key ? { key: v.key } : {}) });
      await link(v.id.trim().toUpperCase());
      setStatus(await board.current.status()); setV((o) => ({ ...o, key: '' }));
      setMsg({ ok: true, text: 'Saved on the board.' });
    });
  };
  const forget = (ssid) => run('forget', async () => { setStatus(await board.current.forget(ssid)); setNets((l) => l && l.map((n) => (n.ssid === ssid ? { ...n, saved: false } : n))); });
  const note = msg && <div className={msg.ok ? 'cd-ok' : 'fg-alert'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>;

  if (!usbWorks()) return <p className="cd-lead">This browser can’t use the USB cable. Open this page in <b>Chrome</b> or <b>Edge</b> on a computer, or use the phone steps.</p>;
  if (!status) return (
    <>
      <ol className="cd-steps">
        <li>Plug the board into this computer with a USB cable that can carry data.</li>
        <li>Press <b>Find my board</b>. A small window opens.</li>
        <li>Pick the name with <b>USB</b> in it, then press <b>Connect</b>.</li>
      </ol>
      {note}
      <button type="button" className="pill go cd-go" onClick={connect} disabled={!!busy}>{busy ? 'Waiting for the board…' : 'Find my board'}</button>
    </>
  );
  return (
    <>
      <h3>Board check</h3>
      <Health s={status} />
      {linked === 'ok' && status.linked && <div className="cd-ok cd-linked">Linked to this website. From now on, use Change Wi-Fi on the sensor {status.id}, without a cable.</div>}
      {linked && !(linked === 'ok' && status.linked) && <div className="fg-alert cd-linked">Not linked to this website: {linked === 'ok' ? 'the board needs the new board program (version 4).' : linked}</div>}
      {!status.four_g && (
        <form onSubmit={join} noValidate>
          <div className="cd-head"><h3 id="cd-nets">Wi-Fi near the board</h3><button type="button" className="pill" disabled={!!busy} onClick={() => run('scan', () => search(true))}>Search again</button></div>
          {!nets && <div className="cd-nets" aria-label="Searching"><Skel style={{ height: 52, borderRadius: 14 }} /><Skel style={{ height: 52, borderRadius: 14 }} /><Skel style={{ height: 52, borderRadius: 14 }} /></div>}
          {nets?.length === 0 && <p className="cd-lead">No Wi-Fi found. Move the board closer to the router, then search again.</p>}
          {nets?.length > 0 && (
            <div className="cd-nets" role="group" aria-labelledby="cd-nets">
              {nets.map((n) => (
                <button key={n.ssid} type="button" aria-pressed={v.ssid === n.ssid} onClick={() => setV((o) => ({ ...o, ssid: n.ssid, pass: '' }))}>
                  <b>{n.ssid}</b><span>{n.login ? 'Needs a login, will not work' : `${n.saved ? 'Saved, ' : ''}${signal(n.rssi).toLowerCase()}${n.lock ? '' : ', no password'}`}</span>
                </button>
              ))}
            </div>
          )}
          <div className="cd-two">
            <Field label="Wi-Fi name" value={v.ssid} onChange={set('ssid')} maxLength={32} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <Field label="Wi-Fi password" type={show ? 'text' : 'password'} value={v.pass} onChange={set('pass')} maxLength={63} autoComplete="off" autoCapitalize="none" spellCheck={false}
              placeholder={saved ? 'Saved on the board' : ''} hint="Goes straight through the cable to the board." />
          </div>
          <label className="cd-show"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>
          {note}
          <button className="pill go cd-go" disabled={!!busy}>{busy === 'join' ? 'Connecting, up to 30 seconds…' : 'Connect the board'}</button>
        </form>
      )}
      {status.four_g && note}
      <details className="cd-more">
        <summary>Setup code, saved Wi-Fi and sensor ID</summary>
        <dl><dt>Setup Wi-Fi</dt><dd className="mono">{status.setup_name}</dd><dt>Setup code</dt><dd className="mono">{status.setup_code}</dd></dl>
        <p className="cd-lead">Write both on a sticker on the board. You need them to connect with a phone.</p>
        {status.saved.length > 0 && <ul className="cd-saved">{status.saved.map((s) => <li key={s}><b>{s}</b><button type="button" className="pill" disabled={!!busy} onClick={() => forget(s)} aria-label={`Forget ${s}`}>Forget</button></li>)}</ul>}
        <form onSubmit={saveId} noValidate>
          <div className="cd-two">
            <Field label="Sensor ID" value={v.id} onChange={set('id')} maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            <Field label="Sensor key" value={v.key} onChange={set('key')} maxLength={40} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={status.has_key ? 'Saved on the board' : ''} hint="Leave empty, unless this website gave you a key." />
          </div>
          <button className="pill" disabled={!!busy}>Save sensor ID</button>
        </form>
      </details>
    </>
  );
}

// Shows when a reading reaches the website, however the board was connected.
function Arrived() {
  const [last, setLast] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => send('GET', '/api/sensors').then((j) => { if (alive) setLast(j.sensors.filter((s) => s.seconds_ago != null).sort((a, b) => a.seconds_ago - b.seconds_ago)[0] || false); }).catch(() => {});
    load(); const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (last === null) return <Skel style={{ width: '100%', height: 24 }} />;
  if (!last) return <p className="cd-lead">No reading has reached the website yet. This changes by itself.</p>;
  const fresh = last.seconds_ago < 60;
  return <p className="cd-last"><span className={`st ${fresh ? 'ok' : 'none'}`}><i />{fresh ? 'Data is coming in' : 'No new data'}</span><span><b className="mono">{last.id}</b> sent {fmtT(last.temp)}{last.temp != null && 'C'} {ago(last.seconds_ago)}.</span></p>;
}

export default function Connect() {
  useEffect(() => { document.title = 'Connect a device · FrostGuard'; }, []);
  return (
    <MotionConfig reducedMotion="user">
      <div className="console v-fleet">
        <header className="bar ppl-bar"><BackButton onClick={() => leavePage('/#fleet')} /><a className="logo" href="/" aria-label="FrostGuard home"><span className="flake" aria-hidden="true">❄</span><span>Frost<b>Guard</b></span></a></header>
        <main className="page cd">
          <div className="page-head"><h1>Connect a device</h1></div>
          <p className="cd-lead">Do this once with the USB cable. After that, use <b>Change Wi-Fi</b> on the sensor in the Fleet page. The board remembers 5 networks. Only 2.4 GHz Wi-Fi works.</p>
          <section aria-labelledby="cd-usb"><h2 id="cd-usb">With the USB cable</h2><UsbSetup /></section>
          <section aria-labelledby="cd-phone">
            <h2 id="cd-phone">With your phone</h2>
            <ol className="cd-steps">
              <li>Switch the board on. If it can’t find a Wi-Fi it knows, it opens its own after about a minute. To open it yourself, hold the <b>BOOT</b> button for 3 seconds.</li>
              <li>In your phone’s Wi-Fi settings, join <b className="mono">FrostGuard-XXXX</b>. The password is the board’s 8-digit <b>setup code</b>. You find it with the USB cable, in the section on this page.</li>
              <li>A page opens. If it doesn’t, open <b className="mono">http://4.3.2.1</b> in the browser. Stay on this Wi-Fi if the phone says it has no internet.</li>
              <li>Pick your Wi-Fi, type its password and tap <b>Connect</b>.</li>
            </ol>
            <p className="cd-lead">This website can’t reach a board that has no internet, so the phone talks to the board directly. Phone hotspot? Use 2.4 GHz. On an iPhone, turn on <b>Maximise Compatibility</b>.</p>
          </section>
          <section aria-labelledby="cd-data"><h2 id="cd-data">Is data coming in?</h2><Arrived /></section>
        </main>
      </div>
    </MotionConfig>
  );
}

import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import Home from './Home.jsx';
import { follow, go, toast, useAddress, useToast } from './nav.js';
import { Icon, PageGuard, Skeleton } from './ui.jsx';
import './ops.css';

// Each section is its own file and is downloaded only when it is opened.
const Fleet = lazy(() => import('./Fleet.jsx'));
const Warehouse = lazy(() => import('./Warehouse.jsx'));
const People = lazy(() => import('./People.jsx'));

const MENU = [['/fleet', 'Fleet'], ['/warehouse', 'Warehouse']];

function Account({ me }) {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState('Download readings (CSV)');
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const download = async () => {
    setCsv('Preparing file…');
    try {
      const r = await fetch('/api/export/csv', { credentials: 'same-origin' });
      if (!r.ok) throw new Error();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob()); a.download = 'truck-readings.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Readings downloaded');
      setCsv('Download readings (CSV)');
    } catch (e) { setCsv('Download failed. Try again'); }
  };
  return (
    <div className="account" ref={ref}>
      <button type="button" className="b" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="user" /><span className="account-name">{me?.name || 'Account'}</span>{me?.waiting > 0 && <span className="count" aria-label={`${me.waiting} waiting for approval`}>{me.waiting}</span>}</button>
      {open && (
        <div className="account-menu">
          {me && <p><b>{me.name}</b>{me.role}</p>}
          {me?.is_owner && <a href="/people" onClick={(e) => { follow('/people')(e); setOpen(false); }}>People{me.waiting > 0 ? ` (${me.waiting} waiting)` : ''}</a>}
          <button type="button" onClick={download} disabled={csv.startsWith('Preparing')}>{csv}</button>
          <a href="/logout">Sign out</a>
        </div>
      )}
    </div>
  );
}

export default function Shell() {
  const url = useAddress(), path = url.pathname.replace(/\/$/, '') || '/';
  const [me, setMe] = useState(null);
  const note = useToast();
  useEffect(() => { fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json()).then(setMe).catch(() => {}); }, [path]);
  // Links from before this layout (/#fleet, /#trips, /#alerts) now live in the Fleet section.
  useEffect(() => { if (path === '/' && /^#(fleet|trips|alerts)$/.test(location.hash)) go('/fleet', { replace: true }); }, [path]);
  const section = path.split('/')[1];
  useEffect(() => { document.title = { fleet: 'Live Transportation | FrostGuard', warehouse: 'Warehouse Dashboard | FrostGuard', people: 'People | FrostGuard' }[section] || 'FrostGuard dashboard'; }, [section]);

  return (
    <div className="ops">
      <header className="top">
        <a className="brand-link" href="/" onClick={follow('/')} aria-label="FrostGuard main dashboard"><Icon name="brand" size={22} /><span>FrostGuard</span></a>
        <nav aria-label="Main menu">
          {MENU.map(([to, name]) => <a key={to} href={to} onClick={follow(to)} aria-current={`/${section}` === to ? 'page' : undefined}>{name}</a>)}
        </nav>
        <Account me={me} />
      </header>
      <PageGuard key={section}>
        <Suspense fallback={<main className="page"><Skeleton rows={7} /></main>}>
          {section === 'fleet' ? <Fleet picked={url.searchParams.get('truck')} owner={!!me?.is_owner} />
            : section === 'warehouse' ? <Warehouse id={path.split('/')[2]} owner={!!me?.is_owner} />
              : section === 'people' ? <People /> : <Home />}
        </Suspense>
      </PageGuard>
      <div className="toast" role="status">{note && <span>{note}</span>}</div>
    </div>
  );
}

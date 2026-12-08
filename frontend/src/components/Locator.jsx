import { useMemo, useState } from 'react';

// Hub locator with filters and pagination (like the reference site's "Where to get yours").
const HUBS = [
  { name: 'Coimbatore Mega Dairy Hub', city: 'Coimbatore', type: 'Origin' },
  { name: 'Tirupur Cold Distribution Bay', city: 'Tirupur', type: 'Waypoint' },
  { name: 'Perundurai SIPCOT Cold Vault', city: 'Perundurai', type: 'Transit' },
  { name: 'Erode Regional Cold Storage', city: 'Erode', type: 'Depot' },
  { name: 'Salem Central Refrigerated Terminal', city: 'Salem', type: 'Terminal' },
  { name: 'Namakkal Dairy Belt', city: 'Namakkal', type: 'Depot' },
  { name: 'Karur Cold Bay', city: 'Karur', type: 'Depot' },
  { name: 'Nilgiris Mountain Vault', city: 'Nilgiris', type: 'Depot' },
  { name: 'Mettupalayam Transfer Point', city: 'Mettupalayam', type: 'Waypoint' },
];
const FILTERS = ['All', 'Origin', 'Waypoint', 'Depot', 'Terminal', 'Transit'];
const PER_PAGE = 4;

export default function Locator() {
  const [filter, setFilter] = useState('All');
  const [page, setPage] = useState(1);
  const list = useMemo(() => HUBS.filter((h) => filter === 'All' || h.type === filter), [filter]);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const shown = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  return (
    <div className="locator">
      <div className="filters" role="tablist" aria-label="Filter hubs">
        {FILTERS.map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f}
            className={`chip ${filter === f ? 'is-on' : ''}`} onClick={() => { setFilter(f); setPage(1); }}>{f}</button>
        ))}
      </div>
      <ul className="hub-list">
        {shown.map((h) => (
          <li key={h.name} className="card hub">
            <div><b>{h.name}</b><span className="muted"> · {h.city}</span></div>
            <span className="pill ok">{h.type}</span>
          </li>
        ))}
        {!shown.length && <li className="muted">No hubs in this filter.</li>}
      </ul>
      <div className="pager">
        <button type="button" className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
        <span className="mono">{page} / {pages}</span>
        <button type="button" className="btn btn-ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
      </div>
    </div>
  );
}

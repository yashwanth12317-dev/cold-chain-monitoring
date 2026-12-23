// One back button for the whole site: same arrow, same word, always at the top left.
export default function BackButton({ onClick, label = 'Back' }) {
  return (
    <button type="button" className="back" onClick={onClick}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
      {label}
    </button>
  );
}

// For pages of their own (3D truck, People): go back to the exact screen the person came from.
// Opened from a link or a new tab there is no such screen, so go to `fallback` instead.
export function leavePage(fallback) {
  let from = null;
  try { from = new URL(document.referrer); } catch (e) { /* opened directly */ }
  const ours = from && from.origin === location.origin && !/^\/(login|signup)/.test(from.pathname);
  if (ours && history.length > 1) history.back(); else location.assign(fallback);
}

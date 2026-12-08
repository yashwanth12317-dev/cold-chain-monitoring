// Light by default; the choice is remembered on this device.
const KEY = 'fg-theme';
export function getTheme() {
  return document.documentElement.dataset.theme || 'light';
}
export function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(KEY, t); } catch (e) { /* private mode */ }
}
export function initTheme() {
  let t = 'light';
  try { t = localStorage.getItem(KEY) || 'light'; } catch (e) { /* ignore */ }
  setTheme(t === 'light' ? 'light' : 'dark');
}

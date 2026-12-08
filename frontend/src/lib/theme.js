// Dark by default; the choice is remembered on this device.
const KEY = 'fg-theme';
export function getTheme() {
  return document.documentElement.dataset.theme || 'dark';
}
export function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(KEY, t); } catch (e) { /* private mode */ }
}
export function initTheme() {
  let t = 'dark';
  try { t = localStorage.getItem(KEY) || 'dark'; } catch (e) { /* ignore */ }
  setTheme(t === 'light' ? 'light' : 'dark');
}

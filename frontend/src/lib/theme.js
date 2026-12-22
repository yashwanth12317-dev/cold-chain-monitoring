export const getTheme = () => 'light';
export const setTheme = () => {};
export function initTheme() { document.documentElement.dataset.theme = 'light'; try { localStorage.removeItem('fg-theme'); } catch (e) { /* ignore */ } }

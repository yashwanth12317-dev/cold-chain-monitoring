import { useEffect, useState, useSyncExternalStore } from 'react';

// Small router: the header and the pages change the address without reloading the site.
const subscribe = (cb) => {
  window.addEventListener('popstate', cb); window.addEventListener('fg-nav', cb);
  return () => { window.removeEventListener('popstate', cb); window.removeEventListener('fg-nav', cb); };
};
const here = () => location.pathname + location.search;
export const useAddress = () => new URL(useSyncExternalStore(subscribe, here), location.origin);

export const toast = (text) => window.dispatchEvent(new CustomEvent('fg-toast', { detail: text }));

export function go(to, { replace = false, keepScroll = false } = {}) {
  if (to === here()) {            // already on this page: load the newest readings instead of doing nothing
    window.dispatchEvent(new Event('fg-refresh'));
    toast('Getting the latest readings');
  } else {
    history[replace ? 'replaceState' : 'pushState'](null, '', to);
    window.dispatchEvent(new Event('fg-nav'));
  }
  if (!keepScroll) window.scrollTo(0, 0);
}

// onClick for links: a normal click stays in the app, Ctrl/Cmd-click still opens a new tab.
export const follow = (to) => (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault(); go(to);
};

export function useToast() {
  const [text, setText] = useState('');
  useEffect(() => {
    let timer;
    const show = (e) => { setText(e.detail); clearTimeout(timer); timer = setTimeout(() => setText(''), 2600); };
    window.addEventListener('fg-toast', show);
    return () => { clearTimeout(timer); window.removeEventListener('fg-toast', show); };
  }, []);
  return text;
}

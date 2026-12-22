import { useState } from 'react';
import { getTheme, setTheme } from '../lib/theme.js';

export default function ThemeToggle() {
  const [theme, set] = useState(getTheme());
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label={`Switch to ${next} mode`}
      onClick={() => { setTheme(next); set(next); }}
    >
      {theme === 'dark' ? 'Light mode' : 'Dark mode'}
    </button>
  );
}

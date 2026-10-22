import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const storageKey = 'webc-theme';
const themeColors: Record<Theme, string> = { light: '#f5f6f0', dark: '#101512' };
const listeners = new Set<() => void>();

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(storageKey);
    return value === 'light' || value === 'dark' ? value : null;
  } catch { return null; }
}

export function initialTheme(): Theme {
  return storedTheme() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors[theme]);
  listeners.forEach(listener => listener());
}

function setTheme(theme: Theme): void {
  try { localStorage.setItem(storageKey, theme); } catch { /* storage may be unavailable */ }
  applyTheme(theme);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const current = (): Theme => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, current, () => 'light' as Theme);
  const dark = theme === 'dark';
  return (
    <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode"
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`theme-toggle ${className}`.trim()} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      <span className="theme-track" aria-hidden="true">
        <svg className="theme-icon sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        <svg className="theme-icon moon" viewBox="0 0 24 24"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" /></svg>
        <span className="theme-knob" />
      </span>
    </button>
  );
}

import { useSyncExternalStore } from 'react';

/**
 * The app ships a handful of fixed looks and the user only picks one. A look is colours, font and corner
 * radius together; they live in styles.css under `[data-theme='<id>']`. Nothing is customisable beyond the pick.
 */
export interface ThemeOption {
  id: string;
  label: string;
  description: string;
  dark: boolean;
}

export const THEMES: ThemeOption[] = [
  { id: 'mission-control', label: 'Mission Control', description: 'Deep navy with brass and teal, built for a control room.', dark: true },
  { id: 'github-light', label: 'GitHub Light', description: 'Clean and bright, in the style of GitHub.', dark: false },
  { id: 'github-dark', label: 'GitHub Dark', description: 'The familiar GitHub dark mode.', dark: true },
  { id: 'github-dimmed', label: 'GitHub Dimmed', description: 'A softer, lower-contrast dark for long sessions.', dark: true },
  { id: 'vscode-dark', label: 'VS Code Dark', description: 'Square and compact, like an editor.', dark: true },
  { id: 'nord', label: 'Nord', description: 'Calm blue-grey with rounded corners.', dark: true },
];

const KEY = 'orrery.theme';
const DEFAULT_THEME = 'mission-control';
/** Values stored before there was a choice were just 'dark' or 'light'. */
const LEGACY: Record<string, string> = { dark: 'github-dark', light: 'github-light' };

function read(): ThemeOption {
  const stored = localStorage.getItem(KEY) ?? '';
  const id = LEGACY[stored] ?? stored;
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;
}

let current = read();
const listeners = new Set<() => void>();

function apply(theme: ThemeOption): void {
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.classList.toggle('dark', theme.dark);
}

// Applied when the app loads, not when a picker happens to be on screen.
apply(current);

export function setTheme(id: string): void {
  const next = THEMES.find((t) => t.id === id);
  if (!next || next.id === current.id) return;
  current = next;
  localStorage.setItem(KEY, next.id);
  apply(next);
  listeners.forEach((l) => l());
}

export function useTheme(): [ThemeOption, (id: string) => void] {
  const theme = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  return [theme, setTheme];
}

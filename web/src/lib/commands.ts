import type { ReactNode } from 'react';

export interface Command {
  id: string;
  label: string;
  /** Shown dimmed to the right, and searched too. */
  group: string;
  icon?: ReactNode;
  /** Extra words that should find this command. */
  keywords?: string;
  checked?: boolean;
  run: () => void;
}

/** Every word typed must appear in the label, group or keywords; label matches come first, then label prefixes before the rest. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  return commands
    .map((c) => {
      const label = c.label.toLowerCase();
      const hay = `${label} ${c.group.toLowerCase()} ${(c.keywords ?? '').toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) return undefined;
      const inLabel = words.every((w) => label.includes(w));
      return { c, rank: inLabel ? (label.startsWith(words[0]!) ? 0 : 1) : 2 };
    })
    .filter((x): x is { c: Command; rank: number } => !!x)
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.c);
}

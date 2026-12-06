import { CheckIcon, PaletteIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { type Command, filterCommands } from '@/lib/commands';
import { cn } from '@/lib/utils';
import { THEMES, useTheme } from '@/theme';

/** Ctrl/Cmd+K opens it from anywhere. */
export function useCommandPaletteShortcut(setOpen: (open: boolean) => void): void {
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [setOpen]);
}

/** Theme commands, so the look can be switched from the palette as well as from Settings > Appearance. */
export function useThemeCommands(): Command[] {
  const [theme, setTheme] = useTheme();
  return useMemo(
    () =>
      THEMES.map((t) => ({
        id: `theme:${t.id}`,
        label: `Theme: ${t.label}`,
        group: 'Appearance',
        icon: <PaletteIcon />,
        keywords: 'appearance color colour dark light',
        checked: t.id === theme.id,
        run: () => setTheme(t.id),
      })),
    [theme.id, setTheme],
  );
}

export function CommandPalette({ open, onOpenChange, commands }: { open: boolean; onOpenChange: (open: boolean) => void; commands: Command[] }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => filterCommands(commands, query), [commands, query]);
  const active = Math.min(index, shown.length - 1);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
    }
  }, [open]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (c: Command | undefined): void => {
    if (!c) return;
    onOpenChange(false);
    c.run();
  };
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setIndex((shown.length + active + step) % Math.max(shown.length, 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(shown[active]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Go to</DialogTitle>
        <DialogDescription className="sr-only">Type to find a page, a setting or a theme.</DialogDescription>
        <div className="flex items-center gap-2 border-b px-4">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            data-slot="command-input"
            role="combobox"
            aria-expanded
            aria-controls="command-list"
            aria-activedescendant={shown[active] ? `command-${shown[active]!.id}` : undefined}
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Go to a page, a setting or a theme..."
            className="h-12 flex-1 bg-transparent pr-8 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div ref={listRef} id="command-list" role="listbox" className="max-h-80 overflow-y-auto p-1.5">
          {shown.length === 0 && <div className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing matches "{query}".</div>}
          {shown.map((c, i) => (
            <div
              key={c.id}
              id={`command-${c.id}`}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setIndex(i)}
              onClick={() => run(c)}
              className={cn(
                'flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground',
                i === active && 'bg-accent text-accent-foreground',
              )}
            >
              {c.icon}
              <span className="flex-1 truncate">{c.label}</span>
              {c.checked && <CheckIcon className="size-4 text-primary" />}
              <span className="text-xs text-muted-foreground">{c.group}</span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

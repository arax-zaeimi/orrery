import { HouseIcon, SearchIcon } from 'lucide-react';
import { type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { type NavSignal, ORBITS, activeItem, orbitOf, strongest, under } from '../nav-model';

const TONES: Record<NavSignal['tone'], string> = {
  error: 'bg-bad text-background',
  attention: 'bg-warn text-background',
  ready: 'bg-ok text-background',
  active: 'bg-info/20 text-info',
};

export function NavBadge({ signal: s, side = 'bottom' }: { signal: NavSignal; side?: 'bottom' | 'right' }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-semibold tabular-nums',
            TONES[s.tone],
          )}
          aria-label={s.tooltip}
        >
          {s.count !== undefined ? s.count : s.busy ? <Spinner className="size-3" /> : '!'}
        </span>
      </TooltipTrigger>
      <TooltipContent side={side}>{s.tooltip}</TooltipContent>
    </Tooltip>
  );
}

/** Where each orbit was last left, so its tab returns there instead of to its first page. */
const lastPage = new Map<string, string>();

const tab =
  'relative flex h-14 items-center gap-2 px-3 text-[13px] font-medium text-muted-foreground no-underline transition-colors hover:text-foreground hover:no-underline focus-visible:outline-none focus-visible:text-foreground';

/**
 * The top bar: brand, Home, the four orbits and the tools on the right; below it, the pages of the open orbit.
 * `signalOf` is given a page path and says what that page wants the user to know.
 */
export function TopNav({
  path,
  signalOf,
  onSearch,
  tools,
}: {
  path: string;
  signalOf: (path: string) => NavSignal | undefined;
  onSearch: () => void;
  tools: ReactNode;
}) {
  const orbit = orbitOf(path);
  if (orbit) {
    lastPage.set(orbit.id, path);
  }
  const sub = activeItem(orbit, path);
  const isHome = under(path, '/home');
  return (
    <div className="relative z-30 shrink-0 border-b bg-sidebar">
      <div className="flex h-14 items-center gap-1 px-4">
        <a href="#/home" className="mr-4 flex items-center gap-2.5 text-foreground no-underline hover:no-underline" aria-label="Orrery home">
          <span className="relative flex size-7 items-center justify-center" aria-hidden>
            <span className="absolute inset-0 rounded-full border border-primary/70" />
            <span className="absolute inset-1.5 rounded-full border border-primary/40" />
            <span className="size-1.5 rounded-full bg-primary shadow-[0_0_8px_var(--primary)]" />
          </span>
          <span className="hidden font-display text-2xl leading-none tracking-tight sm:block">Orrery</span>
        </a>
        <nav aria-label="Main" className="flex min-w-0 items-center">
          <a href="#/home" aria-current={isHome ? 'page' : undefined} className={cn(tab, isHome && 'text-foreground')}>
            <HouseIcon className="size-4" />
            <span className="hidden md:inline">Home</span>
            {isHome && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />}
          </a>
          {ORBITS.map((o) => {
            const on = o.id === orbit?.id;
            const signal = strongest(o.items.map((i) => signalOf(i.path)));
            return (
              <Tooltip key={o.id}>
                <TooltipTrigger asChild>
                  <a href={`#${lastPage.get(o.id) ?? o.items[0]!.path}`} aria-current={on ? 'page' : undefined} className={cn(tab, on && 'text-foreground')}>
                    {o.label}
                    {signal && (
                      <span
                        aria-hidden
                        className={cn(
                          'size-1.5 rounded-full',
                          signal.tone === 'error'
                            ? 'bg-bad'
                            : signal.tone === 'attention'
                              ? 'bg-warn animate-pulse'
                              : signal.tone === 'ready'
                                ? 'bg-ok'
                                : 'bg-info',
                        )}
                      />
                    )}
                    {on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />}
                  </a>
                </TooltipTrigger>
                <TooltipContent>{o.hint}</TooltipContent>
              </Tooltip>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <button
            data-slot="plain"
            type="button"
            onClick={onSearch}
            className="flex h-8 cursor-pointer items-center gap-2 rounded-md border bg-background/60 px-2.5 text-xs text-muted-foreground transition-colors hover:border-input hover:text-foreground"
          >
            <SearchIcon className="size-3.5" />
            <span className="hidden lg:inline">Go to...</span>
            <kbd className="hidden rounded border px-1 font-mono text-[10px] lg:inline">Ctrl K</kbd>
          </button>
          {tools}
        </div>
      </div>
      {orbit && (
        <nav aria-label={orbit.label} className="flex h-10 items-center gap-1 overflow-x-auto border-t border-border/60 px-4">
          {orbit.items.map((i) => {
            const signal = signalOf(i.path);
            const on = sub?.path === i.path;
            return (
              <a
                key={i.path}
                href={`#${i.path}`}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'flex h-7 items-center gap-2 rounded-md px-2.5 text-[13px] whitespace-nowrap text-muted-foreground no-underline transition-colors hover:bg-accent/60 hover:text-foreground hover:no-underline [&>svg]:size-3.5 [&>svg]:shrink-0',
                  on && 'bg-accent text-foreground [&>svg]:text-primary',
                )}
              >
                {i.icon}
                {i.label}
                {signal && <NavBadge signal={signal} />}
              </a>
            );
          })}
        </nav>
      )}
    </div>
  );
}

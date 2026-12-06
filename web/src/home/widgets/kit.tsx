import type { ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import type { WidgetSize } from '../catalog';
import type { Source } from '../data';

/** What every widget receives; it draws only its body, the frame (title, menu, size) belongs to the Home page. */
export interface WidgetProps {
  size: WidgetSize;
  /** Row limit chosen in the widget settings; each widget has its own default when unset. */
  rows?: number;
  navigate: (path: string) => void;
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

export const TONE_TEXT: Record<Tone, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', info: 'text-info', muted: 'text-muted-foreground' };
export const TONE_BG: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', info: 'bg-info', muted: 'bg-muted-foreground/50' };

export function Dot({ tone, pulse, className }: { tone: Tone; pulse?: boolean; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-1.5 shrink-0 rounded-full', TONE_BG[tone], pulse && 'animate-pulse', className)} />;
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[11px] tracking-tight text-muted-foreground tabular-nums', className)}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="flex min-h-24 flex-1 items-center justify-center px-4 py-6 text-center text-xs text-muted-foreground">{children}</div>;
}

/** Shows what a source has to say while it has nothing to show yet: loading, an error, or the empty message. */
export function Gate<T>({ source, empty, children }: { source: Source<T>; empty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (source.data === undefined) {
    return source.error ? (
      <Empty>
        <span className="text-bad">{source.error}</span>
      </Empty>
    ) : (
      <Empty>
        <Spinner className="size-4" />
      </Empty>
    );
  }
  return <>{empty?.(source.data) ? null : children(source.data)}</>;
}

/** A clickable row: the whole line goes to a page, with hover and keyboard focus. */
export function Line({ onClick, children, className }: { onClick?: () => void; children: ReactNode; className?: string }) {
  const base = 'flex min-w-0 items-center gap-2.5 px-3.5 py-2 text-left';
  return onClick ? (
    <button
      data-slot="plain"
      type="button"
      onClick={onClick}
      className={cn(base, 'w-full cursor-pointer transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none', className)}
    >
      {children}
    </button>
  ) : (
    <div className={cn(base, className)}>{children}</div>
  );
}

export const List = ({ children }: { children: ReactNode }) => <div className="flex flex-col divide-y divide-border/70">{children}</div>;

export const limit = <T,>(list: T[], rows: number | undefined, fallback: number): T[] => list.slice(0, rows ?? fallback);

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The text of a count that is a headline: Instrument Serif, large. */
export function Big({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-display text-5xl leading-none tracking-tight tabular-nums', className)}>{children}</span>;
}

export function Bar({ value, tone = 'ok', marker }: { value: number; tone?: Tone; marker?: number }) {
  return (
    <div
      className="relative h-1.5 w-full overflow-hidden rounded-full bg-border"
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn('h-full rounded-full transition-[width]', TONE_BG[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      {marker !== undefined && <div className="absolute inset-y-0 w-px bg-foreground/70" style={{ left: `${Math.max(0, Math.min(100, marker))}%` }} />}
    </div>
  );
}

import { CheckIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { THEMES, type ThemeOption, useTheme } from '@/theme';

/** A miniature app drawn in the theme's own colours, font and corner radius (the card carries its data-theme). */
function Preview({ theme }: { theme: ThemeOption }) {
  return (
    <div data-theme={theme.id} className="flex h-24 overflow-hidden rounded-md border bg-background font-sans text-foreground">
      <div className="flex w-1/4 flex-col gap-1.5 border-r border-sidebar-border bg-sidebar p-2">
        <div className="h-1.5 w-full rounded-full bg-primary" />
        <div className="h-1.5 w-3/4 rounded-full bg-sidebar-accent" />
        <div className="h-1.5 w-2/3 rounded-full bg-sidebar-accent" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-2.5">
        <div className="text-xs font-semibold">Aa Heading</div>
        <div className="rounded-lg border bg-card px-2 py-1.5 text-[10px] text-muted-foreground">Card with some text</div>
        <div className="mt-auto flex gap-1.5">
          <span className="rounded-md bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">Button</span>
          <span className="rounded-md border px-2 py-0.5 text-[10px]">Cancel</span>
        </div>
      </div>
    </div>
  );
}

export function AppearanceSettings() {
  const [theme, setTheme] = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
      {THEMES.map((t) => {
        const on = t.id === theme.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={on}
            data-slot="theme-card"
            onClick={() => setTheme(t.id)}
            className={cn(
              'flex h-auto cursor-pointer flex-col items-stretch gap-3 rounded-xl border bg-card p-3 text-left text-card-foreground transition-colors hover:bg-accent',
              on && 'border-primary ring-2 ring-primary/30',
            )}
          >
            <Preview theme={t} />
            <div className="flex items-start gap-2 px-1 pb-1">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{t.label}</span>
                <span className="text-xs font-normal whitespace-normal text-muted-foreground">{t.description}</span>
              </div>
              {on && <CheckIcon className="size-4 shrink-0 text-primary" />}
            </div>
          </button>
        );
      })}
    </div>
  );
}

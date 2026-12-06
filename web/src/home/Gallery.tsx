import { PlusIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CATEGORIES, WIDGETS, type WidgetDef } from './catalog';
import { TEMPLATES } from './templates';
import type { LayoutTemplate } from './model';

export type GalleryMode = { kind: 'add' } | { kind: 'replace'; itemId: string; current: string };

function WidgetCard({ def, label, onPick, disabled }: { def: WidgetDef; label: string; onPick: () => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-semibold">{def.title}</span>
        <Badge variant="outline" className="font-mono text-[10px] font-normal">
          {def.source}
        </Badge>
      </div>
      <p className="flex-1 text-xs text-muted-foreground">{def.description}</p>
      <Button size="xs" variant="secondary" className="self-start" disabled={disabled} onClick={onPick}>
        {!disabled && <PlusIcon />} {label}
      </Button>
    </div>
  );
}

/** Where widgets are picked: the whole catalog by category, or ready-made layouts. Used to add a widget and to replace one. */
export function Gallery({
  mode,
  onClose,
  onPick,
  onTemplate,
}: {
  mode?: GalleryMode;
  onClose: () => void;
  onPick: (widget: string) => void;
  /** Applies a template to the open layout (add mode) or makes a new layout from it. */
  onTemplate?: (t: LayoutTemplate, asNew: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'widgets' | 'layouts'>('widgets');
  const needle = query.trim().toLowerCase();
  const replacing = mode?.kind === 'replace';
  const match = (w: WidgetDef): boolean => !needle || `${w.title} ${w.description} ${w.source} ${w.category}`.toLowerCase().includes(needle);
  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{replacing ? 'Replace this widget' : 'Add to Home'}</DialogTitle>
          <DialogDescription>
            {replacing
              ? 'Pick what goes in this place. The size is kept when the new widget allows it.'
              : 'Widgets show live data from the rest of Orrery. Add as many as you like.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search widgets" className="pl-8" autoFocus />
          </div>
          {!replacing && (
            <div className="flex rounded-md border p-0.5" role="tablist">
              {(['widgets', 'layouts'] as const).map((t) => (
                <button
                  data-slot="plain"
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`cursor-pointer rounded px-3 py-1 text-xs font-medium capitalize ${tab === t ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>
        {tab === 'widgets' || replacing ? (
          <div className="flex flex-col gap-5">
            {CATEGORIES.map((c) => {
              const list = WIDGETS.filter((w) => w.category === c && match(w));
              return (
                list.length > 0 && (
                  <section key={c} className="flex flex-col gap-2">
                    <h4 className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">{c}</h4>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {list.map((w) => (
                        <WidgetCard
                          key={w.id}
                          def={w}
                          label={replacing ? (mode.current === w.id ? 'In use here' : 'Use this') : 'Add'}
                          disabled={replacing && mode.current === w.id}
                          onPick={() => onPick(w.id)}
                        />
                      ))}
                    </div>
                  </section>
                )
              );
            })}
            {!WIDGETS.some(match) && <p className="py-6 text-center text-sm text-muted-foreground">No widget matches "{query}".</p>}
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {TEMPLATES.filter((t) => !needle || `${t.name} ${t.description}`.toLowerCase().includes(needle)).map((t) => (
              <div key={t.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
                <span className="text-[13px] font-semibold">{t.name}</span>
                <p className="text-xs text-muted-foreground">{t.description}</p>
                <p className="font-mono text-[10px] text-muted-foreground">{t.items.map(([w]) => w).join(' · ')}</p>
                <div className="flex gap-2">
                  <Button size="xs" variant="secondary" onClick={() => onTemplate?.(t, true)}>
                    New layout
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => onTemplate?.(t, false)}>
                    Replace this layout
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

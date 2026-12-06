import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EllipsisIcon,
  GripVerticalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCcwIcon,
  RepeatIcon,
  SlidersHorizontalIcon,
  StarIcon,
  Trash2Icon,
  UploadIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { type WidgetSize, SIZES, WIDGET_BY_ID, WIDGETS } from './catalog';
import { Gallery, type GalleryMode } from './Gallery';
import { ImportDialog, NameDialog, WidgetSettings } from './Dialogs';
import {
  type Layout,
  type LayoutItem,
  addLayout,
  addWidget,
  applyTemplate,
  deleteLayout,
  duplicateLayout,
  exportLayout,
  layoutFromTemplate,
  moveItem,
  newId,
  removeItem,
  renameLayout,
  replaceItem,
  resizeItem,
  setActive,
  setDefault,
  updateItem,
} from './model';
import { update, undo, useHome } from './store';
import { TEMPLATE_BY_ID } from './templates';
import { WIDGET_VIEW } from './widgets/registry';

const SPAN_CLASS: Record<WidgetSize, string> = {
  S: 'col-span-6 xl:col-span-3',
  M: 'col-span-12 md:col-span-6 xl:col-span-4',
  L: 'col-span-12 xl:col-span-8',
  XL: 'col-span-12',
};

const SIZE_NAME: Record<WidgetSize, string> = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Full width' };

function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'layout'}.orrery-home.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

interface FrameProps {
  item: LayoutItem;
  index: number;
  count: number;
  editing: boolean;
  navigate: (p: string) => void;
  dragging?: string;
  over?: string;
  onDragStart: (id: string) => void;
  onDragOver: (id: string) => void;
  onDrop: (id: string) => void;
  onDragEnd: () => void;
  onChange: (change: 'remove' | 'earlier' | 'later' | 'replace' | 'settings') => void;
  onSize: (size: WidgetSize) => void;
  onSwitch: (widget: string) => void;
}

function Frame({ item, index, count, editing, navigate, dragging, over, onDragStart, onDragOver, onDrop, onDragEnd, onChange, onSize, onSwitch }: FrameProps) {
  const def = WIDGET_BY_ID[item.widget]!;
  const view = WIDGET_VIEW[item.widget];
  const Body = view?.component;
  const group = def.group ? WIDGETS.filter((w) => w.group === def.group) : [];
  const title = item.title ?? def.title;
  return (
    <section
      aria-label={title}
      draggable={editing}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', item.id);
        onDragStart(item.id);
      }}
      onDragOver={(e) => {
        if (editing && dragging) {
          e.preventDefault();
          onDragOver(item.id);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(item.id);
      }}
      onDragEnd={onDragEnd}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-[box-shadow,opacity]',
        SPAN_CLASS[item.size],
        editing && 'cursor-grab ring-1 ring-dashed ring-input',
        dragging === item.id && 'opacity-40',
        over === item.id && dragging !== item.id && 'ring-2 ring-primary',
      )}
    >
      <header className="flex min-h-10 flex-wrap items-center gap-x-2 border-b px-3.5 py-1.5">
        {editing && <GripVerticalIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        <h3 className="min-w-16 flex-1 truncate font-mono text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{title}</h3>
        {!editing && group.length > 1 && (
          <div className="flex rounded-md bg-background/60 p-0.5" role="tablist" aria-label="View">
            {group.map((g) => (
              <button
                data-slot="plain"
                key={g.id}
                type="button"
                role="tab"
                aria-selected={g.id === item.widget}
                onClick={() => g.id !== item.widget && onSwitch(g.id)}
                className={cn(
                  'cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                  g.id === item.widget ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {g.title}
              </button>
            ))}
          </div>
        )}
        {!editing && view?.path && (
          <Button variant="ghost" size="icon-sm" className="size-7" aria-label={`Open ${def.title}`} title="Open the page" onClick={() => navigate(view.path!)}>
            <ArrowUpRightIcon />
          </Button>
        )}
        {editing && (
          <div className="ml-auto flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7"
              aria-label="Move earlier"
              title="Move earlier"
              disabled={index === 0}
              onClick={() => onChange('earlier')}
            >
              <ArrowLeftIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7"
              aria-label="Move later"
              title="Move later"
              disabled={index === count - 1}
              onClick={() => onChange('later')}
            >
              <ArrowRightIcon />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" className="h-7 font-mono" aria-label="Size" disabled={def.sizes.length < 2}>
                  {item.size}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Size</DropdownMenuLabel>
                {SIZES.filter((s) => def.sizes.includes(s)).map((s) => (
                  <DropdownMenuItem key={s} onSelect={() => onSize(s)}>
                    {item.size === s ? <CheckIcon /> : <span className="size-4" />} {SIZE_NAME[s]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7"
              aria-label="Replace with another widget"
              title="Replace with another widget"
              onClick={() => onChange('replace')}
            >
              <RepeatIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" className="size-7" aria-label="Widget settings" title="Settings" onClick={() => onChange('settings')}>
              <SlidersHorizontalIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" className="size-7 hover:text-bad" aria-label="Remove" title="Remove" onClick={() => onChange('remove')}>
              <XIcon />
            </Button>
          </div>
        )}
      </header>
      <div className={cn('flex min-h-0 flex-1 flex-col', editing && 'pointer-events-none opacity-70 select-none')} inert={editing}>
        {Body ? (
          <Body size={item.size} rows={item.rows} navigate={navigate} />
        ) : (
          <div className="p-4 text-xs text-muted-foreground">This widget is not available.</div>
        )}
      </div>
    </section>
  );
}

function LayoutTab({ layout, active, isDefault, onClick }: { layout: Layout; active: boolean; isDefault: boolean; onClick: () => void }) {
  return (
    <button
      data-slot="plain"
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] whitespace-nowrap transition-colors',
        active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
      )}
    >
      {layout.name}
      {isDefault && <StarIcon className="size-3 text-primary" aria-label="Opens first" />}
    </button>
  );
}

export function HomePage({ navigate }: { navigate: (p: string) => void }) {
  const { state, canUndo } = useHome();
  const layout = state.layouts.find((l) => l.id === state.activeId) ?? state.layouts[0]!;
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState<GalleryMode>();
  const [settings, setSettings] = useState<string>();
  const [dialog, setDialog] = useState<'rename' | 'new' | 'import'>();
  const [dragging, setDragging] = useState<string>();
  const [over, setOver] = useState<string>();
  const [notice, setNotice] = useState<string>();

  // Home opens on the layout chosen as the default, not on the one that was last looked at.
  useEffect(() => {
    update((s) => setActive(s, s.defaultId), { undoable: false });
  }, []);

  const change = (fn: Parameters<typeof update>[0]): void => update(fn);
  const act = (item: LayoutItem, index: number, what: 'remove' | 'earlier' | 'later' | 'replace' | 'settings'): void => {
    if (what === 'remove') {
      change((s) => removeItem(s, layout.id, item.id));
    } else if (what === 'earlier') {
      change((s) => moveItem(s, layout.id, item.id, index - 1));
    } else if (what === 'later') {
      change((s) => moveItem(s, layout.id, item.id, index + 1));
    } else if (what === 'replace') {
      setGallery({ kind: 'replace', itemId: item.id, current: item.widget });
    } else {
      setSettings(item.id);
    }
  };
  const settingsItem = layout.items.find((i) => i.id === settings);
  const clearDrag = (): void => {
    setDragging(undefined);
    setOver(undefined);
  };
  const drop = (targetId: string): void => {
    const to = layout.items.findIndex((i) => i.id === targetId);
    if (dragging && to >= 0 && dragging !== targetId) {
      change((s) => moveItem(s, layout.id, dragging, to));
    }
    clearDrag();
  };
  const template = layout.template ? TEMPLATE_BY_ID[layout.template] : undefined;

  const menu = (label: string, icon: ReactNode, run: () => void, destructive?: boolean) => (
    <DropdownMenuItem variant={destructive ? 'destructive' : 'default'} onSelect={run}>
      {icon} {label}
    </DropdownMenuItem>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-5 px-4 py-6 sm:px-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
            {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </span>
          <h1 className="font-display text-4xl leading-none tracking-tight sm:text-5xl">{greeting()}.</h1>
        </div>
        <div className="flex items-center gap-1.5">
          {canUndo && (
            <Button variant="ghost" size="sm" onClick={undo} title="Undo the last change to the layout">
              <Undo2Icon /> Undo
            </Button>
          )}
          {editing && (
            <Button variant="secondary" size="sm" onClick={() => setGallery({ kind: 'add' })}>
              <PlusIcon /> Add widget
            </Button>
          )}
          <Button variant={editing ? 'default' : 'outline'} size="sm" aria-pressed={editing} onClick={() => setEditing(!editing)}>
            {editing ? <CheckIcon /> : <PencilIcon />} {editing ? 'Done' : 'Customize'}
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-1 border-b pb-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto" role="tablist" aria-label="Layouts">
          {state.layouts.map((l) => (
            <LayoutTab
              key={l.id}
              layout={l}
              active={l.id === layout.id}
              isDefault={l.id === state.defaultId}
              onClick={() => update((s) => setActive(s, l.id), { undoable: false })}
            />
          ))}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="New layout" title="New layout" onClick={() => setDialog('new')}>
          <PlusIcon />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Layout menu" title="Layout menu">
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel>{layout.name}</DropdownMenuLabel>
            {menu('Rename', <PencilIcon />, () => setDialog('rename'))}
            {menu('Duplicate', <CopyIcon />, () => change((s) => duplicateLayout(s, layout.id)))}
            {menu(layout.id === state.defaultId ? 'Opens first' : 'Open this one first', <StarIcon />, () => change((s) => setDefault(s, layout.id)))}
            {template && menu(`Reset to ${template.name}`, <RefreshCcwIcon />, () => change((s) => applyTemplate(s, layout.id, template)))}
            <DropdownMenuSeparator />
            {menu('Export to a file', <DownloadIcon />, () => download(layout.name, exportLayout(layout)))}
            {menu('Import a layout', <UploadIcon />, () => setDialog('import'))}
            <DropdownMenuSeparator />
            {state.layouts.length > 1 && menu('Delete this layout', <Trash2Icon />, () => change((s) => deleteLayout(s, layout.id)), true)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-md border px-3 py-2 text-xs text-muted-foreground" role="status">
          {notice}
          <button data-slot="plain" type="button" className="cursor-pointer text-primary" onClick={() => setNotice(undefined)}>
            Dismiss
          </button>
        </div>
      )}

      {layout.items.length ? (
        <div className="grid grid-cols-12 items-start gap-4">
          {layout.items.map((item, i) => (
            <Frame
              key={item.id}
              item={item}
              index={i}
              count={layout.items.length}
              editing={editing}
              navigate={navigate}
              dragging={dragging}
              over={over}
              onDragStart={setDragging}
              onDragOver={setOver}
              onDrop={drop}
              onDragEnd={clearDrag}
              onChange={(what) => act(item, i, what)}
              onSize={(size) => change((s) => resizeItem(s, layout.id, item.id, size))}
              onSwitch={(widget) => change((s) => replaceItem(s, layout.id, item.id, widget))}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <p className="text-sm text-muted-foreground">This layout is empty.</p>
          <Button
            size="sm"
            onClick={() => {
              setEditing(true);
              setGallery({ kind: 'add' });
            }}
          >
            <PlusIcon /> Add a widget
          </Button>
        </div>
      )}

      <Gallery
        mode={gallery}
        onClose={() => setGallery(undefined)}
        onPick={(widget) => {
          if (gallery?.kind === 'replace') {
            change((s) => replaceItem(s, layout.id, gallery.itemId, widget));
          } else {
            change((s) => addWidget(s, layout.id, widget));
          }
          setGallery(undefined);
        }}
        onTemplate={(t, asNew) => {
          if (asNew) {
            change((s) => addLayout(s, layoutFromTemplate(t, newId('layout'))));
          } else {
            change((s) => applyTemplate(s, layout.id, t));
          }
          setGallery(undefined);
        }}
      />
      <WidgetSettings
        item={settingsItem}
        onClose={() => setSettings(undefined)}
        onSave={(patch) => settingsItem && change((s) => updateItem(s, layout.id, settingsItem.id, patch))}
      />
      <NameDialog
        open={dialog === 'rename'}
        title="Rename layout"
        initial={layout.name}
        action="Rename"
        onClose={() => setDialog(undefined)}
        onSave={(name) => change((s) => renameLayout(s, layout.id, name))}
      />
      <NameDialog
        open={dialog === 'new'}
        title="New layout"
        initial=""
        action="Create"
        onClose={() => setDialog(undefined)}
        onSave={(name) => {
          change((s) => addLayout(s, { id: newId('layout'), name: name.trim(), items: [] }));
          setEditing(true);
        }}
      />
      <ImportDialog
        open={dialog === 'import'}
        onClose={() => setDialog(undefined)}
        onImport={(l, skipped) => {
          change((s) => addLayout(s, l));
          setNotice(
            skipped
              ? `Imported "${l.name}". ${skipped} ${skipped === 1 ? 'widget' : 'widgets'} this version does not know ${skipped === 1 ? 'was' : 'were'} left out.`
              : `Imported "${l.name}".`,
          );
        }}
      />
    </div>
  );
}

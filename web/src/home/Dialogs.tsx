import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { WIDGET_BY_ID } from './catalog';
import { type LayoutItem, MAX_ROWS, MIN_ROWS, parseLayout, type Layout } from './model';

export function WidgetSettings({
  item,
  onClose,
  onSave,
}: {
  item?: LayoutItem;
  onClose: () => void;
  onSave: (patch: { title?: string; rows?: number }) => void;
}) {
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      {item && <SettingsBody key={item.id} item={item} onClose={onClose} onSave={onSave} />}
    </Dialog>
  );
}

function SettingsBody({ item, onClose, onSave }: { item: LayoutItem; onClose: () => void; onSave: (patch: { title?: string; rows?: number }) => void }) {
  const def = WIDGET_BY_ID[item.widget]!;
  const [title, setTitle] = useState(item.title ?? '');
  const [rows, setRows] = useState(item.rows ?? 0);
  return (
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>{def.title} settings</DialogTitle>
        <DialogDescription>{def.description}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="widget-title">Title</Label>
        <Input id="widget-title" value={title} maxLength={60} placeholder={def.title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      {def.rows && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="widget-rows">Rows to show</Label>
          <div className="flex items-center gap-3">
            <input
              data-slot="plain"
              id="widget-rows"
              type="range"
              min={MIN_ROWS}
              max={MAX_ROWS}
              value={rows || 5}
              onChange={(e) => setRows(Number(e.target.value))}
              className="flex-1 accent-primary"
            />
            <span className="w-6 text-right font-mono text-xs tabular-nums">{rows || 'auto'}</span>
          </div>
          <button data-slot="plain" type="button" className="cursor-pointer self-start text-xs text-primary hover:underline" onClick={() => setRows(0)}>
            Use the default
          </button>
        </div>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            onSave({ title, rows: rows || undefined });
            onClose();
          }}
        >
          Save
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function NameDialog({
  open,
  title,
  initial,
  action,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  initial: string;
  action: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && <NameBody title={title} initial={initial} action={action} onClose={onClose} onSave={onSave} />}
    </Dialog>
  );
}

function NameBody({
  title,
  initial,
  action,
  onClose,
  onSave,
}: {
  title: string;
  initial: string;
  action: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  const save = (): void => {
    if (name.trim()) {
      onSave(name);
      onClose();
    }
  };
  return (
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <Input value={name} maxLength={40} autoFocus aria-label="Name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!name.trim()} onClick={save}>
          {action}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function ImportDialog({ open, onClose, onImport }: { open: boolean; onClose: () => void; onImport: (layout: Layout, skipped: number) => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && <ImportBody onClose={onClose} onImport={onImport} />}
    </Dialog>
  );
}

function ImportBody({ onClose, onImport }: { onClose: () => void; onImport: (layout: Layout, skipped: number) => void }) {
  const [text, setText] = useState('');
  const parsed = text.trim() ? parseLayout(text) : undefined;
  const failure = parsed && 'error' in parsed ? parsed.error : undefined;
  const readFile = async (file?: File): Promise<void> => {
    if (file) {
      setText(await file.text());
    }
  };
  return (
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>Import a layout</DialogTitle>
        <DialogDescription>
          Paste the contents of a layout file, or choose the file. It is added as a new layout; nothing you have is changed.
        </DialogDescription>
      </DialogHeader>
      <input
        data-slot="plain"
        type="file"
        accept="application/json,.json"
        aria-label="Layout file"
        className="text-xs"
        onChange={(e) => void readFile(e.target.files?.[0])}
      />
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        placeholder='{ "kind": "orrery-home-layout", ... }'
        className="font-mono text-xs"
      />
      {failure && <p className="text-xs text-bad">{failure}</p>}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!parsed || !!failure}
          onClick={() => {
            if (parsed && 'layout' in parsed) {
              onImport(parsed.layout, parsed.skipped);
              onClose();
            }
          }}
        >
          Import
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

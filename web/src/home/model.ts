import { type WidgetSize, WIDGET_BY_ID, SIZES, isWidget, sizeFor } from './catalog';

/** One widget placed on a layout. `title` and `rows` are the only per-widget settings. */
export interface LayoutItem {
  id: string;
  widget: string;
  size: WidgetSize;
  title?: string;
  rows?: number;
}

export interface Layout {
  id: string;
  name: string;
  items: LayoutItem[];
  /** The built-in template this layout started from, so it can be reset to it. */
  template?: string;
}

export interface HomeState {
  layouts: Layout[];
  activeId: string;
  /** Opened when Home loads. */
  defaultId: string;
}

export interface LayoutTemplate {
  id: string;
  name: string;
  description: string;
  /** Widget id and size, in order. */
  items: [string, WidgetSize?][];
}

export const MIN_ROWS = 3;
export const MAX_ROWS = 12;

let counter = 0;
export const newId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function itemsOf(spec: LayoutTemplate['items']): LayoutItem[] {
  return spec.map(([widget, size]) => ({ id: newId('w'), widget, size: sizeFor(widget, size) }));
}

export function layoutFromTemplate(t: LayoutTemplate, id = t.id, name = t.name): Layout {
  return { id, name, template: t.id, items: itemsOf(t.items) };
}

const findLayout = (s: HomeState, id: string): Layout | undefined => s.layouts.find((l) => l.id === id);

function withLayout(s: HomeState, id: string, change: (l: Layout) => Layout): HomeState {
  if (!findLayout(s, id)) {
    return s;
  }
  return { ...s, layouts: s.layouts.map((l) => (l.id === id ? change(l) : l)) };
}

export function addWidget(s: HomeState, layoutId: string, widget: string, size?: WidgetSize, at?: number): HomeState {
  if (!isWidget(widget)) {
    return s;
  }
  return withLayout(s, layoutId, (l) => {
    const item: LayoutItem = { id: newId('w'), widget, size: sizeFor(widget, size) };
    const items = [...l.items];
    items.splice(at === undefined ? items.length : Math.max(0, Math.min(at, items.length)), 0, item);
    return { ...l, items };
  });
}

export function removeItem(s: HomeState, layoutId: string, itemId: string): HomeState {
  return withLayout(s, layoutId, (l) => ({ ...l, items: l.items.filter((i) => i.id !== itemId) }));
}

/** Moves an item so it ends up at index `to` of the list. */
export function moveItem(s: HomeState, layoutId: string, itemId: string, to: number): HomeState {
  return withLayout(s, layoutId, (l) => {
    const from = l.items.findIndex((i) => i.id === itemId);
    if (from < 0) {
      return l;
    }
    const items = [...l.items];
    const [item] = items.splice(from, 1);
    items.splice(Math.max(0, Math.min(to, items.length)), 0, item!);
    return { ...l, items };
  });
}

export function resizeItem(s: HomeState, layoutId: string, itemId: string, size: WidgetSize): HomeState {
  return withLayout(s, layoutId, (l) => ({
    ...l,
    items: l.items.map((i) => (i.id === itemId && WIDGET_BY_ID[i.widget]?.sizes.includes(size) ? { ...i, size } : i)),
  }));
}

/** Puts another widget in the same slot; the settings of the old one do not apply to the new one. */
export function replaceItem(s: HomeState, layoutId: string, itemId: string, widget: string): HomeState {
  if (!isWidget(widget)) {
    return s;
  }
  return withLayout(s, layoutId, (l) => ({
    ...l,
    items: l.items.map((i) => (i.id === itemId ? { id: i.id, widget, size: sizeFor(widget, i.size) } : i)),
  }));
}

export function updateItem(s: HomeState, layoutId: string, itemId: string, patch: Partial<Pick<LayoutItem, 'title' | 'rows'>>): HomeState {
  return withLayout(s, layoutId, (l) => ({
    ...l,
    items: l.items.map((i) => {
      if (i.id !== itemId) {
        return i;
      }
      const next = { ...i, ...patch };
      if (!next.title?.trim()) {
        delete next.title;
      }
      if (next.rows !== undefined) {
        next.rows = Math.max(MIN_ROWS, Math.min(MAX_ROWS, Math.round(next.rows)));
      }
      return next;
    }),
  }));
}

export function addLayout(s: HomeState, layout: Layout): HomeState {
  return { ...s, layouts: [...s.layouts, layout], activeId: layout.id };
}

export function duplicateLayout(s: HomeState, id: string): HomeState {
  const l = findLayout(s, id);
  if (!l) {
    return s;
  }
  return addLayout(s, { ...l, id: newId('layout'), name: `${l.name} copy`, items: l.items.map((i) => ({ ...i, id: newId('w') })) });
}

export function renameLayout(s: HomeState, id: string, name: string): HomeState {
  const clean = name.trim();
  return clean ? withLayout(s, id, (l) => ({ ...l, name: clean })) : s;
}

/** The last layout cannot be deleted; deleting the open or default one moves both to the first that is left. */
export function deleteLayout(s: HomeState, id: string): HomeState {
  if (s.layouts.length < 2 || !findLayout(s, id)) {
    return s;
  }
  const layouts = s.layouts.filter((l) => l.id !== id);
  const fallback = layouts[0]!.id;
  return { layouts, activeId: s.activeId === id ? fallback : s.activeId, defaultId: s.defaultId === id ? fallback : s.defaultId };
}

export function setDefault(s: HomeState, id: string): HomeState {
  return findLayout(s, id) ? { ...s, defaultId: id } : s;
}

export function setActive(s: HomeState, id: string): HomeState {
  return findLayout(s, id) ? { ...s, activeId: id } : s;
}

/** Replaces the widgets of a layout with those of a template. */
export function applyTemplate(s: HomeState, layoutId: string, t: LayoutTemplate): HomeState {
  return withLayout(s, layoutId, (l) => ({ ...l, template: t.id, items: itemsOf(t.items) }));
}

/* ---------- storage, import and export ---------- */

function cleanItem(raw: unknown): LayoutItem | undefined {
  const r = raw as Partial<LayoutItem> | undefined;
  if (!r || typeof r.widget !== 'string' || !isWidget(r.widget)) {
    return undefined;
  }
  const item: LayoutItem = {
    id: typeof r.id === 'string' && r.id ? r.id : newId('w'),
    widget: r.widget,
    size: sizeFor(r.widget, SIZES.includes(r.size as WidgetSize) ? (r.size as WidgetSize) : undefined),
  };
  if (typeof r.title === 'string' && r.title.trim()) {
    item.title = r.title.trim().slice(0, 60);
  }
  if (typeof r.rows === 'number' && WIDGET_BY_ID[r.widget]?.rows) {
    item.rows = Math.max(MIN_ROWS, Math.min(MAX_ROWS, Math.round(r.rows)));
  }
  return item;
}

function cleanLayout(raw: unknown): Layout | undefined {
  const r = raw as Partial<Layout> | undefined;
  if (!r || typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !Array.isArray(r.items)) {
    return undefined;
  }
  const seen = new Set<string>();
  const items = r.items.flatMap((x) => {
    const item = cleanItem(x);
    if (!item) {
      return [];
    }
    if (seen.has(item.id)) {
      item.id = newId('w');
    }
    seen.add(item.id);
    return [item];
  });
  return { id: r.id, name: r.name.trim().slice(0, 40) || 'Layout', items, ...(typeof r.template === 'string' ? { template: r.template } : {}) };
}

/** Reads what was stored; anything unusable falls back to the starting state. Widgets that no longer exist are dropped. */
export function restore(raw: unknown, initial: () => HomeState): HomeState {
  const r = raw as Partial<HomeState> | undefined;
  const layouts = Array.isArray(r?.layouts) ? r.layouts.flatMap((l) => cleanLayout(l) ?? []) : [];
  if (!r || !layouts.length) {
    return initial();
  }
  const has = (id: unknown): id is string => typeof id === 'string' && layouts.some((l) => l.id === id);
  const defaultId = has(r.defaultId) ? r.defaultId : layouts[0]!.id;
  return { layouts, defaultId, activeId: has(r.activeId) ? r.activeId : defaultId };
}

const FILE_KIND = 'orrery-home-layout';

export function exportLayout(l: Layout): string {
  return JSON.stringify(
    { kind: FILE_KIND, version: 1, name: l.name, items: l.items.map(({ widget, size, title, rows }) => ({ widget, size, title, rows })) },
    null,
    2,
  );
}

/** A layout from a file or the clipboard; widgets this version does not know are skipped and counted. */
export function parseLayout(text: string): { layout: Layout; skipped: number } | { error: string } {
  let raw: { kind?: string; name?: string; items?: unknown[] };
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'This is not a layout file.' };
  }
  if (raw?.kind !== FILE_KIND || !Array.isArray(raw.items)) {
    return { error: 'This is not an Orrery layout file.' };
  }
  const items = raw.items.flatMap((x) => cleanItem(x) ?? []).map((i) => ({ ...i, id: newId('w') }));
  if (!items.length) {
    return { error: 'The file has no widget this version knows.' };
  }
  return {
    layout: { id: newId('layout'), name: (raw.name ?? 'Imported layout').toString().trim().slice(0, 40) || 'Imported layout', items },
    skipped: raw.items.length - items.length,
  };
}

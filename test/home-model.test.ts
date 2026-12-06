import { describe, expect, it } from 'vitest';
import { WIDGETS } from '../web/src/home/catalog';
import {
  type HomeState,
  addLayout,
  addWidget,
  deleteLayout,
  duplicateLayout,
  exportLayout,
  moveItem,
  parseLayout,
  removeItem,
  replaceItem,
  resizeItem,
  restore,
  updateItem,
} from '../web/src/home/model';
import { TEMPLATES, initialState } from '../web/src/home/templates';

const layoutOf = (s: HomeState, id = s.activeId) => s.layouts.find((l) => l.id === id)!;

describe('catalog and templates', () => {
  it('has unique widget ids with a default size they allow', () => {
    expect(new Set(WIDGETS.map((w) => w.id)).size).toBe(WIDGETS.length);
    WIDGETS.forEach((w) => expect(w.sizes).toContain(w.defaultSize));
  });

  it('only uses known widgets, in sizes they allow', () => {
    TEMPLATES.forEach((t) =>
      t.items.forEach(([id, size]) => {
        const def = WIDGETS.find((w) => w.id === id);
        expect(def, `${t.id}: ${id}`).toBeDefined();
        if (size) {
          expect(def!.sizes).toContain(size);
        }
      }),
    );
  });
});

describe('layout changes', () => {
  const s = initialState();
  const id = s.activeId;

  it('starts with three layouts and opens the first', () => {
    expect(s.layouts.map((l) => l.template)).toEqual(['sprint', 'oncall', 'developer']);
    expect(s.defaultId).toBe(id);
  });

  it('adds a widget at its default size, at the end or at a position', () => {
    const added = addWidget(s, id, 'rabbitmq');
    expect(layoutOf(added).items.at(-1)).toMatchObject({ widget: 'rabbitmq', size: 'M' });
    expect(layoutOf(addWidget(s, id, 'rabbitmq', 'L', 0)).items[0]).toMatchObject({ widget: 'rabbitmq', size: 'L' });
    expect(addWidget(s, id, 'nope')).toBe(s);
  });

  it('keeps a size the widget does not allow out', () => {
    expect(layoutOf(addWidget(s, id, 'stat-spend', 'XL')).items.at(-1)!.size).toBe('S');
  });

  it('moves, resizes and removes an item', () => {
    const items = layoutOf(s).items;
    const moved = moveItem(s, id, items[0]!.id, 2);
    expect(layoutOf(moved).items[2]!.id).toBe(items[0]!.id);
    expect(layoutOf(moved).items).toHaveLength(items.length);
    const pipeline = items.find((i) => i.widget === 'pipeline')!;
    expect(layoutOf(resizeItem(s, id, pipeline.id, 'L')).items.find((i) => i.id === pipeline.id)!.size).toBe('L');
    expect(layoutOf(resizeItem(s, id, pipeline.id, 'S')).items.find((i) => i.id === pipeline.id)!.size).toBe('XL');
    expect(layoutOf(removeItem(s, id, pipeline.id)).items.some((i) => i.id === pipeline.id)).toBe(false);
  });

  it('replaces a widget in place and drops its settings', () => {
    const pipeline = layoutOf(s).items.find((i) => i.widget === 'pipeline')!;
    const set = updateItem(s, id, pipeline.id, { title: 'Mine', rows: 4 });
    const replaced = replaceItem(set, id, pipeline.id, 'timeline');
    const item = layoutOf(replaced).items.find((i) => i.id === pipeline.id)!;
    expect(item).toEqual({ id: pipeline.id, widget: 'timeline', size: 'XL' });
    expect(layoutOf(replaced).items.map((i) => i.id)).toEqual(layoutOf(s).items.map((i) => i.id));
  });

  it('clamps rows and clears an empty title', () => {
    const item = layoutOf(s).items.find((i) => i.widget === 'pipeline')!;
    const a = layoutOf(updateItem(s, id, item.id, { rows: 99, title: '  ' })).items.find((i) => i.id === item.id)!;
    expect(a.rows).toBe(12);
    expect(a.title).toBeUndefined();
  });

  it('duplicates a layout with new ids, and never deletes the last one', () => {
    const copy = duplicateLayout(s, id);
    expect(copy.layouts).toHaveLength(4);
    const dup = layoutOf(copy);
    expect(dup.id).not.toBe(id);
    expect(dup.items.map((i) => i.id).some((x) => layoutOf(s).items.some((o) => o.id === x))).toBe(false);
    let left = copy;
    for (const l of copy.layouts.slice(1)) {
      left = deleteLayout(left, l.id);
    }
    expect(left.layouts).toHaveLength(1);
    expect(deleteLayout(left, left.layouts[0]!.id)).toBe(left);
  });

  it('moves the open and default layout when it is deleted', () => {
    const next = deleteLayout(s, s.defaultId);
    expect(next.layouts.some((l) => l.id === next.activeId)).toBe(true);
    expect(next.defaultId).toBe(next.activeId);
  });
});

describe('storage and files', () => {
  it('restores a stored state, dropping widgets that no longer exist', () => {
    const stored = {
      layouts: [
        {
          id: 'a',
          name: 'A',
          items: [
            { id: 'x', widget: 'gone', size: 'M' },
            { id: 'y', widget: 'pipeline', size: 'S', rows: 50 },
          ],
        },
      ],
      activeId: 'zzz',
      defaultId: 'a',
    };
    const s = restore(stored, initialState);
    expect(s.layouts[0]!.items).toEqual([{ id: 'y', widget: 'pipeline', size: 'XL', rows: 12 }]);
    expect(s.activeId).toBe('a');
  });

  it('falls back to the starting state for anything unusable', () => {
    expect(restore(null, initialState).layouts).toHaveLength(3);
    expect(restore({ layouts: 5 }, initialState).layouts).toHaveLength(3);
    expect(restore({ layouts: [] }, initialState).layouts).toHaveLength(3);
  });

  it('round-trips a layout through export and import as a new layout', () => {
    const s = initialState();
    const exported = exportLayout(s.layouts[0]!);
    const parsed = parseLayout(exported);
    expect('layout' in parsed).toBe(true);
    if ('layout' in parsed) {
      expect(parsed.layout.items.map((i) => i.widget)).toEqual(s.layouts[0]!.items.map((i) => i.widget));
      expect(parsed.layout.id).not.toBe(s.layouts[0]!.id);
      expect(parsed.skipped).toBe(0);
      expect(addLayout(s, parsed.layout).layouts).toHaveLength(4);
    }
  });

  it('skips unknown widgets in a file and refuses other files', () => {
    const file = JSON.stringify({ kind: 'orrery-home-layout', name: 'X', items: [{ widget: 'pipeline' }, { widget: 'future-widget' }] });
    const parsed = parseLayout(file);
    expect('layout' in parsed && parsed.skipped).toBe(1);
    expect(parseLayout('nope')).toEqual({ error: 'This is not a layout file.' });
    expect(parseLayout('{"a":1}')).toHaveProperty('error');
    expect(parseLayout(JSON.stringify({ kind: 'orrery-home-layout', items: [{ widget: 'x' }] }))).toHaveProperty('error');
  });
});

import { useSyncExternalStore } from 'react';
import { type HomeState, restore } from './model';
import { initialState } from './templates';

/**
 * The layouts live in this browser (like the theme and the sessions panel), so they are kept in localStorage.
 * To use them somewhere else, export a layout from the layout menu and import it there.
 */
const KEY = 'orrery.home';
const UNDO_LIMIT = 30;

function load(): HomeState {
  try {
    return restore(JSON.parse(localStorage.getItem(KEY) ?? 'null'), initialState);
  } catch {
    return initialState();
  }
}

interface Snapshot {
  state: HomeState;
  canUndo: boolean;
}

let state = load();
const undos: HomeState[] = [];
let snapshot: Snapshot = { state, canUndo: false };
const listeners = new Set<() => void>();

function commit(next: HomeState): void {
  state = next;
  snapshot = { state, canUndo: undos.length > 0 };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the layouts still work until the page is closed.
  }
  listeners.forEach((l) => l());
}

/** Applies a change; the one before it can be brought back with `undo`. Choosing a layout (active) is not worth an undo step. */
export function update(change: (s: HomeState) => HomeState, opts: { undoable?: boolean } = { undoable: true }): void {
  const next = change(state);
  if (next === state) {
    return;
  }
  if (opts.undoable !== false) {
    undos.push(state);
    if (undos.length > UNDO_LIMIT) {
      undos.shift();
    }
  }
  commit(next);
}

export function undo(): void {
  const previous = undos.pop();
  if (previous) {
    // The layout the user is looking at stays open if it still exists.
    const keep = previous.layouts.some((l) => l.id === state.activeId) ? state.activeId : previous.activeId;
    commit({ ...previous, activeId: keep });
  }
}

export function useHome(): Snapshot {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
  );
}

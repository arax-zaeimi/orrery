import { useEffect, useSyncExternalStore } from 'react';
import { get, subscribeEvents } from '../api';

/**
 * Widgets on the Home screen ask for the same lists (runs, flows, pull requests). One shared store per endpoint
 * fetches each of them once, keeps it fresh from server events and drops the event listener when no widget uses it.
 */
export interface Source<T> {
  data?: T;
  error?: string;
  loading: boolean;
  reload: () => void;
}

interface Entry {
  snap: Source<unknown>;
  listeners: Set<() => void>;
  refs: number;
  unsub?: () => void;
  timer?: ReturnType<typeof setTimeout>;
  seq: number;
}

const entries = new Map<string, Entry>();

function entryOf(url: string): Entry {
  let e = entries.get(url);
  if (!e) {
    const entry: Entry = { snap: { loading: true, reload: () => fetchNow(url) }, listeners: new Set(), refs: 0, seq: 0 };
    e = entry;
    entries.set(url, entry);
  }
  return e;
}

function set(url: string, patch: Partial<Source<unknown>>): void {
  const e = entryOf(url);
  e.snap = { ...e.snap, ...patch };
  e.listeners.forEach((l) => l());
}

function fetchNow(url: string): void {
  const e = entryOf(url);
  const seq = ++e.seq;
  set(url, { loading: true });
  get<unknown>(url)
    .then((data) => seq === e.seq && set(url, { data, error: undefined, loading: false }))
    .catch((err: Error) => seq === e.seq && set(url, { error: err.message, loading: false }));
}

/** Events come in bursts (every message of a run); one refetch per burst is enough. */
function refetchSoon(url: string): void {
  const e = entryOf(url);
  clearTimeout(e.timer);
  e.timer = setTimeout(() => fetchNow(url), 400);
}

export function useSource<T>(url: string | undefined, topics: string[] = []): Source<T> {
  const key = url ?? '';
  const snap = useSyncExternalStore(
    (l) => {
      const e = entryOf(key);
      e.listeners.add(l);
      return () => e.listeners.delete(l);
    },
    () => entryOf(key).snap,
  );
  const topicKey = topics.join('|');
  useEffect(() => {
    if (!url) {
      return;
    }
    const e = entryOf(url);
    if (e.refs++ === 0) {
      fetchNow(url);
      const offs = topicKey ? topicKey.split('|').map((t) => subscribeEvents(t, () => refetchSoon(url))) : [];
      e.unsub = () => offs.forEach((off) => off());
    }
    return () => {
      if (--e.refs === 0) {
        e.unsub?.();
        e.unsub = undefined;
        clearTimeout(e.timer);
      }
    };
  }, [url, topicKey]);
  return snap as Source<T>;
}

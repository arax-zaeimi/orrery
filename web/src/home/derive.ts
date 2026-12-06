import type { Iteration, RunSnapshot, WorkItem } from '../types';
import type { Flow, FlowStep, StepKind } from '../pages/flows/shared';

/* Everything the Home widgets show that is worked out rather than read: kept free of React so it can be tested. */

export const STAGES = ['Plan', 'Build', 'Review', 'Verify', 'Release'] as const;
export type StageState = 'pending' | 'active' | 'waiting' | 'done' | 'failed';

const DONE = /^(done|closed|removed|completed|resolved)$/i;
const NOT_STARTED = /^(new|approved|to do|open|backlog|todo)$/i;

export const isDoneItem = (w: WorkItem): boolean =>
  w.stateCategory ? ['completed', 'removed', 'resolved'].includes(w.stateCategory.toLowerCase()) : DONE.test(w.state);
const isResolved = (w: WorkItem): boolean => (w.stateCategory ? w.stateCategory.toLowerCase() === 'resolved' : /^resolved$/i.test(w.state));
const isStarted = (w: WorkItem): boolean => (w.stateCategory ? w.stateCategory.toLowerCase() !== 'proposed' : !NOT_STARTED.test(w.state));

export const ACTIVE_RUN = ['queued', 'running', 'coding', 'reviewing', 'fixing', 'publishing', 'testing', 'subtasking', 'needsInput'];
export const isActiveRun = (r: RunSnapshot): boolean => ACTIVE_RUN.includes(r.status);

/* ---------- pipeline ---------- */

const STAGE_OF: Record<StepKind, number> = {
  implement: 1,
  'open-pr': 2,
  'pr-review': 2,
  merge: 2,
  'test-local': 3,
  'wait-dev': 3,
  'technical-test': 3,
  'deploy-stg': 4,
  'deploy-prd': 4,
  approval: 4,
};

export interface PipelineRow {
  id: number;
  key: string;
  title: string;
  type: string;
  url: string;
  assignee?: string;
  stages: StageState[];
  /** Index of the first stage that is not done; STAGES.length when everything is. */
  current: number;
  /** What the item is stuck on, in a few words. */
  waitsOn?: string;
  progress: { done: number; total: number };
  flowId?: string;
  done: boolean;
  /** Higher sorts first. */
  urgency: number;
}

function stageFromSteps(steps: FlowStep[]): { state: StageState; waitsOn?: string } {
  if (!steps.length) {
    return { state: 'pending' };
  }
  const failed = steps.find((s) => s.status === 'failed');
  if (failed) {
    return { state: 'failed', waitsOn: failed.error ?? failed.title };
  }
  const needs = steps.find((s) => s.status === 'attention' || s.status === 'waiting');
  if (needs) {
    return { state: 'waiting', waitsOn: needs.detail ?? needs.title };
  }
  if (steps.some((s) => s.status === 'running')) {
    return { state: 'active' };
  }
  if (steps.every((s) => s.status === 'done' || s.status === 'skipped')) {
    return { state: 'done' };
  }
  return steps.some((s) => s.status === 'done') ? { state: 'active' } : { state: 'pending' };
}

/** A flow already says which step each task is in, so the stages come from its steps. */
export function stagesFromFlow(flow: Flow): { stages: StageState[]; waitsOn?: string } {
  const per: FlowStep[][] = STAGES.map(() => []);
  flow.steps.forEach((s) => per[STAGE_OF[s.kind] ?? 1]!.push(s));
  const derived = per.map((steps) => stageFromSteps(steps));
  const stages = derived.map((d) => d.state);
  stages[0] = 'done';
  // A stage with no steps of its own is done when something after it has started.
  stages.forEach((s, i) => {
    if (i > 0 && s === 'pending' && !per[i]!.length && stages.slice(i + 1).some((x) => x !== 'pending')) {
      stages[i] = 'done';
    }
  });
  if (flow.status === 'done') {
    stages.fill('done');
  }
  return { stages, waitsOn: derived.find((d) => d.state === 'waiting' || d.state === 'failed')?.waitsOn };
}

function stagesFromItems(children: WorkItem[], runs: RunSnapshot[]): { stages: StageState[]; waitsOn?: string } {
  const stages: StageState[] = STAGES.map(() => 'pending');
  const open = children.filter((c) => !isDoneItem(c));
  if (!open.length) {
    // Resolved is done for the sprint, but nobody has verified it yet: that is the review stage.
    return { stages: children.some(isResolved) ? ['done', 'done', 'active', 'pending', 'pending'] : stages.map(() => 'done') };
  }
  const asking = runs.find((r) => r.status === 'needsInput');
  const working = runs.some(isActiveRun);
  if (open.some(isStarted) || children.some(isDoneItem) || working) {
    stages[0] = 'done';
    stages[1] = 'active';
  } else {
    stages[0] = 'active';
  }
  let waitsOn: string | undefined;
  if (asking) {
    const at = stages.findIndex((s) => s === 'active');
    stages[at < 0 ? 1 : at] = 'waiting';
    waitsOn = asking.question ? `Question: ${asking.question}` : 'An agent has a question';
  }
  return { stages, waitsOn };
}

const URGENCY: Record<StageState, number> = { failed: 40, waiting: 30, active: 20, pending: 10, done: 0 };

/**
 * One row per story (or per item without a parent), with the stages it has been through. A flow on the story gives
 * the stages exactly; without one they are read from the states of its tasks and from the runs working on it.
 */
export function buildPipeline(items: WorkItem[], flows: Flow[], runs: RunSnapshot[]): PipelineRow[] {
  const ids = new Set(items.map((i) => i.id));
  const childrenOf = new Map<number, WorkItem[]>();
  items.forEach((i) => {
    if (i.parentId !== undefined && ids.has(i.parentId)) {
      childrenOf.set(i.parentId, [...(childrenOf.get(i.parentId) ?? []), i]);
    }
  });
  const roots = items.filter((i) => i.parentId === undefined || !ids.has(i.parentId));
  return roots
    .map((root): PipelineRow => {
      const kids = childrenOf.get(root.id) ?? [];
      const leaves = kids.length ? kids : [root];
      const flow = flows.find((f) => f.story.id === root.id && f.status !== 'stopped');
      const mine = runs.filter((r) => r.meta.workItemId === root.id || r.meta.workItemParent?.id === root.id || kids.some((k) => k.id === r.meta.workItemId));
      const { stages, waitsOn } = flow ? stagesFromFlow(flow) : stagesFromItems(leaves, mine);
      const current = stages.findIndex((s) => s !== 'done');
      const done = current < 0;
      const worst = Math.max(...stages.map((s) => URGENCY[s]));
      return {
        id: root.id,
        key: root.key ?? `#${root.id}`,
        title: root.title,
        type: root.type,
        url: root.url,
        assignee: root.assignedTo?.name,
        stages,
        current: current < 0 ? STAGES.length : current,
        waitsOn,
        progress: { done: leaves.filter(isDoneItem).length, total: leaves.length },
        flowId: flow?.id,
        done,
        urgency: done ? 0 : worst,
      };
    })
    .sort((a, b) => b.urgency - a.urgency || a.id - b.id);
}

/* ---------- sprint health ---------- */

export interface SprintHealth {
  /** Share of the work that is done, 0..100. */
  pct: number;
  /** Share of the calendar that has passed, 0..100; undefined without dates. */
  elapsedPct?: number;
  daysLeft?: number;
  done: number;
  total: number;
  /** Where the sprint ends up at this pace, 0..100; undefined without dates. */
  projectedPct?: number;
  forecast: 'ahead' | 'on-track' | 'behind' | 'unknown';
  /** Items that are not done and have not moved: the ones to look at. */
  watch: WorkItem[];
}

const DAY = 86_400_000;

export function sprintHealth(items: WorkItem[], iteration: Iteration | undefined, now = Date.now()): SprintHealth {
  const ids = new Set(items.map((i) => i.id));
  const parents = new Set(items.flatMap((i) => (i.parentId !== undefined && ids.has(i.parentId) ? [i.parentId] : [])));
  const leaves = items.filter((i) => !parents.has(i.id));
  const done = leaves.filter(isDoneItem).length;
  const total = leaves.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const start = iteration?.startDate ? Date.parse(iteration.startDate) : NaN;
  const end = iteration?.finishDate ? Date.parse(iteration.finishDate) + DAY : NaN;
  const watch = leaves.filter((i) => !isDoneItem(i) && !isStarted(i)).slice(0, 5);
  if (!(end > start)) {
    return { pct, done, total, forecast: 'unknown', watch };
  }
  const elapsed = Math.max(0, Math.min(1, (now - start) / (end - start)));
  const elapsedPct = Math.round(elapsed * 100);
  const daysLeft = Math.max(0, Math.ceil((end - now) / DAY));
  // Too early in the sprint to say anything from the pace.
  const projectedPct = elapsed < 0.1 ? undefined : Math.min(100, Math.round(pct / elapsed));
  let forecast: SprintHealth['forecast'] = 'unknown';
  if (projectedPct !== undefined) {
    forecast = pct >= elapsedPct + 10 ? 'ahead' : projectedPct >= 85 ? 'on-track' : 'behind';
  }
  return { pct, elapsedPct, daysLeft, done, total, projectedPct, forecast, watch };
}

/* ---------- timeline ---------- */

export type RunTone = 'active' | 'waiting' | 'done' | 'failed' | 'idle';

export function runTone(status: string): RunTone {
  if (status === 'needsInput') {
    return 'waiting';
  }
  if (status === 'failed') {
    return 'failed';
  }
  if (status === 'done') {
    return 'done';
  }
  return ACTIVE_RUN.includes(status) ? 'active' : 'idle';
}

export interface TimelineBar {
  id: string;
  title: string;
  kind: string;
  tone: RunTone;
  /** Position inside the window, in percent of its width. */
  left: number;
  width: number;
}

/** The runs that touched the window [from, to], as bars; runs still going end at `to`. */
export function timelineBars(runs: RunSnapshot[], from: number, to: number): TimelineBar[] {
  const span = to - from;
  if (span <= 0) {
    return [];
  }
  return runs
    .flatMap((r) => {
      const tone = runTone(r.status);
      const end = tone === 'active' || tone === 'waiting' ? to : Math.min(to, r.meta.endedAt ?? r.updatedAt);
      if (end < from || r.createdAt > to) {
        return [];
      }
      const a = Math.max(from, r.createdAt);
      const left = ((a - from) / span) * 100;
      const width = Math.max(1.2, ((Math.max(end, a) - a) / span) * 100);
      return [{ id: r.id, title: r.title, kind: r.kind, tone, left, width: Math.min(width, 100 - left) }];
    })
    .sort((a, b) => a.left - b.left);
}

import { describe, expect, it } from 'vitest';
import { buildPipeline, runTone, sprintHealth, timelineBars } from '../web/src/home/derive';
import type { RunSnapshot, WorkItem } from '../web/src/types';
import type { Flow, FlowStep } from '../web/src/pages/flows/shared';

const item = (id: number, state: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  id,
  type: 'Task',
  title: `Item ${id}`,
  state,
  url: '',
  source: 'sprint',
  ...extra,
});
const step = (kind: FlowStep['kind'], status: FlowStep['status'], extra: Partial<FlowStep> = {}): FlowStep => ({
  id: `${kind}-${status}`,
  kind,
  title: kind,
  status,
  runs: [],
  ...extra,
});
const flow = (storyId: number, steps: FlowStep[], status: Flow['status'] = 'running'): Flow =>
  ({
    id: `f${storyId}`,
    story: { id: storyId, title: 's' },
    status,
    steps,
    tasks: [],
    events: [],
    name: 'f',
    createdAt: 0,
    updatedAt: 0,
    area: '',
    autopilot: false,
    autoMerge: false,
  }) as Flow;
const run = (id: string, status: string, meta: Partial<RunSnapshot['meta']> = {}, extra: Partial<RunSnapshot> = {}): RunSnapshot =>
  ({
    id,
    kind: 'chat',
    title: id,
    status,
    meta: { engine: 'x', servers: [], cwd: '', ...meta },
    messageCount: 0,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as RunSnapshot;

describe('buildPipeline', () => {
  const story = item(1, 'Active', { type: 'User Story', stateCategory: 'InProgress' });

  it('makes one row per story, from the states of its tasks when there is no flow', () => {
    const rows = buildPipeline(
      [story, item(2, 'To Do', { parentId: 1, stateCategory: 'Proposed' }), item(3, 'Done', { parentId: 1, stateCategory: 'Completed' })],
      [],
      [],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 1, stages: ['done', 'active', 'pending', 'pending', 'pending'], current: 1, progress: { done: 1, total: 2 } });
  });

  it('puts a story whose open tasks are all resolved in review', () => {
    const rows = buildPipeline([story, item(2, 'Resolved', { parentId: 1, stateCategory: 'Resolved' })], [], []);
    expect(rows[0]!.stages).toEqual(['done', 'done', 'active', 'pending', 'pending']);
  });

  it('marks a story done when every task is', () => {
    const rows = buildPipeline([story, item(2, 'Done', { parentId: 1, stateCategory: 'Completed' })], [], []);
    expect(rows[0]).toMatchObject({ done: true, current: 5, urgency: 0 });
  });

  it('shows a question from an agent as waiting', () => {
    const rows = buildPipeline(
      [story, item(2, 'Active', { parentId: 1, stateCategory: 'InProgress' })],
      [],
      [run('r', 'needsInput', { workItemId: 2 }, { question: 'Which branch?' })],
    );
    expect(rows[0]!.stages[1]).toBe('waiting');
    expect(rows[0]!.waitsOn).toContain('Which branch?');
  });

  it('reads the stages of a flow from its steps', () => {
    const f = flow(1, [
      step('implement', 'done'),
      step('open-pr', 'done'),
      step('pr-review', 'waiting', { detail: 'Review requested' }),
      step('technical-test', 'pending'),
      step('deploy-stg', 'pending'),
    ]);
    const rows = buildPipeline([story], [f], []);
    expect(rows[0]).toMatchObject({ stages: ['done', 'done', 'waiting', 'pending', 'pending'], waitsOn: 'Review requested', flowId: 'f1' });
  });

  it('counts a failed step above a waiting one, and a stopped flow is ignored', () => {
    const f = flow(1, [step('implement', 'failed', { error: 'build broke' })]);
    expect(buildPipeline([story], [f], [])[0]).toMatchObject({ stages: ['done', 'failed', 'pending', 'pending', 'pending'], waitsOn: 'build broke' });
    expect(buildPipeline([story], [flow(1, [step('implement', 'done')], 'stopped')], [])[0]!.flowId).toBeUndefined();
  });

  it('sorts what needs attention first', () => {
    const rows = buildPipeline(
      [item(5, 'Done', { stateCategory: 'Completed' }), item(6, 'New', { stateCategory: 'Proposed' }), item(7, 'Active', { stateCategory: 'InProgress' })],
      [flow(7, [step('implement', 'attention')])],
      [],
    );
    expect(rows.map((r) => r.id)).toEqual([7, 6, 5]);
  });
});

describe('sprintHealth', () => {
  const day = 86_400_000;
  const start = Date.UTC(2026, 0, 1);
  const iteration = { id: 'i', name: 'S1', startDate: new Date(start).toISOString(), finishDate: new Date(start + 9 * day).toISOString() };
  const items = [
    item(1, 'Done', { stateCategory: 'Completed' }),
    item(2, 'Done', { stateCategory: 'Completed' }),
    item(3, 'New', { stateCategory: 'Proposed' }),
    item(4, 'Active', { stateCategory: 'InProgress' }),
  ];

  it('compares progress to the calendar', () => {
    const h = sprintHealth(items, iteration, start + 5 * day);
    expect(h).toMatchObject({ pct: 50, done: 2, total: 4, elapsedPct: 50, daysLeft: 5, forecast: 'on-track' });
    expect(h.watch.map((w) => w.id)).toEqual([3]);
  });

  it('is behind when the pace would not finish', () => {
    expect(sprintHealth(items, iteration, start + 8 * day).forecast).toBe('behind');
  });

  it('says nothing early in the sprint or without dates', () => {
    expect(sprintHealth(items, iteration, start + day / 4).forecast).toBe('unknown');
    expect(sprintHealth(items, undefined).forecast).toBe('unknown');
    expect(sprintHealth([], iteration).pct).toBe(0);
  });

  it('counts only leaves, not the stories above them', () => {
    const h = sprintHealth([item(1, 'Active', { type: 'User Story' }), item(2, 'Done', { parentId: 1, stateCategory: 'Completed' })], undefined);
    expect(h).toMatchObject({ total: 1, pct: 100 });
  });
});

describe('timeline', () => {
  it('maps run status to a tone', () => {
    expect([runTone('needsInput'), runTone('failed'), runTone('done'), runTone('coding'), runTone('stopped')]).toEqual([
      'waiting',
      'failed',
      'done',
      'active',
      'idle',
    ]);
  });

  it('places runs in the window and ends active ones at its end', () => {
    const bars = timelineBars(
      [
        run('a', 'done', { endedAt: 60 }, { createdAt: 20 }),
        run('b', 'running', {}, { createdAt: 50 }),
        run('old', 'done', { endedAt: 5 }, { createdAt: 1 }),
        run('later', 'done', {}, { createdAt: 500 }),
      ],
      10,
      110,
    );
    expect(bars.map((b) => b.id)).toEqual(['a', 'b']);
    expect(bars[0]).toMatchObject({ left: 10, width: 40 });
    expect(bars[1]).toMatchObject({ left: 40, width: 60 });
  });
});

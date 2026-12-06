import { AlertTriangleIcon, CheckIcon, CircleHelpIcon } from 'lucide-react';
import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { type PipelineRow, STAGES, type StageState, buildPipeline, timelineBars } from '../derive';
import { useFlows, useRuns, useSprint } from '../sources';
import { Empty, Gate, Line, List, Mono, type WidgetProps, limit } from './kit';

const STAGE_STYLE: Record<StageState, string> = {
  done: 'bg-ok/80',
  active: 'bg-primary',
  waiting: 'bg-warn/25 ring-1 ring-warn ring-inset animate-pulse',
  failed: 'bg-bad',
  pending: 'bg-border',
};

const STAGE_WORD: Record<StageState, string> = { done: 'done', active: 'in progress', waiting: 'waiting for you', failed: 'failed', pending: 'not started' };

/** The five stages of one item as segments; a hover says which is which. */
function Stages({ row }: { row: PipelineRow }) {
  return (
    <div className="flex w-full gap-1" role="img" aria-label={row.stages.map((s, i) => `${STAGES[i]} ${STAGE_WORD[s]}`).join(', ')}>
      {row.stages.map((s, i) => (
        <span
          key={STAGES[i]}
          title={`${STAGES[i]}: ${STAGE_WORD[s]}`}
          className={cn(
            'flex h-5 flex-1 items-center justify-center rounded-sm text-[10px]',
            STAGE_STYLE[s],
            s === 'active' && i > row.current && 'opacity-45',
          )}
        >
          {s === 'waiting' && <CircleHelpIcon className="size-3 text-warn" />}
          {s === 'failed' && <AlertTriangleIcon className="size-3 text-background" />}
          {s === 'done' && <CheckIcon className="size-3 text-background" />}
        </span>
      ))}
    </div>
  );
}

export function usePipeline() {
  const sprint = useSprint();
  const flows = useFlows();
  const runs = useRuns();
  const rows = useMemo(
    () => (sprint.data ? buildPipeline(sprint.data.items, flows.data ?? [], runs.data ?? []) : undefined),
    [sprint.data, flows.data, runs.data],
  );
  return { sprint, rows };
}

const openRow =
  (r: PipelineRow, navigate: (p: string) => void): (() => void) =>
  (): void =>
    navigate(r.flowId ? `/flows/${r.flowId}` : '/workitems');

export function PipelineWidget({ rows: max, navigate }: WidgetProps) {
  const { sprint, rows } = usePipeline();
  const open = rows?.filter((r) => !r.done) ?? [];
  const shown = limit(open, max, 7);
  return (
    <Gate source={{ ...sprint, data: rows }} empty={() => false}>
      {() =>
        open.length ? (
          <div className="flex flex-col">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 px-3.5 pb-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_9rem]">
              <span />
              <div className="flex gap-1">
                {STAGES.map((s) => (
                  <span key={s} className="flex-1 text-center font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                    {s}
                  </span>
                ))}
              </div>
              <span className="hidden sm:block" />
            </div>
            <List>
              {shown.map((r) => (
                <Line
                  key={r.id}
                  onClick={openRow(r, navigate)}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_9rem]"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-[13px] font-medium">{r.title}</span>
                    <span className="flex items-center gap-2">
                      <Mono>{r.key}</Mono>
                      <Mono>{r.type}</Mono>
                    </span>
                  </div>
                  <Stages row={r} />
                  <span className={cn('hidden truncate text-xs sm:block', r.waitsOn ? 'text-warn' : 'text-muted-foreground')} title={r.waitsOn}>
                    {r.waitsOn ?? `${r.progress.done}/${r.progress.total} tasks done`}
                  </span>
                </Line>
              ))}
            </List>
            {open.length > shown.length && <div className="px-3.5 py-2 text-xs text-muted-foreground">{open.length - shown.length} more in the sprint</div>}
          </div>
        ) : (
          <Empty>{sprint.data?.board ? 'Nothing is open in this sprint.' : 'Connect a work tracker in Settings to see the sprint here.'}</Empty>
        )
      }
    </Gate>
  );
}

export function BoardWidget({ navigate }: WidgetProps) {
  const { sprint, rows } = usePipeline();
  return (
    <Gate source={{ ...sprint, data: rows }}>
      {(all) => {
        const open = all.filter((r) => !r.done);
        if (!open.length) {
          return <Empty>Nothing is open in this sprint.</Empty>;
        }
        return (
          <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
            {STAGES.map((stage, i) => {
              const here = open.filter((r) => r.current === i);
              return (
                <div key={stage} className="flex min-w-0 flex-col gap-1.5 rounded-md bg-background/50 p-1.5">
                  <div className="flex items-center justify-between px-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                    <span>{stage}</span>
                    <span>{here.length}</span>
                  </div>
                  {here.slice(0, 4).map((r) => (
                    <button
                      data-slot="plain"
                      key={r.id}
                      type="button"
                      onClick={openRow(r, navigate)}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1 rounded-md border bg-card p-2 text-left transition-colors hover:border-input',
                        r.stages[i] === 'waiting' && 'border-warn/60',
                        r.stages[i] === 'failed' && 'border-bad/60',
                      )}
                    >
                      <span className="line-clamp-2 text-xs font-medium">{r.title}</span>
                      <Mono>{r.key}</Mono>
                    </button>
                  ))}
                  {here.length > 4 && <span className="px-1 text-[11px] text-muted-foreground">+{here.length - 4} more</span>}
                </div>
              );
            })}
          </div>
        );
      }}
    </Gate>
  );
}

export function ListWidget({ rows: max, navigate }: WidgetProps) {
  const { sprint, rows } = usePipeline();
  return (
    <Gate source={{ ...sprint, data: rows }}>
      {(all) =>
        all.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                <tr className="border-b">
                  <th className="px-3.5 py-1.5 font-normal">Item</th>
                  <th className="px-2 py-1.5 font-normal">Stage</th>
                  <th className="px-2 py-1.5 font-normal">Tasks</th>
                  <th className="px-3.5 py-1.5 font-normal">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {limit(all, max, 10).map((r) => (
                  <tr key={r.id} onClick={openRow(r, navigate)} className="cursor-pointer hover:bg-accent/60">
                    <td className="max-w-0 px-3.5 py-2">
                      <div className="truncate text-[13px] font-medium">{r.title}</div>
                      <Mono>{r.key}</Mono>
                    </td>
                    <td className={cn('px-2 py-2 whitespace-nowrap', r.waitsOn && 'text-warn')}>{r.done ? 'Done' : (STAGES[r.current] ?? 'Done')}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      <Mono>
                        {r.progress.done}/{r.progress.total}
                      </Mono>
                    </td>
                    <td className="px-3.5 py-2 text-muted-foreground">{r.assignee ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Nothing in this sprint.</Empty>
        )
      }
    </Gate>
  );
}

const BAR_STYLE = { active: 'bg-primary', waiting: 'bg-warn animate-pulse', done: 'bg-ok/80', failed: 'bg-bad', idle: 'bg-muted-foreground/40' } as const;

/** The runs of the day as bars on a time axis: which worked, which waited for a person, which failed. */
export function TimelineWidget({ rows: max }: WidgetProps) {
  const runs = useRuns();
  const { from, to, ticks } = useMemo(() => {
    const now = Date.now();
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    // Early in the day a window starting at midnight is mostly empty, so show at least the last 6 hours.
    const from = Math.min(start.getTime(), now - 6 * 3_600_000);
    const hours = Math.max(1, Math.round((now - from) / 3_600_000));
    const step = hours > 12 ? 4 : hours > 6 ? 2 : 1;
    const first = new Date(from);
    first.setMinutes(0, 0, 0);
    const ticks: number[] = [];
    for (let t = first.getTime() + 3_600_000; t < now; t += 3_600_000 * step) {
      ticks.push(t);
    }
    return { from, to: now, ticks };
    // Recomputed whenever the runs change, which is when the window moves too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runs.data]);
  return (
    <Gate source={runs}>
      {(list) => {
        const bars = limit(timelineBars(list, from, to), max, 8);
        if (!bars.length) {
          return <Empty>No agent has worked today.</Empty>;
        }
        const span = to - from;
        return (
          <div className="flex flex-col gap-1 p-3.5">
            <div className="relative ml-40 h-4 font-mono text-[10px] text-muted-foreground">
              {ticks.map((t) => (
                <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${((t - from) / span) * 100}%` }}>
                  {new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                </span>
              ))}
            </div>
            {bars.map((b) => (
              <div key={b.id} className="flex items-center gap-2">
                <span className="w-38 shrink-0 truncate text-xs" title={b.title}>
                  {b.title}
                </span>
                <div className="relative h-4 flex-1 rounded-sm bg-background/60">
                  {ticks.map((t) => (
                    <span key={t} className="absolute inset-y-0 w-px bg-border/70" style={{ left: `${((t - from) / span) * 100}%` }} />
                  ))}
                  <span
                    className={cn('absolute inset-y-0.5 rounded-sm', BAR_STYLE[b.tone])}
                    style={{ left: `${b.left}%`, width: `${b.width}%` }}
                    title={`${b.title} - ${b.tone}`}
                  />
                </div>
              </div>
            ))}
            <div className="mt-1 ml-40 flex gap-3 text-[10px] text-muted-foreground">
              {(['active', 'waiting', 'done', 'failed'] as const).map((t) => (
                <span key={t} className="flex items-center gap-1">
                  <span className={cn('size-2 rounded-sm', BAR_STYLE[t])} />
                  {t === 'waiting' ? 'waiting for you' : t === 'active' ? 'working' : t}
                </span>
              ))}
            </div>
          </div>
        );
      }}
    </Gate>
  );
}

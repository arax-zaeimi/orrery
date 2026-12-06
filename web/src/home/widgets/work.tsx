import { SendIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { post, timeAgo } from '../../api';
import type { RunSnapshot } from '../../types';
import { isActiveRun, sprintHealth } from '../derive';
import { useDeployments, useE2eRuns, useFlows, useMcp, useRuns, useSprint } from '../sources';
import { Bar, Big, Dot, Empty, Gate, Line, List, Mono, type Tone, type WidgetProps, limit, plural } from './kit';

const FORECAST: Record<string, { text: string; tone: Tone }> = {
  ahead: { text: 'Ahead of the calendar', tone: 'ok' },
  'on-track': { text: 'On track', tone: 'ok' },
  behind: { text: 'Behind the calendar', tone: 'warn' },
  unknown: { text: 'Too early to tell', tone: 'muted' },
};

export function SprintHealthWidget({ navigate }: WidgetProps) {
  const sprint = useSprint();
  return (
    <Gate source={sprint}>
      {({ items, iteration }) => {
        const h = sprintHealth(items, iteration);
        if (!h.total) {
          return <Empty>No work items in this sprint.</Empty>;
        }
        const f = FORECAST[h.forecast]!;
        return (
          <div className="flex flex-col gap-3 p-3.5">
            <div className="flex items-end justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <Big>{h.pct}</Big>
                <span className="text-lg text-muted-foreground">%</span>
              </div>
              <div className="pb-1 text-right text-xs text-muted-foreground">
                <div>
                  {h.done} of {plural(h.total, 'item')} done
                </div>
                {h.daysLeft !== undefined && <div>{plural(h.daysLeft, 'day')} left</div>}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Bar value={h.pct} tone={f.tone === 'warn' ? 'warn' : 'ok'} marker={h.elapsedPct} />
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span className={cn('flex items-center gap-1.5 font-medium', f.tone === 'warn' ? 'text-warn' : f.tone === 'ok' ? 'text-ok' : '')}>
                  <Dot tone={f.tone} />
                  {f.text}
                </span>
                {h.elapsedPct !== undefined && <span>Calendar {h.elapsedPct}% (line)</span>}
              </div>
              {h.projectedPct !== undefined && h.projectedPct < 100 && (
                <div className="text-[11px] text-muted-foreground">At this pace the sprint ends about {h.projectedPct}% done.</div>
              )}
            </div>
            {h.watch.length > 0 && (
              <div className="flex flex-col gap-1 border-t pt-2.5">
                <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Not started</span>
                {h.watch.slice(0, 3).map((w) => (
                  <button
                    data-slot="plain"
                    key={w.id}
                    type="button"
                    onClick={() => navigate('/workitems')}
                    className="flex min-w-0 cursor-pointer items-center gap-2 text-left text-xs hover:text-primary"
                  >
                    <Mono>{w.key ?? `#${w.id}`}</Mono>
                    <span className="truncate">{w.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      }}
    </Gate>
  );
}

interface Need {
  id: string;
  title: string;
  hint: string;
  tone: Tone;
  at: number;
  path: string;
}

/** Everything that is waiting for a person, from runs, flows, releases and test runs, newest first. */
export function useNeeds(): { needs?: Need[]; error?: string } {
  const runs = useRuns();
  const flows = useFlows();
  const deploys = useDeployments();
  const e2e = useE2eRuns();
  const needs = useMemo(() => {
    if (!runs.data && !flows.data) {
      return undefined;
    }
    const list: Need[] = [];
    (runs.data ?? [])
      .filter((r) => r.status === 'needsInput')
      .forEach((r) =>
        list.push({
          id: `run-${r.id}`,
          title: r.title,
          hint: r.permission ? `Asks to: ${r.permission.text}` : (r.question ?? 'The agent has a question'),
          tone: 'warn',
          at: r.updatedAt,
          path: `/runs/${r.id}`,
        }),
      );
    (flows.data ?? [])
      .filter((f) => f.status === 'attention')
      .forEach((f) => {
        const step = f.steps.find((s) => s.status === 'attention');
        list.push({
          id: `flow-${f.id}`,
          title: f.name,
          hint: step?.detail ?? step?.title ?? 'A step needs you',
          tone: 'warn',
          at: f.updatedAt,
          path: `/flows/${f.id}`,
        });
      });
    (deploys.data?.items ?? [])
      .filter((d) => d.status === 'ready-to-merge' || d.status === 'awaiting-approval')
      .forEach((d) =>
        list.push({
          id: `deploy-${d.id}`,
          title: `${d.component} ${d.releaseTag}`,
          hint: d.status === 'ready-to-merge' ? 'Ready to merge' : 'Waiting for approval',
          tone: 'ok',
          at: d.updatedAt,
          path: `/deployments/${d.id}`,
        }),
      );
    (e2e.data ?? [])
      .filter((r) => r.status === 'waiting')
      .forEach((r) =>
        list.push({ id: `e2e-${r.id}`, title: r.testName, hint: 'Waits for your check', tone: 'warn', at: r.createdAt, path: `/e2e/runs/${r.id}` }),
      );
    return list.sort((a, b) => b.at - a.at);
  }, [runs.data, flows.data, deploys.data, e2e.data]);
  return { needs, error: runs.error };
}

export function NeedsYouWidget({ rows, navigate }: WidgetProps) {
  const { needs, error } = useNeeds();
  return (
    <Gate source={{ data: needs, error, loading: !needs, reload: () => undefined }}>
      {(list) =>
        list.length ? (
          <List>
            {limit(list, rows, 5).map((n) => (
              <Line key={n.id} onClick={() => navigate(n.path)}>
                <Dot tone={n.tone} pulse={n.tone === 'warn'} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium">{n.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{n.hint}</span>
                </div>
                <Mono>{timeAgo(n.at)}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>Nothing is waiting for you.</Empty>
        )
      }
    </Gate>
  );
}

export function LiveRunsWidget({ rows, navigate }: WidgetProps) {
  const runs = useRuns();
  return (
    <Gate source={runs}>
      {(all) => {
        const live = all.filter(isActiveRun);
        return live.length ? (
          <List>
            {limit(live, rows, 5).map((r) => {
              const p = r.meta.progress;
              return (
                <Line key={r.id} onClick={() => navigate(`/runs/${r.id}`)} className="flex-col items-stretch gap-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Dot tone={r.status === 'needsInput' ? 'warn' : 'ok'} pulse />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{r.title}</span>
                    <Mono>{r.status === 'needsInput' ? 'asks' : r.kind}</Mono>
                  </div>
                  {p?.total ? <Bar value={((p.done ?? 0) / p.total) * 100} tone="ok" /> : null}
                  <span className="truncate text-xs text-muted-foreground">{p?.text ?? r.activity ?? 'Working'}</span>
                </Line>
              );
            })}
          </List>
        ) : (
          <Empty>No agent is working right now.</Empty>
        );
      }}
    </Gate>
  );
}

const VERB: Record<string, string> = { done: 'finished', failed: 'failed', stopped: 'was stopped', needsInput: 'asks a question', idle: 'is idle' };

export function ActivityWidget({ rows, navigate }: WidgetProps) {
  const runs = useRuns();
  const flows = useFlows();
  return (
    <Gate source={runs}>
      {(all) => {
        const events = [
          ...all.map((r: RunSnapshot) => ({
            id: `r-${r.id}`,
            text: `${r.title} ${VERB[r.status] ?? 'is working'}`,
            at: r.updatedAt,
            path: `/runs/${r.id}`,
            tone: (r.status === 'failed' ? 'bad' : r.status === 'done' ? 'ok' : 'muted') as Tone,
          })),
          ...(flows.data ?? []).flatMap((f) =>
            f.events.slice(-2).map((e, i) => ({
              id: `f-${f.id}-${i}`,
              text: `${f.name}: ${e.text}`,
              at: e.at,
              path: `/flows/${f.id}`,
              tone: (e.level === 'error' ? 'bad' : 'muted') as Tone,
            })),
          ),
        ].sort((a, b) => b.at - a.at);
        return events.length ? (
          <List>
            {limit(events, rows, 6).map((e) => (
              <Line key={e.id} onClick={() => navigate(e.path)}>
                <Dot tone={e.tone} />
                <span className="min-w-0 flex-1 truncate text-xs">{e.text}</span>
                <Mono>{timeAgo(e.at)}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>Nothing has happened yet.</Empty>
        );
      }}
    </Gate>
  );
}

export function RecentChatsWidget({ rows, navigate }: WidgetProps) {
  const runs = useRuns();
  return (
    <Gate source={runs}>
      {(all) => {
        const chats = all.filter((r) => r.kind === 'chat' && !r.meta.archived).sort((a, b) => b.updatedAt - a.updatedAt);
        return chats.length ? (
          <List>
            {limit(chats, rows, 5).map((r) => (
              <Line key={r.id} onClick={() => navigate(`/investigate/${r.id}`)}>
                <span className="min-w-0 flex-1 truncate text-[13px]">{r.title}</span>
                <Mono>{plural(r.messageCount, 'message')}</Mono>
                <Mono>{timeAgo(r.updatedAt)}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No chat yet. Ask something.</Empty>
        );
      }}
    </Gate>
  );
}

/** Starts a chat from Home: the same call as the Chat page, with every connected MCP server and the default model. */
export function QuickAskWidget({ navigate }: WidgetProps) {
  const mcp = useMcp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const send = async (): Promise<void> => {
    if (!text.trim() || busy) {
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const run = await post<RunSnapshot>('/api/chat', { message: text, images: [], servers: (mcp.data ?? []).filter((s) => s.enabled).map((s) => s.name) });
      setText('');
      navigate(`/investigate/${run.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 p-3.5">
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void send();
          }
        }}
        rows={3}
        placeholder="Ask about a bug, a log, a query, or tell an agent what to do..."
        className="resize-none bg-background/60 text-[13px]"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{error ? <span className="text-bad">{error}</span> : 'Ctrl + Enter to send'}</span>
        <Button size="sm" disabled={!text.trim() || busy} onClick={() => void send()}>
          <SendIcon /> Ask
        </Button>
      </div>
    </div>
  );
}

function Stat({ value, hint, tone }: { value: string | number | undefined; hint?: string; tone?: Tone }) {
  return (
    <div className="flex flex-col gap-1.5 p-3.5">
      <Big className={cn(tone === 'warn' && 'text-warn', tone === 'bad' && 'text-bad', tone === 'ok' && 'text-ok')}>{value ?? '-'}</Big>
      {hint && <span className="truncate text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function StatAgentsWidget() {
  const runs = useRuns();
  const working = runs.data?.filter((r) => isActiveRun(r) && r.status !== 'needsInput').length;
  return <Stat value={working} hint={runs.data ? `${plural(runs.data.length, 'run')} recently` : undefined} />;
}

export function StatWaitingWidget() {
  const { needs } = useNeeds();
  return <Stat value={needs?.length} tone={needs?.length ? 'warn' : 'ok'} hint={needs?.length ? needs[0]!.title : needs ? 'All clear' : undefined} />;
}

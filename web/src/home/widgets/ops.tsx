import { CheckIcon, GitPullRequestIcon, XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { timeAgo } from '../../api';
import type { RabbitQueue } from '../../types';
import { useSource } from '../data';
import { useAudit, useAutomations, useDependabot, useDeployments, useE2eRuns, useMcp, useMonitoring, useReviews, useUsage } from '../sources';
import { Big, Dot, Empty, Gate, Line, List, Mono, type Tone, type WidgetProps, limit, plural } from './kit';

const usd = (n: number): string => n.toLocaleString(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tokens = (n: number): string =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n));

const CHECK_TONE: Record<string, Tone> = { success: 'ok', pending: 'warn', failure: 'bad' };

export function PullRequestsWidget({ rows }: WidgetProps) {
  const reviews = useReviews();
  return (
    <Gate source={reviews}>
      {(v) => {
        if (!v.config.enabled || !v.config.teams.length) {
          return (
            <Empty>
              Team pull requests are not set up.
              <br />
              <a href="#/settings/accounts" className="text-primary">
                Set them up in Settings
              </a>
            </Empty>
          );
        }
        return v.prs.length ? (
          <List>
            {limit(v.prs, rows, 5).map((p) => (
              <Line key={p.url}>
                <Dot tone={CHECK_TONE[p.checks ?? ''] ?? 'muted'} />
                <a href={p.url} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 flex-col text-foreground no-underline hover:no-underline">
                  <span className="truncate text-[13px] font-medium">{p.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {p.repo}#{p.number} by {p.author}
                    {p.draft && ' (draft)'}
                  </span>
                </a>
                <Mono>{p.approvedBy.length ? `${p.approvedBy.length} approved` : 'no approvals'}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No pull request is waiting for review.</Empty>
        );
      }}
    </Gate>
  );
}

export function StatPrsWidget() {
  const reviews = useReviews();
  const dependabot = useDependabot();
  const reviewing = reviews.data?.prs.length;
  const dep = dependabot.data?.pending;
  const total = reviewing === undefined && dep === undefined ? undefined : (reviewing ?? 0) + (dep ?? 0);
  return (
    <div className="flex flex-col gap-1.5 p-3.5">
      <Big>{total ?? '-'}</Big>
      <span className="truncate text-xs text-muted-foreground">
        {reviewing ?? 0} to review · {dep ?? 0} Dependabot
      </span>
    </div>
  );
}

const DEPLOY_TONE: Record<string, Tone> = {
  queued: 'info',
  'awaiting-approval': 'warn',
  'ready-to-merge': 'ok',
  merged: 'info',
  deployed: 'ok',
  failed: 'bad',
  cancelled: 'muted',
};
const DEPLOY_WORD: Record<string, string> = {
  queued: 'Queued',
  'awaiting-approval': 'Needs approval',
  'ready-to-merge': 'Ready to merge',
  merged: 'Rolling out',
  deployed: 'Deployed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function DeploymentsWidget({ rows, navigate }: WidgetProps) {
  const deploys = useDeployments();
  return (
    <Gate source={deploys}>
      {(d) => {
        const list = [...d.items].sort((a, b) => b.updatedAt - a.updatedAt);
        return list.length ? (
          <List>
            {limit(list, rows, 5).map((x) => (
              <Line key={x.id} onClick={() => navigate(`/deployments/${x.id}`)}>
                <Dot tone={DEPLOY_TONE[x.status] ?? 'muted'} pulse={x.status === 'merged' || x.status === 'queued'} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium">
                    {x.component} <span className="font-mono text-xs text-muted-foreground">{x.releaseTag}</span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {x.env === 'prd' ? 'Production' : 'Staging'} · {DEPLOY_WORD[x.status] ?? x.status}
                  </span>
                </div>
                <Mono>{timeAgo(x.updatedAt)}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No deployment yet.</Empty>
        );
      }}
    </Gate>
  );
}

export function DependabotWidget({ rows }: WidgetProps) {
  const dependabot = useDependabot();
  return (
    <Gate source={dependabot}>
      {(d) =>
        d.prs.length ? (
          <List>
            {limit(d.prs, rows, 5).map((p) => (
              <Line key={p.url}>
                <GitPullRequestIcon className={cn('size-3.5 shrink-0', p.linked ? 'text-ok' : 'text-muted-foreground')} />
                <a href={p.url} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 flex-col text-foreground no-underline hover:no-underline">
                  <span className="truncate text-[13px]">{p.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {p.repo}#{p.number}
                  </span>
                </a>
                <Mono>{p.linked ? 'task linked' : 'no task yet'}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No Dependabot pull request is open.</Empty>
        )
      }
    </Gate>
  );
}

const E2E_TONE: Record<string, Tone> = { passed: 'ok', failed: 'bad', error: 'bad', waiting: 'warn', running: 'info', cancelled: 'muted' };

export function E2eRunsWidget({ rows, navigate }: WidgetProps) {
  const runs = useE2eRuns();
  return (
    <Gate source={runs}>
      {(list) =>
        list.length ? (
          <List>
            {limit(list, rows, 5).map((r) => (
              <Line key={r.id} onClick={() => navigate(`/e2e/runs/${r.id}`)}>
                <Dot tone={E2E_TONE[r.status] ?? 'muted'} pulse={r.status === 'running'} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium">{r.testName}</span>
                  <span className="truncate text-xs text-muted-foreground">{r.envName}</span>
                </div>
                <Mono>
                  {r.passed}/{r.total}
                </Mono>
                <Mono>{timeAgo(r.createdAt)}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No test has run yet.</Empty>
        )
      }
    </Gate>
  );
}

const SEVERITY_TONE: Record<string, Tone> = { critical: 'bad', high: 'bad', medium: 'warn', low: 'info', info: 'muted' };

export function MonitoringWidget({ navigate }: WidgetProps) {
  const overview = useMonitoring();
  return (
    <Gate source={overview}>
      {(o) => {
        const r = o.latest;
        if (!r) {
          return <Empty>No monitoring report yet.</Empty>;
        }
        const findings = r.report?.findings ?? [];
        return (
          <div className="flex flex-col">
            <div className="flex items-center gap-4 px-3.5 py-3">
              <div className="flex flex-col">
                <span className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Latest report</span>
                <span className="text-sm font-medium capitalize">{r.overallStatus ?? r.status}</span>
              </div>
              <div className="ml-auto flex gap-5 text-right">
                {[
                  ['Findings', r.findingCount ?? findings.length],
                  ['High', r.highCount ?? 0],
                  ['Ready fixes', r.readyPrs ?? 0],
                  ['Critical vulns', r.criticalVulns ?? 0],
                ].map(([label, n]) => (
                  <div key={label} className="flex flex-col">
                    <Big className="text-3xl">{n}</Big>
                    <span className="text-[10px] text-muted-foreground">{label}</span>
                  </div>
                ))}
              </div>
            </div>
            {findings.length > 0 && (
              <List>
                {findings.slice(0, 3).map((f) => (
                  <Line key={f.id} onClick={() => navigate(`/monitoring/${r.id}`)}>
                    <Dot tone={SEVERITY_TONE[f.severity] ?? 'muted'} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{f.title}</span>
                    <Mono>{f.service}</Mono>
                  </Line>
                ))}
              </List>
            )}
            <div className="border-t px-3.5 py-2 text-[11px] text-muted-foreground">
              {timeAgo(r.createdAt)}
              {o.nextRunAt ? ` · next run ${timeAgo(o.nextRunAt)}` : ''}
            </div>
          </div>
        );
      }}
    </Gate>
  );
}

/** The busiest queues of the first running broker; chained loads because a queue list needs a connection and a vhost. */
export function RabbitWidget({ rows, navigate }: WidgetProps) {
  const connections = useSource<{ id: string; name: string; state: string }[]>('/api/rabbitmq/connections', []);
  const conn = connections.data?.find((c) => c.state === 'running');
  const vhosts = useSource<string[]>(conn ? `/api/rabbitmq/connections/${conn.id}/vhosts` : undefined);
  const vhost = vhosts.data?.includes('/') ? '/' : vhosts.data?.[0];
  const queues = useSource<RabbitQueue[]>(
    conn && vhost !== undefined ? `/api/rabbitmq/connections/${conn.id}/queues?vhost=${encodeURIComponent(vhost)}` : undefined,
  );
  if (connections.data && !conn) {
    return <Empty>{connections.data.length ? 'No broker is connected.' : 'Add a RabbitMQ broker to see its queues.'}</Empty>;
  }
  return (
    <Gate source={queues}>
      {(list) => {
        const busiest = [...list].sort((a, b) => (b.messages ?? 0) - (a.messages ?? 0));
        return busiest.length ? (
          <List>
            {limit(busiest, rows, 5).map((q) => (
              <Line key={`${q.vhost}/${q.name}`} onClick={() => navigate('/rabbitmq')}>
                <Dot tone={(q.messages ?? 0) > 100 ? 'warn' : 'ok'} />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{q.name}</span>
                <Mono>{q.messages ?? 0} msgs</Mono>
                <Mono>{plural(q.consumers ?? 0, 'consumer')}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No queue on this broker.</Empty>
        );
      }}
    </Gate>
  );
}

export function AutomationsWidget({ rows, navigate }: WidgetProps) {
  const automations = useAutomations();
  return (
    <Gate source={automations}>
      {(list) =>
        list.length ? (
          <List>
            {limit(
              [...list].sort((a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity)),
              rows,
              5,
            ).map((a) => (
              <Line key={a.id} onClick={() => navigate('/automations')}>
                <Dot tone={!a.enabled ? 'muted' : a.lastStatus === 'failed' ? 'bad' : 'ok'} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium">{a.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {a.lastRunAt ? `Last ${a.lastStatus ?? 'run'} ${timeAgo(a.lastRunAt)}` : 'Has not run yet'}
                  </span>
                </div>
                <Mono>{!a.enabled ? 'paused' : a.nextRunAt ? `next ${timeAgo(a.nextRunAt)}` : 'manual'}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No automation yet.</Empty>
        )
      }
    </Gate>
  );
}

export function McpGatewayWidget({ rows, navigate }: WidgetProps) {
  const mcp = useMcp();
  return (
    <Gate source={mcp}>
      {(all) => {
        const list = all.filter((s) => s.enabled).sort((a, b) => Number(a.state === 'connected') - Number(b.state === 'connected'));
        return list.length ? (
          <List>
            {limit(list, rows, 6).map((s) => (
              <Line key={s.name} onClick={() => navigate('/mcp')}>
                <Dot tone={s.state === 'connected' ? 'ok' : s.state === 'needs-auth' ? 'warn' : s.state === 'failed' ? 'bad' : 'info'} />
                <span className="min-w-0 flex-1 truncate text-[13px]">{s.title ?? s.name}</span>
                <Mono>{s.state === 'connected' ? plural(s.toolCount, 'tool') : s.state}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>No MCP server is enabled.</Empty>
        );
      }}
    </Gate>
  );
}

export function BlockedCallsWidget({ rows, navigate }: WidgetProps) {
  const audit = useAudit();
  return (
    <Gate source={audit}>
      {(all) => {
        const bad = all.filter((r) => !r.ok);
        return bad.length ? (
          <List>
            {limit(bad, rows, 5).map((r) => (
              <Line key={r.id} onClick={() => navigate('/audit')}>
                <XIcon className="size-3.5 shrink-0 text-bad" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-mono text-xs">
                    {r.server}.{r.tool}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{r.error ?? 'Failed'}</span>
                </div>
                <Mono>{timeAgo(r.ts)}</Mono>
              </Line>
            ))}
          </List>
        ) : (
          <Empty>
            <span className="flex items-center gap-1.5">
              <CheckIcon className="size-3.5 text-ok" /> No call was blocked or failed recently.
            </span>
          </Empty>
        );
      }}
    </Gate>
  );
}

export function StatSpendWidget() {
  const usage = useUsage();
  const t = usage.data?.totals;
  return (
    <div className="flex flex-col gap-1.5 p-3.5">
      <Big>{t ? usd(t.costUsd) : '-'}</Big>
      <span className="truncate text-xs text-muted-foreground">
        {t ? `${tokens(t.inputTokens + t.outputTokens)} tokens · ${plural(usage.data!.sessions, 'session')}` : ''}
      </span>
    </div>
  );
}

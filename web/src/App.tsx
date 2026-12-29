import { FlaskConicalIcon, HouseIcon, LockIcon, PanelLeftIcon, PanelRightIcon, SettingsIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CommandPalette, useCommandPaletteShortcut, useThemeCommands } from '@/components/CommandPalette';
import type { Command } from '@/lib/commands';
import { Spinner } from '@/components/ui/spinner';
import { TopNav } from '@/components/TopNav';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { SessionsPanel, useSessionsPrefs, useSessionsTree } from '@/components/SessionsPanel';
import { ReviewRequests, useReviewRequests } from '@/components/ReviewRequests';
import { UsageWidget } from '@/components/UsageWidget';
import { UpdateBanner } from '@/components/UpdateBanner';
import { DemoBanner } from '@/components/DemoBanner';
import { cn } from '@/lib/utils';
import { useBrowserNotifications } from '@/lib/notifications';
import '@/theme';
import { get, post, useEvents, useLoad } from './api';
import { isDemoMode, setDemoMode } from './demo/mode';
import { AutomationsPage } from './pages/Automations';
import { ComparePage } from './pages/Compare';
import { DeploymentsPage } from './pages/Deployments';
import { AnnouncementDialog } from './pages/deployments/AnnouncementDialog';
import type { Deployment } from './pages/deployments/shared';
import { DependabotPage, type DependabotView } from './pages/Dependabot';
import { E2ePage } from './pages/E2e';
import { FlowsPage } from './pages/Flows';
import type { Flow } from './pages/flows/shared';
import { InvestigatePage, RunsPage } from './pages/Investigate';
import { McpServersPage } from './pages/McpServers';
import { MonitoringPage } from './pages/Monitoring';
import { ServicesPage } from './pages/monitoring/Services';
import { RabbitMqPage } from './pages/RabbitMq';
import { AuditPage } from './pages/Audit';
import { LibraryPage } from './pages/Library';
import { SETTINGS_GROUPS, SettingsPage } from './pages/Settings';
import { LoginPage, SetupPage } from './pages/Setup';
import { WorkItemsPage } from './pages/WorkItems';
import { HomePage } from './home/HomePage';
import { type NavSignal, ORBITS } from './nav-model';
import type { McpStatus, RunSnapshot } from './types';

export interface AuthState {
  passphraseSet: boolean;
  authenticated: boolean;
  /** No passphrase yet: the server serves nothing else until one is set. */
  setupRequired: boolean;
  setupCompleted: boolean;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const tooltipOf = (...parts: (string | false | undefined)[]): string => parts.filter(Boolean).join(' · ');

function useHashPath(): [string, (p: string) => void] {
  const read = (): string => window.location.hash.replace(/^#/, '') || '/home';
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = (): void => setPath(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // Sign-ins moved into Settings; old links and bookmarks land there.
  useEffect(() => {
    if (path === '/signins') {
      window.location.replace('#/settings/accounts');
    }
  }, [path]);
  return [path, useCallback((p: string) => (window.location.hash = p), [])];
}

function Shell() {
  const [path, navigate] = useHashPath();
  const mcp = useLoad<McpStatus[]>('/api/mcp');
  const waiting = useLoad<RunSnapshot[]>('/api/runs?limit=100');
  const monitor = useLoad<{ latest: { status: string } | null }>('/api/monitoring');
  useEvents('monitoring', () => monitor.reload());
  const deploys = useLoad<{ items: Deployment[] }>('/api/deploy');
  useEvents('deploy', () => deploys.reload());
  useEvents('mcp', () => mcp.reload());
  const flowList = useLoad<Flow[]>('/api/flows');
  useEvents('flow', () => flowList.reload());
  const dependabot = useLoad<DependabotView>('/api/dependabot');
  useEvents('dependabot', () => dependabot.reload());
  const e2eRuns = useLoad<{ status: string }[]>('/api/e2e/runs?limit=50');
  useEvents('e2e.run', () => e2eRuns.reload());
  const comparisons = useLoad<{ status: string }[]>('/api/compare');
  useEvents('compare', () => comparisons.reload());
  useBrowserNotifications(navigate);
  const [sessions, updateSessions] = useSessionsPrefs();
  const sessionsTree = useSessionsTree(sessions.showArchived);
  const reviewRequests = useReviewRequests();
  useEvents('run', (e) => {
    if ((e.data as { snapshot?: RunSnapshot }).snapshot) {
      waiting.reload();
    }
  });
  const [, section, id] = path.split('/');
  const failing = (mcp.data ?? []).filter((s) => s.enabled && (s.state === 'failed' || s.state === 'needs-auth')).length;
  const needsInput = (waiting.data ?? []).filter((r) => r.status === 'needsInput').length;
  const active = (waiting.data ?? []).filter((r) =>
    ['running', 'coding', 'reviewing', 'fixing', 'publishing', 'testing', 'subtasking'].includes(r.status),
  ).length;
  let page;
  switch (section) {
    case 'monitoring':
      page = id === 'services' ? <ServicesPage /> : <MonitoringPage reportId={id} navigate={navigate} />;
      break;
    case 'workitems':
      page = <WorkItemsPage navigate={navigate} />;
      break;
    case 'flows':
      page = <FlowsPage flowId={id} navigate={navigate} />;
      break;
    case 'e2e':
      page = <E2ePage path={path} navigate={navigate} />;
      break;
    case 'compare':
      page = <ComparePage comparisonId={id} navigate={navigate} />;
      break;
    case 'deployments':
      page = <DeploymentsPage deploymentId={id} navigate={navigate} />;
      break;
    case 'automations':
      page = <AutomationsPage navigate={navigate} />;
      break;
    case 'dependabot':
      page = <DependabotPage />;
      break;
    case 'rabbitmq':
      page = <RabbitMqPage />;
      break;
    case 'runs':
      page = <RunsPage runId={id} navigate={navigate} />;
      break;
    case 'mcp':
      page = <McpServersPage />;
      break;
    case 'signins':
      page = <SettingsPage section="accounts" />;
      break;
    case 'library':
      page = <LibraryPage />;
      break;
    case 'audit':
      page = <AuditPage tab={id} navigate={navigate} />;
      break;
    case 'settings':
      page = <SettingsPage section={id} />;
      break;
    case 'setup':
      page = <SetupPage passphraseSet onFinished={() => navigate('/home')} />;
      break;
    case 'investigate':
      page = <InvestigatePage runId={id} navigate={navigate} />;
      break;
    default:
      page = <HomePage navigate={navigate} />;
  }
  const [paletteOpen, setPaletteOpen] = useState(false);
  useCommandPaletteShortcut(setPaletteOpen);
  const themeCommands = useThemeCommands();
  const commands = useMemo<Command[]>(
    () => [
      { id: 'go:/home', label: 'Home', group: 'Go to', icon: <HouseIcon />, keywords: 'dashboard widgets overview', run: () => navigate('/home') },
      ...ORBITS.flatMap((o) =>
        o.items.map((i) => ({
          id: `go:${i.path}`,
          label: i.label,
          group: o.label,
          icon: i.icon,
          run: () => navigate(i.path),
        })),
      ),
      ...SETTINGS_GROUPS.flatMap((g) =>
        g.sections.map((s) => ({
          id: `settings:${s.id}`,
          label: `Settings: ${s.label}`,
          group: 'Settings',
          icon: s.icon,
          keywords: `${g.group} ${s.description}`,
          run: () => navigate(`/settings/${s.id}`),
        })),
      ),
      {
        id: 'demo:toggle',
        label: isDemoMode() ? 'Exit demo mode' : 'Try demo mode',
        group: 'Demo',
        icon: <FlaskConicalIcon />,
        keywords: 'explore fictitious simulated sample data tour',
        run: () => setDemoMode(!isDemoMode()),
      },
      ...themeCommands,
    ],
    [navigate, themeCommands],
  );
  const monitorStatus = monitor.data?.latest?.status;
  const sessionsPanel = (
    <SessionsPanel
      tree={sessionsTree}
      footer={<ReviewRequests view={reviewRequests} />}
      prefs={sessions}
      update={updateSessions}
      selected={section === 'runs' || section === 'investigate' ? id : undefined}
      navigate={navigate}
    />
  );
  const readyToMerge = (deploys.data?.items ?? []).filter((d) => d.status === 'ready-to-merge').length;
  const flowsNeedYou = (flowList.data ?? []).filter((f) => f.status === 'attention').length;
  const flowsRunning = (flowList.data ?? []).filter((f) => f.status === 'running').length;
  const deploying = (deploys.data?.items ?? []).filter((d) => d.status === 'queued' || d.status === 'awaiting-approval' || d.status === 'merged').length;
  const pending = dependabot.data?.pending ?? 0;
  const e2eWaiting = (e2eRuns.data ?? []).filter((r) => r.status === 'waiting').length;
  const e2eRunning = (e2eRuns.data ?? []).filter((r) => r.status === 'running').length;
  const signalOf = (p: string): NavSignal | undefined => {
    switch (p) {
      case 'sessions':
      case '/runs': {
        const noun = p === '/runs' ? 'run' : 'session';
        if (needsInput) {
          return {
            tone: 'attention',
            count: needsInput,
            tooltip: tooltipOf(`${plural(needsInput, noun)} waiting for you`, active > 0 && `${active} working`),
          };
        }
        return active
          ? {
              tone: 'active',
              count: active,
              tooltip: `${plural(active, noun)} working`,
            }
          : undefined;
      }
      case '/compare': {
        const comparing = (comparisons.data ?? []).filter((x) => x.status === 'running' || x.status === 'judging').length;
        return comparing ? { tone: 'active', count: comparing, tooltip: plural(comparing, 'comparison') + ' running' } : undefined;
      }
      case '/mcp':
        return failing
          ? {
              tone: 'error',
              count: failing,
              tooltip: `${plural(failing, 'server')} failed or ${failing === 1 ? 'needs' : 'need'} a sign-in`,
            }
          : undefined;
      case '/monitoring':
        if (monitorStatus === 'waiting') {
          return { tone: 'attention', tooltip: 'The monitoring run needs you' };
        }
        return monitorStatus === 'running' || monitorStatus === 'checking'
          ? {
              tone: 'active',
              busy: true,
              tooltip: 'Monitoring run in progress',
            }
          : undefined;
      case '/flows':
        if (flowsNeedYou) {
          return {
            tone: 'attention',
            count: flowsNeedYou,
            tooltip: tooltipOf(`${plural(flowsNeedYou, 'flow')} ${flowsNeedYou === 1 ? 'needs' : 'need'} you`, flowsRunning > 0 && `${flowsRunning} running`),
          };
        }
        return flowsRunning
          ? {
              tone: 'active',
              count: flowsRunning,
              tooltip: `${plural(flowsRunning, 'flow')} running`,
            }
          : undefined;
      case '/e2e':
        if (e2eWaiting) {
          return {
            tone: 'attention',
            count: e2eWaiting,
            tooltip: tooltipOf(
              `${plural(e2eWaiting, 'test run')} ${e2eWaiting === 1 ? 'waits' : 'wait'} for your check`,
              e2eRunning > 0 && `${e2eRunning} running`,
            ),
          };
        }
        return e2eRunning
          ? {
              tone: 'active',
              count: e2eRunning,
              tooltip: `${plural(e2eRunning, 'test run')} running`,
            }
          : undefined;
      case '/deployments':
        if (readyToMerge) {
          return {
            tone: 'ready',
            count: readyToMerge,
            tooltip: tooltipOf(`${plural(readyToMerge, 'release')} ready to merge`, deploying > 0 && `${deploying} in progress`),
          };
        }
        return deploying
          ? {
              tone: 'active',
              count: deploying,
              tooltip: `${plural(deploying, 'release')} in progress`,
            }
          : undefined;
      case '/dependabot':
        if (dependabot.data?.attention) {
          return {
            tone: 'error',
            tooltip: tooltipOf('The last run needs attention', pending > 0 && `${plural(pending, 'pull request')} waiting`),
          };
        }
        if (pending) {
          return {
            tone: 'attention',
            count: pending,
            tooltip: tooltipOf(`${plural(pending, 'pull request')} waiting`, dependabot.data?.working && 'run in progress'),
          };
        }
        return dependabot.data?.working ? { tone: 'active', busy: true, tooltip: 'Run in progress' } : undefined;
      default:
        return undefined;
    }
  };
  const sessionsPending = signalOf('sessions');
  const tools = (
    <>
      <UsageWidget />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={sessions.open ? 'Hide the sessions panel' : 'Show the sessions panel'}
            aria-pressed={sessions.open}
            className={cn('relative', sessions.open && 'bg-accent text-primary')}
            onClick={() => updateSessions({ open: !sessions.open })}
          >
            {sessions.side === 'right' ? <PanelRightIcon /> : <PanelLeftIcon />}
            {sessionsPending && (
              <span className={cn('absolute top-1 right-1 size-1.5 rounded-full', sessionsPending.tone === 'attention' ? 'bg-warn' : 'bg-info')} />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {sessionsPending ? `Sessions: ${sessionsPending.tooltip}` : sessions.open ? 'Hide the sessions panel' : 'Show the sessions panel'}
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={isDemoMode() ? 'Exit demo mode' : 'Try demo mode'}
            aria-pressed={isDemoMode()}
            className={cn(isDemoMode() && 'bg-info/15 text-info')}
            onClick={() => setDemoMode(!isDemoMode())}
          >
            <FlaskConicalIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{isDemoMode() ? 'Exit demo mode' : 'Try demo mode: explore with fictitious data'}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" asChild className={cn(path.startsWith('/settings') && 'bg-accent text-primary')}>
            <a href="#/settings" aria-label="Settings" aria-current={path.startsWith('/settings') ? 'page' : undefined}>
              <SettingsIcon />
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Lock" onClick={() => void post('/api/auth/logout').then(() => window.location.reload())}>
            <LockIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Lock the app</TooltipContent>
      </Tooltip>
    </>
  );
  return (
    <TooltipProvider>
      <AnnouncementDialog items={deploys.data?.items ?? []} onChanged={() => deploys.reload()} navigate={navigate} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
      <div className="flex h-full flex-col">
        <TopNav path={path} signalOf={signalOf} onSearch={() => setPaletteOpen(true)} tools={tools} />
        <UpdateBanner activeRuns={active} />
        {isDemoMode() && <DemoBanner navigate={navigate} />}
        <div className="flex min-h-0 flex-1">
          {sessions.open && sessions.side === 'left' && sessionsPanel}
          <main className="relative isolate min-h-0 min-w-0 flex-1 overflow-auto">{page}</main>
          {sessions.open && sessions.side === 'right' && sessionsPanel}
        </div>
      </div>
    </TooltipProvider>
  );
}

export function App() {
  const [auth, setAuth] = useState<AuthState>();
  const load = useCallback(() => void get<AuthState>('/api/auth/state').then(setAuth), []);
  useEffect(() => {
    load();
    const on = (): void => load();
    window.addEventListener('orrery:unauthorized', on);
    return () => window.removeEventListener('orrery:unauthorized', on);
  }, [load]);
  if (!auth) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
        <Spinner /> Loading...
      </div>
    );
  }
  if (auth.passphraseSet && !auth.authenticated) {
    return <LoginPage onLoggedIn={load} />;
  }
  if (!auth.setupCompleted || auth.setupRequired) {
    return (
      <div className="h-full overflow-auto">
        <SetupPage passphraseSet={auth.passphraseSet} onFinished={load} />
      </div>
    );
  }
  return <Shell />;
}

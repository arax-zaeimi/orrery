import {
  BotIcon,
  CalendarClockIcon,
  ClipboardListIcon,
  FlaskConicalIcon,
  GitCompareArrowsIcon,
  GitPullRequestIcon,
  MessageSquareTextIcon,
  PlugIcon,
  RabbitIcon,
  RocketIcon,
  RouteIcon,
  ScrollTextIcon,
  ServerIcon,
  ShieldCheckIcon,
  WorkflowIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

export interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
}

export interface Orbit {
  id: 'work' | 'ship' | 'watch' | 'control';
  label: string;
  /** What the orbit is for, shown in the tooltip of its tab. */
  hint: string;
  items: NavItem[];
}

/**
 * The menu is four orbits in the order a day goes: work with agents, ship the result, watch the systems, then control
 * the agents themselves. Home and Settings sit outside the orbits. The pages of the open orbit show as the second row.
 */
export const ORBITS: Orbit[] = [
  {
    id: 'work',
    label: 'Work',
    hint: 'Chat, runs, work items and flows',
    items: [
      { path: '/investigate', label: 'Chat', icon: <MessageSquareTextIcon /> },
      { path: '/runs', label: 'Runs', icon: <WorkflowIcon /> },
      { path: '/workitems', label: 'Work items', icon: <ClipboardListIcon /> },
      { path: '/flows', label: 'Flows', icon: <RouteIcon /> },
    ],
  },
  {
    id: 'ship',
    label: 'Ship',
    hint: 'E2E tests, deployments and Dependabot',
    items: [
      { path: '/e2e', label: 'E2E tests', icon: <FlaskConicalIcon /> },
      { path: '/deployments', label: 'Deployments', icon: <RocketIcon /> },
      { path: '/dependabot', label: 'Dependabot', icon: <GitPullRequestIcon /> },
    ],
  },
  {
    id: 'watch',
    label: 'Watch',
    hint: 'Monitoring, queues and automations',
    items: [
      { path: '/monitoring', label: 'Reports', icon: <ScrollTextIcon /> },
      { path: '/monitoring/services', label: 'Services', icon: <ServerIcon /> },
      { path: '/rabbitmq', label: 'RabbitMQ', icon: <RabbitIcon /> },
      { path: '/automations', label: 'Automations', icon: <CalendarClockIcon /> },
    ],
  },
  {
    id: 'control',
    label: 'Control',
    hint: 'Agents, MCP servers, model comparison and audit',
    items: [
      { path: '/library', label: 'Agents & skills', icon: <BotIcon /> },
      { path: '/mcp', label: 'MCP servers', icon: <PlugIcon /> },
      { path: '/compare', label: 'Compare models', icon: <GitCompareArrowsIcon /> },
      { path: '/audit', label: 'Audit', icon: <ShieldCheckIcon /> },
    ],
  },
];

/** The path as a `/section` prefix test: '/runs' matches '/runs/abc' but not '/runsheet'. */
export const under = (path: string, base: string): boolean => path === base || path.startsWith(`${base}/`);

/** The orbit a page belongs to; undefined for Home, Settings and unknown paths. */
export function orbitOf(path: string): Orbit | undefined {
  return ORBITS.find((o) => o.items.some((i) => under(path, i.path)));
}

/** The item of the open orbit that the path is on; the longest match wins so Reports and Services do not both light up. */
export function activeItem(orbit: Orbit | undefined, path: string): NavItem | undefined {
  return orbit?.items.filter((i) => under(path, i.path)).sort((a, b) => b.path.length - a.path.length)[0];
}

/** What a menu item has to say: the most important state as one small badge, every state in its tooltip. */
export interface NavSignal {
  tone: 'error' | 'attention' | 'ready' | 'active';
  /** Shown in the badge; a spinner when busy without a count, "!" otherwise. */
  count?: number;
  busy?: boolean;
  tooltip: string;
}

const RANK: Record<NavSignal['tone'], number> = { error: 3, attention: 2, ready: 1, active: 0 };

/** The signal of an orbit: the most urgent of its pages. */
export function strongest(signals: (NavSignal | undefined)[]): NavSignal | undefined {
  return signals.filter((s): s is NavSignal => !!s).sort((a, b) => RANK[b.tone] - RANK[a.tone])[0];
}

/**
 * What can go on the Home screen, without any UI: ids, sizes and where each widget belongs. The React side
 * (widgets/registry.tsx) maps the same ids to components; the layout model and its tests only need this.
 */
export type WidgetSize = 'S' | 'M' | 'L' | 'XL';
export const SIZES: WidgetSize[] = ['S', 'M', 'L', 'XL'];

/** The four orbits of the menu, so a widget sits where the page it comes from sits. */
export type WidgetCategory = 'Work' | 'Ship' | 'Watch' | 'Control';

export interface WidgetDef {
  id: string;
  title: string;
  description: string;
  category: WidgetCategory;
  /** Where the data comes from, shown as a small tag in the gallery. */
  source: string;
  sizes: WidgetSize[];
  defaultSize: WidgetSize;
  /** Widgets sharing a group show the same data differently and can be swapped from the view switcher. */
  group?: 'sprint-views';
  /** Can have its row limit set in the widget settings. */
  rows?: boolean;
}

export const WIDGETS: WidgetDef[] = [
  {
    id: 'pipeline',
    title: 'Pipeline',
    description: 'Every item as a run through its stages, with what it waits on.',
    category: 'Work',
    source: 'work items',
    sizes: ['L', 'XL'],
    defaultSize: 'XL',
    group: 'sprint-views',
    rows: true,
  },
  {
    id: 'timeline',
    title: 'Timeline',
    description: 'A trace of the day: which runs worked and which waited.',
    category: 'Work',
    source: 'runs',
    sizes: ['L', 'XL'],
    defaultSize: 'XL',
    group: 'sprint-views',
    rows: true,
  },
  {
    id: 'board',
    title: 'Board',
    description: 'Lanes by stage with a card per item.',
    category: 'Work',
    source: 'work items',
    sizes: ['L', 'XL'],
    defaultSize: 'XL',
    group: 'sprint-views',
  },
  {
    id: 'list',
    title: 'List',
    description: 'A dense table of the sprint, most urgent first.',
    category: 'Work',
    source: 'work items',
    sizes: ['L', 'XL'],
    defaultSize: 'XL',
    group: 'sprint-views',
    rows: true,
  },
  {
    id: 'sprint-health',
    title: 'Sprint health',
    description: 'Progress against the calendar, the pace and what to watch.',
    category: 'Work',
    source: 'work items',
    sizes: ['M', 'L'],
    defaultSize: 'M',
  },
  {
    id: 'needs-you',
    title: 'Needs you',
    description: 'Questions, approvals and releases waiting for a person.',
    category: 'Work',
    source: 'runs, flows, deployments',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'live-runs',
    title: 'Live runs',
    description: 'Agents working right now, with their progress.',
    category: 'Work',
    source: 'runs',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'activity',
    title: 'Activity',
    description: 'The latest things agents and flows did.',
    category: 'Work',
    source: 'runs, flows',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'recent-chats',
    title: 'Recent chats',
    description: 'Pick a conversation up where you left it.',
    category: 'Work',
    source: 'chats',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'quick-ask',
    title: 'Quick ask',
    description: 'Type a question or a task and start a chat from Home.',
    category: 'Work',
    source: 'chat',
    sizes: ['L', 'XL'],
    defaultSize: 'XL',
  },
  {
    id: 'stat-agents',
    title: 'Agents running',
    description: 'How many agents are working and how many slots are free.',
    category: 'Work',
    source: 'runs',
    sizes: ['S'],
    defaultSize: 'S',
  },
  {
    id: 'stat-waiting',
    title: 'Waiting on you',
    description: 'The number of things that need a person.',
    category: 'Work',
    source: 'runs, flows',
    sizes: ['S'],
    defaultSize: 'S',
  },
  {
    id: 'stat-prs',
    title: 'Open pull requests',
    description: 'Review requests and Dependabot pull requests.',
    category: 'Ship',
    source: 'GitHub',
    sizes: ['S'],
    defaultSize: 'S',
  },
  {
    id: 'stat-spend',
    title: 'Spend this month',
    description: 'Cost and tokens of this month.',
    category: 'Control',
    source: 'usage',
    sizes: ['S'],
    defaultSize: 'S',
  },
  {
    id: 'pull-requests',
    title: 'Pull requests',
    description: 'Pull requests waiting for review, with approvals and checks.',
    category: 'Ship',
    source: 'GitHub',
    sizes: ['M', 'L', 'XL'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'deployments',
    title: 'Deployments',
    description: 'Releases in flight, rollout checks and who has to approve.',
    category: 'Ship',
    source: 'Azure Pipelines',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'dependabot',
    title: 'Dependabot',
    description: 'Dependabot pull requests and the task each one is linked to.',
    category: 'Ship',
    source: 'GitHub',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'e2e-runs',
    title: 'E2E test runs',
    description: 'The latest end-to-end runs and their result.',
    category: 'Ship',
    source: 'E2E tests',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'monitoring',
    title: 'Monitoring',
    description: 'The latest report: findings, severity and what is ready to fix.',
    category: 'Watch',
    source: 'Datadog, Snyk',
    sizes: ['M', 'L', 'XL'],
    defaultSize: 'L',
  },
  {
    id: 'rabbitmq',
    title: 'RabbitMQ queues',
    description: 'Messages waiting and consumers of the busiest queues.',
    category: 'Watch',
    source: 'RabbitMQ',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'automations',
    title: 'Automations',
    description: 'The next run and the last result of each schedule.',
    category: 'Watch',
    source: 'automations',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'mcp-gateway',
    title: 'MCP gateway',
    description: 'Servers that are connected, failing or need a sign-in.',
    category: 'Control',
    source: 'MCP',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
  {
    id: 'blocked-calls',
    title: 'Blocked tool calls',
    description: 'Calls the gateway refused or that failed, from the audit.',
    category: 'Control',
    source: 'audit',
    sizes: ['M', 'L'],
    defaultSize: 'M',
    rows: true,
  },
];

export const WIDGET_BY_ID: Record<string, WidgetDef> = Object.fromEntries(WIDGETS.map((w) => [w.id, w]));

export const CATEGORIES: WidgetCategory[] = ['Work', 'Ship', 'Watch', 'Control'];

export const isWidget = (id: string): boolean => id in WIDGET_BY_ID;

/** The size to use when moving a widget into a slot: its own if still allowed, else the default of the new widget. */
export function sizeFor(widget: string, wanted?: WidgetSize): WidgetSize {
  const def = WIDGET_BY_ID[widget];
  if (!def) {
    return wanted ?? 'M';
  }
  return wanted && def.sizes.includes(wanted) ? wanted : def.defaultSize;
}

/** Columns of the 12-column grid each size takes on a wide screen. */
export const SPAN: Record<WidgetSize, number> = { S: 3, M: 4, L: 8, XL: 12 };

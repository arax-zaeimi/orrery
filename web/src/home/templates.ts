import { type HomeState, type LayoutTemplate, layoutFromTemplate } from './model';

/** The layouts Orrery ships. The first three are what a new install starts with; all can be applied to any layout. */
export const TEMPLATES: LayoutTemplate[] = [
  {
    id: 'sprint',
    name: 'Sprint',
    description: 'The sprint as a pipeline, with what needs you and how the sprint is doing.',
    items: [['stat-agents'], ['stat-waiting'], ['stat-prs'], ['stat-spend'], ['pipeline'], ['needs-you'], ['activity'], ['sprint-health']],
  },
  {
    id: 'oncall',
    name: 'On-call',
    description: 'Monitoring, queues, automations and what the gateway blocked.',
    items: [
      ['stat-waiting'],
      ['stat-prs'],
      ['stat-agents'],
      ['stat-spend'],
      ['monitoring', 'L'],
      ['needs-you'],
      ['rabbitmq'],
      ['deployments'],
      ['automations'],
      ['blocked-calls'],
      ['live-runs'],
    ],
  },
  {
    id: 'developer',
    name: 'Developer',
    description: 'Ask, then your pull requests, live runs and recent chats.',
    items: [['quick-ask'], ['live-runs', 'L'], ['pull-requests'], ['list', 'L'], ['recent-chats'], ['stat-spend']],
  },
  {
    id: 'release',
    name: 'Release manager',
    description: 'Deployments, pull requests, E2E runs and Dependabot in one place.',
    items: [
      ['stat-waiting'],
      ['stat-prs'],
      ['stat-agents'],
      ['stat-spend'],
      ['deployments', 'L'],
      ['needs-you'],
      ['pull-requests', 'L'],
      ['e2e-runs'],
      ['dependabot', 'M'],
      ['mcp-gateway'],
    ],
  },
];

export const TEMPLATE_BY_ID: Record<string, LayoutTemplate> = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));

export function initialState(): HomeState {
  const layouts = TEMPLATES.slice(0, 3).map((t) => layoutFromTemplate(t));
  return { layouts, activeId: layouts[0]!.id, defaultId: layouts[0]!.id };
}

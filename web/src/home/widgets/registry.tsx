import type { ComponentType } from 'react';
import type { WidgetProps } from './kit';
import {
  AutomationsWidget,
  BlockedCallsWidget,
  DependabotWidget,
  DeploymentsWidget,
  E2eRunsWidget,
  McpGatewayWidget,
  MonitoringWidget,
  PullRequestsWidget,
  RabbitWidget,
  StatPrsWidget,
  StatSpendWidget,
} from './ops';
import { BoardWidget, ListWidget, PipelineWidget, TimelineWidget } from './pipeline';
import {
  ActivityWidget,
  LiveRunsWidget,
  NeedsYouWidget,
  QuickAskWidget,
  RecentChatsWidget,
  SprintHealthWidget,
  StatAgentsWidget,
  StatWaitingWidget,
} from './work';

/** The component of each widget id of the catalog, and the page its title opens. */
export const WIDGET_VIEW: Record<string, { component: ComponentType<WidgetProps>; path?: string }> = {
  pipeline: { component: PipelineWidget, path: '/workitems' },
  timeline: { component: TimelineWidget, path: '/runs' },
  board: { component: BoardWidget, path: '/workitems' },
  list: { component: ListWidget, path: '/workitems' },
  'sprint-health': { component: SprintHealthWidget, path: '/workitems' },
  'needs-you': { component: NeedsYouWidget },
  'live-runs': { component: LiveRunsWidget, path: '/runs' },
  activity: { component: ActivityWidget, path: '/runs' },
  'recent-chats': { component: RecentChatsWidget, path: '/investigate' },
  'quick-ask': { component: QuickAskWidget, path: '/investigate' },
  'stat-agents': { component: StatAgentsWidget, path: '/runs' },
  'stat-waiting': { component: StatWaitingWidget },
  'stat-prs': { component: StatPrsWidget, path: '/dependabot' },
  'stat-spend': { component: StatSpendWidget, path: '/settings' },
  'pull-requests': { component: PullRequestsWidget },
  deployments: { component: DeploymentsWidget, path: '/deployments' },
  dependabot: { component: DependabotWidget, path: '/dependabot' },
  'e2e-runs': { component: E2eRunsWidget, path: '/e2e' },
  monitoring: { component: MonitoringWidget, path: '/monitoring' },
  rabbitmq: { component: RabbitWidget, path: '/rabbitmq' },
  automations: { component: AutomationsWidget, path: '/automations' },
  'mcp-gateway': { component: McpGatewayWidget, path: '/mcp' },
  'blocked-calls': { component: BlockedCallsWidget, path: '/audit' },
};

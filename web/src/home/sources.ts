import type { Source } from './data';
import { useSource } from './data';
import type { Automation, Iteration, McpStatus, RunSnapshot, SettingsView, WorkItem, WorkItemSnapshot } from '../types';
import type { Flow } from '../pages/flows/shared';
import type { Deployment } from '../pages/deployments/shared';
import type { DependabotView } from '../pages/Dependabot';
import type { ReviewWatchView } from '../components/ReviewRequests';
import type { UsageSummary } from '../components/UsageWidget';
import type { Overview } from '../pages/monitoring/shared';
import type { RunSummary } from '../pages/e2e/model';

/** The shared lists the widgets read. A widget that is not on screen does not load or listen to anything. */
export const useRuns = (): Source<RunSnapshot[]> => useSource('/api/runs?limit=100', ['run']);
export const useFlows = (): Source<Flow[]> => useSource('/api/flows', ['flow']);
export const useDeployments = (): Source<{ items: Deployment[] }> => useSource('/api/deploy', ['deploy']);
export const useDependabot = (): Source<DependabotView> => useSource('/api/dependabot', ['dependabot']);
export const useReviews = (): Source<ReviewWatchView> => useSource('/api/reviews', ['reviews']);
export const useUsage = (): Source<UsageSummary> => useSource('/api/usage');
export const useMonitoring = (): Source<Overview> => useSource('/api/monitoring', ['monitoring']);
export const useE2eRuns = (): Source<RunSummary[]> => useSource('/api/e2e/runs?limit=50', ['e2e.run']);
export const useAutomations = (): Source<Automation[]> => useSource('/api/automations', ['automation']);
export const useMcp = (): Source<McpStatus[]> => useSource('/api/mcp', ['mcp']);
export const useAudit = (): Source<{ id: number; ts: number; server: string; tool: string; ok: number; error?: string }[]> => useSource('/api/audit?limit=300');

export interface Sprint {
  items: WorkItem[];
  iteration?: Iteration;
  board?: string;
}

/** The sprint of the board chosen in Settings: its area first, then its work items. */
export function useSprint(): Source<Sprint> {
  const settings = useSource<SettingsView>('/api/settings');
  const area = settings.data ? settings.data.activeArea || settings.data.areas[0]?.name : undefined;
  const snap = useSource<WorkItemSnapshot>(area ? `/api/workitems?area=${encodeURIComponent(area)}&view=sprint` : undefined, ['workitem']);
  if (snap.data) {
    return { ...snap, data: { items: snap.data.items, iteration: snap.data.iteration, board: snap.data.board.name } };
  }
  const nothingToLoad = settings.data && !area;
  return {
    data: nothingToLoad ? { items: [] } : undefined,
    error: snap.error ?? settings.error,
    loading: snap.loading || settings.loading,
    reload: snap.reload,
  };
}

import { cachedModels } from './models.js';
import type { Candidate, FailoverStep } from './failover.js';
import { engineSettings, isAcpEngine, listEngines } from './registry.js';

/** The fallback list when switching is on and there is somewhere to switch to. */
export function activeFailover(): { chain: FailoverStep[]; creditMinutes?: number } | undefined {
  const f = engineSettings().failover;

  return f?.enabled && f.chain.length ? { chain: f.chain, creditMinutes: f.creditCooldownMinutes } : undefined;
}

function modelOf(step: FailoverStep): { id: string; capabilities?: string[]; contextLength?: number } | undefined {
  const cache = cachedModels(step.engine);
  const id = step.model || cache?.defaultId;

  return cache?.models.find((m) => m.id === id);
}

/** The steps of the list as the picker needs them: switched on, an agent or not, known to lack tool calling or not. */
export function candidatesOf(chain: FailoverStep[]): Candidate[] {
  const on = new Set(listEngines().map((e) => e.id));

  return chain.map((c) => {
    const info = modelOf(c);

    return { ...c, enabled: on.has(c.engine), agent: isAcpEngine(c.engine), noTools: !!info?.capabilities && !info.capabilities.includes('tools') };
  });
}

/** Context window in tokens: what the model lists, 8K for a local model that does not say (Ollama's usual limit), a large one for the agents. */
export function contextTokensOf(step: FailoverStep): number | undefined {
  if (isAcpEngine(step.engine)) {
    return 200_000;
  }

  return modelOf(step)?.contextLength ?? (step.engine === 'ollama' ? 8_192 : 32_000);
}

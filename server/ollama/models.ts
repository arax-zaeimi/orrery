import type { ModelInfo } from '../engine/models.js';
import { ollamaKey, ollamaSettings } from './config.js';
import { type InstalledModel, OllamaClient } from './client.js';

export const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0)} GB`;

export function clientFor(endpoint = ollamaSettings().endpoint): OllamaClient {
  if (!endpoint) {
    throw new Error('Ollama is not set up yet: choose Docker or a remote server in Settings > Engines.');
  }

  return new OllamaClient(endpoint, ollamaKey());
}

/** One line for a model: "8.0B · Q4_K_M · 4.9 GB · 40K context · tools". */
export function describeModel(m: InstalledModel, d?: { capabilities: string[]; contextLength?: number }): string {
  return [
    m.parameterSize,
    m.quantization,
    gb(m.sizeBytes),
    d?.contextLength ? `${Math.round(d.contextLength / 1024)}K context` : undefined,
    d?.capabilities.length ? d.capabilities.filter((c) => c !== 'completion').join(', ') : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The installed models as the model pickers list them, with capabilities read from the server (best effort, a few at a time). */
export async function ollamaModels(): Promise<ModelInfo[] & { defaultId?: string }> {
  const client = clientFor();
  const installed = await client.list();
  const details = new Map<string, Awaited<ReturnType<OllamaClient['show']>>>();
  const queue = [...installed];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        const d = await client.show(m.name).catch(() => undefined);
        if (d) {
          details.set(m.name, d);
        }
      }
    }),
  );
  const models: ModelInfo[] & { defaultId?: string } = installed
    .filter((m) => !details.get(m.name)?.capabilities.includes('embedding') || details.get(m.name)?.capabilities.includes('completion'))
    .map((m) => {
      const d = details.get(m.name);

      return {
        id: m.name,
        name: m.name,
        description: describeModel(m, d),
        capabilities: d?.capabilities.filter((c) => c !== 'completion'),
        contextLength: d?.contextLength,
        sizeBytes: m.sizeBytes,
      };
    })
    .sort((a, b) => Number(!!b.capabilities?.includes('tools')) - Number(!!a.capabilities?.includes('tools')) || a.id.localeCompare(b.id));
  const wanted = ollamaSettings().model;
  models.defaultId = models.find((m) => m.id === wanted)?.id ?? models.find((m) => m.capabilities?.includes('tools'))?.id ?? models[0]?.id;

  return models;
}

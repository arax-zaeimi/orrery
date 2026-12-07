/**
 * Ollama in the demo: a simulated machine with Docker and a GPU, an install that takes a few seconds, a model library to
 * search and downloads that progress, so the whole flow can be tried without anything installed.
 */
import type { ModelsView } from '../../components/ModelSelect';
import type { FitVerdict, OllamaFit, OllamaHost, OllamaInstalledModel, OllamaInstallJob, OllamaLibraryModel, OllamaPullJob, OllamaStatus, OllamaVariant } from '../../types';
import { DemoHttpError, route } from '../router';
import { emit, sleep } from '../util';

const GB = 1024 ** 3;
const HOST: OllamaHost = { memTotalGb: 32, memFreeGb: 21.4, vramTotalGb: 12, vramFreeGb: 11.2, cpuCores: 12, source: 'docker', gpuName: 'NVIDIA GeForce RTX 4070' };

const state = {
  installed: false,
  enabled: false,
  mode: 'docker' as 'docker' | 'remote',
  remoteUrl: '',
  contextLength: 16384,
  install: undefined as OllamaInstallJob | undefined,
  models: [] as (OllamaInstalledModel & { capabilities: string[]; context: number })[],
  pulls: new Map<string, OllamaPullJob>(),
};

/** The engine of the settings list, once Ollama is on. */
export function ollamaEngine(): { id: string; label: string; kind: 'api'; model?: string } | undefined {
  return state.enabled ? { id: 'ollama', label: 'Ollama', kind: 'api', model: state.models[0]?.name } : undefined;
}

export function ollamaModelsView(): ModelsView {
  return {
    models: [...state.models]
      .sort((a, b) => Number(b.capabilities.includes('tools')) - Number(a.capabilities.includes('tools')))
      .map((m) => ({
        id: m.name,
        name: m.name,
        description: `${m.parameterSize} ${m.quantization} · ${(m.sizeBytes / GB).toFixed(1)} GB on disk`,
        capabilities: m.capabilities,
        contextLength: m.context,
        sizeBytes: m.sizeBytes,
      })),
    defaultId: state.models[0]?.name,
    configured: null,
    last: {},
  };
}

function fit(sizeGb: number, ctx: number): OllamaFit {
  const need = Math.round((sizeGb + 0.6 + sizeGb * 0.12 * (ctx / 16384)) * 10) / 10;
  const vram = (HOST.vramTotalGb ?? 0) * 0.95;
  const ram = (HOST.memTotalGb ?? 0) - 1.5;
  let verdict: FitVerdict;
  let message: string;
  let tps: number | undefined;
  if (need <= vram) {
    verdict = 'gpu';
    tps = Math.round(300 / Math.max(sizeGb, 0.5));
    message = 'Fits in GPU memory: fast.';
  } else if (need <= vram + ram * 0.6 && need > vram) {
    verdict = 'partial';
    tps = Math.round(60 / Math.max(sizeGb / 4, 1));
    message = 'Part of the model runs on the GPU, the rest on the CPU: slower.';
  } else if (need <= ram * 0.85) {
    verdict = 'cpu';
    tps = Math.max(1, Math.round(25 / Math.max(sizeGb, 0.5)));
    message = 'Does not fit the GPU: runs on the CPU, slowly.';
  } else if (need <= ram) {
    verdict = 'tight';
    tps = 1;
    message = 'Barely fits memory: expect swapping and very slow answers.';
  } else {
    verdict = 'too-large';
    message = `Needs about ${need} GB: more than this machine has.`;
  }
  return { verdict, needGb: need, tokensPerSecond: tps, message };
}

interface Entry {
  name: string;
  description: string;
  capabilities: string[];
  sizes: [string, number][];
  pulls: number;
  tags: number;
  updated: string;
  context: number;
}

const LIBRARY: Entry[] = [
  { name: 'llama3.3', description: "Meta's 70B model with performance similar to the 405B model of the previous generation.", capabilities: ['tools'], sizes: [['70b', 42.5]], pulls: 2_900_000, tags: 14, updated: '2 months ago', context: 131072 },
  { name: 'llama3.1', description: 'Llama 3.1 is a state-of-the-art model from Meta, available in 8B, 70B and 405B parameter sizes.', capabilities: ['tools'], sizes: [['8b', 4.9], ['70b', 43], ['405b', 243]], pulls: 108_000_000, tags: 93, updated: '3 months ago', context: 131072 },
  { name: 'qwen3', description: 'Qwen3 is the latest generation of large language models in the Qwen series, with dense and mixture-of-experts models.', capabilities: ['tools', 'thinking'], sizes: [['0.6b', 0.5], ['1.7b', 1.4], ['4b', 2.6], ['8b', 5.2], ['14b', 9.3], ['32b', 20]], pulls: 9_200_000, tags: 58, updated: '1 week ago', context: 40960 },
  { name: 'qwen2.5-coder', description: 'The latest series of code-specific Qwen models, with significant improvements in code generation, code reasoning and code fixing.', capabilities: ['tools'], sizes: [['1.5b', 1], ['7b', 4.7], ['14b', 9], ['32b', 20]], pulls: 7_100_000, tags: 199, updated: '4 months ago', context: 32768 },
  { name: 'gemma3', description: 'The current, most capable model that runs on a single GPU.', capabilities: ['vision'], sizes: [['1b', 0.8], ['4b', 3.3], ['12b', 8.1], ['27b', 17]], pulls: 12_400_000, tags: 29, updated: '5 weeks ago', context: 131072 },
  { name: 'deepseek-r1', description: 'DeepSeek-R1 is a family of open reasoning models with performance approaching that of leading models.', capabilities: ['tools', 'thinking'], sizes: [['1.5b', 1.1], ['7b', 4.7], ['8b', 5.2], ['14b', 9], ['32b', 20], ['70b', 43]], pulls: 61_000_000, tags: 35, updated: '3 months ago', context: 131072 },
  { name: 'llava', description: 'LLaVA is a multimodal model combining a vision encoder and Vicuna for visual and language understanding.', capabilities: ['vision'], sizes: [['7b', 4.7], ['13b', 8], ['34b', 20]], pulls: 5_600_000, tags: 98, updated: '1 year ago', context: 32768 },
  { name: 'nomic-embed-text', description: 'A high-performing open embedding model with a large token context window.', capabilities: ['embedding'], sizes: [], pulls: 31_000_000, tags: 3, updated: '1 year ago', context: 8192 },
];

const paramsOf = (size: string): number => parseFloat(size);

function statusNow(): OllamaStatus {
  const containers = state.installed ? [{ id: 'a1b2c3', name: 'orrery-ollama', image: 'ollama/ollama', state: 'running', hostPort: 11434, managed: true }] : [];
  return {
    settings: { enabled: state.enabled, mode: state.mode, remoteUrl: state.remoteUrl || undefined, container: state.installed ? 'orrery-ollama' : undefined, endpoint: state.installed ? 'http://localhost:11434' : undefined, contextLength: state.contextLength, keySet: false },
    enabled: state.enabled,
    isDefault: false,
    docker: { available: true, version: '27.3.1', memTotalGb: 24, cpuCores: 12, nvidia: true },
    containers,
    reachable: state.installed,
    version: state.installed ? '0.9.0' : undefined,
    installed: state.models.map(({ capabilities: _c, context: _x, ...m }) => m),
    host: HOST,
    install: state.install,
    pulls: [...state.pulls.values()],
    inContainer: false,
  };
}

route('GET', '/api/ollama/status', statusNow);

route('PUT', '/api/ollama/connection', (req) => {
  state.mode = req.body?.mode === 'remote' ? 'remote' : 'docker';
  state.remoteUrl = String(req.body?.remoteUrl ?? '');
  state.contextLength = Number(req.body?.contextLength) || state.contextLength;
  return statusNow();
});

route('POST', '/api/ollama/enable', () => {
  if (state.mode === 'remote' && !state.installed) {
    state.installed = true;
    seedModel();
  }
  if (!state.installed) {
    throw new DemoHttpError(400, 'Ollama is not installed in Docker yet: install it first.');
  }
  state.enabled = true;
  return { ok: true, message: `Connected. ${state.models.length ? `${state.models.length} model${state.models.length === 1 ? '' : 's'} available.` : 'No model is installed yet: search the library below and install one.'}`, models: [], needsSignIn: false, status: statusNow() };
});

route('POST', '/api/ollama/disable', () => {
  state.enabled = false;
  return statusNow();
});

route('POST', '/api/ollama/container/:action', (req) => {
  if (req.params.action === 'remove') {
    state.installed = false;
    state.enabled = false;
    state.install = undefined;
  }
  return statusNow();
});

function seedModel(): void {
  /* The remote server of the demo has one model already. */
  if (!state.models.length) {
    addModel('llama3.1:8b');
  }
}

function addModel(tag: string): void {
  const [name, size = 'latest'] = tag.split(':');
  const entry = LIBRARY.find((e) => e.name === name);
  const sizeGb = entry?.sizes.find(([s]) => s === size)?.[1] ?? 4.9;
  state.models.unshift({
    name: tag,
    sizeBytes: Math.round(sizeGb * GB),
    parameterSize: `${paramsOf(size) || 8}B`,
    quantization: 'Q4_K_M',
    family: name,
    capabilities: entry?.capabilities ?? ['tools'],
    context: Math.min(entry?.context ?? 8192, state.contextLength),
  });
}

route('POST', '/api/ollama/install', () => {
  if (state.install?.state === 'running') {
    return state.install;
  }
  const job: OllamaInstallJob = { state: 'running', lines: ['Checking Docker...'] };
  state.install = job;
  const steps = [
    'Pulling ollama/ollama:latest...',
    'latest: Pulling from ollama/ollama',
    '3e0a5b1c2d44: Pull complete',
    '7f1b0e8a9c21: Pull complete',
    'Digest: sha256:9d5c...e41f',
    'Starting the container orrery-ollama (GPU enabled, context 16384)...',
    'Waiting for Ollama to answer...',
  ];
  void (async () => {
    for (const line of steps) {
      await sleep(700);
      job.lines = [...job.lines, line];
      emit('ollama', { kind: 'install', install: { ...job } });
    }
    await sleep(600);
    state.installed = true;
    state.enabled = true;
    job.lines = [...job.lines, 'Ollama 0.9.0 is running and switched on. Install a model to start using it.'];
    job.state = 'done';
    emit('ollama', { kind: 'install', install: { ...job } });
  })();
  return job;
});

route('GET', '/api/ollama/search', (req) => {
  const q = (req.query.get('q') ?? '').toLowerCase().trim();
  const cap = req.query.get('capability') ?? '';
  const sort = req.query.get('sort') ?? 'popular';
  let list = LIBRARY.filter((e) => (!q || `${e.name} ${e.description}`.toLowerCase().includes(q)) && (!cap || e.capabilities.includes(cap)));
  list = sort === 'newest' ? [...list].reverse() : list;
  const models: OllamaLibraryModel[] = list.map((e) => ({
    name: e.name,
    description: e.description,
    capabilities: e.capabilities,
    sizes: e.sizes.map(([s]) => s),
    pulls: e.pulls,
    tags: e.tags,
    updated: e.updated,
    context: e.context,
    fits: e.sizes.map(([size, gb]) => ({ size, fit: fit(gb, Math.min(state.contextLength, e.context)) })),
    installedTags: state.models.filter((m) => m.name.split(':')[0] === e.name).map((m) => m.name),
  }));
  return { models, host: HOST };
});

route('GET', '/api/ollama/library/:name', (req) => {
  const e = LIBRARY.find((x) => x.name === req.params.name);
  if (!e) {
    throw new DemoHttpError(404, 'Unknown model');
  }
  const sizes = e.sizes.length ? e.sizes : ([['latest', 0.3]] as [string, number][]);
  const variants: OllamaVariant[] = sizes.flatMap(([size, gb]) => [
    { tag: `${e.name}:${size}`, sizeBytes: Math.round(gb * GB), context: e.context, inputs: e.capabilities.includes('vision') ? ['Text', 'Image'] : ['Text'], fit: fit(gb, Math.min(state.contextLength, e.context)), installed: state.models.some((m) => m.name === `${e.name}:${size}`) },
    ...(gb > 1.5 && !e.capabilities.includes('embedding')
      ? [{ tag: `${e.name}:${size}-instruct-q8_0`, sizeBytes: Math.round(gb * 1.8 * GB), context: e.context, inputs: ['Text'], fit: fit(gb * 1.8, Math.min(state.contextLength, e.context)), installed: false }]
      : []),
  ]);
  return { variants, host: HOST, contextLength: state.contextLength };
});

route('POST', '/api/ollama/pull', (req) => {
  const tag = String(req.body?.model ?? '');
  const job: OllamaPullJob = { model: tag, state: 'running', status: 'pulling manifest', completed: 0, total: 1, startedAt: Date.now() };
  state.pulls.set(tag, job);
  void (async () => {
    for (let i = 1; i <= 20; i++) {
      await sleep(250);
      if (job.state !== 'running') {
        return;
      }
      job.status = i < 2 ? 'pulling manifest' : i < 19 ? 'pulling layer' : 'verifying sha256 digest';
      job.completed = i / 20;
      emit('ollama', { kind: 'pull', job: { ...job } });
    }
    job.state = 'done';
    job.status = 'success';
    job.endedAt = Date.now();
    addModel(tag);
    emit('ollama', { kind: 'pull', job: { ...job } });
  })();
  return job;
});

route('POST', '/api/ollama/pull/cancel', (req) => {
  const job = state.pulls.get(String(req.body?.model ?? ''));
  if (job?.state === 'running') {
    job.state = 'cancelled';
    emit('ollama', { kind: 'pull', job: { ...job } });
  }
  return { ok: true };
});

route('DELETE', '/api/ollama/models/:name', (req) => {
  state.models = state.models.filter((m) => m.name !== req.params.name);
  return statusNow();
});

route('GET', '/api/failover', () => ({ cooldowns: [] }));
route('POST', '/api/failover/reset', () => ({ ok: true }));

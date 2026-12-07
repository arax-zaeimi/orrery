import { sampleHost } from '../compare/capacity.js';
import { config } from '../config.js';
import { checkEngine, engineModels, type EngineCheck } from '../engine/models.js';
import { engineSettings } from '../engine/registry.js';
import { apiKeySecret } from '../engine/openai.js';
import { bus } from '../events.js';
import { secrets } from '../settings.js';
import { errorMessage, execText } from '../util.js';
import { DEFAULT_CONTEXT, OLLAMA_ENGINE, type OllamaSettings, ollamaSettings, saveOllamaSettings } from './config.js';
import { type InstalledModel, OllamaClient, normalizeBaseUrl } from './client.js';
import {
  type DockerInfo,
  MANAGED_CONTAINER,
  OLLAMA_IMAGE,
  OLLAMA_PORT,
  type OllamaContainer,
  containerAction,
  dockerInfo,
  endpointOf,
  findContainers,
  ownNetworks,
  runArgs,
  streamDocker,
} from './docker.js';
import { type Fit, type HostResources, assessFit, paramsOf, sizeFromParams } from './fit.js';
import { clientFor } from './models.js';
import { type LibraryModel, type ModelVariant, libraryVariants, searchLibrary, type Sort } from './search.js';

/* ---------- jobs: installing the container and downloading models ---------- */

export interface InstallJob {
  state: 'running' | 'done' | 'failed';
  lines: string[];
  error?: string;
}

export interface PullJob {
  model: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  status: string;
  completed?: number;
  total?: number;
  error?: string;
  startedAt: number;
  endedAt?: number;
}

let install: InstallJob | undefined;
const pulls = new Map<string, PullJob>();
const aborts = new Map<string, AbortController>();

const emit = (kind: string, data: unknown): void => bus.publish('ollama', { kind, ...(data as object) });

function installLine(line: string): void {
  if (install) {
    install.lines = [...install.lines, line].slice(-40);
    emit('install', { install });
  }
}

/* ---------- what the machine behind Ollama has ---------- */

/** Free GPU memory read inside the managed container, which sees the same GPU Ollama uses. */
async function containerGpu(name: string): Promise<{ name: string; totalGb: number; freeGb: number } | undefined> {
  const r = await execText('docker', ['exec', name, 'nvidia-smi', '--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'], {
    timeoutMs: 8000,
  });
  if (r.code !== 0) {
    return undefined;
  }
  const [gpu, total, free] = r.stdout
    .split('\n')[0]
    .split(',')
    .map((s) => s.trim());
  const t = Number(total);
  const f = Number(free);

  return Number.isFinite(t) ? { name: gpu, totalGb: Math.round((t / 1024) * 10) / 10, freeGb: Math.round((f / 1024) * 10) / 10 } : undefined;
}

/**
 * What the machine running Ollama has. The user's own numbers win (a remote server cannot be read); otherwise the Docker
 * engine's memory (what a container can use) and the GPU seen from inside the container; for a server on this machine, the machine.
 */
export async function hostResources(
  s: OllamaSettings,
  docker: DockerInfo | undefined,
  container: OllamaContainer | undefined,
  loaded: InstalledModel[],
): Promise<HostResources> {
  const loadedGb = loaded.reduce((sum, m) => sum + Math.max(0, (m.loadedBytes ?? 0) - (m.loadedVramBytes ?? 0)), 0) / 1024 ** 3;
  const res: HostResources = { source: 'unknown' };
  if (s.mode === 'docker' && docker?.available) {
    res.source = 'docker';
    res.memTotalGb = docker.memTotalGb;
    res.cpuCores = docker.cpuCores;
    if (docker.memTotalGb !== undefined) {
      const app = config.inContainer ? 1 : 0;
      res.memFreeGb = Math.max(0, Math.round((docker.memTotalGb - app - 0.5 - loadedGb) * 10) / 10);
    }
    if (container?.state === 'running' && docker.nvidia) {
      const gpu = await containerGpu(container.name).catch(() => undefined);
      if (gpu) {
        res.vramTotalGb = gpu.totalGb;
        res.vramFreeGb = gpu.freeGb;
        res.gpuName = gpu.name;
      }
    }
  } else if (s.mode === 'remote' && s.endpoint && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(s.endpoint)) {
    const h = await sampleHost();
    res.source = 'host';
    res.memTotalGb = Math.round((h.memTotalMb / 1024) * 10) / 10;
    res.memFreeGb = Math.round((h.memAvailableMb / 1024) * 10) / 10;
    res.cpuCores = h.cpuCores;
    if (h.gpu) {
      res.vramTotalGb = Math.round((h.gpu.memTotalMb / 1024) * 10) / 10;
      res.vramFreeGb = Math.round((h.gpu.memFreeMb / 1024) * 10) / 10;
      res.gpuName = h.gpu.name;
    }
  }
  if (s.hostMemGb) {
    res.memTotalGb = s.hostMemGb;
    res.memFreeGb = Math.max(0, s.hostMemGb - 1.5 - loadedGb);
    res.source = 'configured';
  }
  if (s.hostVramGb) {
    res.vramTotalGb = s.hostVramGb;
    res.vramFreeGb = s.hostVramGb;
    res.source = 'configured';
  }

  return res;
}

/* ---------- status ---------- */

export interface OllamaStatus {
  settings: Omit<OllamaSettings, never> & { keySet: boolean };
  enabled: boolean;
  /** Is the managed engine the default, so it cannot be switched off. */
  isDefault: boolean;
  docker: DockerInfo;
  containers: OllamaContainer[];
  reachable: boolean;
  version?: string;
  error?: string;
  installed: InstalledModel[];
  host: HostResources;
  install?: InstallJob;
  pulls: PullJob[];
  inContainer: boolean;
}

export async function ollamaStatus(): Promise<OllamaStatus> {
  const s = ollamaSettings();
  const docker = await dockerInfo();
  const containers = docker.available ? await findContainers() : [];
  const mine = containers.find((c) => c.name === (s.container ?? MANAGED_CONTAINER));
  let reachable = false;
  let version: string | undefined;
  let error: string | undefined;
  let installed: InstalledModel[] = [];
  if (s.endpoint) {
    try {
      const client = clientFor(s.endpoint);
      version = await client.version();
      installed = await client.list();
      reachable = true;
    } catch (e) {
      error = errorMessage(e);
    }
  }

  return {
    settings: { ...s, keySet: secrets.has(apiKeySecret(OLLAMA_ENGINE)) },
    enabled: !!s.enabled && !!s.endpoint,
    isDefault: engineSettings().default === OLLAMA_ENGINE,
    docker,
    containers,
    reachable,
    version,
    error,
    installed,
    host: await hostResources(s, docker, mine, installed),
    install,
    pulls: [...pulls.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 10),
    inContainer: config.inContainer,
  };
}

/* ---------- connecting ---------- */

export interface ConnectInput {
  mode: 'docker' | 'remote';
  remoteUrl?: string;
  /** Docker mode: a container found by the scan. Defaults to the one the app manages. */
  container?: string;
  /** undefined leaves the stored key; '' removes it. */
  apiKey?: string;
  hostMemGb?: number;
  hostVramGb?: number;
  contextLength?: number;
  model?: string;
}

const clampGb = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(4096, Math.round(v * 10) / 10) : undefined;

/** Saves how to reach Ollama and resolves the address; does not switch the engine on. */
export async function configureOllama(input: ConnectInput): Promise<OllamaSettings> {
  const prev = ollamaSettings();
  const next: OllamaSettings = {
    ...prev,
    mode: input.mode === 'remote' ? 'remote' : 'docker',
    hostMemGb: input.hostMemGb === undefined ? prev.hostMemGb : clampGb(input.hostMemGb),
    hostVramGb: input.hostVramGb === undefined ? prev.hostVramGb : clampGb(input.hostVramGb),
    contextLength: input.contextLength === undefined ? prev.contextLength : Math.max(2048, Math.min(1_048_576, Math.round(input.contextLength))),
    model: input.model === undefined ? prev.model : input.model.slice(0, 200) || undefined,
  };
  if (next.mode === 'remote') {
    next.remoteUrl = normalizeBaseUrl(input.remoteUrl ?? prev.remoteUrl ?? '');
    next.endpoint = next.remoteUrl;
  } else {
    const docker = await dockerInfo();
    if (!docker.available) {
      throw new Error(docker.problem ?? 'Docker is not available.');
    }
    const name = input.container ?? prev.container ?? MANAGED_CONTAINER;
    const found = (await findContainers()).find((c) => c.name === name);
    if (!found) {
      throw new Error(`No Ollama container named "${name}". Install Ollama first, or choose a container that exists.`);
    }
    if (found.state !== 'running') {
      await containerAction('start', found.name);
      found.state = 'running';
    }
    const endpoint = await endpointOf(found);
    if (!endpoint) {
      throw new Error(`The container "${found.name}" does not publish port ${OLLAMA_PORT} and shares no network with this app, so the app cannot reach it.`);
    }
    next.container = found.name;
    next.endpoint = endpoint;
  }
  if (input.apiKey !== undefined) {
    secrets.set(apiKeySecret(OLLAMA_ENGINE), input.apiKey || undefined);
  }
  saveOllamaSettings(next);

  return next;
}

/** Waits until the server answers, for a container that was just started. */
async function waitUntilReachable(endpoint: string, seconds = 60): Promise<void> {
  const client = new OllamaClient(endpoint);
  for (let i = 0; i < seconds; i++) {
    if (
      await client.version().then(
        () => true,
        () => false,
      )
    ) {
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Ollama did not answer within a minute of starting.');
}

export interface EnableResult {
  check: EngineCheck;
  enabled: boolean;
}

/** Tests the connection and, when it works, switches the engine on (first success enables it, like the other engines). */
export async function enableOllama(): Promise<EnableResult> {
  const s = ollamaSettings();
  if (!s.endpoint) {
    throw new Error('Set up the connection first.');
  }
  const check = await checkEngine(OLLAMA_ENGINE);
  if (check.ok) {
    const models = check.models;
    const model = models.find((m) => m.id === s.model)?.id ?? check.defaultId;
    saveOllamaSettings({ ...s, enabled: true, model: model ?? s.model });
    if (!models.length) {
      check.message = 'Connected. No model is installed yet: search the library below and install one.';
    }
  }

  return { check, enabled: check.ok };
}

export function disableOllama(): void {
  if (engineSettings().default === OLLAMA_ENGINE) {
    throw new Error('Ollama is the default engine: pick another default first.');
  }
  saveOllamaSettings({ ...ollamaSettings(), enabled: false });
}

/* ---------- installing the container ---------- */

export function installJob(): InstallJob | undefined {
  return install;
}

/** Pulls the image and starts the managed container; progress arrives through the install job. */
export function startInstall(opts: { contextLength?: number; gpu?: boolean; publish?: boolean } = {}): InstallJob {
  if (install?.state === 'running') {
    return install;
  }
  install = { state: 'running', lines: ['Checking Docker...'] };
  emit('install', { install });
  void (async () => {
    try {
      const docker = await dockerInfo();
      if (!docker.available) {
        throw new Error(docker.problem ?? 'Docker is not available.');
      }
      const existing = (await findContainers()).find((c) => c.name === MANAGED_CONTAINER);
      if (existing) {
        installLine(`The container ${MANAGED_CONTAINER} already exists (${existing.state}).`);
      } else {
        installLine(`Downloading the ${OLLAMA_IMAGE} image (about 1.5 GB)...`);
        const pulled = await streamDocker(['pull', OLLAMA_IMAGE], installLine);
        if (pulled !== 0) {
          throw new Error('Could not download the Ollama image. Check the internet connection and Docker.');
        }
        const contextLength = opts.contextLength ?? ollamaSettings().contextLength ?? DEFAULT_CONTEXT;
        const gpu = opts.gpu ?? !!docker.nvidia;
        const args = runArgs({ contextLength, gpu, publish: opts.publish ?? true }, await ownNetworks());
        installLine(`Starting the container${gpu ? ' with GPU access' : ''}...`);
        const r = await execText('docker', args, { timeoutMs: 60_000 });
        if (r.code !== 0) {
          throw new Error(`docker run failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
        }
        saveOllamaSettings({ ...ollamaSettings(), contextLength });
      }
      const next = await configureOllama({ mode: 'docker', container: MANAGED_CONTAINER });
      installLine('Waiting for Ollama to answer...');
      await waitUntilReachable(next.endpoint!);
      installLine('Ollama is running. Switching the engine on...');
      const result = await enableOllama();
      installLine(result.check.message);
      install = { state: 'done', lines: install!.lines };
    } catch (e) {
      install = { state: 'failed', lines: install?.lines ?? [], error: errorMessage(e) };
    }
    emit('install', { install });
  })();

  return install;
}

export async function manageContainer(action: 'start' | 'stop' | 'remove'): Promise<void> {
  const s = ollamaSettings();
  const name = s.container ?? MANAGED_CONTAINER;
  if (action !== 'start' && s.enabled && engineSettings().default === OLLAMA_ENGINE) {
    throw new Error('Ollama is the default engine: pick another default first.');
  }
  await containerAction(action, name);
  if (action === 'remove') {
    saveOllamaSettings({ ...s, enabled: false, container: undefined, endpoint: undefined });
  } else if (action === 'stop') {
    // Stays configured: starting it again brings the engine back.
  } else {
    await configureOllama({ mode: 'docker', container: name });
  }
}

/* ---------- models: search, fit, download ---------- */

export interface ScoredVariant extends ModelVariant {
  fit: Fit;
  installed: boolean;
}

export interface ScoredModel extends LibraryModel {
  /** The smallest and largest sizes that fit the machine, as labels. */
  fits: { size: string; fit: Fit }[];
  installedTags: string[];
}

function paramsOfTag(tag: string): number | undefined {
  return paramsOf(tag.split(':')[1]?.split('-')[0] ?? '');
}

export async function searchModels(
  query: string,
  opts: { capability?: string; sort?: Sort },
): Promise<{ models: ScoredModel[]; offline?: string; host: HostResources }> {
  const status = await ollamaStatus();
  const result = await searchLibrary(query, opts);
  const ctx = status.settings.contextLength ?? DEFAULT_CONTEXT;
  const models = result.models.map((m): ScoredModel => {
    const fits = m.sizes.flatMap((size) => {
      const p = paramsOf(size);

      return p === undefined ? [] : [{ size, fit: assessFit(sizeFromParams(p), p, Math.min(ctx, m.context ?? ctx), status.host) }];
    });

    return {
      ...m,
      fits,
      installedTags: status.installed.filter((i) => i.name.split(':')[0] === m.name).map((i) => i.name),
    };
  });

  return { models, offline: result.offline, host: status.host };
}

export async function modelVariants(name: string, sizes: string[] = []): Promise<{ variants: ScoredVariant[]; host: HostResources; contextLength: number }> {
  const status = await ollamaStatus();
  const contextLength = status.settings.contextLength ?? DEFAULT_CONTEXT;
  const variants = await libraryVariants({ name, sizes });
  const have = new Set(status.installed.map((m) => m.name));

  return {
    host: status.host,
    contextLength,
    variants: variants.map((v) => ({
      ...v,
      installed: have.has(v.tag) || (v.tag.endsWith(':latest') && have.has(v.tag.replace(/:latest$/, ''))),
      fit: assessFit(v.sizeBytes, paramsOfTag(v.tag), Math.min(contextLength, v.context ?? contextLength), status.host),
    })),
  };
}

const MODEL_NAME = /^[\w.-]+(?:\/[\w.-]+)?(?::[\w.-]+)?$/;

export function startPull(model: string): PullJob {
  if (!MODEL_NAME.test(model)) {
    throw new Error('Not a model name.');
  }
  const running = pulls.get(model);
  if (running?.state === 'running') {
    return running;
  }
  const job: PullJob = { model, state: 'running', status: 'Starting...', startedAt: Date.now() };
  pulls.set(model, job);
  const abort = new AbortController();
  aborts.set(model, abort);
  const publish = (): void => emit('pull', { job: { ...job } });
  publish();
  void (async () => {
    try {
      await clientFor().pull(
        model,
        (p) => {
          job.status = p.status;
          // Each layer reports its own total; the latest line is what the bar shows.
          if (p.total) {
            job.completed = p.completed ?? 0;
            job.total = p.total;
          }
          publish();
        },
        abort.signal,
      );
      job.state = 'done';
      job.status = 'Installed';
      const s = ollamaSettings();
      if (!s.model) {
        saveOllamaSettings({ ...s, model });
      }
      await engineModels(OLLAMA_ENGINE, true).catch(() => undefined);
    } catch (e) {
      if (abort.signal.aborted) {
        job.state = 'cancelled';
        job.status = 'Cancelled';
      } else {
        job.state = 'failed';
        job.error = errorMessage(e);
      }
    } finally {
      job.endedAt = Date.now();
      aborts.delete(model);
      publish();
    }
  })();

  return job;
}

export function cancelPull(model: string): void {
  aborts.get(model)?.abort();
}

export async function removeModel(model: string): Promise<void> {
  await clientFor().remove(model);
  await engineModels(OLLAMA_ENGINE, true).catch(() => undefined);
}

import { spawn } from 'node:child_process';
import { config } from '../config.js';
import { execText } from '../util.js';

/** Ollama in Docker: finding it, installing it and the lifecycle of the container the app manages. */

export const OLLAMA_IMAGE = 'ollama/ollama';
export const MANAGED_CONTAINER = 'orrery-ollama';
export const MANAGED_VOLUME = 'orrery-ollama';
export const OLLAMA_PORT = 11434;

export interface DockerInfo {
  /** The docker command exists and the daemon answers. */
  available: boolean;
  /** Why not, in a sentence. */
  problem?: string;
  version?: string;
  /** Memory and cores of the Docker engine (the VM on Docker Desktop), which limit what a container can use. */
  memTotalGb?: number;
  cpuCores?: number;
  /** The NVIDIA container runtime is installed, so `--gpus all` works. */
  nvidia?: boolean;
}

export interface OllamaContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  /** Host port published for 11434, when there is one. */
  hostPort?: number;
  /** Created by this app. */
  managed: boolean;
}

type Exec = typeof execText;

/** `--format json` where the Docker CLI has it, the Go template spelling for older ones. */
async function jsonLines(run: Exec, args: string[]): Promise<unknown[] | undefined> {
  for (const format of ['json', '{{json .}}']) {
    const r = await run('docker', [...args, '--format', format], { timeoutMs: 20_000 });
    if (r.code === 0) {
      try {
        return r.stdout
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => JSON.parse(l));
      } catch {
        // Try the next spelling.
      }
    }
  }

  return undefined;
}

export async function dockerInfo(run: Exec = execText): Promise<DockerInfo> {
  const r = await run('docker', ['info', '--format', 'json'], { timeoutMs: 15_000 });
  if (r.code !== 0) {
    const text = `${r.stderr}${r.stdout}`;
    const missing = r.code === -1 || /not found|ENOENT|not recognized/i.test(text);

    return {
      available: false,
      problem: missing
        ? 'Docker is not installed in this environment.'
        : /permission denied|socket|daemon|connect/i.test(text)
          ? 'The app cannot reach Docker (is /var/run/docker.sock mounted, and is Docker running?).'
          : `Docker answered an error: ${text.trim().slice(0, 200)}`,
    };
  }
  try {
    const info = JSON.parse(r.stdout.trim()) as { ServerVersion?: string; MemTotal?: number; NCPU?: number; Runtimes?: Record<string, unknown> };

    return {
      available: true,
      version: info.ServerVersion,
      memTotalGb: info.MemTotal ? Math.round((info.MemTotal / 1024 ** 3) * 10) / 10 : undefined,
      cpuCores: info.NCPU,
      nvidia: !!info.Runtimes && 'nvidia' in info.Runtimes,
    };
  } catch {
    return { available: true };
  }
}

interface PsRow {
  ID?: string;
  Names?: string;
  Image?: string;
  State?: string;
  Ports?: string;
}

/** The host port a `docker ps` Ports column publishes for the Ollama port: "127.0.0.1:11434->11434/tcp". */
export function publishedPort(ports: string | undefined): number | undefined {
  const m = new RegExp(`:(\\d+)->${OLLAMA_PORT}/tcp`).exec(ports ?? '');

  return m ? Number(m[1]) : undefined;
}

/** Every container made from the Ollama image, the one this app manages first. */
export async function findContainers(run: Exec = execText): Promise<OllamaContainer[]> {
  const rows = (await jsonLines(run, ['ps', '-a'])) as PsRow[] | undefined;

  return (rows ?? [])
    .filter((r) => (r.Image ?? '').split(':')[0] === OLLAMA_IMAGE)
    .map((r) => ({
      id: r.ID ?? '',
      name: r.Names ?? '',
      image: r.Image ?? OLLAMA_IMAGE,
      state: (r.State ?? '').toLowerCase(),
      hostPort: publishedPort(r.Ports),
      managed: r.Names === MANAGED_CONTAINER,
    }))
    .sort((a, b) => Number(b.managed) - Number(a.managed));
}

/** Networks this app's own container is attached to, so a container can join one and be reached by name. */
export async function ownNetworks(run: Exec = execText): Promise<string[]> {
  if (!config.inContainer) {
    return [];
  }
  const name = process.env.ORRERY_CONTAINER_NAME || process.env.HOSTNAME || 'orrery';
  const r = await run('docker', ['inspect', name, '--format', '{{json .NetworkSettings.Networks}}'], { timeoutMs: 10_000 });
  if (r.code !== 0) {
    return [];
  }
  try {
    return Object.keys(JSON.parse(r.stdout.trim()) as Record<string, unknown>).filter((n) => n !== 'host' && n !== 'none');
  } catch {
    return [];
  }
}

export async function containerNetworks(name: string, run: Exec = execText): Promise<string[]> {
  const r = await run('docker', ['inspect', name, '--format', '{{json .NetworkSettings.Networks}}'], { timeoutMs: 10_000 });
  try {
    return r.code === 0 ? Object.keys(JSON.parse(r.stdout.trim()) as Record<string, unknown>) : [];
  } catch {
    return [];
  }
}

/**
 * Where this app reaches a container: by name when both are on a Docker network (nothing needs publishing), else through the
 * published port on the host (host.docker.internal from inside a container, localhost outside).
 */
export async function endpointOf(c: OllamaContainer, run: Exec = execText): Promise<string | undefined> {
  if (config.inContainer) {
    const mine = await ownNetworks(run);
    const theirs = await containerNetworks(c.name, run);
    if (mine.some((n) => theirs.includes(n))) {
      return `http://${c.name}:${OLLAMA_PORT}`;
    }

    return c.hostPort ? `http://host.docker.internal:${c.hostPort}` : undefined;
  }

  return c.hostPort ? `http://localhost:${c.hostPort}` : undefined;
}

export interface InstallOptions {
  /** Context window the server gives every model (OLLAMA_CONTEXT_LENGTH); Ollama's own default is small and silently cuts long prompts. */
  contextLength: number;
  gpu: boolean;
  /** Publish the port on the host's loopback so other tools on the machine can use it too. */
  publish: boolean;
}

/** The `docker run` arguments of the managed container. Exported for tests. */
export function runArgs(o: InstallOptions, networks: string[]): string[] {
  return [
    'run',
    '-d',
    '--name',
    MANAGED_CONTAINER,
    '--restart',
    'unless-stopped',
    '-v',
    `${MANAGED_VOLUME}:/root/.ollama`,
    '-e',
    `OLLAMA_CONTEXT_LENGTH=${o.contextLength}`,
    '-e',
    'OLLAMA_KEEP_ALIVE=15m',
    ...(o.gpu ? ['--gpus', 'all'] : []),
    ...(networks[0] ? ['--network', networks[0]] : []),
    ...(o.publish || !networks.length ? ['-p', `127.0.0.1:${OLLAMA_PORT}:${OLLAMA_PORT}`] : []),
    OLLAMA_IMAGE,
  ];
}

/** Runs docker and reports each output line (image pulls print progress); resolves with the exit code. */
export function streamDocker(args: string[], onLine: (line: string) => void): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { shell: process.platform === 'win32', windowsHide: true });
    const feed = (d: Buffer): void =>
      d
        .toString()
        .split(/\r?\n|\r/)
        .map((l) => l.trim())
        .filter(Boolean)
        .forEach(onLine);
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    child.on('error', (e) => {
      onLine(e.message);
      resolve(-1);
    });
    child.on('close', (code) => resolve(code ?? -1));
  });
}

export async function containerAction(action: 'start' | 'stop' | 'remove', name = MANAGED_CONTAINER, run: Exec = execText): Promise<void> {
  const args = action === 'remove' ? ['rm', '-f', name] : [action, name];
  const r = await run('docker', args, { timeoutMs: 60_000 });
  if (r.code !== 0) {
    throw new Error(`docker ${args[0]} failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
  }
}

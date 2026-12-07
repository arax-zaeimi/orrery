/** The Ollama HTTP API (not the OpenAI-compatible one the engine talks to): what is installed, what a model can do, downloads. */

export interface InstalledModel {
  name: string;
  sizeBytes: number;
  digest?: string;
  modifiedAt?: string;
  family?: string;
  /** "8.0B" */
  parameterSize?: string;
  quantization?: string;
  /** Loaded in memory right now. */
  loaded?: boolean;
  /** Memory the loaded model uses, bytes, and how much of it sits in GPU memory. */
  loadedBytes?: number;
  loadedVramBytes?: number;
}

export interface ModelDetails {
  capabilities: string[];
  contextLength?: number;
  family?: string;
  parameterSize?: string;
  quantization?: string;
  license?: string;
}

export interface PullProgress {
  status: string;
  completed?: number;
  total?: number;
}

interface TagsResponse {
  models?: {
    name: string;
    size: number;
    digest?: string;
    modified_at?: string;
    details?: { family?: string; parameter_size?: string; quantization_level?: string };
  }[];
}

interface PsResponse {
  models?: { name: string; size?: number; size_vram?: number }[];
}

interface ShowResponse {
  capabilities?: string[];
  license?: string;
  details?: { family?: string; parameter_size?: string; quantization_level?: string };
  model_info?: Record<string, unknown>;
}

export class OllamaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** A base URL as a person types it: "localhost:11434", "http://host:11434/", "https://host/v1" all become the server root. */
export function normalizeBaseUrl(input: string): string {
  let url = input.trim();
  if (!url) {
    throw new Error('Enter the address of the Ollama server.');
  }
  if (!/^https?:\/\//i.test(url)) {
    url = `http://${url}`;
  }
  const parsed = new URL(url);
  const path = parsed.pathname.replace(/\/(v1(\/.*)?|api(\/.*)?)$/i, '').replace(/\/+$/, '');

  return `${parsed.protocol}//${parsed.host}${path}`;
}

export class OllamaClient {
  constructor(
    readonly baseUrl: string,
    private readonly apiKey?: string,
  ) {}

  private headers(json = false): Record<string, string> {
    return { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}) };
  }

  private async request(path: string, init: { method?: string; body?: unknown; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
        headers: this.headers(init.body !== undefined),
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: init.signal ?? AbortSignal.timeout(init.timeoutMs ?? 15_000),
      });
    } catch (e) {
      const cause = (e as { cause?: { code?: string } }).cause?.code;
      const why =
        cause === 'ECONNREFUSED'
          ? 'connection refused'
          : cause === 'ENOTFOUND'
            ? 'host not found'
            : (e as Error).name === 'TimeoutError'
              ? 'no answer in time'
              : (e as Error).message;
      throw new OllamaError(`Cannot reach Ollama at ${this.baseUrl}: ${why}.`);
    }
    if (!res.ok) {
      const text = (await res.text()).slice(0, 300);
      const detail = (() => {
        try {
          return (JSON.parse(text) as { error?: string }).error ?? text;
        } catch {
          return text;
        }
      })();
      throw new OllamaError(
        res.status === 401 || res.status === 403 ? `Ollama refused the key (${res.status}).` : `Ollama answered ${res.status}${detail ? `: ${detail}` : ''}`,
        res.status,
      );
    }

    return res;
  }

  async version(): Promise<string> {
    return ((await (await this.request('/api/version')).json()) as { version?: string }).version ?? 'unknown';
  }

  /** Installed models, with the ones loaded in memory marked. */
  async list(): Promise<InstalledModel[]> {
    const tags = (await (await this.request('/api/tags')).json()) as TagsResponse;
    const loaded = await this.request('/api/ps')
      .then((r) => r.json() as Promise<PsResponse>)
      .catch(() => ({}) as PsResponse);
    const running = new Map((loaded.models ?? []).map((m) => [m.name, m]));

    return (tags.models ?? []).map((m): InstalledModel => {
      const r = running.get(m.name);

      return {
        name: m.name,
        sizeBytes: m.size,
        digest: m.digest,
        modifiedAt: m.modified_at,
        family: m.details?.family,
        parameterSize: m.details?.parameter_size,
        quantization: m.details?.quantization_level,
        loaded: !!r,
        loadedBytes: r?.size,
        loadedVramBytes: r?.size_vram,
      };
    });
  }

  async show(model: string): Promise<ModelDetails> {
    const s = (await (await this.request('/api/show', { body: { model } })).json()) as ShowResponse;
    const ctx = Object.entries(s.model_info ?? {}).find(([k]) => k.endsWith('.context_length'))?.[1];

    return {
      capabilities: s.capabilities ?? [],
      contextLength: typeof ctx === 'number' ? ctx : undefined,
      family: s.details?.family,
      parameterSize: s.details?.parameter_size,
      quantization: s.details?.quantization_level,
      license: s.license?.split('\n')[0]?.trim().slice(0, 80),
    };
  }

  async remove(model: string): Promise<void> {
    await this.request('/api/delete', { method: 'DELETE', body: { model } });
  }

  /** Downloads a model, reporting progress as it goes. Resolves when it is installed. */
  async pull(model: string, onProgress: (p: PullProgress) => void, signal?: AbortSignal): Promise<void> {
    const res = await this.request('/api/pull', { body: { model, stream: true }, signal });
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) {
          continue;
        }
        const event = JSON.parse(line) as PullProgress & { error?: string };
        if (event.error) {
          throw new OllamaError(event.error);
        }
        onProgress(event);
      }
    }
  }
}

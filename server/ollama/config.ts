import { type ApiConnection, secrets, settings } from '../settings.js';
import { apiKeySecret } from '../engine/openai.js';

/** The engine id of Ollama. Like the API connections it has no shell, but it is a first-class engine with its own settings. */
export const OLLAMA_ENGINE = 'ollama';

export interface OllamaSettings {
  enabled?: boolean;
  /** docker: a container on this machine's Docker; remote: a server at an address. */
  mode: 'docker' | 'remote';
  remoteUrl?: string;
  /** Docker mode: the container the app talks to (the one it installed, or an existing one). */
  container?: string;
  /** Where the server is reached, resolved when the connection was set up. */
  endpoint?: string;
  /** Model used when none is picked. */
  model?: string;
  /** Context window the managed container gives every model. */
  contextLength?: number;
  /** What the machine running Ollama has, when the app cannot read it (a remote server): used to judge whether a model fits. */
  hostMemGb?: number;
  hostVramGb?: number;
}

export const DEFAULT_CONTEXT = 16384;
const KEY = 'ollama';

export function ollamaSettings(): OllamaSettings {
  return settings.get<OllamaSettings>(KEY, { mode: 'docker' });
}

export function saveOllamaSettings(next: OllamaSettings): void {
  settings.set(KEY, next);
}

export function ollamaEnabled(): boolean {
  const s = ollamaSettings();

  return !!s.enabled && !!s.endpoint;
}

export const ollamaKey = (): string | undefined => secrets.get(apiKeySecret(OLLAMA_ENGINE));

/** The connection the generic OpenAI-compatible engine runs Ollama through. */
export function ollamaConnection(): ApiConnection | undefined {
  const s = ollamaSettings();
  if (!s.endpoint) {
    return undefined;
  }

  return {
    id: OLLAMA_ENGINE,
    name: 'Ollama',
    preset: 'ollama',
    endpoint: `${s.endpoint}/v1/chat/completions`,
    model: s.model ?? '',
    authHeader: ollamaKey() ? 'bearer' : 'none',
    enabled: !!s.enabled,
  };
}

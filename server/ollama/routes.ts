import type { FastifyInstance } from 'fastify';
import { HttpError, body, param, query } from '../http.js';
import { errorMessage } from '../util.js';
import {
  type ConnectInput,
  cancelPull,
  configureOllama,
  disableOllama,
  enableOllama,
  manageContainer,
  modelVariants,
  ollamaStatus,
  removeModel,
  searchModels,
  startInstall,
  startPull,
} from './service.js';
import { SORTS, type Sort } from './search.js';

async function guarded<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (e) {
    throw new HttpError(400, errorMessage(e));
  }
}

export function registerOllamaRoutes(app: FastifyInstance): void {
  app.get('/api/ollama/status', async () => ollamaStatus());

  /** Saves the connection (Docker container or remote address) without switching the engine on. */
  app.put('/api/ollama/connection', async (req) => {
    const b = body<ConnectInput>(req);
    await guarded(() => configureOllama(b));
    return ollamaStatus();
  });

  /** Tests the connection and switches the engine on when it works. */
  app.post('/api/ollama/enable', async () => {
    const result = await guarded(() => enableOllama());
    return { ...result, status: await ollamaStatus() };
  });

  app.post('/api/ollama/disable', async () => {
    await guarded(() => disableOllama());
    return ollamaStatus();
  });

  app.post('/api/ollama/install', async (req) => {
    const b = body<{ contextLength?: number; gpu?: boolean; publish?: boolean }>(req);
    return startInstall({
      contextLength: typeof b.contextLength === 'number' ? Math.max(2048, Math.min(1_048_576, Math.round(b.contextLength))) : undefined,
      gpu: typeof b.gpu === 'boolean' ? b.gpu : undefined,
      publish: typeof b.publish === 'boolean' ? b.publish : undefined,
    });
  });

  app.post('/api/ollama/container/:action', async (req) => {
    const action = param(req, 'action');
    if (action !== 'start' && action !== 'stop' && action !== 'remove') {
      throw new HttpError(400, 'Unknown action');
    }
    await guarded(() => manageContainer(action));
    return ollamaStatus();
  });

  app.get('/api/ollama/search', async (req) => {
    const q = query(req);
    const sort: Sort = SORTS.includes(q.sort as Sort) ? (q.sort as Sort) : 'popular';
    return searchModels(q.q ?? '', { capability: q.capability || undefined, sort });
  });

  app.get('/api/ollama/library/:name', async (req) => {
    const name = decodeURIComponent(param(req, 'name'));
    const sizes = (query(req).sizes ?? '').split(',').filter(Boolean).slice(0, 30);
    return guarded(() => modelVariants(name, sizes));
  });

  app.post('/api/ollama/pull', async (req) => {
    const { model } = body<{ model?: string }>(req);
    return guarded(() => startPull(String(model ?? '')));
  });

  app.post('/api/ollama/pull/cancel', async (req) => {
    cancelPull(String(body<{ model?: string }>(req).model ?? ''));
    return { ok: true };
  });

  app.delete('/api/ollama/models/:name', async (req) => {
    await guarded(() => removeModel(decodeURIComponent(param(req, 'name'))));
    return ollamaStatus();
  });
}

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { changesData, featureOf, routeKey } from './app-api/features.js';
import { callerOf, type Caller } from './auth.js';
import { all, run as dbRun } from './db.js';
import { query } from './http.js';
import { clip, errorMessage, mask } from './util.js';

const MAX_TARGET = 500;
const MAX_DETAIL = 1000;

export interface ChangeEvent {
  actor: Caller;
  /** Route that was called, such as `PUT /api/settings`. */
  action: string;
  target?: string;
  ok: boolean;
  detail?: string;
}

const text = (value: string | undefined, max: number): string | null => (value ? clip(mask(value), max) : null);

/** Never throws: a change that was made must not look failed because it could not be logged. */
export function recordChange(e: ChangeEvent): void {
  try {
    dbRun(
      'INSERT INTO audit_events(ts, actor, action, target, ok, detail) VALUES(?, ?, ?, ?, ?, ?)',
      Date.now(),
      e.actor,
      e.action,
      text(e.target, MAX_TARGET),
      e.ok ? 1 : 0,
      text(e.detail, MAX_DETAIL),
    );
  } catch (error) {
    console.error(`Could not log the change ${e.action}: ${errorMessage(error)}`);
  }
}

/** Every mouse move and key press of a live browser is a request; they would bury the rest. */
const NOISE = new Set(['POST /api/e2e/runs/:id/live/input', 'POST /api/e2e/recordings/:id/input', 'POST /api/notifications/test']);

/** Ends the sign-in of an MCP server; the only change made outside /api. */
const OAUTH_CALLBACK = 'GET /oauth/callback';

function actionOf(req: FastifyRequest): string | undefined {
  const url = req.routeOptions.url;
  if (!url) {
    return undefined;
  }
  const route = { method: req.method, url };
  const key = routeKey(route);
  return key === OAUTH_CALLBACK || (url.startsWith('/api/') && changesData(route) && !NOISE.has(key)) ? key : undefined;
}

function targetOf(req: FastifyRequest, action: string): string {
  // The query of the callback is the authorization code.
  const values = { ...(req.params as Record<string, string>), ...(action === OAUTH_CALLBACK ? {} : query(req)) };
  return Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
}

/** What was sent, without any value: bodies hold tokens and prompts. The answer to a permission request is the exception. */
function detailOf(req: FastifyRequest, action: string): string | undefined {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    return undefined;
  }
  if (action === 'POST /api/runs/:id/permission') {
    return (b as { allow?: unknown }).allow ? 'allowed' : 'denied';
  }
  const fields = Object.keys(b).filter((k) => /^[a-z]\w{0,39}$/i.test(k));
  return fields.length ? `fields: ${fields.slice(0, 12).join(', ')}` : undefined;
}

function errorOf(payload: unknown): string | undefined {
  try {
    return typeof payload === 'string' ? String((JSON.parse(payload) as { error?: unknown }).error ?? '') : undefined;
  } catch {
    return undefined;
  }
}

/** Logs every API call that changes something. Register after the auth hook: requests it refused never get here. */
export function installChangeLog(app: FastifyInstance): void {
  const pending = new WeakMap<FastifyRequest, ChangeEvent>();
  app.addHook('preHandler', async (req) => {
    const action = actionOf(req);
    if (action) {
      pending.set(req, { actor: callerOf(req), action, target: targetOf(req, action), ok: true, detail: detailOf(req, action) });
    }
  });
  app.addHook('onSend', async (req, reply, payload) => {
    const event = pending.get(req);
    if (event && reply.statusCode >= 400) {
      event.ok = false;
      event.detail = errorOf(payload) || `HTTP ${reply.statusCode}`;
    }
    return payload;
  });
  app.addHook('onResponse', async (req, reply) => {
    const event = pending.get(req);
    // 429 is the login throttle: the wrong passphrases before it are logged, repeating them would only grow the log.
    if (event && reply.statusCode !== 429) {
      recordChange(event);
    }
  });
}

const ACTORS: Caller[] = ['user', 'chat', 'app'];
const escapeLike = (s: string): string => s.replace(/[\\%_]/g, '\\$&');

export function registerAuditRoutes(app: FastifyInstance): void {
  app.get('/api/audit', async (req) => {
    const q = query(req);
    const limit = Math.min(1000, Number(q.limit ?? 200));
    return q.server
      ? all('SELECT * FROM tool_calls WHERE server = ? ORDER BY ts DESC LIMIT ?', q.server, limit)
      : all('SELECT * FROM tool_calls ORDER BY ts DESC LIMIT ?', limit);
  });

  app.get('/api/audit/changes', async (req) => {
    const q = query(req);
    const where: string[] = [];
    const params: string[] = [];
    if (ACTORS.includes(q.actor as Caller)) {
      where.push('actor = ?');
      params.push(q.actor!);
    }
    if (q.failed === '1') {
      where.push('ok = 0');
    }
    if (q.q?.trim()) {
      const like = `%${escapeLike(q.q.trim())}%`;
      where.push(`(action LIKE ? ESCAPE '\\' OR target LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\')`);
      params.push(like, like, like);
    }
    const limit = Math.max(1, Math.min(1000, Math.trunc(Number(q.limit)) || 200));
    const rows = all<{ action: string }>(
      `SELECT * FROM audit_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
      ...params,
      limit,
    );
    return rows.map((r) => ({ ...r, area: areaOf(r.action) }));
  });
}

function areaOf(action: string): string {
  if (action === OAUTH_CALLBACK) {
    return 'MCP servers';
  }
  const url = action.slice(action.indexOf(' ') + 1);
  return url.startsWith('/api/auth/') ? 'Lock' : (featureOf(url)?.title ?? 'App');
}

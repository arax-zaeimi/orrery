import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerApi } from '../server/api';
import { callApi } from '../server/app-api/catalog';
import { authHook, setPassphrase } from '../server/auth';
import { all, openDb, pruneOldRows, run } from '../server/db';
import { initVault } from '../server/vault';

const PASSPHRASE = 'correct horse battery';
let app: FastifyInstance;
let cookie: string;

interface Row {
  actor: string;
  action: string;
  target: string | null;
  ok: number;
  detail: string | null;
}
const rows = (): Row[] => all<Row>('SELECT actor, action, target, ok, detail FROM audit_events ORDER BY id');
const login = (passphrase: string, remoteAddress = '127.0.0.1') =>
  app.inject({ method: 'POST', url: '/api/auth/login', payload: { passphrase }, remoteAddress });

beforeAll(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'orrery-audit-'));
  initVault(path.join(dir, 'master.key'));
  openDb(path.join(dir, 'app.db'));
  setPassphrase(PASSPHRASE);
  app = Fastify();
  app.addHook('preHandler', authHook);
  registerApi(app);
  await app.ready();
  cookie = String((await login(PASSPHRASE)).headers['set-cookie']).split(';')[0];
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => run('DELETE FROM audit_events'));

describe('change log', () => {
  it('logs a change of the user with its fields and none of the values', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/settings', headers: { cookie }, payload: { branchPrefix: 'secret-value/' } });

    expect(res.statusCode).toBe(200);
    expect(rows()).toEqual([{ actor: 'user', action: 'PUT /api/settings', target: null, ok: 1, detail: 'fields: branchPrefix' }]);
    expect(JSON.stringify(rows())).not.toContain('secret-value');
  });

  it('logs what a failed change was aimed at and why it failed', async () => {
    await app.inject({ method: 'POST', url: '/api/runs/no-such-run/permission', headers: { cookie }, payload: { id: 'p', allow: true } });

    expect(rows()).toEqual([{ actor: 'user', action: 'POST /api/runs/:id/permission', target: 'id=no-such-run', ok: 0, detail: 'No pending permission' }]);
  });

  it('tells the chat from the user', async () => {
    await callApi('POST', '/api/e2e/tests', undefined, { name: 'From the chat', steps: [] });

    expect(rows()).toMatchObject([{ actor: 'chat', action: 'POST /api/e2e/tests', ok: 1 }]);
  });

  it('logs wrong passphrases without the passphrase, and stops when the login is throttled', async () => {
    for (let i = 0; i < 9; i++) {
      await login(`wrong-guess-${i}`, '10.9.9.9');
    }

    expect(rows()).toHaveLength(6);
    expect(rows()[0]).toMatchObject({ action: 'POST /api/auth/login', ok: 0, detail: 'Wrong passphrase' });
    expect(JSON.stringify(rows())).not.toContain('wrong-guess');
  });

  it('leaves out reads, calls that only compute and requests nobody signed in for', async () => {
    await app.inject({ url: '/api/settings', headers: { cookie } });
    await app.inject({ method: 'POST', url: '/api/e2e/parse-curl', headers: { cookie }, payload: { text: 'curl https://contoso.example' } });
    const refused = await app.inject({ method: 'PUT', url: '/api/settings', payload: { branchPrefix: 'x' } });

    expect(refused.statusCode).toBe(401);
    expect(rows()).toEqual([]);
  });

  it('logs the end of an MCP sign-in without the authorization code', async () => {
    await app.inject('/oauth/callback?code=the-code&state=unknown-state');

    expect(rows()).toMatchObject([{ action: 'GET /oauth/callback', target: null, ok: 0 }]);
    expect(JSON.stringify(rows())).not.toMatch(/the-code|unknown-state/);
  });
});

describe('GET /api/audit/changes', () => {
  const list = async (q: string): Promise<(Row & { area: string })[]> => (await app.inject({ url: `/api/audit/changes?${q}`, headers: { cookie } })).json();

  beforeEach(() => {
    const add = (actor: string, action: string, target: string, ok: number): void =>
      run('INSERT INTO audit_events(ts, actor, action, target, ok) VALUES(?, ?, ?, ?, ?)', Date.now(), actor, action, target, ok);
    add('user', 'PUT /api/settings', '', 1);
    add('chat', 'POST /api/flows', 'name=100%', 0);
    add('user', 'DELETE /api/flows/:id', 'id=f1', 1);
  });

  it('gives the newest first, with the area of the app', async () => {
    expect((await list('')).map((r) => r.area)).toEqual(['Flows', 'Flows', 'Settings and sign-ins']);
    expect(await list('limit=1')).toHaveLength(1);
  });

  it.each([
    ['actor=chat', ['POST /api/flows']],
    ['failed=1', ['POST /api/flows']],
    ['q=FLOWS', ['DELETE /api/flows/:id', 'POST /api/flows']],
    ['q=%25', ['POST /api/flows']],
    ['q=flows&actor=user', ['DELETE /api/flows/:id']],
  ])('filters by %s', async (q, actions) => {
    expect((await list(q)).map((r) => r.action)).toEqual(actions);
  });

  it('keeps a year', () => {
    pruneOldRows(Date.now() + 364 * 86_400_000);
    expect(rows()).toHaveLength(3);
    pruneOldRows(Date.now() + 366 * 86_400_000);
    expect(rows()).toHaveLength(0);
  });
});

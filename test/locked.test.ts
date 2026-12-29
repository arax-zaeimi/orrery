import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../server/db';
import { lockedApp } from '../server/locked';
import { mcpStore } from '../server/mcp/store';
import { hasEncryptedValues, secrets, settings } from '../server/settings';
import { initVault, VaultKeyError } from '../server/vault';

let keyFile: string;

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'orrery-locked-'));
  keyFile = path.join(dir, 'master.key');
  openDb(path.join(dir, 'app.db'));
});

const start = (envKey?: string): void => initVault(keyFile, envKey, hasEncryptedValues);

function lockReason(envKey?: string): string | undefined {
  try {
    start(envKey);
    return undefined;
  } catch (e) {
    return e instanceof VaultKeyError ? e.reason : String(e);
  }
}

describe('vault key at startup', () => {
  it('is generated for a new install, and kept', () => {
    settings.set('ui', { a: 1 });
    start();
    const key = readFileSync(keyFile, 'utf8');
    secrets.set('github.token', 'value');

    start();

    expect(readFileSync(keyFile, 'utf8')).toBe(key);
    expect(secrets.get('github.token')).toBe('value');
  });

  it('is not replaced when it is lost and secrets are stored; the old key opens them again', () => {
    start();
    secrets.set('github.token', 'value');
    const key = readFileSync(keyFile, 'utf8');
    rmSync(keyFile);

    expect(lockReason()).toBe('missing');
    expect(existsSync(keyFile)).toBe(false);

    writeFileSync(keyFile, key);
    start();
    expect(secrets.get('github.token')).toBe('value');
  });

  it('counts the credentials of MCP servers as secrets', () => {
    start();
    mcpStore.save({
      name: 'db',
      transport: 'stdio',
      command: 'x',
      env: { TOKEN: 'value' },
      headers: {},
      envTag: 'none',
      readOnly: true,
      toolAllow: [],
      toolDeny: [],
      oauth: false,
      enabled: true,
    });
    rmSync(keyFile);

    expect(lockReason()).toBe('missing');
  });

  it.each(['', 'not a key', Buffer.alloc(16).toString('base64')])('refuses a damaged key file (%j) and leaves it alone', (content) => {
    writeFileSync(keyFile, content);

    expect(lockReason()).toBe('invalid');
    expect(readFileSync(keyFile, 'utf8')).toBe(content);
  });

  it('comes from ORRERY_MASTER_KEY when that is set, so a lost key can be replaced on purpose', () => {
    start();
    secrets.set('github.token', 'value');
    rmSync(keyFile);

    expect(lockReason('a new key')).toBeUndefined();
    secrets.set('github.token', 'again');
    expect(secrets.get('github.token')).toBe('again');
    expect(existsSync(keyFile)).toBe(false);
  });
});

describe('locked app', () => {
  it('answers pages with instructions and everything else with an error, all 503', async () => {
    const app = lockedApp(new VaultKeyError('missing', '/data/<b>/master.key'));

    const html = await app.inject('/');
    expect(html.statusCode).toBe(503);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.headers['content-security-policy']).toContain("default-src 'none'");
    expect(html.body).toContain('ORRERY_MASTER_KEY');
    expect(html.body).toContain('/data/&lt;b&gt;/master.key');

    const calls = [
      app.inject('/api/health'),
      app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '{broken' }),
      app.inject({ method: 'POST', url: '/mcp/github', payload: {} }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toMatch(/^Orrery is locked/);
    }
    await app.close();
  });
});

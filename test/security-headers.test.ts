import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appPolicy, CLOSE_TAB_SCRIPT, DOCUMENT_POLICY, inlineScriptHashes, securityHeadersHook } from '../server/securityHeaders';

const sha = (text: string): string => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

describe('inline script hashes', () => {
  it('hashes inline scripts only, as the browser reads them', () => {
    const html = '<script>\r\n a();\r\n</script><script type="module" src="/x.js"></script><script data-x="1">b()</script>';

    expect(inlineScriptHashes(html)).toEqual([sha('\n a();\n'), sha('b()')]);
  });

  it('allows the theme script of the real page', () => {
    const html = readFileSync(path.resolve('web/index.html'), 'utf8');
    const hashes = inlineScriptHashes(html);

    expect(hashes).toHaveLength(1);
    expect(appPolicy(html)).toContain(`script-src 'self' ${hashes[0]};`);
  });
});

describe('policies', () => {
  it('never allow inline or evaluated scripts', () => {
    for (const policy of [appPolicy('<script>a()</script>'), DOCUMENT_POLICY]) {
      const scripts = policy.split('; ').find((d) => d.startsWith('script-src'));

      expect(scripts).toBeDefined();
      expect(scripts).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).toContain("object-src 'none'");
    }
  });

  it('let the sign-in callback close its tab', () => {
    expect(DOCUMENT_POLICY).toContain(sha(CLOSE_TAB_SCRIPT));
  });
});

describe('responses', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'orrery-headers-'));
    const html = '<script>theme()</script>';
    writeFileSync(path.join(root, 'index.html'), html);
    const policy = appPolicy(html);
    app = Fastify();
    app.addHook('onRequest', securityHeadersHook);
    app.get('/api/ok', async () => ({ ok: true }));
    app.get('/api/fails', async () => {
      throw new Error('no');
    });
    app.get('/api/live', (_req, reply) => {
      reply.hijack();
      reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream' });
      reply.raw.end(': connected\n\n');
    });
    await app.register(fastifyStatic, { root, wildcard: false, setHeaders: (reply) => void reply.header('Content-Security-Policy', policy) });
    app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(['/api/ok', '/api/fails', '/api/live'])('%s carries the headers and the strict policy', async (url) => {
    const { headers } = await app.inject(url);

    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['content-security-policy']).toBe(DOCUMENT_POLICY);
  });

  it.each(['/', '/some/page'])('%s serves the app with its own policy', async (url) => {
    const { headers } = await app.inject(url);

    expect(headers['content-security-policy']).toContain(sha('theme()'));
    expect(headers['content-security-policy']).toContain("connect-src 'self'");
    expect(headers['x-frame-options']).toBe('DENY');
  });
});

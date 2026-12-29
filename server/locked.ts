import Fastify, { type FastifyInstance } from 'fastify';
import { securityHeadersHook } from './securityHeaders.js';
import { escapeHtml } from './util.js';
import type { VaultKeyError } from './vault.js';

function page(e: VaultKeyError): string {
  const file = `<code>${escapeHtml(e.keyFile)}</code>`;
  const problem =
    e.reason === 'missing'
      ? `The key that decrypts your saved sign-ins and tokens is not at ${file}, and <code>ORRERY_MASTER_KEY</code> is not set.`
      : `The file ${file} does not hold a valid key, so your saved sign-ins and tokens cannot be decrypted.`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Orrery is locked</title><style>
:root{color-scheme:light dark}body{font-family:system-ui,sans-serif;line-height:1.6;max-width:42rem;margin:12vh auto;padding:0 1.5rem}code{font-family:ui-monospace,monospace;overflow-wrap:anywhere}
</style></head><body>
<h1>Orrery is locked</h1>
<p>${problem}</p>
<p>Your saved data is still there. Orrery did not make a new key, because a new key cannot read what the old one encrypted.</p>
<h2>If you have the key</h2>
<p>Put the key file back at ${file}, or set <code>ORRERY_MASTER_KEY</code> if you used that before. Then restart Orrery.</p>
<h2>If the key is gone</h2>
<p>Set <code>ORRERY_MASTER_KEY</code> to a new, long random value and keep a copy of it, then restart Orrery. Chats, settings and work stay, but you have to enter every saved sign-in, token and password again.</p>
<p>With Docker Compose, <code>ORRERY_MASTER_KEY</code> goes in the <code>.env</code> file next to <code>docker-compose.yml</code>; run <code>docker compose up -d</code> to apply it.</p>
</body></html>`;
}

/** Stands in for the app while the vault key is missing: every request gets a 503 that says how to start with the key. */
export function lockedApp(e: VaultKeyError): FastifyInstance {
  const app = Fastify({ logger: false });
  app.addHook('onRequest', securityHeadersHook);
  // Answered before the body is read, so no request can fail on its content first.
  app.addHook('onRequest', async (req, reply) => {
    reply.code(503).header('Cache-Control', 'no-store');
    if (/^\/(api|mcp|bridge)\//.test(req.url)) {
      return reply.send({ error: `Orrery is locked: ${e.message}` });
    }
    return reply.type('text/html; charset=utf-8').send(page(e));
  });
  return app;
}

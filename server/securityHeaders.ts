import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** The only script of a page the server writes itself: the OAuth callback closes its tab. */
export const CLOSE_TAB_SCRIPT = 'setTimeout(()=>window.close(),3000)';

const COMMON = ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"];

const hashOf = (script: string): string => `'sha256-${createHash('sha256').update(script).digest('base64')}'`;

/** CSP sources of the inline scripts in a page. The browser hashes the text after turning CRLF into LF. */
export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/\ssrc\s*=/i.test(attributes ?? ''))
    .map(([, , script]) => hashOf(script.replace(/\r\n?/g, '\n')));
}

/** Policy of the web app: only its own scripts run, and nothing an agent wrote into a page can load or send data elsewhere. */
export function appPolicy(indexHtml: string): string {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...inlineScriptHashes(indexHtml)].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    ...COMMON,
  ].join('; ');
}

/** Policy of everything else: API answers, exported reports and recorded files, which only need their own styles and pictures. */
export const DOCUMENT_POLICY = [
  "default-src 'none'",
  `script-src ${hashOf(CLOSE_TAB_SCRIPT)}`,
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  ...COMMON,
].join('; ');

/** Set on the raw response, so hijacked replies (live events, MCP gateway) and errors carry the headers too. */
export async function securityHeadersHook(_req: FastifyRequest, reply: FastifyReply): Promise<void> {
  reply.raw.setHeader('X-Frame-Options', 'DENY');
  reply.raw.setHeader('X-Content-Type-Options', 'nosniff');
  reply.raw.setHeader('Referrer-Policy', 'no-referrer');
  reply.raw.setHeader('Content-Security-Policy', DOCUMENT_POLICY);
}

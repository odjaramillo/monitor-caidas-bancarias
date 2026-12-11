import type { FastifyInstance } from 'fastify';

// The security headers of every answer of the API (docs/seguridad.md).
// The API answers JSON and plain text and never serves a page, so these four are enough.
// There is no Cross-Origin-Resource-Policy: the web app reads the API from another origin.
export const SECURITY_HEADERS = {
  // The browser never guesses another content type for an answer.
  'x-content-type-options': 'nosniff',
  // No page shows an answer of the API inside a frame.
  'x-frame-options': 'DENY',
  // A link that starts from an answer carries no Referer.
  'referrer-policy': 'no-referrer',
  // After one HTTPS answer, the browser uses only HTTPS for this host during one year.
  // Render redirects HTTP to HTTPS, but its documentation does not say that it sends this header.
  'strict-transport-security': 'max-age=31536000'
} as const;

// registerSecurityHeaders adds the headers to every answer: a 404, a 5xx and a preflight too.
// The onSend hook runs after the route, the error handler and @fastify/cors, and it only adds
// its own four headers, so it never replaces a CORS header or a cache rule.
// Register it before the routes, so the hook covers all of them.
export function registerSecurityHeaders(app: FastifyInstance) {
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.headers(SECURITY_HEADERS);
    return payload;
  });
}

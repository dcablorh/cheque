import type { FastifyRequest } from 'fastify';

/**
 * The caller's address behind a reverse proxy. Each proxy APPENDS to X-Forwarded-For, so only the
 * last `hops` entries were written by infrastructure we trust; anything before them can be forged by
 * the caller. `hops` = 0 ignores the header. Confirm the right number on a deployment with
 * GET /api/admin/client-ip (see docs/DEPLOY.md).
 */
export function clientIp(request: Pick<FastifyRequest, 'headers' | 'ip'>, hops: number): string {
  const forwarded = String(request.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Fewer entries than expected: the leftmost is the best available.
  if (hops > 0 && forwarded.length) return forwarded[Math.max(0, forwarded.length - hops)];
  return request.ip || 'unknown';
}

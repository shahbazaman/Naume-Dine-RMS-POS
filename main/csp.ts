import { Request, Response } from 'express';
import { postHogConnectOrigin } from './services/posthog-config';

/** Matches a safe Host header to prevent directive smuggling. */
const SAFE_HOST = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::\d{1,5})?$/;

/** Sets fast caching for immutable Next.js bundles while keeping HTML/SW/manifests fresh. */
export function setStaticCacheHeaders(res: Response, filePath: string): void {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('/_next/static/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (normalized.endsWith('/sw.js') || normalized.endsWith('manifest.json') || normalized.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (/\.(png|jpg|jpeg|webp|svg|ico|woff2)$/.test(normalized)) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}

/** Builds CSP header, keeping HTTPS proxy sessions strictly TLS-only (no http:// or ws://). */
export function buildCspHeader(req: Request): string {
  const host = req.get('Host');
  const forwardedProto = String(req.get('X-Forwarded-Proto') || '').split(',')[0].trim().toLowerCase();
  const isHttps = req.secure || forwardedProto === 'https';
  const pageSrc =
    host && SAFE_HOST.test(host)
      ? isHttps
        ? `'self' wss://${host}`
        : `'self' http://${host} ws://${host} wss://${host}`
      : "'self'";
  const postHogOrigin = postHogConnectOrigin();
  const connectSrc = postHogOrigin ? `${pageSrc} ${postHogOrigin}` : pageSrc;
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src ${connectSrc}`,
    "frame-ancestors 'none'",
  ].join('; ');
}

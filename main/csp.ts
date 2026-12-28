import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { NextFunction, Request, Response } from 'express';
import { postHogConnectOrigin } from './services/posthog-config';

/** Matches a safe Host header to prevent directive smuggling. */
const SAFE_HOST = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::\d{1,5})?$/;

const GZIP_MIME: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};
const GZIP_MIN_BYTES = 1024;
const GZIP_CACHE_MAX_BYTES = 48 * 1024 * 1024;

/** Serves gzipped static assets (cached in memory for hashed /_next/static bundles) without extra deps. */
export function createGzipStaticMiddleware(rootDir: string) {
  const rootResolved = path.resolve(rootDir);
  const cache = new Map<string, Buffer>();
  let cacheBytes = 0;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    if (!String(req.headers['accept-encoding'] || '').includes('gzip')) return next();
    const ext = path.extname(req.path).toLowerCase();
    const contentType = GZIP_MIME[ext];
    if (!contentType) return next();

    let decoded: string;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const candidate = path.resolve(rootResolved, `.${decoded}`);
    if (!candidate.startsWith(rootResolved + path.sep)) return next();

    const cached = cache.get(candidate);
    if (cached) {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', cached.length);
      setStaticCacheHeaders(res, candidate);
      res.end(cached);
      return;
    }

    fs.stat(candidate, (statErr, stat) => {
      if (statErr || !stat.isFile() || stat.size < GZIP_MIN_BYTES) return next();
      fs.readFile(candidate, (readErr, raw) => {
        if (readErr) return next();
        zlib.gzip(raw, { level: 6 }, (gzErr, gz) => {
          if (gzErr || gz.length >= raw.length) return next();
          if (
            candidate.replace(/\\/g, '/').includes('/_next/static/') &&
            cacheBytes + gz.length <= GZIP_CACHE_MAX_BYTES
          ) {
            cache.set(candidate, gz);
            cacheBytes += gz.length;
          }
          res.setHeader('Content-Type', contentType);
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', gz.length);
          setStaticCacheHeaders(res, candidate);
          res.end(gz);
        });
      });
    });
  };
}

/** Sets fast caching for immutable Next.js bundles while keeping HTML/SW/manifests fresh. */
export function setStaticCacheHeaders(res: Response, filePath: string): void {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('/_next/static/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (
    normalized.endsWith('/sw.js') ||
    normalized.endsWith('manifest.json') ||
    normalized.endsWith('.html')
  ) {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (/\.(png|jpg|jpeg|webp|svg|ico|woff2)$/.test(normalized)) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}

/** Builds CSP header, keeping HTTPS proxy sessions strictly TLS-only (no http:// or ws://). */
export function buildCspHeader(req: Request): string {
  const host = req.get('Host');
  const forwardedProto = String(req.get('X-Forwarded-Proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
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

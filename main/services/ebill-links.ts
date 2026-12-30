import { createHmac } from 'node:crypto';
import { getSettingValue } from '../db';
import { getJWTSecret } from '../security/jwt-secret';

const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return true;
  return h.endsWith('.local');
}

export function signEbillShareToken(
  billId: number,
  expiresAtMs = Date.now() + SHARE_TTL_MS,
): string {
  const payload = Buffer.from(JSON.stringify({ b: billId, e: expiresAtMs }), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', getJWTSecret())
    .update(`ebill-v1:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

/** Builds public E-Bill viewer and PDF download URLs when a non-local base URL is configured. */
export function createPublicEbillUrls(
  billId: number,
): { viewUrl: string; pdfUrl: string; downloadUrl: string } | null {
  if (!Number.isInteger(billId) || billId <= 0) return null;
  const saved = String(
    getSettingValue('ebill_public_base_url') || process.env.PUBLIC_BASE_URL || '',
  ).trim();
  if (!saved) return null;
  let origin: string;
  try {
    const u = new URL(saved);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || isPrivateOrLocalHost(u.hostname)) {
      return null;
    }
    origin = u.origin;
  } catch {
    return null;
  }
  const token = encodeURIComponent(signEbillShareToken(billId));
  return {
    viewUrl: `${origin}/ebill/?t=${token}`,
    pdfUrl: `${origin}/api/ebill/public/${token}/pdf`,
    downloadUrl: `${origin}/api/ebill/public/${token}/pdf?download=1`,
  };
}

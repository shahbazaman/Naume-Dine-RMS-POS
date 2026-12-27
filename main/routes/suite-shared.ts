import type { Request } from 'express';

export interface SuiteAuthedRequest extends Request {
  user?: { userId?: string; role?: string };
}

export function suiteActorId(req: Request): string | null {
  return (req as SuiteAuthedRequest).user?.userId || null;
}

export function suiteNowIso(): string {
  return new Date().toISOString();
}

export function suiteTodayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

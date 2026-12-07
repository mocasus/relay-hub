import crypto from 'node:crypto';
import type { Request } from 'express';

export const SESSION_COOKIE_NAME = 'relayhub_session';
const DEFAULT_SESSION_TTL_SEC = 60 * 60 * 24 * 7;

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function verifyDashboardPassword(input: string, expected: string): boolean {
  if (!expected) return true;
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function signExpiry(expStr: string, password: string): Buffer {
  return crypto
    .createHmac('sha256', `relayhub-session-v1:${password}`)
    .update(expStr, 'utf8')
    .digest();
}

export function createSessionToken(password: string, ttlSec = DEFAULT_SESSION_TTL_SEC): string {
  const exp = String(Date.now() + Math.max(60, ttlSec) * 1000);
  const sig = signExpiry(exp, password).toString('base64url');
  return `${exp}.${sig}`;
}

export function verifySessionToken(token: string | undefined, password: string): boolean {
  if (!password) return true;
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expStr, sigStr] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() >= exp) return false;

  const expected = signExpiry(expStr, password);
  let actual: Buffer;
  try {
    actual = Buffer.from(sigStr, 'base64url');
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function isRequestAuthenticated(req: Request, password: string): boolean {
  if (!password) return true;

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (verifyDashboardPassword(bearer, password)) return true;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], password);
}

export function buildSessionCookie(token: string, opts?: { maxAgeSec?: number; secure?: boolean }): string {
  const maxAge = opts?.maxAgeSec ?? DEFAULT_SESSION_TTL_SEC;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (opts?.secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

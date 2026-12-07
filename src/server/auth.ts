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

export function hashDashboardPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyDashboardPassword(input: string, storedOrPlain: string): boolean {
  if (!storedOrPlain) return true;
  if (storedOrPlain.startsWith('scrypt$')) {
    const parts = storedOrPlain.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    try {
      const actual = crypto.scryptSync(input, salt, 32);
      const expected = Buffer.from(expectedHex, 'hex');
      if (actual.length !== expected.length) return false;
      return crypto.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(storedOrPlain, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function signExpiry(expStr: string, secret: string): Buffer {
  return crypto
    .createHmac('sha256', `relayhub-session-v1:${secret}`)
    .update(expStr, 'utf8')
    .digest();
}

export function createSessionToken(secret: string, ttlSec = DEFAULT_SESSION_TTL_SEC): string {
  const exp = String(Date.now() + Math.max(60, ttlSec) * 1000);
  const sig = signExpiry(exp, secret).toString('base64url');
  return `${exp}.${sig}`;
}

export function verifySessionToken(token: string | undefined, secret: string): boolean {
  if (!secret) return true;
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expStr, sigStr] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() >= exp) return false;

  const expected = signExpiry(expStr, secret);
  let actual: Buffer;
  try {
    actual = Buffer.from(sigStr, 'base64url');
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function isRequestAuthenticated(
  req: Request,
  secret: string,
  internalToken?: string
): boolean {
  if (!secret) return true;

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (
      internalToken &&
      isLoopbackAddress(req.socket?.remoteAddress ?? req.ip) &&
      verifyDashboardPassword(bearer, internalToken)
    ) {
      return true;
    }
    if (verifyDashboardPassword(bearer, secret)) return true;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME], secret);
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

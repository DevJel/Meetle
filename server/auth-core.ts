import type { EnvLike, Role } from '../src/types/meetle.ts';

// Pure Web-Standard cryptographic authentication helpers.
// Runs identically on Node.js 22 (Express) and Cloudflare Workers.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

const PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 500_000) return false;
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (salt.length < 8 || expected.length !== 32) return false;

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return constantTimeEqual(new Uint8Array(bits), expected);
}

export function generateOtpCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1_000_000).padStart(6, '0');
}

export function generateRandomToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function hashOtp(code: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const payload = encoder.encode(`${bytesToHex(salt)}:${code.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', payload as BufferSource);
  return {
    salt: bytesToHex(salt),
    hash: bytesToHex(new Uint8Array(digest)),
  };
}

export async function verifyOtp(code: string, saltHex: string, expectedHashHex: string): Promise<boolean> {
  const { hash } = await hashOtp(code, saltHex);
  return constantTimeEqual(hexToBytes(hash), hexToBytes(expectedHashHex));
}

export interface SessionClaims {
  sub: string; // userId
  tid: string; // active tenantId
  role: Role;
  email: string;
  iat: number;
  exp: number;
  jti: string;
}

// Per-process random fallback secret (never hardcoded or committed).
const fallbackSecretBytes = new Uint8Array(32);
crypto.getRandomValues(fallbackSecretBytes);
const FALLBACK_SESSION_SECRET = bytesToHex(fallbackSecretBytes);

function getSessionSecret(env: EnvLike): string {
  const fromEnv = typeof env.SESSION_SECRET === 'string' ? env.SESSION_SECRET.trim() : '';
  return fromEnv.length >= 16 ? fromEnv : FALLBACK_SESSION_SECRET;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signSessionToken(
  claims: Omit<SessionClaims, 'iat' | 'exp' | 'jti'>,
  env: EnvLike,
  ttlSeconds = 60 * 60 * 12, // 12 hours
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const fullClaims: SessionClaims = {
    ...claims,
    iat: now,
    exp: now + ttlSeconds,
    jti: generateRandomToken(12),
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(fullClaims));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey(getSessionSecret(env));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifySessionToken(
  token: string,
  env: EnvLike,
): Promise<SessionClaims | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const key = await importHmacKey(getSessionSecret(env));
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput)),
    );
    const actualSig = base64UrlDecode(sigB64);
    if (!constantTimeEqual(expectedSig, actualSig)) return null;

    const claims = JSON.parse(decoder.decode(base64UrlDecode(payloadB64))) as SessionClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!claims?.sub || !claims?.tid || !claims?.exp || claims.exp <= now) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function isStrongPassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include at least one letter and one number';
  }
  return null;
}

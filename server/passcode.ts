import crypto from 'node:crypto';
import { callAppsScript, hasAppsScriptConfig } from './appsScript.ts';
import {
  getServiceAccountAccessToken,
  hasServiceAccountConfig,
  readRawRows,
  upsertSettings,
} from './sheets.ts';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const PASSCODE_SETTING_KEY = 'admin_passcode_hash';

// Ephemeral signing secret fallback when AUTH_SECRET env var is unset
const FALLBACK_SECRET = crypto.randomBytes(32);

function getSigningKey(): Buffer {
  const envSecret = process.env.AUTH_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return FALLBACK_SECRET;
}

// In-memory claimed password hash (used when ADMIN_PASSCODE env var is unset)
let claimedPasswordHash: string | null = null;
let loadedFromSheets = false;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyEnvPasscode(password: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (!envPass) return false;
  const a = crypto.createHash('sha256').update(password).digest();
  const b = crypto.createHash('sha256').update(envPass).digest();
  return crypto.timingSafeEqual(a, b);
}

export function isEnvPasscodeSet(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE?.trim());
}

function getConnectionMode(): 'apps_script' | 'service_account' | 'none' {
  if (hasAppsScriptConfig()) return 'apps_script';
  if (hasServiceAccountConfig()) return 'service_account';
  return 'none';
}

function isAnyDatabaseConfigured(): boolean {
  return getConnectionMode() !== 'none';
}

async function savePasscodeHash(hash: string): Promise<void> {
  if (hasAppsScriptConfig()) {
    try {
      await callAppsScript('upsertSettings', {
        updates: { [PASSCODE_SETTING_KEY]: hash },
      });
    } catch {
      // Keep in-memory claimed hash if spreadsheet write is unavailable
    }
    return;
  }

  if (hasServiceAccountConfig()) {
    try {
      const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();
      const token = await getServiceAccountAccessToken();
      await upsertSettings(spreadsheetId, token, { [PASSCODE_SETTING_KEY]: hash });
    } catch {
      // Keep in-memory claimed hash if spreadsheet write is unavailable
    }
  }
}

async function ensureClaimedHashLoaded(): Promise<void> {
  if (loadedFromSheets || claimedPasswordHash || isEnvPasscodeSet()) return;
  if (!isAnyDatabaseConfigured()) {
    loadedFromSheets = true;
    return;
  }
  try {
    if (hasAppsScriptConfig()) {
      const res = await callAppsScript<{ key: string; value: string }>('getSetting', {
        key: PASSCODE_SETTING_KEY,
      });
      if (res?.value && res.value.startsWith('scrypt:')) {
        claimedPasswordHash = res.value.trim();
      }
      loadedFromSheets = true;
      return;
    }

    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();
    const token = await getServiceAccountAccessToken();
    const rows = await readRawRows(spreadsheetId, 'PENGATURAN', token);
    const found = rows.find((r) => (r[0] || '').trim() === PASSCODE_SETTING_KEY);
    if (found && found[1] && found[1].startsWith('scrypt:')) {
      claimedPasswordHash = found[1].trim();
    }
    loadedFromSheets = true;
  } catch {
    // Do not crash login status if Sheets is temporarily unreachable
    loadedFromSheets = true;
  }
}

export async function getAuthStatus(): Promise<{
  configured: boolean;
  mode: 'env' | 'claimed' | 'unset';
  sheetsConfigured: boolean;
  connectionMode: 'apps_script' | 'service_account' | 'none';
}> {
  const connectionMode = getConnectionMode();
  const sheetsConfigured = connectionMode !== 'none';
  if (isEnvPasscodeSet()) {
    return {
      configured: true,
      mode: 'env',
      sheetsConfigured,
      connectionMode,
    };
  }
  await ensureClaimedHashLoaded();
  return {
    configured: Boolean(claimedPasswordHash),
    mode: claimedPasswordHash ? 'claimed' : 'unset',
    sheetsConfigured,
    connectionMode,
  };
}

export async function claimInitialPassword(password: string): Promise<void> {
  if (isEnvPasscodeSet()) {
    throw new Error('Password admin sudah diatur melalui konfigurasi server (ADMIN_PASSCODE).');
  }
  await ensureClaimedHashLoaded();
  if (claimedPasswordHash) {
    throw new Error('Password admin sudah pernah dibuat. Silakan langsung masuk dengan password Anda.');
  }

  const hash = hashPassword(password);
  claimedPasswordHash = hash;
  await savePasscodeHash(hash);
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  if (!password) return false;
  // Configured ADMIN_PASSCODE always overrides any claimed fallback hash
  if (isEnvPasscodeSet()) {
    return verifyEnvPasscode(password);
  }
  await ensureClaimedHashLoaded();
  if (!claimedPasswordHash) return false;
  return verifyPasswordHash(password, claimedPasswordHash);
}

export async function changeAdminPassword(currentPassword: string, newPassword: string): Promise<void> {
  if (isEnvPasscodeSet()) {
    throw new Error('Password diatur melalui variabel lingkungan ADMIN_PASSCODE di server/Vercel sehingga harus diubah dari sana.');
  }
  await ensureClaimedHashLoaded();
  if (!claimedPasswordHash || !verifyPasswordHash(currentPassword, claimedPasswordHash)) {
    throw new Error('Password saat ini tidak sesuai.');
  }
  const nextHash = hashPassword(newPassword);
  claimedPasswordHash = nextHash;
  await savePasscodeHash(nextHash);
}

// ---------- Signed Session Bearer Tokens ----------
export interface SessionPayload {
  role: 'admin';
  name: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

export function createSessionToken(name = 'Admin Gangsar NET'): {
  token: string;
  expiresAt: number;
  name: string;
} {
  const now = Date.now();
  const payload: SessionPayload = {
    role: 'admin',
    name,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest();
  const token = `${encoded}.${base64UrlEncode(sig)}`;
  return { token, expiresAt: payload.exp, name };
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', getSigningKey()).update(encoded).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(encoded)) as SessionPayload;
    if (payload.role !== 'admin' || typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// ---------- Simple Login Attempt Rate Limiter ----------
const failedAttempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 10;

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || entry.resetAt <= now) return { allowed: true };
  if (entry.count >= MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = failedAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    failedAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogin(ip: string): void {
  failedAttempts.delete(ip);
}

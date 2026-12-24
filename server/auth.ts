import type { Request, Response, NextFunction } from 'express';
import { hasAppsScriptConfig } from './appsScript.ts';
import {
  getServiceAccountAccessToken,
  hasServiceAccountConfig,
  readAdmins,
  SheetsApiError,
} from './sheets.ts';
import { verifySessionToken } from './passcode.ts';
import type { AdminRow, AuthContext } from './types.ts';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      sessionName?: string;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export function buildDefaultAdmin(): AdminRow {
  const email = (process.env.INITIAL_ADMIN_EMAIL || 'admin@gangsar.net').toLowerCase().trim();
  return {
    id_admin: 'ADM-001',
    nama_admin: 'Admin Gangsar NET',
    email_admin: email,
    status_admin: 'Aktif',
    tanggal_terdaftar: '',
    ditambahkan_oleh: 'Login Password Admin',
  };
}

export function getMissingSheetsEnvVars(): string[] {
  const missing: string[] = [];
  if (!process.env.GOOGLE_SPREADSHEET_ID?.trim()) missing.push('GOOGLE_SPREADSHEET_ID');
  if (!process.env.GOOGLE_CLIENT_EMAIL?.trim()) missing.push('GOOGLE_CLIENT_EMAIL');
  if (!process.env.GOOGLE_PRIVATE_KEY?.trim()) missing.push('GOOGLE_PRIVATE_KEY');
  return missing;
}

export function getDatabaseMode(): 'apps_script' | 'service_account' | 'none' {
  if (hasAppsScriptConfig()) return 'apps_script';
  if (hasServiceAccountConfig()) return 'service_account';
  return 'none';
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseMode() !== 'none';
}

export async function requirePasswordSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  const sessionToken = extractBearerToken(req);
  if (!sessionToken) {
    res.status(401).json({ error: 'Silakan masukkan password admin terlebih dahulu.' });
    return;
  }

  const session = verifySessionToken(sessionToken);
  if (!session) {
    res.status(401).json({ error: 'Sesi login telah berakhir. Silakan masukkan password kembali.' });
    return;
  }

  req.sessionName = session.name;
  next();
}

export async function requireSheetsAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  const sessionToken = extractBearerToken(req);
  const session = sessionToken ? verifySessionToken(sessionToken) : null;
  if (!session) {
    res.status(401).json({ error: 'Sesi login telah berakhir. Silakan masukkan password kembali.' });
    return;
  }

  if (hasAppsScriptConfig()) {
    const defaultAdmin = buildDefaultAdmin();
    req.auth = {
      user: {
        email: defaultAdmin.email_admin,
        name: defaultAdmin.nama_admin,
      },
      admin: defaultAdmin,
      spreadsheetId: (process.env.GOOGLE_SPREADSHEET_ID || '').trim(),
      sheetsToken: '',
      authMode: 'apps_script',
    };
    next();
    return;
  }

  if (!hasServiceAccountConfig()) {
    const missing = ['APPS_SCRIPT_URL'];
    res.status(503).json({
      error:
        'Google Spreadsheet belum terhubung. Buka menu Pengaturan untuk panduan cepat memasang APPS_SCRIPT_URL (1 menit).',
      sheetsNotConfigured: true,
      missingEnvVars: missing,
    });
    return;
  }

  try {
    const sheetsToken = await getServiceAccountAccessToken();
    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();
    const admins = await readAdmins(spreadsheetId, sheetsToken).catch(() => [] as AdminRow[]);
    const initialEmail = (process.env.INITIAL_ADMIN_EMAIL || '').toLowerCase().trim();
    const activeAdmin =
      admins.find((a) => a.status_admin === 'Aktif' && (!initialEmail || a.email_admin === initialEmail)) ||
      admins.find((a) => a.status_admin === 'Aktif') ||
      buildDefaultAdmin();

    req.auth = {
      user: {
        email: activeAdmin.email_admin,
        name: activeAdmin.nama_admin,
      },
      admin: activeAdmin,
      spreadsheetId,
      sheetsToken,
      authMode: 'service_account',
    };
    next();
  } catch (err) {
    const status = err instanceof SheetsApiError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Gagal mengakses database Google Spreadsheet.';
    res.status(status).json({ error: message });
  }
}

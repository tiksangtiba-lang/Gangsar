import { SheetsApiError } from './sheets.ts';
import type { AllSheetsData } from './types.ts';

export function getAppsScriptUrl(): string {
  return (process.env.APPS_SCRIPT_URL || '').trim();
}

export function hasAppsScriptConfig(): boolean {
  const url = getAppsScriptUrl();
  return Boolean(url && isValidAppsScriptUrl(url));
}

export function isValidAppsScriptUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'script.google.com') return false;
    if (!parsed.pathname.startsWith('/macros/s/') || !parsed.pathname.endsWith('/exec')) return false;
    return true;
  } catch {
    return false;
  }
}

export interface AppsScriptActor {
  email_admin: string;
  nama_admin: string;
}

export async function callAppsScript<T>(
  action: string,
  payload: Record<string, unknown> = {},
  actor?: AppsScriptActor,
  overrideUrl?: string
): Promise<T> {
  const url = (overrideUrl || getAppsScriptUrl()).trim();
  if (!url) {
    throw new SheetsApiError(
      'APPS_SCRIPT_URL belum diatur di server. Buka menu Pengaturan untuk panduan pemasangan 1 menit.',
      503
    );
  }
  if (!isValidAppsScriptUrl(url)) {
    throw new SheetsApiError(
      'Format URL Apps Script tidak valid. Pastikan memakai URL HTTPS berakhiran /exec dari script.google.com.',
      400
    );
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action,
        payload,
        actor: actor || { email_admin: 'admin@gangsar.net', nama_admin: 'Admin Gangsar NET' },
        secret: (process.env.APPS_SCRIPT_SECRET || '').trim(),
      }),
    });
  } catch {
    throw new SheetsApiError(
      'Tidak dapat menghubungi Google Apps Script. Periksa koneksi internet dan pastikan URL deployment benar.',
      502
    );
  }

  const text = await res.text();
  if (text.trim().startsWith('<')) {
    throw new SheetsApiError(
      'Google Apps Script mengembalikan halaman HTML, bukan JSON. Pastikan saat Deploy memilih "Who has access: Anyone" dan gunakan URL berakhiran /exec.',
      502
    );
  }

  let json: { ok?: boolean; status?: number; error?: string; data?: T };
  try {
    json = JSON.parse(text) as { ok?: boolean; status?: number; error?: string; data?: T };
  } catch {
    throw new SheetsApiError('Respons dari Google Apps Script tidak dapat dibaca sebagai JSON.', 502);
  }

  if (!json.ok) {
    throw new SheetsApiError(json.error || 'Terjadi kesalahan pada Google Apps Script.', json.status || 500);
  }

  return json.data as T;
}

export interface AppsScriptReadAllResponse extends AllSheetsData {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
}

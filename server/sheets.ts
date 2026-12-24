import crypto from 'node:crypto';
import type {
  AdminRow,
  AllSheetsData,
  LogAktivitasRow,
  PaketWifiRow,
  PelangganRow,
  PembayaranRow,
  PengaturanMap,
} from './types.ts';
import { getWibNow, toNumber } from './time.ts';

export const DATABASE_TITLE = 'DATABASE GANGSAR NET';

export const SHEET_SCHEMAS = {
  PELANGGAN: [
    'id_pelanggan',
    'nama_pelanggan',
    'nomor_port',
    'alamat',
    'nomor_whatsapp',
    'paket_wifi',
    'biaya_bulanan',
    'tanggal_pemasangan',
    'status_pelanggan',
    'catatan',
    'created_at',
    'updated_at',
    'created_by',
  ],
  PEMBAYARAN: [
    'id_transaksi',
    'id_pelanggan',
    'nama_pelanggan',
    'nomor_port',
    'periode_bulan',
    'periode_tahun',
    'nominal_tagihan',
    'nominal_pembayaran',
    'tanggal_pembayaran',
    'waktu_pembayaran',
    'metode_pembayaran',
    'nama_penerima',
    'email_penerima',
    'catatan',
    'created_at',
  ],
  ADMIN: [
    'id_admin',
    'nama_admin',
    'email_admin',
    'status_admin',
    'tanggal_terdaftar',
    'ditambahkan_oleh',
  ],
  PAKET_WIFI: [
    'id_paket',
    'nama_paket',
    'kecepatan',
    'harga_bulanan',
    'status_paket',
  ],
  LOG_AKTIVITAS: [
    'id_log',
    'email_admin',
    'nama_admin',
    'aktivitas',
    'data_terkait',
    'waktu_aktivitas',
  ],
  PENGATURAN: ['key', 'value'],
} as const;

export type SheetName = keyof typeof SHEET_SCHEMAS;

const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

// ---------- Service Account JWT Caching ----------
let cachedServiceToken: { token: string; expiresAt: number } | null = null;

export function hasServiceAccountConfig(): boolean {
  return Boolean(
    process.env.GOOGLE_SPREADSHEET_ID?.trim() &&
      process.env.GOOGLE_CLIENT_EMAIL?.trim() &&
      process.env.GOOGLE_PRIVATE_KEY?.trim()
  );
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export async function getServiceAccountAccessToken(): Promise<string> {
  if (cachedServiceToken && cachedServiceToken.expiresAt > Date.now() + 5 * 60 * 1000) {
    return cachedServiceToken.token;
  }

  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL?.trim();
  const rawPrivateKey = process.env.GOOGLE_PRIVATE_KEY?.trim();

  if (!clientEmail || !rawPrivateKey) {
    throw new SheetsApiError('Konfigurasi Google Service Account belum lengkap di server.', 500);
  }

  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  );

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    throw new SheetsApiError('Gagal mengautentikasi Google Service Account. Periksa GOOGLE_CLIENT_EMAIL dan GOOGLE_PRIVATE_KEY.', 502);
  }

  const tokenData = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedServiceToken = {
    token: tokenData.access_token,
    expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
  };
  return cachedServiceToken.token;
}

// ---------- Per-Spreadsheet Mutex Queue (Concurrency Safety) ----------
const spreadsheetLocks = new Map<string, Promise<unknown>>();

export async function withSpreadsheetLock<T>(spreadsheetId: string, fn: () => Promise<T>): Promise<T> {
  const prev = spreadsheetLocks.get(spreadsheetId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  spreadsheetLocks.set(spreadsheetId, prev.then(() => current));

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (spreadsheetLocks.get(spreadsheetId) === current) {
      spreadsheetLocks.delete(spreadsheetId);
    }
  }
}

// ---------- Core Fetch Wrapper with Retry ----------
async function googleFetch(url: string, token: string, init: RequestInit = {}, retries = 2): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(init.headers || {}),
        },
      });

      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }

      if (!res.ok) {
        let message = 'Gagal terhubung ke Google Spreadsheet.';
        try {
          const errJson = (await res.json()) as { error?: { message?: string; code?: number } };
          const raw = errJson?.error?.message || '';
          if (res.status === 401) {
            message = 'Sesi Google berakhir. Silakan masuk kembali dengan Google.';
          } else if (res.status === 403) {
            message = 'Akses ke Google Spreadsheet ditolak. Pastikan akun memiliki izin edit pada file database.';
          } else if (res.status === 404) {
            message = 'File Google Spreadsheet tidak ditemukan. Periksa ID Spreadsheet atau buat database baru.';
          } else if (raw) {
            message = `Google Sheets: ${raw}`;
          }
        } catch {
          // ignore parse error
        }
        throw new SheetsApiError(message, res.status);
      }

      return res;
    } catch (err) {
      if (err instanceof SheetsApiError) throw err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      throw new SheetsApiError('Koneksi ke Google Spreadsheet gagal. Periksa jaringan dan coba lagi.', 502);
    }
  }
  throw new SheetsApiError('Koneksi ke Google Spreadsheet gagal.', 502);
}

// ---------- Spreadsheet Discovery & Setup ----------
export async function findDatabaseSpreadsheet(token: string): Promise<string | null> {
  const query = encodeURIComponent(
    `name = '${DATABASE_TITLE}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  const res = await googleFetch(
    `${DRIVE_API}?q=${query}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=5`,
    token
  );
  const data = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  return data.files?.[0]?.id ?? null;
}

export async function verifySpreadsheetAccess(spreadsheetId: string, token: string): Promise<{ title: string; sheetNames: string[] }> {
  const res = await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties(sheetId,title)`,
    token
  );
  const data = (await res.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  return {
    title: data.properties?.title || DATABASE_TITLE,
    sheetNames: (data.sheets || []).map((s) => s.properties?.title || '').filter(Boolean),
  };
}

export async function ensureSpreadsheetSchema(
  spreadsheetId: string,
  token: string,
  options?: { bootstrapAdmin?: { email: string; name: string }; seedDefaults?: boolean }
): Promise<void> {
  const metaRes = await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    token
  );
  const meta = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  const existingSheets = new Map<string, number>();
  for (const s of meta.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      existingSheets.set(s.properties.title, s.properties.sheetId);
    }
  }

  const requiredNames = Object.keys(SHEET_SCHEMAS) as SheetName[];
  const addSheetRequests = requiredNames
    .filter((name) => !existingSheets.has(name))
    .map((name) => ({
      addSheet: {
        properties: {
          title: name,
          gridProperties: { frozenRowCount: 1, rowCount: 1000, columnCount: SHEET_SCHEMAS[name].length + 2 },
        },
      },
    }));

  if (addSheetRequests.length > 0) {
    await googleFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ requests: addSheetRequests }),
    });
  }

  // Refresh sheet IDs for formatting newly created tabs
  const updatedMetaRes = await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    token
  );
  const updatedMeta = (await updatedMetaRes.json()) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  const sheetIdMap = new Map<string, number>();
  for (const s of updatedMeta.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      sheetIdMap.set(s.properties.title, s.properties.sheetId);
    }
  }

  // Check headers for all 6 sheets
  const ranges = requiredNames.map((n) => encodeURIComponent(`${n}!1:1`)).join('&ranges=');
  const headerRes = await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values:batchGet?ranges=${ranges}`,
    token
  );
  const headerData = (await headerRes.json()) as {
    valueRanges?: Array<{ values?: string[][] }>;
  };

  const valueUpdates: Array<{ range: string; values: string[][] }> = [];
  const formatRequests: unknown[] = [];

  requiredNames.forEach((name, idx) => {
    const existingHeader = headerData.valueRanges?.[idx]?.values?.[0] || [];
    const expected = [...SHEET_SCHEMAS[name]];
    const needsHeader = existingHeader.length === 0 || expected.some((col, i) => existingHeader[i] !== col);
    if (needsHeader) {
      valueUpdates.push({
        range: `${name}!A1`,
        values: [expected],
      });
      const sid = sheetIdMap.get(name);
      if (typeof sid === 'number') {
        formatRequests.push({
          repeatCell: {
            range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: expected.length },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.043, green: 0.122, blue: 0.267 }, // #0B1F44
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 10 },
                horizontalAlignment: 'LEFT',
                verticalAlignment: 'MIDDLE',
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
          },
        });
        formatRequests.push({
          updateSheetProperties: {
            properties: { sheetId: sid, gridProperties: { frozenRowCount: 1 } },
            fields: 'gridProperties.frozenRowCount',
          },
        });
      }
    }
  });

  if (valueUpdates.length > 0) {
    await googleFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data: valueUpdates }),
    });
  }

  if (formatRequests.length > 0) {
    await googleFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ requests: formatRequests }),
    }).catch(() => undefined);
  }

  const now = getWibNow();

  // Seed default WiFi packages & Pengaturan if empty
  if (options?.seedDefaults) {
    const [paketRows, pengaturanRows] = await Promise.all([
      readRawRows(spreadsheetId, 'PAKET_WIFI', token),
      readRawRows(spreadsheetId, 'PENGATURAN', token),
    ]);

    if (paketRows.length === 0) {
      await appendRows(
        spreadsheetId,
        'PAKET_WIFI',
        [
          ['PKT-001', 'Home Lite', '10 Mbps', 150000, 'Aktif'],
          ['PKT-002', 'Home Plus', '20 Mbps', 200000, 'Aktif'],
          ['PKT-003', 'Family Fast', '30 Mbps', 250000, 'Aktif'],
          ['PKT-004', 'Bisnis Pro', '50 Mbps', 350000, 'Aktif'],
        ],
        token
      );
    }

    if (pengaturanRows.length === 0) {
      await appendRows(
        spreadsheetId,
        'PENGATURAN',
        [
          ['nama_usaha', 'Gangsar NET'],
          ['subjudul_aplikasi', 'Sistem Manajemen Pelanggan WiFi'],
          ['nomor_whatsapp', '6281234567890'],
          ['alamat_usaha', 'Jl. Merdeka No. 10, Indonesia'],
          ['catatan_kuitansi', 'Terima kasih telah menggunakan layanan Gangsar NET.'],
          ['logo_url', ''],
        ],
        token
      );
    }
  }

  // Bootstrap first Super Admin ONLY when ADMIN sheet has no data rows
  if (options?.bootstrapAdmin) {
    const adminRows = await readRawRows(spreadsheetId, 'ADMIN', token);
    if (adminRows.length === 0) {
      await appendRows(
        spreadsheetId,
        'ADMIN',
        [
          [
            'ADM-001',
            options.bootstrapAdmin.name || options.bootstrapAdmin.email.split('@')[0],
            options.bootstrapAdmin.email.toLowerCase(),
            'Aktif',
            now.iso,
            'Sistem (Konfigurasi Awal)',
          ],
        ],
        token
      );
      await appendRows(
        spreadsheetId,
        'LOG_AKTIVITAS',
        [
          [
            'LOG-00001',
            options.bootstrapAdmin.email.toLowerCase(),
            options.bootstrapAdmin.name || 'Super Admin',
            'Inisialisasi database dan pendaftaran Super Admin pertama',
            `Spreadsheet ID: ${spreadsheetId}`,
            now.iso,
          ],
        ],
        token
      );
    }
  }
}

export async function createDatabaseSpreadsheet(
  token: string,
  bootstrapAdmin: { email: string; name: string }
): Promise<string> {
  const sheetSpecs = (Object.keys(SHEET_SCHEMAS) as SheetName[]).map((title) => ({
    properties: {
      title,
      gridProperties: { frozenRowCount: 1, rowCount: 1000, columnCount: SHEET_SCHEMAS[title].length + 2 },
    },
  }));

  const res = await googleFetch(`${SHEETS_API}`, token, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: DATABASE_TITLE,
        locale: 'id_ID',
        timeZone: 'Asia/Jakarta',
      },
      sheets: sheetSpecs,
    }),
  });

  const created = (await res.json()) as { spreadsheetId: string };
  await ensureSpreadsheetSchema(created.spreadsheetId, token, {
    bootstrapAdmin,
    seedDefaults: true,
  });
  return created.spreadsheetId;
}

// ---------- Low-Level Row Helpers ----------
export async function readRawRows(spreadsheetId: string, sheetName: SheetName, token: string): Promise<string[][]> {
  const colEnd = String.fromCharCode(64 + SHEET_SCHEMAS[sheetName].length);
  const range = encodeURIComponent(`${sheetName}!A2:${colEnd}`);
  const res = await googleFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`, token);
  const data = (await res.json()) as { values?: unknown[][] };
  return (data.values || []).map((row) => row.map((cell) => String(cell ?? '')));
}

export async function appendRows(
  spreadsheetId: string,
  sheetName: SheetName,
  rows: Array<Array<string | number>>,
  token: string
): Promise<void> {
  const range = encodeURIComponent(`${sheetName}!A1`);
  await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ values: rows }),
    }
  );
}

export async function updateRowAt(
  spreadsheetId: string,
  sheetName: SheetName,
  rowIndexZeroBased: number,
  values: Array<string | number>,
  token: string
): Promise<void> {
  const sheetRowNumber = rowIndexZeroBased + 2; // +1 for 1-index, +1 for header row
  const colEnd = String.fromCharCode(64 + SHEET_SCHEMAS[sheetName].length);
  const range = encodeURIComponent(`${sheetName}!A${sheetRowNumber}:${colEnd}${sheetRowNumber}`);
  await googleFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=RAW`, token, {
    method: 'PUT',
    body: JSON.stringify({ values: [values] }),
  });
}

export async function deleteRowAt(
  spreadsheetId: string,
  sheetName: SheetName,
  rowIndexZeroBased: number,
  token: string
): Promise<void> {
  const metaRes = await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    token
  );
  const meta = (await metaRes.json()) as { sheets?: Array<{ properties?: { sheetId?: number; title?: string } }> };
  const target = (meta.sheets || []).find((s) => s.properties?.title === sheetName);
  const sheetId = target?.properties?.sheetId;
  if (typeof sheetId !== 'number') {
    throw new SheetsApiError(`Tab ${sheetName} tidak ditemukan pada spreadsheet.`, 404);
  }

  const startIndex = rowIndexZeroBased + 1; // skip header
  await googleFetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex,
              endIndex: startIndex + 1,
            },
          },
        },
      ],
    }),
  });
}

// ---------- Batch Read & Typed Mappers ----------
function mapPelanggan(row: string[]): PelangganRow {
  return {
    id_pelanggan: row[0] || '',
    nama_pelanggan: row[1] || '',
    nomor_port: row[2] || '',
    alamat: row[3] || '',
    nomor_whatsapp: row[4] || '',
    paket_wifi: row[5] || '',
    biaya_bulanan: toNumber(row[6]),
    tanggal_pemasangan: row[7] || '',
    status_pelanggan: row[8] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
    catatan: row[9] || '',
    created_at: row[10] || '',
    updated_at: row[11] || '',
    created_by: row[12] || '',
  };
}

function mapPembayaran(row: string[]): PembayaranRow {
  const method = row[10];
  const validMethod: PembayaranRow['metode_pembayaran'] =
    method === 'Transfer Bank' || method === 'E-Wallet' || method === 'Lainnya' ? method : 'Tunai';

  return {
    id_transaksi: row[0] || '',
    id_pelanggan: row[1] || '',
    nama_pelanggan: row[2] || '',
    nomor_port: row[3] || '',
    periode_bulan: toNumber(row[4]) || 1,
    periode_tahun: toNumber(row[5]) || getWibNow().tahun,
    nominal_tagihan: toNumber(row[6]),
    nominal_pembayaran: toNumber(row[7]),
    tanggal_pembayaran: row[8] || '',
    waktu_pembayaran: row[9] || '',
    metode_pembayaran: validMethod,
    nama_penerima: row[11] || '',
    email_penerima: row[12] || '',
    catatan: row[13] || '',
    created_at: row[14] || '',
  };
}

function mapAdmin(row: string[]): AdminRow {
  return {
    id_admin: row[0] || '',
    nama_admin: row[1] || '',
    email_admin: (row[2] || '').toLowerCase().trim(),
    status_admin: row[3] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
    tanggal_terdaftar: row[4] || '',
    ditambahkan_oleh: row[5] || '',
  };
}

function mapPaket(row: string[]): PaketWifiRow {
  return {
    id_paket: row[0] || '',
    nama_paket: row[1] || '',
    kecepatan: row[2] || '',
    harga_bulanan: toNumber(row[3]),
    status_paket: row[4] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
  };
}

function mapLog(row: string[]): LogAktivitasRow {
  return {
    id_log: row[0] || '',
    email_admin: row[1] || '',
    nama_admin: row[2] || '',
    aktivitas: row[3] || '',
    data_terkait: row[4] || '',
    waktu_aktivitas: row[5] || '',
  };
}

export function mapPengaturan(rows: string[][], spreadsheetId: string): PengaturanMap {
  const map: PengaturanMap = {
    nama_usaha: 'Gangsar NET',
    subjudul_aplikasi: 'Sistem Manajemen Pelanggan WiFi',
    nomor_whatsapp: '',
    alamat_usaha: '',
    catatan_kuitansi: 'Terima kasih telah menggunakan layanan Gangsar NET.',
    logo_url: '',
    spreadsheet_id: spreadsheetId,
  };
  for (const row of rows) {
    const key = (row[0] || '').trim();
    const val = row[1] ?? '';
    if (
      key === 'nama_usaha' ||
      key === 'subjudul_aplikasi' ||
      key === 'nomor_whatsapp' ||
      key === 'alamat_usaha' ||
      key === 'catatan_kuitansi' ||
      key === 'logo_url'
    ) {
      map[key] = String(val);
    }
  }
  return map;
}

export async function readAllSheets(spreadsheetId: string, token: string): Promise<AllSheetsData> {
  const sheetOrder: SheetName[] = [
    'PELANGGAN',
    'PEMBAYARAN',
    'ADMIN',
    'PAKET_WIFI',
    'LOG_AKTIVITAS',
    'PENGATURAN',
  ];
  const ranges = sheetOrder
    .map((n) => {
      const colEnd = String.fromCharCode(64 + SHEET_SCHEMAS[n].length);
      return encodeURIComponent(`${n}!A2:${colEnd}`);
    })
    .join('&ranges=');

  const res = await googleFetch(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values:batchGet?ranges=${ranges}&valueRenderOption=UNFORMATTED_VALUE`,
    token
  );
  const data = (await res.json()) as {
    valueRanges?: Array<{ values?: unknown[][] }>;
  };

  const toRows = (idx: number): string[][] =>
    (data.valueRanges?.[idx]?.values || []).map((r) => r.map((c) => String(c ?? '')));

  return {
    pelanggan: toRows(0).filter((r) => r[0]).map(mapPelanggan),
    pembayaran: toRows(1).filter((r) => r[0]).map(mapPembayaran),
    admin: toRows(2).filter((r) => r[0] || r[2]).map(mapAdmin),
    paket: toRows(3).filter((r) => r[0]).map(mapPaket),
    logs: toRows(4).filter((r) => r[0]).map(mapLog),
    pengaturan: mapPengaturan(toRows(5), spreadsheetId),
  };
}

export async function readAdmins(spreadsheetId: string, token: string): Promise<AdminRow[]> {
  const rows = await readRawRows(spreadsheetId, 'ADMIN', token);
  return rows.filter((r) => r[0] || r[2]).map(mapAdmin);
}

export async function appendLog(
  spreadsheetId: string,
  token: string,
  entry: { email_admin: string; nama_admin: string; aktivitas: string; data_terkait: string }
): Promise<void> {
  const existing = await readRawRows(spreadsheetId, 'LOG_AKTIVITAS', token);
  const nextNum = extractMaxIdNumber(existing.map((r) => r[0] || ''), 'LOG-') + 1;
  const id_log = `LOG-${String(nextNum).padStart(5, '0')}`;
  await appendRows(
    spreadsheetId,
    'LOG_AKTIVITAS',
    [[id_log, entry.email_admin, entry.nama_admin, entry.aktivitas, entry.data_terkait, getWibNow().iso]],
    token
  );
}

export async function upsertSettings(
  spreadsheetId: string,
  token: string,
  updates: Record<string, string>
): Promise<void> {
  const existingRows = await readRawRows(spreadsheetId, 'PENGATURAN', token);
  const indexByKey = new Map<string, number>();
  existingRows.forEach((row, idx) => {
    if (row[0]) indexByKey.set(row[0].trim(), idx);
  });

  const rowsToAppend: Array<Array<string | number>> = [];
  for (const [key, value] of Object.entries(updates)) {
    const existingIdx = indexByKey.get(key);
    if (typeof existingIdx === 'number') {
      await updateRowAt(spreadsheetId, 'PENGATURAN', existingIdx, [key, value], token);
    } else {
      rowsToAppend.push([key, value]);
    }
  }
  if (rowsToAppend.length > 0) {
    await appendRows(spreadsheetId, 'PENGATURAN', rowsToAppend, token);
  }
}

export function extractMaxIdNumber(ids: string[], prefix: string): number {
  let max = 0;
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const suffix = id.slice(prefix.length).replace(/\D/g, '');
    const num = Number(suffix);
    if (Number.isFinite(num) && num > max) max = num;
  }
  return max;
}

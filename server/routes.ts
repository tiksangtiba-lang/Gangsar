import { Router } from 'express';
import { z } from 'zod';
import {
  buildDefaultAdmin,
  getDatabaseMode,
  isDatabaseConfigured,
  requirePasswordSession,
  requireSheetsAccess,
} from './auth.ts';
import {
  callAppsScript,
  hasAppsScriptConfig,
  isValidAppsScriptUrl,
  type AppsScriptReadAllResponse,
} from './appsScript.ts';
import {
  changeAdminPassword,
  checkLoginRateLimit,
  claimInitialPassword,
  clearFailedLogin,
  createSessionToken,
  getAuthStatus,
  recordFailedLogin,
  verifyAdminPassword,
} from './passcode.ts';
import {
  appendLog,
  appendRows,
  deleteRowAt,
  ensureSpreadsheetSchema,
  extractMaxIdNumber,
  getServiceAccountAccessToken,
  hasServiceAccountConfig,
  readAdmins,
  readAllSheets,
  readRawRows,
  SheetsApiError,
  updateRowAt,
  upsertSettings,
  verifySpreadsheetAccess,
  withSpreadsheetLock,
} from './sheets.ts';
import { formatPeriodLabel, getWibNow, normalizeDateDDMMYYYY, normalizePort, toNumber } from './time.ts';
import type { PelangganRow, PembayaranRow } from './types.ts';

export const apiRouter = Router();

// Idempotency store to prevent duplicate payment submission (TTL: 30 minutes)
const idempotencyStore = new Map<string, { createdAt: number; payload: unknown }>();
const IDEMPOTENCY_TTL_MS = 30 * 60 * 1000;

function pruneIdempotency() {
  const now = Date.now();
  for (const [key, entry] of idempotencyStore.entries()) {
    if (now - entry.createdAt > IDEMPOTENCY_TTL_MS) {
      idempotencyStore.delete(key);
    }
  }
}

function handleError(res: import('express').Response, err: unknown, fallback = 'Terjadi kesalahan pada server.') {
  if (err instanceof z.ZodError) {
    const first = err.issues[0]?.message || 'Data yang dikirim tidak valid.';
    res.status(400).json({ error: first });
    return;
  }
  if (err instanceof SheetsApiError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[GANGSAR NET API]', err);
  res.status(500).json({ error: fallback });
}

function getSpreadsheetUrl(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
}

// ---------- Health Check (Public, no secrets) ----------
apiRouter.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'GANGSAR NET API',
    sheetsConfigured: isDatabaseConfigured(),
    connectionMode: getDatabaseMode(),
    serverTimeWib: getWibNow().iso,
  });
});

// ---------- Password-Only Auth Routes (No Email Required) ----------
apiRouter.get('/auth/status', async (_req, res) => {
  try {
    const status = await getAuthStatus();
    res.json(status);
  } catch (err) {
    handleError(res, err, 'Gagal memeriksa status autentikasi.');
  }
});

const setupPasswordSchema = z.object({
  password: z.string().min(6, 'Password minimal 6 karakter.').max(128),
});

apiRouter.post('/auth/setup-password', async (req, res) => {
  try {
    const { password } = setupPasswordSchema.parse(req.body);
    await claimInitialPassword(password);
    const session = createSessionToken('Admin Gangsar NET');
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      adminName: session.name,
      message: 'Password admin berhasil dibuat.',
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues[0]?.message || 'Password tidak valid.' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Gagal membuat password admin.';
    res.status(409).json({ error: message });
  }
});

const loginPasswordSchema = z.object({
  password: z.string().min(1, 'Password wajib diisi.').max(128),
});

apiRouter.post('/auth/login', async (req, res) => {
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local')
    .split(',')[0]
    .trim();

  const rate = checkLoginRateLimit(clientIp);
  if (!rate.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan gagal. Silakan coba lagi dalam ${rate.retryAfterSec ?? 60} detik.`,
    });
    return;
  }

  try {
    const { password } = loginPasswordSchema.parse(req.body);
    const status = await getAuthStatus();
    if (!status.configured) {
      res.status(409).json({
        error: 'Password admin belum dibuat. Silakan buat password admin terlebih dahulu.',
        needsPasswordSetup: true,
      });
      return;
    }

    const ok = await verifyAdminPassword(password);
    if (!ok) {
      recordFailedLogin(clientIp);
      res.status(401).json({ error: 'Password salah. Silakan periksa kembali dan coba lagi.' });
      return;
    }

    clearFailedLogin(clientIp);
    const session = createSessionToken('Admin Gangsar NET');
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      adminName: session.name,
      sheetsConfigured: status.sheetsConfigured,
      connectionMode: status.connectionMode,
      passwordMode: status.mode,
      message: 'Login berhasil.',
    });
  } catch (err) {
    handleError(res, err, 'Gagal memproses login.');
  }
});

apiRouter.get('/auth/me', requirePasswordSession, async (req, res) => {
  const status = await getAuthStatus();
  res.json({
    ok: true,
    adminName: req.sessionName || 'Admin Gangsar NET',
    sheetsConfigured: status.sheetsConfigured,
    connectionMode: status.connectionMode,
    passwordMode: status.mode,
  });
});

apiRouter.post('/auth/logout', (_req, res) => {
  res.json({ ok: true });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Password saat ini wajib diisi.').max(128),
  newPassword: z.string().min(6, 'Password baru minimal 6 karakter.').max(128),
});

apiRouter.post('/auth/change-password', requirePasswordSession, async (req, res) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    await changeAdminPassword(currentPassword, newPassword);
    res.json({ message: 'Password admin berhasil diperbarui.' });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: err.issues[0]?.message || 'Data password tidak valid.' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Gagal mengubah password admin.';
    res.status(400).json({ error: message });
  }
});

// ---------- Test Apps Script URL (Protected, read-only ping, never stores arbitrary secrets) ----------
const testAppsScriptSchema = z.object({
  url: z.string().trim().min(1, 'URL Web App Apps Script wajib diisi.').max(500),
});

apiRouter.post('/setup/test-apps-script', requirePasswordSession, async (req, res) => {
  try {
    const { url } = testAppsScriptSchema.parse(req.body);
    if (!isValidAppsScriptUrl(url)) {
      res.status(400).json({
        error:
          'Format URL tidak valid. Pastikan memakai URL HTTPS berakhiran /exec dari script.google.com/macros/s/...',
      });
      return;
    }
    const ping = await callAppsScript<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      title: string;
    }>('ping', {}, undefined, url);

    res.json({
      ok: true,
      title: ping.title || 'Google Spreadsheet',
      spreadsheetId: ping.spreadsheetId || '',
      spreadsheetUrl: ping.spreadsheetUrl || '',
      message: `Koneksi berhasil! Terhubung ke spreadsheet "${ping.title || 'Google Spreadsheet'}".`,
    });
  } catch (err) {
    handleError(res, err, 'Gagal menguji koneksi URL Google Apps Script.');
  }
});

// ---------- Bootstrap & Database Status Check ----------
apiRouter.get('/bootstrap', requirePasswordSession, async (_req, res) => {
  try {
    if (hasAppsScriptConfig()) {
      const ping = await callAppsScript<{
        spreadsheetId: string;
        spreadsheetUrl: string;
        title: string;
      }>('ping');
      res.json({
        connected: true,
        sheetsConfigured: true,
        connectionMode: 'apps_script',
        spreadsheetId: ping.spreadsheetId,
        spreadsheetUrl: ping.spreadsheetUrl,
        spreadsheetTitle: ping.title,
        serverTimeWib: getWibNow().iso,
      });
      return;
    }

    if (!hasServiceAccountConfig()) {
      res.json({
        connected: false,
        sheetsConfigured: false,
        connectionMode: 'none',
        missingEnvVars: ['APPS_SCRIPT_URL'],
        serverTimeWib: getWibNow().iso,
      });
      return;
    }

    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();
    const saToken = await getServiceAccountAccessToken();
    await verifySpreadsheetAccess(spreadsheetId, saToken);
    const admins = await readAdmins(spreadsheetId, saToken).catch(() => []);
    if (admins.length === 0) {
      await withSpreadsheetLock(spreadsheetId, () =>
        ensureSpreadsheetSchema(spreadsheetId, saToken, {
          bootstrapAdmin: {
            email: (process.env.INITIAL_ADMIN_EMAIL || 'admin@gangsar.net').toLowerCase().trim(),
            name: 'Admin Gangsar NET',
          },
          seedDefaults: true,
        })
      );
    }

    res.json({
      connected: true,
      sheetsConfigured: true,
      connectionMode: 'service_account',
      spreadsheetId,
      spreadsheetUrl: getSpreadsheetUrl(spreadsheetId),
      serverTimeWib: getWibNow().iso,
    });
  } catch (err) {
    handleError(res, err, 'Gagal memeriksa koneksi database Google Spreadsheet.');
  }
});

// ---------- Optional Explicit Demo Data Seeder (Empty DB Only) ----------
apiRouter.post('/setup/demo-data', requireSheetsAccess, async (req, res) => {
  try {
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;
    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'seedDemoData',
        {},
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({ message: result?.message || '4 data simulasi awal berhasil ditambahkan.' });
      return;
    }
    await withSpreadsheetLock(spreadsheetId, async () => {
      const existingCustomers = await readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken);
      if (existingCustomers.length > 0) {
        throw new SheetsApiError('Data contoh hanya dapat dimuat ketika daftar pelanggan masih kosong.', 409);
      }

      const now = getWibNow();
      const demoCustomers: Array<Array<string | number>> = [
        ['PLG-0001', 'Budi Santoso', '01', 'Jl. Melati No. 12', '081234567801', 'Home Lite', 150000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, admin.nama_admin],
        ['PLG-0002', 'Siti Rahma', '02', 'Jl. Kenanga No. 05', '081234567802', 'Home Lite', 150000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, admin.nama_admin],
        ['PLG-0003', 'Andi Pratama', '03', 'Jl. Mawar No. 08', '081234567803', 'Home Plus', 200000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, admin.nama_admin],
        ['PLG-0004', 'Rina Wijaya', '04', 'Jl. Anggrek No. 21', '081234567804', 'Home Lite', 150000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, admin.nama_admin],
      ];

      await appendRows(spreadsheetId, 'PELANGGAN', demoCustomers, sheetsToken);

      const demoPayments: Array<Array<string | number>> = [
        ['TRX-000001', 'PLG-0001', 'Budi Santoso', '01', now.bulan, now.tahun, 150000, 150000, now.tanggal, now.waktu, 'Tunai', admin.nama_admin, admin.email_admin, 'Simulasi lunas', now.iso],
        ['TRX-000002', 'PLG-0003', 'Andi Pratama', '03', now.bulan, now.tahun, 200000, 200000, now.tanggal, now.waktu, 'Transfer Bank', admin.nama_admin, admin.email_admin, 'Simulasi lunas', now.iso],
        ['TRX-000003', 'PLG-0004', 'Rina Wijaya', '04', now.bulan, now.tahun, 150000, 100000, now.tanggal, now.waktu, 'E-Wallet', admin.nama_admin, admin.email_admin, 'Simulasi pembayaran sebagian', now.iso],
      ];

      await appendRows(spreadsheetId, 'PEMBAYARAN', demoPayments, sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Memuat 4 data simulasi awal pelanggan dan pembayaran',
        data_terkait: 'PLG-0001 s.d. PLG-0004',
      });
    });

    res.json({ message: '4 data simulasi awal berhasil ditambahkan ke Google Spreadsheet.' });
  } catch (err) {
    handleError(res, err, 'Gagal memuat data simulasi.');
  }
});

// ---------- Full Live Data Snapshot (Non-blocking when database env unset) ----------
apiRouter.get('/data', requirePasswordSession, async (_req, res) => {
  if (hasAppsScriptConfig()) {
    try {
      const all = await callAppsScript<AppsScriptReadAllResponse>('readAll');
      const initialEmail = (process.env.INITIAL_ADMIN_EMAIL || '').toLowerCase().trim();
      const activeAdmin =
        all.admin.find((a) => a.status_admin === 'Aktif' && (!initialEmail || a.email_admin === initialEmail)) ||
        all.admin.find((a) => a.status_admin === 'Aktif') ||
        buildDefaultAdmin();

      res.json({
        pelanggan: all.pelanggan || [],
        pembayaran: all.pembayaran || [],
        admin: all.admin || [activeAdmin],
        paket: all.paket || [],
        logs: all.logs || [],
        pengaturan: all.pengaturan,
        currentAdmin: activeAdmin,
        currentUser: { email: activeAdmin.email_admin, name: activeAdmin.nama_admin },
        sheetsConfigured: true,
        connectionMode: 'apps_script',
        missingEnvVars: [],
        spreadsheetId: all.spreadsheetId || '',
        spreadsheetUrl: all.spreadsheetUrl || (all.spreadsheetId ? getSpreadsheetUrl(all.spreadsheetId) : ''),
        serverTimeWib: getWibNow(),
      });
      return;
    } catch (err) {
      handleError(res, err, 'Gagal membaca data dari Google Apps Script.');
      return;
    }
  }

  if (!hasServiceAccountConfig()) {
    const defaultAdmin = buildDefaultAdmin();
    res.json({
      pelanggan: [],
      pembayaran: [],
      admin: [defaultAdmin],
      paket: [],
      logs: [],
      pengaturan: {
        nama_usaha: 'Gangsar NET',
        subjudul_aplikasi: 'Sistem Manajemen Pelanggan WiFi',
        nomor_whatsapp: '',
        alamat_usaha: '',
        catatan_kuitansi: 'Terima kasih telah menggunakan layanan Gangsar NET.',
        logo_url: '',
      },
      currentAdmin: defaultAdmin,
      currentUser: { email: defaultAdmin.email_admin, name: defaultAdmin.nama_admin },
      sheetsConfigured: false,
      connectionMode: 'none',
      missingEnvVars: ['APPS_SCRIPT_URL'],
      spreadsheetId: '',
      spreadsheetUrl: '',
      serverTimeWib: getWibNow(),
    });
    return;
  }

  try {
    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();
    const sheetsToken = await getServiceAccountAccessToken();
    const all = await readAllSheets(spreadsheetId, sheetsToken);
    const initialEmail = (process.env.INITIAL_ADMIN_EMAIL || '').toLowerCase().trim();
    const activeAdmin =
      all.admin.find((a) => a.status_admin === 'Aktif' && (!initialEmail || a.email_admin === initialEmail)) ||
      all.admin.find((a) => a.status_admin === 'Aktif') ||
      buildDefaultAdmin();

    res.json({
      ...all,
      currentAdmin: activeAdmin,
      currentUser: { email: activeAdmin.email_admin, name: activeAdmin.nama_admin },
      sheetsConfigured: true,
      connectionMode: 'service_account',
      missingEnvVars: [],
      spreadsheetId,
      spreadsheetUrl: getSpreadsheetUrl(spreadsheetId),
      serverTimeWib: getWibNow(),
    });
  } catch (err) {
    handleError(res, err, 'Gagal membaca data dari Google Spreadsheet.');
  }
});

// ---------- PELANGGAN CRUD ----------
const pelangganSchema = z.object({
  nama_pelanggan: z.string().trim().min(2, 'Nama pelanggan wajib diisi (minimal 2 karakter).').max(120),
  nomor_port: z.string().trim().min(1, 'Nomor port wajib diisi.').max(20),
  alamat: z.string().trim().max(250).default(''),
  nomor_whatsapp: z.string().trim().max(30).default(''),
  paket_wifi: z.string().trim().min(1, 'Paket WiFi wajib dipilih.').max(100),
  biaya_bulanan: z.coerce.number().min(0, 'Biaya bulanan tidak boleh negatif.').max(100000000),
  tanggal_pemasangan: z.string().trim().max(30).optional().default(''),
  status_pelanggan: z.enum(['Aktif', 'Nonaktif']).optional().default('Aktif'),
  catatan: z.string().trim().max(500).optional().default(''),
});

apiRouter.post('/pelanggan', requireSheetsAccess, async (req, res) => {
  try {
    const input = pelangganSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;
    const normalizedPort = normalizePort(input.nomor_port);
    const now = getWibNow();
    const tglPasang = input.tanggal_pemasangan
      ? normalizeDateDDMMYYYY(input.tanggal_pemasangan)
      : now.tanggal;

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{
        id_pelanggan: string;
        nama_pelanggan: string;
        nomor_port: string;
        message: string;
      }>(
        'createCustomer',
        {
          ...input,
          nomor_port: normalizedPort,
          biaya_bulanan: Math.round(input.biaya_bulanan),
          tanggal_pemasangan: tglPasang,
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.status(201).json({
        data: result,
        message: result?.message || `Pelanggan ${input.nama_pelanggan} berhasil ditambahkan.`,
      });
      return;
    }

    const created = await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken);

      // Unique active port check
      if (input.status_pelanggan === 'Aktif') {
        const conflict = rows.find(
          (r) =>
            r[0] &&
            (r[8] || 'Aktif') === 'Aktif' &&
            normalizePort(r[2] || '').toLowerCase() === normalizedPort.toLowerCase()
        );
        if (conflict) {
          throw new SheetsApiError(
            `Nomor Port ${normalizedPort} sudah digunakan oleh pelanggan aktif "${conflict[1]}".`,
            409
          );
        }
      }

      const nextNum = extractMaxIdNumber(rows.map((r) => r[0] || ''), 'PLG-') + 1;
      const id_pelanggan = `PLG-${String(nextNum).padStart(4, '0')}`;

      const rowValues = [
        id_pelanggan,
        input.nama_pelanggan,
        normalizedPort,
        input.alamat,
        input.nomor_whatsapp,
        input.paket_wifi,
        Math.round(input.biaya_bulanan),
        tglPasang,
        input.status_pelanggan,
        input.catatan,
        now.iso,
        now.iso,
        admin.nama_admin,
      ];

      await appendRows(spreadsheetId, 'PELANGGAN', [rowValues], sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Menambahkan pelanggan baru',
        data_terkait: `${id_pelanggan} · ${input.nama_pelanggan} (Port ${normalizedPort})`,
      });

      const entity: PelangganRow = {
        id_pelanggan,
        nama_pelanggan: input.nama_pelanggan,
        nomor_port: normalizedPort,
        alamat: input.alamat,
        nomor_whatsapp: input.nomor_whatsapp,
        paket_wifi: input.paket_wifi,
        biaya_bulanan: Math.round(input.biaya_bulanan),
        tanggal_pemasangan: tglPasang,
        status_pelanggan: input.status_pelanggan,
        catatan: input.catatan,
        created_at: now.iso,
        updated_at: now.iso,
        created_by: admin.nama_admin,
      };
      return entity;
    });

    res.status(201).json({
      data: created,
      message: `Pelanggan ${created.nama_pelanggan} berhasil ditambahkan.`,
    });
  } catch (err) {
    handleError(res, err, 'Gagal menambahkan pelanggan.');
  }
});

apiRouter.put('/pelanggan/:id', requireSheetsAccess, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const input = pelangganSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;
    const normalizedPort = normalizePort(input.nomor_port);
    const now = getWibNow();

    if (authMode === 'apps_script') {
      const tglPasang = input.tanggal_pemasangan
        ? normalizeDateDDMMYYYY(input.tanggal_pemasangan)
        : '';
      const result = await callAppsScript<{ message: string }>(
        'updateCustomer',
        {
          id_pelanggan: id,
          ...input,
          nomor_port: normalizedPort,
          biaya_bulanan: Math.round(input.biaya_bulanan),
          tanggal_pemasangan: tglPasang,
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({ message: result?.message || 'Data pelanggan berhasil diperbarui.' });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken);
      const rowIndex = rows.findIndex((r) => r[0] === id);
      if (rowIndex === -1) {
        throw new SheetsApiError('Data pelanggan tidak ditemukan.', 404);
      }

      if (input.status_pelanggan === 'Aktif') {
        const conflict = rows.find(
          (r) =>
            r[0] &&
            r[0] !== id &&
            (r[8] || 'Aktif') === 'Aktif' &&
            normalizePort(r[2] || '').toLowerCase() === normalizedPort.toLowerCase()
        );
        if (conflict) {
          throw new SheetsApiError(
            `Nomor Port ${normalizedPort} sudah digunakan oleh pelanggan aktif "${conflict[1]}".`,
            409
          );
        }
      }

      const existing = rows[rowIndex];
      const tglPasang = input.tanggal_pemasangan
        ? normalizeDateDDMMYYYY(input.tanggal_pemasangan)
        : existing[7] || now.tanggal;

      const updatedValues = [
        id,
        input.nama_pelanggan,
        normalizedPort,
        input.alamat,
        input.nomor_whatsapp,
        input.paket_wifi,
        Math.round(input.biaya_bulanan),
        tglPasang,
        input.status_pelanggan,
        input.catatan,
        existing[10] || now.iso,
        now.iso,
        existing[12] || admin.nama_admin,
      ];

      await updateRowAt(spreadsheetId, 'PELANGGAN', rowIndex, updatedValues, sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Memperbarui data pelanggan',
        data_terkait: `${id} · ${input.nama_pelanggan} (Port ${normalizedPort})`,
      });
    });

    res.json({ message: 'Data pelanggan berhasil diperbarui.' });
  } catch (err) {
    handleError(res, err, 'Gagal memperbarui data pelanggan.');
  }
});

apiRouter.patch('/pelanggan/:id/status', requireSheetsAccess, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const { status_pelanggan } = z.object({ status_pelanggan: z.enum(['Aktif', 'Nonaktif']) }).parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;
    const now = getWibNow();

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'toggleCustomerStatus',
        { id_pelanggan: id, status_pelanggan },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({
        message:
          result?.message ||
          (status_pelanggan === 'Aktif'
            ? 'Pelanggan berhasil diaktifkan kembali.'
            : 'Pelanggan berhasil dinonaktifkan.'),
      });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken);
      const rowIndex = rows.findIndex((r) => r[0] === id);
      if (rowIndex === -1) {
        throw new SheetsApiError('Data pelanggan tidak ditemukan.', 404);
      }

      const existing = rows[rowIndex];
      const port = normalizePort(existing[2] || '');

      if (status_pelanggan === 'Aktif') {
        const conflict = rows.find(
          (r) =>
            r[0] &&
            r[0] !== id &&
            (r[8] || 'Aktif') === 'Aktif' &&
            normalizePort(r[2] || '').toLowerCase() === port.toLowerCase()
        );
        if (conflict) {
          throw new SheetsApiError(
            `Tidak dapat mengaktifkan kembali: Nomor Port ${port} sedang dipakai pelanggan aktif "${conflict[1]}".`,
            409
          );
        }
      }

      const nextRow = [...existing];
      while (nextRow.length < 13) nextRow.push('');
      nextRow[8] = status_pelanggan;
      nextRow[11] = now.iso;

      await updateRowAt(spreadsheetId, 'PELANGGAN', rowIndex, nextRow, sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: status_pelanggan === 'Aktif' ? 'Mengaktifkan pelanggan' : 'Menonaktifkan pelanggan',
        data_terkait: `${id} · ${existing[1]} (Port ${port})`,
      });
    });

    res.json({
      message:
        status_pelanggan === 'Aktif'
          ? 'Pelanggan berhasil diaktifkan kembali.'
          : 'Pelanggan berhasil dinonaktifkan.',
    });
  } catch (err) {
    handleError(res, err, 'Gagal mengubah status pelanggan.');
  }
});

apiRouter.delete('/pelanggan/:id', requireSheetsAccess, async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'deleteCustomer',
        { id_pelanggan: id },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({ message: result?.message || 'Pelanggan berhasil dihapus dari database.' });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const [custRows, payRows] = await Promise.all([
        readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken),
        readRawRows(spreadsheetId, 'PEMBAYARAN', sheetsToken),
      ]);

      const rowIndex = custRows.findIndex((r) => r[0] === id);
      if (rowIndex === -1) {
        throw new SheetsApiError('Data pelanggan tidak ditemukan.', 404);
      }

      const hasPayment = payRows.some((p) => p[1] === id);
      if (hasPayment) {
        throw new SheetsApiError(
          'Pelanggan ini memiliki riwayat pembayaran sehingga tidak dapat dihapus permanen. Gunakan fitur Nonaktifkan Pelanggan.',
          409
        );
      }

      const target = custRows[rowIndex];
      await deleteRowAt(spreadsheetId, 'PELANGGAN', rowIndex, sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Menghapus pelanggan (tanpa riwayat bayar)',
        data_terkait: `${id} · ${target[1]}`,
      });
    });

    res.json({ message: 'Pelanggan berhasil dihapus dari database.' });
  } catch (err) {
    handleError(res, err, 'Gagal menghapus pelanggan.');
  }
});

// ---------- PEMBAYARAN & KOREKSI ----------
const pembayaranSchema = z.object({
  id_pelanggan: z.string().trim().min(1, 'Pelanggan wajib dipilih.'),
  periode_bulan: z.coerce.number().int().min(1).max(12),
  periode_tahun: z.coerce.number().int().min(2020).max(2100),
  nominal_tagihan: z.coerce.number().min(1, 'Nominal tagihan harus lebih dari 0.').max(100000000),
  nominal_pembayaran: z.coerce.number().min(1, 'Nominal pembayaran harus lebih dari 0.').max(100000000),
  metode_pembayaran: z.enum(['Tunai', 'Transfer Bank', 'E-Wallet', 'Lainnya']),
  nama_penerima: z.string().trim().max(120).optional(),
  email_penerima: z.string().trim().max(160).optional(),
  catatan: z.string().trim().max(500).optional().default(''),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  confirmExtra: z.boolean().optional().default(false),
});

apiRouter.post('/pembayaran', requireSheetsAccess, async (req, res) => {
  try {
    pruneIdempotency();
    const input = pembayaranSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    const idemScope = authMode === 'apps_script' ? 'apps_script' : spreadsheetId;
    const idemKey = input.idempotencyKey ? `${idemScope}:${input.idempotencyKey}` : null;
    if (idemKey && idempotencyStore.has(idemKey)) {
      res.json(idempotencyStore.get(idemKey)!.payload);
      return;
    }

    if (authMode === 'apps_script') {
      let receiver = {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
      };
      const reqEmail = (input.email_penerima || '').toLowerCase().trim();
      const reqName = (input.nama_penerima || '').trim();
      if ((reqEmail && reqEmail !== admin.email_admin) || (reqName && reqName !== admin.nama_admin)) {
        const snapshot = await callAppsScript<AppsScriptReadAllResponse>('readAll');
        const matched = (snapshot.admin || []).find(
          (a) =>
            a.status_admin === 'Aktif' &&
            ((reqEmail && a.email_admin.toLowerCase() === reqEmail) ||
              (reqName && a.nama_admin.toLowerCase() === reqName.toLowerCase()))
        );
        if (!matched) {
          throw new SheetsApiError('Penerima/penagih yang dipilih bukan admin aktif yang terdaftar.', 400);
        }
        receiver = {
          email_admin: matched.email_admin,
          nama_admin: matched.nama_admin,
        };
      }

      const payload = await callAppsScript<{
        data: PembayaranRow;
        totalPaidPeriod: number;
        message: string;
      }>(
        'createPayment',
        {
          id_pelanggan: input.id_pelanggan,
          periode_bulan: input.periode_bulan,
          periode_tahun: input.periode_tahun,
          nominal_tagihan: Math.round(input.nominal_tagihan),
          nominal_pembayaran: Math.round(input.nominal_pembayaran),
          metode_pembayaran: input.metode_pembayaran,
          catatan: input.catatan,
          confirmExtra: input.confirmExtra,
        },
        receiver
      );
      if (idemKey) {
        idempotencyStore.set(idemKey, { createdAt: Date.now(), payload });
      }
      res.status(201).json(payload);
      return;
    }

    const result = await withSpreadsheetLock(spreadsheetId, async () => {
      if (idemKey && idempotencyStore.has(idemKey)) {
        return idempotencyStore.get(idemKey)!.payload;
      }

      const [custRows, payRows, adminRows] = await Promise.all([
        readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken),
        readRawRows(spreadsheetId, 'PEMBAYARAN', sheetsToken),
        readRawRows(spreadsheetId, 'ADMIN', sheetsToken),
      ]);

      let receiver = {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
      };
      const reqEmail = (input.email_penerima || '').toLowerCase().trim();
      const reqName = (input.nama_penerima || '').trim();
      if ((reqEmail && reqEmail !== admin.email_admin) || (reqName && reqName !== admin.nama_admin)) {
        const matched = adminRows.find(
          (r) =>
            (r[3] || 'Aktif') === 'Aktif' &&
            ((reqEmail && (r[2] || '').toLowerCase().trim() === reqEmail) ||
              (reqName && (r[1] || '').trim().toLowerCase() === reqName.toLowerCase()))
        );
        if (!matched) {
          throw new SheetsApiError('Penerima/penagih yang dipilih bukan admin aktif yang terdaftar.', 400);
        }
        receiver = {
          email_admin: (matched[2] || '').toLowerCase().trim(),
          nama_admin: (matched[1] || '').trim(),
        };
      }

      const customer = custRows.find((r) => r[0] === input.id_pelanggan);
      if (!customer) {
        throw new SheetsApiError('Data pelanggan tidak ditemukan.', 404);
      }

      const existingPaid = payRows
        .filter(
          (p) =>
            p[1] === input.id_pelanggan &&
            toNumber(p[4]) === input.periode_bulan &&
            toNumber(p[5]) === input.periode_tahun
        )
        .reduce((sum, p) => sum + toNumber(p[7]), 0);

      if (existingPaid >= input.nominal_tagihan && !input.confirmExtra) {
        throw new SheetsApiError(
          `Pelanggan "${customer[1]}" sudah LUNAS untuk periode ${formatPeriodLabel(input.periode_bulan, input.periode_tahun)}. Konfirmasi diperlukan untuk menerima pembayaran tambahan.`,
          409
        );
      }

      const now = getWibNow();
      const nextNum = extractMaxIdNumber(payRows.map((r) => r[0] || ''), 'TRX-') + 1;
      const id_transaksi = `TRX-${String(nextNum).padStart(6, '0')}`;

      const nama_pelanggan = customer[1] || '';
      const nomor_port = normalizePort(customer[2] || '');

      const rowValues = [
        id_transaksi,
        input.id_pelanggan,
        nama_pelanggan,
        nomor_port,
        input.periode_bulan,
        input.periode_tahun,
        Math.round(input.nominal_tagihan),
        Math.round(input.nominal_pembayaran),
        now.tanggal,
        now.waktu,
        input.metode_pembayaran,
        receiver.nama_admin,
        receiver.email_admin,
        input.catatan,
        now.iso,
      ];

      await appendRows(spreadsheetId, 'PEMBAYARAN', [rowValues], sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: receiver.email_admin,
        nama_admin: receiver.nama_admin,
        aktivitas: 'Mencatat pembayaran tagihan',
        data_terkait: `${id_transaksi} · ${nama_pelanggan} (${formatPeriodLabel(input.periode_bulan, input.periode_tahun)}) · Rp${Math.round(input.nominal_pembayaran).toLocaleString('id-ID')}`,
      });

      const created: PembayaranRow = {
        id_transaksi,
        id_pelanggan: input.id_pelanggan,
        nama_pelanggan,
        nomor_port,
        periode_bulan: input.periode_bulan,
        periode_tahun: input.periode_tahun,
        nominal_tagihan: Math.round(input.nominal_tagihan),
        nominal_pembayaran: Math.round(input.nominal_pembayaran),
        tanggal_pembayaran: now.tanggal,
        waktu_pembayaran: now.waktu,
        metode_pembayaran: input.metode_pembayaran,
        nama_penerima: receiver.nama_admin,
        email_penerima: receiver.email_admin,
        catatan: input.catatan,
        created_at: now.iso,
      };

      const payload = {
        data: created,
        totalPaidPeriod: existingPaid + Math.round(input.nominal_pembayaran),
        message: 'Pembayaran berhasil disimpan.',
      };

      if (idemKey) {
        idempotencyStore.set(idemKey, { createdAt: Date.now(), payload });
      }
      return payload;
    });

    res.status(201).json(result);
  } catch (err) {
    handleError(res, err, 'Gagal menyimpan pembayaran.');
  }
});

const batchPembayaranSchema = z.object({
  id_pelanggan: z.string().trim().min(1, 'Pelanggan wajib dipilih.'),
  periods: z
    .array(
      z.object({
        periode_bulan: z.coerce.number().int().min(1).max(12),
        periode_tahun: z.coerce.number().int().min(2020).max(2100),
        nominal_pembayaran: z.coerce.number().min(1, 'Nominal pembayaran harus lebih dari 0.').max(100000000),
      })
    )
    .min(1, 'Pilih minimal 1 periode bulan.')
    .max(24, 'Maksimal 24 bulan dalam sekali pembayaran rentang.'),
  nominal_tagihan: z.coerce.number().min(1, 'Nominal tagihan harus lebih dari 0.').max(100000000),
  metode_pembayaran: z.enum(['Tunai', 'Transfer Bank', 'E-Wallet', 'Lainnya']),
  nama_penerima: z.string().trim().max(120).optional(),
  email_penerima: z.string().trim().max(160).optional(),
  catatan: z.string().trim().max(500).optional().default(''),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  skipAlreadyPaid: z.boolean().optional().default(true),
  confirmExtra: z.boolean().optional().default(false),
});

apiRouter.post('/pembayaran/batch', requireSheetsAccess, async (req, res) => {
  try {
    pruneIdempotency();
    const input = batchPembayaranSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    const idemScope = authMode === 'apps_script' ? 'apps_script' : spreadsheetId;
    const idemKey = input.idempotencyKey ? `${idemScope}:batch:${input.idempotencyKey}` : null;
    if (idemKey && idempotencyStore.has(idemKey)) {
      res.json(idempotencyStore.get(idemKey)!.payload);
      return;
    }

    // Deduplicate periods keeping chronological order
    const seenPeriods = new Set<string>();
    const uniquePeriods = input.periods
      .filter((p) => {
        const k = `${p.periode_tahun}-${p.periode_bulan}`;
        if (seenPeriods.has(k)) return false;
        seenPeriods.add(k);
        return true;
      })
      .sort((a, b) => a.periode_tahun * 12 + a.periode_bulan - (b.periode_tahun * 12 + b.periode_bulan));

    const firstP = uniquePeriods[0];
    const lastP = uniquePeriods[uniquePeriods.length - 1];
    const rangeTag =
      uniquePeriods.length > 1
        ? `[Rentang ${formatPeriodLabel(firstP.periode_bulan, firstP.periode_tahun)} s.d. ${formatPeriodLabel(lastP.periode_bulan, lastP.periode_tahun)}]`
        : '';
    const finalNote = [input.catatan, rangeTag].filter(Boolean).join(' ').trim();

    if (authMode === 'apps_script') {
      const snapshot = await callAppsScript<AppsScriptReadAllResponse>('readAll');
      const customer = (snapshot.pelanggan || []).find((c) => c.id_pelanggan === input.id_pelanggan);
      if (!customer) {
        throw new SheetsApiError('Data pelanggan tidak ditemukan.', 404);
      }

      let receiver = {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
      };
      const reqEmail = (input.email_penerima || '').toLowerCase().trim();
      const reqName = (input.nama_penerima || '').trim();
      if ((reqEmail && reqEmail !== admin.email_admin) || (reqName && reqName !== admin.nama_admin)) {
        const matched = (snapshot.admin || []).find(
          (a) =>
            a.status_admin === 'Aktif' &&
            ((reqEmail && a.email_admin.toLowerCase() === reqEmail) ||
              (reqName && a.nama_admin.toLowerCase() === reqName.toLowerCase()))
        );
        if (!matched) {
          throw new SheetsApiError('Penerima/penagih yang dipilih bukan admin aktif yang terdaftar.', 400);
        }
        receiver = {
          email_admin: matched.email_admin,
          nama_admin: matched.nama_admin,
        };
      }

      const existingPayments = snapshot.pembayaran || [];
      const createdList: PembayaranRow[] = [];
      const skippedPeriods: Array<{ periode_bulan: number; periode_tahun: number }> = [];

      for (const period of uniquePeriods) {
        const alreadyPaid = existingPayments
          .filter(
            (p) =>
              String(p.id_pelanggan).trim() === input.id_pelanggan &&
              Number(p.periode_bulan) === period.periode_bulan &&
              Number(p.periode_tahun) === period.periode_tahun
          )
          .reduce((sum, p) => sum + (Number(p.nominal_pembayaran) || 0), 0);

        if (alreadyPaid >= input.nominal_tagihan && input.skipAlreadyPaid && !input.confirmExtra) {
          skippedPeriods.push({
            periode_bulan: period.periode_bulan,
            periode_tahun: period.periode_tahun,
          });
          continue;
        }

        const singleRes = await callAppsScript<{
          data: PembayaranRow;
          totalPaidPeriod: number;
          message: string;
        }>(
          'createPayment',
          {
            id_pelanggan: input.id_pelanggan,
            periode_bulan: period.periode_bulan,
            periode_tahun: period.periode_tahun,
            nominal_tagihan: Math.round(input.nominal_tagihan),
            nominal_pembayaran: Math.round(period.nominal_pembayaran),
            metode_pembayaran: input.metode_pembayaran,
            catatan: finalNote,
            confirmExtra: input.confirmExtra,
          },
          receiver
        );
        createdList.push(singleRes.data);
      }

      if (createdList.length === 0) {
        throw new SheetsApiError(
          'Semua bulan pada rentang tersebut sudah berstatus LUNAS. Tidak ada transaksi baru yang ditambahkan.',
          409
        );
      }

      const payload = {
        data: createdList,
        skippedPeriods,
        message:
          skippedPeriods.length > 0
            ? `${createdList.length} periode berhasil dibayar (${skippedPeriods.length} bulan yang sudah lunas dilewati).`
            : `${createdList.length} periode pembayaran berhasil disimpan sekaligus.`,
      };
      if (idemKey) {
        idempotencyStore.set(idemKey, { createdAt: Date.now(), payload });
      }
      res.status(201).json(payload);
      return;
    }

    const result = await withSpreadsheetLock(spreadsheetId, async () => {
      if (idemKey && idempotencyStore.has(idemKey)) {
        return idempotencyStore.get(idemKey)!.payload;
      }

      const [custRows, payRows, adminRows] = await Promise.all([
        readRawRows(spreadsheetId, 'PELANGGAN', sheetsToken),
        readRawRows(spreadsheetId, 'PEMBAYARAN', sheetsToken),
        readRawRows(spreadsheetId, 'ADMIN', sheetsToken),
      ]);

      const customer = custRows.find((r) => r[0] === input.id_pelanggan);
      if (!customer) {
        throw new SheetsApiError('Data pelanggan tidak ditemukan.', 404);
      }

      let receiver = {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
      };
      const reqEmail = (input.email_penerima || '').toLowerCase().trim();
      const reqName = (input.nama_penerima || '').trim();
      if ((reqEmail && reqEmail !== admin.email_admin) || (reqName && reqName !== admin.nama_admin)) {
        const matched = adminRows.find(
          (r) =>
            (r[3] || 'Aktif') === 'Aktif' &&
            ((reqEmail && (r[2] || '').toLowerCase().trim() === reqEmail) ||
              (reqName && (r[1] || '').trim().toLowerCase() === reqName.toLowerCase()))
        );
        if (!matched) {
          throw new SheetsApiError('Penerima/penagih yang dipilih bukan admin aktif yang terdaftar.', 400);
        }
        receiver = {
          email_admin: (matched[2] || '').toLowerCase().trim(),
          nama_admin: (matched[1] || '').trim(),
        };
      }

      const now = getWibNow();
      let nextNum = extractMaxIdNumber(payRows.map((r) => r[0] || ''), 'TRX-');
      const nama_pelanggan = customer[1] || '';
      const nomor_port = normalizePort(customer[2] || '');

      const rowsToAppend: Array<Array<string | number>> = [];
      const createdList: PembayaranRow[] = [];
      const skippedPeriods: Array<{ periode_bulan: number; periode_tahun: number }> = [];

      for (const period of uniquePeriods) {
        const alreadyPaid = payRows
          .filter(
            (p) =>
              p[1] === input.id_pelanggan &&
              toNumber(p[4]) === period.periode_bulan &&
              toNumber(p[5]) === period.periode_tahun
          )
          .reduce((sum, p) => sum + toNumber(p[7]), 0);

        if (alreadyPaid >= input.nominal_tagihan && input.skipAlreadyPaid && !input.confirmExtra) {
          skippedPeriods.push({
            periode_bulan: period.periode_bulan,
            periode_tahun: period.periode_tahun,
          });
          continue;
        }

        nextNum += 1;
        const id_transaksi = `TRX-${String(nextNum).padStart(6, '0')}`;
        const nomTag = Math.round(input.nominal_tagihan);
        const nomPay = Math.round(period.nominal_pembayaran);

        rowsToAppend.push([
          id_transaksi,
          input.id_pelanggan,
          nama_pelanggan,
          nomor_port,
          period.periode_bulan,
          period.periode_tahun,
          nomTag,
          nomPay,
          now.tanggal,
          now.waktu,
          input.metode_pembayaran,
          receiver.nama_admin,
          receiver.email_admin,
          finalNote,
          now.iso,
        ]);

        createdList.push({
          id_transaksi,
          id_pelanggan: input.id_pelanggan,
          nama_pelanggan,
          nomor_port,
          periode_bulan: period.periode_bulan,
          periode_tahun: period.periode_tahun,
          nominal_tagihan: nomTag,
          nominal_pembayaran: nomPay,
          tanggal_pembayaran: now.tanggal,
          waktu_pembayaran: now.waktu,
          metode_pembayaran: input.metode_pembayaran,
          nama_penerima: receiver.nama_admin,
          email_penerima: receiver.email_admin,
          catatan: finalNote,
          created_at: now.iso,
        });
      }

      if (createdList.length === 0) {
        throw new SheetsApiError(
          'Semua bulan pada rentang tersebut sudah berstatus LUNAS. Tidak ada transaksi baru yang ditambahkan.',
          409
        );
      }

      await appendRows(spreadsheetId, 'PEMBAYARAN', rowsToAppend, sheetsToken);
      const totalAll = createdList.reduce((s, t) => s + t.nominal_pembayaran, 0);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: receiver.email_admin,
        nama_admin: receiver.nama_admin,
        aktivitas: `Mencatat pembayaran rentang (${createdList.length} bulan)`,
        data_terkait: `${createdList[0].id_transaksi}..${createdList[createdList.length - 1].id_transaksi} · ${nama_pelanggan} ${rangeTag} · Rp${totalAll.toLocaleString('id-ID')}`,
      });

      const payload = {
        data: createdList,
        skippedPeriods,
        message:
          skippedPeriods.length > 0
            ? `${createdList.length} periode berhasil dibayar (${skippedPeriods.length} bulan yang sudah lunas dilewati).`
            : `${createdList.length} periode pembayaran berhasil disimpan sekaligus.`,
      };
      if (idemKey) {
        idempotencyStore.set(idemKey, { createdAt: Date.now(), payload });
      }
      return payload;
    });

    res.status(201).json(result);
  } catch (err) {
    handleError(res, err, 'Gagal menyimpan pembayaran rentang.');
  }
});

const koreksiSchema = z.object({
  nominal_pembayaran: z.coerce.number().min(0, 'Nominal tidak boleh negatif.').max(100000000),
  metode_pembayaran: z.enum(['Tunai', 'Transfer Bank', 'E-Wallet', 'Lainnya']),
  catatan: z.string().trim().max(500).optional().default(''),
  alasan_koreksi: z.string().trim().min(5, 'Alasan koreksi wajib diisi (minimal 5 karakter).').max(300),
});

apiRouter.put('/pembayaran/:id/koreksi', requireSheetsAccess, async (req, res) => {
  try {
    const idTransaksi = String(req.params.id || '').trim();
    const input = koreksiSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;
    const now = getWibNow();

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'correctPayment',
        {
          id_transaksi: idTransaksi,
          nominal_pembayaran: Math.round(input.nominal_pembayaran),
          metode_pembayaran: input.metode_pembayaran,
          catatan: input.catatan,
          alasan_koreksi: input.alasan_koreksi,
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({
        message: result?.message || 'Koreksi transaksi berhasil disimpan dan tercatat dalam log aktivitas.',
      });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'PEMBAYARAN', sheetsToken);
      const rowIndex = rows.findIndex((r) => r[0] === idTransaksi);
      if (rowIndex === -1) {
        throw new SheetsApiError('Transaksi tidak ditemukan.', 404);
      }

      const old: Array<string | number> = [...rows[rowIndex]];
      while (old.length < 15) old.push('');
      const oldNominal = toNumber(old[7]);
      const oldMethod = old[10];

      const koreksiNote = `[Koreksi ${now.tanggal} oleh ${admin.nama_admin}: ${input.alasan_koreksi}]`;
      const combinedNote = input.catatan ? `${input.catatan} ${koreksiNote}` : koreksiNote;

      old[7] = Math.round(input.nominal_pembayaran);
      old[10] = input.metode_pembayaran;
      old[13] = combinedNote;

      await updateRowAt(spreadsheetId, 'PEMBAYARAN', rowIndex, old, sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Koreksi transaksi pembayaran',
        data_terkait: `${idTransaksi} · ${old[2]} | Rp${oldNominal.toLocaleString('id-ID')} (${oldMethod}) -> Rp${Math.round(input.nominal_pembayaran).toLocaleString('id-ID')} (${input.metode_pembayaran}) | Alasan: ${input.alasan_koreksi}`,
      });
    });

    res.json({ message: 'Koreksi transaksi berhasil disimpan dan tercatat dalam log aktivitas.' });
  } catch (err) {
    handleError(res, err, 'Gagal mengoreksi transaksi pembayaran.');
  }
});

// ---------- MANAJEMEN ADMIN ----------
const createAdminSchema = z.object({
  nama_admin: z.string().trim().min(2, 'Nama admin wajib diisi.').max(100),
  email_admin: z.string().trim().toLowerCase().email('Format email Google tidak valid.'),
  status_admin: z.enum(['Aktif', 'Nonaktif']).optional().default('Aktif'),
});

apiRouter.post('/admin', requireSheetsAccess, async (req, res) => {
  try {
    const input = createAdminSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;
    const now = getWibNow();

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'createAdmin',
        {
          nama_admin: input.nama_admin,
          email_admin: input.email_admin,
          status_admin: input.status_admin,
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.status(201).json({ message: result?.message || `Admin ${input.nama_admin} berhasil ditambahkan.` });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'ADMIN', sheetsToken);
      const duplicate = rows.find((r) => (r[2] || '').toLowerCase().trim() === input.email_admin);
      if (duplicate) {
        throw new SheetsApiError(`Email ${input.email_admin} sudah terdaftar sebagai admin.`, 409);
      }

      const nextNum = extractMaxIdNumber(rows.map((r) => r[0] || ''), 'ADM-') + 1;
      const id_admin = `ADM-${String(nextNum).padStart(3, '0')}`;

      await appendRows(
        spreadsheetId,
        'ADMIN',
        [[id_admin, input.nama_admin, input.email_admin, input.status_admin, now.iso, admin.nama_admin]],
        sheetsToken
      );
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Menambahkan admin baru',
        data_terkait: `${id_admin} · ${input.nama_admin} (${input.email_admin})`,
      });
    });

    res.status(201).json({ message: `Admin ${input.nama_admin} berhasil ditambahkan.` });
  } catch (err) {
    handleError(res, err, 'Gagal menambahkan admin baru.');
  }
});

apiRouter.patch('/admin/:id/status', requireSheetsAccess, async (req, res) => {
  try {
    const idAdmin = String(req.params.id || '').trim();
    const { status_admin } = z.object({ status_admin: z.enum(['Aktif', 'Nonaktif']) }).parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'toggleAdminStatus',
        { id_admin: idAdmin, status_admin },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({
        message:
          result?.message ||
          (status_admin === 'Aktif' ? 'Status admin diaktifkan kembali.' : 'Admin berhasil dinonaktifkan.'),
      });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'ADMIN', sheetsToken);
      const rowIndex = rows.findIndex((r) => r[0] === idAdmin);
      if (rowIndex === -1) {
        throw new SheetsApiError('Data admin tidak ditemukan.', 404);
      }

      const activeAdmins = rows.filter((r) => (r[3] || 'Aktif') === 'Aktif');
      const target = [...rows[rowIndex]];
      while (target.length < 6) target.push('');

      if (status_admin === 'Nonaktif' && target[3] === 'Aktif' && activeAdmins.length <= 1) {
        throw new SheetsApiError(
          'Admin terakhir yang aktif tidak dapat dinonaktifkan agar akses sistem tidak hilang.',
          409
        );
      }

      target[3] = status_admin;
      await updateRowAt(spreadsheetId, 'ADMIN', rowIndex, target, sheetsToken);
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: status_admin === 'Aktif' ? 'Mengaktifkan admin' : 'Menonaktifkan admin',
        data_terkait: `${idAdmin} · ${target[1]} (${target[2]})`,
      });
    });

    res.json({
      message:
        status_admin === 'Aktif' ? 'Status admin diaktifkan kembali.' : 'Admin berhasil dinonaktifkan.',
    });
  } catch (err) {
    handleError(res, err, 'Gagal memperbarui status admin.');
  }
});

// ---------- PAKET WIFI CRUD ----------
const paketSchema = z.object({
  nama_paket: z.string().trim().min(2, 'Nama paket wajib diisi.').max(100),
  kecepatan: z.string().trim().min(1, 'Kecepatan wajib diisi.').max(50),
  harga_bulanan: z.coerce.number().min(0, 'Harga tidak boleh negatif.').max(100000000),
  status_paket: z.enum(['Aktif', 'Nonaktif']).optional().default('Aktif'),
});

apiRouter.post('/paket', requireSheetsAccess, async (req, res) => {
  try {
    const input = paketSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'createPaket',
        {
          nama_paket: input.nama_paket,
          kecepatan: input.kecepatan,
          harga_bulanan: Math.round(input.harga_bulanan),
          status_paket: input.status_paket,
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.status(201).json({ message: result?.message || 'Paket WiFi berhasil ditambahkan.' });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'PAKET_WIFI', sheetsToken);
      const nextNum = extractMaxIdNumber(rows.map((r) => r[0] || ''), 'PKT-') + 1;
      const id_paket = `PKT-${String(nextNum).padStart(3, '0')}`;
      await appendRows(
        spreadsheetId,
        'PAKET_WIFI',
        [[id_paket, input.nama_paket, input.kecepatan, Math.round(input.harga_bulanan), input.status_paket]],
        sheetsToken
      );
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Menambahkan paket WiFi',
        data_terkait: `${id_paket} · ${input.nama_paket} (${input.kecepatan})`,
      });
    });

    res.status(201).json({ message: 'Paket WiFi berhasil ditambahkan.' });
  } catch (err) {
    handleError(res, err, 'Gagal menambahkan paket WiFi.');
  }
});

apiRouter.put('/paket/:id', requireSheetsAccess, async (req, res) => {
  try {
    const idPaket = String(req.params.id || '').trim();
    const input = paketSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'updatePaket',
        {
          id_paket: idPaket,
          nama_paket: input.nama_paket,
          kecepatan: input.kecepatan,
          harga_bulanan: Math.round(input.harga_bulanan),
          status_paket: input.status_paket,
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({ message: result?.message || 'Paket WiFi berhasil diperbarui.' });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      const rows = await readRawRows(spreadsheetId, 'PAKET_WIFI', sheetsToken);
      const rowIndex = rows.findIndex((r) => r[0] === idPaket);
      if (rowIndex === -1) {
        throw new SheetsApiError('Paket WiFi tidak ditemukan.', 404);
      }

      await updateRowAt(
        spreadsheetId,
        'PAKET_WIFI',
        rowIndex,
        [idPaket, input.nama_paket, input.kecepatan, Math.round(input.harga_bulanan), input.status_paket],
        sheetsToken
      );
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Memperbarui paket WiFi',
        data_terkait: `${idPaket} · ${input.nama_paket} (Rp${Math.round(input.harga_bulanan).toLocaleString('id-ID')})`,
      });
    });

    res.json({ message: 'Paket WiFi berhasil diperbarui.' });
  } catch (err) {
    handleError(res, err, 'Gagal memperbarui paket WiFi.');
  }
});

// ---------- PENGATURAN ----------
const settingsSchema = z.object({
  nama_usaha: z.string().trim().min(1, 'Nama usaha wajib diisi.').max(120),
  subjudul_aplikasi: z.string().trim().max(150).optional().default('Sistem Manajemen Pelanggan WiFi'),
  nomor_whatsapp: z.string().trim().max(30).optional().default(''),
  alamat_usaha: z.string().trim().max(250).optional().default(''),
  catatan_kuitansi: z.string().trim().max(300).optional().default('Terima kasih telah menggunakan layanan Gangsar NET.'),
  logo_url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .default('')
    .refine(
      (val) => !val || /^https?:\/\//i.test(val) || val.startsWith('/'),
      'URL logo harus menggunakan http://, https://, atau path relatif.'
    ),
});

apiRouter.put('/pengaturan', requireSheetsAccess, async (req, res) => {
  try {
    const input = settingsSchema.parse(req.body);
    const { spreadsheetId, sheetsToken, admin, authMode } = req.auth!;

    if (authMode === 'apps_script') {
      const result = await callAppsScript<{ message: string }>(
        'upsertSettings',
        {
          updates: {
            nama_usaha: input.nama_usaha,
            subjudul_aplikasi: input.subjudul_aplikasi,
            nomor_whatsapp: input.nomor_whatsapp,
            alamat_usaha: input.alamat_usaha,
            catatan_kuitansi: input.catatan_kuitansi,
            logo_url: input.logo_url,
          },
          log: {
            aktivitas: 'Memperbarui pengaturan usaha',
            data_terkait: input.nama_usaha,
          },
        },
        { email_admin: admin.email_admin, nama_admin: admin.nama_admin }
      );
      res.json({ message: result?.message || 'Pengaturan usaha berhasil disimpan.' });
      return;
    }

    await withSpreadsheetLock(spreadsheetId, async () => {
      await upsertSettings(spreadsheetId, sheetsToken, {
        nama_usaha: input.nama_usaha,
        subjudul_aplikasi: input.subjudul_aplikasi,
        nomor_whatsapp: input.nomor_whatsapp,
        alamat_usaha: input.alamat_usaha,
        catatan_kuitansi: input.catatan_kuitansi,
        logo_url: input.logo_url,
      });
      await appendLog(spreadsheetId, sheetsToken, {
        email_admin: admin.email_admin,
        nama_admin: admin.nama_admin,
        aktivitas: 'Memperbarui pengaturan usaha',
        data_terkait: input.nama_usaha,
      });
    });

    res.json({ message: 'Pengaturan usaha berhasil disimpan.' });
  } catch (err) {
    handleError(res, err, 'Gagal menyimpan pengaturan usaha.');
  }
});

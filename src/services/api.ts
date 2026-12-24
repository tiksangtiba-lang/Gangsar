import type {
  AppSnapshot,
  BootstrapResponse,
  CustomerStatus,
  AdminStatus,
  PaketWifi,
  PaymentMethod,
  Pembayaran,
  Pengaturan,
} from '../types';

export class ApiError extends Error {
  status: number;
  sheetsNotConfigured?: boolean;
  missingEnvVars?: string[];
  needsPasswordSetup?: boolean;

  constructor(
    message: string,
    status: number,
    extra?: {
      sheetsNotConfigured?: boolean;
      missingEnvVars?: string[];
      needsPasswordSetup?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.sheetsNotConfigured = extra?.sheetsNotConfigured;
    this.missingEnvVars = extra?.missingEnvVars;
    this.needsPasswordSetup = extra?.needsPasswordSetup;
  }
}

async function request<T>(
  path: string,
  sessionToken: string | null,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  let res: Response;
  try {
    res = await fetch(path, { ...options, headers });
  } catch {
    throw new ApiError('Tidak dapat menghubungi server Gangsar NET. Periksa koneksi internet Anda.', 0);
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new ApiError('Respons server tidak dapat dibaca. Silakan coba lagi.', res.status);
  }

  if (!res.ok) {
    throw new ApiError(
      String(json.error || 'Terjadi kesalahan saat memproses permintaan.'),
      res.status,
      {
        sheetsNotConfigured: Boolean(json.sheetsNotConfigured),
        missingEnvVars: Array.isArray(json.missingEnvVars)
          ? (json.missingEnvVars as string[])
          : undefined,
        needsPasswordSetup: Boolean(json.needsPasswordSetup),
      }
    );
  }

  return json as T;
}

export interface AuthStatusResponse {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unset';
  sheetsConfigured: boolean;
  connectionMode?: 'apps_script' | 'service_account' | 'none';
}

export interface LoginResponse {
  token: string;
  expiresAt: number;
  adminName: string;
  sheetsConfigured: boolean;
  connectionMode?: 'apps_script' | 'service_account' | 'none';
  passwordMode?: 'env' | 'claimed' | 'unset';
  message: string;
}

export interface TestAppsScriptResponse {
  ok: boolean;
  title: string;
  spreadsheetId: string;
  spreadsheetUrl: string;
  message: string;
}

export const api = {
  // Password-only auth endpoints
  authStatus: () => request<AuthStatusResponse>('/api/auth/status', null),

  setupPassword: (password: string) =>
    request<LoginResponse>('/api/auth/setup-password', null, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  loginWithPassword: (password: string) =>
    request<LoginResponse>('/api/auth/login', null, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  changePassword: (sessionToken: string, currentPassword: string, newPassword: string) =>
    request<{ message: string }>('/api/auth/change-password', sessionToken, {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  logout: (sessionToken: string) =>
    request<{ ok: boolean }>('/api/auth/logout', sessionToken, { method: 'POST' }),

  // Database status & snapshot
  bootstrap: (sessionToken: string) => request<BootstrapResponse>('/api/bootstrap', sessionToken),

  fetchAllData: (sessionToken: string) => request<AppSnapshot>('/api/data', sessionToken),

  seedDemoData: (sessionToken: string) =>
    request<{ message: string }>('/api/setup/demo-data', sessionToken, { method: 'POST' }),

  testAppsScript: (sessionToken: string, url: string) =>
    request<TestAppsScriptResponse>('/api/setup/test-apps-script', sessionToken, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  createCustomer: (
    sessionToken: string,
    payload: {
      nama_pelanggan: string;
      nomor_port: string;
      alamat: string;
      nomor_whatsapp: string;
      paket_wifi: string;
      biaya_bulanan: number;
      tanggal_pemasangan: string;
      status_pelanggan: CustomerStatus;
      catatan: string;
    }
  ) =>
    request<{ message: string }>('/api/pelanggan', sessionToken, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCustomer: (
    sessionToken: string,
    id: string,
    payload: {
      nama_pelanggan: string;
      nomor_port: string;
      alamat: string;
      nomor_whatsapp: string;
      paket_wifi: string;
      biaya_bulanan: number;
      tanggal_pemasangan: string;
      status_pelanggan: CustomerStatus;
      catatan: string;
    }
  ) =>
    request<{ message: string }>(`/api/pelanggan/${encodeURIComponent(id)}`, sessionToken, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  updateCustomerStatus: (sessionToken: string, id: string, status_pelanggan: CustomerStatus) =>
    request<{ message: string }>(`/api/pelanggan/${encodeURIComponent(id)}/status`, sessionToken, {
      method: 'PATCH',
      body: JSON.stringify({ status_pelanggan }),
    }),

  deleteCustomer: (sessionToken: string, id: string) =>
    request<{ message: string }>(`/api/pelanggan/${encodeURIComponent(id)}`, sessionToken, {
      method: 'DELETE',
    }),

  createPayment: (
    sessionToken: string,
    payload: {
      id_pelanggan: string;
      periode_bulan: number;
      periode_tahun: number;
      nominal_tagihan: number;
      nominal_pembayaran: number;
      metode_pembayaran: PaymentMethod;
      nama_penerima?: string;
      email_penerima?: string;
      catatan: string;
      idempotencyKey: string;
      confirmExtra?: boolean;
    }
  ) =>
    request<{ data: Pembayaran; totalPaidPeriod: number; message: string }>(
      '/api/pembayaran',
      sessionToken,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  createBatchPayment: (
    sessionToken: string,
    payload: {
      id_pelanggan: string;
      periods: Array<{
        periode_bulan: number;
        periode_tahun: number;
        nominal_pembayaran: number;
      }>;
      nominal_tagihan: number;
      metode_pembayaran: PaymentMethod;
      nama_penerima?: string;
      email_penerima?: string;
      catatan: string;
      idempotencyKey: string;
      skipAlreadyPaid?: boolean;
      confirmExtra?: boolean;
    }
  ) =>
    request<{
      data: Pembayaran[];
      skippedPeriods: Array<{ periode_bulan: number; periode_tahun: number }>;
      message: string;
    }>('/api/pembayaran/batch', sessionToken, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  correctPayment: (
    sessionToken: string,
    idTransaksi: string,
    payload: {
      nominal_pembayaran: number;
      metode_pembayaran: PaymentMethod;
      catatan: string;
      alasan_koreksi: string;
    }
  ) =>
    request<{ message: string }>(
      `/api/pembayaran/${encodeURIComponent(idTransaksi)}/koreksi`,
      sessionToken,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),

  createAdmin: (
    sessionToken: string,
    payload: { nama_admin: string; email_admin: string; status_admin: AdminStatus }
  ) =>
    request<{ message: string }>('/api/admin', sessionToken, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdminStatus: (sessionToken: string, idAdmin: string, status_admin: AdminStatus) =>
    request<{ message: string }>(`/api/admin/${encodeURIComponent(idAdmin)}/status`, sessionToken, {
      method: 'PATCH',
      body: JSON.stringify({ status_admin }),
    }),

  createPaket: (sessionToken: string, payload: Omit<PaketWifi, 'id_paket'>) =>
    request<{ message: string }>('/api/paket', sessionToken, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePaket: (sessionToken: string, idPaket: string, payload: Omit<PaketWifi, 'id_paket'>) =>
    request<{ message: string }>(`/api/paket/${encodeURIComponent(idPaket)}`, sessionToken, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  updateSettings: (sessionToken: string, payload: Omit<Pengaturan, 'spreadsheet_id'>) =>
    request<{ message: string }>('/api/pengaturan', sessionToken, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};

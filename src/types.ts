export type CustomerStatus = 'Aktif' | 'Nonaktif';
export type PaymentStatus = 'Lunas' | 'Belum Bayar' | 'Sebagian' | 'Nonaktif';
export type AdminStatus = 'Aktif' | 'Nonaktif';
export type PackageStatus = 'Aktif' | 'Nonaktif';
export type PaymentMethod = 'Tunai' | 'Transfer Bank' | 'E-Wallet' | 'Lainnya';

export type ActivePage =
  | 'dashboard'
  | 'pelanggan'
  | 'pembayaran'
  | 'riwayat'
  | 'belum-bayar'
  | 'laporan'
  | 'admin'
  | 'pengaturan';

export interface Pelanggan {
  id_pelanggan: string;
  nama_pelanggan: string;
  nomor_port: string;
  alamat: string;
  nomor_whatsapp: string;
  paket_wifi: string;
  biaya_bulanan: number;
  tanggal_pemasangan: string;
  status_pelanggan: CustomerStatus;
  catatan: string;
  created_at: string;
  updated_at: string;
  created_by: string;
}

export interface Pembayaran {
  id_transaksi: string;
  id_pelanggan: string;
  nama_pelanggan: string;
  nomor_port: string;
  periode_bulan: number;
  periode_tahun: number;
  nominal_tagihan: number;
  nominal_pembayaran: number;
  tanggal_pembayaran: string;
  waktu_pembayaran: string;
  metode_pembayaran: PaymentMethod;
  nama_penerima: string;
  email_penerima: string;
  catatan: string;
  created_at: string;
}

export interface AdminUser {
  id_admin: string;
  nama_admin: string;
  email_admin: string;
  status_admin: AdminStatus;
  tanggal_terdaftar: string;
  ditambahkan_oleh: string;
}

export interface PaketWifi {
  id_paket: string;
  nama_paket: string;
  kecepatan: string;
  harga_bulanan: number;
  status_paket: PackageStatus;
}

export interface LogAktivitas {
  id_log: string;
  email_admin: string;
  nama_admin: string;
  aktivitas: string;
  data_terkait: string;
  waktu_aktivitas: string;
}

export interface Pengaturan {
  nama_usaha: string;
  subjudul_aplikasi: string;
  nomor_whatsapp: string;
  alamat_usaha: string;
  catatan_kuitansi: string;
  logo_url: string;
  spreadsheet_id?: string;
}

export interface ServerTimeWib {
  tanggal: string;
  waktu: string;
  iso: string;
  bulan: number;
  tahun: number;
  hari: number;
  formattedLong: string;
}

export interface AuthUserProfile {
  email: string;
  name: string;
  picture?: string;
}

export interface AppSnapshot {
  pelanggan: Pelanggan[];
  pembayaran: Pembayaran[];
  admin: AdminUser[];
  paket: PaketWifi[];
  logs: LogAktivitas[];
  pengaturan: Pengaturan;
  currentAdmin: AdminUser;
  currentUser: AuthUserProfile;
  sheetsConfigured: boolean;
  connectionMode?: 'apps_script' | 'service_account' | 'none';
  missingEnvVars?: string[];
  spreadsheetId: string;
  spreadsheetUrl: string;
  serverTimeWib: ServerTimeWib;
}

export interface BootstrapResponse {
  connected: boolean;
  sheetsConfigured?: boolean;
  connectionMode?: 'apps_script' | 'service_account' | 'none';
  missingEnvVars?: string[];
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  spreadsheetTitle?: string;
  serverTimeWib?: string;
  error?: string;
}

export interface CustomerPeriodSummary {
  customer: Pelanggan;
  status: PaymentStatus;
  totalTagihan: number;
  totalDibayar: number;
  sisaTagihan: number;
  penerimaTerakhir: string;
  transaksiPeriode: Pembayaran[];
}

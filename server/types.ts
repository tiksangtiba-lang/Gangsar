export type CustomerStatus = 'Aktif' | 'Nonaktif';
export type PaymentStatus = 'Lunas' | 'Belum Bayar' | 'Sebagian' | 'Nonaktif';
export type AdminStatus = 'Aktif' | 'Nonaktif';
export type PackageStatus = 'Aktif' | 'Nonaktif';
export type PaymentMethod = 'Tunai' | 'Transfer Bank' | 'E-Wallet' | 'Lainnya';

export interface PelangganRow {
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

export interface PembayaranRow {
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

export interface AdminRow {
  id_admin: string;
  nama_admin: string;
  email_admin: string;
  status_admin: AdminStatus;
  tanggal_terdaftar: string;
  ditambahkan_oleh: string;
}

export interface PaketWifiRow {
  id_paket: string;
  nama_paket: string;
  kecepatan: string;
  harga_bulanan: number;
  status_paket: PackageStatus;
}

export interface LogAktivitasRow {
  id_log: string;
  email_admin: string;
  nama_admin: string;
  aktivitas: string;
  data_terkait: string;
  waktu_aktivitas: string;
}

export interface PengaturanMap {
  nama_usaha: string;
  nomor_whatsapp: string;
  alamat_usaha: string;
  catatan_kuitansi: string;
  subjudul_aplikasi: string;
  logo_url: string;
  spreadsheet_id?: string;
}

export interface VerifiedUser {
  email: string;
  name: string;
  picture?: string;
  googleAccessToken?: string;
}

export interface AuthContext {
  user: VerifiedUser;
  admin: AdminRow;
  spreadsheetId: string;
  sheetsToken: string;
  authMode: 'apps_script' | 'service_account';
}

export interface AllSheetsData {
  pelanggan: PelangganRow[];
  pembayaran: PembayaranRow[];
  admin: AdminRow[];
  paket: PaketWifiRow[];
  logs: LogAktivitasRow[];
  pengaturan: PengaturanMap;
}

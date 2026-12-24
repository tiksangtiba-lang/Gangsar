# GANGSAR NET — Sistem Manajemen Pelanggan WiFi

Aplikasi web full-stack modern untuk mengelola pelanggan WiFi, penagihan bulanan, riwayat pembayaran, laporan keuangan, bukti pembayaran (kuitansi), dan manajemen admin menggunakan **Google Spreadsheet** sebagai database utama (tanpa Firebase).

- **Frontend**: React.js, TypeScript, Tailwind CSS, Recharts
- **Backend**: Node.js, Express (`/api/*`), kompatibel Vercel Serverless (`/api/index.ts`)
- **Database**: Google Spreadsheet via **Google Apps Script Web App** *(rekomendasi paling mudah)* atau Google Sheets API v4 (Service Account)
- **Autentikasi**: Login Password Admin (tanpa email)
- **Format**: Rupiah (`Rp`), Zona Waktu `Asia/Jakarta (WIB)`, Tanggal `DD-MM-YYYY`

---

## Struktur Database Google Spreadsheet

Nama spreadsheet bebas (disarankan **`DATABASE GANGSAR NET`**). Skrip otomatis membuat ke-6 tab berikut beserta header berwarna biru tua saat pertama kali terhubung:

1. **`PELANGGAN`**: `id_pelanggan`, `nama_pelanggan`, `nomor_port`, `alamat`, `nomor_whatsapp`, `paket_wifi`, `biaya_bulanan`, `tanggal_pemasangan`, `status_pelanggan`, `catatan`, `created_at`, `updated_at`, `created_by`
2. **`PEMBAYARAN`**: `id_transaksi`, `id_pelanggan`, `nama_pelanggan`, `nomor_port`, `periode_bulan`, `periode_tahun`, `nominal_tagihan`, `nominal_pembayaran`, `tanggal_pembayaran`, `waktu_pembayaran`, `metode_pembayaran`, `nama_penerima`, `email_penerima`, `catatan`, `created_at`
3. **`ADMIN`**: `id_admin`, `nama_admin`, `email_admin`, `status_admin`, `tanggal_terdaftar`, `ditambahkan_oleh`
4. **`PAKET_WIFI`**: `id_paket`, `nama_paket`, `kecepatan`, `harga_bulanan`, `status_paket`
5. **`LOG_AKTIVITAS`**: `id_log`, `email_admin`, `nama_admin`, `aktivitas`, `data_terkait`, `waktu_aktivitas`
6. **`PENGATURAN`**: `key`, `value`

---

## 1. Menghubungkan Spreadsheet (Cara Paling Mudah — 1 Menit)

Tidak perlu Firebase dan tidak perlu Google Cloud Console:

1. Buka Google Spreadsheet Anda (atau buat spreadsheet baru bernama **`DATABASE GANGSAR NET`**).
2. Klik menu **Ekstensi → Apps Script**.
3. Hapus semua kode bawaan, lalu salin seluruh isi file **`google-apps-script/Code.gs`** (atau klik tombol **Salin Kode Apps Script** di menu **Pengaturan** dalam aplikasi), lalu klik **Simpan**.
4. Klik **Deploy → New deployment**:
   - Pilih jenis **Web app**
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
5. Klik **Deploy → Authorize access**, izinkan akses ke spreadsheet Anda, lalu salin **Web app URL** yang berakhiran `/exec`.
6. Simpan URL tersebut ke variabel lingkungan **`APPS_SCRIPT_URL`** di `.env`, **Settings → Secrets**, atau **Vercel Environment Variables**.
   - *(Opsional)* Jika ingin keamanan tambahan, isi `API_SECRET` di `Code.gs` dan nilai yang sama pada `APPS_SCRIPT_SECRET` di server.

---

## 2. Alternatif Lanjutan (Service Account Google Sheets API v4)

Jika Anda lebih memilih menggunakan Google Cloud Service Account, cukup kosongkan `APPS_SCRIPT_URL` lalu isi ketiga variabel berikut:

- `GOOGLE_SPREADSHEET_ID`
- `GOOGLE_CLIENT_EMAIL`
- `GOOGLE_PRIVATE_KEY`

Jangan lupa bagikan spreadsheet ke email Service Account sebagai **Editor**.

---

## 3. Password Login Admin

Login hanya menggunakan **password** (tanpa email):

- Untuk produksi / Vercel, atur **`ADMIN_PASSCODE`** dan **`AUTH_SECRET`** (string acak minimal 32 karakter).
- Jika `ADMIN_PASSCODE` belum diatur, pada kunjungan pertama aplikasi akan meminta Anda membuat password admin pertama.

---

## 4. Instalasi Lokal

```bash
npm install
cp .env.example .env
# Isi APPS_SCRIPT_URL, ADMIN_PASSCODE, dan AUTH_SECRET di dalam .env
npm run dev
```

Buka `http://localhost:3000`.

---

## 5. Deployment ke Vercel

1. Unggah repositori ke GitHub (pastikan `.env` tidak ikut terunggah).
2. Di Vercel, klik **Add New → Project** dan pilih repositori Anda.
3. Pengaturan build:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
4. Tambahkan Environment Variables di Vercel:

| Nama Variabel | Keterangan |
|---|---|
| `APPS_SCRIPT_URL` | URL Web App Google Apps Script (`.../exec`) |
| `APPS_SCRIPT_SECRET` | Opsional, harus sama dengan `API_SECRET` di `Code.gs` |
| `ADMIN_PASSCODE` | Password login admin |
| `AUTH_SECRET` | String acak minimal 32 karakter untuk token sesi |
| `APP_URL` | URL domain Vercel Anda |

5. Klik **Deploy**.

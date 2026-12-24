import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Wifi,
} from 'lucide-react';
import type { AppSnapshot, PackageStatus, PaketWifi, Pengaturan } from '../types';
import type { TestAppsScriptResponse } from '../services/api';
import { APPS_SCRIPT_CODE } from '../data/appsScriptCode';
import { formatRupiah } from '../utils/format';
import { BrandLogo } from '../components/BrandLogo';
import { ModalShell, StatusBadge } from '../components/UiPrimitives';

interface SettingsPageProps {
  data: AppSnapshot;
  passwordMode: 'env' | 'claimed' | 'unset';
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onTestAppsScript: (url: string) => Promise<TestAppsScriptResponse>;
  onSaveSettings: (payload: Omit<Pengaturan, 'spreadsheet_id'>) => Promise<void>;
  onCreatePaket: (payload: Omit<PaketWifi, 'id_paket'>) => Promise<void>;
  onUpdatePaket: (id: string, payload: Omit<PaketWifi, 'id_paket'>) => Promise<void>;
}

export function SettingsPage({
  data,
  passwordMode,
  onChangePassword,
  onTestAppsScript,
  onSaveSettings,
  onCreatePaket,
  onUpdatePaket,
}: SettingsPageProps) {
  const [namaUsaha, setNamaUsaha] = useState(data.pengaturan.nama_usaha);
  const [subjudul, setSubjudul] = useState(data.pengaturan.subjudul_aplikasi);
  const [waUsaha, setWaUsaha] = useState(data.pengaturan.nomor_whatsapp);
  const [alamat, setAlamat] = useState(data.pengaturan.alamat_usaha);
  const [catatanKuitansi, setCatatanKuitansi] = useState(data.pengaturan.catatan_kuitansi);
  const [logoUrl, setLogoUrl] = useState(data.pengaturan.logo_url);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Paket modal
  const [paketModalOpen, setPaketModalOpen] = useState(false);
  const [editingPaket, setEditingPaket] = useState<PaketWifi | null>(null);
  const [pNama, setPNama] = useState('');
  const [pSpeed, setPSpeed] = useState('');
  const [pHarga, setPHarga] = useState(150000);
  const [pStatus, setPStatus] = useState<PackageStatus>('Aktif');
  const [isSavingPaket, setIsSavingPaket] = useState(false);

  // Change password state
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [isSavingPass, setIsSavingPass] = useState(false);

  // Apps Script setup helper state
  const [copiedCode, setCopiedCode] = useState(false);
  const [testUrl, setTestUrl] = useState('');
  const [isTestingUrl, setIsTestingUrl] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    spreadsheetUrl?: string;
  } | null>(null);

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = APPS_SCRIPT_CODE;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  const handleTestAppsScriptUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = testUrl.trim();
    if (!trimmed) return;
    setIsTestingUrl(true);
    setTestResult(null);
    try {
      const res = await onTestAppsScript(trimmed);
      setTestResult({
        ok: true,
        message: res.message,
        spreadsheetUrl: res.spreadsheetUrl,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal menghubungi URL Apps Script.',
      });
    } finally {
      setIsTestingUrl(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError(null);
    if (newPass.length < 6) {
      setPassError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPass !== confirmPass) {
      setPassError('Konfirmasi password baru tidak cocok.');
      return;
    }
    setIsSavingPass(true);
    try {
      await onChangePassword(currPass, newPass);
      setCurrPass('');
      setNewPass('');
      setConfirmPass('');
    } catch (err) {
      setPassError(err instanceof Error ? err.message : 'Gagal mengubah password.');
    } finally {
      setIsSavingPass(false);
    }
  };

  useEffect(() => {
    setNamaUsaha(data.pengaturan.nama_usaha);
    setSubjudul(data.pengaturan.subjudul_aplikasi);
    setWaUsaha(data.pengaturan.nomor_whatsapp);
    setAlamat(data.pengaturan.alamat_usaha);
    setCatatanKuitansi(data.pengaturan.catatan_kuitansi);
    setLogoUrl(data.pengaturan.logo_url);
  }, [data.pengaturan]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      await onSaveSettings({
        nama_usaha: namaUsaha.trim() || 'Gangsar NET',
        subjudul_aplikasi: subjudul.trim() || 'Sistem Manajemen Pelanggan WiFi',
        nomor_whatsapp: waUsaha.trim(),
        alamat_usaha: alamat.trim(),
        catatan_kuitansi: catatanKuitansi.trim() || 'Terima kasih telah menggunakan layanan Gangsar NET.',
        logo_url: logoUrl.trim(),
      });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const openAddPaket = () => {
    setEditingPaket(null);
    setPNama('');
    setPSpeed('10 Mbps');
    setPHarga(150000);
    setPStatus('Aktif');
    setPaketModalOpen(true);
  };

  const openEditPaket = (pkg: PaketWifi) => {
    setEditingPaket(pkg);
    setPNama(pkg.nama_paket);
    setPSpeed(pkg.kecepatan);
    setPHarga(pkg.harga_bulanan);
    setPStatus(pkg.status_paket);
    setPaketModalOpen(true);
  };

  const handleSavePaket = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPaket(true);
    try {
      const payload = {
        nama_paket: pNama.trim(),
        kecepatan: pSpeed.trim(),
        harga_bulanan: Number(pHarga) || 0,
        status_paket: pStatus,
      };
      if (editingPaket) {
        await onUpdatePaket(editingPaket.id_paket, payload);
      } else {
        await onCreatePaket(payload);
      }
      setPaketModalOpen(false);
    } finally {
      setIsSavingPaket(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
          Pengaturan Aplikasi
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Konfigurasi profil usaha, paket WiFi, tampilan kuitansi, dan koneksi Google Spreadsheet
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* General Settings Form */}
        <form
          onSubmit={handleSave}
          className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-[#0B1F44]">Identitas Usaha & Kuitansi</h2>
              <p className="text-xs text-slate-500">Tersimpan pada tab PENGATURAN</p>
            </div>
            <BrandLogo variant="dark" size="sm" brandName={namaUsaha || 'GANGSAR NET'} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Usaha
              </label>
              <input
                type="text"
                required
                value={namaUsaha}
                onChange={(e) => setNamaUsaha(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Subjudul Aplikasi
              </label>
              <input
                type="text"
                value={subjudul}
                onChange={(e) => setSubjudul(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor WhatsApp Usaha
              </label>
              <input
                type="text"
                value={waUsaha}
                onChange={(e) => setWaUsaha(e.target.value)}
                placeholder="6281234567890"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                URL Logo Kustom (Opsional)
              </label>
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="Kosongkan untuk memakai logo bawaan"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Alamat Usaha
            </label>
            <input
              type="text"
              value={alamat}
              onChange={(e) => setAlamat(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan Footer Bukti Pembayaran
            </label>
            <textarea
              rows={2}
              value={catatanKuitansi}
              onChange={(e) => setCatatanKuitansi(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSavingSettings}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isSavingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Simpan Pengaturan
            </button>
          </div>
        </form>

        {/* Right Column: Account & Spreadsheet Info */}
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0B1F44]">Akun Admin Aktif</h2>
            <div className="flex items-center gap-3">
              {data.currentUser.picture ? (
                <img
                  src={data.currentUser.picture}
                  alt={data.currentAdmin.nama_admin}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full border border-slate-200 object-cover"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-[#0B1F44] text-white flex items-center justify-center font-bold">
                  {data.currentAdmin.nama_admin.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {data.currentAdmin.nama_admin}
                </div>
                <div className="text-xs text-slate-500 truncate">{data.currentAdmin.email_admin}</div>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1 text-slate-600">
              <div className="flex justify-between">
                <span>ID Admin</span>
                <span className="font-mono font-semibold">{data.currentAdmin.id_admin}</span>
              </div>
              <div className="flex justify-between">
                <span>Status</span>
                <StatusBadge status={data.currentAdmin.status_admin} />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#0B1F44] font-bold text-sm">
              <Database className="w-4 h-4 text-[#1D6FEB]" />
              <span>Google Spreadsheet</span>
            </div>
            {data.sheetsConfigured ? (
              <>
                <div className="text-xs text-slate-600 space-y-1.5">
                  <div>
                    Status:{' '}
                    <strong className="text-emerald-700">
                      {data.connectionMode === 'apps_script'
                        ? 'Terhubung (Apps Script Web App)'
                        : 'Terhubung (Service Account)'}
                    </strong>
                  </div>
                  {data.spreadsheetId && (
                    <div className="font-mono text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 break-all text-slate-700">
                      {data.spreadsheetId}
                    </div>
                  )}
                </div>
                {data.spreadsheetUrl && (
                  <a
                    href={data.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B1F44] hover:bg-[#112D5E] text-white text-xs font-semibold"
                  >
                    Buka Google Spreadsheet
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </>
            ) : (
              <div className="text-xs text-slate-600 space-y-3 leading-relaxed">
                <div>
                  Status: <strong className="text-amber-700">Belum Terhubung</strong>
                </div>
                <p>
                  Cara paling mudah menghubungkan spreadsheet Anda (<strong>tanpa Firebase & tanpa Google Cloud Console</strong>):
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-700">
                  <li>
                    Buka Google Spreadsheet Anda → klik <strong>Ekstensi → Apps Script</strong>.
                  </li>
                  <li>
                    Hapus kode lama, tempel kode dari tombol di bawah, lalu tekan <strong>Simpan</strong>.
                  </li>
                  <li>
                    Klik <strong>Deploy → New deployment → Web app</strong>. Pilih <strong>Execute as: Me</strong> dan <strong>Who has access: Anyone</strong>, lalu salin URL berakhiran <span className="font-mono">/exec</span>.
                  </li>
                </ol>

                <button
                  type="button"
                  onClick={handleCopyAppsScript}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#0B1F44] hover:bg-[#112D5E] text-white text-xs font-semibold transition-colors"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      Kode Apps Script Tersalin!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Salin Kode Apps Script
                    </>
                  )}
                </button>

                <form onSubmit={handleTestAppsScriptUrl} className="space-y-2 pt-2 border-t border-slate-100">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Uji Koneksi URL Web App (Opsional)
                  </label>
                  <input
                    type="url"
                    value={testUrl}
                    onChange={(e) => setTestUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-[11px] font-mono"
                  />
                  <button
                    type="submit"
                    disabled={isTestingUrl || !testUrl.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#1D6FEB] text-[#1D6FEB] hover:bg-blue-50 text-xs font-semibold disabled:opacity-50"
                  >
                    {isTestingUrl ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    Tes Koneksi URL
                  </button>
                  {testResult && (
                    <div
                      className={`text-[11px] rounded-lg px-2.5 py-2 border ${
                        testResult.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      <div>{testResult.message}</div>
                      {testResult.ok && (
                        <div className="mt-1 font-semibold">
                          Langkah terakhir: simpan URL tersebut sebagai variabel{' '}
                          <span className="font-mono">APPS_SCRIPT_URL</span> di Settings → Secrets (atau Vercel).
                        </div>
                      )}
                    </div>
                  )}
                </form>

                <div className="text-[11px] text-slate-500 pt-1">
                  Simpan URL ke <span className="font-mono font-semibold text-slate-700">APPS_SCRIPT_URL</span> di <strong>Settings → Secrets</strong> (atau Vercel). Tambahkan <span className="font-mono">APPS_SCRIPT_SECRET</span> jika ingin kata kunci tambahan.
                </div>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-[#0B1F44] font-bold text-sm">
              <KeyRound className="w-4 h-4 text-[#1D6FEB]" />
              <span>Password Login Admin</span>
            </div>
            {passwordMode === 'env' ? (
              <p className="text-xs text-slate-600 leading-relaxed">
                Password login dikelola melalui variabel lingkungan <span className="font-mono font-semibold text-slate-800">ADMIN_PASSCODE</span> pada server/Vercel. Untuk mengubahnya, perbarui nilai tersebut lalu restart atau redeploy aplikasi.
              </p>
            ) : (
              <form onSubmit={handlePasswordSubmit} className="space-y-2.5">
                <input
                  type="password"
                  required
                  value={currPass}
                  onChange={(e) => setCurrPass(e.target.value)}
                  placeholder="Password saat ini"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  type="password"
                  required
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder="Password baru (min. 6 karakter)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  type="password"
                  required
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                {passError && (
                  <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                    {passError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={isSavingPass}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {isSavingPass && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Ganti Password
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* WiFi Packages CRUD */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0B1F44] flex items-center gap-2">
              <Wifi className="w-4.5 h-4.5 text-[#1D6FEB]" />
              Daftar Paket WiFi
            </h2>
            <p className="text-xs text-slate-500">Data dari tab PAKET_WIFI</p>
          </div>
          <button
            type="button"
            onClick={openAddPaket}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Paket
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-semibold px-4 py-3">ID Paket</th>
                <th className="text-left font-semibold px-3 py-3">Nama Paket</th>
                <th className="text-left font-semibold px-3 py-3">Kecepatan</th>
                <th className="text-right font-semibold px-3 py-3">Harga Bulanan</th>
                <th className="text-left font-semibold px-3 py-3">Status</th>
                <th className="text-right font-semibold px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.paket.map((pkg) => (
                <tr key={pkg.id_paket} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs text-[#1D6FEB] font-semibold">
                    {pkg.id_paket}
                  </td>
                  <td className="px-3 py-3 font-bold text-[#0B1F44]">{pkg.nama_paket}</td>
                  <td className="px-3 py-3 text-xs text-slate-700">{pkg.kecepatan}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatRupiah(pkg.harga_bulanan)}
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={pkg.status_paket} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openEditPaket(pkg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Paket Modal */}
      <ModalShell
        open={paketModalOpen}
        onClose={() => setPaketModalOpen(false)}
        title={editingPaket ? `Edit Paket (${editingPaket.id_paket})` : 'Tambah Paket WiFi'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSavePaket} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Paket *</label>
            <input
              type="text"
              required
              value={pNama}
              onChange={(e) => setPNama(e.target.value)}
              placeholder="Contoh: Home Ultra"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Kecepatan *</label>
              <input
                type="text"
                required
                value={pSpeed}
                onChange={(e) => setPSpeed(e.target.value)}
                placeholder="20 Mbps"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Harga Bulanan (Rp) *</label>
              <input
                type="number"
                min={0}
                required
                value={pHarga}
                onChange={(e) => setPHarga(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status Paket</label>
            <select
              value={pStatus}
              onChange={(e) => setPStatus(e.target.value as PackageStatus)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="Aktif">Aktif</option>
              <option value="Nonaktif">Nonaktif</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPaketModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSavingPaket}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isSavingPaket && <Loader2 className="w-4 h-4 animate-spin" />}
              Simpan Paket
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

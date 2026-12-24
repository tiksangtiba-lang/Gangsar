import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface LoginViewProps {
  needsPasswordSetup: boolean;
  onLogin: (password: string) => Promise<void>;
  onSetupPassword: (password: string) => Promise<void>;
  isSubmitting: boolean;
  errorMessage: string | null;
}

const LOGIN_BG_URL = '/src/assets/images/login_network_bg_1798119316501.jpg';

export function LoginView({
  needsPasswordSetup,
  onLogin,
  onSetupPassword,
  isSubmitting,
  errorMessage,
}: LoginViewProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = localError || errorMessage;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!password) {
      setLocalError('Silakan masukkan password.');
      return;
    }

    if (needsPasswordSetup) {
      if (password.length < 6) {
        setLocalError('Password minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Konfirmasi password tidak cocok.');
        return;
      }
      await onSetupPassword(password);
      return;
    }

    await onLogin(password);
  };

  return (
    <div className="min-h-screen w-full bg-[#F4F7FB] flex items-stretch">
      {/* Left Architectural Visual Panel (Desktop) */}
      <div className="hidden lg:flex lg:w-[48%] xl:w-[52%] relative overflow-hidden bg-gradient-to-br from-[#07152F] via-[#0B1F44] to-[#183D7B] text-white">
        {!imgFailed && (
          <img
            src={LOGIN_BG_URL}
            alt="Infrastruktur jaringan fiber optik Gangsar NET"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#07152F]/95 via-[#0B1F44]/65 to-[#0B1F44]/40" />

        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <BrandLogo variant="light" size="lg" showSubtitle />

          <div className="max-w-lg">
            <h1 className="text-4xl font-extrabold tracking-tight leading-[1.12] text-balance">
              Operasional pelanggan dan penagihan WiFi dalam satu kendali terpusat.
            </h1>
            <p className="mt-4 text-sm text-blue-100/85 leading-relaxed">
              Seluruh data pelanggan, transaksi pembayaran WIB, riwayat penagih, laporan keuangan, dan log aktivitas admin tersimpan aman secara langsung di Google Spreadsheet Anda.
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/15 text-xs text-blue-100/90">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#4F9AFF] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-white">Akses Cepat & Tertutup</div>
                  <div className="text-blue-200/75 mt-0.5">Masuk cukup dengan password admin tanpa perlu mengetik email.</div>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Wifi className="w-4 h-4 text-[#4F9AFF] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-white">Pencatatan Real-Time WIB</div>
                  <div className="text-blue-200/75 mt-0.5">Status lunas, sebagian, dan tunggakan terhitung otomatis.</div>
                </div>
              </div>
            </div>
          </div>

          <div className="text-xs text-blue-200/70">
            © {new Date().getFullYear()} Gangsar NET · Sistem Manajemen Pelanggan WiFi
          </div>
        </div>
      </div>

      {/* Right Password-Only Login Card */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
          <div className="lg:hidden mb-8">
            <BrandLogo variant="dark" size="md" showSubtitle />
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#1D6FEB] mb-2">
            {needsPasswordSetup ? (
              <>
                <KeyRound className="w-3.5 h-3.5" />
                <span>Pengaturan Password Pertama Kali</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>Akses Admin Tertutup</span>
              </>
            )}
          </div>

          <h2 className="text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            {needsPasswordSetup ? 'Buat Password Admin' : 'Masuk ke Dashboard'}
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            {needsPasswordSetup
              ? 'Password admin belum diatur pada server. Buat password pertama (minimal 6 karakter) untuk mengunci dan membuka akses dashboard Gangsar NET.'
              : 'Masukkan password admin untuk mengakses data pelanggan, pencatatan pembayaran, dan laporan keuangan Gangsar NET.'}
          </p>

          {displayError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 p-3.5 rounded-xl border bg-red-50 border-red-200 text-red-800 text-xs leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{displayError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {needsPasswordSetup ? 'Password Baru' : 'Password'}
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsPasswordSetup ? 'new-password' : 'current-password'}
                  autoFocus
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsPasswordSetup ? 'Minimal 6 karakter' : 'Masukkan password admin'}
                  className="w-full pl-4 pr-11 py-3 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB] transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
                </button>
              </div>
            </div>

            {needsPasswordSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Konfirmasi Password Baru
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB] transition-all"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold shadow-sm transition-all disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{needsPasswordSetup ? 'Menyimpan password...' : 'Memverifikasi password...'}</span>
                </>
              ) : (
                <>
                  <span>{needsPasswordSetup ? 'Simpan Password & Masuk' : 'Masuk'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
            {needsPasswordSetup
              ? 'Password disimpan terenkripsi di server. Untuk produksi/Vercel, Anda juga dapat mengaturnya melalui variabel lingkungan ADMIN_PASSCODE.'
              : 'Tidak perlu memasukkan email. Cukup gunakan password admin Gangsar NET yang telah ditentukan.'}
          </div>
        </div>
      </div>
    </div>
  );
}

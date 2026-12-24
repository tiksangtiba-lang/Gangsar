import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Database, Loader2, RefreshCw } from 'lucide-react';
import { api, ApiError } from './services/api';
import type {
  ActivePage,
  AppSnapshot,
  CustomerPeriodSummary,
  Pelanggan,
  Pembayaran,
} from './types';
import { computeCustomerPeriodSummary, getWibCurrent } from './utils/format';
import { LoginView } from './components/LoginView';
import { AppLayout } from './components/AppLayout';
import { ToastContainer, type ToastMessage } from './components/UiPrimitives';
import { PaymentModal } from './components/PaymentModal';
import { ReceiptModal } from './components/ReceiptModal';
import { DashboardPage } from './pages/DashboardPage';
import { CustomersPage } from './pages/CustomersPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { HistoryPage } from './pages/HistoryPage';
import { UnpaidPage } from './pages/UnpaidPage';
import { ReportsPage } from './pages/ReportsPage';
import { AdminsPage } from './pages/AdminsPage';
import { SettingsPage } from './pages/SettingsPage';
import { BrandLogo } from './components/BrandLogo';

export default function App() {
  const initialWib = getWibCurrent();

  // Auth & Boot State (Session token held strictly in JS memory)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(false);
  const [passwordMode, setPasswordMode] = useState<'env' | 'claimed' | 'unset'>('unset');
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Live App Data State
  const [data, setData] = useState<AppSnapshot | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Navigation & Period Filter
  const [activePage, setActivePage] = useState<ActivePage>('dashboard');
  const [selectedBulan, setSelectedBulan] = useState(initialWib.bulan);
  const [selectedTahun, setSelectedTahun] = useState(initialWib.tahun);

  // Shared Modals
  const [quickPayCustomer, setQuickPayCustomer] = useState<Pelanggan | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<Pembayaran | null>(null);
  const [receiptBatch, setReceiptBatch] = useState<Pembayaran[]>([]);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const pushToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const checkAuthStatus = useCallback(async () => {
    setIsCheckingAuth(true);
    try {
      const status = await api.authStatus();
      setNeedsPasswordSetup(!status.configured);
      setPasswordMode(status.mode);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Gagal memeriksa status server. Coba muat ulang halaman.'
      );
    } finally {
      setIsCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  const loadSnapshot = useCallback(
    async (token: string, opts?: { silent?: boolean }) => {
      if (opts?.silent) setIsRefreshing(true);
      else setIsLoadingData(true);
      setDataError(null);

      try {
        const snapshot = await api.fetchAllData(token);
        setData(snapshot);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setSessionToken(null);
          setData(null);
          setAuthError('Sesi login berakhir. Silakan masukkan password kembali.');
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal mengambil data dari Google Spreadsheet. Silakan coba lagi.';
        setDataError(msg);
        if (opts?.silent) pushToast('error', msg);
      } finally {
        setIsLoadingData(false);
        setIsRefreshing(false);
      }
    },
    [pushToast]
  );

  const handlePasswordLogin = async (password: string) => {
    setIsSubmittingAuth(true);
    setAuthError(null);
    try {
      const res = await api.loginWithPassword(password);
      setSessionToken(res.token);
      setPasswordMode(res.passwordMode || 'env');
      setNeedsPasswordSetup(false);
      pushToast('success', 'Berhasil masuk ke Gangsar NET.');
      await loadSnapshot(res.token);
    } catch (err) {
      if (err instanceof ApiError && err.needsPasswordSetup) {
        setNeedsPasswordSetup(true);
      }
      setAuthError(err instanceof Error ? err.message : 'Password salah. Silakan coba lagi.');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleSetupPassword = async (password: string) => {
    setIsSubmittingAuth(true);
    setAuthError(null);
    try {
      const res = await api.setupPassword(password);
      setSessionToken(res.token);
      setPasswordMode('claimed');
      setNeedsPasswordSetup(false);
      pushToast('success', res.message);
      await loadSnapshot(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal menyimpan password admin.');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleLogout = async () => {
    if (sessionToken) {
      await api.logout(sessionToken).catch(() => undefined);
    }
    setSessionToken(null);
    setData(null);
    setAuthError(null);
    setDataError(null);
    setActivePage('dashboard');
    void checkAuthStatus();
  };

  const unpaidCount = useMemo(() => {
    if (!data) return 0;
    return computeCustomerPeriodSummary(data.pelanggan, data.pembayaran, selectedBulan, selectedTahun).filter(
      (s) => s.status === 'Belum Bayar' || s.status === 'Sebagian'
    ).length;
  }, [data, selectedBulan, selectedTahun]);

  const receiptContext = useMemo(() => {
    if (!receiptPayment || !data) return { customer: null, totalPaid: 0 };
    const customer =
      data.pelanggan.find((c) => c.id_pelanggan === receiptPayment.id_pelanggan) || null;
    const totalPaid = data.pembayaran
      .filter(
        (p) =>
          p.id_pelanggan === receiptPayment.id_pelanggan &&
          Number(p.periode_bulan) === Number(receiptPayment.periode_bulan) &&
          Number(p.periode_tahun) === Number(receiptPayment.periode_tahun)
      )
      .reduce((sum, p) => sum + Number(p.nominal_pembayaran || 0), 0);
    return { customer, totalPaid };
  }, [receiptPayment, data]);

  // ---------- Mutation Wrappers ----------
  const withRefresh = async (action: () => Promise<{ message: string }>) => {
    if (!sessionToken) return;
    try {
      const res = await action();
      pushToast('success', res.message);
      await loadSnapshot(sessionToken, { silent: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Operasi gagal disimpan.';
      pushToast('error', msg);
      throw err;
    }
  };

  const handleQuickPaySubmit = async (
    payload: Parameters<typeof api.createPayment>[1]
  ): Promise<Pembayaran> => {
    if (!sessionToken) throw new Error('Sesi berakhir.');
    const res = await api.createPayment(sessionToken, payload);
    // Perbarui state lokal langsung agar status & penerima langsung berubah sebelum refresh selesai
    setData((prev) => {
      if (!prev) return prev;
      const exists = prev.pembayaran.some((p) => p.id_transaksi === res.data.id_transaksi);
      return exists ? prev : { ...prev, pembayaran: [...prev.pembayaran, res.data] };
    });
    pushToast('success', res.message);
    void loadSnapshot(sessionToken, { silent: true });
    return res.data;
  };

  const handleBatchPaySubmit = async (
    payload: Parameters<typeof api.createBatchPayment>[1]
  ): Promise<Pembayaran[]> => {
    if (!sessionToken) throw new Error('Sesi berakhir.');
    const res = await api.createBatchPayment(sessionToken, payload);
    setData((prev) => {
      if (!prev) return prev;
      const existingIds = new Set(prev.pembayaran.map((p) => p.id_transaksi));
      const newOnes = res.data.filter((p) => !existingIds.has(p.id_transaksi));
      return newOnes.length > 0 ? { ...prev, pembayaran: [...prev.pembayaran, ...newOnes] } : prev;
    });
    pushToast('success', res.message);
    void loadSnapshot(sessionToken, { silent: true });
    return res.data;
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    if (!sessionToken) throw new Error('Sesi berakhir.');
    const res = await api.changePassword(sessionToken, currentPassword, newPassword);
    pushToast('success', res.message);
  };

  const handleOpenQuickPay = (summary: CustomerPeriodSummary) => {
    setQuickPayCustomer(summary.customer);
  };

  // ---------- Render Gates ----------
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] flex flex-col items-center justify-center gap-4">
        <BrandLogo variant="dark" size="lg" />
        <Loader2 className="w-6 h-6 animate-spin text-[#1D6FEB]" />
      </div>
    );
  }

  if (!sessionToken) {
    return (
      <>
        <LoginView
          needsPasswordSetup={needsPasswordSetup}
          onLogin={handlePasswordLogin}
          onSetupPassword={handleSetupPassword}
          isSubmitting={isSubmittingAuth}
          errorMessage={authError}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (isLoadingData || !data) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center shadow-sm">
          <div className="flex justify-center mb-4">
            <BrandLogo variant="dark" size="md" />
          </div>
          {dataError ? (
            <>
              <div className="mx-auto w-11 h-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mb-3">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-[#0B1F44]">Gagal Memuat Database</h2>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{dataError}</p>
              <div className="flex items-center justify-center gap-2.5 mt-5">
                <button
                  type="button"
                  onClick={() => loadSnapshot(sessionToken)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Coba Lagi
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Keluar
                </button>
              </div>
            </>
          ) : (
            <>
              <Loader2 className="w-6 h-6 animate-spin text-[#1D6FEB] mx-auto mb-3" />
              <div className="text-sm font-semibold text-[#0B1F44]">
                Membuka Dashboard Gangsar NET...
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Memeriksa koneksi Google Spreadsheet
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <AppLayout
        activePage={activePage}
        onNavigate={setActivePage}
        onLogout={handleLogout}
        onRefresh={() => loadSnapshot(sessionToken, { silent: true })}
        isRefreshing={isRefreshing}
        admin={data.currentAdmin}
        userProfile={data.currentUser}
        pengaturan={data.pengaturan}
        unpaidCount={unpaidCount}
      >
        {/* Non-blocking notice when Google Spreadsheet isn't connected yet */}
        {!data.sheetsConfigured && (
          <div className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
            <div className="flex items-start gap-3">
              <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-950 leading-relaxed">
                <div className="font-bold">Hubungkan Google Spreadsheet (1 Menit)</div>
                <p className="mt-0.5 text-amber-900">
                  Tanpa Firebase dan tanpa Google Cloud Console. Buka menu <strong>Pengaturan</strong> untuk menyalin kode <strong>Apps Script</strong>, lalu tempel URL hasilnya ke variabel <span className="font-mono font-semibold">APPS_SCRIPT_URL</span> di Settings → Secrets (atau Vercel).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActivePage('pengaturan')}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap"
              >
                Buka Panduan
              </button>
              <button
                type="button"
                onClick={() => loadSnapshot(sessionToken, { silent: true })}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 text-xs font-semibold whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Cek Ulang
              </button>
            </div>
          </div>
        )}

        {dataError && (
          <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800 no-print">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{dataError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadSnapshot(sessionToken, { silent: true })}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold whitespace-nowrap"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {activePage === 'dashboard' && (
          <DashboardPage
            data={data}
            selectedBulan={selectedBulan}
            selectedTahun={selectedTahun}
            onPeriodChange={(b, t) => {
              setSelectedBulan(b);
              setSelectedTahun(t);
            }}
            onNavigate={setActivePage}
            onQuickPay={handleOpenQuickPay}
            onViewReceipt={(pay) => setReceiptPayment(pay)}
          />
        )}

        {activePage === 'pelanggan' && (
          <CustomersPage
            data={data}
            selectedBulan={selectedBulan}
            selectedTahun={selectedTahun}
            onPeriodChange={(b, t) => {
              setSelectedBulan(b);
              setSelectedTahun(t);
            }}
            onCreateCustomer={(p) => withRefresh(() => api.createCustomer(sessionToken, p))}
            onUpdateCustomer={(id, p) => withRefresh(() => api.updateCustomer(sessionToken, id, p))}
            onToggleStatus={(id, st) => withRefresh(() => api.updateCustomerStatus(sessionToken, id, st))}
            onDeleteCustomer={(id) => withRefresh(() => api.deleteCustomer(sessionToken, id))}
            onQuickPay={handleOpenQuickPay}
            onViewReceipt={(pay) => setReceiptPayment(pay)}
            onSeedDemoData={() => withRefresh(() => api.seedDemoData(sessionToken))}
          />
        )}

        {activePage === 'pembayaran' && (
          <PaymentsPage
            data={data}
            selectedBulan={selectedBulan}
            selectedTahun={selectedTahun}
            onSubmitPayment={handleQuickPaySubmit}
            onSubmitBatchPayment={handleBatchPaySubmit}
            onViewReceipt={(pay, batch) => {
              setReceiptBatch(batch && batch.length > 1 ? batch : []);
              setReceiptPayment(pay);
            }}
          />
        )}

        {activePage === 'riwayat' && (
          <HistoryPage
            data={data}
            onViewReceipt={(pay) => setReceiptPayment(pay)}
            onCorrectPayment={(id, p) => withRefresh(() => api.correctPayment(sessionToken, id, p))}
          />
        )}

        {activePage === 'belum-bayar' && (
          <UnpaidPage
            data={data}
            selectedBulan={selectedBulan}
            selectedTahun={selectedTahun}
            onPeriodChange={(b, t) => {
              setSelectedBulan(b);
              setSelectedTahun(t);
            }}
            onQuickPay={handleOpenQuickPay}
          />
        )}

        {activePage === 'laporan' && (
          <ReportsPage
            data={data}
            selectedBulan={selectedBulan}
            selectedTahun={selectedTahun}
            onPeriodChange={(b, t) => {
              setSelectedBulan(b);
              setSelectedTahun(t);
            }}
          />
        )}

        {activePage === 'admin' && (
          <AdminsPage
            data={data}
            onCreateAdmin={(p) => withRefresh(() => api.createAdmin(sessionToken, p))}
            onToggleAdminStatus={(id, st) => withRefresh(() => api.updateAdminStatus(sessionToken, id, st))}
          />
        )}

        {activePage === 'pengaturan' && (
          <SettingsPage
            data={data}
            passwordMode={passwordMode}
            onChangePassword={handleChangePassword}
            onTestAppsScript={(url) => api.testAppsScript(sessionToken, url)}
            onSaveSettings={(p) => withRefresh(() => api.updateSettings(sessionToken, p))}
            onCreatePaket={(p) => withRefresh(() => api.createPaket(sessionToken, p))}
            onUpdatePaket={(id, p) => withRefresh(() => api.updatePaket(sessionToken, id, p))}
          />
        )}
      </AppLayout>

      {/* Quick Payment Modal */}
      <PaymentModal
        open={Boolean(quickPayCustomer)}
        customer={quickPayCustomer}
        defaultBulan={selectedBulan}
        defaultTahun={selectedTahun}
        allPayments={data.pembayaran}
        admins={data.admin}
        currentAdmin={data.currentAdmin}
        onClose={() => setQuickPayCustomer(null)}
        onSubmit={async (payload) => {
          const saved = await handleQuickPaySubmit(payload);
          setQuickPayCustomer(null);
          setReceiptBatch([]);
          setReceiptPayment(saved);
        }}
        onSubmitBatch={async (payload) => {
          const savedList = await handleBatchPaySubmit(payload);
          setQuickPayCustomer(null);
          if (savedList.length > 0) {
            setReceiptBatch(savedList.length > 1 ? savedList : []);
            setReceiptPayment(savedList[0]);
          }
        }}
      />

      {/* Receipt Modal */}
      <ReceiptModal
        open={Boolean(receiptPayment)}
        payment={receiptPayment}
        batchPayments={receiptBatch.length > 1 ? receiptBatch : undefined}
        customer={receiptContext.customer}
        totalPaidPeriod={receiptContext.totalPaid}
        pengaturan={data.pengaturan}
        onClose={() => {
          setReceiptPayment(null);
          setReceiptBatch([]);
        }}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

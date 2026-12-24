import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarRange, CheckCircle2, Loader2, Receipt, Search } from 'lucide-react';
import type { AppSnapshot, PaymentMethod, Pelanggan, Pembayaran } from '../types';
import type { BatchPayPayload, SinglePayPayload } from '../components/PaymentModal';
import {
  buildPeriodRange,
  formatPeriode,
  formatRupiah,
  getWibCurrent,
  NAMA_BULAN,
  NAMA_BULAN_SINGKAT,
} from '../utils/format';
import { StatusBadge } from '../components/UiPrimitives';

interface PaymentsPageProps {
  data: AppSnapshot;
  selectedBulan: number;
  selectedTahun: number;
  onSubmitPayment: (payload: SinglePayPayload) => Promise<Pembayaran>;
  onSubmitBatchPayment: (payload: BatchPayPayload) => Promise<Pembayaran[]>;
  onViewReceipt: (payment: Pembayaran, batch?: Pembayaran[]) => void;
}

const METHODS: PaymentMethod[] = ['Tunai', 'Transfer Bank', 'E-Wallet', 'Lainnya'];

function makeIdempotencyKey() {
  return `trx-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PaymentsPage({
  data,
  selectedBulan,
  selectedTahun,
  onSubmitPayment,
  onSubmitBatchPayment,
  onViewReceipt,
}: PaymentsPageProps) {
  const wibNow = getWibCurrent();
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [mode, setMode] = useState<'single' | 'range'>('single');
  const [bulan, setBulan] = useState(selectedBulan);
  const [tahun, setTahun] = useState(selectedTahun);
  const [endBulan, setEndBulan] = useState(selectedBulan === 12 ? 1 : selectedBulan + 1);
  const [endTahun, setEndTahun] = useState(selectedBulan === 12 ? selectedTahun + 1 : selectedTahun);
  const [skipAlreadyPaid, setSkipAlreadyPaid] = useState(true);
  const [nominalTagihan, setNominalTagihan] = useState(0);
  const [nominalPembayaran, setNominalPembayaran] = useState(0);

  const activeAdmins = useMemo(() => {
    const active = data.admin.filter((a) => a.status_admin === 'Aktif');
    if (active.length === 0) return [data.currentAdmin];
    const hasCurrent = active.some((a) => a.email_admin === data.currentAdmin.email_admin);
    return hasCurrent ? active : [data.currentAdmin, ...active];
  }, [data.admin, data.currentAdmin]);

  const [metode, setMetode] = useState<PaymentMethod>('Tunai');
  const [receiverEmail, setReceiverEmail] = useState(data.currentAdmin.email_admin);
  const [catatan, setCatatan] = useState('');
  const [confirmExtra, setConfirmExtra] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey());

  const years = useMemo(() => {
    const base = data.serverTimeWib.tahun;
    return [base - 2, base - 1, base, base + 1, base + 2];
  }, [data.serverTimeWib.tahun]);

  const activeCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return data.pelanggan
      .filter((c) => {
        if (!q) return true;
        return [c.nama_pelanggan, c.nomor_port, c.id_pelanggan, c.nomor_whatsapp]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.nomor_port.localeCompare(b.nomor_port, undefined, { numeric: true }));
  }, [data.pelanggan, customerSearch]);

  const selectedCustomer: Pelanggan | null = useMemo(
    () => data.pelanggan.find((c) => c.id_pelanggan === selectedId) || null,
    [data.pelanggan, selectedId]
  );

  const paidInPeriod = useMemo(() => {
    if (!selectedCustomer) return 0;
    return data.pembayaran
      .filter(
        (p) =>
          String(p.id_pelanggan).trim() === String(selectedCustomer.id_pelanggan).trim() &&
          Number(p.periode_bulan) === bulan &&
          Number(p.periode_tahun) === tahun
      )
      .reduce((s, p) => s + Number(p.nominal_pembayaran || 0), 0);
  }, [selectedCustomer, data.pembayaran, bulan, tahun]);

  useEffect(() => {
    if (selectedCustomer) {
      setNominalTagihan(selectedCustomer.biaya_bulanan);
      const sisa = Math.max(0, selectedCustomer.biaya_bulanan - paidInPeriod);
      setNominalPembayaran(sisa > 0 ? sisa : selectedCustomer.biaya_bulanan);
      setConfirmExtra(false);
      setError(null);
      idempotencyKeyRef.current = makeIdempotencyKey();
    }
  }, [selectedCustomer, bulan, tahun, paidInPeriod]);

  const rangePreview = useMemo(() => {
    if (mode !== 'range' || !selectedCustomer) return [];
    const list = buildPeriodRange(bulan, tahun, endBulan, endTahun, 24);
    const custKey = String(selectedCustomer.id_pelanggan).trim();
    return list.map((p) => {
      const paid = data.pembayaran
        .filter(
          (tx) =>
            String(tx.id_pelanggan).trim() === custKey &&
            Number(tx.periode_bulan) === p.bulan &&
            Number(tx.periode_tahun) === p.tahun
        )
        .reduce((s, tx) => s + (Number(tx.nominal_pembayaran) || 0), 0);
      const lunas = nominalTagihan > 0 && paid >= nominalTagihan;
      const remaining = Math.max(0, nominalTagihan - paid);
      return {
        ...p,
        paid,
        lunas,
        payNow: lunas ? (skipAlreadyPaid ? 0 : nominalTagihan) : remaining > 0 ? remaining : nominalTagihan,
      };
    });
  }, [mode, selectedCustomer, bulan, tahun, endBulan, endTahun, data.pembayaran, nominalTagihan, skipAlreadyPaid]);

  const payableRangeItems = useMemo(
    () => rangePreview.filter((item) => item.payNow > 0),
    [rangePreview]
  );
  const rangeTotalPay = useMemo(
    () => payableRangeItems.reduce((s, item) => s + item.payNow, 0),
    [payableRangeItems]
  );
  const rangeInvalid = mode === 'range' && selectedCustomer !== null && rangePreview.length === 0;
  const rangeSkippedCount = rangePreview.filter((i) => i.lunas && skipAlreadyPaid).length;

  const isAlreadyLunas =
    mode === 'single' && selectedCustomer !== null && nominalTagihan > 0 && paidInPeriod >= nominalTagihan;

  const recentPayments = useMemo(
    () => [...data.pembayaran].sort((a, b) => b.id_transaksi.localeCompare(a.id_transaksi)).slice(0, 6),
    [data.pembayaran]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || isSubmitting) return;
    setError(null);

    const selectedReceiver =
      activeAdmins.find((a) => a.email_admin === receiverEmail) || data.currentAdmin;

    if (mode === 'range') {
      if (rangeInvalid) {
        setError('Periode akhir tidak boleh lebih awal dari periode awal.');
        return;
      }
      if (payableRangeItems.length === 0) {
        setError('Semua bulan pada rentang tersebut sudah lunas. Nonaktifkan opsi lewati jika ingin mencatat pembayaran tambahan.');
        return;
      }
      setIsSubmitting(true);
      try {
        const savedList = await onSubmitBatchPayment({
          id_pelanggan: selectedCustomer.id_pelanggan,
          periods: payableRangeItems.map((item) => ({
            periode_bulan: item.bulan,
            periode_tahun: item.tahun,
            nominal_pembayaran: item.payNow,
          })),
          nominal_tagihan: nominalTagihan,
          metode_pembayaran: metode,
          nama_penerima: selectedReceiver.nama_admin,
          email_penerima: selectedReceiver.email_admin,
          catatan: catatan.trim(),
          idempotencyKey: idempotencyKeyRef.current,
          skipAlreadyPaid,
          confirmExtra: !skipAlreadyPaid,
        });
        idempotencyKeyRef.current = makeIdempotencyKey();
        setCatatan('');
        setConfirmExtra(false);
        if (savedList.length > 0) {
          onViewReceipt(savedList[0], savedList);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran rentang.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (nominalPembayaran <= 0) {
      setError('Nominal pembayaran harus lebih dari Rp0.');
      return;
    }

    if (isAlreadyLunas && !confirmExtra) {
      setError(
        `Pelanggan sudah LUNAS untuk periode ${formatPeriode(bulan, tahun)}. Centang konfirmasi pembayaran tambahan terlebih dahulu.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const saved = await onSubmitPayment({
        id_pelanggan: selectedCustomer.id_pelanggan,
        periode_bulan: bulan,
        periode_tahun: tahun,
        nominal_tagihan: nominalTagihan,
        nominal_pembayaran: nominalPembayaran,
        metode_pembayaran: metode,
        nama_penerima: selectedReceiver.nama_admin,
        email_penerima: selectedReceiver.email_admin,
        catatan: catatan.trim(),
        idempotencyKey: idempotencyKeyRef.current,
        confirmExtra,
      });
      idempotencyKeyRef.current = makeIdempotencyKey();
      setCatatan('');
      setConfirmExtra(false);
      onViewReceipt(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
          Pembayaran Tagihan
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Mendukung pembayaran 1 bulan maupun rentang beberapa bulan sekaligus dalam zona waktu WIB
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Form Column */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0B1F44]">Formulir Pencatatan Pembayaran</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ID Transaksi dibuat otomatis (TRX-XXXXXX) untuk setiap bulan yang dibayar.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setError(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  mode === 'single'
                    ? 'bg-white text-[#0B1F44] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                1 Bulan
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('range');
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  mode === 'range'
                    ? 'bg-[#1D6FEB] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarRange className="w-3.5 h-3.5" />
                Rentang Bulan
              </button>
            </div>
          </div>

          {/* Search & Select Customer */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-slate-700">
              Pilih Pelanggan *
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Saring nama, port, atau ID pelanggan..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              />
            </div>
            <select
              required
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
            >
              <option value="">-- Pilih pelanggan --</option>
              {activeCustomers.map((c) => (
                <option key={c.id_pelanggan} value={c.id_pelanggan}>
                  Port {c.nomor_port} — {c.nama_pelanggan} ({c.id_pelanggan}) · {formatRupiah(c.biaya_bulanan)}
                  {c.status_pelanggan === 'Nonaktif' ? ' [Nonaktif]' : ''}
                </option>
              ))}
            </select>
          </div>

          {selectedCustomer && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-[#F4F7FB] border border-slate-200 text-xs">
              <div>
                <div className="text-slate-500">ID Pelanggan</div>
                <div className="font-mono font-bold text-[#0B1F44] mt-0.5">{selectedCustomer.id_pelanggan}</div>
              </div>
              <div>
                <div className="text-slate-500">Nomor Port</div>
                <div className="font-mono font-bold text-[#0B1F44] mt-0.5">{selectedCustomer.nomor_port}</div>
              </div>
              <div>
                <div className="text-slate-500">Paket WiFi</div>
                <div className="font-semibold text-[#0B1F44] mt-0.5">{selectedCustomer.paket_wifi}</div>
              </div>
              <div>
                <div className="text-slate-500">Status {NAMA_BULAN_SINGKAT[bulan - 1]} {tahun}</div>
                <div className="mt-0.5">
                  <StatusBadge
                    status={
                      selectedCustomer.status_pelanggan === 'Nonaktif'
                        ? 'Nonaktif'
                        : paidInPeriod >= nominalTagihan && nominalTagihan > 0
                          ? 'Lunas'
                          : paidInPeriod > 0
                            ? 'Sebagian'
                            : 'Belum Bayar'
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* Period */}
          {mode === 'single' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Periode Bulan</label>
                <select
                  value={bulan}
                  onChange={(e) => setBulan(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {NAMA_BULAN.map((nama, idx) => (
                    <option key={nama} value={idx + 1}>
                      {nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Periode Tahun</label>
                <select
                  value={tahun}
                  onChange={(e) => setTahun(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white font-mono tabular-nums"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-3 p-4 rounded-xl border border-blue-200 bg-blue-50/40">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Dari Periode</label>
                  <div className="flex gap-2">
                    <select
                      value={bulan}
                      onChange={(e) => setBulan(Number(e.target.value))}
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      {NAMA_BULAN.map((nama, idx) => (
                        <option key={nama} value={idx + 1}>
                          {nama}
                        </option>
                      ))}
                    </select>
                    <select
                      value={tahun}
                      onChange={(e) => setTahun(Number(e.target.value))}
                      className="w-24 px-2.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white font-mono tabular-nums"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Sampai Periode</label>
                  <div className="flex gap-2">
                    <select
                      value={endBulan}
                      onChange={(e) => setEndBulan(Number(e.target.value))}
                      className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                    >
                      {NAMA_BULAN.map((nama, idx) => (
                        <option key={nama} value={idx + 1}>
                          {nama}
                        </option>
                      ))}
                    </select>
                    <select
                      value={endTahun}
                      onChange={(e) => setEndTahun(Number(e.target.value))}
                      className="w-24 px-2.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white font-mono tabular-nums"
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {selectedCustomer && (
                rangeInvalid ? (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    Periode akhir harus sama atau lebih besar dari periode awal.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {rangePreview.map((item) => (
                        <span
                          key={`${item.tahun}-${item.bulan}`}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                            item.lunas
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 line-through decoration-emerald-400'
                              : item.paid > 0
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : 'bg-white border-blue-200 text-[#0B1F44]'
                          }`}
                        >
                          {NAMA_BULAN_SINGKAT[item.bulan - 1]} {item.tahun}
                          {item.lunas && ' (Lunas)'}
                        </span>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={skipAlreadyPaid}
                        onChange={(e) => setSkipAlreadyPaid(e.target.checked)}
                        className="rounded border-slate-300 text-[#1D6FEB]"
                      />
                      <span>
                        Lewati bulan yang sudah lunas
                        {rangeSkippedCount > 0 ? ` (${rangeSkippedCount} bulan dilewati)` : ''}
                      </span>
                    </label>
                    <div className="flex items-center justify-between pt-2.5 border-t border-blue-200/70 text-sm">
                      <span className="text-slate-600">
                        Akan dicatat: <strong className="text-[#0B1F44]">{payableRangeItems.length} bulan</strong>
                      </span>
                      <span className="font-mono tabular-nums font-extrabold text-[#0B1F44]">
                        Total {formatRupiah(rangeTotalPay)}
                      </span>
                    </div>
                  </>
                )
              )}
            </div>
          )}

          {/* Warning if already paid (Single Mode) */}
          {isAlreadyLunas && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <div className="font-bold">Pelanggan sudah LUNAS untuk periode {formatPeriode(bulan, tahun)}</div>
                  <div className="mt-0.5">
                    Total pembayaran tercatat: <span className="font-mono font-bold">{formatRupiah(paidInPeriod)}</span>.
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmExtra}
                  onChange={(e) => setConfirmExtra(e.target.checked)}
                  className="rounded border-amber-400 text-amber-600"
                />
                <span className="font-medium">Saya tetap ingin mencatat pembayaran tambahan.</span>
              </label>
            </div>
          )}

          {/* Amounts */}
          {mode === 'single' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nominal Tagihan (Rp) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={nominalTagihan}
                  onChange={(e) => setNominalTagihan(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nominal Pembayaran (Rp) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={nominalPembayaran}
                  onChange={(e) => setNominalPembayaran(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tarif per Bulan (Rp) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={nominalTagihan}
                  onChange={(e) => setNominalTagihan(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Total Pembayaran (Otomatis)
                </label>
                <input
                  type="text"
                  disabled
                  value={formatRupiah(rangeTotalPay)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-100 text-[#0B1F44] font-bold text-sm font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          {/* Date, Time, Method, Receiver */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal & Jam Pembayaran (WIB)
              </label>
              <input
                type="text"
                disabled
                value={`${wibNow.tanggal} · ${wibNow.waktu}`}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-100 text-slate-600 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Metode Pembayaran
              </label>
              <select
                value={metode}
                onChange={(e) => setMetode(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Penerima / Penagih
              </label>
              <select
                value={receiverEmail}
                onChange={(e) => setReceiverEmail(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              >
                {activeAdmins.map((adm) => (
                  <option key={adm.id_admin || adm.email_admin} value={adm.email_admin}>
                    {adm.nama_admin}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ID Transaksi
              </label>
              <input
                type="text"
                disabled
                value="Dibuat otomatis oleh server"
                className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-100 text-slate-500 text-sm italic"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Catatan Pembayaran
            </label>
            <textarea
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Catatan tambahan (opsional)..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={
                isSubmitting ||
                !selectedCustomer ||
                (mode === 'range' && (rangeInvalid || payableRangeItems.length === 0))
              }
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {isSubmitting
                ? 'Menyimpan ke Spreadsheet...'
                : mode === 'range'
                  ? `Simpan ${payableRangeItems.length} Bulan Pembayaran`
                  : 'Simpan Pembayaran'}
            </button>
          </div>
        </form>

        {/* Side Column: Recent Transactions */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-[#0B1F44]">Transaksi Terakhir</h2>
            <p className="text-xs text-slate-500">Klik baris untuk mencetak kuitansi</p>
          </div>
          {recentPayments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Belum ada transaksi yang tercatat.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentPayments.map((tx) => (
                <button
                  key={tx.id_transaksi}
                  type="button"
                  onClick={() => onViewReceipt(tx)}
                  className="w-full text-left px-5 py-3.5 hover:bg-blue-50/50 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#0B1F44] truncate">
                      {tx.nama_pelanggan}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      {tx.id_transaksi} · Port {tx.nomor_port}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {formatPeriode(tx.periode_bulan, tx.periode_tahun)} · {tx.metode_pembayaran}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono tabular-nums font-bold text-emerald-700">
                      {formatRupiah(tx.nominal_pembayaran)}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#1D6FEB] font-medium mt-1">
                      <Receipt className="w-3 h-3" /> Kuitansi
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

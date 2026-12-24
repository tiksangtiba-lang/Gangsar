import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarRange, CheckCircle2, Loader2 } from 'lucide-react';
import { ModalShell } from './UiPrimitives';
import type { AdminUser, PaymentMethod, Pelanggan, Pembayaran } from '../types';
import {
  buildPeriodRange,
  formatPeriode,
  formatRupiah,
  getWibCurrent,
  NAMA_BULAN,
  NAMA_BULAN_SINGKAT,
} from '../utils/format';

export interface SinglePayPayload {
  id_pelanggan: string;
  periode_bulan: number;
  periode_tahun: number;
  nominal_tagihan: number;
  nominal_pembayaran: number;
  metode_pembayaran: PaymentMethod;
  nama_penerima: string;
  email_penerima: string;
  catatan: string;
  idempotencyKey: string;
  confirmExtra: boolean;
}

export interface BatchPayPayload {
  id_pelanggan: string;
  periods: Array<{
    periode_bulan: number;
    periode_tahun: number;
    nominal_pembayaran: number;
  }>;
  nominal_tagihan: number;
  metode_pembayaran: PaymentMethod;
  nama_penerima: string;
  email_penerima: string;
  catatan: string;
  idempotencyKey: string;
  skipAlreadyPaid: boolean;
  confirmExtra: boolean;
}

interface PaymentModalProps {
  open: boolean;
  customer: Pelanggan | null;
  defaultBulan: number;
  defaultTahun: number;
  allPayments: Pembayaran[];
  admins: AdminUser[];
  currentAdmin: AdminUser;
  onClose: () => void;
  onSubmit: (payload: SinglePayPayload) => Promise<void>;
  onSubmitBatch: (payload: BatchPayPayload) => Promise<void>;
}

const METHODS: PaymentMethod[] = ['Tunai', 'Transfer Bank', 'E-Wallet', 'Lainnya'];

function makeIdempotencyKey() {
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PaymentModal({
  open,
  customer,
  defaultBulan,
  defaultTahun,
  allPayments,
  admins,
  currentAdmin,
  onClose,
  onSubmit,
  onSubmitBatch,
}: PaymentModalProps) {
  const wibNow = getWibCurrent();
  const activeAdmins = useMemo(() => {
    const active = admins.filter((a) => a.status_admin === 'Aktif');
    if (active.length === 0) return [currentAdmin];
    const hasCurrent = active.some((a) => a.email_admin === currentAdmin.email_admin);
    return hasCurrent ? active : [currentAdmin, ...active];
  }, [admins, currentAdmin]);

  const [mode, setMode] = useState<'single' | 'range'>('single');
  const [bulan, setBulan] = useState(defaultBulan);
  const [tahun, setTahun] = useState(defaultTahun);
  const [endBulan, setEndBulan] = useState(defaultBulan);
  const [endTahun, setEndTahun] = useState(defaultTahun);
  const [skipAlreadyPaid, setSkipAlreadyPaid] = useState(true);
  const [nominalTagihan, setNominalTagihan] = useState(0);
  const [nominalPembayaran, setNominalPembayaran] = useState(0);
  const [metode, setMetode] = useState<PaymentMethod>('Tunai');
  const [receiverEmail, setReceiverEmail] = useState(currentAdmin.email_admin);
  const [catatan, setCatatan] = useState('');
  const [confirmExtra, setConfirmExtra] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey());

  useEffect(() => {
    if (open && customer) {
      setMode('single');
      setBulan(defaultBulan);
      setTahun(defaultTahun);
      const nextMonth = defaultBulan === 12 ? 1 : defaultBulan + 1;
      const nextYear = defaultBulan === 12 ? defaultTahun + 1 : defaultTahun;
      setEndBulan(nextMonth);
      setEndTahun(nextYear);
      setSkipAlreadyPaid(true);
      setNominalTagihan(customer.biaya_bulanan);
      const alreadyPaid = allPayments
        .filter(
          (p) =>
            String(p.id_pelanggan).trim() === String(customer.id_pelanggan).trim() &&
            Number(p.periode_bulan) === defaultBulan &&
            Number(p.periode_tahun) === defaultTahun
        )
        .reduce((s, p) => s + Number(p.nominal_pembayaran || 0), 0);
      const sisa = Math.max(0, customer.biaya_bulanan - alreadyPaid);
      setNominalPembayaran(sisa > 0 ? sisa : customer.biaya_bulanan);
      setMetode('Tunai');
      setReceiverEmail(currentAdmin.email_admin);
      setCatatan('');
      setConfirmExtra(false);
      setError(null);
      idempotencyKeyRef.current = makeIdempotencyKey();
    }
  }, [open, customer, defaultBulan, defaultTahun, allPayments, currentAdmin.email_admin]);

  const paidInPeriod = useMemo(() => {
    if (!customer) return 0;
    return allPayments
      .filter(
        (p) =>
          String(p.id_pelanggan).trim() === String(customer.id_pelanggan).trim() &&
          Number(p.periode_bulan) === bulan &&
          Number(p.periode_tahun) === tahun
      )
      .reduce((s, p) => s + Number(p.nominal_pembayaran || 0), 0);
  }, [customer, allPayments, bulan, tahun]);

  const rangePreview = useMemo(() => {
    if (mode !== 'range' || !customer) return [];
    const list = buildPeriodRange(bulan, tahun, endBulan, endTahun, 24);
    const custKey = String(customer.id_pelanggan).trim();
    return list.map((p) => {
      const paid = allPayments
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
  }, [mode, customer, bulan, tahun, endBulan, endTahun, allPayments, nominalTagihan, skipAlreadyPaid]);

  const payableRangeItems = useMemo(
    () => rangePreview.filter((item) => item.payNow > 0),
    [rangePreview]
  );
  const rangeTotalPay = useMemo(
    () => payableRangeItems.reduce((s, item) => s + item.payNow, 0),
    [payableRangeItems]
  );
  const rangeInvalid = mode === 'range' && rangePreview.length === 0;
  const rangeSkippedCount = rangePreview.filter((i) => i.lunas && skipAlreadyPaid).length;

  const isAlreadyLunas = mode === 'single' && nominalTagihan > 0 && paidInPeriod >= nominalTagihan;
  const remaining = Math.max(0, nominalTagihan - paidInPeriod);

  const years = useMemo(() => {
    const base = wibNow.tahun;
    return [base - 2, base - 1, base, base + 1, base + 2];
  }, [wibNow.tahun]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || isSubmitting) return;
    setError(null);

    const selectedReceiver =
      activeAdmins.find((a) => a.email_admin === receiverEmail) || currentAdmin;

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
        await onSubmitBatch({
          id_pelanggan: customer.id_pelanggan,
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
        `Pelanggan sudah LUNAS untuk periode ${formatPeriode(bulan, tahun)}. Centang konfirmasi di bawah untuk menerima pembayaran tambahan.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        id_pelanggan: customer.id_pelanggan,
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pembayaran.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!customer) return null;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Catat Pembayaran Tagihan"
      subtitle={`${customer.id_pelanggan} · ${customer.nama_pelanggan} · Port ${customer.nomor_port}`}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Customer Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#F4F7FB] border border-slate-200 text-xs">
          <div>
            <div className="text-slate-500">ID Pelanggan</div>
            <div className="font-mono font-semibold text-[#0B1F44] mt-0.5">{customer.id_pelanggan}</div>
          </div>
          <div>
            <div className="text-slate-500">Nomor Port</div>
            <div className="font-mono font-semibold text-[#0B1F44] mt-0.5">{customer.nomor_port}</div>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <div className="text-slate-500">Paket WiFi</div>
            <div className="font-semibold text-[#0B1F44] mt-0.5 truncate">{customer.paket_wifi}</div>
          </div>
        </div>

        {/* Mode Toggle: 1 Bulan vs Rentang Bulan */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setMode('single');
              setError(null);
            }}
            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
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
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
              mode === 'range'
                ? 'bg-[#1D6FEB] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarRange className="w-3.5 h-3.5" />
            Rentang Bulan
          </button>
        </div>

        {/* Period Selection */}
        {mode === 'single' ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Periode Bulan
              </label>
              <select
                value={bulan}
                onChange={(e) => setBulan(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
              >
                {NAMA_BULAN.map((label, idx) => (
                  <option key={label} value={idx + 1}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Periode Tahun
              </label>
              <select
                value={tahun}
                onChange={(e) => setTahun(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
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
          <div className="space-y-3 p-3.5 rounded-xl border border-blue-200 bg-blue-50/40">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Dari Bulan
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={bulan}
                    onChange={(e) => setBulan(Number(e.target.value))}
                    className="flex-1 min-w-0 px-2 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    {NAMA_BULAN.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={tahun}
                    onChange={(e) => setTahun(Number(e.target.value))}
                    className="w-20 px-2 py-2 rounded-lg border border-slate-300 text-xs bg-white font-mono"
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
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Sampai Bulan
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={endBulan}
                    onChange={(e) => setEndBulan(Number(e.target.value))}
                    className="flex-1 min-w-0 px-2 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    {NAMA_BULAN.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={endTahun}
                    onChange={(e) => setEndTahun(Number(e.target.value))}
                    className="w-20 px-2 py-2 rounded-lg border border-slate-300 text-xs bg-white font-mono"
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

            {rangeInvalid ? (
              <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                Periode akhir harus sama atau lebih besar dari periode awal.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {rangePreview.map((item) => (
                    <span
                      key={`${item.tahun}-${item.bulan}`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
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
                <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer select-none">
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
                <div className="flex items-center justify-between pt-2 border-t border-blue-200/70 text-xs">
                  <span className="text-slate-600">
                    Akan dicatat: <strong className="text-[#0B1F44]">{payableRangeItems.length} bulan</strong>
                  </span>
                  <span className="font-mono tabular-nums font-extrabold text-[#0B1F44]">
                    Total {formatRupiah(rangeTotalPay)}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Existing Payment Status Banner (Single Mode) */}
        {isAlreadyLunas ? (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <div className="font-bold">Peringatan: Sudah Lunas</div>
                <div className="mt-0.5">
                  Pelanggan sudah membayar <span className="font-mono font-semibold">{formatRupiah(paidInPeriod)}</span> untuk periode {formatPeriode(bulan, tahun)}.
                </div>
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmExtra}
                onChange={(e) => setConfirmExtra(e.target.checked)}
                className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
              />
              <span className="font-medium">Saya mengonfirmasi penerimaan pembayaran tambahan.</span>
            </label>
          </div>
        ) : mode === 'single' && paidInPeriod > 0 ? (
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
            <span>Sudah masuk sebagian: <strong className="font-mono">{formatRupiah(paidInPeriod)}</strong></span>
            <span>Sisa: <strong className="font-mono">{formatRupiah(remaining)}</strong></span>
          </div>
        ) : null}

        {/* Amounts */}
        {mode === 'single' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nominal Tagihan (Rp)
              </label>
              <input
                type="number"
                min={1}
                value={nominalTagihan}
                onChange={(e) => setNominalTagihan(Number(e.target.value))}
                required
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nominal Pembayaran (Rp)
              </label>
              <input
                type="number"
                min={1}
                value={nominalPembayaran}
                onChange={(e) => setNominalPembayaran(Number(e.target.value))}
                required
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tarif per Bulan (Rp)
              </label>
              <input
                type="number"
                min={1}
                value={nominalTagihan}
                onChange={(e) => setNominalTagihan(Number(e.target.value))}
                required
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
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

        {/* Method & Receiver */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Metode Pembayaran
            </label>
            <select
              value={metode}
              onChange={(e) => setMetode(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
            >
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Penerima / Penagih
            </label>
            <select
              value={receiverEmail}
              onChange={(e) => setReceiverEmail(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
            >
              {activeAdmins.map((adm) => (
                <option key={adm.id_admin || adm.email_admin} value={adm.email_admin}>
                  {adm.nama_admin}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Server WIB Notice */}
        <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2 px-1">
          <span>ID Transaksi dibuat otomatis oleh server</span>
          <span className="font-mono tabular-nums">{wibNow.tanggal} · {wibNow.waktu}</span>
        </div>

        {/* Notes */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Catatan Pembayaran (Opsional)
          </label>
          <textarea
            rows={2}
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Contoh: Titip via tetangga / bukti transfer BCA..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
          />
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSubmitting || (mode === 'range' && (rangeInvalid || payableRangeItems.length === 0))}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            {isSubmitting
              ? 'Menyimpan...'
              : mode === 'range'
                ? `Simpan ${payableRangeItems.length} Bulan`
                : 'Simpan Pembayaran'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

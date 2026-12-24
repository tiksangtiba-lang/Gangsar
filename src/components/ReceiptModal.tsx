import { useEffect } from 'react';
import { Download, LogOut, Printer, Share2, X } from 'lucide-react';
import type { Pelanggan, Pembayaran, Pengaturan } from '../types';
import {
  buildReceiptText,
  buildWhatsappShareUrl,
  exportReceiptPdf,
  formatPeriode,
  formatRupiah,
} from '../utils/format';

interface ReceiptModalProps {
  open: boolean;
  payment: Pembayaran | null;
  batchPayments?: Pembayaran[];
  customer?: Pelanggan | null;
  totalPaidPeriod?: number;
  pengaturan: Pengaturan;
  onClose: () => void;
}

export function ReceiptModal({
  open,
  payment,
  batchPayments,
  customer,
  totalPaidPeriod,
  pengaturan,
  onClose,
}: ReceiptModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !payment) return null;

  const isBatch = Boolean(batchPayments && batchPayments.length > 1);
  const items = isBatch ? batchPayments! : [payment];
  const first = items[0];
  const last = items[items.length - 1];

  const totalAmount = isBatch
    ? items.reduce((s, p) => s + (Number(p.nominal_pembayaran) || 0), 0)
    : payment.nominal_pembayaran;
  const totalTagihanBatch = isBatch
    ? items.reduce((s, p) => s + (Number(p.nominal_tagihan) || 0), 0)
    : payment.nominal_tagihan;

  const totalPaid = isBatch
    ? totalAmount
    : typeof totalPaidPeriod === 'number'
      ? totalPaidPeriod
      : payment.nominal_pembayaran;
  const statusLabel = totalPaid >= totalTagihanBatch ? 'LUNAS' : 'SEBAGIAN';

  const trxDisplay = isBatch
    ? `${first.id_transaksi} – ${last.id_transaksi}`
    : payment.id_transaksi;
  const periodeDisplay = isBatch
    ? `${formatPeriode(first.periode_bulan, first.periode_tahun)} s.d. ${formatPeriode(last.periode_bulan, last.periode_tahun)} (${items.length} bln)`
    : formatPeriode(payment.periode_bulan, payment.periode_tahun);

  const syntheticForExport: Pembayaran = isBatch
    ? {
        ...first,
        id_transaksi: trxDisplay,
        nominal_tagihan: totalTagihanBatch,
        nominal_pembayaran: totalAmount,
        catatan:
          payment.catatan ||
          `Pembayaran ${items.length} bulan: ${items.map((i) => formatPeriode(i.periode_bulan, i.periode_tahun)).join(', ')}`,
      }
    : payment;

  const waText = isBatch
    ? [
        (pengaturan.nama_usaha || 'GANGSAR NET').toUpperCase(),
        'BUKTI PEMBAYARAN WIFI',
        '------------------------------',
        `Nomor Transaksi: ${trxDisplay}`,
        `Nama Pelanggan: ${first.nama_pelanggan}`,
        `Nomor Port: ${first.nomor_port}`,
        `Periode: ${periodeDisplay}`,
        `Total Dibayar: ${formatRupiah(totalAmount)}`,
        `Tanggal: ${first.tanggal_pembayaran}`,
        `Waktu: ${first.waktu_pembayaran}`,
        `Metode: ${first.metode_pembayaran}`,
        `Penerima: ${first.nama_penerima}`,
        `Status: ${statusLabel}`,
        '------------------------------',
        pengaturan.catatan_kuitansi || 'Terima kasih telah menggunakan layanan Gangsar NET.',
      ].join('\n')
    : buildReceiptText(payment, statusLabel, pengaturan);
  const waUrl = buildWhatsappShareUrl(customer?.nomor_whatsapp || '', waText);

  const handlePrint = () => {
    window.print();
  };

  const handleSavePdf = () => {
    exportReceiptPdf(syntheticForExport, statusLabel, pengaturan);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md max-h-[calc(100vh-1.5rem)] flex flex-col overflow-hidden print-area">
        {/* Pinned Header Bar (hidden on print) */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3 border-b border-slate-200 bg-slate-50 no-print">
          <span className="text-sm font-bold text-[#0B1F44]">
            {isBatch ? `Bukti Pembayaran (${items.length} Bulan)` : 'Bukti Pembayaran WiFi'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors"
            aria-label="Keluar dari kuitansi"
          >
            <X className="w-4 h-4" />
            <span>Tutup</span>
          </button>
        </div>

        {/* Scrollable Receipt Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 print:overflow-visible print:p-0">
          <div className="rounded-xl overflow-hidden border border-slate-200">
            <div className="bg-[#0B1F44] text-white px-5 py-4 text-center">
              <div className="text-lg font-extrabold tracking-wide uppercase">
                {pengaturan.nama_usaha || 'GANGSAR NET'}
              </div>
              <div className="text-xs font-semibold text-blue-200 tracking-wider mt-0.5">
                BUKTI PEMBAYARAN WIFI
              </div>
              {pengaturan.alamat_usaha && (
                <div className="text-[11px] text-blue-100/75 mt-1">{pengaturan.alamat_usaha}</div>
              )}
              {pengaturan.nomor_whatsapp && (
                <div className="text-[11px] text-blue-100/75 font-mono tabular-nums">
                  WA: {pengaturan.nomor_whatsapp}
                </div>
              )}
            </div>

            <div className="px-5 py-2.5 bg-white divide-y divide-slate-100 text-sm">
              {[
                { label: 'Nomor Transaksi', value: trxDisplay, mono: true },
                { label: 'Nama Pelanggan', value: first.nama_pelanggan },
                { label: 'Nomor Port', value: first.nomor_port, mono: true },
                { label: 'Periode', value: periodeDisplay },
                { label: isBatch ? 'Total Dibayar' : 'Nominal', value: formatRupiah(totalAmount), mono: true, bold: true },
                { label: 'Tanggal', value: first.tanggal_pembayaran, mono: true },
                { label: 'Waktu', value: first.waktu_pembayaran, mono: true },
                { label: 'Metode', value: first.metode_pembayaran },
                { label: 'Penerima', value: first.nama_penerima },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4 py-2">
                  <span className="text-slate-500 text-xs">{row.label}</span>
                  <span
                    className={`text-right text-slate-900 ${
                      row.bold ? 'font-bold text-base text-[#0B1F44]' : 'font-semibold text-xs'
                    } ${row.mono ? 'font-mono tabular-nums' : ''}`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}

              {isBatch && (
                <div className="py-2 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1">Rincian per Bulan</div>
                  {items.map((tx) => (
                    <div key={tx.id_transaksi} className="flex items-center justify-between text-[11px] text-slate-700">
                      <span>
                        <span className="font-mono text-slate-400 mr-1.5">{tx.id_transaksi}</span>
                        {formatPeriode(tx.periode_bulan, tx.periode_tahun)}
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatRupiah(tx.nominal_pembayaran)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-slate-500 text-xs">Status</span>
                <span
                  className={`inline-flex px-2.5 py-0.5 rounded-md border text-xs font-extrabold tracking-wide ${
                    statusLabel === 'LUNAS'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {statusLabel}
                </span>
              </div>

              {first.catatan && (
                <div className="py-2 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Catatan: </span>
                  {first.catatan}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-center text-xs text-slate-600">
              {pengaturan.catatan_kuitansi || 'Terima kasih telah menggunakan layanan Gangsar NET.'}
            </div>
          </div>
        </div>

        {/* Pinned Action Footer (always visible on screen, hidden on print) */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 bg-slate-50 border-t border-slate-200 space-y-2 no-print">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#0B1F44] hover:bg-[#112D5E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              Cetak
            </button>
            <button
              type="button"
              onClick={handleSavePdf}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              Simpan PDF
            </button>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              Bagikan WA
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar (Selesai Tanpa Cetak)
          </button>
        </div>
      </div>
    </div>
  );
}

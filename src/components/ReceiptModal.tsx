import { Download, Printer, Share2, X } from 'lucide-react';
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
  customer?: Pelanggan | null;
  totalPaidPeriod?: number;
  pengaturan: Pengaturan;
  onClose: () => void;
}

export function ReceiptModal({
  open,
  payment,
  customer,
  totalPaidPeriod,
  pengaturan,
  onClose,
}: ReceiptModalProps) {
  if (!open || !payment) return null;

  const totalPaid = typeof totalPaidPeriod === 'number' ? totalPaidPeriod : payment.nominal_pembayaran;
  const statusLabel = totalPaid >= payment.nominal_tagihan ? 'LUNAS' : 'SEBAGIAN';
  const waText = buildReceiptText(payment, statusLabel, pengaturan);
  const waUrl = buildWhatsappShareUrl(customer?.nomor_whatsapp || '', waText);

  const handlePrint = () => {
    window.print();
  };

  const handleSavePdf = () => {
    exportReceiptPdf(payment, statusLabel, pengaturan);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px] overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden print-area">
        {/* Header bar (hidden on print) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 no-print">
          <span className="text-sm font-bold text-[#0B1F44]">Bukti Pembayaran WiFi</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
            aria-label="Tutup kuitansi"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Receipt Body */}
        <div className="p-6">
          <div className="rounded-xl overflow-hidden border border-slate-200">
            <div className="bg-[#0B1F44] text-white px-5 py-5 text-center">
              <div className="text-lg font-extrabold tracking-wide uppercase">
                {pengaturan.nama_usaha || 'GANGSAR NET'}
              </div>
              <div className="text-xs font-semibold text-blue-200 tracking-wider mt-1">
                BUKTI PEMBAYARAN WIFI
              </div>
              {pengaturan.alamat_usaha && (
                <div className="text-[11px] text-blue-100/75 mt-1.5">{pengaturan.alamat_usaha}</div>
              )}
              {pengaturan.nomor_whatsapp && (
                <div className="text-[11px] text-blue-100/75 font-mono tabular-nums">
                  WA: {pengaturan.nomor_whatsapp}
                </div>
              )}
            </div>

            <div className="px-5 py-4 bg-white divide-y divide-slate-100 text-sm">
              {[
                { label: 'Nomor Transaksi', value: payment.id_transaksi, mono: true },
                { label: 'Nama Pelanggan', value: payment.nama_pelanggan },
                { label: 'Nomor Port', value: payment.nomor_port, mono: true },
                { label: 'Periode', value: formatPeriode(payment.periode_bulan, payment.periode_tahun) },
                { label: 'Nominal', value: formatRupiah(payment.nominal_pembayaran), mono: true, bold: true },
                { label: 'Tanggal', value: payment.tanggal_pembayaran, mono: true },
                { label: 'Waktu', value: payment.waktu_pembayaran, mono: true },
                { label: 'Metode', value: payment.metode_pembayaran },
                { label: 'Penerima', value: payment.nama_penerima },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4 py-2.5">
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

              <div className="flex items-center justify-between gap-4 py-3">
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

              {payment.catatan && (
                <div className="py-2.5 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Catatan: </span>
                  {payment.catatan}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 text-center text-xs text-slate-600">
              {pengaturan.catatan_kuitansi || 'Terima kasih telah menggunakan layanan Gangsar NET.'}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-5 no-print">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#0B1F44] hover:bg-[#112D5E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Kuitansi
            </button>
            <button
              type="button"
              onClick={handleSavePdf}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Simpan PDF
            </button>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              Bagikan WA
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

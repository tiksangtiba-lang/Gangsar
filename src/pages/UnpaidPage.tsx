import { useMemo, useState } from 'react';
import { CheckCircle2, CreditCard, MessageCircle, Search } from 'lucide-react';
import type { AppSnapshot, CustomerPeriodSummary } from '../types';
import {
  buildWhatsappShareUrl,
  computeCustomerPeriodSummary,
  formatPeriode,
  formatRupiah,
  NAMA_BULAN,
} from '../utils/format';
import { EmptyState, StatusBadge } from '../components/UiPrimitives';

interface UnpaidPageProps {
  data: AppSnapshot;
  selectedBulan: number;
  selectedTahun: number;
  onPeriodChange: (bulan: number, tahun: number) => void;
  onQuickPay: (summary: CustomerPeriodSummary) => void;
}

export function UnpaidPage({
  data,
  selectedBulan,
  selectedTahun,
  onPeriodChange,
  onQuickPay,
}: UnpaidPageProps) {
  const [search, setSearch] = useState('');

  const yearOptions = useMemo(() => {
    const base = data.serverTimeWib.tahun;
    return [base - 2, base - 1, base, base + 1];
  }, [data.serverTimeWib.tahun]);

  const unpaidList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computeCustomerPeriodSummary(data.pelanggan, data.pembayaran, selectedBulan, selectedTahun)
      .filter((s) => s.status === 'Belum Bayar' || s.status === 'Sebagian')
      .filter((s) => {
        if (!q) return true;
        return [s.customer.nama_pelanggan, s.customer.nomor_port, s.customer.id_pelanggan]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.customer.nomor_port.localeCompare(b.customer.nomor_port, undefined, { numeric: true }));
  }, [data.pelanggan, data.pembayaran, selectedBulan, selectedTahun, search]);

  const totalSisa = useMemo(
    () => unpaidList.reduce((sum, item) => sum + item.sisaTagihan, 0),
    [unpaidList]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            Pelanggan Belum Bayar
          </h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {unpaidList.length} pelanggan belum lunas · Total sisa tagihan{' '}
            <span className="font-mono font-bold text-red-700">{formatRupiah(totalSisa)}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <select
            value={selectedBulan}
            onChange={(e) => onPeriodChange(Number(e.target.value), selectedTahun)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium"
          >
            {NAMA_BULAN.map((nama, idx) => (
              <option key={nama} value={idx + 1}>
                {nama}
              </option>
            ))}
          </select>
          <select
            value={selectedTahun}
            onChange={(e) => onPeriodChange(selectedBulan, Number(e.target.value))}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums font-medium"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pelanggan, port, atau ID..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {unpaidList.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Tidak ada tunggakan pada periode ini"
            description={`Semua pelanggan aktif pada ${formatPeriode(selectedBulan, selectedTahun)} sudah lunas atau belum ada pelanggan aktif yang ditambahkan.`}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Pelanggan</th>
                  <th className="text-left font-semibold px-3 py-3">Port</th>
                  <th className="text-right font-semibold px-3 py-3">Tagihan</th>
                  <th className="text-right font-semibold px-3 py-3">Sudah Dibayar</th>
                  <th className="text-right font-semibold px-3 py-3">Sisa Tagihan</th>
                  <th className="text-left font-semibold px-3 py-3">Status</th>
                  <th className="text-right font-semibold px-4 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unpaidList.map((item) => {
                  const c = item.customer;
                  const waMessage = [
                    `Halo Bapak/Ibu ${c.nama_pelanggan},`,
                    `Kami dari ${data.pengaturan.nama_usaha || 'Gangsar NET'} menginformasikan tagihan WiFi periode ${formatPeriode(selectedBulan, selectedTahun)} (Port ${c.nomor_port}):`,
                    `Tagihan: ${formatRupiah(item.totalTagihan)}`,
                    item.totalDibayar > 0 ? `Sudah dibayar: ${formatRupiah(item.totalDibayar)}` : '',
                    `Sisa tagihan: ${formatRupiah(item.sisaTagihan)}`,
                    '',
                    'Terima kasih atas kerja samanya.',
                  ]
                    .filter(Boolean)
                    .join('\n');

                  return (
                    <tr key={c.id_pelanggan} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#0B1F44]">{c.nama_pelanggan}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.paket_wifi} {c.nomor_whatsapp ? `· ${c.nomor_whatsapp}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono font-semibold">{c.nomor_port}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatRupiah(item.totalTagihan)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatRupiah(item.totalDibayar)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-red-700 whitespace-nowrap">
                        {formatRupiah(item.sisaTagihan)}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onQuickPay(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Bayar
                          </button>
                          {c.nomor_whatsapp && (
                            <a
                              href={buildWhatsappShareUrl(c.nomor_whatsapp, waMessage)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Ingatkan WA
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

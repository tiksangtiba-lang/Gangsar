import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AppSnapshot } from '../types';
import {
  computeCustomerPeriodSummary,
  exportReportPdf,
  exportToExcel,
  formatPeriode,
  formatRupiah,
  NAMA_BULAN,
  NAMA_BULAN_SINGKAT,
} from '../utils/format';

type ReportTab =
  | 'harian'
  | 'bulanan'
  | 'tahunan'
  | 'penagih'
  | 'tunggakan'
  | 'pembayaran'
  | 'rekap';

interface ReportsPageProps {
  data: AppSnapshot;
  selectedBulan: number;
  selectedTahun: number;
  onPeriodChange: (bulan: number, tahun: number) => void;
}

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'bulanan', label: 'Bulanan' },
  { id: 'harian', label: 'Harian' },
  { id: 'tahunan', label: 'Tahunan' },
  { id: 'penagih', label: 'Per Penagih' },
  { id: 'tunggakan', label: 'Tunggakan' },
  { id: 'pembayaran', label: 'Pembayaran Pelanggan' },
  { id: 'rekap', label: 'Rekap Pelanggan' },
];

export function ReportsPage({
  data,
  selectedBulan,
  selectedTahun,
  onPeriodChange,
}: ReportsPageProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('bulanan');

  const yearOptions = useMemo(() => {
    const base = data.serverTimeWib.tahun;
    return [base - 2, base - 1, base, base + 1];
  }, [data.serverTimeWib.tahun]);

  const summaries = useMemo(
    () => computeCustomerPeriodSummary(data.pelanggan, data.pembayaran, selectedBulan, selectedTahun),
    [data.pelanggan, data.pembayaran, selectedBulan, selectedTahun]
  );

  const monthPayments = useMemo(
    () =>
      data.pembayaran.filter(
        (p) => Number(p.periode_bulan) === selectedBulan && Number(p.periode_tahun) === selectedTahun
      ),
    [data.pembayaran, selectedBulan, selectedTahun]
  );

  const overview = useMemo(() => {
    const active = summaries.filter((s) => s.customer.status_pelanggan === 'Aktif');
    const totalTagihan = active.reduce((sum, s) => sum + s.totalTagihan, 0);
    const totalDiterima = monthPayments.reduce((sum, p) => sum + Number(p.nominal_pembayaran || 0), 0);
    const totalSisa = active.reduce((sum, s) => sum + s.sisaTagihan, 0);
    const jumlahLunas = active.filter((s) => s.status === 'Lunas').length;
    const jumlahBelumLunas = active.length - jumlahLunas;
    return { totalTagihan, totalDiterima, totalSisa, jumlahLunas, jumlahBelumLunas };
  }, [summaries, monthPayments]);

  const monthlyChartData = useMemo(() => {
    return NAMA_BULAN_SINGKAT.map((label, idx) => {
      const m = idx + 1;
      const total = data.pembayaran
        .filter((p) => Number(p.periode_bulan) === m && Number(p.periode_tahun) === selectedTahun)
        .reduce((s, p) => s + Number(p.nominal_pembayaran || 0), 0);
      return { bulan: label, pendapatan: total };
    });
  }, [data.pembayaran, selectedTahun]);

  const collectorTotals = useMemo(() => {
    const map = new Map<string, { nama: string; transaksi: number; total: number }>();
    monthPayments.forEach((p) => {
      const key = p.nama_penerima || 'Tidak diketahui';
      const entry = map.get(key) || { nama: key, transaksi: 0, total: 0 };
      entry.transaksi += 1;
      entry.total += Number(p.nominal_pembayaran || 0);
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [monthPayments]);

  const dailyTotals = useMemo(() => {
    const map = new Map<string, { tanggal: string; transaksi: number; total: number }>();
    monthPayments.forEach((p) => {
      const key = p.tanggal_pembayaran || '-';
      const entry = map.get(key) || { tanggal: key, transaksi: 0, total: 0 };
      entry.transaksi += 1;
      entry.total += Number(p.nominal_pembayaran || 0);
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  }, [monthPayments]);

  const packageRecap = useMemo(() => {
    const map = new Map<string, { paket: string; aktif: number; nonaktif: number; potensi: number }>();
    data.pelanggan.forEach((c) => {
      const key = c.paket_wifi || 'Lainnya';
      const entry = map.get(key) || { paket: key, aktif: 0, nonaktif: 0, potensi: 0 };
      if (c.status_pelanggan === 'Aktif') {
        entry.aktif += 1;
        entry.potensi += Number(c.biaya_bulanan || 0);
      } else {
        entry.nonaktif += 1;
      }
      map.set(key, entry);
    });
    return Array.from(map.values());
  }, [data.pelanggan]);

  const getActiveReportExport = (): {
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } => {
    switch (activeTab) {
      case 'harian':
        return {
          title: 'Laporan Pendapatan Harian',
          headers: ['Tanggal', 'Jumlah Transaksi', 'Total Pendapatan'],
          rows: dailyTotals.map((d) => [d.tanggal, d.transaksi, formatRupiah(d.total)]),
        };
      case 'tahunan':
        return {
          title: `Laporan Pendapatan Tahunan ${selectedTahun}`,
          headers: ['Bulan', 'Total Pendapatan'],
          rows: monthlyChartData.map((m) => [m.bulan, formatRupiah(m.pendapatan)]),
        };
      case 'penagih':
        return {
          title: 'Laporan Pendapatan Per Penagih',
          headers: ['Nama Penagih', 'Jumlah Transaksi', 'Total Diterima'],
          rows: collectorTotals.map((c) => [c.nama, c.transaksi, formatRupiah(c.total)]),
        };
      case 'tunggakan':
        return {
          title: 'Laporan Tunggakan Pelanggan',
          headers: ['Nama Pelanggan', 'Port', 'Tagihan', 'Dibayar', 'Sisa', 'Status'],
          rows: summaries
            .filter((s) => s.status === 'Belum Bayar' || s.status === 'Sebagian')
            .map((s) => [
              s.customer.nama_pelanggan,
              s.customer.nomor_port,
              formatRupiah(s.totalTagihan),
              formatRupiah(s.totalDibayar),
              formatRupiah(s.sisaTagihan),
              s.status,
            ]),
        };
      case 'pembayaran':
        return {
          title: 'Laporan Pembayaran Pelanggan',
          headers: ['ID Transaksi', 'Pelanggan', 'Port', 'Tanggal', 'Metode', 'Nominal', 'Penerima'],
          rows: monthPayments.map((p) => [
            p.id_transaksi,
            p.nama_pelanggan,
            p.nomor_port,
            p.tanggal_pembayaran,
            p.metode_pembayaran,
            formatRupiah(p.nominal_pembayaran),
            p.nama_penerima,
          ]),
        };
      case 'rekap':
        return {
          title: 'Rekapitulasi Jumlah Pelanggan',
          headers: ['Paket WiFi', 'Aktif', 'Nonaktif', 'Potensi Bulanan'],
          rows: packageRecap.map((r) => [r.paket, r.aktif, r.nonaktif, formatRupiah(r.potensi)]),
        };
      case 'bulanan':
      default:
        return {
          title: 'Laporan Pendapatan Bulanan',
          headers: ['Nama Pelanggan', 'Port', 'Tagihan', 'Dibayar', 'Sisa', 'Status', 'Penerima'],
          rows: summaries.map((s) => [
            s.customer.nama_pelanggan,
            s.customer.nomor_port,
            formatRupiah(s.totalTagihan),
            formatRupiah(s.totalDibayar),
            formatRupiah(s.sisaTagihan),
            s.status,
            s.penerimaTerakhir,
          ]),
        };
    }
  };

  const handleDownloadExcel = () => {
    const rep = getActiveReportExport();
    const sheetRows = rep.rows.map((r) => {
      const obj: Record<string, string | number> = {};
      rep.headers.forEach((h, i) => {
        obj[h] = r[i];
      });
      return obj;
    });
    exportToExcel(
      `Laporan-${activeTab}-${selectedBulan}-${selectedTahun}.xlsx`,
      rep.title,
      sheetRows
    );
  };

  const handleDownloadPdf = () => {
    const rep = getActiveReportExport();
    exportReportPdf({
      title: rep.title,
      subtitle: formatPeriode(selectedBulan, selectedTahun),
      headers: rep.headers,
      rows: rep.rows,
      summary: [
        ['Total Tagihan', formatRupiah(overview.totalTagihan)],
        ['Total Diterima', formatRupiah(overview.totalDiterima)],
        ['Total Sisa', formatRupiah(overview.totalSisa)],
        ['Lunas', String(overview.jumlahLunas)],
        ['Belum Lunas', String(overview.jumlahBelumLunas)],
      ],
      filename: `Laporan-${activeTab}-${selectedBulan}-${selectedTahun}.pdf`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            Laporan Keuangan
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Rekap otomatis periode {formatPeriode(selectedBulan, selectedTahun)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono font-medium"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            PDF
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="print-only pb-4 border-b border-slate-300">
        <div className="text-xl font-extrabold">GANGSAR NET — LAPORAN KEUANGAN</div>
        <div className="text-sm text-slate-600">Periode: {formatPeriode(selectedBulan, selectedTahun)}</div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Tagihan', value: formatRupiah(overview.totalTagihan), color: 'text-[#0B1F44]' },
          { label: 'Total Diterima', value: formatRupiah(overview.totalDiterima), color: 'text-emerald-700' },
          { label: 'Total Sisa Tagihan', value: formatRupiah(overview.totalSisa), color: 'text-red-700' },
          { label: 'Pelanggan Lunas', value: `${overview.jumlahLunas} orang`, color: 'text-emerald-700' },
          { label: 'Belum Lunas', value: `${overview.jumlahBelumLunas} orang`, color: 'text-amber-700' },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500 font-medium">{item.label}</div>
            <div className={`text-lg font-extrabold font-mono tabular-nums mt-1 ${item.color}`}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Report Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto no-print">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-[#0B1F44] shadow-sm'
                : 'text-slate-600 hover:text-[#0B1F44]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Report Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden print-area">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0B1F44]">
            {getActiveReportExport().title}
          </h2>
          <span className="text-xs text-slate-500">{formatPeriode(selectedBulan, selectedTahun)}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                {getActiveReportExport().headers.map((h) => (
                  <th key={h} className="text-left font-semibold px-4 py-3 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {getActiveReportExport().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={getActiveReportExport().headers.length}
                    className="px-4 py-10 text-center text-xs text-slate-400"
                  >
                    Belum ada data untuk laporan pada periode ini.
                  </td>
                </tr>
              ) : (
                getActiveReportExport().rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-4 py-2.5 whitespace-nowrap ${
                          typeof cell === 'string' && cell.startsWith('Rp')
                            ? 'font-mono tabular-nums font-semibold text-slate-900'
                            : 'text-slate-700'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Monthly Revenue Chart */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <h2 className="text-base font-bold text-[#0B1F44] mb-1">
          Grafik Pendapatan Bulanan ({selectedTahun})
        </h2>
        <p className="text-xs text-slate-500 mb-4">Total kas diterima per bulan</p>
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="bulan" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}jt` : `${v / 1000}rb`)}
              />
              <Tooltip formatter={(val: unknown) => [formatRupiah(Number(val)), 'Pendapatan']} />
              <Bar dataKey="pendapatan" fill="#0B1F44" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

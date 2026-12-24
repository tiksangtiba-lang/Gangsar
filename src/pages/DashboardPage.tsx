import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Receipt,
  TrendingUp,
  UserCheck,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ActivePage, AppSnapshot, CustomerPeriodSummary, Pembayaran } from '../types';
import {
  computeCustomerPeriodSummary,
  formatPeriode,
  formatRupiah,
  NAMA_BULAN,
  NAMA_BULAN_SINGKAT,
} from '../utils/format';
import { EmptyState, StatusBadge } from '../components/UiPrimitives';

interface DashboardPageProps {
  data: AppSnapshot;
  selectedBulan: number;
  selectedTahun: number;
  onPeriodChange: (bulan: number, tahun: number) => void;
  onNavigate: (page: ActivePage) => void;
  onQuickPay: (summary: CustomerPeriodSummary) => void;
  onViewReceipt: (payment: Pembayaran) => void;
}

export function DashboardPage({
  data,
  selectedBulan,
  selectedTahun,
  onPeriodChange,
  onNavigate,
  onQuickPay,
  onViewReceipt,
}: DashboardPageProps) {
  const yearOptions = useMemo(() => {
    const base = data.serverTimeWib.tahun;
    return [base - 2, base - 1, base, base + 1];
  }, [data.serverTimeWib.tahun]);

  const summaries = useMemo(
    () => computeCustomerPeriodSummary(data.pelanggan, data.pembayaran, selectedBulan, selectedTahun),
    [data.pelanggan, data.pembayaran, selectedBulan, selectedTahun]
  );

  const stats = useMemo(() => {
    const totalPelanggan = data.pelanggan.length;
    const aktif = data.pelanggan.filter((p) => p.status_pelanggan === 'Aktif').length;
    const nonaktif = totalPelanggan - aktif;
    const sudahBayar = summaries.filter((s) => s.status === 'Lunas').length;
    const belumBayar = summaries.filter(
      (s) => s.status === 'Belum Bayar' || s.status === 'Sebagian'
    ).length;

    const txBulanIni = data.pembayaran.filter(
      (p) => Number(p.periode_bulan) === selectedBulan && Number(p.periode_tahun) === selectedTahun
    );
    const pendapatanBulanIni = txBulanIni.reduce(
      (sum, t) => sum + Number(t.nominal_pembayaran || 0),
      0
    );

    const txTahunIni = data.pembayaran.filter((p) => Number(p.periode_tahun) === selectedTahun);
    const pendapatanTahunIni = txTahunIni.reduce(
      (sum, t) => sum + Number(t.nominal_pembayaran || 0),
      0
    );

    return {
      totalPelanggan,
      aktif,
      nonaktif,
      sudahBayar,
      belumBayar,
      pendapatanBulanIni,
      pendapatanTahunIni,
      jumlahTransaksi: txBulanIni.length,
    };
  }, [data.pelanggan, data.pembayaran, summaries, selectedBulan, selectedTahun]);

  const monthlyChartData = useMemo(() => {
    return NAMA_BULAN_SINGKAT.map((label, idx) => {
      const m = idx + 1;
      const monthTx = data.pembayaran.filter(
        (p) => Number(p.periode_bulan) === m && Number(p.periode_tahun) === selectedTahun
      );
      const total = monthTx.reduce((s, t) => s + Number(t.nominal_pembayaran || 0), 0);
      const activeAtMonth = data.pelanggan.filter((cust) => {
        if (cust.status_pelanggan !== 'Aktif') return false;
        const match = (cust.tanggal_pemasangan || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
        if (!match) return true;
        const cYear = Number(match[3]);
        const cMonth = Number(match[2]);
        return cYear < selectedTahun || (cYear === selectedTahun && cMonth <= m);
      }).length;

      return {
        bulan: label,
        pendapatan: total,
        pelangganAktif: activeAtMonth,
      };
    });
  }, [data.pembayaran, data.pelanggan, selectedTahun]);

  const statusChartData = useMemo(() => {
    const lunas = summaries.filter((s) => s.status === 'Lunas').length;
    const sebagian = summaries.filter((s) => s.status === 'Sebagian').length;
    const belum = summaries.filter((s) => s.status === 'Belum Bayar').length;
    return [
      { name: 'Lunas', value: lunas, color: '#16A34A' },
      { name: 'Sebagian', value: sebagian, color: '#D97706' },
      { name: 'Belum Bayar', value: belum, color: '#DC2626' },
    ].filter((item) => item.value > 0);
  }, [summaries]);

  const latestPayments = useMemo(
    () =>
      [...data.pembayaran]
        .sort((a, b) => b.id_transaksi.localeCompare(a.id_transaksi))
        .slice(0, 10),
    [data.pembayaran]
  );

  const unpaidList = useMemo(
    () =>
      summaries
        .filter((s) => s.status === 'Belum Bayar' || s.status === 'Sebagian')
        .slice(0, 10),
    [summaries]
  );

  const recentLogs = useMemo(() => [...data.logs].reverse().slice(0, 8), [data.logs]);

  const kpiCards = [
    { label: 'Total Pelanggan', value: stats.totalPelanggan.toLocaleString('id-ID'), icon: Users, tone: 'bg-blue-50 text-[#1D6FEB]' },
    { label: 'Pelanggan Aktif', value: stats.aktif.toLocaleString('id-ID'), icon: UserCheck, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Pelanggan Nonaktif', value: stats.nonaktif.toLocaleString('id-ID'), icon: UserX, tone: 'bg-slate-100 text-slate-600' },
    { label: 'Sudah Bayar', value: stats.sudahBayar.toLocaleString('id-ID'), icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Belum Bayar', value: stats.belumBayar.toLocaleString('id-ID'), icon: AlertTriangle, tone: 'bg-red-50 text-red-700' },
    { label: 'Pendapatan Bulan Ini', value: formatRupiah(stats.pendapatanBulanIni), icon: Wallet, tone: 'bg-[#0B1F44]/10 text-[#0B1F44]' },
    { label: 'Pendapatan Tahun Ini', value: formatRupiah(stats.pendapatanTahunIni), icon: TrendingUp, tone: 'bg-sky-50 text-sky-700' },
    { label: 'Jumlah Transaksi', value: stats.jumlahTransaksi.toLocaleString('id-ID'), icon: Receipt, tone: 'bg-indigo-50 text-indigo-700' },
  ];

  return (
    <div className="space-y-6">
      {/* Period Filter Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            Ringkasan Operasional
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Periode aktif: <span className="font-semibold text-slate-700">{formatPeriode(selectedBulan, selectedTahun)}</span> · Data asli Google Spreadsheet
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <select
            aria-label="Pilih bulan"
            value={selectedBulan}
            onChange={(e) => onPeriodChange(Number(e.target.value), selectedTahun)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
          >
            {NAMA_BULAN.map((nama, idx) => (
              <option key={nama} value={idx + 1}>
                {nama}
              </option>
            ))}
          </select>
          <select
            aria-label="Pilih tahun"
            value={selectedTahun}
            onChange={(e) => onPeriodChange(selectedBulan, Number(e.target.value))}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500">{card.label}</div>
                <div className="text-xl font-extrabold text-[#0B1F44] mt-1.5 font-mono tabular-nums truncate">
                  {card.value}
                </div>
              </div>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.tone}`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </section>

      {/* Charts Row */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Monthly Revenue Bar Chart */}
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-[#0B1F44]">Grafik Pendapatan Bulanan</h2>
              <p className="text-xs text-slate-500">Total pembayaran diterima per bulan tahun {selectedTahun}</p>
            </div>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="bulan" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}jt` : v >= 1000 ? `${v / 1000}rb` : String(v))}
                />
                <Tooltip
                  formatter={(value: unknown) => [formatRupiah(Number(value)), 'Pendapatan']}
                  contentStyle={{ borderRadius: 10, borderColor: '#E2E8F0', fontSize: 12 }}
                />
                <Bar dataKey="pendapatan" fill="#1D6FEB" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Paid vs Unpaid Pie Chart */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col">
          <div className="mb-3">
            <h2 className="text-base font-bold text-[#0B1F44]">Status Pembayaran</h2>
            <p className="text-xs text-slate-500">Perbandingan pelanggan aktif periode {formatPeriode(selectedBulan, selectedTahun)}</p>
          </div>
          {statusChartData.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 text-center py-8">
              Belum ada pelanggan aktif untuk ditampilkan.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center">
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2}
                    >
                      {statusChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: unknown, name: unknown) => [`${value} pelanggan`, String(name)]}
                      contentStyle={{ borderRadius: 10, borderColor: '#E2E8F0', fontSize: 12 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-xs">
                {statusChartData.map((item) => (
                  <div key={item.name} className="flex items-center gap-1.5 text-slate-700 font-medium">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                    <span>{item.name}</span>
                    <span className="font-mono font-bold tabular-nums">({item.value})</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Active Customers Trend */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="mb-4">
          <h2 className="text-base font-bold text-[#0B1F44]">Grafik Jumlah Pelanggan Aktif</h2>
          <p className="text-xs text-slate-500">Pertumbuhan kumulatif pelanggan aktif sepanjang tahun {selectedTahun}</p>
        </div>
        <div className="h-[200px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={monthlyChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="activeGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#0B1F44" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#0B1F44" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="bulan" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
              <Tooltip
                formatter={(v: unknown) => [`${v} pelanggan`, 'Pelanggan Aktif']}
                contentStyle={{ borderRadius: 10, borderColor: '#E2E8F0', fontSize: 12 }}
              />
              <Area type="monotone" dataKey="pelangganAktif" stroke="#0B1F44" strokeWidth={2.5} fill="url(#activeGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Bottom Tables: Latest Payments & Unpaid Customers */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 10 Latest Payments */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0B1F44]">10 Pembayaran Terbaru</h2>
              <p className="text-xs text-slate-500">Transaksi terakhir yang masuk ke Google Sheets</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('riwayat')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D6FEB] hover:underline whitespace-nowrap"
            >
              Semua <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {latestPayments.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="Belum ada transaksi pembayaran"
              description="Catat pembayaran pertama pelanggan agar riwayat dan statistik tampil otomatis."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('pembayaran')}
                  className="px-4 py-2 rounded-lg bg-[#1D6FEB] text-white text-xs font-semibold hover:bg-[#1558C0]"
                >
                  Catat Pembayaran
                </button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5">Pelanggan</th>
                    <th className="text-left font-semibold px-3 py-2.5">Periode</th>
                    <th className="text-right font-semibold px-3 py-2.5">Nominal</th>
                    <th className="text-left font-semibold px-4 py-2.5">Penerima</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {latestPayments.map((pay) => (
                    <tr
                      key={pay.id_transaksi}
                      onClick={() => onViewReceipt(pay)}
                      className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{pay.nama_pelanggan}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {pay.id_transaksi} · Port {pay.nomor_port}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                        {formatPeriode(pay.periode_bulan, pay.periode_tahun)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {formatRupiah(pay.nominal_pembayaran)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                        {pay.nama_penerima}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Unpaid Customers */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0B1F44]">Belum Bayar ({formatPeriode(selectedBulan, selectedTahun)})</h2>
              <p className="text-xs text-slate-500">Daftar pelanggan aktif yang perlu ditindaklanjuti</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('belum-bayar')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D6FEB] hover:underline whitespace-nowrap"
            >
              Lihat semua <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {unpaidList.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={stats.aktif === 0 ? 'Belum ada pelanggan aktif' : 'Semua pelanggan aktif sudah lunas'}
              description={
                stats.aktif === 0
                  ? 'Tambahkan data pelanggan WiFi terlebih dahulu untuk mulai memantau tagihan bulanan.'
                  : `Tidak ada tunggakan pada periode ${formatPeriode(selectedBulan, selectedTahun)}.`
              }
              action={
                stats.aktif === 0 ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('pelanggan')}
                    className="px-4 py-2 rounded-lg bg-[#1D6FEB] text-white text-xs font-semibold hover:bg-[#1558C0]"
                  >
                    Kelola Pelanggan
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5">Pelanggan</th>
                    <th className="text-right font-semibold px-3 py-2.5">Sisa Tagihan</th>
                    <th className="text-left font-semibold px-3 py-2.5">Status</th>
                    <th className="text-right font-semibold px-4 py-2.5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unpaidList.map((item) => (
                    <tr key={item.customer.id_pelanggan} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{item.customer.nama_pelanggan}</div>
                        <div className="text-[11px] text-slate-500 font-mono">Port {item.customer.nomor_port}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatRupiah(item.sisaTagihan)}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onQuickPay(item)}
                          className="px-3 py-1.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Bayar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Recent Admin Activity Logs */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-[#0B1F44]">Aktivitas Admin Terbaru</h2>
          <p className="text-xs text-slate-500">Jejak audit otomatis dari tab LOG_AKTIVITAS</p>
        </div>
        {recentLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">Belum ada catatan aktivitas admin.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentLogs.map((log) => (
              <div
                key={log.id_log}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-bold text-[#0B1F44]">{log.nama_admin}</span>{' '}
                  <span className="text-slate-600">{log.aktivitas}</span>
                  {log.data_terkait && (
                    <span className="text-slate-500"> · {log.data_terkait}</span>
                  )}
                </div>
                <span className="font-mono tabular-nums text-slate-400 shrink-0 whitespace-nowrap">
                  {log.waktu_aktivitas}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  History,
  Loader2,
  Pencil,
  Printer,
  Search,
} from 'lucide-react';
import type { AppSnapshot, PaymentMethod, Pembayaran } from '../types';
import {
  exportToCsv,
  exportToExcel,
  formatPeriode,
  formatRupiah,
  inputDateToDDMMYYYY,
  NAMA_BULAN,
  parseDDMMYYYYToSortable,
} from '../utils/format';
import { EmptyState, ModalShell, Pagination } from '../components/UiPrimitives';

interface HistoryPageProps {
  data: AppSnapshot;
  onViewReceipt: (payment: Pembayaran) => void;
  onCorrectPayment: (
    idTransaksi: string,
    payload: {
      nominal_pembayaran: number;
      metode_pembayaran: PaymentMethod;
      catatan: string;
      alasan_koreksi: string;
    }
  ) => Promise<void>;
}

const PAGE_SIZE = 12;
const METHODS: PaymentMethod[] = ['Tunai', 'Transfer Bank', 'E-Wallet', 'Lainnya'];

export function HistoryPage({
  data,
  onViewReceipt,
  onCorrectPayment,
}: HistoryPageProps) {
  const [search, setSearch] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterBulan, setFilterBulan] = useState<'Semua' | number>('Semua');
  const [filterTahun, setFilterTahun] = useState<'Semua' | number>('Semua');
  const [filterPenagih, setFilterPenagih] = useState('Semua');
  const [filterMetode, setFilterMetode] = useState('Semua');
  const [sortOrder, setSortOrder] = useState<'terbaru' | 'terlama'>('terbaru');
  const [page, setPage] = useState(1);

  // Correction modal
  const [correcting, setCorrecting] = useState<Pembayaran | null>(null);
  const [kNominal, setKNominal] = useState(0);
  const [kMetode, setKMetode] = useState<PaymentMethod>('Tunai');
  const [kCatatan, setKCatatan] = useState('');
  const [kAlasan, setKAlasan] = useState('');
  const [kError, setKError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const collectors = useMemo(() => {
    const s = new Set<string>();
    data.pembayaran.forEach((p) => p.nama_penerima && s.add(p.nama_penerima));
    return Array.from(s).sort();
  }, [data.pembayaran]);

  const years = useMemo(() => {
    const s = new Set<number>([data.serverTimeWib.tahun]);
    data.pembayaran.forEach((p) => p.periode_tahun && s.add(Number(p.periode_tahun)));
    return Array.from(s).sort((a, b) => b - a);
  }, [data.pembayaran, data.serverTimeWib.tahun]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const targetDate = filterDate ? inputDateToDDMMYYYY(filterDate) : '';

    const list = data.pembayaran.filter((tx) => {
      if (targetDate && tx.tanggal_pembayaran !== targetDate) return false;
      if (filterBulan !== 'Semua' && Number(tx.periode_bulan) !== filterBulan) return false;
      if (filterTahun !== 'Semua' && Number(tx.periode_tahun) !== filterTahun) return false;
      if (filterPenagih !== 'Semua' && tx.nama_penerima !== filterPenagih) return false;
      if (filterMetode !== 'Semua' && tx.metode_pembayaran !== filterMetode) return false;
      if (q) {
        const hay = [
          tx.id_transaksi,
          tx.nama_pelanggan,
          tx.nomor_port,
          tx.nama_penerima,
          tx.catatan,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const dateDiff =
        parseDDMMYYYYToSortable(a.tanggal_pembayaran) -
        parseDDMMYYYYToSortable(b.tanggal_pembayaran);
      const cmp = dateDiff !== 0 ? dateDiff : a.id_transaksi.localeCompare(b.id_transaksi);
      return sortOrder === 'terbaru' ? -cmp : cmp;
    });
  }, [
    data.pembayaran,
    search,
    filterDate,
    filterBulan,
    filterTahun,
    filterPenagih,
    filterMetode,
    sortOrder,
  ]);

  const totalFilteredNominal = useMemo(
    () => filtered.reduce((sum, tx) => sum + Number(tx.nominal_pembayaran || 0), 0),
    [filtered]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleExportExcel = () => {
    const rows = filtered.map((tx) => ({
      'ID Transaksi': tx.id_transaksi,
      'ID Pelanggan': tx.id_pelanggan,
      'Nama Pelanggan': tx.nama_pelanggan,
      'Nomor Port': tx.nomor_port,
      'Periode Tagihan': formatPeriode(tx.periode_bulan, tx.periode_tahun),
      'Nominal Tagihan': tx.nominal_tagihan,
      'Nominal Pembayaran': tx.nominal_pembayaran,
      'Tanggal Pembayaran': tx.tanggal_pembayaran,
      'Waktu Pembayaran': tx.waktu_pembayaran,
      'Metode Pembayaran': tx.metode_pembayaran,
      'Penerima / Penagih': tx.nama_penerima,
      Catatan: tx.catatan,
    }));
    exportToExcel(`Riwayat-Pembayaran-GangsarNET.xlsx`, 'Riwayat Pembayaran', rows);
  };

  const handleExportCsv = () => {
    exportToCsv(
      'Riwayat-Pembayaran-GangsarNET.csv',
      [
        'ID Transaksi',
        'Nama Pelanggan',
        'Nomor Port',
        'Periode',
        'Nominal Pembayaran',
        'Tanggal',
        'Waktu',
        'Metode',
        'Penerima',
        'Catatan',
      ],
      filtered.map((tx) => [
        tx.id_transaksi,
        tx.nama_pelanggan,
        tx.nomor_port,
        formatPeriode(tx.periode_bulan, tx.periode_tahun),
        tx.nominal_pembayaran,
        tx.tanggal_pembayaran,
        tx.waktu_pembayaran,
        tx.metode_pembayaran,
        tx.nama_penerima,
        tx.catatan,
      ])
    );
  };

  const openCorrection = (tx: Pembayaran) => {
    setCorrecting(tx);
    setKNominal(tx.nominal_pembayaran);
    setKMetode(tx.metode_pembayaran);
    setKCatatan(tx.catatan);
    setKAlasan('');
    setKError(null);
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correcting) return;
    if (kAlasan.trim().length < 5) {
      setKError('Alasan koreksi wajib diisi minimal 5 karakter.');
      return;
    }
    setIsSaving(true);
    setKError(null);
    try {
      await onCorrectPayment(correcting.id_transaksi, {
        nominal_pembayaran: Number(kNominal) || 0,
        metode_pembayaran: kMetode,
        catatan: kCatatan.trim(),
        alasan_koreksi: kAlasan.trim(),
      });
      setCorrecting(null);
    } catch (err) {
      setKError(err instanceof Error ? err.message : 'Gagal menyimpan koreksi.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            Riwayat Pembayaran
          </h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            Total sesuai filter: <span className="font-mono font-bold text-[#0B1F44]">{formatRupiah(totalFilteredNominal)}</span> · {filtered.length} transaksi
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor CSV
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Ekspor Excel
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari transaksi, pelanggan, port..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
          />
        </div>

        <input
          type="date"
          value={filterDate}
          onChange={(e) => {
            setFilterDate(e.target.value);
            setPage(1);
          }}
          aria-label="Filter tanggal transaksi"
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        />

        <select
          value={filterBulan}
          onChange={(e) => {
            setFilterBulan(e.target.value === 'Semua' ? 'Semua' : Number(e.target.value));
            setPage(1);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="Semua">Semua Bulan</option>
          {NAMA_BULAN.map((label, idx) => (
            <option key={label} value={idx + 1}>
              {label}
            </option>
          ))}
        </select>

        <select
          value={filterTahun}
          onChange={(e) => {
            setFilterTahun(e.target.value === 'Semua' ? 'Semua' : Number(e.target.value));
            setPage(1);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white font-mono"
        >
          <option value="Semua">Semua Tahun</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as 'terbaru' | 'terlama')}
          className="px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="terbaru">Terbaru</option>
          <option value="terlama">Terlama</option>
        </select>

        <select
          value={filterPenagih}
          onChange={(e) => {
            setFilterPenagih(e.target.value);
            setPage(1);
          }}
          className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="Semua">Semua Penagih / Penerima</option>
          {collectors.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <select
          value={filterMetode}
          onChange={(e) => {
            setFilterMetode(e.target.value);
            setPage(1);
          }}
          className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="Semua">Semua Metode Pembayaran</option>
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        {(search || filterDate || filterBulan !== 'Semua' || filterTahun !== 'Semua' || filterPenagih !== 'Semua' || filterMetode !== 'Semua') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setFilterDate('');
              setFilterBulan('Semua');
              setFilterTahun('Semua');
              setFilterPenagih('Semua');
              setFilterMetode('Semua');
              setPage(1);
            }}
            className="lg:col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-600"
          >
            Reset Filter
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {data.pembayaran.length === 0 ? (
          <EmptyState
            icon={History}
            title="Belum ada riwayat transaksi"
            description="Seluruh pembayaran yang dicatat akan tersimpan permanen pada tab PEMBAYARAN di Google Spreadsheet."
          />
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Tidak ada transaksi yang cocok dengan filter yang dipilih.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">ID Transaksi</th>
                    <th className="text-left font-semibold px-3 py-3">Pelanggan</th>
                    <th className="text-left font-semibold px-3 py-3">Periode</th>
                    <th className="text-right font-semibold px-3 py-3">Nominal</th>
                    <th className="text-left font-semibold px-3 py-3">Tanggal & Jam</th>
                    <th className="text-left font-semibold px-3 py-3">Metode</th>
                    <th className="text-left font-semibold px-3 py-3">Penerima</th>
                    <th className="text-right font-semibold px-4 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map((tx) => (
                    <tr key={tx.id_transaksi} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1D6FEB] whitespace-nowrap">
                        {tx.id_transaksi}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-semibold text-[#0B1F44]">{tx.nama_pelanggan}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Port {tx.nomor_port}
                          {tx.catatan ? ` · ${tx.catatan.slice(0, 48)}${tx.catatan.length > 48 ? '...' : ''}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {formatPeriode(tx.periode_bulan, tx.periode_tahun)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                        {formatRupiah(tx.nominal_pembayaran)}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        <div>{tx.tanggal_pembayaran}</div>
                        <div className="text-[11px] text-slate-400">{tx.waktu_pembayaran}</div>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {tx.metode_pembayaran}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {tx.nama_penerima}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewReceipt(tx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B1F44] hover:bg-[#112D5E] text-white text-xs font-semibold"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Kuitansi
                          </button>
                          <button
                            type="button"
                            onClick={() => openCorrection(tx)}
                            title="Koreksi Transaksi"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Correction Modal */}
      <ModalShell
        open={Boolean(correcting)}
        onClose={() => setCorrecting(null)}
        title={`Koreksi Transaksi (${correcting?.id_transaksi || ''})`}
        subtitle="Perubahan nominal/metode wajib menyertakan alasan dan dicatat ke LOG_AKTIVITAS."
        maxWidth="max-w-md"
      >
        {correcting && (
          <form onSubmit={handleSubmitCorrection} className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <div><strong className="text-slate-900">{correcting.nama_pelanggan}</strong> · Port {correcting.nomor_port}</div>
              <div className="mt-0.5">Periode: {formatPeriode(correcting.periode_bulan, correcting.periode_tahun)} · Awal: <span className="font-mono font-semibold">{formatRupiah(correcting.nominal_pembayaran)}</span></div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nominal Pembayaran Baru (Rp) *
              </label>
              <input
                type="number"
                min={0}
                required
                value={kNominal}
                onChange={(e) => setKNominal(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Metode Pembayaran
              </label>
              <select
                value={kMetode}
                onChange={(e) => setKMetode(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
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
                Catatan Transaksi
              </label>
              <input
                type="text"
                value={kCatatan}
                onChange={(e) => setKCatatan(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Alasan Koreksi (Wajib) *
              </label>
              <textarea
                rows={2}
                required
                value={kAlasan}
                onChange={(e) => setKAlasan(e.target.value)}
                placeholder="Contoh: Salah input angka nol saat penagihan"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            {kError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {kError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setCorrecting(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold disabled:opacity-60"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                Simpan Koreksi
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

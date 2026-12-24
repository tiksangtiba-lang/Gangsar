import React, { useMemo, useState } from 'react';
import {
  CreditCard,
  Eye,
  FileDown,
  History,
  Loader2,
  Pencil,
  Power,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AppSnapshot,
  CustomerPeriodSummary,
  CustomerStatus,
  Pelanggan,
  Pembayaran,
} from '../types';
import {
  computeCustomerPeriodSummary,
  ddmmyyyyToInputDate,
  exportCustomerHistoryPdf,
  formatPeriode,
  formatRupiah,
  getWibCurrent,
  inputDateToDDMMYYYY,
  NAMA_BULAN,
} from '../utils/format';
import {
  ConfirmModal,
  EmptyState,
  ModalShell,
  Pagination,
  StatusBadge,
} from '../components/UiPrimitives';

interface CustomersPageProps {
  data: AppSnapshot;
  selectedBulan: number;
  selectedTahun: number;
  onPeriodChange: (bulan: number, tahun: number) => void;
  onCreateCustomer: (payload: {
    nama_pelanggan: string;
    nomor_port: string;
    alamat: string;
    nomor_whatsapp: string;
    paket_wifi: string;
    biaya_bulanan: number;
    tanggal_pemasangan: string;
    status_pelanggan: CustomerStatus;
    catatan: string;
  }) => Promise<void>;
  onUpdateCustomer: (
    id: string,
    payload: {
      nama_pelanggan: string;
      nomor_port: string;
      alamat: string;
      nomor_whatsapp: string;
      paket_wifi: string;
      biaya_bulanan: number;
      tanggal_pemasangan: string;
      status_pelanggan: CustomerStatus;
      catatan: string;
    }
  ) => Promise<void>;
  onToggleStatus: (id: string, nextStatus: CustomerStatus) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onQuickPay: (summary: CustomerPeriodSummary) => void;
  onViewReceipt: (payment: Pembayaran) => void;
  onSeedDemoData: () => Promise<void>;
}

const PAGE_SIZE = 10;

export function CustomersPage({
  data,
  selectedBulan,
  selectedTahun,
  onPeriodChange,
  onCreateCustomer,
  onUpdateCustomer,
  onToggleStatus,
  onDeleteCustomer,
  onQuickPay,
  onViewReceipt,
  onSeedDemoData,
}: CustomersPageProps) {
  const wib = getWibCurrent();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'Semua' | CustomerStatus>('Semua');
  const [filterPayment, setFilterPayment] = useState<string>('Semua');
  const [filterPaket, setFilterPaket] = useState<string>('Semua');
  const [page, setPage] = useState(1);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Pelanggan | null>(null);
  const [detailTarget, setDetailTarget] = useState<CustomerPeriodSummary | null>(null);
  const [historyTarget, setHistoryTarget] = useState<Pelanggan | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<Pelanggan | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Pelanggan | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);

  // Form state
  const [nama, setNama] = useState('');
  const [port, setPort] = useState('');
  const [alamat, setAlamat] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [paket, setPaket] = useState('');
  const [biaya, setBiaya] = useState(150000);
  const [tglPasang, setTglPasang] = useState(wib.inputDate);
  const [statusPel, setStatusPel] = useState<CustomerStatus>('Aktif');
  const [catatan, setCatatan] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const base = data.serverTimeWib.tahun;
    return [base - 2, base - 1, base, base + 1];
  }, [data.serverTimeWib.tahun]);

  const activePackages = useMemo(
    () => data.paket.filter((p) => p.status_paket === 'Aktif'),
    [data.paket]
  );

  const allSummaries = useMemo(
    () => computeCustomerPeriodSummary(data.pelanggan, data.pembayaran, selectedBulan, selectedTahun),
    [data.pelanggan, data.pembayaran, selectedBulan, selectedTahun]
  );

  const latestPaymentByCustomer = useMemo(() => {
    const map = new Map<string, Pembayaran>();
    for (const pay of data.pembayaran) {
      const key = String(pay.id_pelanggan ?? '').trim();
      const prev = map.get(key);
      if (!prev || String(pay.id_transaksi).localeCompare(String(prev.id_transaksi)) > 0) {
        map.set(key, pay);
      }
    }
    return map;
  }, [data.pembayaran]);

  // Hitung status bayar lanjutan (bayar di muka) dan tunggakan per pelanggan secara independen
  const customerPeriodInsights = useMemo(() => {
    const toIndex = (b: number, t: number) => t * 12 + (b - 1);
    const fromIndex = (idx: number) => ({ bulan: (idx % 12) + 1, tahun: Math.floor(idx / 12) });
    const viewedIdx = toIndex(Number(selectedBulan), Number(selectedTahun));

    // Bulan transaksi paling awal di sistem agar data lama sebelum aplikasi dipakai tidak memicu tunggakan palsu
    let earliestAppIdx: number | null = null;
    const paidByCustMonth = new Map<string, Map<number, number>>();

    for (const pay of data.pembayaran) {
      const key = String(pay.id_pelanggan ?? '').trim();
      const pb = Number(String(pay.periode_bulan ?? '').trim());
      const pt = Number(String(pay.periode_tahun ?? '').trim());
      if (!pb || !pt) continue;
      const pIdx = toIndex(pb, pt);
      if (earliestAppIdx === null || pIdx < earliestAppIdx) earliestAppIdx = pIdx;
      let custMap = paidByCustMonth.get(key);
      if (!custMap) {
        custMap = new Map<number, number>();
        paidByCustMonth.set(key, custMap);
      }
      custMap.set(pIdx, (custMap.get(pIdx) || 0) + (Number(pay.nominal_pembayaran) || 0));
    }

    const result = new Map<
      string,
      {
        paidThrough: { bulan: number; tahun: number } | null;
        arrears: Array<{ bulan: number; tahun: number }>;
      }
    >();

    for (const c of data.pelanggan) {
      const key = String(c.id_pelanggan ?? '').trim();
      const custMap = paidByCustMonth.get(key) || new Map<number, number>();
      const tagihan = Number(c.biaya_bulanan) || 0;

      // Bulan terjauh yang sudah dibayar lunas di atas bulan yang sedang dilihat
      let maxFutureIdx: number | null = null;
      for (const [pIdx, total] of custMap.entries()) {
        if (pIdx > viewedIdx && tagihan > 0 && total >= tagihan) {
          if (maxFutureIdx === null || pIdx > maxFutureIdx) maxFutureIdx = pIdx;
        }
      }

      // Tunggakan bulan sebelum periode yang sedang dilihat (khusus pelanggan Aktif)
      const arrears: Array<{ bulan: number; tahun: number }> = [];
      if (c.status_pelanggan === 'Aktif' && earliestAppIdx !== null && tagihan > 0) {
        let startIdx = earliestAppIdx;
        const m = (c.tanggal_pemasangan || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
        if (m) {
          const installIdx = toIndex(Number(m[2]), Number(m[3]));
          if (installIdx > startIdx) startIdx = installIdx;
        }
        // Batasi pemeriksaan maksimal 12 bulan ke belakang agar ringan
        const cappedStart = Math.max(startIdx, viewedIdx - 12);
        for (let idx = cappedStart; idx < viewedIdx; idx++) {
          const paid = custMap.get(idx) || 0;
          if (paid < tagihan) {
            arrears.push(fromIndex(idx));
          }
        }
      }

      result.set(key, {
        paidThrough: maxFutureIdx !== null ? fromIndex(maxFutureIdx) : null,
        arrears,
      });
    }

    return result;
  }, [data.pelanggan, data.pembayaran, selectedBulan, selectedTahun]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allSummaries
      .filter((item) => {
        if (filterStatus !== 'Semua' && item.customer.status_pelanggan !== filterStatus) return false;
        if (filterPayment !== 'Semua' && item.status !== filterPayment) return false;
        if (filterPaket !== 'Semua' && item.customer.paket_wifi !== filterPaket) return false;
        if (q) {
          const hay = [
            item.customer.nama_pelanggan,
            item.customer.nomor_port,
            item.customer.id_pelanggan,
            item.customer.nomor_whatsapp,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.customer.nomor_port.localeCompare(b.customer.nomor_port, undefined, { numeric: true }));
  }, [allSummaries, search, filterStatus, filterPayment, filterPaket]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const uniquePackages = useMemo(() => {
    const set = new Set<string>();
    data.paket.forEach((p) => set.add(p.nama_paket));
    data.pelanggan.forEach((p) => p.paket_wifi && set.add(p.paket_wifi));
    return Array.from(set);
  }, [data.paket, data.pelanggan]);

  const openAddForm = () => {
    setEditing(null);
    setNama('');
    setPort('');
    setAlamat('');
    setWhatsapp('');
    const firstPkg = activePackages[0];
    setPaket(firstPkg?.nama_paket || '');
    setBiaya(firstPkg?.harga_bulanan || 150000);
    setTglPasang(wib.inputDate);
    setStatusPel('Aktif');
    setCatatan('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (cust: Pelanggan) => {
    setEditing(cust);
    setNama(cust.nama_pelanggan);
    setPort(cust.nomor_port);
    setAlamat(cust.alamat);
    setWhatsapp(cust.nomor_whatsapp);
    setPaket(cust.paket_wifi);
    setBiaya(cust.biaya_bulanan);
    setTglPasang(ddmmyyyyToInputDate(cust.tanggal_pemasangan) || wib.inputDate);
    setStatusPel(cust.status_pelanggan);
    setCatatan(cust.catatan);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSelectPackage = (pkgName: string) => {
    setPaket(pkgName);
    const match = data.paket.find((p) => p.nama_paket === pkgName);
    if (match) setBiaya(match.harga_bulanan);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!nama.trim() || !port.trim() || !paket.trim()) {
      setFormError('Nama pelanggan, nomor port, dan paket WiFi wajib diisi.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        nama_pelanggan: nama.trim(),
        nomor_port: port.trim(),
        alamat: alamat.trim(),
        nomor_whatsapp: whatsapp.trim(),
        paket_wifi: paket.trim(),
        biaya_bulanan: Number(biaya) || 0,
        tanggal_pemasangan: inputDateToDDMMYYYY(tglPasang),
        status_pelanggan: statusPel,
        catatan: catatan.trim(),
      };
      if (editing) {
        await onUpdateCustomer(editing.id_pelanggan, payload);
      } else {
        await onCreateCustomer(payload);
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data pelanggan.');
    } finally {
      setIsSaving(false);
    }
  };

  const customerHistory = useMemo(() => {
    if (!historyTarget) return [];
    return data.pembayaran
      .filter((p) => p.id_pelanggan === historyTarget.id_pelanggan)
      .sort((a, b) => b.id_transaksi.localeCompare(a.id_transaksi));
  }, [historyTarget, data.pembayaran]);

  const customerHistoryTotal = useMemo(
    () => customerHistory.reduce((sum, tx) => sum + (Number(tx.nominal_pembayaran) || 0), 0),
    [customerHistory]
  );

  const handleDownloadHistoryPdf = (customer: Pelanggan) => {
    const payments = data.pembayaran.filter((p) => p.id_pelanggan === customer.id_pelanggan);
    exportCustomerHistoryPdf(customer, payments, data.pengaturan);
  };

  const handleDemoSeed = async () => {
    setIsSeeding(true);
    try {
      await onSeedDemoData();
    } finally {
      setIsSeeding(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1F44] tracking-tight">
            Data Pelanggan
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Status pembayaran dihitung otomatis untuk periode {formatPeriode(selectedBulan, selectedTahun)}
          </p>
        </div>
        <button
          type="button"
          onClick={openAddForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          Tambah Pelanggan
        </button>
      </div>

      {/* Filters & Search */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, nomor port, ID, atau WhatsApp..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30 focus:border-[#1D6FEB]"
            />
          </div>
          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value as 'Semua' | CustomerStatus);
              setPage(1);
            }}
            className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="Semua">Semua Status</option>
            <option value="Aktif">Aktif</option>
            <option value="Nonaktif">Nonaktif</option>
          </select>
          <select
            value={filterPayment}
            onChange={(e) => {
              setFilterPayment(e.target.value);
              setPage(1);
            }}
            className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="Semua">Semua Tagihan</option>
            <option value="Lunas">Sudah Bayar</option>
            <option value="Sebagian">Sebagian</option>
            <option value="Belum Bayar">Belum Lunas</option>
            <option value="Nonaktif">Nonaktif</option>
          </select>
          <select
            value={filterPaket}
            onChange={(e) => {
              setFilterPaket(e.target.value);
              setPage(1);
            }}
            className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="Semua">Semua Paket WiFi</option>
            {uniquePackages.map((pkg) => (
              <option key={pkg} value={pkg}>
                {pkg}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-medium">Periode Tagihan:</span>
            <select
              value={selectedBulan}
              onChange={(e) => onPeriodChange(Number(e.target.value), selectedTahun)}
              className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white font-medium text-slate-800"
            >
              {NAMA_BULAN.map((namaBulan, idx) => (
                <option key={namaBulan} value={idx + 1}>
                  {namaBulan}
                </option>
              ))}
            </select>
            <select
              value={selectedTahun}
              onChange={(e) => onPeriodChange(selectedBulan, Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white font-mono tabular-nums font-medium text-slate-800"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <span className="text-slate-500 tabular-nums">
            Total cocok: <strong className="text-slate-900">{filtered.length}</strong> pelanggan
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {data.pelanggan.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Belum ada data pelanggan di Google Spreadsheet"
            description="Tambahkan pelanggan WiFi pertama Anda, atau muat 4 contoh simulasi awal (Budi, Siti, Andi, Rina) jika ingin mencoba alur penagihan."
            action={
              <>
                <button
                  type="button"
                  onClick={openAddForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Tambah Pelanggan Pertama
                </button>
                <button
                  type="button"
                  disabled={isSeeding}
                  onClick={handleDemoSeed}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-60"
                >
                  {isSeeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  Muat 4 Data Simulasi Awal
                </button>
              </>
            }
          />
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Tidak ada pelanggan yang sesuai dengan pencarian atau filter.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-semibold px-4 py-3">Nama Pelanggan</th>
                    <th className="text-left font-semibold px-3 py-3">Port</th>
                    <th className="text-right font-semibold px-3 py-3">Tagihan</th>
                    <th className="text-left font-semibold px-3 py-3">Status</th>
                    <th className="text-left font-semibold px-3 py-3">Penerima</th>
                    <th className="text-right font-semibold px-4 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map((item) => {
                    const c = item.customer;
                    const custKey = String(c.id_pelanggan ?? '').trim();
                    const hasPayments = data.pembayaran.some(
                      (p) => String(p.id_pelanggan ?? '').trim() === custKey
                    );
                    const lastPay = latestPaymentByCustomer.get(custKey);
                    const insight = customerPeriodInsights.get(custKey);
                    const hasPastArrears = Boolean(insight && insight.arrears.length > 0);
                    const firstArrear = insight?.arrears[0] || null;
                    const paidThrough = insight?.paidThrough || null;
                    const totalUnpaidMonths =
                      (insight?.arrears.length || 0) + (item.status === 'Belum Bayar' ? 1 : 0);
                    const paidDifferentPeriod =
                      item.status === 'Belum Bayar' &&
                      !hasPastArrears &&
                      !paidThrough &&
                      lastPay &&
                      (Number(lastPay.periode_bulan) !== Number(selectedBulan) ||
                        Number(lastPay.periode_tahun) !== Number(selectedTahun));
                    return (
                      <tr key={c.id_pelanggan} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#0B1F44]">{c.nama_pelanggan}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            <span className="font-mono">{c.id_pelanggan}</span> · {c.paket_wifi}
                            {c.nomor_whatsapp && ` · ${c.nomor_whatsapp}`}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                          {c.nomor_port}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatRupiah(c.biaya_bulanan)}
                          {item.status === 'Sebagian' && (
                            <div className="text-[11px] text-amber-700 font-normal">
                              Sisa {formatRupiah(item.sisaTagihan)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {item.status === 'Lunas' && hasPastArrears ? (
                            <StatusBadge status="Sebagian" label="Belum Lunas" tone="amber" />
                          ) : (
                            <StatusBadge status={item.status} />
                          )}
                          {paidThrough && (
                            <button
                              type="button"
                              onClick={() => onPeriodChange(paidThrough.bulan, paidThrough.tahun)}
                              className="block mt-1 text-[10px] font-semibold text-emerald-700 hover:underline"
                            >
                              Bayar s.d. {formatPeriode(paidThrough.bulan, paidThrough.tahun)}
                            </button>
                          )}
                          {hasPastArrears && firstArrear && (
                            <button
                              type="button"
                              onClick={() => onPeriodChange(firstArrear.bulan, firstArrear.tahun)}
                              className="block mt-1 text-[10px] font-semibold text-red-700 hover:underline"
                            >
                              Menunggak {totalUnpaidMonths} bln ({formatPeriode(firstArrear.bulan, firstArrear.tahun)})
                            </button>
                          )}
                          {paidDifferentPeriod && lastPay && (
                            <button
                              type="button"
                              onClick={() =>
                                onPeriodChange(Number(lastPay.periode_bulan), Number(lastPay.periode_tahun))
                              }
                              className="block mt-1 text-[10px] font-semibold text-[#1D6FEB] hover:underline"
                            >
                              Bayar bln: {formatPeriode(Number(lastPay.periode_bulan), Number(lastPay.periode_tahun))}
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {item.penerimaTerakhir}
                          {paidDifferentPeriod && lastPay && (
                            <div className="text-[10px] text-slate-400">
                              Terakhir: {lastPay.nama_penerima}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                            {c.status_pelanggan === 'Aktif' && (
                              <button
                                type="button"
                                onClick={() => onQuickPay(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-xs font-semibold transition-colors"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                Bayar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDetailTarget(item)}
                              title="Detail Pelanggan"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setHistoryTarget(c)}
                              title="Riwayat Pembayaran"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadHistoryPdf(c)}
                              title="Unduh PDF Riwayat Pembayaran"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 text-[#0B1F44] hover:bg-blue-50 hover:border-blue-200 hover:text-[#1D6FEB] text-[11px] font-semibold transition-colors"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditForm(c)}
                              title="Edit Pelanggan"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-[#1D6FEB]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmToggle(c)}
                              title={c.status_pelanggan === 'Aktif' ? 'Nonaktifkan Pelanggan' : 'Aktifkan Kembali'}
                              className={`p-1.5 rounded-lg border border-slate-200 ${
                                c.status_pelanggan === 'Aktif'
                                  ? 'text-amber-700 hover:bg-amber-50'
                                  : 'text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            {!hasPayments && (
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(c)}
                                title="Hapus Permanen (Belum ada riwayat bayar)"
                                className="p-1.5 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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

      {/* Add/Edit Customer Modal */}
      <ModalShell
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Pelanggan (${editing.id_pelanggan})` : 'Tambah Pelanggan Baru'}
        subtitle="ID Pelanggan dibuat otomatis. Nomor port tidak boleh duplikat untuk pelanggan aktif."
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Pelanggan *
              </label>
              <input
                type="text"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Nama lengkap pelanggan"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor Port *
              </label>
              <input
                type="text"
                required
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="01"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor WhatsApp
              </label>
              <input
                type="text"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="081234567890"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Tanggal Pemasangan
              </label>
              <input
                type="date"
                value={tglPasang}
                onChange={(e) => setTglPasang(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Alamat</label>
            <input
              type="text"
              value={alamat}
              onChange={(e) => setAlamat(e.target.value)}
              placeholder="Alamat pemasangan pelanggan"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Paket WiFi *
              </label>
              <select
                value={paket}
                onChange={(e) => handleSelectPackage(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              >
                <option value="">Pilih Paket</option>
                {activePackages.map((p) => (
                  <option key={p.id_paket} value={p.nama_paket}>
                    {p.nama_paket} ({p.kecepatan})
                  </option>
                ))}
                {editing && !activePackages.some((p) => p.nama_paket === editing.paket_wifi) && (
                  <option value={editing.paket_wifi}>{editing.paket_wifi}</option>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Biaya Bulanan (Rp) *
              </label>
              <input
                type="number"
                min={0}
                required
                value={biaya}
                onChange={(e) => setBiaya(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Status Pelanggan
              </label>
              <select
                value={statusPel}
                onChange={(e) => setStatusPel(e.target.value as CustomerStatus)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
              >
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Catatan</label>
            <textarea
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Catatan tambahan (misalnya lokasi router / jatuh tempo)"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1D6FEB]/30"
            />
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#1D6FEB] hover:bg-[#1558C0] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editing ? 'Simpan Perubahan' : 'Simpan Pelanggan'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Customer Detail Modal */}
      <ModalShell
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title="Detail Pelanggan"
        subtitle={detailTarget?.customer.id_pelanggan}
        maxWidth="max-w-lg"
      >
        {detailTarget && (
          <div className="space-y-3 text-sm">
            {[
              ['Nama Pelanggan', detailTarget.customer.nama_pelanggan],
              ['Nomor Port', detailTarget.customer.nomor_port],
              ['Alamat', detailTarget.customer.alamat || '-'],
              ['Nomor WhatsApp', detailTarget.customer.nomor_whatsapp || '-'],
              ['Paket WiFi', detailTarget.customer.paket_wifi],
              ['Biaya Bulanan', formatRupiah(detailTarget.customer.biaya_bulanan)],
              ['Tanggal Pemasangan', detailTarget.customer.tanggal_pemasangan || '-'],
              ['Status Pelanggan', detailTarget.customer.status_pelanggan],
              [`Status Bayar (${formatPeriode(selectedBulan, selectedTahun)})`, detailTarget.status],
              ['Total Dibayar Periode Ini', formatRupiah(detailTarget.totalDibayar)],
              ['Catatan', detailTarget.customer.catatan || '-'],
              ['Terdaftar Oleh', detailTarget.customer.created_by || '-'],
              ['Diperbarui Pada', detailTarget.customer.updated_at || '-'],
            ].map(([label, val]) => (
              <div key={label} className="flex items-start justify-between gap-4 py-2 border-b border-slate-100">
                <span className="text-xs text-slate-500">{label}</span>
                <span className="text-xs font-semibold text-slate-900 text-right">{val}</span>
              </div>
            ))}
          </div>
        )}
      </ModalShell>

      {/* Customer Payment History Modal */}
      <ModalShell
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Riwayat Pembayaran — ${historyTarget?.nama_pelanggan || ''}`}
        subtitle={`${historyTarget?.id_pelanggan || ''} · Port ${historyTarget?.nomor_port || ''}`}
        maxWidth="max-w-2xl"
      >
        {historyTarget && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="text-xs text-slate-600">
                Total <strong className="text-slate-900">{customerHistory.length}</strong> transaksi ·{' '}
                <strong className="text-emerald-700 font-mono tabular-nums">
                  {formatRupiah(customerHistoryTotal)}
                </strong>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadHistoryPdf(historyTarget)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1F44] hover:bg-[#112D5E] text-white text-xs font-semibold transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" />
                Unduh / Cetak PDF
              </button>
            </div>

            {customerHistory.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Pelanggan ini belum memiliki riwayat transaksi pembayaran.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-semibold px-3 py-2">ID Transaksi</th>
                      <th className="text-left font-semibold px-3 py-2">Periode</th>
                      <th className="text-right font-semibold px-3 py-2">Nominal</th>
                      <th className="text-left font-semibold px-3 py-2">Tanggal & Waktu</th>
                      <th className="text-left font-semibold px-3 py-2">Metode</th>
                      <th className="text-left font-semibold px-3 py-2">Penerima</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customerHistory.map((tx) => (
                      <tr
                        key={tx.id_transaksi}
                        onClick={() => onViewReceipt(tx)}
                        className="hover:bg-blue-50/40 cursor-pointer"
                      >
                        <td className="px-3 py-2.5 font-mono font-semibold text-[#1D6FEB]">{tx.id_transaksi}</td>
                        <td className="px-3 py-2.5">{formatPeriode(tx.periode_bulan, tx.periode_tahun)}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {formatRupiah(tx.nominal_pembayaran)}
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600">
                          {tx.tanggal_pembayaran} {tx.waktu_pembayaran}
                        </td>
                        <td className="px-3 py-2.5">{tx.metode_pembayaran}</td>
                        <td className="px-3 py-2.5">{tx.nama_penerima}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </ModalShell>

      {/* Confirm Deactivate/Reactivate */}
      <ConfirmModal
        open={Boolean(confirmToggle)}
        title={
          confirmToggle?.status_pelanggan === 'Aktif'
            ? 'Nonaktifkan Pelanggan?'
            : 'Aktifkan Kembali Pelanggan?'
        }
        description={
          confirmToggle?.status_pelanggan === 'Aktif'
            ? `Pelanggan "${confirmToggle?.nama_pelanggan}" akan diubah menjadi Nonaktif. Seluruh riwayat pembayarannya tetap tersimpan aman di Google Spreadsheet.`
            : `Pelanggan "${confirmToggle?.nama_pelanggan}" akan diaktifkan kembali pada Port ${confirmToggle?.nomor_port}.`
        }
        variant={confirmToggle?.status_pelanggan === 'Aktif' ? 'warning' : 'primary'}
        confirmLabel={confirmToggle?.status_pelanggan === 'Aktif' ? 'Nonaktifkan' : 'Aktifkan'}
        loading={isSaving}
        onCancel={() => setConfirmToggle(null)}
        onConfirm={async () => {
          if (!confirmToggle) return;
          setIsSaving(true);
          try {
            await onToggleStatus(
              confirmToggle.id_pelanggan,
              confirmToggle.status_pelanggan === 'Aktif' ? 'Nonaktif' : 'Aktif'
            );
            setConfirmToggle(null);
          } finally {
            setIsSaving(false);
          }
        }}
      />

      {/* Confirm Permanent Delete (only allowed when no payment history) */}
      <ConfirmModal
        open={Boolean(confirmDelete)}
        title="Hapus Data Pelanggan Permanen?"
        description={`Pelanggan "${confirmDelete?.nama_pelanggan}" (${confirmDelete?.id_pelanggan}) belum memiliki riwayat pembayaran. Data ini akan dihapus permanen dari Google Spreadsheet.`}
        variant="danger"
        confirmLabel="Hapus Permanen"
        loading={isSaving}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          setIsSaving(true);
          try {
            await onDeleteCustomer(confirmDelete.id_pelanggan);
            setConfirmDelete(null);
          } finally {
            setIsSaving(false);
          }
        }}
      />
    </div>
  );
}

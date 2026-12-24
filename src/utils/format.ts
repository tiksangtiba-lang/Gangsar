import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  CustomerPeriodSummary,
  PaymentStatus,
  Pelanggan,
  Pembayaran,
  Pengaturan,
} from '../types';

export const NAMA_BULAN = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const NAMA_BULAN_SINGKAT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agt',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export function formatRupiah(amount: number): string {
  const num = Math.round(Number(amount) || 0);
  return `Rp${num.toLocaleString('id-ID')}`;
}

export function formatPeriode(bulan: number, tahun: number): string {
  const nama = NAMA_BULAN[bulan - 1] || String(bulan);
  return `${nama} ${tahun}`;
}

export interface PeriodItem {
  bulan: number;
  tahun: number;
}

export function buildPeriodRange(
  startBulan: number,
  startTahun: number,
  endBulan: number,
  endTahun: number,
  maxMonths = 24
): PeriodItem[] {
  const startIdx = startTahun * 12 + (startBulan - 1);
  const endIdx = endTahun * 12 + (endBulan - 1);
  if (endIdx < startIdx) return [];
  const count = Math.min(maxMonths, endIdx - startIdx + 1);
  const list: PeriodItem[] = [];
  for (let i = 0; i < count; i++) {
    const idx = startIdx + i;
    list.push({
      bulan: (idx % 12) + 1,
      tahun: Math.floor(idx / 12),
    });
  }
  return list;
}

export function getWibCurrent() {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date());
  const pick = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const dd = pick('day');
  const mm = pick('month');
  const yyyy = pick('year');
  const hh = pick('hour') === '24' ? '00' : pick('hour');
  const min = pick('minute');
  return {
    hari: Number(dd),
    bulan: Number(mm),
    tahun: Number(yyyy),
    tanggal: `${dd}-${mm}-${yyyy}`,
    waktu: `${hh}:${min} WIB`,
    dateLabel: `${Number(dd)} ${NAMA_BULAN[Number(mm) - 1] || ''} ${yyyy}`,
    inputDate: `${yyyy}-${mm}-${dd}`,
  };
}

export function ddmmyyyyToInputDate(val: string): string {
  const m = val.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  return '';
}

export function inputDateToDDMMYYYY(val: string): string {
  const m = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return val;
}

export function computeCustomerPeriodSummary(
  pelanggan: Pelanggan[],
  pembayaran: Pembayaran[],
  bulan: number,
  tahun: number
): CustomerPeriodSummary[] {
  const targetBulan = Number(bulan);
  const targetTahun = Number(tahun);
  const grouped = new Map<string, Pembayaran[]>();
  for (const pay of pembayaran) {
    const payBulan = Number(String(pay.periode_bulan ?? '').trim());
    const payTahun = Number(String(pay.periode_tahun ?? '').trim());
    if (payBulan === targetBulan && payTahun === targetTahun) {
      const custKey = String(pay.id_pelanggan ?? '').trim();
      const list = grouped.get(custKey) || [];
      list.push(pay);
      grouped.set(custKey, list);
    }
  }

  return pelanggan.map((customer) => {
    const custKey = String(customer.id_pelanggan ?? '').trim();
    const txList = (grouped.get(custKey) || []).sort((a, b) =>
      String(b.id_transaksi).localeCompare(String(a.id_transaksi))
    );
    const totalDibayar = txList.reduce((acc, t) => acc + (Number(t.nominal_pembayaran) || 0), 0);
    const totalTagihan = Number(customer.biaya_bulanan) || 0;
    const sisaTagihan = Math.max(0, totalTagihan - totalDibayar);

    let status: PaymentStatus = 'Belum Bayar';
    if (customer.status_pelanggan === 'Nonaktif') {
      status = 'Nonaktif';
    } else if (totalTagihan > 0 && totalDibayar >= totalTagihan) {
      status = 'Lunas';
    } else if (totalDibayar > 0) {
      status = 'Sebagian';
    } else {
      status = 'Belum Bayar';
    }

    return {
      customer,
      status,
      totalTagihan,
      totalDibayar,
      sisaTagihan,
      penerimaTerakhir: txList[0]?.nama_penerima || '-',
      transaksiPeriode: txList,
    };
  });
}

export function parseDDMMYYYYToSortable(val: string): number {
  const m = (val || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return 0;
  return Number(`${m[3]}${m[2]}${m[1]}`);
}

export function sanitizeWhatsappNumber(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

export function buildWhatsappShareUrl(phone: string, text: string): string {
  const cleanPhone = sanitizeWhatsappNumber(phone);
  const encoded = encodeURIComponent(text);
  if (cleanPhone) {
    return `https://wa.me/${cleanPhone}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildReceiptText(
  payment: Pembayaran,
  statusLabel: string,
  pengaturan: Pengaturan
): string {
  const namaUsaha = (pengaturan.nama_usaha || 'GANGSAR NET').toUpperCase();
  const footer =
    pengaturan.catatan_kuitansi || 'Terima kasih telah menggunakan layanan Gangsar NET.';
  return [
    namaUsaha,
    'BUKTI PEMBAYARAN WIFI',
    '------------------------------',
    `Nomor Transaksi: ${payment.id_transaksi}`,
    `Nama Pelanggan: ${payment.nama_pelanggan}`,
    `Nomor Port: ${payment.nomor_port}`,
    `Periode: ${formatPeriode(payment.periode_bulan, payment.periode_tahun)}`,
    `Nominal: ${formatRupiah(payment.nominal_pembayaran)}`,
    `Tanggal: ${payment.tanggal_pembayaran}`,
    `Waktu: ${payment.waktu_pembayaran}`,
    `Metode: ${payment.metode_pembayaran}`,
    `Penerima: ${payment.nama_penerima}`,
    `Status: ${statusLabel.toUpperCase()}`,
    '------------------------------',
    footer,
  ].join('\n');
}

export function exportReceiptPdf(
  payment: Pembayaran,
  statusLabel: string,
  pengaturan: Pengaturan
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [105, 165] });
  const namaUsaha = (pengaturan.nama_usaha || 'GANGSAR NET').toUpperCase();

  doc.setFillColor(11, 31, 68);
  doc.rect(0, 0, 105, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(namaUsaha, 52.5, 12, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('BUKTI PEMBAYARAN WIFI', 52.5, 19, { align: 'center' });
  if (pengaturan.alamat_usaha) {
    doc.setFontSize(7);
    doc.text(pengaturan.alamat_usaha, 52.5, 24, { align: 'center' });
  }

  doc.setTextColor(15, 23, 42);
  let y = 38;
  const rows: Array<[string, string]> = [
    ['Nomor Transaksi', payment.id_transaksi],
    ['Nama Pelanggan', payment.nama_pelanggan],
    ['Nomor Port', payment.nomor_port],
    ['Periode', formatPeriode(payment.periode_bulan, payment.periode_tahun)],
    ['Nominal', formatRupiah(payment.nominal_pembayaran)],
    ['Tanggal', payment.tanggal_pembayaran],
    ['Waktu', payment.waktu_pembayaran],
    ['Metode', payment.metode_pembayaran],
    ['Penerima', payment.nama_penerima],
    ['Status', statusLabel.toUpperCase()],
  ];

  rows.forEach(([label, value], idx) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label, 9, y);

    doc.setFont('helvetica', idx === 4 || idx === 9 ? 'bold' : 'normal');
    doc.setTextColor(
      idx === 9
        ? statusLabel.toUpperCase() === 'LUNAS'
          ? 22
          : 180
        : 15,
      idx === 9 ? (statusLabel.toUpperCase() === 'LUNAS' ? 163 : 83) : 23,
      idx === 9 ? (statusLabel.toUpperCase() === 'LUNAS' ? 74 : 9) : 42
    );
    doc.text(value, 96, y, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(9, y + 3, 96, y + 3);
    y += 9;
  });

  if (payment.catatan) {
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    const wrappedNote = doc.splitTextToSize(`Catatan: ${payment.catatan}`, 87);
    doc.text(wrappedNote, 9, y + 2);
    y += wrappedNote.length * 4 + 4;
  }

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const footerLines = doc.splitTextToSize(
    pengaturan.catatan_kuitansi || 'Terima kasih telah menggunakan layanan Gangsar NET.',
    85
  );
  doc.text(footerLines, 52.5, Math.max(y + 6, 145), { align: 'center' });

  doc.save(`Kuitansi-${payment.id_transaksi}.pdf`);
}

export function exportToExcel(
  filename: string,
  sheetName: string,
  rows: Array<Record<string, string | number>>
) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportReportPdf(options: {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  summary?: Array<[string, string]>;
  filename: string;
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(11, 31, 68);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('GANGSAR NET', 14, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`${options.title} — ${options.subtitle}`, 14, 17);

  let startY = 30;
  if (options.summary && options.summary.length > 0) {
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9);
    let x = 14;
    options.summary.forEach(([label, value]) => {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(label, x, startY);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(11, 31, 68);
      doc.text(value, x, startY + 5);
      x += 54;
    });
    startY += 13;
  }

  autoTable(doc, {
    startY,
    head: [options.headers],
    body: options.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [11, 31, 68], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [244, 247, 251] },
  });

  doc.save(options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`);
}

export function exportCustomerHistoryPdf(
  customer: Pelanggan,
  payments: Pembayaran[],
  pengaturan: Pengaturan
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const namaUsaha = (pengaturan.nama_usaha || 'GANGSAR NET').toUpperCase();
  const wib = getWibCurrent();

  // Header Banner
  doc.setFillColor(11, 31, 68);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(namaUsaha, 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('RIWAYAT PEMBAYARAN PELANGGAN', 14, 18);

  doc.setFontSize(8);
  doc.text(`Dicetak: ${wib.tanggal} ${wib.waktu}`, pageWidth - 14, 11, { align: 'right' });
  const contactLine = [pengaturan.alamat_usaha, pengaturan.nomor_whatsapp ? `WA: ${pengaturan.nomor_whatsapp}` : '']
    .filter(Boolean)
    .join(' · ');
  if (contactLine) {
    doc.text(contactLine, pageWidth - 14, 18, { align: 'right' });
  }

  // Customer Info Box
  const infoY = 33;
  doc.setFillColor(244, 247, 251);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, infoY, pageWidth - 28, 28, 2, 2, 'FD');

  const leftFields: Array<[string, string]> = [
    ['ID Pelanggan', customer.id_pelanggan],
    ['Nama Pelanggan', customer.nama_pelanggan],
    ['Nomor Port', customer.nomor_port],
    ['Paket WiFi', `${customer.paket_wifi} (${formatRupiah(customer.biaya_bulanan)}/bln)`],
  ];
  const rightFields: Array<[string, string]> = [
    ['No. WhatsApp', customer.nomor_whatsapp || '-'],
    ['Alamat', customer.alamat || '-'],
    ['Tgl Pemasangan', customer.tanggal_pemasangan || '-'],
    ['Status', customer.status_pelanggan],
  ];

  leftFields.forEach(([label, value], i) => {
    const y = infoY + 6.5 + i * 5.6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(label, 18, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(11, 31, 68);
    const trimmed = doc.splitTextToSize(`: ${value}`, 62)[0] || `: ${value}`;
    doc.text(trimmed, 46, y);
  });

  rightFields.forEach(([label, value], i) => {
    const y = infoY + 6.5 + i * 5.6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(label, 112, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(
      label === 'Status' && value === 'Aktif' ? 22 : label === 'Status' ? 180 : 11,
      label === 'Status' && value === 'Aktif' ? 163 : label === 'Status' ? 83 : 31,
      label === 'Status' && value === 'Aktif' ? 74 : label === 'Status' ? 9 : 68
    );
    const trimmed = doc.splitTextToSize(`: ${value}`, 58)[0] || `: ${value}`;
    doc.text(trimmed, 136, y);
  });

  // Sort payments newest first
  const sorted = [...payments].sort((a, b) => b.id_transaksi.localeCompare(a.id_transaksi));
  const totalPaid = sorted.reduce((sum, p) => sum + (Number(p.nominal_pembayaran) || 0), 0);
  const lastTx = sorted[0];

  // Summary Strip
  const sumY = 67;
  doc.setFontSize(8.5);
  const summaryItems: Array<[string, string]> = [
    ['Total Transaksi', `${sorted.length} transaksi`],
    ['Total Pembayaran', formatRupiah(totalPaid)],
    [
      'Transaksi Terakhir',
      lastTx ? `${lastTx.tanggal_pembayaran} (${formatPeriode(lastTx.periode_bulan, lastTx.periode_tahun)})` : '-',
    ],
  ];
  summaryItems.forEach(([label, value], i) => {
    const x = 14 + i * 62;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(label, x, sumY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(i === 1 ? 21 : 11, i === 1 ? 128 : 31, i === 1 ? 61 : 68);
    doc.text(value, x, sumY + 5);
  });

  const tableStartY = 78;
  if (sorted.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Pelanggan ini belum memiliki riwayat transaksi pembayaran.',
      pageWidth / 2,
      tableStartY + 12,
      { align: 'center' }
    );
  } else {
    autoTable(doc, {
      startY: tableStartY,
      margin: { left: 14, right: 14, bottom: 20 },
      head: [['No', 'ID Transaksi', 'Periode', 'Tagihan', 'Dibayar', 'Tanggal & Waktu', 'Metode', 'Penerima', 'Catatan']],
      body: sorted.map((tx, idx) => [
        String(idx + 1),
        tx.id_transaksi,
        formatPeriode(tx.periode_bulan, tx.periode_tahun),
        formatRupiah(tx.nominal_tagihan),
        formatRupiah(tx.nominal_pembayaran),
        `${tx.tanggal_pembayaran}\n${tx.waktu_pembayaran}`,
        tx.metode_pembayaran,
        tx.nama_penerima,
        tx.catatan || '-',
      ]),
      foot: [['', '', '', 'TOTAL DIBAYAR', formatRupiah(totalPaid), '', '', '', '']],
      styles: { fontSize: 7.3, cellPadding: 2.2, valign: 'middle' },
      headStyles: { fillColor: [11, 31, 68], textColor: [255, 255, 255], fontStyle: 'bold' },
      footStyles: { fillColor: [241, 245, 249], textColor: [11, 31, 68], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 22 },
        2: { cellWidth: 24 },
        3: { halign: 'right', cellWidth: 20 },
        4: { halign: 'right', cellWidth: 21 },
        5: { cellWidth: 24 },
        6: { cellWidth: 19 },
        7: { cellWidth: 20 },
        8: { cellWidth: 'auto' },
      },
    });
  }

  // Footer note & page numbers
  const totalPages = doc.getNumberOfPages();
  const footerNote =
    pengaturan.catatan_kuitansi || 'Terima kasih telah menggunakan layanan Gangsar NET.';
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(footerNote, 14, 289);
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - 14, 289, { align: 'right' });
  }

  const safeName = customer.nama_pelanggan.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Pelanggan';
  doc.save(`Riwayat-Pembayaran-${customer.id_pelanggan}-${safeName}.pdf`);
}


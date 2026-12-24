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
  const grouped = new Map<string, Pembayaran[]>();
  for (const pay of pembayaran) {
    if (Number(pay.periode_bulan) === bulan && Number(pay.periode_tahun) === tahun) {
      const list = grouped.get(pay.id_pelanggan) || [];
      list.push(pay);
      grouped.set(pay.id_pelanggan, list);
    }
  }

  return pelanggan.map((customer) => {
    const txList = (grouped.get(customer.id_pelanggan) || []).sort((a, b) =>
      b.id_transaksi.localeCompare(a.id_transaksi)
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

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

export interface WibTimestamp {
  tanggal: string; // DD-MM-YYYY
  waktu: string; // HH:mm WIB
  iso: string; // DD-MM-YYYY HH:mm:ss WIB
  bulan: number; // 1..12
  tahun: number;
  hari: number;
  formattedLong: string;
}

export function getWibNow(date: Date = new Date()): WibTimestamp {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';

  const dd = pick('day');
  const mm = pick('month');
  const yyyy = pick('year');
  const hh = pick('hour') === '24' ? '00' : pick('hour');
  const min = pick('minute');
  const sec = pick('second');

  const bulan = Number(mm);
  const tahun = Number(yyyy);
  const hari = Number(dd);

  return {
    tanggal: `${dd}-${mm}-${yyyy}`,
    waktu: `${hh}:${min} WIB`,
    iso: `${dd}-${mm}-${yyyy} ${hh}:${min}:${sec} WIB`,
    bulan,
    tahun,
    hari,
    formattedLong: `${hari} ${NAMA_BULAN[bulan - 1] || ''} ${tahun}`,
  };
}

export function formatPeriodLabel(bulan: number, tahun: number): string {
  const name = NAMA_BULAN[bulan - 1] || String(bulan);
  return `${name} ${tahun}`;
}

export function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = String(value ?? '')
    .replace(/[^\d.-]/g, '')
    .trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatRupiah(amount: number): string {
  const num = Math.round(toNumber(amount));
  return `Rp${num.toLocaleString('id-ID')}`;
}

export function normalizePort(port: string): string {
  const trimmed = port.trim();
  if (/^\d+$/.test(trimmed) && trimmed.length === 1) {
    return `0${trimmed}`;
  }
  return trimmed;
}

export function normalizeDateDDMMYYYY(input: string): string {
  const trimmed = input.trim();
  if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-');
    return `${d}-${m}-${y}`;
  }
  return trimmed || getWibNow().tanggal;
}

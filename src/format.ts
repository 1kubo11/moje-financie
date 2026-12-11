const eur = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
const eurRound = new Intl.NumberFormat('sk-SK', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

export const fmtEur = (n: number) => eur.format(n);
export const fmtEurShort = (n: number) => (Math.abs(n) >= 1000 ? eurRound.format(n) : eur.format(n));
export const fmtSigned = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + eur.format(Math.abs(n));

/** YYYY-MM-DD → DD.MM.RRRR */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

/** Dnešný dátum v miestnom čase ako YYYY-MM-DD */
export function todayIso(): string {
  return toIso(new Date());
}

export function toIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "Dnes", "Včera" alebo DD.MM.RRRR */
export function fmtDateFriendly(iso: string): string {
  const today = todayIso();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (iso === today) return 'Dnes';
  if (iso === toIso(y)) return 'Včera';
  return fmtDate(iso);
}

const MONTHS = [
  'január', 'február', 'marec', 'apríl', 'máj', 'jún',
  'júl', 'august', 'september', 'október', 'november', 'december',
];

export interface Month {
  year: number;
  month: number; // 0–11
}

export const currentMonth = (): Month => {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() };
};

export const shiftMonth = (m: Month, delta: number): Month => {
  const d = new Date(m.year, m.month + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
};

export const monthLabel = (m: Month) => {
  const name = MONTHS[m.month];
  return name.charAt(0).toUpperCase() + name.slice(1) + ' ' + m.year;
};

export const monthRange = (m: Month) => ({
  from: toIso(new Date(m.year, m.month, 1)),
  to: toIso(new Date(m.year, m.month + 1, 0)),
});

export const sameMonth = (a: Month, b: Month) => a.year === b.year && a.month === b.month;

/** Prijme "12,50", "12.50", "1 200,5" → číslo alebo NaN */
export function parseAmount(s: string): number {
  const clean = s.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return NaN;
  return Math.round(parseFloat(clean) * 100) / 100;
}

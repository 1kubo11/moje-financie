/* Čisté funkcie na čítanie bankových výpisov (bez UI) – pokryté testami v parse.test.ts */

export type Cell = string | number | boolean | Date | null;
export type Grid = Cell[][];

/* ---------- Text a kódovanie ---------- */

/** Dekóduje súbor: UTF-8, inak Windows-1250 (staršie exporty slovenských bánk) */
export function decodeText(buf: ArrayBuffer): string {
  let bytes = new Uint8Array(buf);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1250').decode(bytes);
  }
}

/** Malé písmená, bez diakritiky, len písmená/čísla oddelené medzerou */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* ---------- CSV ---------- */

export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
  let best = ';', bestScore = -1;
  for (const d of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => splitCsvLine(l, d).length);
    const wide = counts.filter((c) => c > 1);
    if (!wide.length) continue;
    // najčastejší počet stĺpcov × koľko riadkov ho má
    const freq = new Map<number, number>();
    wide.forEach((c) => freq.set(c, (freq.get(c) || 0) + 1));
    const [cols, n] = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    const score = n * 100 + cols;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

function splitCsvLine(line: string, d: string): string[] {
  return parseCsv(line, d)[0] || [];
}

/** CSV parser s podporou úvodzoviek, "" a zalomení riadkov v úvodzovkách */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += ch;
    } else if (ch === '"' && field.trim() === '') { inQ = true; field = ''; }
    else if (ch === d) { row.push(field.trim()); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim()); field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/* ---------- Bunky ---------- */

export function cellText(c: Cell): string {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return isNaN(c.getTime()) ? '' : c.toISOString().slice(0, 10);
  return String(c).trim();
}

const pad = (n: number) => String(n).padStart(2, '0');

function validDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Dátum z bunky → YYYY-MM-DD alebo null */
export function parseDateCell(c: Cell, fallbackYear?: number): string | null {
  if (c === null || c === undefined || c === '') return null;
  if (c instanceof Date) {
    if (isNaN(c.getTime())) return null;
    // Excel dátumy prichádzajú ako UTC polnoc
    return validDate(c.getUTCFullYear(), c.getUTCMonth() + 1, c.getUTCDate());
  }
  if (typeof c === 'number') {
    // sériové číslo Excelu (dni od 30.12.1899)
    if (c > 30000 && c < 80000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(c) * 86400000);
      return validDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
    return null;
  }
  const s = String(c).trim();
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2,4})(?!\d)/);
  if (m) return validDate(+m[3], +m[2], +m[1]);
  // "05.12." bez roka (niektoré PDF výpisy) – rok sa doplní z ostatných dátumov vo výpise
  m = s.match(/^(\d{1,2})\.\s?(\d{1,2})\.?(?:\s|$)/);
  if (m && fallbackYear) return validDate(fallbackYear, +m[2], +m[1]);
  return null;
}

/** Suma z bunky → číslo (so znamienkom) alebo null. Zvládne "1 234,56", "-12.50 EUR", "12,50-", "(5,00)" */
export function parseAmountCell(c: Cell): number | null {
  if (c === null || c === undefined || c === '') return null;
  if (typeof c === 'number') return isFinite(c) ? Math.round(c * 100) / 100 : null;
  if (typeof c !== 'string') return null;
  let s = c.replace(/[  \s]/g, '').replace(/[−–]/g, '-');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/eur|€|[a-z]{3}$/gi, '');
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  else if (s.startsWith('+')) s = s.slice(1);
  if (!/^[\d.,']+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace(/'/g, '');
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    const th = dec === '.' ? ',' : '.';
    s = s.split(th).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    // čiarka je desatinná (1-2 číslice za ňou), inak oddeľuje tisíce
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length <= 2 ? parts.join('.') : parts.join('');
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    if (parts.length > 2 || (parts[1].length === 3 && parts[0] !== '0')) s = parts.join('');
  }
  const n = parseFloat(s);
  if (!isFinite(n)) return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

/* ---------- Hlavička a stĺpce ---------- */

const nonEmpty = (r: Cell[]) => r.filter((c) => cellText(c) !== '').length;

/** Odhad riadku s hlavičkou (výpisy majú často nad tabuľkou info o účte) */
export function detectHeaderRow(grid: Grid): number {
  // 1. riadok, ktorý má stĺpec s dátumom aj so sumou podľa názvu
  for (let i = 0; i < Math.min(grid.length, 80); i++) {
    const names = grid[i].map((c) => normalize(cellText(c)));
    const has = (keys: (keyof Mapping)[]) => names.some((n) => n.length < 40 && GUESS.some(([k, re]) => keys.includes(k) && re.test(n)));
    if (has(['date']) && has(['amount', 'debit', 'credit'])) return i;
  }
  // 2. inak prvý "textový" riadok so šírkou tabuľky
  const counts = grid.slice(0, 200).map(nonEmpty);
  const freq = new Map<number, number>();
  counts.filter((c) => c >= 2).forEach((c) => freq.set(c, (freq.get(c) || 0) + 1));
  const width = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 2;
  for (let i = 0; i < Math.min(grid.length, 40); i++) {
    const r = grid[i];
    if (nonEmpty(r) < Math.max(2, Math.ceil(width * 0.6))) continue;
    const texty = r.filter((c) => {
      const t = cellText(c);
      return t !== '' && parseAmountCell(c) === null && parseDateCell(c) === null;
    }).length;
    if (texty >= Math.ceil(nonEmpty(r) * 0.6)) return i;
  }
  return 0;
}

export const headerSignature = (row: Cell[]) => row.map((c) => normalize(cellText(c))).join('|');

export interface Mapping {
  date: number;
  amount: number | null; // jeden stĺpec so znamienkom
  debit: number | null; // alebo dva stĺpce: výdavky
  credit: number | null; // a príjmy
  description: number | null;
  description2: number | null;
  counterparty: number | null;
  balance?: number | null; // zostatok po pohybe (nepovinné)
  account?: number | null; // číslo účtu / IBAN protistrany (nepovinné)
  invert: boolean;
}

export const emptyMapping = (): Mapping => ({
  date: -1, amount: null, debit: null, credit: null,
  description: null, description2: null, counterparty: null, balance: null, account: null, invert: false,
});

const GUESS: [keyof Mapping, RegExp][] = [
  ['balance', /(zostatok|balance|saldo|kontostand|disponibil)/],
  ['date', /^(datum|date|buchungstag|buchungsdatum|datum zauctovania|datum transakcie|datum splatnosti|datum uctovania|zauctovane|valuta|booking date|completed date|started date|datum operacie)/],
  ['amount', /^(suma|ciastka|amount|betrag|objem|hodnota|suma transakcie|ciastka transakcie|suma v mene uctu|splatka|vyska splatky)/],
  ['debit', /^(debet|vydaj|vydavky|odchadzajuce|soll|debit|vyber)/],
  ['credit', /^(kredit|prijem|prijmy|prichadzajuce|haben|credit|vklad)/],
  ['counterparty', /(protistrana|nazov protiuctu|nazov protistrany|prijemca|platitel|obchodnik|counterparty|merchant|empfanger|auftraggeber|beguenstigter|partner|nazov uctu protistrany|meno protistrany|^nazov$|^meno$|^name$)/],
  ['account', /(cislo uctu|cislo protiuctu|protiucet|ucet protistrany|iban|kontonummer|account number)/],
  ['description', /(popis|description|ucel|verwendungszweck|sprava pre prijemcu|sprava pre prijimatela|informacia pre prijemcu|poznamka|detail|text|reference|referencia|oznacenie)/],
];

/** Odhadne priradenie stĺpcov podľa názvov v hlavičke */
export function guessMapping(header: Cell[]): Mapping {
  const m = emptyMapping();
  const names = header.map((c) => normalize(cellText(c)));
  const used = new Set<number>();
  for (const [key, re] of GUESS) {
    for (let i = 0; i < names.length; i++) {
      if (used.has(i) || !names[i] || !re.test(names[i])) continue;
      if (key === 'description' && m.description !== null) {
        if (m.description2 === null) { m.description2 = i; used.add(i); }
        continue;
      }
      if ((m as any)[key] !== null && (m as any)[key] !== -1) continue;
      (m as any)[key] = i;
      used.add(i);
      if (key !== 'description') break;
    }
  }
  if (m.amount !== null) { m.debit = null; m.credit = null; }
  return m;
}

/* ---------- Riadky výpisu ---------- */

export interface ParsedRow {
  index: number; // riadok v súbore
  date: string;
  amount: number; // so znamienkom: − výdavok, + príjem
  description: string;
  counterparty: string;
  balance?: number | null;
  account?: string; // číslo účtu protistrany
}

/** Najčastejší rok medzi úplnými dátumami v súbore */
function commonYear(grid: Grid): number | undefined {
  const f = new Map<number, number>();
  for (const r of grid) for (const c of r) {
    const d = parseDateCell(c);
    if (d) f.set(+d.slice(0, 4), (f.get(+d.slice(0, 4)) || 0) + 1);
  }
  const best = [...f.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (best) return best;
  // rok spomenutý kdekoľvek v texte (napr. "Výpis 12/2026"), inak aktuálny
  for (const r of grid) for (const c of r) {
    const m = cellText(c).match(/\b(20[2-9]\d)\b/);
    if (m) return +m[1];
  }
  return new Date().getFullYear();
}

export function mapRows(grid: Grid, headerRow: number, m: Mapping, opts: { continuation?: boolean } = {}): { rows: ParsedRow[]; errors: number } {
  const rows: ParsedRow[] = [];
  let errors = 0;
  const year = commonYear(grid);
  const headerSig = grid[headerRow] ? headerSignature(grid[headerRow]) : '';
  let lastIdx = -10, extra = 0;
  for (let i = headerRow + 1; i < grid.length; i++) {
    const r = grid[i];
    if (nonEmpty(r) === 0) continue;
    const date = m.date >= 0 ? parseDateCell(r[m.date] ?? null, year) : null;
    let amount: number | null = null;
    if (m.amount !== null) amount = parseAmountCell(r[m.amount] ?? null);
    else {
      const d = m.debit !== null ? parseAmountCell(r[m.debit] ?? null) : null;
      const c = m.credit !== null ? parseAmountCell(r[m.credit] ?? null) : null;
      if (d) amount = -Math.abs(d);
      else if (c) amount = Math.abs(c);
    }
    if (amount !== null && m.invert) amount = -amount;
    if (!date || amount === null || amount === 0) {
      // PDF: popis pohybu často pokračuje na ďalšom riadku bez dátumu a sumy
      if (opts.continuation && !date && amount === null && i === lastIdx + 1 && extra < 3 && headerSignature(r) !== headerSig) {
        const text = r.map((c) => cellText(c)).filter(Boolean).join(' ').replace(/\s+/g, ' ');
        const prev = rows[rows.length - 1];
        const footer = /\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}|zostatok|stav uctu|saldo|stand am|kontostand|strana|seite|page|spolu|celkom|obrat|sucet|summe|total/i;
        if (prev && text.length <= 140 && !footer.test(text)) {
          prev.description = prev.description ? `${prev.description} ${text}` : text;
          lastIdx = i;
          extra++;
          continue;
        }
      }
      // súčtové riadky a pätičky výpisu ticho preskočíme, chybu počítame len ak riadok vyzerá ako pohyb
      if (date || amount) errors++;
      continue;
    }
    lastIdx = i;
    extra = 0;
    const pick = (k: number | null) => (k === null ? '' : cellText(r[k] ?? null).replace(/\s+/g, ' '));
    const description = [pick(m.description), pick(m.description2)].filter(Boolean).join(' · ');
    const balance = m.balance !== null && m.balance !== undefined ? parseAmountCell(r[m.balance] ?? null) : null;
    const account = m.account !== null && m.account !== undefined ? pick(m.account) : '';
    rows.push({ index: i, date, amount, description, counterparty: pick(m.counterparty), balance, ...(account ? { account } : {}) });
  }
  return { rows, errors };
}

/** Text pre odtlačok pohybu (detekcia duplicít); occurrence rozlíši rovnaké pohyby v jeden deň */
export function fingerprintText(r: ParsedRow, occurrence: number): string {
  return [r.date, r.amount.toFixed(2), normalize(r.description), normalize(r.counterparty), occurrence].join('|');
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

export async function fingerprints(rows: ParsedRow[]): Promise<string[]> {
  const seen = new Map<string, number>();
  return Promise.all(
    rows.map((r) => {
      const base = fingerprintText(r, 0);
      const occ = seen.get(base) || 0;
      seen.set(base, occ + 1);
      return sha256(fingerprintText(r, occ));
    }),
  );
}

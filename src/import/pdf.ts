/* Čítanie PDF výpisov: text z PDF → riadky → tabuľka (Grid) pre bežný import */
import { cellText, parseAmountCell, parseDateCell, type Grid } from './parse';

export interface PdfItem { x: number; w: number; str: string }
export interface PdfLine { page: number; y: number; items: PdfItem[] }

/** Načíta text z PDF a zoskupí ho do riadkov podľa výšky na stránke */
export async function readPdfLines(data: ArrayBuffer): Promise<PdfLine[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const workerUrl = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  let cancelled = false;
  task.onPassword = (update: (pw: string) => void, reason: number) => {
    const pw = prompt(reason === 2 ? 'Nesprávne heslo. Zadaj heslo k PDF znova:' : 'PDF výpis je chránený heslom. Zadaj heslo:');
    if (pw === null) {
      cancelled = true;
      task.destroy();
    } else update(pw);
  };
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    if (cancelled) throw new Error('Bez hesla PDF neotvorím.');
    throw e;
  }
  const lines: PdfLine[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = (tc.items as any[])
      .filter((it) => typeof it.str === 'string' && it.str.trim() !== '')
      .map((it) => ({ x: it.transform[4] as number, y: it.transform[5] as number, w: it.width as number, h: Math.abs(it.transform[3] as number) || 8, str: it.str as string }));
    lines.push(...groupLines(items, p));
    page.cleanup();
  }
  await task.destroy();
  return lines;
}

/** Položky s podobnou výškou (y) patria do jedného riadku */
export function groupLines(items: { x: number; y: number; w: number; h: number; str: string }[], page: number): PdfLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const out: (PdfLine & { h: number })[] = [];
  for (const it of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - it.y) <= Math.max(2, Math.min(last.h, it.h) * 0.45)) last.items.push({ x: it.x, w: it.w, str: it.str });
    else out.push({ page, y: it.y, h: it.h, items: [{ x: it.x, w: it.w, str: it.str }] });
  }
  return out.map(({ page, y, items }) => ({ page, y, items: items.sort((a, b) => a.x - b.x) }));
}

interface Chunk { x0: number; x1: number; text: string }

/** Spojí blízke položky riadku do "buniek" podľa medzier */
export function chunks(line: PdfLine, gap = 7): Chunk[] {
  const out: Chunk[] = [];
  for (const it of line.items) {
    const last = out[out.length - 1];
    const space = last ? it.x - last.x1 : Infinity;
    if (last && space < gap) {
      last.text += (space > 1 && !last.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str;
      last.x1 = Math.max(last.x1, it.x + it.w);
    } else out.push({ x0: it.x, x1: it.x + it.w, text: it.str });
  }
  return out.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => c.text);
}

/** Každý riadok rozdelený podľa medzier (na odhad hlavičky) */
export const linesToGapGrid = (lines: PdfLine[]): Grid => lines.map((l) => chunks(l).map((c) => c.text));

/**
 * Tabuľka podľa stĺpcov hlavičky: bunky každého riadku sa priradia k stĺpcu,
 * pod ktorým ležia (čísla a dátumy podľa stredu, text podľa začiatku).
 */
export function linesToColumnGrid(lines: PdfLine[], headerIdx: number): Grid {
  const header = lines[headerIdx] ? chunks(lines[headerIdx]) : [];
  if (header.length < 2) return linesToGapGrid(lines);
  const bounds = header.map((h, i) => (i === 0 ? -Infinity : (header[i - 1].x1 + h.x0) / 2));
  const colOf = (pos: number) => {
    let c = 0;
    for (let i = 0; i < bounds.length; i++) if (pos >= bounds[i]) c = i;
    return c;
  };
  return lines.map((l, li) => {
    if (li === headerIdx) return header.map((h) => h.text);
    const row: string[] = header.map(() => '');
    for (const c of chunks(l)) {
      const numeric = parseAmountCell(c.text) !== null || parseDateCell(c.text) !== null;
      const col = colOf(numeric ? (c.x0 + c.x1) / 2 : c.x0 + 1);
      row[col] = row[col] ? `${row[col]} ${c.text}` : c.text;
    }
    return row;
  });
}

/** Ľudsky čitateľný text riadku (pre pokračovanie popisu na ďalšom riadku) */
export const rowText = (r: Grid[number]) => r.map((c) => cellText(c)).filter(Boolean).join(' ');

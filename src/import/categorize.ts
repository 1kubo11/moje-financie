import type { Category, TxType, WalletId } from '../types';
import { normalize } from './parse';

export interface Rule {
  id: string;
  pattern: string; // normalizovaný text, ktorý sa hľadá v popise a protistrane
  category_id: string | null;
  action: 'category' | 'skip';
}

export type SuggestSource = 'rule' | 'builtin' | 'learned' | 'manual' | null;

export interface Suggestion {
  categoryId: string | null;
  wallet: WalletId;
  skip: boolean;
  source: SuggestSource;
  ruleId?: string;
}

const hay = (description: string, counterparty: string) => ` ${normalize(description + ' ' + counterparty)} `;
const has = (h: string, pattern: string) => pattern !== '' && h.includes(` ${pattern}`);

/* ---------- Vstavané návrhy podľa známych obchodníkov ---------- */

type Target = Partial<Record<WalletId, string>>;
interface Builtin { kw: string[]; kind: TxType; target: Target }

/** "slovo" = celé slovo/fráza, "zaciatok*" = slovo začínajúce takto */
const builtinHit = (h: string, k: string) =>
  k.endsWith('*') ? has(h, normalize(k.slice(0, -1))) : h.includes(` ${normalize(k)} `);

const FUEL: Target = { rodina: 'Auto – nafta', zivnost: 'Nafta / cestovanie' };

const BUILTINS: Builtin[] = [
  { kind: 'vydavok', kw: ['xtb'], target: { investicie: 'XTB' } },
  { kind: 'vydavok', kw: ['finax'], target: { investicie: 'Finax' } },
  { kind: 'prijem', kw: ['xtb', 'finax'], target: { investicie: 'Výber z investícií' } },
  { kind: 'prijem', kw: ['martec'], target: { zivnost: 'Príjmy od Martec SK' } },
  { kind: 'vydavok', kw: ['socialna poist*'], target: { zivnost: 'Sociálna poisťovňa' } },
  { kind: 'vydavok', kw: ['vszp', 'vseobecna zdravotna', 'dovera', 'union zdravotna', 'zdravotna poistovna'], target: { zivnost: 'Zdravotná poisťovňa' } },
  { kind: 'vydavok', kw: ['uctovn*'], target: { zivnost: 'Účtovníctvo' } },
  {
    kind: 'vydavok',
    kw: ['shell', 'omv', 'slovnaft', 'aral', 'esso', 'jet', 'totalenergies', 'total', 'tankstelle*', 'agip', 'orlen', 'mol', 'benzinol', 'avia', 'hem tankstelle', 'star tankstelle', 'westfalen', 'circle k', 'tamoil', 'cerpacia stanica', 'pumpa'],
    target: FUEL,
  },
  {
    kind: 'vydavok',
    kw: ['tesco', 'kaufland', 'lidl', 'billa', 'coop jednota', 'jednota', 'rewe', 'aldi', 'edeka', 'penny', 'netto', 'fresh', 'terno', 'labaa', 'norma', 'hofer', 'metro', 'potraviny', 'globus', 'yeme'],
    target: { rodina: 'Jedlo a potraviny' },
  },
  {
    kind: 'vydavok',
    kw: ['netflix', 'spotify', 'disney', 'hbo', 'max com', 'apple com', 'icloud', 'youtube', 'google one', 'amazon prime', 'prime video', 'voyo', 'skylink', 'antik'],
    target: { rodina: 'Predplatné' },
  },
  { kind: 'vydavok', kw: ['orange', 'telekom', 'o2', '4ka', 'vodafone', 'swan'], target: { zivnost: 'Telefón' } },
  {
    kind: 'vydavok',
    kw: ['zse', 'spp', 'vse', 'sse', 'stredoslovenska energetika', 'vychodoslovenska energetika', 'zapadoslovenska energetika', 'vodarensk*', 'vodaren*', 'elektrina', 'plyn', 'energie', 'mestsky urad', 'obecny urad', 'odpad'],
    target: { rodina: 'Bývanie a energie' },
  },
  { kind: 'vydavok', kw: ['lekaren*', 'dr max', 'benu', 'apotheke', 'nemocnica', 'ambulancia', 'poliklinika', 'zubar', 'stomatolog'], target: { rodina: 'Zdravie' } },
  { kind: 'vydavok', kw: ['booking com', 'airbnb', 'hotel*', 'pension', 'monteurzimmer', 'unterkunft', 'ferienwohnung'], target: { rodina: 'Ubytovanie v Nemecku' } },
  { kind: 'vydavok', kw: ['hornbach', 'obi', 'bauhaus', 'baumax', 'siko', 'k mont', 'hagard', 'stavebnin*', 'stavmat', 'xella', 'wienerberger'], target: { stavba: 'Materiál' } },
  { kind: 'vydavok', kw: ['dracik', 'hracky', 'materska skola', 'skolk*', 'skolsk*', 'krouzok'], target: { rodina: 'Deti' } },
  { kind: 'vydavok', kw: ['h m', 'zara', 'reserved', 'deichmann', 'ccc', 'primark', 'sinsay', 'kik', 'takko', 'decathlon', 'new yorker', 'pepco'], target: { rodina: 'Oblečenie' } },
  { kind: 'vydavok', kw: ['mcdonald*', 'kfc', 'burger king', 'restaurant*', 'restaurac*', 'pizzeri*', 'cinema', 'cinemax', 'kino', 'bistro', 'kaviaren*'], target: { rodina: 'Zábava' } },
];

function findCategory(cats: Category[], wallet: WalletId, name: string, kind: TxType) {
  const n = normalize(name);
  return cats.find((c) => c.wallet === wallet && c.kind === kind && normalize(c.name) === n);
}

/**
 * Navrhne kategóriu pre jeden pohyb:
 * 1. tvoje pravidlá (najdlhší zhodný text vyhráva), 2. vstavané návrhy, 3. nič
 */
export function suggest(
  row: { description: string; counterparty: string; amount: number },
  rules: Rule[],
  cats: Category[],
  catById: Map<string, Category>,
  defaultWallet: WalletId,
): Suggestion {
  const kind: TxType = row.amount < 0 ? 'vydavok' : 'prijem';
  const h = hay(row.description, row.counterparty);

  const sorted = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const r of sorted) {
    if (!has(h, r.pattern)) continue;
    if (r.action === 'skip') return { categoryId: null, wallet: defaultWallet, skip: true, source: 'rule', ruleId: r.id };
    const c = r.category_id ? catById.get(r.category_id) : undefined;
    if (c && c.kind === kind) return { categoryId: c.id, wallet: c.wallet, skip: false, source: 'rule', ruleId: r.id };
  }

  for (const b of BUILTINS) {
    if (b.kind !== kind || !b.kw.some((k) => builtinHit(h, k))) continue;
    const wallets = (Object.keys(b.target) as WalletId[]);
    const order = wallets.includes(defaultWallet) ? [defaultWallet, ...wallets.filter((w) => w !== defaultWallet)] : wallets;
    for (const w of order) {
      const c = findCategory(cats, w, b.target[w]!, kind);
      if (c) return { categoryId: c.id, wallet: c.wallet, skip: false, source: 'builtin' };
    }
  }
  return { categoryId: null, wallet: defaultWallet, skip: false, source: null };
}

/* ---------- Kľúč pre učenie z opráv ---------- */

const NOISE = new Set(
  ('platba platby kartou karta karty card nakup nakupy transakcia pos debet kredit debit credit prevod prevody trvaly trvalym prikaz ' +
    'inkaso vyber vklad atm bankomat eur euro sepa payment purchase ucet uctu uctom sk de at cz hu pl sro s r o a as gmbh co kg ag spol ltd inc ' +
    'se ohg mbh slovakia slovensko the na z zo do od pre v vs ks ss ref referencia sprava prijimatela prijemcu platitel okamzita okamzity ' +
    'cislo datum dna pay applepay gpay googlepay contactless bezkontaktna online internet www com eshop shop ' +
    'lastschrift ueberweisung gutschrift kartenzahlung zahlung kauf und fur bei von').split(' '),
);

/** Z popisu/protistrany vytiahne krátky kľúčový text pre nové pravidlo (napr. "shell", "dr max") */
export function deriveKey(description: string, counterparty: string): string {
  const words = (s: string) => normalize(s).split(' ').filter((w) => w.length >= 2 && !/\d/.test(w) && !NOISE.has(w));
  const w = words(counterparty).length ? words(counterparty) : words(description);
  if (!w.length) return '';
  return (w[0].length < 4 && w[1] ? `${w[0]} ${w[1]}` : w[0]).slice(0, 60);
}

/** Či text pravidla zodpovedá pohybu (pre náhľad v nastaveniach) */
export const ruleMatches = (pattern: string, description: string, counterparty: string) =>
  has(hay(description, counterparty), normalize(pattern));

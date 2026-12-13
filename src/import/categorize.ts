import type { Category, TxType, WalletId } from '../types';
import { normalize } from './parse';

export interface Rule {
  id: string;
  pattern: string; // normalizovaný text, ktorý sa hľadá v popise a protistrane
  category_id: string | null;
  action: 'category' | 'skip';
}

export type SuggestSource = 'rule' | 'history' | 'builtin' | 'learned' | 'manual' | null;

export interface Suggestion {
  categoryId: string | null;
  wallet: WalletId;
  skip: boolean;
  transfer?: boolean; // prevod medzi vlastnými účtami
  source: SuggestSource;
  ruleId?: string;
}

export const hay = (description: string, counterparty: string) => ` ${normalize(description + ' ' + counterparty)} `;
const has = (h: string, pattern: string) => pattern !== '' && h.includes(` ${pattern}`);

/* ---------- Vstavané návrhy podľa známych obchodníkov ---------- */

type Target = Partial<Record<WalletId, string>>;
interface Builtin { kw: string[]; kind: TxType; target: Target }

/** "slovo" = celé slovo/fráza, "zaciatok*" = slovo začínajúce takto */
const builtinHit = (h: string, k: string) =>
  k.endsWith('*') ? has(h, normalize(k.slice(0, -1))) : h.includes(` ${normalize(k)} `);

const FUEL: Target = { rodina: 'Auto – nafta', zivnost: 'Nafta / cestovanie' };

const ROAD: Target = { zivnost: 'Nafta / cestovanie', rodina: 'Auto – nafta' };
const TOOLS: Target = { zivnost: 'Náradie a materiál', stavba: 'Elektro' };
const HARDWARE: Target = { stavba: 'Materiál', zivnost: 'Náradie a materiál' };

const BUILTINS: Builtin[] = [
  // investície a príjmy
  { kind: 'vydavok', kw: ['xtb'], target: { investicie: 'XTB' } },
  { kind: 'vydavok', kw: ['finax'], target: { investicie: 'Finax' } },
  { kind: 'vydavok', kw: ['sporiaci ucet', 'sporenie', 'sporiaci', 'termin* vklad', 'tagesgeld'], target: { investicie: 'Sporiaci účet' } },
  { kind: 'prijem', kw: ['xtb', 'finax'], target: { investicie: 'Výber z investícií' } },
  { kind: 'prijem', kw: ['martec'], target: { zivnost: 'Príjmy od Martec SK' } },
  { kind: 'prijem', kw: ['pridav*', 'materske', 'rodicovsky prispevok', 'socialna poist*', 'urad prace', 'danovy bonus', 'kindergeld', 'vratka dane', 'preplatok'], target: { rodina: 'Iný príjem' } },
  // odvody, dane, účtovníctvo
  { kind: 'vydavok', kw: ['socialna poist*'], target: { zivnost: 'Sociálna poisťovňa' } },
  { kind: 'vydavok', kw: ['vszp', 'vseobecna zdravotna', 'dovera', 'union zdravotna', 'zdravotna poist*'], target: { zivnost: 'Zdravotná poisťovňa' } },
  { kind: 'vydavok', kw: ['uctovn*', 'danov* poradc*', 'steuerberat*'], target: { zivnost: 'Účtovníctvo' } },
  { kind: 'vydavok', kw: ['danovy urad', 'financna sprava', 'dan z prijmu', 'dan z motorovych', 'finanzamt'], target: { zivnost: 'Iné' } },
  // auto a cestovanie
  {
    kind: 'vydavok',
    kw: ['shell', 'omv', 'slovnaft', 'aral', 'esso', 'jet', 'totalenergies', 'total', 'tankstelle*', 'agip', 'eni', 'orlen', 'mol', 'benzinol',
      'avia', 'hem', 'star', 'westfalen', 'circle k', 'tamoil', 'q1', 'bft', 'raiffeisen tank*', 'oil', 'cerpacia stanica', 'pumpa', 'diesel', 'nafta', 'tankovanie'],
    target: FUEL,
  },
  { kind: 'vydavok', kw: ['eznamka', 'e znamka', 'dialnicna znamka', 'narodna dialnicna', 'ndsas', 'asfinag', 'vignette', 'mytny', 'maut*', 'toll*', 'parkovanie', 'parking', 'parkhaus'], target: ROAD },
  { kind: 'vydavok', kw: ['deutsche bahn', 'db fernverkehr', 'db vertrieb', 'flixbus', 'regiojet', 'leo express', 'zssk', 'ryanair', 'wizz', 'wizzair', 'eurowings', 'lufthansa', 'student agency', 'bolt', 'uber'], target: ROAD },
  { kind: 'vydavok', kw: ['pzp', 'havarijn*', 'kasko', 'autopoist*', 'kfz versicherung'], target: { rodina: 'Auto – poistenie' } },
  { kind: 'vydavok', kw: ['autoservis', 'pneuservis', 'pneu*', 'stk', 'emisna kontrola', 'seat servis', 'autodiely', 'inter cars', 'atu', 'werkstatt', 'reifen*'], target: { rodina: 'Auto – servis' } },
  // jedlo a domácnosť
  {
    kind: 'vydavok',
    kw: ['tesco', 'kaufland', 'lidl', 'billa', 'coop jednota', 'jednota', 'rewe', 'aldi', 'edeka', 'penny', 'netto', 'fresh', 'terno', 'labaa',
      'norma', 'hofer', 'metro', 'potraviny', 'globus', 'yeme', 'kraj potraviny', 'marktkauf', 'real', 'nahkauf', 'tegut', 'famila', 'globus baumarkt',
      'dm', 'dm drogerie', 'rossmann', 'muller', 'mueller drogerie', 'teta', 'backerei*', 'baeckerei*', 'bakery', 'pekaren*', 'maso*', 'metzgerei', 'mliekaren', 'rozvoz', 'rohlik', 'wolt', 'foodora', 'bistro dodavka'],
    target: { rodina: 'Jedlo a potraviny' },
  },
  {
    kind: 'vydavok',
    kw: ['netflix', 'spotify', 'disney', 'hbo', 'max com', 'apple com', 'icloud', 'itunes', 'youtube', 'google one', 'google storage', 'amazon prime', 'prime video', 'voyo', 'skylink', 'antik',
      'openai', 'chatgpt', 'anthropic', 'claude ai', 'microsoft', 'office 365', 'adobe', 'canva', 'dropbox', 'audible', 'kindle', 'playstation', 'xbox', 'nintendo', 'steam', 'patreon'],
    target: { rodina: 'Predplatné' },
  },
  { kind: 'vydavok', kw: ['orange', 'telekom', 'o2', '4ka', 'vodafone', 'swan', 'aldi talk', 'congstar', 'lebara', 'lycamobile', 'fonic'], target: { zivnost: 'Telefón' } },
  { kind: 'vydavok', kw: ['hypotek*', 'hypo uver', 'hypoteka', 'splatka uveru', 'splatka hypo*', 'uver na byvanie', 'csob hypo*'], target: { rodina: 'Hypotéka' } },
  {
    kind: 'vydavok',
    kw: ['zse', 'spp', 'vse', 'sse', 'stredoslovenska energetika', 'vychodoslovenska energetika', 'zapadoslovenska energetika', 'vodarensk*', 'vodaren*', 'elektrina',
      'plyn', 'energie', 'mestsky urad', 'obecny urad', 'obec', 'odpad', 'hypotek*', 'hypo uver', 'splatka uveru', 'uver', 'najomne', 'najom', 'miete', 'stadtwerke', 'rundfunk'],
    target: { rodina: 'Bývanie a energie' },
  },
  { kind: 'vydavok', kw: ['lekaren*', 'dr max', 'benu', 'apotheke', 'nemocnica', 'ambulancia', 'poliklinika', 'zubar*', 'stomatolog*', 'optika', 'fielmann', 'arzt', 'zahnarzt', 'klinik*'], target: { rodina: 'Zdravie' } },
  { kind: 'vydavok', kw: ['booking com', 'airbnb', 'hotel*', 'pension', 'monteurzimmer', 'unterkunft', 'ferienwohnung', 'ubytovan*', 'gasthaus', 'gasthof', 'hostel'], target: { rodina: 'Ubytovanie v Nemecku' } },
  // práca a stavba
  { kind: 'vydavok', kw: ['wurth', 'wuerth', 'hilti', 'makita', 'toolstore', 'naradie*', 'sonepar', 'schrack', 'elfetex', 'elkov', 'rexel', 'conrad', 'voltage', 'elektro*', 'werkzeug*', 'obi elektro', 'emos', 'elektromaterial'], target: TOOLS },
  { kind: 'vydavok', kw: ['hornbach', 'obi', 'bauhaus', 'baumax', 'siko', 'k mont', 'hagard', 'stavebnin*', 'stavmat', 'xella', 'wienerberger', 'baumarkt', 'toom', 'hellweg', 'bauking', 'mountfield', 'merkury market', 'drevo*', 'betonaren', 'kamenivo', 'stavivo'], target: HARDWARE },
  { kind: 'vydavok', kw: ['ikea', 'xxxlutz', 'jysk', 'mobelix', 'kika', 'sconto', 'asko'], target: { stavba: 'Iné', rodina: 'Iné' } },
  // rodina
  { kind: 'vydavok', kw: ['dracik', 'hracky', 'materska skola', 'skolk*', 'skolsk*', 'skola', 'krouzok', 'kruzok', 'tabor', 'detsk*', 'lego', 'bambino', 'pompo'], target: { rodina: 'Deti' } },
  { kind: 'vydavok', kw: ['h m', 'zara', 'reserved', 'deichmann', 'ccc', 'primark', 'sinsay', 'kik', 'takko', 'decathlon', 'new yorker', 'pepco', 'c a mode', 'tk maxx', 'about you', 'zalando', 'shein', 'lindex', 'kappahl', 'humanic', 'bata', 'intersport', 'sportisimo', 'tchibo'], target: { rodina: 'Oblečenie' } },
  { kind: 'vydavok', kw: ['mcdonald*', 'kfc', 'burger king', 'restaurant*', 'restaurac*', 'pizzeri*', 'cinema', 'cinemax', 'kino', 'bistro', 'kaviaren*', 'cafe', 'imbiss', 'doner', 'kebab', 'subway', 'starbucks', 'aquapark', 'bazen', 'wellness', 'zoo', 'lunapark', 'ticketportal', 'eventim'], target: { rodina: 'Zábava' } },
  { kind: 'vydavok', kw: ['kvetinarstvo', 'kvety', 'darcek*', 'darcekov*', 'geschenk*', 'blumen'], target: { rodina: 'Darčeky' } },
  { kind: 'vydavok', kw: ['vyber z bankomatu', 'vyber hotovosti', 'bankomat', 'atm', 'bargeld', 'geldautomat', 'cash withdrawal'], target: { rodina: 'Iné' } },
];

/** Prevody medzi vlastnými účtami – importujú sa ako prevod (nepočítajú sa do príjmov a výdavkov) */
const OWN_TRANSFER = ['medzi vlastnymi ucty*', 'medzi vlastnymi uctami', 'vlastny ucet', 'na vlastny ucet', 'z vlastneho uctu', 'prevod medzi uctami', 'eigene konto', 'eigenes konto', 'umbuchung', 'own account'];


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
  history?: History,
): Suggestion {
  const kind: TxType = row.amount < 0 ? 'vydavok' : 'prijem';
  const h = hay(row.description, row.counterparty);
  const none: Suggestion = { categoryId: null, wallet: defaultWallet, skip: false, source: null };
  const hit = (catId: string | null | undefined, source: SuggestSource): Suggestion | null => {
    const c = catId ? catById.get(catId) : undefined;
    return c && c.kind === kind ? { categoryId: c.id, wallet: c.wallet, skip: false, source } : null;
  };

  // 1. tvoje pravidlá (najdlhší zhodný text vyhráva)
  const sorted = [...rules].sort((a, b) => b.pattern.length - a.pattern.length);
  for (const r of sorted) {
    if (!has(h, r.pattern)) continue;
    if (r.action === 'skip') return { ...none, skip: true, source: 'rule', ruleId: r.id };
    const s = hit(r.category_id, 'rule');
    if (s) return { ...s, ruleId: r.id };
  }

  // 2. kam si rovnakého obchodníka zaradil v minulosti
  if (history) {
    const s = hit(history.byKeyBest(kind, deriveKey(row.description, row.counterparty)), 'history');
    if (s) return s;
  }

  // 3. prevody medzi vlastnými účtami
  if (OWN_TRANSFER.some((k) => builtinHit(h, k))) return { ...none, transfer: true, source: 'builtin' };

  // 4. známi obchodníci
  for (const b of BUILTINS) {
    if (b.kind !== kind || !b.kw.some((k) => builtinHit(h, k))) continue;
    const wallets = Object.keys(b.target) as WalletId[];
    const order = wallets.includes(defaultWallet) ? [defaultWallet, ...wallets.filter((w) => w !== defaultWallet)] : wallets;
    for (const w of order) {
      const c = findCategory(cats, w, b.target[w]!, kind);
      if (c) return { categoryId: c.id, wallet: c.wallet, skip: false, source: 'builtin' };
    }
  }

  // 5. podobné slová ako v pohyboch, ktoré si už zaradil
  if (history) {
    const s = hit(history.byWordsBest(kind, h), 'history');
    if (s) return s;
  }
  return none;
}

/* ---------- Učenie z histórie ---------- */

export interface HistoryTx { note: string | null; counterparty: string | null; category_id: string | null; type: TxType }

export interface History {
  byKeyBest: (kind: TxType, key: string) => string | null;
  byWordsBest: (kind: TxType, hayText: string) => string | null;
  size: number;
}

const words = (h: string) => [...new Set(h.split(' ').filter((w) => w.length >= 3 && !/\d/.test(w) && !NOISE.has(w)))];

/** Z už zaradených pohybov sa naučí: obchodník → kategória a slovo → kategória */
export function buildHistory(txs: HistoryTx[]): History {
  const byKey = new Map<string, Map<string, number>>();
  const byWord = new Map<string, Map<string, number>>();
  const inc = (m: Map<string, Map<string, number>>, k: string, c: string) => {
    const x = m.get(k) ?? new Map<string, number>();
    x.set(c, (x.get(c) || 0) + 1);
    m.set(k, x);
  };
  for (const t of txs) {
    if (!t.category_id) continue;
    const key = deriveKey(t.note || '', t.counterparty || '');
    if (key) inc(byKey, `${t.type}|${key}`, t.category_id);
    for (const w of words(hay(t.note || '', t.counterparty || ''))) inc(byWord, `${t.type}|${w}`, t.category_id);
  }
  const best = (m?: Map<string, number>) => {
    if (!m) return null;
    let top: string | null = null, n = 0, total = 0;
    for (const [c, k] of m) {
      total += k;
      if (k > n) { n = k; top = c; }
    }
    return { top, n, share: total ? n / total : 0 };
  };
  return {
    size: txs.length,
    byKeyBest: (kind, key) => {
      if (!key) return null;
      const b = best(byKey.get(`${kind}|${key}`));
      return b && b.share >= 0.6 ? b.top : null;
    },
    byWordsBest: (kind, h) => {
      // každé jednoznačné slovo (aspoň 2× a ≥ 80 % do jednej kategórie) dá hlas
      const votes = new Map<string, number>();
      for (const w of words(h)) {
        const b = best(byWord.get(`${kind}|${w}`));
        if (b && b.top && b.n >= 2 && b.share >= 0.8) votes.set(b.top, (votes.get(b.top) || 0) + 1);
      }
      const sorted = [...votes.entries()].sort((a, b) => b[1] - a[1]);
      if (!sorted.length || (sorted[1] && sorted[1][1] === sorted[0][1])) return null;
      return sorted[0][0];
    },
  };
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

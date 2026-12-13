import { describe, expect, it } from 'vitest';
import { buildHistory, deriveKey, suggest, type Rule } from './categorize';
import { detectDelimiter, detectHeaderRow, fingerprints, guessMapping, mapRows, parseAmountCell, parseCsv, parseDateCell, decodeText } from './parse';
import type { Category } from '../types';

describe('sumy', () => {
  it.each([
    ['1 234,56', 1234.56], ['-12,50', -12.5], ['12,50-', -12.5], ['−7,10 EUR', -7.1], ['1.234,56', 1234.56],
    ['1,234.56', 1234.56], ['-45.9', -45.9], ['(5,00)', -5], ['+300,00', 300], ['1.234', 1234], ['0,5', 0.5],
    ['2 500', 2500], ['abc', null], ['', null],
  ])('%s → %s', (inp, out) => expect(parseAmountCell(inp)).toBe(out));
  it('čísla z Excelu', () => expect(parseAmountCell(-1234.5678)).toBe(-1234.57));
});

describe('dátumy', () => {
  it.each([
    ['05.12.2026', '2026-12-05'], ['5.1.2026', '2026-01-05'], ['2026-12-05', '2026-12-05'], ['05/12/2026', '2026-12-05'],
    ['05.12.2026 14:33', '2026-12-05'], ['31.02.2026', null], ['5. 12. 2026', '2026-12-05'], ['05.12.26', '2026-12-05'], ['Suma', null],
  ])('%s → %s', (inp, out) => expect(parseDateCell(inp)).toBe(out));
  it('Excel', () => {
    expect(parseDateCell(new Date(Date.UTC(2026, 11, 5)))).toBe('2026-12-05');
    expect(parseDateCell(46361)).toBe('2026-12-05');
  });
});

describe('CSV', () => {
  const csv = 'Číslo účtu;SK12 3456\n\nDátum;Suma;Mena;Protistrana;Popis\n05.12.2026;-12,50;EUR;SHELL SLOVAKIA;"Platba kartou; SHELL"\n04.12.2026;4 200,00;EUR;MARTEC SK s.r.o.;Faktúra 11/2026\n';
  it('oddeľovač a úvodzovky', () => {
    expect(detectDelimiter(csv)).toBe(';');
    const g = parseCsv(csv);
    expect(g[2][4]).toBe('Platba kartou; SHELL');
  });
  it('hlavička, stĺpce, riadky', () => {
    const g = parseCsv(csv);
    const h = detectHeaderRow(g);
    expect(h).toBe(1);
    const m = guessMapping(g[h]);
    expect(m.date).toBe(0); expect(m.amount).toBe(1); expect(m.counterparty).toBe(3); expect(m.description).toBe(4);
    const { rows, errors } = mapRows(g, h, m);
    expect(errors).toBe(0);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: '2026-12-05', amount: -12.5, counterparty: 'SHELL SLOVAKIA' });
  });
  it('dva stĺpce debet/kredit', () => {
    const g = parseCsv('Datum,Debet,Kredit,Popis\n2026-12-01,"10,00",,Kava\n2026-12-02,,"500,00",Vyplata\n');
    const m = guessMapping(g[0]);
    expect(m.amount).toBeNull();
    const { rows } = mapRows(g, 0, m);
    expect(rows.map((r) => r.amount)).toEqual([-10, 500]);
  });
  it('Windows-1250', () => {
    const bytes = new Uint8Array([0x9e, 0x69, 0x76, 0x6e, 0x6f, 0x9d]); // "živnoť"
    expect(decodeText(bytes.buffer)).toBe('živnoť');
  });
  it('rovnaké pohyby v jeden deň majú rôzny odtlačok, opakovaný import rovnaký', async () => {
    const r = { index: 1, date: '2026-12-05', amount: -2.5, description: 'Káva', counterparty: '' };
    const a = await fingerprints([r, { ...r, index: 2 }]);
    const b = await fingerprints([r, { ...r, index: 2 }]);
    expect(a[0]).not.toBe(a[1]);
    expect(a).toEqual(b);
  });
});

describe('triedenie', () => {
  const cat = (id: string, wallet: any, name: string, kind: any = 'vydavok'): Category => ({ id, wallet, kind, name, icon: '', monthly_budget: null, sort: 0 });
  const cats = [
    cat('nafta', 'rodina', 'Auto – nafta'), cat('znafta', 'zivnost', 'Nafta / cestovanie'), cat('jedlo', 'rodina', 'Jedlo a potraviny'),
    cat('xtb', 'investicie', 'XTB'), cat('martec', 'zivnost', 'Príjmy od Martec SK', 'prijem'), cat('naradie', 'zivnost', 'Náradie a materiál'),
  ];
  const byId = new Map(cats.map((c) => [c.id, c]));
  it('vstavané návrhy', () => {
    expect(suggest({ description: 'Platba kartou SHELL 1234 Muenchen', counterparty: '', amount: -80 }, [], cats, byId, 'rodina').categoryId).toBe('nafta');
    expect(suggest({ description: 'SHELL', counterparty: '', amount: -80 }, [], cats, byId, 'zivnost').categoryId).toBe('znafta');
    expect(suggest({ description: 'XTB S.A. vklad', counterparty: '', amount: -300 }, [], cats, byId, 'rodina')).toMatchObject({ categoryId: 'xtb', wallet: 'investicie' });
    expect(suggest({ description: 'Faktura', counterparty: 'MARTEC SK s.r.o.', amount: 4200 }, [], cats, byId, 'rodina').categoryId).toBe('martec');
    expect(suggest({ description: 'Molnár Peter', counterparty: '', amount: -20 }, [], cats, byId, 'rodina').categoryId).toBeNull();
  });
  it('pravidlá majú prednosť a dlhšie vyhráva', () => {
    const rules: Rule[] = [
      { id: '1', pattern: 'shell', category_id: 'naradie', action: 'category' },
      { id: '2', pattern: 'kaufland', category_id: 'jedlo', action: 'category' },
      { id: '3', pattern: 'prevod medzi', category_id: null, action: 'skip' },
    ];
    expect(suggest({ description: 'SHELL', counterparty: '', amount: -5 }, rules, cats, byId, 'rodina')).toMatchObject({ categoryId: 'naradie', source: 'rule' });
    expect(suggest({ description: 'Prevod medzi účtami', counterparty: '', amount: -500 }, rules, cats, byId, 'rodina').skip).toBe(true);
    // pravidlo s výdavkovou kategóriou sa nepoužije na príjem
    expect(suggest({ description: 'Kaufland vratka', counterparty: '', amount: 5 }, rules, cats, byId, 'rodina').categoryId).toBeNull();
  });
  it('kľúč pre nové pravidlo', () => {
    expect(deriveKey('Platba kartou SHELL 5678 MUENCHEN', '')).toBe('shell');
    expect(deriveKey('Nákup: KAUFLAND 2140 Martin', '')).toBe('kaufland');
    expect(deriveKey('', 'Dr.Max lekáreň')).toBe('dr max');
    expect(deriveKey('Faktúra 11/2026', 'MARTEC SK s.r.o.')).toBe('martec');
    expect(deriveKey('12345', '')).toBe('');
  });
});

describe('PDF a dátumy bez roka', () => {
  it('rok z textu výpisu a pokračovanie popisu', () => {
    const g = [['Kontoauszug 12/2026'], ['Datum', 'Text', 'Debet', 'Kredit'], ['05.12.', 'Kartenzahlung ALDI', '23,45', ''], ['', 'Filiale Muenchen', '', ''], ['04.12.', 'Lohn MARTEC', '', '4.200,00'], ['', 'Stand am 10.12.2026', '', ''], ['', 'Konečný zostatok: 3 000,00 EUR', '', '']];
    const m = guessMapping(g[1]);
    expect(detectHeaderRow(g)).toBe(1);
    const { rows } = mapRows(g, 1, m, { continuation: true });
    expect(rows.map((r) => [r.date, r.amount])).toEqual([['2026-12-05', -23.45], ['2026-12-04', 4200]]);
    expect(rows[0].description).toBe('Kartenzahlung ALDI Filiale Muenchen');
    expect(rows[1].description).toBe('Lohn MARTEC');
  });
});

describe('učenie z histórie', () => {
  const cat = (id: string, wallet: any, name: string, kind: any = 'vydavok'): Category => ({ id, wallet, kind, name, icon: '', monthly_budget: null, sort: 0 });
  const cats = [cat('jedlo', 'rodina', 'Jedlo a potraviny'), cat('naradie', 'zivnost', 'Náradie a materiál'), cat('elektro', 'stavba', 'Elektro'), cat('iny', 'rodina', 'Iný príjem', 'prijem')];
  const byId = new Map(cats.map((c) => [c.id, c]));
  const hist = buildHistory([
    { note: 'Platba kartou BAUZENTRUM SCHMIDT 123 Augsburg', counterparty: null, category_id: 'elektro', type: 'vydavok' },
    { note: 'Platba kartou BAUZENTRUM SCHMIDT 555', counterparty: null, category_id: 'elektro', type: 'vydavok' },
    { note: 'Kartenzahlung Imbiss Ali Augsburg', counterparty: null, category_id: 'jedlo', type: 'vydavok' },
    { note: 'Kartenzahlung Backstube Ali Augsburg', counterparty: null, category_id: 'jedlo', type: 'vydavok' },
  ]);
  it('rovnaký obchodník ako v minulosti', () => {
    expect(suggest({ description: 'Platba kartou BAUZENTRUM SCHMIDT 999', counterparty: '', amount: -50 }, [], cats, byId, 'rodina', hist))
      .toMatchObject({ categoryId: 'elektro', wallet: 'stavba', source: 'history' });
  });
  it('podobné slová', () => {
    expect(suggest({ description: 'Kartenzahlung Kiosk Ali', counterparty: '', amount: -5 }, [], cats, byId, 'rodina', hist).categoryId).toBe('jedlo');
  });
  it('pravidlo má prednosť pred históriou, príjem sa nemieša s výdavkom', () => {
    const rules: Rule[] = [{ id: 'r', pattern: 'bauzentrum', category_id: 'naradie', action: 'category' }];
    expect(suggest({ description: 'BAUZENTRUM SCHMIDT', counterparty: '', amount: -50 }, rules, cats, byId, 'rodina', hist).categoryId).toBe('naradie');
    expect(suggest({ description: 'BAUZENTRUM SCHMIDT vratka', counterparty: '', amount: 50 }, [], cats, byId, 'rodina', hist).categoryId).toBeNull();
  });
  it('prevod medzi vlastnými účtami sa rozpozná', () => {
    expect(suggest({ description: 'Prevod medzi vlastnými účtami', counterparty: '', amount: -500 }, [], cats, byId, 'rodina', hist).transfer).toBe(true);
  });
  it('rozšírený zoznam obchodníkov', () => {
    const c2 = [...cats, cat('nafta', 'rodina', 'Auto – nafta'), cat('znafta', 'zivnost', 'Nafta / cestovanie'), cat('pred', 'rodina', 'Predplatné')];
    const b2 = new Map(c2.map((c) => [c.id, c]));
    expect(suggest({ description: 'eZnamka 365 dni', counterparty: '', amount: -90 }, [], c2, b2, 'rodina').categoryId).toBe('nafta');
    expect(suggest({ description: 'WUERTH Filiale', counterparty: '', amount: -90 }, [], c2, b2, 'zivnost').categoryId).toBe('naradie');
    expect(suggest({ description: 'OPENAI *CHATGPT SUBSCR', counterparty: '', amount: -20 }, [], c2, b2, 'rodina').categoryId).toBe('pred');
    expect(suggest({ description: 'Kartenzahlung dm-drogerie markt', counterparty: '', amount: -12 }, [], c2, b2, 'rodina').categoryId).toBe('jedlo');
  });
});

describe('mBank CSV', () => {
  it('hlavička s # a zostatok po transakcii', () => {
    const csv = 'mBank S.A.;\n#Klient;Ján\n\n#Dátum uskutočnenia transakcie;#Dátum zaúčtovania transakcie;#Popis transakcie;#Platiteľ/Príjemca;#Číslo účtu platiteľa/príjemcu;#KS;#VS;#ŠS;#Suma transakcie;#Účtovný zostatok po transakcii;\n05.12.2026;05.12.2026;PLATBA KARTOU;SHELL;;;;;-50,00;1 950,00;\n04.12.2026;04.12.2026;PRÍCHODZIA PLATBA;MARTEC SK;SK1234;;;;4 000,00;2 000,00;\n';
    const g = parseCsv(csv);
    const h = detectHeaderRow(g);
    expect(h).toBe(2);
    const m = guessMapping(g[h]);
    expect([m.date, m.description, m.counterparty, m.amount, m.balance]).toEqual([0, 2, 3, 8, 9]);
    const { rows } = mapRows(g, h, m);
    expect(rows[0]).toMatchObject({ amount: -50, balance: 1950, counterparty: 'SHELL' });
    expect(m.account).toBe(4);
    expect(rows[1].account).toBe('SK1234');
  });
  it('stĺpce Názov a Číslo účtu', () => {
    const g = parseCsv('#Dátum operácie;#Popis operácie;#Názov;#Číslo účtu;#Suma;#Zostatok po operácii;\n08.12.2026;ODCHODZIA PLATBA;Hypoteka;SK7575000000004001234567;-780,00;4 605,80;\n');
    const m = guessMapping(g[detectHeaderRow(g)]);
    expect([m.date, m.description, m.counterparty, m.account, m.amount, m.balance]).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('účty a prevody', async () => {
  const { matchOwnAccount, findTransferPair, latestBalance } = await import('./transfers');
  const acc = (id: string, iban: string | null, kind: any = 'bezny') => ({ id, iban, kind, name: id } as any);
  const row = (description: string, amount: number, date = '2026-12-05', balance: number | null = null) => ({ index: 0, date, amount, description, counterparty: '', balance });
  it('IBAN alebo číslo účtu v popise', () => {
    const accs = [acc('a1', 'SK31 1100 0000 0029 1234 5678'), acc('hypo', 'SK12 7500 0000 0040 0012 3456', 'uver')];
    expect(matchOwnAccount(row('Prevod na SK3111000000002912345678', -100), accs, 'a2')?.id).toBe('a1');
    expect(matchOwnAccount(row('Splátka 4000123456/7500', -650), accs, 'a2')?.id).toBe('hypo');
    expect(matchOwnAccount(row('Platba kartou', -5), accs, 'a2')).toBeNull();
  });
  it('párovanie prevodu s druhým účtom', () => {
    const ex = [{ id: 't1', account_id: 'a1', type: 'prijem', amount: 200, date: '2026-12-06' }] as any;
    expect(findTransferPair(row('x', -200), ex, 'a2', new Set())).toBe('t1');
    expect(findTransferPair(row('x', -200), ex, 'a1', new Set())).toBeNull();
    expect(findTransferPair(row('x', -201), ex, 'a2', new Set())).toBeNull();
  });
  it('posledný zostatok z výpisu', () => {
    expect(latestBalance([row('a', -1, '2026-12-05', 950), row('b', -1, '2026-12-05', 951), row('c', 1, '2026-12-01', 900)])).toEqual({ balance: 950, date: '2026-12-05' });
    expect(latestBalance([row('c', 1, '2026-12-01', 900), row('a', -1, '2026-12-05', 950), row('b', -1, '2026-12-05', 951)])).toEqual({ balance: 951, date: '2026-12-05' });
  });
});

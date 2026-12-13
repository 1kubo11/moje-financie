import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchAccounts, fetchTransactions, lsGet, lsSet, useData } from '../data';
import { AccountEditor } from '../screens/Accounts';
import { CategoryPicker } from '../components/CategoryPicker';
import { fmtDate, fmtEur } from '../format';
import { supabase } from '../supabase';
import { ACCOUNT_KINDS, WALLETS, walletById, type Account, type WalletId } from '../types';
import { deriveKey, suggest, type Rule, type SuggestSource } from './categorize';
import {
  cellText, decodeText, detectHeaderRow, emptyMapping, fingerprints, guessMapping, headerSignature, mapRows, parseCsv,
  type Grid, type Mapping, type ParsedRow,
} from './parse';
import { loadHistory } from './history';
import { findTransferPair, latestBalance, matchOwnAccount } from './transfers';
import { linesToColumnGrid, linesToGapGrid, readPdfLines, type PdfLine } from './pdf';

export interface BankProfile {
  id: string;
  name: string;
  header_signature: string;
  header_row: number;
  mapping: Mapping;
  default_wallet: WalletId;
  account_id?: string | null;
}

interface Item {
  row: ParsedRow;
  hash: string;
  key: string;
  include: boolean;
  dup: 'exact' | 'maybe' | null;
  categoryId: string | null;
  wallet: WalletId;
  source: SuggestSource;
  skipRule: boolean;
  transfer: boolean; // prevod medzi mojimi účtami / pohyb na úvere
  pairId: string | null; // druhá strana prevodu, ktorá už v appke je
}

type Step = 'pick' | 'map' | 'review' | 'done';
type Filter = 'vsetky' | 'bez' | 'mozno' | 'preskocene';

const SOURCE_LABEL: Record<string, string> = { rule: '📌 pravidlo', history: '🧠 ako minule', builtin: '🤖 návrh', learned: '🔁 ako vyššie', manual: '✋ ty' };

export function ImportFlow({ onClose }: { onClose: () => void }) {
  const { categories, catById, bumpTx, toast } = useData();
  const [step, setStep] = useState<Step>('pick');
  const [profiles, setProfiles] = useState<BankProfile[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [grid, setGrid] = useState<Grid | null>(null);
  const [pdfLines, setPdfLines] = useState<PdfLine[] | null>(null); // pri PDF sa tabuľka skladá podľa hlavičky
  const [fileName, setFileName] = useState('');
  const [profile, setProfile] = useState<BankProfile | null>(null);
  const [bankName, setBankName] = useState('');
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<Mapping>(emptyMapping());
  const [defaultWallet, setDefaultWallet] = useState<WalletId>('rodina');
  const [split, setSplit] = useState(false); // výdavky a príjmy v dvoch stĺpcoch

  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState<Filter>('vsetky');
  const [picking, setPicking] = useState<number | null>(null);
  const [result, setResult] = useState<{ imported: number; dups: number; rulesNew: number; rulesUpd: number; transfers: number; balance: string | null } | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null); // null = tabuľka účtov ešte nie je (03_accounts.sql)
  const [accountId, setAccountId] = useState<string | null>(null);
  const [newAccount, setNewAccount] = useState(false);
  const account = accounts?.find((a) => a.id === accountId) ?? null;
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const [p, r] = await Promise.all([
        supabase.from('bank_profiles').select('*').order('updated_at', { ascending: false }),
        supabase.from('category_rules').select('*'),
      ]);
      const e = p.error || r.error;
      if (e) {
        setLoadErr(
          /bank_profiles|category_rules|does not exist|schema cache/i.test(e.message)
            ? 'V databáze chýbajú tabuľky pre import. V Supabase spusti súbor supabase/02_import.sql (SQL Editor → Run).'
            : e.message,
        );
        return;
      }
      setProfiles(p.data as BankProfile[]);
      setRules(r.data as Rule[]);
      setAccounts((await fetchAccounts())?.filter((a) => !a.archived && a.kind !== 'majetok') ?? null);
    })();
  }, []);

  useEffect(() => {
    document.body.classList.add('no-scroll');
    return () => document.body.classList.remove('no-scroll');
  }, []);

  /* ---------- 1. Súbor ---------- */

  async function onFile(f: File) {
    setErr(null);
    setBusy('Čítam súbor…');
    try {
      const name = f.name.toLowerCase();
      if (name.endsWith('.xls') && !name.endsWith('.xlsx')) {
        throw new Error('Starý formát .xls neviem prečítať. V banke stiahni výpis ako CSV, .xlsx alebo PDF (prípadne ho v Exceli ulož ako .xlsx).');
      }
      // base = tabuľka na odhad hlavičky, makeGrid(h) = tabuľka so stĺpcami podľa hlavičky h
      let base: Grid;
      let makeGrid: (h: number) => Grid;
      let lines: PdfLine[] | null = null;
      if (name.endsWith('.pdf') || f.type === 'application/pdf') {
        setBusy('Čítam PDF…');
        lines = await readPdfLines(await f.arrayBuffer());
        if (lines.length < 3) {
          throw new Error('V PDF som nenašiel text – výpis je asi naskenovaný ako obrázok. Stiahni ho z internetbankingu znova (PDF, CSV alebo Excel).');
        }
        const pl = lines;
        base = linesToGapGrid(pl);
        makeGrid = (h) => linesToColumnGrid(pl, h);
      } else {
        let g: Grid;
        if (name.endsWith('.xlsx')) {
          const { readSheet } = await import('read-excel-file/browser');
          g = (await readSheet(f)) as Grid;
        } else {
          g = parseCsv(decodeText(await f.arrayBuffer()));
        }
        g = g.filter((r) => r.some((c) => cellText(c) !== ''));
        base = g;
        makeGrid = () => g;
      }
      if (base.length < 2) throw new Error('V súbore som nenašiel žiadne riadky s pohybmi.');
      setPdfLines(lines);
      setFileName(f.name);

      // poznám už túto banku?
      const sig = (h: number) => {
        const gg = makeGrid(h);
        return gg[h] ? headerSignature(gg[h]) : '';
      };
      const detected = detectHeaderRow(base);
      const known = profiles.find((p) => sig(p.header_row) === p.header_signature) ?? profiles.find((p) => sig(detected) === p.header_signature);
      const hKnown = known && sig(known.header_row) === known.header_signature ? known.header_row : detected;
      const g = makeGrid(hKnown);
      setGrid(g);
      const isPdf = !!lines;
      if (known) {
        applyProfile(known, hKnown);
        await buildReview(g, hKnown, known.mapping, known.default_wallet, isPdf, known.account_id ?? null);
        toast(`Rozpoznaný formát: ${known.name}`);
      } else {
        setProfile(null);
        setBankName('');
        setAccountId(null);
        setHeaderRow(hKnown);
        useMapping(guessMapping(g[hKnown] ?? []));
        setDefaultWallet((lsGet('lastWallet', 'rodina') as WalletId) || 'rodina');
        setStep('map');
      }
    } catch (e: any) {
      setErr(e.message || String(e));
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function applyProfile(p: BankProfile, h: number) {
    setProfile(p);
    setBankName(p.name);
    setHeaderRow(h);
    useMapping({ ...emptyMapping(), ...p.mapping });
    setDefaultWallet(p.default_wallet);
    setAccountId(p.account_id ?? null);
  }

  function useMapping(m: Mapping) {
    setMapping(m);
    setSplit(m.amount === null && (m.debit !== null || m.credit !== null));
  }

  /* ---------- 2. Priradenie stĺpcov ---------- */

  const preview = useMemo(
    () => (grid && step === 'map' ? mapRows(grid, headerRow, mapping, { continuation: !!pdfLines }) : null),
    [grid, headerRow, mapping, step, pdfLines],
  );

  function changeHeader(h: number) {
    if (!grid) return;
    const g = pdfLines ? linesToColumnGrid(pdfLines, h) : grid;
    if (pdfLines) setGrid(g);
    setHeaderRow(h);
    useMapping(guessMapping(g[h] ?? []));
  }
  const mappingOk = mapping.date >= 0 && (mapping.amount !== null || mapping.debit !== null || mapping.credit !== null);

  async function saveMapping() {
    if (!grid) return;
    if (!bankName.trim()) return setErr('Pomenuj banku / účet, aby som si formát zapamätal.');
    if (!mappingOk) return setErr('Vyber aspoň stĺpec s dátumom a so sumou.');
    if (!preview?.rows.length) return setErr('S týmto priradením nevychádza žiadny pohyb. Skontroluj riadok hlavičky a stĺpce.');
    setErr(null);
    setBusy('Ukladám formát…');
    const row: any = {
      name: bankName.trim(),
      header_signature: headerSignature(grid[headerRow]),
      header_row: headerRow,
      mapping,
      default_wallet: defaultWallet,
      updated_at: new Date().toISOString(),
    };
    if (accounts !== null) row.account_id = accountId;
    const res = profile
      ? await supabase.from('bank_profiles').update(row).eq('id', profile.id).select().single()
      : await supabase.from('bank_profiles').insert(row).select().single();
    if (res.error) {
      setBusy(null);
      return setErr(res.error.message);
    }
    const saved = res.data as BankProfile;
    setProfile(saved);
    setProfiles((ps) => [saved, ...ps.filter((p) => p.id !== saved.id)]);
    await buildReview(grid, headerRow, mapping, defaultWallet, !!pdfLines, accountId);
    setBusy(null);
  }

  /* ---------- 3. Kontrola ---------- */

  async function buildReview(g: Grid, h: number, m: Mapping, wallet: WalletId, isPdf: boolean, accId: string | null) {
    setBusy('Hľadám duplicity a triedim…');
    try {
      const { rows } = mapRows(g, h, m, { continuation: isPdf });
      if (!rows.length) throw new Error('Vo výpise som nenašiel žiadne pohyby.');
      const hashes = await fingerprints(rows);
      const dates = rows.map((r) => r.date).sort();
      const pad = (d: string, days: number) => new Date(Date.parse(d) + days * 86400000).toISOString().slice(0, 10);
      const [existing, history] = await Promise.all([
        fetchTransactions(pad(dates[0], -3), pad(dates[dates.length - 1], 3)),
        loadHistory().catch(() => undefined),
      ]);
      const known = new Set(existing.map((t) => (t as any).import_hash).filter(Boolean));
      const manual = new Map<string, number>();
      for (const t of existing) {
        if (t.source === 'import') continue;
        const k = `${t.date}|${t.type}|${t.amount.toFixed(2)}`;
        manual.set(k, (manual.get(k) || 0) + 1);
      }
      const canTransfer = accounts !== null;
      const acc = accounts?.find((a) => a.id === accId) ?? null;
      const hypo = categories.find((c) => c.wallet === 'rodina' && c.kind === 'vydavok' && c.name.toLowerCase().startsWith('hypot'));
      const usedPairs = new Set<string>();
      const list: Item[] = rows.map((row, i) => {
        let s = suggest(row, rules, categories, catById, wallet, history);
        let transfer = !!s.transfer;
        let pairId: string | null = null;
        if (acc?.kind === 'uver') {
          // výpis z úveru: pohyby len menia dlh, výdavok je platba z bežného účtu
          transfer = true;
          s = { ...s, categoryId: null, skip: false, source: null };
        } else if (accounts) {
          const own = matchOwnAccount(row, accounts, accId);
          if (own?.kind === 'uver' && row.amount < 0 && hypo) {
            s = { ...s, categoryId: hypo.id, wallet: hypo.wallet, skip: false, source: 'builtin' };
            transfer = false;
          } else if (own) transfer = true;
          if (accId && !(own?.kind === 'uver')) {
            const pair = findTransferPair(row, existing, accId, usedPairs);
            if (pair) {
              usedPairs.add(pair);
              pairId = pair;
              transfer = true;
            }
          }
        }
        if (transfer) s = { ...s, categoryId: null };
        if (transfer && !canTransfer) s = { ...s, skip: true };
        let dup: Item['dup'] = known.has(hashes[i]) ? 'exact' : null;
        if (!dup && !pairId) {
          const k = `${row.date}|${row.amount < 0 ? 'vydavok' : 'prijem'}|${Math.abs(row.amount).toFixed(2)}`;
          const n = manual.get(k) || 0;
          if (n > 0) {
            dup = 'maybe';
            manual.set(k, n - 1);
          }
        }
        return {
          row,
          hash: hashes[i],
          key: deriveKey(row.description, row.counterparty),
          include: !dup && !s.skip,
          dup,
          categoryId: s.categoryId,
          wallet: s.wallet,
          source: s.source,
          skipRule: s.skip,
          transfer: transfer && canTransfer,
          pairId,
        };
      });
      setItems(list);
      setFilter('vsetky');
      setStep('review');
    } catch (e: any) {
      setErr(e.message || String(e));
    } finally {
      setBusy(null);
    }
  }

  function setCategory(i: number, catId: string | null, wallet: WalletId) {
    setItems((list) => {
      const next = [...list];
      const it = next[i];
      next[i] = { ...it, categoryId: catId, wallet, source: 'manual', include: it.dup === 'exact' ? false : true, transfer: false, pairId: null };
      // rovnaký obchodník v ďalších riadkoch → rovnaká kategória (ak si ich neupravil ručne)
      if (it.key && catId) {
        const kind = it.row.amount < 0;
        next.forEach((o, j) => {
          if (j !== i && o.key === it.key && o.source !== 'manual' && !o.transfer && o.row.amount < 0 === kind && o.dup !== 'exact') {
            next[j] = { ...o, categoryId: catId, wallet, source: 'learned' };
          }
        });
      }
      return next;
    });
  }

  const toggle = (i: number) => setItems((l) => l.map((it, j) => (j === i ? { ...it, include: !it.include } : it)));

  const stats = useMemo(() => {
    const live = items.filter((i) => i.dup !== 'exact');
    return {
      total: items.length,
      exact: items.length - live.length,
      maybe: live.filter((i) => i.dup === 'maybe').length,
      selected: live.filter((i) => i.include).length,
      noCat: live.filter((i) => i.include && !i.categoryId && !i.transfer).length,
      transfers: live.filter((i) => i.include && i.transfer).length,
      skipped: live.filter((i) => !i.include).length,
    };
  }, [items]);

  const visible = useMemo(
    () =>
      items
        .map((it, i) => ({ it, i }))
        .filter(({ it }) => it.dup !== 'exact')
        .filter(({ it }) =>
          filter === 'bez' ? it.include && !it.categoryId && !it.transfer : filter === 'mozno' ? it.dup === 'maybe' : filter === 'preskocene' ? !it.include : true,
        ),
    [items, filter],
  );

  /* ---------- 4. Uloženie ---------- */

  async function doImport() {
    const chosen = items.filter((i) => i.include && i.dup !== 'exact');
    if (!chosen.length) return setErr('Nie je vybraný žiadny pohyb.');
    setErr(null);
    setBusy(`Ukladám ${chosen.length} pohybov…`);
    try {
      const rows = chosen.map((i) => ({
        wallet: i.wallet,
        type: i.row.amount < 0 ? 'vydavok' : 'prijem',
        amount: Math.abs(i.row.amount),
        date: i.row.date,
        category_id: i.categoryId,
        note: i.row.description.slice(0, 300) || null,
        counterparty: i.row.counterparty.slice(0, 120) || null,
        source: 'import',
        import_hash: i.hash,
        ...(accounts !== null ? { account_id: accountId, is_transfer: i.transfer } : {}),
      }));
      let imported = 0;
      for (let k = 0; k < rows.length; k += 400) {
        const chunk = rows.slice(k, k + 400);
        const { error } = await supabase.from('transactions').insert(chunk);
        if (!error) {
          imported += chunk.length;
          continue;
        }
        if (error.code !== '23505') throw error;
        // niektoré už v databáze sú → ulož po jednom a duplicity preskoč
        for (const r of chunk) {
          const { error: e1 } = await supabase.from('transactions').insert(r);
          if (!e1) imported++;
          else if (e1.code !== '23505') throw e1;
        }
      }

      // druhá strana prevodu, ktorá už v appke je, sa tiež označí ako prevod
      const pairIds = chosen.map((i) => i.pairId).filter(Boolean) as string[];
      if (pairIds.length) await supabase.from('transactions').update({ is_transfer: true, category_id: null }).in('id', pairIds);

      // zostatok účtu podľa stĺpca "zostatok" vo výpise
      let balance: string | null = null;
      if (account) {
        const lb = latestBalance(items.map((i) => i.row));
        if (lb && lb.date >= account.balance_date) {
          const b = account.kind === 'uver' ? Math.abs(lb.balance) : lb.balance;
          const { error } = await supabase.from('accounts').update({ balance: b, balance_date: lb.date }).eq('id', account.id);
          if (!error) balance = `${account.kind === 'uver' ? 'Zostáva splatiť' : 'Zostatok'} na účte ${account.name}: ${fmtEur(b)} (podľa výpisu k ${fmtDate(lb.date)})`;
        }
      }

      // učenie: z tvojich opráv vzniknú pravidlá
      const learned = new Map<string, string>();
      for (const i of chosen) if (i.source === 'manual' && i.key && i.categoryId) learned.set(i.key, i.categoryId);
      let rulesNew = 0, rulesUpd = 0;
      for (const [pattern, catId] of learned) {
        const ex = rules.find((r) => r.pattern === pattern);
        if (ex && ex.action === 'category' && ex.category_id === catId) continue;
        const { error } = ex
          ? await supabase.from('category_rules').update({ category_id: catId, action: 'category' }).eq('id', ex.id)
          : await supabase.from('category_rules').insert({ pattern, category_id: catId, action: 'category' });
        if (!error) ex ? rulesUpd++ : rulesNew++;
      }

      lsSet('lastWallet', defaultWallet);
      bumpTx();
      setResult({ imported, dups: stats.exact + (chosen.length - imported), rulesNew, rulesUpd, transfers: stats.transfers, balance });
      setStep('done');
    } catch (e: any) {
      setErr('Import zlyhal: ' + (e.message || String(e)));
    } finally {
      setBusy(null);
    }
  }

  /* ---------- UI ---------- */

  const header = grid?.[headerRow] ?? [];
  const sample = grid?.[headerRow + 1] ?? [];
  const colOptions = header.map((c, i) => {
    const name = cellText(c) || '(bez názvu)';
    const ex = cellText(sample[i] ?? null);
    return { i, label: `${String.fromCharCode(65 + (i % 26))}: ${name}${ex ? ` – napr. ${ex.slice(0, 24)}` : ''}` };
  });
  const twoCols = split;

  const colSelect = (label: string, value: number | null, onChange: (v: number | null) => void, optional?: boolean) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="input" value={value ?? -1} onChange={(e) => onChange(+e.target.value < 0 ? null : +e.target.value)}>
        <option value={-1}>{optional ? '— nepoužiť —' : '— vyber stĺpec —'}</option>
        {colOptions.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
      </select>
    </label>
  );

  const picked = picking !== null ? items[picking] : null;

  return (
    <div className="fullpage" role="dialog" aria-modal="true" aria-label="Import výpisu">
      <div className="fullpage-head">
        <button className="icon-btn" onClick={step === 'map' || step === 'review' ? () => { setStep('pick'); setErr(null); } : onClose} aria-label="Späť">
          {step === 'pick' || step === 'done' ? '✕' : '‹'}
        </button>
        <h2>{step === 'pick' ? 'Import výpisu' : step === 'map' ? 'Stĺpce výpisu' : step === 'review' ? 'Skontroluj a potvrď' : 'Hotovo'}</h2>
        <span style={{ width: 44 }} />
      </div>

      <div className="fullpage-body">
        {loadErr && <p className="error">{loadErr}</p>}
        {err && <p className="error">{err}</p>}

        {step === 'pick' && (
          <>
            <div className="card">
              <p style={{ marginTop: 0 }}>Stiahni si v internetbankingu výpis pohybov ako <b>PDF</b>, <b>CSV</b> alebo <b>Excel (.xlsx)</b> a vyber ho tu.</p>
              <ul className="muted small hint-list">
                <li>Pri prvom výpise z banky mi ukážeš, ktorý stĺpec je dátum, suma a popis. Zapamätám si to.</li>
                <li>Pohyby, ktoré už v appke sú, rozpoznám a nepridám ich druhýkrát.</li>
                <li>Kategórie navrhnem sám, ty ich len skontroluješ. Z tvojich opráv sa učím.</li>
              </ul>
              <input ref={fileRef} type="file" accept=".csv,.txt,.xlsx,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
              <button className="btn primary block big" disabled={!!busy || !!loadErr} onClick={() => fileRef.current?.click()}>
                📄 Vybrať súbor
              </button>
            </div>
            {profiles.length > 0 && (
              <div className="card">
                <h3>Zapamätané banky</h3>
                {profiles.map((p) => (
                  <div key={p.id} className="tx-sub" style={{ padding: '4px 0' }}>
                    {walletById(p.default_wallet).icon} {p.name}
                    {p.account_id && accounts ? ` → ${accounts.find((a) => a.id === p.account_id)?.name ?? ''}` : ''}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {step === 'map' && grid && (
          <>
            <p className="muted small" style={{ margin: 0 }}>Súbor: {fileName}. Tento formát ešte nepoznám, ukáž mi stĺpce. Nabudúce to už nebude treba.</p>
            <div className="card form-stack">
              <label className="field">
                <span className="field-label">Názov banky / účtu</span>
                <input className="input" placeholder="napr. Tatra banka – osobný" value={bankName} maxLength={60} onChange={(e) => setBankName(e.target.value)} />
              </label>
              {accounts !== null && (
                <div>
                  <div className="field-label">Výpis je z účtu</div>
                  <div className="acc-pick">
                    {accounts.map((a) => (
                      <button key={a.id} className={'chip' + (accountId === a.id ? ' on' : '')} onClick={() => { setAccountId(a.id); if (a.kind !== 'uver') setDefaultWallet(a.default_wallet); }}>
                        {ACCOUNT_KINDS.find((k) => k.id === a.kind)?.icon} {a.name}
                      </button>
                    ))}
                    <button className="chip" onClick={() => setNewAccount(true)}>+ Nový účet</button>
                  </div>
                  <p className="muted small" style={{ margin: '6px 0 0' }}>Podľa účtu dopočítam zostatok a spoznám prevody medzi tvojimi účtami.</p>
                </div>
              )}
              <div>
                <div className="field-label">Pohyby z tohto účtu patria do</div>
                <div className="wallet-pick">
                  {WALLETS.map((w) => (
                    <button key={w.id} className={'wallet-btn' + (defaultWallet === w.id ? ' on' : '')} style={defaultWallet === w.id ? { borderColor: w.color, background: w.color + '22' } : undefined} onClick={() => setDefaultWallet(w.id)}>
                      <span className="wallet-btn-icon">{w.icon}</span>{w.short}
                    </button>
                  ))}
                </div>
                <p className="muted small" style={{ margin: '6px 0 0' }}>Platí pre pohyby bez kategórie. Napr. XTB alebo Martec zaradím podľa kategórie.</p>
              </div>
            </div>

            <div className="card form-stack">
              <div className="stepper">
                <span>Hlavička tabuľky je na riadku <b>{headerRow + 1}</b></span>
                <span>
                  <button className="icon-btn" disabled={headerRow === 0} onClick={() => changeHeader(headerRow - 1)}>−</button>
                  <button className="icon-btn" disabled={headerRow >= grid.length - 2} onClick={() => changeHeader(headerRow + 1)}>+</button>
                </span>
              </div>
              <div className="header-preview">{header.map((c) => cellText(c)).filter(Boolean).join(' · ') || '(prázdny riadok)'}</div>

              {colSelect("Dátum *", mapping.date < 0 ? null : mapping.date, (v) => setMapping({ ...mapping, date: v ?? -1 }))}
              <div className="segmented">
                <button className={!twoCols ? 'on' : ''} onClick={() => { setSplit(false); setMapping({ ...mapping, amount: mapping.amount ?? mapping.debit ?? mapping.credit ?? null, debit: null, credit: null }); }}>Suma v 1 stĺpci</button>
                <button className={twoCols ? 'on' : ''} onClick={() => { setSplit(true); setMapping({ ...mapping, debit: mapping.debit ?? mapping.amount, credit: mapping.credit, amount: null }); }}>Výdavky / príjmy zvlášť</button>
              </div>
              {!twoCols ? (
                colSelect("Suma * (mínus = výdavok)", mapping.amount, (v) => setMapping({ ...mapping, amount: v }))
              ) : (
                <div className="row-2">
                  {colSelect("Výdavky", mapping.debit, (v) => setMapping({ ...mapping, debit: v, amount: null }), true)}
                  {colSelect("Príjmy", mapping.credit, (v) => setMapping({ ...mapping, credit: v, amount: null }), true)}
                </div>
              )}
              {colSelect("Popis", mapping.description, (v) => setMapping({ ...mapping, description: v }), true)}
              {colSelect("Ďalší popis / správa", mapping.description2, (v) => setMapping({ ...mapping, description2: v }), true)}
              {colSelect("Protistrana (obchodník, príjemca)", mapping.counterparty, (v) => setMapping({ ...mapping, counterparty: v }), true)}
              {colSelect('Číslo účtu protistrany (nepovinné)', mapping.account ?? null, (v) => setMapping({ ...mapping, account: v }), true)}
              {colSelect(account?.kind === 'uver' ? 'Zostatok istiny / dlhu (nepovinné)' : 'Zostatok po pohybe (nepovinné)', mapping.balance ?? null, (v) => setMapping({ ...mapping, balance: v }), true)}
              <label className="check-row">
                <input type="checkbox" checked={mapping.invert} onChange={(e) => setMapping({ ...mapping, invert: e.target.checked })} />
                <span>Otočiť znamienko (výdavky sú vo výpise kladné)</span>
              </label>
            </div>

            <div className="card">
              <h3>Náhľad</h3>
              {preview && preview.rows.length > 0 ? (
                <>
                  <div className="tx-list">
                    {preview.rows.slice(0, 5).map((r) => (
                      <div key={r.index} className="preview-row">
                        <span className="muted small">{fmtDate(r.date)}</span>
                        <span className="preview-desc">{r.counterparty || r.description || '—'}</span>
                        <b className={r.amount < 0 ? 'neg' : 'pos'}>{r.amount < 0 ? '−' : '+'}{fmtEur(Math.abs(r.amount))}</b>
                      </div>
                    ))}
                  </div>
                  <p className="muted small">Spolu {preview.rows.length} pohybov{preview.errors ? `, ${preview.errors} riadkov sa nepodarilo prečítať` : ''}.</p>
                </>
              ) : (
                <p className="muted small">Zatiaľ nevychádza žiadny pohyb. Vyber stĺpec s dátumom a so sumou, prípadne posuň riadok hlavičky.</p>
              )}
            </div>
          </>
        )}

        {step === 'review' && (
          <>
            <div className="import-stats">
              <div><b>{stats.selected}</b><span>na import</span></div>
              <div><b className={stats.noCat ? 'warn-text' : ''}>{stats.noCat}</b><span>bez kategórie</span></div>
              <div><b>{stats.exact}</b><span>už v appke</span></div>
            </div>
            {profile && (
              <p className="muted small" style={{ margin: 0 }}>
                {profile.name}{account ? ` → ${account.name}` : ''} · {fileName} · <button className="link small" onClick={() => setStep('map')}>zmeniť stĺpce / účet</button>
              </p>
            )}
            {stats.exact > 0 && <p className="muted small" style={{ margin: 0 }}>{stats.exact} pohybov už v appke je z predchádzajúceho importu, tie preskočím.</p>}
            {account?.kind === 'uver' && <p className="muted small" style={{ margin: 0 }}>Výpis z úveru: pohyby len menia zostatok dlhu. Do výdavkov sa ráta splátka z tvojho bežného účtu (kategória Hypotéka).</p>}
            {stats.transfers > 0 && account?.kind !== 'uver' && <p className="muted small" style={{ margin: 0 }}>↔ {stats.transfers} prevodov medzi tvojimi účtami – nepočítajú sa do príjmov ani výdavkov.</p>}

            <div className="chips">
              {([['vsetky', `Všetky (${stats.total - stats.exact})`], ['bez', `Bez kategórie (${stats.noCat})`], ['mozno', `Možno zadané ručne (${stats.maybe})`], ['preskocene', `Neimportovať (${stats.skipped})`]] as [Filter, string][]).map(([f, l]) => (
                <button key={f} className={'chip small' + (filter === f ? ' on' : '')} onClick={() => setFilter(f)}>{l}</button>
              ))}
            </div>

            <div className="card flush">
              {visible.length === 0 && <p className="muted center">Nič tu nie je. 👍</p>}
              {visible.map(({ it, i }) => {
                const c = it.categoryId ? catById.get(it.categoryId) : undefined;
                const income = it.row.amount > 0;
                return (
                  <div key={i} className={'imp-row' + (it.include ? '' : ' off')}>
                    <label className="imp-check">
                      <input type="checkbox" checked={it.include} onChange={() => toggle(i)} aria-label="Importovať" />
                    </label>
                    <div className="imp-main">
                      <div className="imp-top">
                        <span className="imp-desc">{it.row.counterparty || it.row.description || '—'}</span>
                        <b className={income ? 'pos' : ''}>{income ? '+' : '−'}{fmtEur(Math.abs(it.row.amount))}</b>
                      </div>
                      <div className="tx-sub">
                        {fmtDate(it.row.date)}{it.row.counterparty && it.row.description ? ` · ${it.row.description}` : ''}
                      </div>
                      {it.dup === 'maybe' && <div className="imp-flag">⚠️ Rovnakú sumu v ten deň už máš zadanú ručne</div>}
                      {it.skipRule && <div className="imp-flag">Pravidlo: neimportovať</div>}
                      <button className={'imp-cat' + (c || it.transfer ? '' : ' empty')} onClick={() => setPicking(i)}>
                        {it.transfer ? (
                          <>
                            <span>{account?.kind === 'uver' ? '🏦 Pohyb na úvere' : '↔ Prevod medzi mojimi účtami'}</span>
                            <span className="imp-src">{it.pairId ? '🔗 spárované' : it.source ? SOURCE_LABEL[it.source] : ''}</span>
                          </>
                        ) : c ? (
                          <>
                            <span>{walletById(c.wallet).icon} {c.icon} {c.name}</span>
                            {it.source && <span className="imp-src">{SOURCE_LABEL[it.source]}</span>}
                          </>
                        ) : (
                          <span>＋ Vybrať kategóriu <span className="muted">({walletById(it.wallet).short})</span></span>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {step === 'done' && result && (
          <div className="card done-card">
            <div className="done-icon">✅</div>
            <h3>Importovaných {result.imported} pohybov</h3>
            {result.dups > 0 && <p className="muted">{result.dups} duplicít som preskočil.</p>}
            {result.transfers > 0 && <p className="muted">↔ {result.transfers} prevodov medzi účtami sa nepočíta do príjmov ani výdavkov.</p>}
            {result.balance ? <p><b>{result.balance}</b></p> : accountId ? <p className="muted">Zostatok účtu si môžeš skontrolovať v záložke Účty.</p> : null}
            {result.rulesNew + result.rulesUpd > 0 && (
              <p className="muted">
                Naučil som sa {result.rulesNew + result.rulesUpd} {result.rulesNew + result.rulesUpd === 1 ? 'pravidlo' : 'pravidiel'} z tvojich opráv.
                Pozrieš si ich v Nastaveniach → Pravidlá triedenia.
              </p>
            )}
            <button className="btn primary block big" onClick={onClose}>Hotovo</button>
            <button className="btn block" onClick={() => { setStep('pick'); setItems([]); setGrid(null); setResult(null); }}>Importovať ďalší výpis</button>
          </div>
        )}
      </div>

      {(step === 'map' || step === 'review') && (
        <div className="fullpage-foot">
          {step === 'map' ? (
            <button className="btn primary block big" disabled={!!busy} onClick={saveMapping}>Uložiť a pokračovať</button>
          ) : (
            <button className="btn primary block big" disabled={!!busy || stats.selected === 0} onClick={doImport}>
              Importovať {stats.selected} {stats.selected === 1 ? 'pohyb' : stats.selected >= 2 && stats.selected <= 4 ? 'pohyby' : 'pohybov'}
            </button>
          )}
        </div>
      )}

      {busy && (
        <div className="busy-overlay"><div className="spinner" /><p>{busy}</p></div>
      )}

      {newAccount && (
        <AccountEditor
          acc={null}
          presetName={bankName}
          onClose={() => setNewAccount(false)}
          onSaved={(a) => {
            setNewAccount(false);
            setAccounts((l) => [...(l || []), a]);
            setAccountId(a.id);
            if (a.kind !== 'uver') setDefaultWallet(a.default_wallet);
          }}
        />
      )}

      {picked && picking !== null && (
        <CategoryPicker
          kind={picked.row.amount < 0 ? 'vydavok' : 'prijem'}
          wallet={picked.categoryId ? catById.get(picked.categoryId)?.wallet ?? picked.wallet : picked.wallet}
          selected={picked.categoryId}
          title={`${picked.row.amount < 0 ? '−' : '+'}${fmtEur(Math.abs(picked.row.amount))} · ${(picked.row.counterparty || picked.row.description).slice(0, 28)}`}
          onClose={() => setPicking(null)}
          onPick={(c) => {
            if (c) setCategory(picking, c.id, c.wallet);
            setPicking(null);
          }}
          extra={[
            ...(accounts !== null
              ? [{ label: '↔ Prevod medzi mojimi účtami', onClick: () => { setItems((l) => l.map((it, j) => (j === picking ? { ...it, transfer: true, categoryId: null, source: 'manual' as const, include: true } : it))); setPicking(null); } }]
              : []),
            { label: 'Bez kategórie', onClick: () => { setCategory(picking, null, defaultWallet); setPicking(null); } },
            { label: '🚫 Neimportovať tento pohyb', onClick: () => { setItems((l) => l.map((it, j) => (j === picking ? { ...it, include: false } : it))); setPicking(null); } },
          ]}
        />
      )}
    </div>
  );
}

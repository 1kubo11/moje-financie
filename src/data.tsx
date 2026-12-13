import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Account, Category, Transaction, TxType, WalletId } from './types';

interface DataCtx {
  session: Session;
  categories: Category[];
  catById: Map<string, Category>;
  reloadCategories: () => Promise<void>;
  /** zvýši sa po každej zmene pohybov – obrazovky si podľa toho znovu načítajú dáta */
  txVersion: number;
  bumpTx: () => void;
  toast: (msg: string) => void;
}

const Ctx = createContext<DataCtx | null>(null);

export function useData() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useData mimo DataProvider');
  return c;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export function normCategory(r: any): Category {
  return { ...r, monthly_budget: num(r.monthly_budget) };
}
export function normTx(r: any): Transaction {
  return { ...r, amount: Number(r.amount) };
}
export function normAccount(r: any): Account {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return { ...r, balance: Number(r.balance), monthly_payment: n(r.monthly_payment), interest_rate: n(r.interest_rate), original_amount: n(r.original_amount) };
}

/** Načíta účty; ak tabuľka ešte neexistuje (nespustený 03_accounts.sql), vráti null */
export async function fetchAccounts(): Promise<Account[] | null> {
  const { data, error } = await supabase.from('accounts').select('*').order('sort').order('created_at');
  if (error) return null;
  return data.map(normAccount);
}

/**
 * Aktuálny zostatok účtu = známy zostatok k dátumu + pohyby po tomto dátume.
 * Pri úvere je zostatok dlh: platba na úver (príjem na úverovom účte) dlh znižuje.
 */
export function accountBalance(a: Account, txs: Pick<Transaction, 'account_id' | 'date' | 'type' | 'amount'>[]): number {
  let b = a.balance;
  for (const t of txs) {
    if (t.account_id !== a.id || t.date <= a.balance_date) continue;
    const signed = t.type === 'prijem' ? t.amount : -t.amount;
    b += a.kind === 'uver' ? -signed : signed;
  }
  return Math.round(b * 100) / 100;
}

export function DataProvider({ session, children, toast }: { session: Session; children: ReactNode; toast: (m: string) => void }) {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [txVersion, setTxVersion] = useState(0);

  const reloadCategories = useCallback(async () => {
    const { data, error } = await supabase.from('categories').select('*').order('sort').order('name');
    if (error) {
      setError(error.message);
      return;
    }
    if (data.length === 0) {
      // prvé prihlásenie – vytvor predvolené kategórie
      const { error: e2 } = await supabase.rpc('seed_default_categories');
      if (e2) {
        setError(e2.message);
        return;
      }
      const again = await supabase.from('categories').select('*').order('sort').order('name');
      setCategories((again.data || []).map(normCategory));
      return;
    }
    setCategories(data.map(normCategory));
  }, []);

  useEffect(() => {
    reloadCategories();
  }, [reloadCategories]);

  const catById = useMemo(() => new Map((categories || []).map((c) => [c.id, c])), [categories]);
  const bumpTx = useCallback(() => setTxVersion((v) => v + 1), []);

  if (error)
    return (
      <div className="center-screen">
        <div className="card">
          <h2>Chyba databázy</h2>
          <p className="muted">{error}</p>
          <p className="muted small">Skontroluj, či si v Supabase spustil súbor supabase/schema.sql.</p>
          <button className="btn primary block" onClick={() => location.reload()}>Skúsiť znova</button>
        </div>
      </div>
    );
  if (!categories) return <div className="center-screen"><div className="spinner" /></div>;

  return (
    <Ctx.Provider value={{ session, categories, catById, reloadCategories, txVersion, bumpTx, toast }}>
      {children}
    </Ctx.Provider>
  );
}

/** Načíta pohyby v rozsahu dátumov (vrátane) */
export async function fetchTransactions(from: string, to: string, wallet?: WalletId | 'spolu'): Promise<Transaction[]> {
  const all: Transaction[] = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    let q = supabase
      .from('transactions')
      .select('*')
      .gte('date', from)
      .lte('date', to)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (wallet && wallet !== 'spolu') q = q.eq('wallet', wallet);
    const { data, error } = await q;
    if (error) throw error;
    all.push(...data.map(normTx));
    if (data.length < PAGE) break;
  }
  return all;
}

export function useTransactions(from: string, to: string, wallet: WalletId | 'spolu' = 'spolu') {
  const { txVersion } = useData();
  const [data, setData] = useState<Transaction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTransactions(from, to, wallet)
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [from, to, wallet, txVersion]);
  return { data, error };
}

/* ---------- Súhrny ---------- */

export interface Totals {
  income: number;
  expense: number; // bežné výdavky (bez investícií)
  saved: number; // odložené do investícií/sporenia (netto)
  left: number; // príjmy − výdavky − odložené
}

/**
 * Investičná peňaženka sa nepočíta ako výdavok, ale ako "odložené".
 * Ak je zvolená len peňaženka Investície, vklady sú výdavky tej peňaženky.
 */
export function computeTotals(txs: Transaction[]): Totals {
  let income = 0, expense = 0, saved = 0;
  for (const t of txs) {
    if (t.is_transfer) continue;
    if (t.wallet === 'investicie') saved += t.type === 'vydavok' ? t.amount : -t.amount;
    else if (t.type === 'prijem') income += t.amount;
    else expense += t.amount;
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { income: r(income), expense: r(expense), saved: r(saved), left: r(income - expense - saved) };
}

/** Súčet výdavkov podľa kategórie */
export function sumByCategory(txs: Transaction[], type: TxType = 'vydavok'): Map<string | null, number> {
  const m = new Map<string | null, number>();
  for (const t of txs) {
    if (t.type !== type || t.is_transfer) continue;
    m.set(t.category_id, (m.get(t.category_id) || 0) + t.amount);
  }
  return m;
}

/* ---------- Posledné kategórie (lokálne v telefóne) ---------- */

const RECENT_KEY = 'recentCategories';
export function getRecentCategoryIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}
export function pushRecentCategory(id: string) {
  try {
    const list = [id, ...getRecentCategoryIds().filter((x) => x !== id)].slice(0, 12);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* ignoruj */
  }
}
export function lsGet(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignoruj */
  }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from './supabase';
import { DataProvider, lsGet, lsSet } from './data';
import { currentMonth, type Month } from './format';
import type { Transaction, WalletFilter } from './types';
import { Login } from './screens/Login';
import { Dashboard } from './screens/Dashboard';
import { Transactions } from './screens/Transactions';
import { Budgets } from './screens/Budgets';
import { Settings } from './screens/Settings';
import { Accounts } from './screens/Accounts';
import { AddTransaction } from './components/AddTransaction';
import { ImportFlow } from './import/ImportFlow';

type Tab = 'domov' | 'pohyby' | 'ucty' | 'rozpocty' | 'nastavenia';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'domov', label: 'Domov', icon: '🏠' },
  { id: 'pohyby', label: 'Pohyby', icon: '📋' },
  { id: 'ucty', label: 'Účty', icon: '🏦' },
  { id: 'rozpocty', label: 'Rozpočty', icon: '🎯' },
  { id: 'nastavenia', label: 'Nastavenia', icon: '⚙️' },
];

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number>();

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) {
      setSession(null);
      return;
    }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <div className="center-screen"><div className="spinner" /></div>;
  if (!session) return <Login />;

  return (
    <DataProvider key={session.user.id} session={session} toast={toast}>
      <Main />
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </DataProvider>
  );
}

function Main() {
  const [tab, setTab] = useState<Tab>('domov');
  const [month, setMonth] = useState<Month>(currentMonth());
  const [wallet, setWalletState] = useState<WalletFilter>(lsGet('walletFilter', 'spolu') as WalletFilter);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [importing, setImporting] = useState(false);

  const setWallet = (w: WalletFilter) => {
    setWalletState(w);
    lsSet('walletFilter', w);
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  return (
    <div className="app">
      <main>
        {tab === 'domov' && (
          <Dashboard month={month} setMonth={setMonth} wallet={wallet} setWallet={setWallet} onEdit={setEditing} onShowAll={() => setTab('pohyby')} />
        )}
        {tab === 'pohyby' && <Transactions wallet={wallet} setWallet={setWallet} onEdit={setEditing} onImport={() => setImporting(true)} />}
        {tab === 'rozpocty' && <Budgets month={month} setMonth={setMonth} wallet={wallet} setWallet={setWallet} />}
        {tab === 'ucty' && <Accounts />}
        {tab === 'nastavenia' && <Settings />}
      </main>

      {tab !== 'nastavenia' && tab !== 'ucty' && (
        <button className="fab" onClick={() => setAdding(true)} aria-label="Pridať pohyb">+</button>
      )}

      <nav className="bottom-nav">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <span className="nav-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {adding && <AddTransaction onClose={() => setAdding(false)} />}
      {editing && <AddTransaction editing={editing} onClose={() => setEditing(null)} />}
      {importing && <ImportFlow onClose={() => setImporting(false)} />}
    </div>
  );
}

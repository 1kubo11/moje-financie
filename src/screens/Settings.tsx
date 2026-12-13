import { useState } from 'react';
import { fetchAccounts, fetchTransactions, lsGet, lsSet, useData } from '../data';
import { Sheet } from '../components/Sheet';
import { WalletChips } from '../components/WalletChips';
import { fmtDate, todayIso } from '../format';
import { supabase } from '../supabase';
import { WALLETS, walletById, type Category, type TxType, type WalletId } from '../types';
import { RulesManager } from '../import/RulesManager';

type Theme = 'system' | 'light' | 'dark';

export function applyTheme(t: Theme) {
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  lsSet('theme', t);
}

export function Settings() {
  const { session, toast } = useData();
  const [theme, setTheme] = useState<Theme>(lsGet('theme', 'system') as Theme);
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    try {
      const txs = await fetchTransactions('1900-01-01', '2999-12-31');
      const { data: cats } = await supabase.from('categories').select('*');
      const byId = new Map((cats || []).map((c: Category) => [c.id, c]));
      const accNames = new Map((await fetchAccounts() || []).map((a) => [a.id, a.name]));
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? '' : String(v);
        return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = [
        ['Dátum', 'Peňaženka', 'Typ', 'Kategória', 'Suma (EUR)', 'Poznámka', 'Protistrana', 'Zdroj', 'Účet', 'Prevod'],
        ...txs.map((t) => [
          fmtDate(t.date),
          walletById(t.wallet).name,
          t.type === 'prijem' ? 'Príjem' : 'Výdavok',
          t.category_id ? byId.get(t.category_id)?.name ?? '' : '',
          t.amount.toFixed(2).replace('.', ','),
          t.note,
          t.counterparty,
          t.source,
          t.account_id ? accNames.get(t.account_id) ?? '' : '',
          t.is_transfer ? 'áno' : '',
        ]),
      ];
      // bodkočiarka + BOM, aby to slovenský Excel otvoril správne
      const csv = '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `financie-zaloha-${fmtDate(todayIso()).replace(/\./g, '-')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast(`Exportovaných ${txs.length} pohybov`);
    } catch (e: any) {
      toast('Export zlyhal: ' + e.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="screen">
      <h1 className="screen-title">Nastavenia</h1>

      <section className="card">
        <h3>Vzhľad</h3>
        <div className="segmented three">
          {([['system', 'Automaticky'], ['light', '☀️ Svetlý'], ['dark', '🌙 Tmavý']] as [Theme, string][]).map(([t, l]) => (
            <button key={t} className={theme === t ? 'on' : ''} onClick={() => { setTheme(t); applyTheme(t); }}>{l}</button>
          ))}
        </div>
      </section>

      <CategoryManager />

      <RulesManager />

      <section className="card">
        <h3>Záloha</h3>
        <p className="muted small">Stiahne všetky pohyby do CSV súboru (otvoríš v Exceli).</p>
        <button className="btn block" onClick={exportCsv} disabled={exporting}>{exporting ? 'Pripravujem…' : '⬇️ Exportovať všetko do CSV'}</button>
      </section>

      <section className="card">
        <h3>Účet</h3>
        <p className="muted small">Prihlásený ako {session.user.email}</p>
        <button className="btn danger block" onClick={() => supabase.auth.signOut()}>Odhlásiť sa</button>
      </section>
      <p className="muted small center">Moje financie · verzia 0.5</p>
    </div>
  );
}

function CategoryManager() {
  const { categories } = useData();
  const [wallet, setWallet] = useState<WalletId>('rodina');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const list = categories.filter((c) => c.wallet === wallet);

  return (
    <section className="card">
      <h3>Kategórie</h3>
      <WalletChips value={wallet} onChange={(w) => setWallet(w as WalletId)} withAll={false} />
      {(['vydavok', 'prijem'] as TxType[]).map((k) => {
        const items = list.filter((c) => c.kind === k);
        if (!items.length) return null;
        return (
          <div key={k}>
            <div className="field-label">{k === 'vydavok' ? 'Výdavky' : 'Príjmy'}</div>
            <div className="tx-list">
              {items.map((c) => (
                <button key={c.id} className="tx-row" onClick={() => setEditing(c)}>
                  <span className="tx-icon">{c.icon}</span>
                  <span className="tx-main"><span className="tx-title">{c.name}</span></span>
                  <span className="muted">›</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <button className="btn block" onClick={() => setEditing('new')}>+ Pridať kategóriu</button>
      {editing && (
        <CategoryEditor cat={editing === 'new' ? null : editing} wallet={wallet} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

const ICONS = ['🛒','💡','⛽','🔧','🚙','🧸','👕','💊','🎉','🎁','📺','🏨','📦','💶','➕','💼','🛡️','🧰','🏛️','🏥','📱','🧾','⚡','🚿','🪵','🧱','🏗️','👷','📈','📊','🏦','🍽️','☕','✈️','🐶','🎓','🏋️','💇','🍺','🚗','🏠','💰'];

function CategoryEditor({ cat, wallet, onClose }: { cat: Category | null; wallet: WalletId; onClose: () => void }) {
  const { reloadCategories, toast, categories } = useData();
  const [name, setName] = useState(cat?.name ?? '');
  const [icon, setIcon] = useState(cat?.icon ?? '📦');
  const [kind, setKind] = useState<TxType>(cat?.kind ?? 'vydavok');
  const [w, setW] = useState<WalletId>(cat?.wallet ?? wallet);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) return setErr('Zadaj názov.');
    setBusy(true);
    const row = { name: name.trim(), icon, kind, wallet: w };
    const maxSort = Math.max(0, ...categories.filter((c) => c.wallet === w).map((c) => c.sort));
    const { error } = cat
      ? await supabase.from('categories').update(row).eq('id', cat.id)
      : await supabase.from('categories').insert({ ...row, sort: maxSort + 1 });
    setBusy(false);
    if (error) return setErr(error.message);
    await reloadCategories();
    toast(cat ? 'Kategória upravená' : 'Kategória pridaná');
    onClose();
  }

  async function remove() {
    if (!cat) return;
    const { count } = await supabase.from('transactions').select('id', { count: 'exact', head: true }).eq('category_id', cat.id);
    const msg = count
      ? `Kategóriu „${cat.name}“ používa ${count} pohybov. Po zmazaní zostanú ako „Bez kategórie“. Pokračovať?`
      : `Zmazať kategóriu „${cat.name}“?`;
    if (!confirm(msg)) return;
    setBusy(true);
    const { error } = await supabase.from('categories').delete().eq('id', cat.id);
    setBusy(false);
    if (error) return setErr(error.message);
    await reloadCategories();
    toast('Kategória zmazaná');
    onClose();
  }

  return (
    <Sheet title={cat ? 'Upraviť kategóriu' : 'Nová kategória'} onClose={onClose}>
      <label className="field">
        <span className="field-label">Názov</span>
        <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus={!cat} />
      </label>
      <div className="field-label">Peňaženka</div>
      <div className="wallet-pick">
        {WALLETS.map((x) => (
          <button key={x.id} className={'wallet-btn' + (w === x.id ? ' on' : '')} style={w === x.id ? { borderColor: x.color, background: x.color + '22' } : undefined} onClick={() => setW(x.id)}>
            <span className="wallet-btn-icon">{x.icon}</span>{x.short}
          </button>
        ))}
      </div>
      <div className="segmented">
        <button className={kind === 'vydavok' ? 'on neg' : ''} onClick={() => setKind('vydavok')}>Výdavok</button>
        <button className={kind === 'prijem' ? 'on pos' : ''} onClick={() => setKind('prijem')}>Príjem</button>
      </div>
      <div className="field-label">Ikona</div>
      <div className="icon-grid">
        {ICONS.map((i) => (
          <button key={i} className={'icon-pick' + (icon === i ? ' on' : '')} onClick={() => setIcon(i)}>{i}</button>
        ))}
      </div>
      {err && <p className="error">{err}</p>}
      <button className="btn primary block big" onClick={save} disabled={busy}>Uložiť</button>
      {cat && <button className="btn danger block" onClick={remove} disabled={busy}>Zmazať kategóriu</button>}
    </Sheet>
  );
}

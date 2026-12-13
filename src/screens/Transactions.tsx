import { useMemo, useState } from 'react';
import { useData, useTransactions } from '../data';
import { DateField } from '../components/DateField';
import { TxRow } from '../components/TxRow';
import { WalletChips } from '../components/WalletChips';
import { currentMonth, fmtDateFriendly, fmtEur, monthRange, parseAmount, shiftMonth, todayIso } from '../format';
import { WALLETS, type Transaction, type TxType, type WalletFilter } from '../types';

type Preset = 'mesiac' | 'minuly' | 'rok' | 'vlastne';

export function Transactions({ wallet, setWallet, onEdit, onImport }: {
  wallet: WalletFilter;
  setWallet: (w: WalletFilter) => void;
  onEdit: (t: Transaction) => void;
  onImport: () => void;
}) {
  const { categories, catById } = useData();
  const cm = monthRange(currentMonth());
  const [preset, setPreset] = useState<Preset>('mesiac');
  const [from, setFrom] = useState(cm.from);
  const [to, setTo] = useState(cm.to);
  const [q, setQ] = useState('');
  const [type, setType] = useState<TxType | ''>('');
  const [cat, setCat] = useState('');
  const [minA, setMinA] = useState('');
  const [maxA, setMaxA] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const { data, error } = useTransactions(from, to, wallet);

  function applyPreset(p: Preset) {
    setPreset(p);
    if (p === 'mesiac') { setFrom(cm.from); setTo(cm.to); }
    if (p === 'minuly') { const r = monthRange(shiftMonth(currentMonth(), -1)); setFrom(r.from); setTo(r.to); }
    if (p === 'rok') { const y = new Date().getFullYear(); setFrom(`${y}-01-01`); setTo(`${y}-12-31`); }
    if (p === 'vlastne') setShowFilters(true);
  }

  const filtered = useMemo(() => {
    if (!data) return null;
    const needle = q.trim().toLowerCase();
    const min = parseAmount(minA), max = parseAmount(maxA);
    return data.filter((t) => {
      if (type && t.type !== type) return false;
      if (cat && t.category_id !== cat) return false;
      if (!isNaN(min) && t.amount < min) return false;
      if (!isNaN(max) && t.amount > max) return false;
      if (needle) {
        const c = t.category_id ? catById.get(t.category_id)?.name : '';
        const hay = [t.note, t.counterparty, c, String(t.amount).replace('.', ',')].join(' ').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [data, q, type, cat, minA, maxA, catById]);

  const groups = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const t of filtered || []) m.set(t.date, [...(m.get(t.date) || []), t]);
    return [...m.entries()];
  }, [filtered]);

  const sumIn = (filtered || []).filter((t) => t.type === 'prijem' && !t.is_transfer).reduce((a, t) => a + t.amount, 0);
  const sumOut = (filtered || []).filter((t) => t.type === 'vydavok' && !t.is_transfer).reduce((a, t) => a + t.amount, 0);
  const catOptions = categories.filter((c) => wallet === 'spolu' || c.wallet === wallet);
  const activeFilters = [type, cat, minA, maxA].filter(Boolean).length;

  return (
    <div className="screen">
      <div className="title-row">
        <h1 className="screen-title">Pohyby</h1>
        <button className="btn small-btn" onClick={onImport}>⬆️ Import výpisu</button>
      </div>
      <input className="input search" type="search" placeholder="🔍 Hľadať (poznámka, kategória, suma…)" value={q} onChange={(e) => setQ(e.target.value)} />
      <WalletChips value={wallet} onChange={(w) => { setWallet(w); setCat(''); }} />

      <div className="chips">
        {([['mesiac', 'Tento mesiac'], ['minuly', 'Minulý mesiac'], ['rok', 'Tento rok'], ['vlastne', 'Vlastné']] as [Preset, string][]).map(([p, l]) => (
          <button key={p} className={'chip small' + (preset === p ? ' on' : '')} onClick={() => applyPreset(p)}>{l}</button>
        ))}
        <button className={'chip small' + (showFilters ? ' on' : '')} onClick={() => setShowFilters((s) => !s)}>
          ⚙️ Filter{activeFilters ? ` (${activeFilters})` : ''}
        </button>
      </div>

      {showFilters && (
        <div className="card filters">
          <div className="row-2">
            <DateField label="Od" value={from} onChange={(v) => { setFrom(v); setPreset('vlastne'); }} />
            <DateField label="Do" value={to} onChange={(v) => { setTo(v); setPreset('vlastne'); }} />
          </div>
          <div className="row-2">
            <label className="field">
              <span className="field-label">Typ</span>
              <select className="input" value={type} onChange={(e) => setType(e.target.value as TxType | '')}>
                <option value="">Všetko</option>
                <option value="vydavok">Výdavky</option>
                <option value="prijem">Príjmy</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Kategória</span>
              <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
                <option value="">Všetky</option>
                {WALLETS.filter((w) => wallet === 'spolu' || w.id === wallet).map((w) => (
                  <optgroup key={w.id} label={w.short}>
                    {catOptions.filter((c) => c.wallet === w.id).map((c) => (
                      <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
          <div className="row-2">
            <label className="field">
              <span className="field-label">Suma od (€)</span>
              <input className="input" inputMode="decimal" value={minA} onChange={(e) => setMinA(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Suma do (€)</span>
              <input className="input" inputMode="decimal" value={maxA} onChange={(e) => setMaxA(e.target.value)} />
            </label>
          </div>
          {activeFilters > 0 && (
            <button className="btn ghost block" onClick={() => { setType(''); setCat(''); setMinA(''); setMaxA(''); }}>Zrušiť filtre</button>
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {!filtered ? <div className="spinner" /> : (
        <>
          <div className="sum-bar">
            <span>{filtered.length} pohybov</span>
            <span className="pos">+{fmtEur(sumIn)}</span>
            <span className="neg">−{fmtEur(sumOut)}</span>
          </div>
          {groups.length === 0 && <p className="muted center">Nič sa nenašlo.</p>}
          {groups.map(([date, list]) => (
            <section key={date} className="day-group">
              <div className="day-head">{fmtDateFriendly(date)}{date > todayIso() ? ' (budúci)' : ''}</div>
              <div className="tx-list card flush">
                {list.map((t) => <TxRow key={t.id} tx={t} showDate={false} onClick={() => onEdit(t)} />)}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

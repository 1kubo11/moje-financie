import { useMemo, useRef, useState, useEffect } from 'react';
import { fetchAccounts, getRecentCategoryIds, lsGet, lsSet, pushRecentCategory, useData } from '../data';
import { fmtEur, parseAmount, todayIso } from '../format';
import { supabase } from '../supabase';
import { WALLETS, type Account, type Transaction, type TxType, type WalletId } from '../types';
import { DateField } from './DateField';
import { Sheet } from './Sheet';

export function AddTransaction({ onClose, editing }: { onClose: () => void; editing?: Transaction }) {
  const { categories, bumpTx, toast } = useData();
  const [type, setType] = useState<TxType>(editing?.type ?? 'vydavok');
  const [wallet, setWallet] = useState<WalletId>(editing?.wallet ?? (lsGet('lastWallet', 'rodina') as WalletId));
  const [amount, setAmount] = useState(editing ? String(editing.amount).replace('.', ',') : '');
  const [categoryId, setCategoryId] = useState<string | null>(editing?.category_id ?? null);
  const [note, setNote] = useState(editing?.note ?? '');
  const [date, setDate] = useState(editing?.date ?? todayIso());
  const [showNote, setShowNote] = useState(Boolean(editing?.note));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<string | null>(editing?.account_id ?? null);
  const [transfer, setTransfer] = useState<boolean>(Boolean(editing?.is_transfer));

  useEffect(() => {
    fetchAccounts().then((a) => setAccounts((a || []).filter((x) => x.kind !== 'majetok' && (!x.archived || x.id === editing?.account_id))));
  }, [editing]);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setTimeout(() => amountRef.current?.focus(), 150);
  }, [editing]);

  // kategórie pre zvolenú peňaženku a typ, posledné použité navrchu
  const cats = useMemo(() => {
    const list = categories.filter((c) => c.wallet === wallet && c.kind === type);
    const recent = getRecentCategoryIds();
    const rank = (id: string) => {
      const i = recent.indexOf(id);
      return i === -1 ? 999 : i;
    };
    return [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.sort - b.sort);
  }, [categories, wallet, type]);

  const recentCount = useMemo(() => {
    const recent = new Set(getRecentCategoryIds());
    return Math.min(cats.filter((c) => recent.has(c.id)).length, 4);
  }, [cats]);

  // po zmene peňaženky/typu zruš kategóriu, ak do nich nepatrí
  useEffect(() => {
    if (categoryId && !cats.some((c) => c.id === categoryId)) setCategoryId(null);
  }, [cats, categoryId]);

  const parsed = parseAmount(amount);
  const valid = parsed > 0 && (categoryId !== null || transfer) && Boolean(date);

  async function save() {
    if (!valid) {
      setErr(!(parsed > 0) ? 'Zadaj sumu (napr. 12,50).' : 'Vyber kategóriu.');
      return;
    }
    setBusy(true);
    setErr(null);
    const row = {
      wallet,
      type,
      amount: parsed,
      date,
      category_id: categoryId,
      note: note.trim() || null,
      ...(accounts.length ? { account_id: accountId, is_transfer: transfer && !categoryId } : {}),
    };
    const res = editing
      ? await supabase.from('transactions').update(row).eq('id', editing.id).select().single()
      : await supabase.from('transactions').insert({ ...row, source: 'manual' }).select().single();
    setBusy(false);
    if (res.error) {
      setErr('Nepodarilo sa uložiť: ' + res.error.message);
      return;
    }
    if (categoryId) pushRecentCategory(categoryId);
    lsSet('lastWallet', wallet);
    bumpTx();
    toast(editing ? 'Zmeny uložené' : `Uložené: ${type === 'prijem' ? '+' : '−'}${fmtEur(parsed)}`);
    onClose();
  }

  async function remove() {
    if (!editing || !confirm('Naozaj zmazať tento pohyb?')) return;
    setBusy(true);
    const { error } = await supabase.from('transactions').delete().eq('id', editing.id);
    setBusy(false);
    if (error) return setErr(error.message);
    bumpTx();
    toast('Pohyb zmazaný');
    onClose();
  }

  return (
    <Sheet title={editing ? 'Upraviť pohyb' : 'Nový pohyb'} onClose={onClose}>
      <div className="segmented">
        <button className={type === 'vydavok' ? 'on neg' : ''} onClick={() => setType('vydavok')}>− Výdavok</button>
        <button className={type === 'prijem' ? 'on pos' : ''} onClick={() => setType('prijem')}>+ Príjem</button>
      </div>

      <div className={'amount-input ' + (type === 'prijem' ? 'pos' : 'neg')}>
        <input
          ref={amountRef}
          inputMode="decimal"
          placeholder="0,00"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d,.\s]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          aria-label="Suma v eurách"
        />
        <span className="amount-cur">€</span>
      </div>

      <div className="wallet-pick">
        {WALLETS.map((w) => (
          <button
            key={w.id}
            className={'wallet-btn' + (wallet === w.id ? ' on' : '')}
            style={wallet === w.id ? { borderColor: w.color, background: w.color + '22' } : undefined}
            onClick={() => setWallet(w.id)}
          >
            <span className="wallet-btn-icon">{w.icon}</span>
            {w.short}
          </button>
        ))}
      </div>

      {recentCount > 0 && <div className="field-label">Naposledy použité</div>}
      <div className="cat-grid">
        {cats.map((c, i) => (
          <button
            key={c.id}
            className={'cat-btn' + (categoryId === c.id ? ' on' : '') + (i === recentCount && recentCount > 0 ? ' break' : '')}
            onClick={() => { setCategoryId(c.id); setTransfer(false); }}
          >
            <span className="cat-icon">{c.icon}</span>
            <span className="cat-name">{c.name}</span>
          </button>
        ))}
        {cats.length === 0 && <p className="muted small">V tejto peňaženke nie sú kategórie pre tento typ. Pridaj ich v Nastaveniach.</p>}
      </div>

      {accounts.length > 0 && (
        <>
          <div className="field-label">Účet (nepovinné)</div>
          <div className="acc-pick">
            <button className={'chip small' + (!accountId ? ' on' : '')} onClick={() => setAccountId(null)}>Žiadny / hotovosť</button>
            {accounts.map((a) => (
              <button key={a.id} className={'chip small' + (accountId === a.id ? ' on' : '')} onClick={() => setAccountId(a.id)}>{a.name}</button>
            ))}
          </div>
          <button className={'chip small' + (transfer ? ' on' : '')} style={{ alignSelf: 'flex-start' }} onClick={() => { const t = !transfer; setTransfer(t); if (t) setCategoryId(null); }}>
            ↔ Prevod medzi mojimi účtami
          </button>
        </>
      )}

      <div className="row-2">
        <DateField value={date} onChange={setDate} />
        {!showNote && (
          <button className="btn ghost" onClick={() => setShowNote(true)}>📝 Poznámka</button>
        )}
      </div>
      {showNote && (
        <input className="input" placeholder="Poznámka (nepovinné)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
      )}

      {err && <p className="error">{err}</p>}

      <button className="btn primary block big" onClick={save} disabled={busy}>
        {busy ? 'Ukladám…' : 'Uložiť'}
      </button>
      {editing && (
        <button className="btn danger block" onClick={remove} disabled={busy}>Zmazať pohyb</button>
      )}
    </Sheet>
  );
}

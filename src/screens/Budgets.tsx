import { useMemo, useState } from 'react';
import { sumByCategory, useData, useTransactions } from '../data';
import { MonthPicker } from '../components/MonthPicker';
import { Sheet } from '../components/Sheet';
import { WalletChips } from '../components/WalletChips';
import { fmtEur, monthRange, parseAmount, type Month } from '../format';
import { supabase } from '../supabase';
import { WALLETS, type Category, type WalletFilter } from '../types';

export function budgetLevel(pct: number): 'ok' | 'warn' | 'over' {
  if (pct > 100) return 'over';
  if (pct > 80) return 'warn';
  return 'ok';
}

export function Budgets({ month, setMonth, wallet, setWallet }: {
  month: Month;
  setMonth: (m: Month) => void;
  wallet: WalletFilter;
  setWallet: (w: WalletFilter) => void;
}) {
  const { categories } = useData();
  const { from, to } = monthRange(month);
  const { data, error } = useTransactions(from, to, wallet);
  const [editing, setEditing] = useState<Category | null>(null);

  const spent = useMemo(() => sumByCategory(data || []), [data]);
  const cats = categories.filter((c) => c.kind === 'vydavok' && (wallet === 'spolu' || c.wallet === wallet));
  const withBudget = cats.filter((c) => c.monthly_budget);
  const without = cats.filter((c) => !c.monthly_budget);

  const totalBudget = withBudget.reduce((a, c) => a + (c.monthly_budget || 0), 0);
  const totalSpent = withBudget.reduce((a, c) => a + (spent.get(c.id) || 0), 0);
  const totalPct = totalBudget ? (totalSpent / totalBudget) * 100 : 0;

  return (
    <div className="screen">
      <h1 className="screen-title">Rozpočty</h1>
      <MonthPicker value={month} onChange={setMonth} />
      <WalletChips value={wallet} onChange={setWallet} />
      {error && <p className="error">{error}</p>}
      {!data ? <div className="spinner" /> : (
        <>
          {withBudget.length > 0 && (
            <section className="card">
              <div className="budget-total">
                <span>Spolu minuté z limitov</span>
                <b>{fmtEur(totalSpent)} / {fmtEur(totalBudget)}</b>
              </div>
              <Bar pct={totalPct} />
            </section>
          )}

          {WALLETS.filter((w) => wallet === 'spolu' || w.id === wallet).map((w) => {
            const list = withBudget.filter((c) => c.wallet === w.id);
            if (!list.length) return null;
            return (
              <section key={w.id} className="card">
                <h3>{w.icon} {w.name}</h3>
                {list.map((c) => {
                  const s = spent.get(c.id) || 0;
                  const pct = (s / (c.monthly_budget || 1)) * 100;
                  const left = (c.monthly_budget || 0) - s;
                  return (
                    <button key={c.id} className="budget-row" onClick={() => setEditing(c)}>
                      <div className="budget-line">
                        <span>{c.icon} {c.name}</span>
                        <span className={'budget-pct ' + budgetLevel(pct)}>{Math.round(pct)} %</span>
                      </div>
                      <Bar pct={pct} />
                      <div className="budget-line small muted">
                        <span>{fmtEur(s)} z {fmtEur(c.monthly_budget || 0)}</span>
                        <span className={left < 0 ? 'neg' : ''}>{left >= 0 ? `zostáva ${fmtEur(left)}` : `prekročené o ${fmtEur(-left)}`}</span>
                      </div>
                    </button>
                  );
                })}
              </section>
            );
          })}

          {withBudget.length === 0 && (
            <p className="muted center">Zatiaľ nemáš nastavené žiadne limity. Ťukni na kategóriu nižšie a nastav mesačný limit.</p>
          )}

          {without.length > 0 && (
            <section className="card">
              <h3>Bez limitu</h3>
              <div className="tx-list">
                {without.map((c) => (
                  <button key={c.id} className="tx-row" onClick={() => setEditing(c)}>
                    <span className="tx-icon">{c.icon}</span>
                    <span className="tx-main">
                      <span className="tx-title">{c.name}</span>
                      <span className="tx-sub">{WALLETS.find((w) => w.id === c.wallet)!.short} · minuté {fmtEur(spent.get(c.id) || 0)}</span>
                    </span>
                    <span className="link">+ Limit</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {editing && <BudgetEditor cat={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

export function Bar({ pct }: { pct: number }) {
  return (
    <div className="bar">
      <div className={'bar-fill ' + budgetLevel(pct)} style={{ width: Math.min(pct, 100) + '%' }} />
    </div>
  );
}

function BudgetEditor({ cat, onClose }: { cat: Category; onClose: () => void }) {
  const { reloadCategories, toast } = useData();
  const [val, setVal] = useState(cat.monthly_budget ? String(cat.monthly_budget).replace('.', ',') : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save(value: number | null) {
    setBusy(true);
    const { error } = await supabase.from("categories").update({ monthly_budget: value }).eq("id", cat.id);
    setBusy(false);
    if (error) return setErr(error.message);
    await reloadCategories();
    toast(value ? 'Limit uložený' : 'Limit zrušený');
    onClose();
  }

  function submit() {
    const n = parseAmount(val);
    if (!(n > 0)) return setErr('Zadaj kladnú sumu.');
    save(n);
  }

  return (
    <Sheet title={`Limit: ${cat.icon} ${cat.name}`} onClose={onClose}>
      <p className="muted">Mesačný limit výdavkov pre túto kategóriu. Nad 80 % sa ukazovateľ zafarbí na oranžovo, nad 100 % na červeno.</p>
      <div className="amount-input">
        <input inputMode="decimal" placeholder="0" value={val} autoFocus onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        <span className="amount-cur">€</span>
      </div>
      {err && <p className="error">{err}</p>}
      <button className="btn primary block big" disabled={busy} onClick={submit}>Uložiť limit</button>
      {cat.monthly_budget && <button className="btn ghost block" disabled={busy} onClick={() => save(null)}>Zrušiť limit</button>}
    </Sheet>
  );
}

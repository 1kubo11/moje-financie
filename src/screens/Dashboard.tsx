import { useMemo } from 'react';
import { computeTotals, sumByCategory, useData, useTransactions } from '../data';
import { Donut, PALETTE, type Slice } from '../components/Donut';
import { MonthPicker } from '../components/MonthPicker';
import { TxRow } from '../components/TxRow';
import { WalletChips } from '../components/WalletChips';
import { currentMonth, fmtEur, fmtEurShort, fmtSigned, monthLabel, monthRange, sameMonth, shiftMonth, type Month } from '../format';
import type { Transaction, WalletFilter } from '../types';

export function Dashboard({ month, setMonth, wallet, setWallet, onEdit, onShowAll }: {
  month: Month;
  setMonth: (m: Month) => void;
  wallet: WalletFilter;
  setWallet: (w: WalletFilter) => void;
  onEdit: (t: Transaction) => void;
  onShowAll: () => void;
}) {
  const { catById } = useData();
  const prev = shiftMonth(month, -1);
  const { from } = monthRange(prev);
  const { from: curFrom, to } = monthRange(month);
  const { data, error } = useTransactions(from, to, wallet);

  const view = useMemo(() => {
    if (!data) return null;
    const cur = data.filter((t) => t.date >= curFrom);
    const last = data.filter((t) => t.date < curFrom);
    // v pohľade "Spolu" sú investície "odložené", nie výdavky
    const forSpend = (l: Transaction[]) => (wallet === 'spolu' ? l.filter((t) => t.wallet !== 'investicie') : l);

    const curByCat = sumByCategory(forSpend(cur));
    const lastByCat = sumByCategory(forSpend(last));
    const spendTotal = [...curByCat.values()].reduce((a, b) => a + b, 0);
    const lastSpendTotal = [...lastByCat.values()].reduce((a, b) => a + b, 0);

    const sorted = [...curByCat.entries()].sort((a, b) => b[1] - a[1]);
    const slices: Slice[] = sorted.slice(0, 5).map(([id, v], i) => {
      const c = id ? catById.get(id) : undefined;
      return { key: id || 'none', label: c ? `${c.icon} ${c.name}` : 'Bez kategórie', value: v, color: PALETTE[i] };
    });
    const rest = sorted.slice(5).reduce((a, [, v]) => a + v, 0);
    if (rest > 0) slices.push({ key: 'rest', label: 'Ostatné', value: rest, color: '#94a3b8' });

    const diffs = [...new Set([...curByCat.keys(), ...lastByCat.keys()])]
      .map((id) => ({ id, cur: curByCat.get(id) || 0, last: lastByCat.get(id) || 0 }))
      .map((d) => ({ ...d, diff: d.cur - d.last }))
      .filter((d) => d.diff > 0.005)
      .sort((a, b) => b.diff - a.diff)
      .slice(0, 4);

    return {
      totals: computeTotals(cur),
      slices,
      spendTotal,
      lastSpendTotal,
      diffs,
      latest: cur.slice(0, 5),
    };
  }, [data, curFrom, wallet, catById]);

  const isCurrent = sameMonth(month, currentMonth());
  const onlyInvest = wallet === 'investicie';

  return (
    <div className="screen">
      <MonthPicker value={month} onChange={setMonth} />
      <WalletChips value={wallet} onChange={setWallet} />

      {error && <p className="error">{error}</p>}
      {!view ? (
        <div className="spinner" />
      ) : (
        <>
          <section className={'hero ' + (view.totals.left < 0 && !onlyInvest ? 'neg' : '')}>
            <div className="hero-cap">{onlyInvest ? 'Odložené' : 'Zostáva'} {isCurrent ? 'tento mesiac' : 'v mesiaci ' + monthLabel(month).toLowerCase()}</div>
            <div className="hero-val">{fmtEur(onlyInvest ? view.totals.saved : view.totals.left)}</div>
            {!onlyInvest && (
              <div className="hero-stats">
                <div><span>Príjmy</span><b>{fmtEurShort(view.totals.income)}</b></div>
                <div><span>Výdavky</span><b>{fmtEurShort(view.totals.expense)}</b></div>
                <div><span>Odložené</span><b>{fmtEurShort(view.totals.saved)}</b></div>
              </div>
            )}
          </section>

          <section className="card">
            <h3>Výdavky podľa kategórií</h3>
            {view.spendTotal > 0 ? (
              <Donut slices={view.slices} total={view.spendTotal} />
            ) : (
              <p className="muted">Zatiaľ žiadne výdavky v tomto mesiaci.</p>
            )}
          </section>

          <section className="card">
            <h3>Oproti minulému mesiacu</h3>
            <div className="compare-total">
              <span>Výdavky: {fmtEur(view.spendTotal)} <span className="muted">vs. {fmtEur(view.lastSpendTotal)}</span></span>
              <b className={view.spendTotal > view.lastSpendTotal ? 'neg' : 'pos'}>{fmtSigned(view.spendTotal - view.lastSpendTotal)}</b>
            </div>
            {view.diffs.length > 0 ? (
              <>
                <div className="field-label">Kde som minul viac</div>
                <ul className="diff-list">
                  {view.diffs.map((d) => {
                    const c = d.id ? catById.get(d.id) : undefined;
                    return (
                      <li key={d.id || 'none'}>
                        <span>{c ? `${c.icon} ${c.name}` : 'Bez kategórie'}</span>
                        <span className="muted small">{fmtEur(d.last)} → {fmtEur(d.cur)}</span>
                        <b className="neg">+{fmtEur(d.diff)}</b>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="muted small">V žiadnej kategórii si zatiaľ neminul viac ako minulý mesiac. 👍</p>
            )}
            {isCurrent && <p className="muted small">Porovnáva sa s celým minulým mesiacom ({monthLabel(prev).toLowerCase()}).</p>}
          </section>

          <section className="card">
            <div className="card-head">
              <h3>Posledné pohyby</h3>
              <button className="link" onClick={onShowAll}>Všetky ›</button>
            </div>
            {view.latest.length === 0 && <p className="muted">Žiadne pohyby. Pridaj prvý tlačidlom +.</p>}
            <div className="tx-list">
              {view.latest.map((t) => <TxRow key={t.id} tx={t} onClick={() => onEdit(t)} />)}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { accountBalance, computeTotals, fetchAccounts, fetchTransactions, useData } from '../data';
import { DateField } from '../components/DateField';
import { Sheet } from '../components/Sheet';
import { currentMonth, fmtDate, fmtEur, fmtEurShort, monthLabel, monthRange, parseAmount, shiftMonth, todayIso } from '../format';
import { supabase } from '../supabase';
import { ACCOUNT_KINDS, WALLETS, type Account, type AccountKind, type Transaction, type WalletId } from '../types';

type BalTx = Pick<Transaction, 'account_id' | 'date' | 'type' | 'amount'>;

/** Pohyby na účtoch po najstaršom známom zostatku (na výpočet aktuálnych zostatkov) */
async function fetchAccountTx(accounts: Account[]): Promise<BalTx[]> {
  if (!accounts.length) return [];
  const since = accounts.map((a) => a.balance_date).sort()[0];
  const out: BalTx[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await supabase
      .from('transactions')
      .select('account_id, date, type, amount')
      .not('account_id', 'is', null)
      .gt('date', since)
      .range(from, from + 999);
    if (error) throw error;
    out.push(...data.map((t: any) => ({ ...t, amount: Number(t.amount) })));
    if (data.length < 1000) break;
  }
  return out;
}

const kindOf = (k: AccountKind) => ACCOUNT_KINDS.find((x) => x.id === k)!;

/** Koľko mesiacov zostáva do dátumu */
function monthsUntil(iso: string): number {
  const now = new Date();
  const [y, m] = iso.split('-').map(Number);
  return Math.max(0, (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth()));
}
const fmtMonths = (n: number) => {
  const y = Math.floor(n / 12), m = n % 12;
  return [y ? `${y} ${y === 1 ? 'rok' : y < 5 ? 'roky' : 'rokov'}` : '', m ? `${m} mes.` : ''].filter(Boolean).join(' ') || '0 mes.';
};

export function Accounts() {
  const { txVersion, catById } = useData();
  const [accounts, setAccounts] = useState<Account[] | null | undefined>(undefined);
  const [txs, setTxs] = useState<BalTx[]>([]);
  const [recent, setRecent] = useState<Transaction[] | null>(null);
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // posledné 3 celé mesiace (na priemer)
  const cm = currentMonth();
  const from = monthRange(shiftMonth(cm, -3)).from;
  const to = monthRange(shiftMonth(cm, -1)).to;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const acc = await fetchAccounts();
        if (!alive) return;
        setAccounts(acc);
        const [t, r] = await Promise.all([acc ? fetchAccountTx(acc.filter((a) => !a.archived)) : Promise.resolve([]), fetchTransactions(from, to)]);
        if (!alive) return;
        setTxs(t);
        setRecent(r);
      } catch (e: any) {
        if (alive) setErr(e.message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [txVersion, reload, from, to]);

  const view = useMemo(() => {
    if (!accounts) return null;
    const list = accounts.filter((a) => !a.archived).map((a) => ({ a, bal: accountBalance(a, txs) }));
    const lastTx = new Map<string, string>();
    for (const t of txs) if (t.account_id && (lastTx.get(t.account_id) || '') < t.date) lastTx.set(t.account_id, t.date);
    const cash = list.filter((x) => ['bezny', 'sporiaci', 'hotovost'].includes(x.a.kind)).reduce((s, x) => s + x.bal, 0);
    const invest = list.filter((x) => x.a.kind === 'investicny').reduce((s, x) => s + x.bal, 0);
    const debt = list.filter((x) => x.a.kind === 'uver').reduce((s, x) => s + x.bal, 0);
    const property = list.filter((x) => x.a.kind === 'majetok').reduce((s, x) => s + x.bal, 0);
    return { list, lastTx, cash, invest, debt, property, net: cash + invest + property - debt };
  }, [accounts, txs]);

  const monthly = useMemo(() => {
    if (!recent) return null;
    const t = computeTotals(recent);
    const hypoCat = [...catById.values()].filter((c) => c.name.toLowerCase().startsWith('hypot')).map((c) => c.id);
    const hypoSpent = recent.filter((x) => !x.is_transfer && x.type === 'vydavok' && x.category_id && hypoCat.includes(x.category_id)).reduce((s, x) => s + x.amount, 0) / 3;
    const loanPay = (accounts || []).filter((a) => a.kind === 'uver' && !a.archived).reduce((s, a) => s + (a.monthly_payment || 0), 0);
    const hypo = loanPay || hypoSpent;
    const inc = t.income / 3, exp = t.expense / 3, sav = t.saved / 3;
    return {
      income: inc, expense: exp, saved: sav, free: inc - exp - sav,
      rate: inc > 0 ? Math.round((sav / inc) * 100) : 0,
      hypo, hypoPct: inc > 0 && hypo > 0 ? Math.round((hypo / inc) * 100) : null,
    };
  }, [recent, accounts, catById]);

  if (accounts === null)
    return (
      <div className="screen">
        <h1 className="screen-title">Účty</h1>
        <div className="card">
          <p style={{ marginTop: 0 }}>Na účty treba v databáze doplniť tabuľku.</p>
          <p className="muted small">V Supabase otvor SQL Editor, vlož súbor <b>supabase/03_accounts.sql</b> a daj Run. Potom túto obrazovku obnov.</p>
          <button className="btn block" onClick={() => setReload((x) => x + 1)}>Skúsiť znova</button>
        </div>
      </div>
    );

  const groups: { title: string; kinds: AccountKind[] }[] = [
    { title: 'Peniaze', kinds: ['bezny', 'sporiaci', 'hotovost'] },
    { title: 'Investície', kinds: ['investicny'] },
    { title: 'Majetok', kinds: ['majetok'] },
    { title: 'Úvery', kinds: ['uver'] },
  ];

  return (
    <div className="screen">
      <div className="title-row">
        <h1 className="screen-title">Účty</h1>
        <button className="btn small-btn" onClick={() => setEditing('new')}>+ Účet</button>
      </div>
      {err && <p className="error">{err}</p>}
      {!view ? <div className="spinner" /> : (
        <>
          <section className={'hero' + (view.net < 0 ? ' neg' : '')}>
            <div className="hero-cap">Čistý majetok</div>
            <div className="hero-val">{fmtEur(view.net)}</div>
            <div className="hero-stats">
              <div><span>Na účtoch</span><b>{fmtEurShort(view.cash)}</b></div>
              {view.property > 0
                ? <div><span>Inv. + dom</span><b>{fmtEurShort(view.invest + view.property)}</b></div>
                : <div><span>Investície</span><b>{fmtEurShort(view.invest)}</b></div>}
              <div><span>Dlh</span><b>{fmtEurShort(view.debt)}</b></div>
            </div>
          </section>

          {view.debt > 0 && view.property === 0 && (
            <p className="muted small" style={{ margin: '-4px 4px 0' }}>
              Hypotéka je dlh, ale máš za ňu dom. Pridaj účet typu „🏡 Dom / majetok“ s odhadovanou hodnotou a čistý majetok bude presnejší.
            </p>
          )}

          {view.list.length === 0 && (
            <div className="card">
              <h3>Pridaj svoje účty</h3>
              <p className="muted small" style={{ marginTop: 0 }}>
                Napr. mBank – bežný, mBank – druhý účet, ČSOB – hypotéka. Zadáš aktuálny zostatok a appka ho bude dopočítavať z pohybov a výpisov.
              </p>
              <button className="btn primary block" onClick={() => setEditing('new')}>+ Pridať účet</button>
            </div>
          )}

          {groups.map((g) => {
            const items = view.list.filter((x) => g.kinds.includes(x.a.kind));
            if (!items.length) return null;
            return (
              <section key={g.title} className="card">
                <h3>{g.title}</h3>
                {items.map(({ a, bal }) => {
                  const asOf = [a.balance_date, view.lastTx.get(a.id) || ''].sort().pop()!;
                  if (a.kind !== 'uver')
                    return (
                      <button key={a.id} className="tx-row" onClick={() => setEditing(a)}>
                        <span className="tx-icon">{kindOf(a.kind).icon}</span>
                        <span className="tx-main">
                          <span className="tx-title">{a.name}</span>
                          <span className="tx-sub">{[a.bank, `k ${fmtDate(asOf)}`].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className={'tx-amount' + (bal < 0 ? ' neg' : '')}>{fmtEur(bal)}</span>
                      </button>
                    );
                  const paidPct = a.original_amount ? Math.min(100, Math.max(0, ((a.original_amount - bal) / a.original_amount) * 100)) : null;
                  const left = a.end_date ? monthsUntil(a.end_date) : null;
                  return (
                    <button key={a.id} className="loan-card" onClick={() => setEditing(a)}>
                      <div className="loan-top">
                        <span>🏦 <b>{a.name}</b>{a.bank ? <span className="muted small"> · {a.bank}</span> : null}</span>
                        <b className="neg">{fmtEur(bal)}</b>
                      </div>
                      <div className="muted small">zostáva splatiť k {fmtDate(asOf)}</div>
                      {paidPct !== null && (
                        <>
                          <div className="bar"><div className="bar-fill ok" style={{ width: paidPct + '%' }} /></div>
                          <div className="muted small">splatené {Math.round(paidPct)} % z {fmtEur(a.original_amount!)}</div>
                        </>
                      )}
                      <div className="loan-facts">
                        {a.monthly_payment ? <span>Splátka <b>{fmtEur(a.monthly_payment)}</b>/mes.</span> : null}
                        {a.interest_rate ? <span>Úrok <b>{String(a.interest_rate).replace('.', ',')} %</b></span> : null}
                        {left !== null ? <span>Do konca <b>{fmtMonths(left)}</b></span> : null}
                      </div>
                    </button>
                  );
                })}
              </section>
            );
          })}

          {monthly && (
            <section className="card">
              <h3>Mesačne v priemere</h3>
              <p className="muted small" style={{ marginTop: -6 }}>{monthLabel(shiftMonth(cm, -3))} – {monthLabel(shiftMonth(cm, -1))}</p>
              <ul className="avg-list">
                <li><span>Príjmy</span><b className="pos">{fmtEur(monthly.income)}</b></li>
                <li><span>Výdavky</span><b>{fmtEur(monthly.expense)}</b></li>
                <li><span>Odložené (investície, sporenie)</span><b>{fmtEur(monthly.saved)}</b></li>
                <li className="sum"><span>Zostáva voľných</span><b className={monthly.free < 0 ? 'neg' : 'pos'}>{fmtEur(monthly.free)}</b></li>
                <li><span>Miera sporenia</span><b>{monthly.rate} %</b></li>
              </ul>
              {monthly.hypoPct !== null && (
                <div className={'hypo-box ' + (monthly.hypoPct > 40 ? 'over' : monthly.hypoPct > 30 ? 'warn' : 'ok')}>
                  <b>Hypotéka tvorí {monthly.hypoPct} % príjmu</b> ({fmtEur(monthly.hypo)} mesačne).{' '}
                  {monthly.hypoPct > 40 ? 'To je veľa – banky odporúčajú do 30–40 %.' : monthly.hypoPct > 30 ? 'Je to na hrane, odporúča sa do 30 %.' : 'To je v pohode.'}
                </div>
              )}
              {monthly.income === 0 && <p className="muted small">Zatiaľ nemám pohyby za posledné mesiace. Importuj výpisy a priemer sa vypočíta.</p>}
            </section>
          )}
        </>
      )}
      {editing && <AccountEditor acc={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setReload((x) => x + 1); }} current={editing !== 'new' && view ? view.list.find((x) => x.a.id === editing.id)?.bal : undefined} />}
    </div>
  );
}

export function AccountEditor({ acc, onClose, onSaved, current, presetName }: {
  acc: Account | null;
  onClose: () => void;
  onSaved: (a: Account) => void;
  current?: number;
  presetName?: string;
}) {
  const { toast } = useData();
  const [name, setName] = useState(acc?.name ?? presetName ?? '');
  const [bank, setBank] = useState(acc?.bank ?? '');
  const [kind, setKind] = useState<AccountKind>(acc?.kind ?? 'bezny');
  const [iban, setIban] = useState(acc?.iban ?? '');
  const [wallet, setWallet] = useState<WalletId>(acc?.default_wallet ?? 'rodina');
  const startBal = current ?? acc?.balance;
  const [bal, setBal] = useState(startBal !== undefined ? String(startBal).replace('.', ',') : '');
  const [balDate, setBalDate] = useState(todayIso());
  const [pay, setPay] = useState(acc?.monthly_payment ? String(acc.monthly_payment).replace('.', ',') : '');
  const [rate, setRate] = useState(acc?.interest_rate ? String(acc.interest_rate).replace('.', ',') : '');
  const [orig, setOrig] = useState(acc?.original_amount ? String(acc.original_amount).replace('.', ',') : '');
  const [end, setEnd] = useState(acc?.end_date ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const loan = kind === 'uver';
  const prop = kind === 'majetok';
  const num = (s: string) => {
    if (!s.trim()) return null;
    const neg = s.trim().startsWith('-') || s.trim().startsWith('−');
    const n = parseAmount(s.replace(/^[-−]/, ''));
    return isNaN(n) ? NaN : neg ? -n : n;
  };

  async function save() {
    if (!name.trim()) return setErr('Zadaj názov účtu.');
    const b = num(bal);
    if (b === null || isNaN(b)) return setErr(loan ? 'Zadaj, koľko ešte zostáva splatiť.' : 'Zadaj aktuálny zostatok (môže byť aj 0).');
    const balChanged = startBal === undefined || Math.abs((startBal ?? 0) - b) > 0.004;
    const row: any = {
      name: name.trim(), bank: bank.trim() || null, kind, iban: iban.replace(/\s/g, '').toUpperCase() || null, default_wallet: wallet,
      monthly_payment: loan ? num(pay) : null, interest_rate: loan ? num(rate) : null, original_amount: loan ? num(orig) : null, end_date: loan && end ? end : null,
    };
    if ([row.monthly_payment, row.interest_rate, row.original_amount].some((v) => v !== null && isNaN(v))) return setErr('Skontroluj čísla (napr. 650,00 alebo 4,2).');
    // zostatok ukladáme len keď ho meníš – inak by sme prepísali dopočítaný stav
    if (balChanged || !acc) {
      row.balance = loan ? Math.abs(b) : b;
      row.balance_date = balDate;
    }
    setBusy(true);
    const res = acc
      ? await supabase.from('accounts').update(row).eq('id', acc.id).select().single()
      : await supabase.from('accounts').insert(row).select().single();
    setBusy(false);
    if (res.error) return setErr(res.error.message);
    toast(acc ? 'Účet uložený' : 'Účet pridaný');
    onSaved(res.data as Account);
  }

  async function remove() {
    if (!acc || !confirm(`Zmazať účet „${acc.name}“? Pohyby zostanú, len nebudú priradené k účtu.`)) return;
    const { error } = await supabase.from('accounts').delete().eq('id', acc.id);
    if (error) return setErr(error.message);
    toast('Účet zmazaný');
    onSaved(acc);
  }

  return (
    <Sheet title={acc ? 'Upraviť účet' : 'Nový účet'} onClose={onClose}>
      <div className="kind-grid">
        {ACCOUNT_KINDS.map((k) => (
          <button key={k.id} className={'cat-btn' + (kind === k.id ? ' on' : '')} onClick={() => setKind(k.id)}>
            <span className="cat-icon">{k.icon}</span>
            <span className="cat-name">{k.name}</span>
          </button>
        ))}
      </div>
      <div className="row-2">
        <label className="field">
          <span className="field-label">Názov</span>
          <input className="input" placeholder={loan ? 'Hypotéka' : 'Bežný účet'} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Banka</span>
          <input className="input" placeholder="mBank, ČSOB…" value={bank} maxLength={40} onChange={(e) => setBank(e.target.value)} />
        </label>
      </div>
      <div className="row-2">
        <label className="field">
          <span className="field-label">{loan ? 'Zostáva splatiť (€)' : prop ? 'Odhadovaná hodnota (€)' : 'Zostatok (€)'}</span>
          <input className="input" inputMode="decimal" placeholder="0,00" value={bal} onChange={(e) => setBal(e.target.value)} />
        </label>
        <DateField label="k dátumu" value={balDate} onChange={setBalDate} />
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Ďalej sa zostatok dopočítava z pohybov po tomto dátume. Ak výpis obsahuje stĺpec so zostatkom, aktualizuje sa sám.
      </p>
      {loan && (
        <>
          <div className="row-2">
            <label className="field">
              <span className="field-label">Mesačná splátka (€)</span>
              <input className="input" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Úrok (% ročne)</span>
              <input className="input" inputMode="decimal" placeholder="4,2" value={rate} onChange={(e) => setRate(e.target.value)} />
            </label>
          </div>
          <div className="row-2">
            <label className="field">
              <span className="field-label">Pôvodná výška (€)</span>
              <input className="input" inputMode="decimal" value={orig} onChange={(e) => setOrig(e.target.value)} />
            </label>
            <DateField label="Koniec splácania" value={end} onChange={setEnd} allowEmpty />
          </div>
        </>
      )}
      {prop && <p className="muted small" style={{ margin: 0 }}>Napr. dom v Polome: hodnota pozemku + čo už je postavené. Uprav ju raz za čas.</p>}
      {!prop && <>
      <label className="field">
        <span className="field-label">Číslo účtu / IBAN (nepovinné)</span>
        <input className="input" placeholder="SK.. .... .... ...." value={iban} onChange={(e) => setIban(e.target.value)} autoCapitalize="characters" />
      </label>
      <p className="muted small" style={{ margin: 0 }}>
        {loan
          ? 'Podľa čísla spoznám v ostatných výpisoch platby na hypotéku.'
          : 'Podľa čísla spoznám prevody medzi tvojimi účtami, aby sa nepočítali ako príjem a výdavok.'}
      </p>
      </>}
      {!loan && !prop && (
        <>
          <div className="field-label">Pohyby z tohto účtu patria do</div>
          <div className="wallet-pick">
            {WALLETS.map((w) => (
              <button key={w.id} className={'wallet-btn' + (wallet === w.id ? ' on' : '')} style={wallet === w.id ? { borderColor: w.color, background: w.color + '22' } : undefined} onClick={() => setWallet(w.id)}>
                <span className="wallet-btn-icon">{w.icon}</span>{w.short}
              </button>
            ))}
          </div>
        </>
      )}
      {err && <p className="error">{err}</p>}
      <button className="btn primary block big" onClick={save} disabled={busy}>Uložiť</button>
      {acc && <button className="btn danger block" onClick={remove} disabled={busy}>Zmazať účet</button>}
    </Sheet>
  );
}

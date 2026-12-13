import { useEffect, useState } from 'react';
import { useData } from '../data';
import { CategoryPicker } from '../components/CategoryPicker';
import { Sheet } from '../components/Sheet';
import { supabase } from '../supabase';
import { walletById } from '../types';
import { suggest, type Rule } from './categorize';
import { normalize } from './parse';
import type { BankProfile } from './ImportFlow';
import { loadHistory } from './history';

/** Nastavenia → pravidlá triedenia a zapamätané banky */
export function RulesManager() {
  const { catById, categories, bumpTx, toast } = useData();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [profiles, setProfiles] = useState<BankProfile[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [open, setOpen] = useState(false);
  const [applying, setApplying] = useState(false);

  async function load() {
    const [r, p] = await Promise.all([
      supabase.from('category_rules').select('*').order('pattern'),
      supabase.from('bank_profiles').select('*').order('name'),
    ]);
    if (r.error || p.error) {
      const m = (r.error || p.error)!.message;
      setErr(/category_rules|bank_profiles|does not exist|schema cache/i.test(m) ? 'Najprv v Supabase spusti supabase/02_import.sql.' : m);
      return;
    }
    setRules(r.data as Rule[]);
    setProfiles(p.data as BankProfile[]);
  }
  useEffect(() => {
    load();
  }, []);

  /** Zaradí pohyby bez kategórie: pravidlá → história → známi obchodníci */
  async function applyToUncategorized() {
    setApplying(true);
    try {
      const [{ data, error }, history] = await Promise.all([
        supabase.from('transactions').select('id, wallet, type, amount, note, counterparty').is('category_id', null).limit(5000),
        loadHistory(),
      ]);
      if (error) throw error;
      const byCat = new Map<string, string[]>();
      for (const t of data as any[]) {
        const s = suggest(
          { description: t.note || '', counterparty: t.counterparty || '', amount: t.type === 'vydavok' ? -1 : 1 },
          rules || [], categories, catById, t.wallet, history,
        );
        if (s.categoryId) byCat.set(s.categoryId, [...(byCat.get(s.categoryId) || []), t.id]);
      }
      let n = 0;
      for (const [catId, ids] of byCat) {
        const c = catById.get(catId)!;
        const { error: e } = await supabase.from('transactions').update({ category_id: catId, wallet: c.wallet }).in('id', ids);
        if (!e) n += ids.length;
      }
      bumpTx();
      const left = (data?.length || 0) - n;
      toast(n ? `Zaradených ${n} pohybov${left ? `, ${left} zostalo bez kategórie` : ''}` : 'Nenašiel som nič, čo by som vedel zaradiť');
    } catch (e: any) {
      toast(e.message || String(e));
    } finally {
      setApplying(false);
    }
  }

  async function deleteProfile(p: BankProfile) {
    if (!confirm(`Zabudnúť formát „${p.name}“? Pri ďalšom importe z tejto banky sa ťa znova opýtam na stĺpce.`)) return;
    await supabase.from('bank_profiles').delete().eq('id', p.id);
    load();
  }

  return (
    <section className="card">
      <h3>Import výpisov</h3>
      {err ? <p className="muted small">{err}</p> : (
        <>
          <button className="tx-row" onClick={() => setOpen(true)}>
            <span className="tx-icon">📌</span>
            <span className="tx-main">
              <span className="tx-title">Pravidlá triedenia</span>
              <span className="tx-sub">{rules ? `${rules.length} pravidiel` : 'načítavam…'}</span>
            </span>
            <span className="muted">›</span>
          </button>
          <button className="btn block" disabled={applying} onClick={applyToUncategorized} style={{ margin: '8px 0' }}>
            {applying ? 'Triedim…' : '🪄 Zaradiť pohyby bez kategórie'}
          </button>
          {profiles.map((p) => (
            <div key={p.id} className="tx-row">
              <span className="tx-icon">🏦</span>
              <span className="tx-main">
                <span className="tx-title">{p.name}</span>
                <span className="tx-sub">zapamätaný formát · {walletById(p.default_wallet).short}</span>
              </span>
              <button className="link small" onClick={() => deleteProfile(p)}>Zabudnúť</button>
            </div>
          ))}
        </>
      )}

      {open && rules && (
        <Sheet title="Pravidlá triedenia" onClose={() => setOpen(false)}>
          <p className="muted small" style={{ margin: 0 }}>
            Ak popis alebo protistrana pohybu obsahuje text pravidla, pohyb zaradím do kategórie. Nové pravidlá vznikajú samy, keď pri importe opravíš kategóriu.
          </p>
          <button className="btn primary block" onClick={() => setEditing('new')}>+ Nové pravidlo</button>
          <div className="tx-list">
            {rules.length === 0 && <p className="muted small">Zatiaľ žiadne pravidlá.</p>}
            {rules.map((r) => {
              const c = r.category_id ? catById.get(r.category_id) : undefined;
              return (
                <button key={r.id} className="tx-row" onClick={() => setEditing(r)}>
                  <span className="tx-icon">{r.action === 'skip' ? '🚫' : c?.icon || '❔'}</span>
                  <span className="tx-main">
                    <span className="tx-title">„{r.pattern}“</span>
                    <span className="tx-sub">→ {r.action === 'skip' ? 'neimportovať' : c ? `${walletById(c.wallet).short} · ${c.name}` : '?'}</span>
                  </span>
                  <span className="muted">›</span>
                </button>
              );
            })}
          </div>
        </Sheet>
      )}
      {editing && (
        <RuleEditor
          rule={editing === 'new' ? null : editing}
          existing={rules || []}
          hasCategories={categories.length > 0}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </section>
  );
}

function RuleEditor({ rule, existing, onClose, onSaved }: { rule: Rule | null; existing: Rule[]; hasCategories: boolean; onClose: () => void; onSaved: () => void }) {
  const { catById, toast } = useData();
  const [pattern, setPattern] = useState(rule?.pattern ?? '');
  const [action, setAction] = useState<Rule['action']>(rule?.action ?? 'category');
  const [catId, setCatId] = useState<string | null>(rule?.category_id ?? null);
  const [picking, setPicking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const c = catId ? catById.get(catId) : undefined;

  async function save() {
    const p = normalize(pattern);
    if (p.length < 2) return setErr('Zadaj aspoň 2 znaky (napr. „shell“).');
    if (action === 'category' && !catId) return setErr('Vyber kategóriu.');
    if (existing.some((r) => r.pattern === p && r.id !== rule?.id)) return setErr('Pravidlo s týmto textom už existuje.');
    const row = { pattern: p, action, category_id: action === 'skip' ? null : catId };
    const { error } = rule
      ? await supabase.from('category_rules').update(row).eq('id', rule.id)
      : await supabase.from('category_rules').insert(row);
    if (error) return setErr(error.message);
    toast('Pravidlo uložené');
    onSaved();
  }

  async function remove() {
    if (!rule || !confirm(`Zmazať pravidlo „${rule.pattern}“?`)) return;
    await supabase.from('category_rules').delete().eq('id', rule.id);
    toast('Pravidlo zmazané');
    onSaved();
  }

  return (
    <Sheet title={rule ? 'Upraviť pravidlo' : 'Nové pravidlo'} onClose={onClose}>
      <label className="field">
        <span className="field-label">Keď popis alebo protistrana obsahuje</span>
        <input className="input" placeholder="napr. shell, kaufland, martec" value={pattern} maxLength={60} onChange={(e) => setPattern(e.target.value)} autoFocus={!rule} />
      </label>
      <p className="muted small" style={{ margin: 0 }}>Na veľkosti písmen a diakritike nezáleží. Hľadá sa začiatok slova: „shell“ nájde aj „SHELL 1234 Muenchen“.</p>
      <div className="segmented">
        <button className={action === 'category' ? 'on' : ''} onClick={() => setAction('category')}>Zaradiť do</button>
        <button className={action === 'skip' ? 'on' : ''} onClick={() => setAction('skip')}>🚫 Neimportovať</button>
      </div>
      {action === 'category' ? (
        <button className="btn block" onClick={() => setPicking(true)}>
          {c ? `${walletById(c.wallet).icon} ${c.icon} ${c.name}${c.kind === 'prijem' ? ' (príjem)' : ''}` : 'Vybrať kategóriu'}
        </button>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>Hodí sa napr. na prevody medzi vlastnými účtami. Pri importe budú tieto pohyby odškrtnuté.</p>
      )}
      {err && <p className="error">{err}</p>}
      <button className="btn primary block big" onClick={save}>Uložiť</button>
      {rule && <button className="btn danger block" onClick={remove}>Zmazať pravidlo</button>}
      {picking && (
        <CategoryPicker
          kind="any"
          wallet={c?.wallet ?? 'rodina'}
          selected={catId}
          title="Kategória pre pravidlo"
          onClose={() => setPicking(false)}
          onPick={(x) => { if (x) setCatId(x.id); setPicking(false); }}
        />
      )}
    </Sheet>
  );
}

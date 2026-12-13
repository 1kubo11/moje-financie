import type { Account, Transaction } from '../types';
import type { ParsedRow } from './parse';

const digits = (s: string) => s.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

/** Ktorý z mojich ďalších účtov je v texte pohybu (podľa IBAN alebo čísla účtu) */
export function matchOwnAccount(row: ParsedRow, accounts: Account[], currentId: string | null): Account | null {
  const text = digits(`${row.description} ${row.counterparty} ${row.account ?? ''}`);
  for (const a of accounts) {
    if (a.id === currentId || !a.iban) continue;
    const iban = digits(a.iban);
    if (iban.length < 8) continue;
    // celý IBAN alebo číslo účtu (posledných 10 číslic IBAN-u, bez úvodných núl)
    const acc = iban.slice(-10).replace(/^0+/, '');
    if (text.includes(iban) || (acc.length >= 6 && text.includes(acc))) return a;
  }
  return null;
}

/**
 * Prevod medzi vlastnými účtami: rovnaká suma s opačným smerom na inom mojom účte do ±3 dní.
 * Vráti id už uloženého pohybu na druhom účte (ten sa označí ako prevod tiež).
 */
export function findTransferPair(
  row: ParsedRow,
  existing: Transaction[],
  currentAccountId: string,
  used: Set<string>,
): string | null {
  const t0 = Date.parse(row.date);
  const wantType = row.amount < 0 ? 'prijem' : 'vydavok';
  const amt = Math.abs(row.amount);
  for (const t of existing) {
    if (!t.account_id || t.account_id === currentAccountId || used.has(t.id)) continue;
    if (t.type !== wantType || Math.abs(t.amount - amt) > 0.004) continue;
    if (Math.abs(Date.parse(t.date) - t0) > 3 * 86400000) continue;
    return t.id;
  }
  return null;
}

/** Posledný známy zostatok z výpisu (stĺpec "zostatok po transakcii") */
export function latestBalance(rows: ParsedRow[]): { balance: number; date: string } | null {
  const withBal = rows.filter((r) => r.balance !== null && r.balance !== undefined);
  if (!withBal.length) return null;
  const maxDate = withBal.reduce((m, r) => (r.date > m ? r.date : m), '');
  const sameDay = withBal.filter((r) => r.date === maxDate);
  // výpis zoradený od najnovších → prvý riadok dňa je posledný pohyb; inak posledný riadok dňa
  const descending = rows[0].date >= rows[rows.length - 1].date && rows[0].date !== rows[rows.length - 1].date;
  const pick = descending ? sameDay[0] : sameDay[sameDay.length - 1];
  return { balance: pick.balance!, date: maxDate };
}

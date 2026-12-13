import { supabase } from '../supabase';
import { toIso } from '../format';
import { buildHistory, type History, type HistoryTx } from './categorize';

/** Načíta zaradené pohyby za posledné 2 roky (po stránkach) a postaví z nich "pamäť" */
export async function loadHistory(): Promise<History> {
  const since = new Date();
  since.setFullYear(since.getFullYear() - 2);
  const all: HistoryTx[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from('transactions')
      .select('note, counterparty, category_id, type')
      .not('category_id', 'is', null)
      .gte('date', toIso(since))
      .order('date', { ascending: false })
      .range(from, from + 999);
    if (error) throw error;
    all.push(...(data as HistoryTx[]));
    if (data.length < 1000) break;
  }
  return buildHistory(all);
}

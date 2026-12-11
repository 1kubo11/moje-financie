import { createClient } from '@supabase/supabase-js';

/**
 * Z adresy vezme len https://<projekt>.supabase.co – zvládne aj vloženú adresu
 * s "/rest/v1/", lomkou na konci, medzerami alebo odkaz na dashboard.
 */
function normalizeUrl(raw: string | undefined): string | undefined {
  const s = (raw || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return undefined;
  const dash = s.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dash) return `https://${dash[1]}.supabase.co`;
  try {
    return new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).origin;
  } catch {
    return s;
  }
}

const url = normalizeUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined);
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim().replace(/^["']|["']$/g, '');

export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

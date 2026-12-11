export type WalletId = 'rodina' | 'zivnost' | 'stavba' | 'investicie';
export type TxType = 'vydavok' | 'prijem';

export interface Wallet {
  id: WalletId;
  name: string;
  short: string;
  icon: string;
  color: string;
}

export const WALLETS: Wallet[] = [
  { id: 'rodina', name: 'Rodina / osobné', short: 'Rodina', icon: '🏠', color: '#0ea5e9' },
  { id: 'zivnost', name: 'Živnosť', short: 'Živnosť', icon: '🔌', color: '#f59e0b' },
  { id: 'stavba', name: 'Stavba domu Poloma', short: 'Stavba', icon: '🏗️', color: '#a855f7' },
  { id: 'investicie', name: 'Investície a sporenie', short: 'Investície', icon: '📈', color: '#10b981' },
];

export const walletById = (id: WalletId) => WALLETS.find((w) => w.id === id)!;

export interface Category {
  id: string;
  wallet: WalletId;
  kind: TxType;
  name: string;
  icon: string;
  monthly_budget: number | null;
  sort: number;
}

export interface Transaction {
  id: string;
  wallet: WalletId;
  type: TxType;
  amount: number;
  date: string; // YYYY-MM-DD
  category_id: string | null;
  note: string | null;
  counterparty: string | null;
  source: string;
  created_at: string;
}

/** "Spolu" = všetky peňaženky naraz */
export type WalletFilter = WalletId | 'spolu';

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
  account_id?: string | null;
  is_transfer?: boolean; // prevod medzi vlastnými účtami / pohyb na úvere – nepočíta sa do príjmov a výdavkov
}

export type AccountKind = 'bezny' | 'sporiaci' | 'investicny' | 'uver' | 'hotovost' | 'majetok';

export interface Account {
  id: string;
  name: string;
  bank: string | null;
  kind: AccountKind;
  iban: string | null;
  default_wallet: WalletId;
  balance: number; // pri úvere: zostatok dlhu (kladné číslo)
  balance_date: string;
  monthly_payment: number | null;
  interest_rate: number | null;
  original_amount: number | null;
  end_date: string | null;
  sort: number;
  archived: boolean;
}

export const ACCOUNT_KINDS: { id: AccountKind; name: string; icon: string }[] = [
  { id: 'bezny', name: 'Bežný účet', icon: '💳' },
  { id: 'sporiaci', name: 'Sporiaci účet', icon: '🐷' },
  { id: 'investicny', name: 'Investície (XTB, Finax…)', icon: '📈' },
  { id: 'uver', name: 'Hypotéka / úver', icon: '🏦' },
  { id: 'majetok', name: 'Dom / majetok', icon: '🏡' },
  { id: 'hotovost', name: 'Hotovosť', icon: '💵' },
];

/** "Spolu" = všetky peňaženky naraz */
export type WalletFilter = WalletId | 'spolu';

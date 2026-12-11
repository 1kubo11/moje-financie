import { useState } from 'react';
import { useData } from '../data';
import { WALLETS, type Category, type TxType, type WalletId } from '../types';
import { Sheet } from './Sheet';

/** Výber kategórie: peňaženka + mriežka kategórií daného typu */
export function CategoryPicker({ kind, wallet, selected, title, onPick, onClose, extra }: {
  kind: TxType | 'any';
  wallet: WalletId;
  selected?: string | null;
  title?: string;
  onPick: (c: Category | null) => void;
  onClose: () => void;
  extra?: { label: string; onClick: () => void }[];
}) {
  const { categories } = useData();
  const [w, setW] = useState<WalletId>(wallet);
  const list = categories.filter((c) => c.wallet === w && (kind === 'any' || c.kind === kind));
  return (
    <Sheet title={title || (kind === 'prijem' ? 'Kategória príjmu' : 'Kategória výdavku')} onClose={onClose}>
      <div className="wallet-pick">
        {WALLETS.map((x) => (
          <button
            key={x.id}
            className={'wallet-btn' + (w === x.id ? ' on' : '')}
            style={w === x.id ? { borderColor: x.color, background: x.color + '22' } : undefined}
            onClick={() => setW(x.id)}
          >
            <span className="wallet-btn-icon">{x.icon}</span>
            {x.short}
          </button>
        ))}
      </div>
      <div className="cat-grid">
        {list.map((c) => (
          <button key={c.id} className={'cat-btn' + (selected === c.id ? ' on' : '')} onClick={() => onPick(c)}>
            <span className="cat-icon">{c.icon}</span>
            <span className="cat-name">{c.name}{kind === 'any' && c.kind === 'prijem' ? ' (príjem)' : ''}</span>
          </button>
        ))}
        {list.length === 0 && <p className="muted small">V tejto peňaženke nie sú kategórie tohto typu.</p>}
      </div>
      {extra?.map((e) => (
        <button key={e.label} className="btn block" onClick={e.onClick}>{e.label}</button>
      ))}
    </Sheet>
  );
}

import { useData } from '../data';
import { fmtDateFriendly, fmtEur } from '../format';
import { walletById, type Transaction } from '../types';

export function TxRow({ tx, onClick, showDate = true }: { tx: Transaction; onClick?: () => void; showDate?: boolean }) {
  const { catById } = useData();
  const cat = tx.category_id ? catById.get(tx.category_id) : undefined;
  const w = walletById(tx.wallet);
  const income = tx.type === 'prijem';
  return (
    <button className="tx-row" onClick={onClick}>
      <span className="tx-icon" style={{ borderColor: w.color }}>{cat?.icon || '❔'}</span>
      <span className="tx-main">
        <span className="tx-title">{cat?.name || 'Bez kategórie'}</span>
        <span className="tx-sub">
          {[showDate ? fmtDateFriendly(tx.date) : null, w.short, tx.note || tx.counterparty].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className={'tx-amount ' + (income ? 'pos' : '')}>
        {income ? '+' : '−'}{fmtEur(tx.amount)}
      </span>
    </button>
  );
}

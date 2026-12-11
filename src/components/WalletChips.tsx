import { WALLETS, type WalletFilter, type WalletId } from '../types';

export function WalletChips({ value, onChange, withAll = true }: {
  value: WalletFilter;
  onChange: (w: WalletFilter) => void;
  withAll?: boolean;
}) {
  return (
    <div className="chips" role="tablist">
      {withAll && (
        <button role="tab" aria-selected={value === 'spolu'} className={'chip' + (value === 'spolu' ? ' on' : '')} onClick={() => onChange('spolu')}>
          Spolu
        </button>
      )}
      {WALLETS.map((w) => (
        <button
          key={w.id}
          role="tab"
          aria-selected={value === w.id}
          className={'chip' + (value === w.id ? ' on' : '')}
          style={value === w.id ? { background: w.color, borderColor: w.color } : undefined}
          onClick={() => onChange(w.id as WalletId)}
        >
          {w.icon} {w.short}
        </button>
      ))}
    </div>
  );
}

import { fmtEur } from '../format';

export interface Slice {
  key: string;
  label: string;
  value: number;
  color: string;
}

export const PALETTE = ['#0f766e', '#f59e0b', '#6366f1', '#ef4444', '#0ea5e9', '#a855f7', '#84cc16', '#ec4899', '#14b8a6', '#f97316'];

/** Jednoduchý koláčový (donut) graf – max. 6 výsekov, zvyšok ako "Ostatné" */
export function Donut({ slices, total }: { slices: Slice[]; total: number }) {
  const R = 60, STROKE = 26, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 160 160" className="donut" role="img" aria-label="Výdavky podľa kategórií">
        <circle cx="80" cy="80" r={R} fill="none" stroke="var(--track)" strokeWidth={STROKE} />
        {total > 0 &&
          slices.map((s) => {
            const len = (s.value / total) * C;
            const el = (
              <circle
                key={s.key}
                cx="80" cy="80" r={R}
                fill="none"
                stroke={s.color}
                strokeWidth={STROKE}
                strokeDasharray={`${Math.max(len - 1.5, 0.01)} ${C}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 80 80)"
              />
            );
            offset += len;
            return el;
          })}
        <text x="80" y="76" textAnchor="middle" className="donut-cap">Výdavky</text>
        <text x="80" y="96" textAnchor="middle" className="donut-total">{fmtEur(total).replace(/,\d\d/, '')}</text>
      </svg>
      <ul className="legend">
        {slices.map((s) => (
          <li key={s.key}>
            <span className="dot" style={{ background: s.color }} />
            <span className="legend-label">{s.label}</span>
            <span className="legend-val">{fmtEur(s.value)}</span>
            <span className="legend-pct">{total > 0 ? Math.round((s.value / total) * 100) : 0} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

import { currentMonth, monthLabel, sameMonth, shiftMonth, type Month } from '../format';

export function MonthPicker({ value, onChange }: { value: Month; onChange: (m: Month) => void }) {
  const isCurrent = sameMonth(value, currentMonth());
  return (
    <div className="month-picker">
      <button className="icon-btn" onClick={() => onChange(shiftMonth(value, -1))} aria-label="Predchádzajúci mesiac">‹</button>
      <button className="month-label" onClick={() => onChange(currentMonth())} disabled={isCurrent}>
        {monthLabel(value)}
      </button>
      <button className="icon-btn" onClick={() => onChange(shiftMonth(value, 1))} aria-label="Nasledujúci mesiac" disabled={isCurrent}>›</button>
    </div>
  );
}

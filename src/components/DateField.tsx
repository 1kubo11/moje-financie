import { fmtDate } from '../format';

/** Zobrazí dátum vo formáte DD.MM.RRRR, po ťuknutí otvorí natívny výber dátumu */
export function DateField({ value, onChange, label, allowEmpty }: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  allowEmpty?: boolean;
}) {
  return (
    <label className="date-field">
      {label && <span className="field-label">{label}</span>}
      <span className="date-display">📅 {value ? fmtDate(value) : 'DD.MM.RRRR'}</span>
      <input
        type="date"
        value={value}
        required={!allowEmpty}
        onChange={(e) => (e.target.value || allowEmpty) && onChange(e.target.value)}
      />
    </label>
  );
}

// A checkbox with its label and a one-line explanation, 44 px tall.
interface CheckboxFieldProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export const CheckboxField = ({ id, label, hint, checked, onChange, disabled }: CheckboxFieldProps) => (
  <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-2.5 py-1 text-sm">
    <input
      id={id}
      type="checkbox"
      className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      disabled={disabled}
    />
    <span className="space-y-0.5">
      <span className="block font-medium">{label}</span>
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </span>
  </label>
);

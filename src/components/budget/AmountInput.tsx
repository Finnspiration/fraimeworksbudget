import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Input } from '@/components/ui/input';
import { formatDkAmount, parseDkAmount } from '@/lib/dk-amount';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number | null | undefined;
  /** Called with the parsed amount while typing; null when the field is empty or not a number. */
  onValue: (value: number | null) => void;
  /** Show 0 as an empty field with the placeholder. */
  blankZero?: boolean;
  /** Use the shared form-field look instead of a bare input. */
  styled?: boolean;
}

/** Money field that reads Danish notation and shows thousands separators when not focused. */
const AmountInput = forwardRef<HTMLInputElement, Props>(({ value, onValue, blankZero, styled, onFocus, onBlur, onKeyDown, ...rest }, ref) => {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value == null || (blankZero && !value) ? '' : formatDkAmount(value));
  const Field = styled ? Input : 'input';
  return (
    <Field
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={shown}
      onFocus={e => { setText(shown); onFocus?.(e); }}
      onChange={e => { setText(e.target.value); onValue(parseDkAmount(e.target.value)); }}
      onBlur={e => { setText(null); onBlur?.(e); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); onKeyDown?.(e); }}
    />
  );
});
AmountInput.displayName = 'AmountInput';
export default AmountInput;

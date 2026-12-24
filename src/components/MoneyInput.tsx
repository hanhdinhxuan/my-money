import { amountsHidden } from '../shared/amount-privacy';
import { useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';
import { formatMoneyInput, parseMoneyInput } from '../shared/money-input';
type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange' | 'type'
> & { value: string; onValueChange: (raw: string) => void; masked?: boolean };
/** Controlled text input keeps integer strings in state and groups only its presentation. */
export function MoneyInput({
  value,
  onValueChange,
  onKeyDown,
  masked = amountsHidden(),
  ...props
}: Props) {
  const input = useRef<HTMLInputElement>(null),
    caret = useRef<number | null>(null);
  const displayed = formatMoneyInput(value);
  useLayoutEffect(() => {
    if (caret.current !== null && input.current) {
      input.current.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  }, [displayed]);
  function change(text: string, position: number, liveEdit = false) {
    const raw = liveEdit ? text.replace(/\./g, '') : parseMoneyInput(text),
      formatted = formatMoneyInput(raw);
    // Count digits/sign to keep the insertion point stable when separators appear.
    const meaningful = text.slice(0, position).replace(/[., \u00a0\u202f]/g, '').length;
    let index = 0,
      count = 0;
    while (index < formatted.length && count < meaningful) {
      if (!/[., \u00a0\u202f]/.test(formatted[index])) count++;
      index++;
    }
    caret.current = index;
    onValueChange(raw);
  }
  return (
    <input
      {...props}
      ref={input}
      type={masked ? 'password' : 'text'}
      inputMode="numeric"
      autoComplete="off"
      value={displayed}
      onChange={(e) => {
        const event = e.nativeEvent as InputEvent;
        const live =
          /^-?\d*$/.test(value) &&
          ((event.inputType === 'insertText' && /^\d+$/.test(event.data ?? '')) ||
            event.inputType?.startsWith('delete'));
        change(e.target.value, e.target.selectionStart ?? e.target.value.length, Boolean(live));
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
        const el = e.currentTarget,
          start = el.selectionStart ?? 0,
          end = el.selectionEnd ?? start;
        if (
          start !== end ||
          !['Backspace', 'Delete'].includes(e.key) ||
          !/^[-\d.]+$/.test(el.value)
        )
          return;
        const before = e.key === 'Backspace';
        const adjacent = before ? start - 1 : start;
        if (el.value[adjacent] !== '.') return;
        const digit = before ? adjacent - 1 : adjacent + 1;
        if (digit < 0 || digit >= el.value.length) return;
        e.preventDefault();
        const next = el.value.slice(0, digit) + el.value.slice(digit + 1);
        change(next, before ? digit : start, true);
      }}
    />
  );
}

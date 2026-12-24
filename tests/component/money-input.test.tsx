// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MoneyInput } from '../../src/components/MoneyInput';
import { formatMoneyInput, parseMoneyInput } from '../../src/shared/money-input';
afterEach(cleanup);
function Harness() {
  const [v, setV] = useState('');
  return (
    <>
      <label>
        Số tiền
        <MoneyInput value={v} onValueChange={setV} />
      </label>
      <output data-testid="raw">{v}</output>
    </>
  );
}
it.each([
  ['1234567', '1.234.567'],
  ['-1000000', '-1.000.000'],
  ['1000000000000', '1.000.000.000.000'],
  ['0', '0'],
  ['', ''],
  ['-', '-'],
])('REG-0063 input format %s → %s without numeric rounding', (raw, display) => {
  expect(formatMoneyInput(raw)).toBe(display);
  if (/^-?\d+$/.test(raw)) expect(parseMoneyInput(display)).toBe(raw);
});
it.each([
  ['1.234.567', '1234567'],
  ['1,234,567', '1234567'],
  ['1 234 567 ₫', '1234567'],
  ['-1.000.000 đ', '-1000000'],
  ['1.5', '1.5'],
  ['1,50', '1,50'],
  ['1e6', '1e6'],
  ['12.34.567', '12.34.567'],
])('REG-0063 parse grouped %s without silently accepting decimals', (input, raw) =>
  expect(parseMoneyInput(input)).toBe(raw),
);
it('REG-0063 typing across group boundaries preserves every digit and exact raw state', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByRole('textbox');
  await user.type(input, '123456789');
  expect(input).toHaveValue('123.456.789');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^123456789$/);
  await user.keyboard('{Backspace}');
  expect(input).toHaveValue('12.345.678');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^12345678$/);
  await user.clear(input);
  expect(input).toHaveValue('');
  expect(screen.getByTestId('raw')).toBeEmptyDOMElement();
});
it('REG-0063 deleting adjacent to grouping mark deletes a digit instead of trapping the cursor', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByRole('textbox') as HTMLInputElement;
  await user.type(input, '1234567');
  input.setSelectionRange(2, 2);
  await user.keyboard('{Backspace}');
  expect(input).toHaveValue('234.567');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^234567$/);
  input.setSelectionRange(3, 3);
  await user.keyboard('{Delete}');
  expect(input).toHaveValue('23.467');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^23467$/);
});
it('REG-0063 replace selection and paste grouped integer; decimal remains invalid', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByRole('textbox') as HTMLInputElement;
  await user.click(input);
  await user.paste('1.234.567 ₫');
  expect(input).toHaveValue('1.234.567');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^1234567$/);
  input.setSelectionRange(2, 5);
  await user.keyboard('9');
  expect(input).toHaveValue('19.567');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^19567$/);
  await user.clear(input);
  await user.paste('1.5');
  expect(input).toHaveValue('1.5');
  expect(screen.getByTestId('raw')).toHaveTextContent(/^1\.5$/);
});

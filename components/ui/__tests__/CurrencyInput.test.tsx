import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CurrencyInput, {
  formatCurrencyInputValue,
  sanitizeCurrencyString,
} from '../CurrencyInput';

afterEach(cleanup);

describe('CurrencyInput helpers', () => {
  it('sanitizes currency strings by stripping commas, currency symbols, spaces, and non-digits', () => {
    expect(sanitizeCurrencyString('10,950,000')).toBe('10950000');
    expect(sanitizeCurrencyString('฿3,500,000.50')).toBe('3500000.50');
    expect(sanitizeCurrencyString('  0050  ')).toBe('50');
    expect(sanitizeCurrencyString('0')).toBe('0');
    expect(sanitizeCurrencyString('0.75')).toBe('0.75');
    expect(sanitizeCurrencyString('.5')).toBe('0.5');
    expect(sanitizeCurrencyString('12.34.56')).toBe('12.3456');
    expect(sanitizeCurrencyString('abc')).toBe('');
    expect(sanitizeCurrencyString(null)).toBe('');
    expect(sanitizeCurrencyString(undefined)).toBe('');
  });

  it('respects allowDecimal=false by stripping decimal points', () => {
    expect(sanitizeCurrencyString('12,345.67', false)).toBe('1234567');
    expect(formatCurrencyInputValue('12345.67', false)).toBe('1,234,567');
  });

  it('respects allowNegative option for validation-enabled fields', () => {
    expect(sanitizeCurrencyString('-15000', true, false)).toBe('15000');
    expect(sanitizeCurrencyString('-15000', true, true)).toBe('-15000');
    expect(formatCurrencyInputValue('-15000', true, true)).toBe('-15,000');
    expect(formatCurrencyInputValue('-', true, true)).toBe('-');
  });

  it('formats numeric values with thousand separators while preserving decimal typing states', () => {
    expect(formatCurrencyInputValue(2592000)).toBe('2,592,000');
    expect(formatCurrencyInputValue('10950000')).toBe('10,950,000');
    expect(formatCurrencyInputValue('15263.16')).toBe('15,263.16');
    expect(formatCurrencyInputValue('2500.')).toBe('2,500.');
    expect(formatCurrencyInputValue('2500.0')).toBe('2,500.0');
    expect(formatCurrencyInputValue('0')).toBe('0');
    expect(formatCurrencyInputValue('')).toBe('');
  });
});

describe('CurrencyInput component', () => {
  it('renders formatted commas and emits clean numeric string via onValueChange', () => {
    const onChangeSpy = vi.fn();

    function Wrapper() {
      const [val, setVal] = useState('2592000');
      return (
        <CurrencyInput
          aria-label="ราคาขาย"
          value={val}
          onValueChange={(clean) => {
            onChangeSpy(clean);
            setVal(clean);
          }}
        />
      );
    }

    render(<Wrapper />);
    const input = screen.getByRole('textbox', { name: 'ราคาขาย' });
    expect(input).toHaveValue('2,592,000');

    fireEvent.change(input, { target: { value: '10950000' } });
    expect(onChangeSpy).toHaveBeenLastCalledWith('10950000');
    expect(input).toHaveValue('10,950,000');

    fireEvent.change(input, { target: { value: '฿15,263.16' } });
    expect(onChangeSpy).toHaveBeenLastCalledWith('15263.16');
    expect(input).toHaveValue('15,263.16');

    fireEvent.change(input, { target: { value: '2500.' } });
    expect(onChangeSpy).toHaveBeenLastCalledWith('2500.');
    expect(input).toHaveValue('2,500.');

    fireEvent.change(input, { target: { value: '' } });
    expect(onChangeSpy).toHaveBeenLastCalledWith('');
    expect(input).toHaveValue('');
  });
});

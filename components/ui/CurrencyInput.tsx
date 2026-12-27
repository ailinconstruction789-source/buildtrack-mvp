"use client";

import React, { useRef } from 'react';

/**
 * Strips currency symbols, commas, and invalid characters from a numeric string
 * while keeping digits and (optionally) a single decimal point.
 */
export function sanitizeCurrencyString(
  raw: string | number | null | undefined,
  allowDecimal: boolean = true,
  allowNegative: boolean = false
): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).replace(/[,\s฿]/g, '');
  if (!str) return '';

  const isNegative = allowNegative && str.startsWith('-');
  const unsigned = isNegative ? str.slice(1) : str;

  let result = '';
  let seenDot = false;
  for (let i = 0; i < unsigned.length; i++) {
    const ch = unsigned[i];
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (allowDecimal && ch === '.' && !seenDot) {
      seenDot = true;
      result += result.length === 0 ? '0.' : '.';
    }
  }

  if (!result) return isNegative ? '-' : '';

  // Remove redundant leading zeros on integer part (e.g. "0050" -> "50", keep "0" and "0.5")
  const dotIdx = result.indexOf('.');
  const intPart = dotIdx === -1 ? result : result.slice(0, dotIdx);
  const decPart = dotIdx === -1 ? '' : result.slice(dotIdx);
  const normalizedInt = intPart.replace(/^0+(?=\d)/, '');
  return `${isNegative ? '-' : ''}${normalizedInt}${decPart}`;
}

/**
 * Formats a numeric value or partial numeric input string with thousand separators (`,`)
 * while preserving trailing decimal points / zeros during typing.
 */
export function formatCurrencyInputValue(
  raw: string | number | null | undefined,
  allowDecimal: boolean = true,
  allowNegative: boolean = false
): string {
  const clean = sanitizeCurrencyString(raw, allowDecimal, allowNegative);
  if (!clean) return '';
  if (clean === '-') return '-';

  const isNegative = clean.startsWith('-');
  const unsigned = isNegative ? clean.slice(1) : clean;
  const dotIdx = unsigned.indexOf('.');
  const intPart = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
  const decPart = dotIdx === -1 ? '' : unsigned.slice(dotIdx);
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${isNegative ? '-' : ''}${formattedInt}${decPart}`;
}

export interface CurrencyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string | number | null | undefined;
  onValueChange: (cleanValue: string) => void;
  allowDecimal?: boolean;
  allowNegative?: boolean;
}

export default function CurrencyInput({
  value,
  onValueChange,
  allowDecimal = true,
  allowNegative = false,
  inputMode,
  autoComplete = 'off',
  ...rest
}: CurrencyInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formatted = formatCurrencyInputValue(value, allowDecimal, allowNegative);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const rawInput = el.value;
    const caretPos = el.selectionStart ?? rawInput.length;

    // Count significant numeric/decimal characters before the caret
    const significantBeforeCaret = sanitizeCurrencyString(
      rawInput.slice(0, caretPos),
      allowDecimal,
      allowNegative
    ).length;

    const cleanNext = sanitizeCurrencyString(rawInput, allowDecimal, allowNegative);
    const formattedNext = formatCurrencyInputValue(cleanNext, allowDecimal, allowNegative);
    onValueChange(cleanNext);

    // Restore caret position right after the same count of numeric characters
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        const node = inputRef.current;
        if (!node || document.activeElement !== node) return;
        let seen = 0;
        let targetPos = 0;
        while (targetPos < formattedNext.length && seen < significantBeforeCaret) {
          const ch = formattedNext[targetPos];
          if ((ch >= '0' && ch <= '9') || (allowDecimal && ch === '.') || (allowNegative && ch === '-')) {
            seen++;
          }
          targetPos++;
        }
        try {
          node.setSelectionRange(targetPos, targetPos);
        } catch {
          // Ignore selection errors on unsupported environments
        }
      });
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode={inputMode ?? (allowDecimal ? 'decimal' : 'numeric')}
      autoComplete={autoComplete}
      value={formatted}
      onChange={handleChange}
      {...rest}
    />
  );
}

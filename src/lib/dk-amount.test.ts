import { describe, expect, it } from 'vitest';
import { formatDkAmount, parseDkAmount } from './dk-amount';

describe('parseDkAmount', () => {
  it('reads a dot as thousands separator', () => {
    expect(parseDkAmount('57.629')).toBe(57629);
    expect(parseDkAmount('29.719')).toBe(29719);
    expect(parseDkAmount('1.234.567')).toBe(1234567);
  });
  it('reads a comma as decimal sign', () => {
    expect(parseDkAmount('57.629,50')).toBe(57629.5);
    expect(parseDkAmount('64802,99')).toBe(64802.99);
  });
  it('keeps plain numbers, negatives and short decimals', () => {
    expect(parseDkAmount('57629')).toBe(57629);
    expect(parseDkAmount('-120.000')).toBe(-120000);
    expect(parseDkAmount('12.5')).toBe(12.5);
    expect(parseDkAmount(' 25 000 kr. ')).toBe(25000);
  });
  it('returns null for empty or invalid text', () => {
    expect(parseDkAmount('')).toBeNull();
    expect(parseDkAmount('abc')).toBeNull();
  });
});

describe('formatDkAmount', () => {
  it('shows thousands separators and round-trips', () => {
    expect(formatDkAmount(57629)).toBe('57.629');
    expect(parseDkAmount(formatDkAmount(64802.99))).toBe(64802.99);
    expect(formatDkAmount(null)).toBe('');
  });
});

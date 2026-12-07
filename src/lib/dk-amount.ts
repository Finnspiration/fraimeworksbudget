/**
 * Danish amount parsing: "." groups thousands and "," marks decimals, so "57.629" is 57629
 * and "57.629,50" is 57629.5. A lone dot followed by one or two digits ("12.5") is still read
 * as a decimal, because nobody groups thousands that way.
 */
export function parseDkAmount(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw == null) return null;
  let s = raw.replace(/\s|kr\.?/gi, '').replace(/−/g, '-');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^-?\d*\.?\d+$/.test(s) && !/^-?\d+\.$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** "57.629" or "57.629,5"; at most two decimals and none for whole amounts. */
export function formatDkAmount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  return new Intl.NumberFormat('da-DK', { maximumFractionDigits: 2 }).format(value);
}

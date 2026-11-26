import type { CurrencyCode, OddsFormat } from '../types';

export function formatOdds(decimalOdds: number, format: OddsFormat): string {
  const safe = Math.max(1.01, decimalOdds);
  if (format === 'decimal') {
    return safe.toFixed(2);
  }
  if (format === 'american') {
    if (safe >= 2.0) {
      return `+${Math.round((safe - 1) * 100)}`;
    }
    return `-${Math.round(100 / (safe - 1))}`;
  }
  // Fractional approximation
  const profit = safe - 1;
  const denominators = [1, 2, 4, 5, 8, 10, 20];
  let bestNum = Math.round(profit * 10);
  let bestDen = 10;
  let minErr = Infinity;
  for (const d of denominators) {
    const n = Math.max(1, Math.round(profit * d));
    const err = Math.abs(n / d - profit);
    if (err < minErr) {
      minErr = err;
      bestNum = n;
      bestDen = d;
    }
  }
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(bestNum, bestDen);
  return `${bestNum / divisor}/${bestDen / divisor}`;
}

export function formatMoney(amount: number, currency: CurrencyCode = 'NGN'): string {
  const locale = currency === 'NGN' ? 'en-NG' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: currency === 'JPY' ? 0 : 2,
  }).format(amount);
}

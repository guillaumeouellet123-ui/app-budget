// Montants : toujours en cents entiers (12,34 $ = 1234). Jamais de nombres à virgule stockés.

const fmt2 = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD' });
const fmt0 = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0, minimumFractionDigits: 0 });

/** 123456 -> « 1 234,56 $ » */
export function money(cents: number): string {
  return fmt2.format(cents / 100);
}

/** 123456 -> « 1 235 $ » (arrondi à l'unité, pour les indicateurs) */
export function money0(cents: number): string {
  return fmt0.format(Math.round(cents / 100));
}

/** Avec signe explicite : +12,00 $ / -12,00 $ */
export function moneySigned(cents: number): string {
  return (cents > 0 ? '+' : '') + money(cents);
}

/**
 * Lit un montant saisi en français ou en anglais : « 1 234,56 », « 1234.5 », « 12 $ ».
 * Retourne des cents entiers, ou null si illisible.
 */
export function parseMoney(input: string): number | null {
  let s = input.trim().replace(/\s|\u00a0|\u202f|\$/g, '');
  if (!s) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  // Si virgule et point présents, le dernier est le séparateur décimal.
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  const decPos = Math.max(lastComma, lastDot);
  let intPart = s, decPart = '';
  if (decPos >= 0 && s.length - decPos - 1 <= 2) {
    intPart = s.slice(0, decPos);
    decPart = s.slice(decPos + 1);
  }
  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(decPart)) return null;
  if (!intPart && !decPart) return null;
  const cents = parseInt(intPart || '0', 10) * 100 + parseInt((decPart + '00').slice(0, 2), 10);
  return neg ? -cents : cents;
}

/** Cents -> texte éditable « 1234,56 » */
export function centsToInput(cents: number): string {
  const a = Math.abs(cents);
  return (cents < 0 ? '-' : '') + Math.floor(a / 100) + ',' + String(a % 100).padStart(2, '0');
}

/** Taux en % saisi (« 19,99 ») -> nombre (19.99) */
export function parsePercent(input: string): number | null {
  const s = input.trim().replace('%', '').replace(',', '.').replace(/\s/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 100 ? n : null;
}

export function pct(n: number, digits = 0): string {
  return n.toLocaleString('fr-CA', { maximumFractionDigits: digits, minimumFractionDigits: digits }) + ' %';
}

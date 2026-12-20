// Dates civiles « AAAA-MM-JJ » sans fuseau horaire : une dépense du 31 décembre reste au 31 décembre.

export type ISODate = string; // 'YYYY-MM-DD'
export type MonthKey = string; // 'YYYY-MM'

const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(y: number, m: number, d: number): ISODate {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parts(iso: ISODate): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

/** Date du jour selon l'horloge locale de l'appareil. */
export function today(): ISODate {
  const n = new Date();
  return toISO(n.getFullYear(), n.getMonth() + 1, n.getDate());
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function toUTC(iso: ISODate): number {
  const [y, m, d] = parts(iso);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms: number): ISODate {
  const dt = new Date(ms);
  return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(iso: ISODate, n: number): ISODate {
  return fromUTC(toUTC(iso) + n * 86400000);
}

/** Ajoute des mois en conservant le jour voulu, ramené au dernier jour du mois si nécessaire (31 -> 28/29/30). */
export function addMonths(iso: ISODate, n: number, preferredDay?: number): ISODate {
  const [y, m, d] = parts(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  const day = Math.min(preferredDay ?? d, daysInMonth(ny, nm));
  return toISO(ny, nm, day);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

export function monthKey(iso: ISODate): MonthKey {
  return iso.slice(0, 7);
}

export function monthStart(mk: MonthKey): ISODate {
  return mk + '-01';
}

export function monthEnd(mk: MonthKey): ISODate {
  const [y, m] = mk.split('-').map(Number);
  return toISO(y, m, daysInMonth(y, m));
}

export function addMonthKey(mk: MonthKey, n: number): MonthKey {
  return monthKey(addMonths(monthStart(mk), n));
}

const dtf = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-CA', { ...opts, timeZone: 'UTC' });
const fLong = dtf({ weekday: 'long', day: 'numeric', month: 'long' });
const fShort = dtf({ day: 'numeric', month: 'short' });
const fShortY = dtf({ day: 'numeric', month: 'short', year: 'numeric' });
const fMonth = dtf({ month: 'long', year: 'numeric' });
const fMonthShort = dtf({ month: 'short', year: 'numeric' });
const fWeekday = dtf({ weekday: 'long' });

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmtLong = (iso: ISODate) => cap(fLong.format(toUTC(iso)));
export const fmtShort = (iso: ISODate) => fShort.format(toUTC(iso));
export const fmtShortY = (iso: ISODate) => fShortY.format(toUTC(iso));
export const fmtMonth = (mk: MonthKey) => cap(fMonth.format(toUTC(monthStart(mk))));
export const fmtMonthShort = (mk: MonthKey) => fMonthShort.format(toUTC(monthStart(mk)));
export const fmtWeekday = (iso: ISODate) => fWeekday.format(toUTC(iso));

/** « aujourd'hui », « demain », « dans 4 jours », « il y a 2 jours » */
export function relDays(from: ISODate, to: ISODate): string {
  const n = diffDays(from, to);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return 'demain';
  if (n === -1) return 'hier';
  return n > 0 ? `dans ${n} jours` : `il y a ${-n} jours`;
}

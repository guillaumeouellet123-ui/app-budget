// Moteur de calcul : fonctions pures, sans accès à la base, entièrement testées.
import { addDays, addMonths, diffDays, monthEnd, monthKey, monthStart, type ISODate, type MonthKey } from './dates';
import { ACCOUNT_TYPES, type Account, type BudgetOverride, type Category, type Recurrence, type Transaction } from './types';

// ---------- Soldes ----------

/** Solde = solde d'ouverture + transactions à partir de la date d'ouverture (jusqu'à asOf inclus). */
export function balances(accounts: Account[], txs: Transaction[], asOf?: ISODate): Map<number, number> {
  const m = new Map<number, number>();
  const byId = new Map<number, Account>();
  for (const a of accounts) { m.set(a.id!, a.openingBalance); byId.set(a.id!, a); }
  for (const t of txs) {
    const a = byId.get(t.accountId);
    if (!a) continue;
    if (t.date < a.openingDate) continue;           // déjà inclus dans le solde d'ouverture
    if (asOf && t.date > asOf) continue;
    m.set(t.accountId, (m.get(t.accountId) ?? 0) + t.amount);
  }
  return m;
}

export function isLiability(a: Account) { return ACCOUNT_TYPES[a.type].liability; }

export function netWorth(accounts: Account[], bal: Map<number, number>) {
  let assets = 0, debts = 0;
  for (const a of accounts) {
    if (a.archived) continue;
    const b = bal.get(a.id!) ?? 0;
    if (b >= 0) assets += b; else debts += b;
  }
  return { assets, debts, net: assets + debts };
}

// ---------- Budget ----------

export function budgetFor(cat: Category, month: MonthKey, overrides: BudgetOverride[]): number {
  const o = overrides.find(b => b.month === month && b.categoryId === cat.id);
  return o ? o.amount : cat.budget;
}

/** Dépenses nettes par catégorie pour un mois (les remboursements réduisent la dépense). Transferts exclus. */
export function spentByCategory(txs: Transaction[], month: MonthKey): Map<number, number> {
  const m = new Map<number, number>();
  for (const t of txs) {
    if (t.kind !== 'expense' || t.categoryId == null || monthKey(t.date) !== month) continue;
    m.set(t.categoryId, (m.get(t.categoryId) ?? 0) - t.amount);
  }
  return m;
}

export function monthTotals(txs: Transaction[], month: MonthKey) {
  let income = 0, expense = 0;
  for (const t of txs) {
    if (monthKey(t.date) !== month) continue;
    if (t.kind === 'income') income += t.amount;
    else if (t.kind === 'expense') expense -= t.amount;
  }
  return { income, expense, savingsRate: income > 0 ? (income - expense) / income : null };
}

// ---------- Récurrences ----------

const FREQ_DAYS: Partial<Record<Recurrence['freq'], number>> = { weekly: 7, biweekly: 14 };
const FREQ_MONTHS: Partial<Record<Recurrence['freq'], number>> = { monthly: 1, bimonthly: 2, quarterly: 3, yearly: 12 };

/** Échéances d'une récurrence comprises entre from et to (inclus), en excluant les échéances sautées. */
export function occurrences(r: Recurrence, from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  if (!r.active) return out;
  const last = r.end && r.end < to ? r.end : to;
  const skip = new Set(r.skipped ?? []);
  const push = (d: ISODate) => { if (d >= from && d <= last && !skip.has(d)) out.push(d); };
  if (r.freq === 'once') { push(r.start); return out; }
  const days = FREQ_DAYS[r.freq];
  if (days) {
    let d = r.start;
    if (d < from) { const k = Math.floor(diffDays(d, from) / days); d = addDays(d, k * days); }
    for (; d <= last; d = addDays(d, days)) push(d);
    return out;
  }
  const months = FREQ_MONTHS[r.freq]!;
  const day = Number(r.start.slice(8, 10));
  for (let i = 0; ; i++) {
    const d = addMonths(r.start, i * months, day);
    if (d > last) break;
    push(d);
    if (i > 2400) break;
  }
  return out;
}

export function doneSet(txs: Transaction[]): Set<string> {
  const s = new Set<string>();
  for (const t of txs) if (t.recurrenceId != null && t.occurrence) s.add(`${t.recurrenceId}|${t.occurrence}`);
  return s;
}

/** Effets d'une échéance sur les comptes : [compte, montant signé]. */
export function effects(r: Recurrence): Array<[number, number]> {
  if (r.kind === 'expense') return [[r.accountId, -r.amount]];
  if (r.kind === 'income') return [[r.accountId, r.amount]];
  return [[r.accountId, -r.amount], [r.toAccountId!, r.amount]];
}

let tidCounter = 0;
export function newTransferId() { return `t${Date.now().toString(36)}${(tidCounter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

/** Transactions à créer pour régler une échéance. */
export function txFromOccurrence(r: Recurrence, occ: ISODate, date: ISODate = occ, amount = r.amount): Transaction[] {
  const base = { date, recurrenceId: r.id, occurrence: occ, payee: r.label, createdAt: Date.now() };
  if (r.kind === 'expense') return [{ ...base, kind: 'expense', amount: -amount, accountId: r.accountId, categoryId: r.categoryId }];
  if (r.kind === 'income') return [{ ...base, kind: 'income', amount, accountId: r.accountId, categoryId: r.categoryId }];
  const transferId = newTransferId();
  return [
    { ...base, kind: 'transfer', amount: -amount, accountId: r.accountId, transferId },
    { ...base, kind: 'transfer', amount, accountId: r.toAccountId!, transferId },
  ];
}

/** Échéances automatiques échues (jusqu'à aujourd'hui) qui n'ont pas encore été enregistrées. Limite : 120 jours en arrière. */
export function dueAutoPostings(recs: Recurrence[], txs: Transaction[], todayIso: ISODate): Transaction[] {
  const done = doneSet(txs);
  const out: Transaction[] = [];
  const from = addDays(todayIso, -120);
  for (const r of recs) {
    if (!r.auto || !r.active) continue;
    for (const occ of occurrences(r, from, todayIso)) {
      if (!done.has(`${r.id}|${occ}`)) out.push(...txFromOccurrence(r, occ));
    }
  }
  return out;
}

export interface ForecastItem {
  rec: Recurrence;
  date: ISODate;
  overdue: boolean;
  effects: Array<[number, number]>;
}

/** Échéances à venir (et en retard, non automatiques) jusqu'à today + days. */
export function forecast(recs: Recurrence[], txs: Transaction[], todayIso: ISODate, days: number): ForecastItem[] {
  const done = doneSet(txs);
  const to = addDays(todayIso, days);
  const from = addDays(todayIso, -60);
  const items: ForecastItem[] = [];
  for (const r of recs) {
    for (const d of occurrences(r, from, to)) {
      if (done.has(`${r.id}|${d}`)) continue;
      const overdue = d < todayIso;
      if (overdue && r.auto) continue; // les automatiques échues sont enregistrées à l'ouverture
      items.push({ rec: r, date: d, overdue, effects: effects(r) });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.rec.label.localeCompare(b.rec.label));
}

/** Solde projeté jour par jour d'un ensemble de comptes. Les échéances en retard sont appliquées aujourd'hui. */
export function projection(startBalance: number, accountIds: Set<number>, items: ForecastItem[], todayIso: ISODate, days: number): Array<{ date: ISODate; balance: number }> {
  const byDate = new Map<ISODate, number>();
  for (const it of items) {
    const d = it.date < todayIso ? todayIso : it.date;
    for (const [acc, amt] of it.effects) if (accountIds.has(acc)) byDate.set(d, (byDate.get(d) ?? 0) + amt);
  }
  const out: Array<{ date: ISODate; balance: number }> = [];
  let bal = startBalance;
  for (let i = 0; i <= days; i++) {
    const d = addDays(todayIso, i);
    bal += byDate.get(d) ?? 0;
    out.push({ date: d, balance: bal });
  }
  return out;
}

/** Prochaine paie non encore reçue, à partir d'aujourd'hui. */
export function nextPay(recs: Recurrence[], txs: Transaction[], todayIso: ISODate): ISODate | null {
  const done = doneSet(txs);
  let best: ISODate | null = null;
  for (const r of recs) {
    if (!r.isPay) continue;
    const occ = occurrences(r, todayIso, addDays(todayIso, 400)).find(d => !done.has(`${r.id}|${d}`));
    if (occ && (!best || occ < best)) best = occ;
  }
  return best;
}

/**
 * Disponible jusqu'à la prochaine paie =
 *   soldes des comptes courants
 * − soldes dus sur les cartes de crédit (si l'option est active)
 * + échéances prévues sur les comptes courants avant la paie (y compris celles en retard).
 * Quand les cartes sont déduites, les paiements de carte prévus ne sont pas recomptés.
 */
export function available(accounts: Account[], bal: Map<number, number>, items: ForecastItem[], payDate: ISODate | null, includeCards: boolean, todayIso: ISODate) {
  const spending = new Set(accounts.filter(a => a.spending && !a.archived).map(a => a.id!));
  const cards = new Set(accounts.filter(a => a.type === 'credit' && !a.archived).map(a => a.id!));
  let cash = 0;
  for (const id of spending) cash += bal.get(id) ?? 0;
  let cardsOwed = 0;
  if (includeCards) for (const id of cards) cardsOwed += Math.min(0, bal.get(id) ?? 0);
  let planned = 0;
  const limit = payDate ?? addDays(todayIso, 14);
  for (const it of items) {
    if (it.date >= limit) continue;
    const toCard = it.rec.kind === 'transfer' && cards.has(it.rec.toAccountId!);
    if (includeCards && toCard) continue;
    for (const [acc, amt] of it.effects) if (spending.has(acc)) planned += amt;
  }
  return { cash, cardsOwed, planned, available: cash + cardsOwed + planned };
}

/** Nombre de paies par mois sur une année (pour repérer les mois à 3 paies). */
export function paysPerMonth(recs: Recurrence[], fromMonth: MonthKey, months: number): Map<MonthKey, number> {
  const m = new Map<MonthKey, number>();
  const from = monthStart(fromMonth);
  const to = monthEnd(monthKey(addMonths(from, months - 1)));
  for (const r of recs) {
    if (!r.isPay) continue;
    for (const d of occurrences(r, from, to)) m.set(monthKey(d), (m.get(monthKey(d)) ?? 0) + 1);
  }
  return m;
}

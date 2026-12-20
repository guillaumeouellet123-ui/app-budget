import { useMemo } from 'preact/hooks';
import { addDays, monthKey, today, type ISODate } from '../lib/dates';
import { available, balances, forecast, nextPay, netWorth, spentByCategory, budgetFor, isLiability } from '../lib/engine';
import { payoff } from '../lib/debt';
import type { Account, Category } from '../lib/types';
import type { Data } from './kit';

export function useComputed(d: Data, horizon = 90) {
  return useMemo(() => {
    const t = today();
    const active = d.accounts.filter(a => !a.archived);
    const bal = balances(d.accounts, d.txs);
    const items = forecast(d.recs, d.txs, t, horizon);
    const pay = nextPay(d.recs, d.txs, t);
    const avail = available(d.accounts, bal, items, pay, d.settings.includeCardsInAvailable, t);
    const nw = netWorth(d.accounts, bal);
    const month = monthKey(t);
    const spent = spentByCategory(d.txs, month);
    const accById = new Map(d.accounts.map(a => [a.id!, a]));
    const catById = new Map(d.categories.map(c => [c.id!, c]));
    const debts = active.filter(a => isLiability(a));
    return { t, active, bal, items, pay, avail, nw, month, spent, accById, catById, debts };
  }, [d, horizon]);
}

export type Computed = ReturnType<typeof useComputed>;

export function catStatus(c: Category, month: string, d: Data, spent: Map<number, number>) {
  const b = budgetFor(c, month, d.budgets);
  const s = spent.get(c.id!) ?? 0;
  return { budget: b, spent: s, rest: b - s, ratio: b > 0 ? s / b : s > 0 ? 1 : 0 };
}

export function debtProjection(a: Account, balance: number, t: ISODate = today()) {
  if (!a.debt) return null;
  const owed = Math.max(0, -balance);
  return payoff(owed, a.debt, nextDue(a, t));
}

/** Prochaine échéance d'une dette (jour du mois), à défaut dans un mois. */
export function nextDue(a: Account, t: ISODate): ISODate {
  const day = a.debt?.dueDay;
  if (!day) return addDays(t, 30);
  const [y, m] = t.split('-').map(Number);
  const dim = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  let cand = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, dim(y, m))).padStart(2, '0')}`;
  if (cand < t) {
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    cand = `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, dim(ny, nm))).padStart(2, '0')}`;
  }
  return cand;
}

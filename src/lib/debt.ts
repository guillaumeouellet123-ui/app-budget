// Calculs de dettes : intérêts, date de libération, plan de remboursement accéléré.
import { addMonths, addDays, type ISODate } from './dates';
import type { DebtInfo } from './types';

export const PERIODS = { monthly: 12, biweekly: 26, weekly: 52 } as const;

/** Taux annuel effectif selon la capitalisation (mensuelle, ou semestrielle pour une hypothèque canadienne). */
export function effectiveAnnual(d: Pick<DebtInfo, 'rate' | 'compounding'>): number {
  const r = d.rate / 100;
  return d.compounding === 'semiannual' ? Math.pow(1 + r / 2, 2) - 1 : Math.pow(1 + r / 12, 12) - 1;
}

/** Taux par période de paiement (12 ou 26 périodes par an), équivalent au taux effectif. */
export function periodicRate(d: Pick<DebtInfo, 'rate' | 'compounding'>, periodsPerYear: number): number {
  return Math.pow(1 + effectiveAnnual(d), 1 / periodsPerYear) - 1;
}

export interface PayoffResult {
  payable: boolean;      // false si le paiement ne couvre pas les intérêts
  periods: number;
  interest: number;      // intérêts totaux restants, cents
  endDate: ISODate | null;
}

/**
 * Remboursement d'une dette au paiement prévu.
 * balance : montant dû en cents (positif). Intérêts arrondis au cent à chaque période.
 */
export function payoff(balance: number, d: DebtInfo, startDate: ISODate, extraPerPeriod = 0): PayoffResult {
  if (balance <= 0) return { payable: true, periods: 0, interest: 0, endDate: startDate };
  const n = PERIODS[d.paymentFreq];
  const i = periodicRate(d, n);
  const pay = d.minPayment + extraPerPeriod;
  let bal = balance, interest = 0, k = 0;
  while (bal > 0 && k < 1200) {
    const int = Math.round(bal * i);
    if (pay <= int) return { payable: false, periods: Infinity, interest: Infinity, endDate: null };
    interest += int;
    bal = bal + int - pay;
    k++;
  }
  if (bal > 0) return { payable: false, periods: Infinity, interest: Infinity, endDate: null };
  const endDate = d.paymentFreq === 'monthly' ? addMonths(startDate, k) : addDays(startDate, (d.paymentFreq === 'weekly' ? 7 : 14) * k);
  return { payable: true, periods: k, interest, endDate };
}

/** Intérêts du mois en cours sur le solde actuel (indication). */
export function monthlyInterest(balance: number, d: DebtInfo): number {
  return Math.round(Math.max(0, balance) * periodicRate(d, 12));
}

export interface PlanDebt { id: number; name: string; balance: number; debt: DebtInfo }
export interface PlanResult {
  months: number;               // mois avant d'être libéré de toutes les dettes du plan
  interest: number;             // intérêts totaux, cents
  payable: boolean;
  order: number[];              // ordre de remboursement (ids)
  payoffMonth: Map<number, number>; // id -> mois (1 = ce mois-ci)
}

/** Paiement minimum ramené à un montant mensuel (26 paies / 12 mois pour une fréquence aux deux semaines). */
export function monthlyMin(d: DebtInfo): number {
  return Math.round(d.minPayment * PERIODS[d.paymentFreq] / 12);
}

/**
 * Simulation mensuelle d'un plan de remboursement.
 * Chaque mois : intérêts, puis paiements minimums, puis le montant supplémentaire et les minimums
 * libérés par les dettes remboursées vont à la dette cible (avalanche : taux le plus élevé; boule de neige : plus petit solde).
 * Avec rollover = false et extra = 0, on obtient le scénario « minimums seulement ».
 */
export function simulatePlan(debts: PlanDebt[], extra: number, strategy: 'avalanche' | 'snowball', rollover = true): PlanResult {
  const st = debts.filter(x => x.balance > 0).map(x => ({ ...x, bal: x.balance, min: monthlyMin(x.debt), i: periodicRate(x.debt, 12), ear: effectiveAnnual(x.debt) }));
  const payoffMonth = new Map<number, number>();
  const order: number[] = [];
  let interest = 0, month = 0;
  const budget = st.reduce((s, x) => s + x.min, 0) + extra;
  while (st.some(x => x.bal > 0) && month < 1200) {
    month++;
    for (const x of st) if (x.bal > 0) { const int = Math.round(x.bal * x.i); x.bal += int; interest += int; }
    let pool = rollover ? budget : extra;
    for (const x of st) if (x.bal > 0) { const p = Math.min(x.min, x.bal); x.bal -= p; pool -= p; }
    if (!rollover) pool = extra;
    const targets = st.filter(x => x.bal > 0).sort((a, b) => strategy === 'avalanche' ? (b.ear - a.ear || a.bal - b.bal) : (a.bal - b.bal || b.ear - a.ear));
    for (const x of targets) { if (pool <= 0) break; const p = Math.min(pool, x.bal); x.bal -= p; pool -= p; }
    for (const x of st) if (x.bal <= 0 && !payoffMonth.has(x.id)) { payoffMonth.set(x.id, month); order.push(x.id); }
    // Dette qui grossit malgré tout : plan impossible
    if (month > 600 && st.some(x => x.bal > x.balance)) return { months: Infinity, interest: Infinity, payable: false, order, payoffMonth };
  }
  const payable = !st.some(x => x.bal > 0);
  return { months: payable ? month : Infinity, interest: payable ? interest : Infinity, payable, order, payoffMonth };
}

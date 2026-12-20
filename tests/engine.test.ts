import { describe, expect, it } from 'vitest';
import { parseMoney, money, centsToInput, parsePercent } from '../src/lib/money';
import { addMonths, addDays, diffDays, monthEnd } from '../src/lib/dates';
import { available, balances, budgetFor, dueAutoPostings, forecast, monthTotals, netWorth, nextPay, occurrences, paysPerMonth, projection, spentByCategory, txFromOccurrence } from '../src/lib/engine';
import { effectiveAnnual, payoff, periodicRate, simulatePlan, monthlyMin, debtIndicators } from '../src/lib/debt';
import { encrypt, decrypt, buildSummary } from '../src/lib/backup';
import { transactionsCSV } from '../src/lib/csv';
import type { Account, Category, DebtInfo, Recurrence, Transaction } from '../src/lib/types';

const T = (o: Partial<Transaction>): Transaction => ({ date: '2026-12-01', amount: 0, kind: 'expense', accountId: 1, createdAt: 0, ...o });
const R = (o: Partial<Recurrence>): Recurrence => ({ id: 1, label: 'x', kind: 'expense', amount: 1000, accountId: 1, freq: 'monthly', start: '2026-12-01', auto: false, active: true, ...o });

describe('montants', () => {
  it('lit les formats français et anglais', () => {
    expect(parseMoney('1 234,56')).toBe(123456);
    expect(parseMoney('1234.5')).toBe(123450);
    expect(parseMoney('12 $')).toBe(1200);
    expect(parseMoney('1.234')).toBe(123400);
    expect(parseMoney('0,07')).toBe(7);
    expect(parseMoney('-5,25')).toBe(-525);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
  it('formate en fr-CA', () => {
    expect(money(123456).replace(/\s/g, ' ')).toBe('1 234,56 $');
    expect(centsToInput(-705)).toBe('-7,05');
    expect(parsePercent('19,99')).toBe(19.99);
  });
});

describe('dates', () => {
  it('ramène le 31 au dernier jour du mois', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-01-31', 2, 31)).toBe('2027-03-31');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
  it('compte les jours sans erreur de fuseau ni d’heure avancée', () => {
    expect(diffDays('2027-03-13', '2027-03-15')).toBe(2);
    expect(addDays('2027-11-06', 1)).toBe('2027-11-07');
    expect(monthEnd('2027-02')).toBe('2027-02-28');
  });
});

describe('récurrences', () => {
  it('paie aux deux semaines : 26 paies par an, avril et septembre 2027 à 3 paies', () => {
    const pay = R({ kind: 'income', freq: 'biweekly', start: '2026-12-24', isPay: true });
    expect(occurrences(pay, '2027-01-01', '2027-12-31')).toHaveLength(26);
    const per = paysPerMonth([pay], '2027-01', 12);
    expect([...per].filter(([, n]) => n === 3).map(([m]) => m)).toEqual(['2027-04', '2027-09']);
  });
  it('mensuelle au 31 : respecte la fin de mois', () => {
    const r = R({ start: '2027-01-31' });
    expect(occurrences(r, '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });
  it('aux deux mois (Hydro-Québec)', () => {
    expect(occurrences(R({ freq: 'bimonthly', start: '2027-01-12' }), '2027-01-01', '2027-07-31')).toEqual(['2027-01-12', '2027-03-12', '2027-05-12', '2027-07-12']);
  });
  it('exclut les échéances sautées et la date de fin', () => {
    const r = R({ start: '2027-01-05', skipped: ['2027-02-05'], end: '2027-03-31' });
    expect(occurrences(r, '2027-01-01', '2027-12-31')).toEqual(['2027-01-05', '2027-03-05']);
  });
  it('enregistre les échéances automatiques échues, une seule fois', () => {
    const r = R({ id: 7, kind: 'income', auto: true, freq: 'biweekly', start: '2026-12-10', amount: 300000 });
    const todo = dueAutoPostings([r], [], '2026-12-24');
    expect(todo.map(t => t.date)).toEqual(['2026-12-10', '2026-12-24']);
    expect(dueAutoPostings([r], todo, '2026-12-24')).toHaveLength(0);
  });
  it('un transfert crée deux lignes liées de signes opposés', () => {
    const r = R({ kind: 'transfer', toAccountId: 2, amount: 50000 });
    const [a, b] = txFromOccurrence(r, '2026-12-01');
    expect(a.amount + b.amount).toBe(0);
    expect(a.transferId).toBe(b.transferId);
    expect(a.kind).toBe('transfer');
  });
});

const accounts: Account[] = [
  { id: 1, name: 'Chèques', type: 'cheques', openingBalance: 200000, openingDate: '2026-12-01', spending: true, order: 0 },
  { id: 2, name: 'Visa', type: 'credit', openingBalance: -50000, openingDate: '2026-12-01', spending: false, order: 1 },
  { id: 3, name: 'CELI', type: 'celi', openingBalance: 1000000, openingDate: '2026-12-01', spending: false, order: 2 },
];

describe('soldes, budget et valeur nette', () => {
  const txs: Transaction[] = [
    T({ id: 1, accountId: 2, amount: -8000, categoryId: 10, date: '2026-12-05' }),      // épicerie sur Visa
    T({ id: 2, accountId: 1, amount: -30000, kind: 'transfer', transferId: 'a', date: '2026-12-06' }), // paiement Visa
    T({ id: 3, accountId: 2, amount: 30000, kind: 'transfer', transferId: 'a', date: '2026-12-06' }),
    T({ id: 4, accountId: 1, amount: 300000, kind: 'income', categoryId: 1, date: '2026-12-10' }),
    T({ id: 5, accountId: 2, amount: 2000, categoryId: 10, date: '2026-12-11' }),        // remboursement
    T({ id: 6, accountId: 1, amount: -999, categoryId: 10, date: '2026-11-30' }),        // avant ouverture : ignoré
  ];
  it('calcule les soldes à partir de l’ouverture', () => {
    const b = balances(accounts, txs);
    expect(b.get(1)).toBe(200000 - 30000 + 300000);
    expect(b.get(2)).toBe(-50000 - 8000 + 30000 + 2000);
  });
  it('les transferts ne sont pas des dépenses; les remboursements réduisent la dépense', () => {
    expect(spentByCategory(txs, '2026-12').get(10)).toBe(6000);
    const mt = monthTotals(txs, '2026-12');
    expect(mt.expense).toBe(6000 + 999 * 0);
    expect(mt.income).toBe(300000);
  });
  it('valeur nette = actifs + passifs', () => {
    const nw = netWorth(accounts, balances(accounts, txs));
    expect(nw.net).toBe(470000 - 26000 + 1000000);
  });
  it('budget du mois : valeur par défaut ou ajustement', () => {
    const c: Category = { id: 10, name: 'Épicerie', icon: '', kind: 'variable', budget: 60000, order: 0 };
    expect(budgetFor(c, '2026-12', [])).toBe(60000);
    expect(budgetFor(c, '2026-12', [{ month: '2026-12', categoryId: 10, amount: 70000 }])).toBe(70000);
  });
});

describe('prévisions et disponible', () => {
  const pay = R({ id: 1, label: 'Paie', kind: 'income', freq: 'biweekly', start: '2026-12-24', amount: 300000, isPay: true, auto: true });
  const hydro = R({ id: 2, label: 'Hydro', amount: 14500, start: '2026-12-22', freq: 'once' });
  const visaPay = R({ id: 3, label: 'Paiement Visa', kind: 'transfer', toAccountId: 2, amount: 50000, start: '2026-12-21' });
  const late = R({ id: 4, label: 'Retard', amount: 1000, start: '2026-12-15', freq: 'once' });
  const recs = [pay, hydro, visaPay, late];
  it('prochaine paie', () => {
    expect(nextPay(recs, [], '2026-12-20')).toBe('2026-12-24');
    const got = txFromOccurrence(pay, '2026-12-24');
    expect(nextPay(recs, got, '2026-12-24')).toBe('2027-01-07');
  });
  it('disponible jusqu’à la paie, sans double compter la carte', () => {
    const bal = new Map([[1, 200000], [2, -50000], [3, 0]]);
    const items = forecast(recs, [], '2026-12-20', 90);
    expect(items.find(i => i.rec.id === 4)?.overdue).toBe(true);
    const withCards = available(accounts, bal, items, '2026-12-24', true, '2026-12-20');
    expect(withCards.available).toBe(200000 - 50000 - 14500 - 1000);
    const noCards = available(accounts, bal, items, '2026-12-24', false, '2026-12-20');
    expect(noCards.available).toBe(200000 - 14500 - 1000 - 50000);
  });
  it('projection jour par jour', () => {
    const items = forecast(recs, [], '2026-12-20', 10);
    const p = projection(100000, new Set([1]), items, '2026-12-20', 10);
    expect(p[0].balance).toBe(100000 - 1000);                 // retard appliqué aujourd'hui
    expect(p[4].balance).toBe(100000 - 1000 - 50000 - 14500 + 300000); // 24 déc.
  });
});

describe('dettes', () => {
  const card: DebtInfo = { rate: 19.99, compounding: 'monthly', minPayment: 30000, paymentFreq: 'monthly', inPlan: true };
  it('taux effectif : hypothèque canadienne capitalisée semestriellement', () => {
    expect(effectiveAnnual({ rate: 5, compounding: 'semiannual' })).toBeCloseTo(0.050625, 6);
    expect(periodicRate({ rate: 12, compounding: 'monthly' }, 12)).toBeCloseTo(0.01, 10);
  });
  it('carte de 10 000 $ à 19,99 % payée 300 $/mois : 50 paiements', () => {
    const r = payoff(1000000, card, '2027-01-01');
    expect(r.payable).toBe(true);
    expect(r.periods).toBe(50);
    expect(r.interest).toBeGreaterThan(460000);
    expect(r.interest).toBeLessThan(480000);
  });
  it('hypothèque 300 000 $ à 5 % (semestriel), 1 744,82 $/mois : 25 ans pile', () => {
    // Paiement théorique : 1 744,815 $; arrondi au cent supérieur pour solder en 300 mois.
    const h: DebtInfo = { rate: 5, compounding: 'semiannual', minPayment: 174482, paymentFreq: 'monthly', inPlan: false };
    const r = payoff(30000000, h, '2027-01-01');
    expect(r.periods).toBe(300);
  });
  it('paiement inférieur aux intérêts : jamais remboursée', () => {
    expect(payoff(1000000, { ...card, minPayment: 15000 }, '2027-01-01').payable).toBe(false);
  });
  it('plan : avalanche ≤ boule de neige en intérêts; un extra réduit la durée', () => {
    const debts = [
      { id: 1, name: 'Visa', balance: 500000, debt: card },
      { id: 2, name: 'Auto', balance: 1500000, debt: { ...card, rate: 6.99, minPayment: 35000 } },
      { id: 3, name: 'Marge', balance: 300000, debt: { ...card, rate: 9.5, minPayment: 10000 } },
    ];
    const base = simulatePlan(debts, 0, 'avalanche', false);
    const ava = simulatePlan(debts, 20000, 'avalanche');
    const snow = simulatePlan(debts, 20000, 'snowball');
    expect(ava.payable && snow.payable && base.payable).toBe(true);
    expect(ava.interest).toBeLessThanOrEqual(snow.interest);
    expect(ava.months).toBeLessThan(base.months);
    expect(ava.interest).toBeLessThan(base.interest);
    expect(ava.order[0]).toBe(1);   // Visa (taux le plus élevé) d'abord
    expect(snow.order[0]).toBe(3);  // Marge (plus petit solde) d'abord
  });
  it('minimum aux deux semaines ramené au mois', () => {
    expect(monthlyMin({ ...card, minPayment: 12000, paymentFreq: 'biweekly' })).toBe(26000);
  });
});

describe('sauvegarde chiffrée et CSV', () => {
  it('chiffre et déchiffre; refuse une mauvaise phrase de passe', async () => {
    const enc = await encrypt('{"a":1}', 'phrase secrète');
    expect(JSON.stringify(enc)).not.toContain('{"a":1}');
    expect(await decrypt(enc, 'phrase secrète')).toBe('{"a":1}');
    await expect(decrypt(enc, 'mauvaise')).rejects.toThrow(/incorrecte/);
  });
  it('CSV pour Excel : point-virgule et virgule décimale', () => {
    const csv = transactionsCSV([T({ id: 1, amount: -1234, payee: 'IGA; Beloeil', categoryId: 10 })], accounts, [{ id: 10, name: 'Épicerie', icon: '', kind: 'variable', budget: 0, order: 0 }]);
    expect(csv).toContain('2026-12-01;Dépense;Chèques;Épicerie;"IGA; Beloeil";-12,34;');
  });
});

describe('indicateurs de dettes', () => {
  const LIAB = new Set(['credit', 'marge', 'pret', 'hypotheque', 'autre_dette']);
  const accs: Account[] = [
    { id: 1, name: 'Chèques', type: 'cheques', openingBalance: 100000, openingDate: '2026-11-15', spending: true, order: 0 },
    { id: 2, name: 'Marge', type: 'marge', openingBalance: -2000000, openingDate: '2026-11-15', spending: false, order: 1, debt: { rate: 5.2, compounding: 'monthly', minPayment: 10000, paymentFreq: 'monthly', inPlan: true, creditLimit: 3000000 } },
    { id: 3, name: 'Visa', type: 'credit', openingBalance: -400000, openingDate: '2026-11-15', spending: false, order: 2, debt: { rate: 20.9, compounding: 'monthly', minPayment: 20000, paymentFreq: 'monthly', inPlan: true, creditLimit: 750000 } },
  ];
  const txs: Transaction[] = [
    T({ accountId: 2, amount: -50000, kind: 'transfer', transferId: 'a', date: '2026-11-20' }), // retrait marge (nov.)
    T({ accountId: 1, amount: 50000, kind: 'transfer', transferId: 'a', date: '2026-11-20' }),
    T({ accountId: 2, amount: 100000, kind: 'transfer', transferId: 'b', date: '2026-12-05' }), // remboursement marge (déc.)
    T({ accountId: 3, amount: 80000, kind: 'transfer', transferId: 'c', date: '2026-12-06' }),  // paiement Visa
    T({ accountId: 3, amount: -30000, kind: 'expense', date: '2026-12-07' }),                   // achat Visa
    T({ accountId: 2, amount: -20000, kind: 'transfer', transferId: 'd', date: '2026-12-10' }), // retrait marge (déc.)
  ];
  const ind = debtIndicators(accs, txs, '2026-12-20', LIAB);
  it('variation du mois et progression', () => {
    expect(ind.owedMonthStart).toBe(2000000 + 50000 + 400000);
    expect(ind.owed).toBe(2000000 + 50000 - 100000 + 20000 + 400000 - 80000 + 30000);
    expect(ind.monthChange).toBe(-100000 + 20000 - 80000 + 30000);
    expect(ind.startOwed).toBe(2400000);
    expect(ind.progress).toBeCloseTo((2400000 - ind.owed) / 2400000, 10);
  });
  it('remboursé vs réemprunté ce mois, jours sans retrait', () => {
    expect(ind.repaidMonth).toBe(180000);
    expect(ind.drawnMonth).toBe(20000);
    expect(ind.lastDraw).toBe('2026-12-10');
    expect(ind.daysSinceDraw).toBe(10);
  });
  it('coût des intérêts par jour et utilisation du crédit', () => {
    const expected = (1970000 * 0.052 + 350000 * 0.209) / 365;
    expect(ind.interestPerDay).toBe(Math.round(expected));
    expect(ind.utilization).toBeCloseTo((1970000 + 350000) / 3750000, 10);
  });
});

describe('export pour analyse', () => {
  it('résume 12 mois, la valeur nette et les dettes', () => {
    const payload: any = { app: 'app-budget', schema: 1, exportedAt: '2026-12-20T00:00:00Z', data: {
      accounts, categories: [{ id: 10, name: 'Épicerie', icon: '', kind: 'variable', budget: 50000, order: 0 }],
      transactions: [T({ id: 1, accountId: 2, amount: -8000, categoryId: 10, date: '2026-12-05' })],
      recurrences: [], budgets: [], settings: [], log: [] } };
    const s = buildSummary(payload, '2026-12-20');
    expect(s.months).toHaveLength(12);
    expect(s.months[11].month).toBe('2026-12');
    expect(s.months[11].categories[0]).toMatchObject({ name: 'Épicerie', spent: 8000, budget: 50000 });
    expect(s.netWorth.net).toBe(200000 - 58000 + 1000000);
    expect(s.debts.owed).toBe(58000);
  });
});

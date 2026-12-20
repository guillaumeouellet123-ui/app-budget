// Opérations sur les données (écritures). Toute écriture passe par ici.
import { db, logAction, getSettings, saveSettings } from './db';
import { today, type ISODate } from './dates';
import { dueAutoPostings, newTransferId, txFromOccurrence } from './engine';
import type { Category, Recurrence, Transaction } from './types';

export const DEFAULT_CATEGORIES: Array<Omit<Category, 'id' | 'order'>> = [
  { name: 'Salaire', icon: '💼', kind: 'income', budget: 0 },
  { name: 'Autres revenus', icon: '💵', kind: 'income', budget: 0 },
  { name: 'Logement', icon: '🏠', kind: 'fixed', budget: 0 },
  { name: 'Hydro-Québec', icon: '⚡', kind: 'fixed', budget: 0 },
  { name: 'Télécoms', icon: '📱', kind: 'fixed', budget: 0 },
  { name: 'Assurances', icon: '🛡️', kind: 'fixed', budget: 0 },
  { name: 'Abonnements', icon: '📺', kind: 'fixed', budget: 0 },
  { name: 'Taxes municipales et scolaires', icon: '🏛️', kind: 'fixed', budget: 0 },
  { name: 'Intérêts et frais bancaires', icon: '🏦', kind: 'fixed', budget: 0 },
  { name: 'Épicerie', icon: '🛒', kind: 'variable', budget: 0 },
  { name: 'Restaurants', icon: '🍽️', kind: 'variable', budget: 0 },
  { name: 'Transport', icon: '🚗', kind: 'variable', budget: 0 },
  { name: 'Santé', icon: '💊', kind: 'variable', budget: 0 },
  { name: 'Soins personnels', icon: '✂️', kind: 'variable', budget: 0 },
  { name: 'Vêtements', icon: '👕', kind: 'variable', budget: 0 },
  { name: 'Maison et entretien', icon: '🛠️', kind: 'variable', budget: 0 },
  { name: 'Loisirs', icon: '🎟️', kind: 'variable', budget: 0 },
  { name: 'Entraînement', icon: '🏋️', kind: 'variable', budget: 0 },
  { name: 'Cadeaux et dons', icon: '🎁', kind: 'variable', budget: 0 },
  { name: 'Voyages', icon: '✈️', kind: 'exceptional', budget: 0 },
  { name: 'Achats importants', icon: '📦', kind: 'exceptional', budget: 0 },
  { name: 'Divers', icon: '🧾', kind: 'variable', budget: 0 },
];

export async function seedCategories() {
  if (await db.categories.count()) return;
  await db.categories.bulkAdd(DEFAULT_CATEGORIES.map((c, i) => ({ ...c, order: i })));
}

export interface TxInput {
  kind: 'expense' | 'income' | 'transfer';
  amount: number;            // cents, positif
  date: ISODate;
  accountId: number;
  toAccountId?: number;
  categoryId?: number;
  payee?: string;
  note?: string;
  recurrenceId?: number;
  occurrence?: ISODate;
}

export async function addTx(i: TxInput): Promise<void> {
  if (!(i.amount > 0)) throw new Error('Le montant doit être supérieur à zéro.');
  const base = { date: i.date, payee: i.payee?.trim() || undefined, note: i.note?.trim() || undefined, recurrenceId: i.recurrenceId, occurrence: i.occurrence, createdAt: Date.now() };
  if (i.kind === 'transfer') {
    if (!i.toAccountId || i.toAccountId === i.accountId) throw new Error('Choisis deux comptes différents pour un transfert.');
    const transferId = newTransferId();
    await db.transactions.bulkAdd([
      { ...base, kind: 'transfer', amount: -i.amount, accountId: i.accountId, transferId },
      { ...base, kind: 'transfer', amount: i.amount, accountId: i.toAccountId, transferId },
    ]);
  } else {
    await db.transactions.add({ ...base, kind: i.kind, amount: i.kind === 'expense' ? -i.amount : i.amount, accountId: i.accountId, categoryId: i.categoryId });
  }
}

/** Les deux lignes d'un transfert, ou la transaction seule. */
export async function txGroup(t: Transaction): Promise<Transaction[]> {
  if (t.transferId) return db.transactions.where('transferId').equals(t.transferId).toArray();
  return [t];
}

export async function deleteTx(t: Transaction): Promise<Transaction[]> {
  const group = await txGroup(t);
  await db.transactions.bulkDelete(group.map(g => g.id!));
  return group;
}

/** Annulation d'une suppression : remet les lignes telles quelles. */
export async function restoreTxs(rows: Transaction[]) {
  await db.transactions.bulkPut(rows);
}

/** Modification : on remplace le groupe en conservant le lien de récurrence. */
export async function updateTx(old: Transaction, i: TxInput) {
  await db.transaction('rw', db.transactions, async () => {
    const group = await txGroup(old);
    await db.transactions.bulkDelete(group.map(g => g.id!));
    await addTx({ ...i, recurrenceId: old.recurrenceId, occurrence: old.occurrence });
  });
}

/** Mise à jour de la valeur d'un compte (placement, immeuble, ou correction de solde) : ajustement, jamais une dépense. */
export async function adjustBalance(accountId: number, currentBalance: number, newBalance: number, date: ISODate = today()) {
  const diff = newBalance - currentBalance;
  if (diff === 0) return;
  await db.transactions.add({ date, amount: diff, kind: 'adjust', accountId, payee: 'Mise à jour du solde', createdAt: Date.now() });
}

export async function markOccurrencePaid(r: Recurrence, occ: ISODate, amount = r.amount, date: ISODate = today()) {
  await db.transactions.bulkAdd(txFromOccurrence(r, occ, date, amount));
}

export async function skipOccurrence(r: Recurrence, occ: ISODate) {
  await db.recurrences.update(r.id!, { skipped: [...(r.skipped ?? []), occ] });
}

/** À l'ouverture : enregistre les échéances automatiques échues (paie, prélèvements). */
export async function runAutoPostings(): Promise<number> {
  return db.transaction('rw', db.transactions, db.recurrences, async () => {
    const [recs, txs] = await Promise.all([db.recurrences.toArray(), db.transactions.where('recurrenceId').above(0).toArray()]);
    const todo = dueAutoPostings(recs, txs, today());
    if (todo.length) await db.transactions.bulkAdd(todo);
    return todo.length;
  }).then(async n => { if (n) await logAction('Échéances automatiques enregistrées', String(n)); return n; });
}

export async function ensureSettings() {
  const s = await getSettings();
  await saveSettings(s);
  return s;
}

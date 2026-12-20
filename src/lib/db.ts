import Dexie, { type Table } from 'dexie';
import type { Account, BudgetOverride, Category, LogEntry, Recurrence, Settings, Transaction } from './types';
import { DEFAULT_SETTINGS } from './types';

export class BudgetDB extends Dexie {
  accounts!: Table<Account, number>;
  categories!: Table<Category, number>;
  transactions!: Table<Transaction, number>;
  recurrences!: Table<Recurrence, number>;
  budgets!: Table<BudgetOverride, number>;
  settings!: Table<Settings, string>;
  log!: Table<LogEntry, number>;

  constructor(name = 'app-budget') {
    super(name);
    // Version 1 du schéma. Toute modification future passe par une nouvelle version + migration testée.
    this.version(1).stores({
      accounts: '++id, type, archived, order',
      categories: '++id, kind, parentId, order',
      transactions: '++id, date, accountId, categoryId, kind, transferId, recurrenceId, [recurrenceId+occurrence]',
      recurrences: '++id, active, isPay',
      budgets: '++id, &[month+categoryId], month',
      settings: 'key',
      log: '++id, at',
    });
  }
}

export const TABLES = ['accounts', 'categories', 'transactions', 'recurrences', 'budgets', 'settings', 'log'] as const;
export type TableName = typeof TABLES[number];

export let db = new BudgetDB();

/** Pour les tests : base isolée. */
export function useDatabase(d: BudgetDB) { db = d; }

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('main');
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>) {
  const cur = await getSettings();
  await db.settings.put({ ...cur, ...patch, key: 'main' });
}

export async function logAction(action: string, detail?: string) {
  await db.log.add({ at: Date.now(), action, detail });
}

/** Demande à Safari de ne pas évincer les données (accord non garanti, selon les heuristiques d'Apple). */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return null; }
}

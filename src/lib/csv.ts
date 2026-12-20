// Export CSV lisible dans Excel (séparateur point-virgule, décimale virgule, BOM UTF-8).
import type { Account, Category, Transaction } from './types';

const KIND: Record<Transaction['kind'], string> = { expense: 'Dépense', income: 'Revenu', transfer: 'Transfert', adjust: 'Ajustement' };

function cell(v: string) {
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function transactionsCSV(txs: Transaction[], accounts: Account[], cats: Category[]): string {
  const acc = new Map(accounts.map(a => [a.id!, a.name]));
  const cat = new Map(cats.map(c => [c.id!, c.name]));
  const head = ['Date', 'Type', 'Compte', 'Catégorie', 'Bénéficiaire', 'Montant', 'Note'];
  const rows = [...txs].sort((a, b) => a.date.localeCompare(b.date) || (a.id! - b.id!)).map(t => [
    t.date, KIND[t.kind], acc.get(t.accountId) ?? '', t.categoryId != null ? cat.get(t.categoryId) ?? '' : '',
    t.payee ?? '', (t.amount / 100).toFixed(2).replace('.', ','), t.note ?? '',
  ].map(x => cell(String(x))).join(';'));
  return '\ufeff' + [head.join(';'), ...rows].join('\r\n');
}

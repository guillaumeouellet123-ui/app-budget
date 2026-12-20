import type { ISODate, MonthKey } from './dates';

export type AccountType =
  | 'cheques' | 'epargne' | 'credit' | 'marge' | 'pret' | 'hypotheque'
  | 'celi' | 'reer' | 'celiapp' | 'placement' | 'immobilier' | 'autre_actif' | 'autre_dette';

export interface AccountTypeInfo { label: string; liability: boolean; group: string; spending: boolean }

export const ACCOUNT_TYPES: Record<AccountType, AccountTypeInfo> = {
  cheques: { label: 'Compte chèques', liability: false, group: 'Liquidités', spending: true },
  epargne: { label: 'Compte épargne', liability: false, group: 'Liquidités', spending: false },
  credit: { label: 'Carte de crédit', liability: true, group: 'Dettes', spending: false },
  marge: { label: 'Marge de crédit', liability: true, group: 'Dettes', spending: false },
  pret: { label: 'Prêt (auto, études, personnel)', liability: true, group: 'Dettes', spending: false },
  hypotheque: { label: 'Hypothèque', liability: true, group: 'Dettes', spending: false },
  autre_dette: { label: 'Autre dette', liability: true, group: 'Dettes', spending: false },
  celi: { label: 'CELI', liability: false, group: 'Placements', spending: false },
  reer: { label: 'REER', liability: false, group: 'Placements', spending: false },
  celiapp: { label: 'CELIAPP', liability: false, group: 'Placements', spending: false },
  placement: { label: 'Autre placement', liability: false, group: 'Placements', spending: false },
  immobilier: { label: 'Immeuble', liability: false, group: 'Biens', spending: false },
  autre_actif: { label: 'Autre actif', liability: false, group: 'Biens', spending: false },
};

/** Paramètres d'une dette (cartes, marges, prêts, hypothèques). */
export interface DebtInfo {
  rate: number;              // taux annuel en %, p. ex. 19.99
  compounding: 'monthly' | 'semiannual'; // semestrielle = hypothèque au Canada
  minPayment: number;        // paiement minimum ou prévu, en cents, par période de paiement
  paymentFreq: 'monthly' | 'biweekly' | 'weekly';
  dueDay?: number;           // jour d'échéance mensuel (1-31)
  creditLimit?: number;      // limite (cartes, marges), en cents
  inPlan: boolean;           // inclure dans le plan de remboursement accéléré
  balanceUnknown?: boolean;  // solde à confirmer
}

export interface Account {
  id?: number;
  name: string;
  type: AccountType;
  institution?: string;
  openingBalance: number;    // cents; pour une dette : montant dû, en négatif
  openingDate: ISODate;
  spending: boolean;         // compte courant compté dans « disponible »
  debt?: DebtInfo;
  archived?: boolean;
  order: number;
}

export type CategoryKind = 'income' | 'fixed' | 'variable' | 'exceptional';

export interface Category {
  id?: number;
  name: string;
  icon: string;
  kind: CategoryKind;
  parentId?: number;
  budget: number;            // budget mensuel par défaut, cents (0 = aucun)
  order: number;
  archived?: boolean;
}

/** expense : dépense; income : revenu; transfer : mouvement entre deux comptes; adjust : mise à jour de valeur. */
export type TxKind = 'expense' | 'income' | 'transfer' | 'adjust';

export interface Transaction {
  id?: number;
  date: ISODate;
  amount: number;            // cents signés, du point de vue du compte : -12,34 $ = sortie
  kind: TxKind;
  accountId: number;
  categoryId?: number;
  payee?: string;
  note?: string;
  transferId?: string;       // lie les deux lignes d'un transfert
  recurrenceId?: number;
  occurrence?: ISODate;      // échéance de la récurrence réglée par cette transaction
  createdAt: number;
}

export type Freq = 'once' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'yearly';

export interface Recurrence {
  id?: number;
  label: string;
  kind: 'expense' | 'income' | 'transfer';
  amount: number;            // cents, positif
  accountId: number;         // compte débité (ou crédité pour un revenu)
  toAccountId?: number;      // transfert : compte destinataire
  categoryId?: number;
  freq: Freq;
  start: ISODate;            // première échéance
  end?: ISODate;
  isPay?: boolean;           // paie : sert à calculer « jusqu'à la prochaine paie »
  auto: boolean;             // enregistrer automatiquement à l'échéance
  skipped?: ISODate[];       // échéances sautées
  active: boolean;
}

export interface BudgetOverride {
  id?: number;
  month: MonthKey;
  categoryId: number;
  amount: number;
}

export interface Settings {
  key: 'main';
  setupDone: boolean;
  theme: 'auto' | 'light' | 'dark';
  lastBackup?: number;       // horodatage ms
  lastAnalysisExport?: string; // date ISO du dernier export pour analyse
  backupReminderDays: number;
  defaultAccountId?: number;
  includeCardsInAvailable: boolean;
  debtExtra: number;         // montant supplémentaire mensuel pour le plan de dettes, cents
  debtStrategy: 'avalanche' | 'snowball';
}

export interface LogEntry {
  id?: number;
  at: number;
  action: string;
  detail?: string;
}

export const DEFAULT_SETTINGS: Settings = {
  key: 'main',
  setupDone: false,
  theme: 'auto',
  backupReminderDays: 7,
  includeCardsInAvailable: true,
  debtExtra: 0,
  debtStrategy: 'avalanche',
};

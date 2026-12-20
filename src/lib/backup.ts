// Sauvegarde : export JSON, chiffré par phrase de passe (AES-256-GCM, clé PBKDF2-SHA256).
import { db, TABLES, logAction, saveSettings, type TableName } from './db';
import type { Account, Category, Transaction } from './types';

export const SCHEMA_VERSION = 1;
const ITERATIONS = 310000;

export interface BackupPayload {
  app: 'app-budget';
  schema: number;
  exportedAt: string;
  data: Record<TableName, unknown[]>;
}

export interface EncryptedBackup {
  format: 'app-budget-chiffre';
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const b64 = (u: Uint8Array) => { let s = ''; u.forEach(c => s += String.fromCharCode(c)); return btoa(s); };
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function deriveKey(pass: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encrypt(text: string, pass: string): Promise<EncryptedBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ITERATIONS);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));
  return { format: 'app-budget-chiffre', v: 1, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), ciphertext: b64(ct) };
}

export async function decrypt(enc: EncryptedBackup, pass: string): Promise<string> {
  const key = await deriveKey(pass, unb64(enc.salt), enc.iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.iv) }, key, unb64(enc.ciphertext));
    return new TextDecoder().decode(pt);
  } catch {
    throw new Error('Phrase de passe incorrecte ou fichier endommagé.');
  }
}

export async function snapshot(): Promise<BackupPayload> {
  const data = {} as Record<TableName, unknown[]>;
  await db.transaction('r', TABLES.map(t => db.table(t)), async () => {
    for (const t of TABLES) data[t] = await db.table(t).toArray();
  });
  return { app: 'app-budget', schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data };
}

/** Lit un fichier de sauvegarde (chiffré ou non) et le valide. */
export async function parseBackup(text: string, pass?: string): Promise<BackupPayload> {
  let obj: any;
  try { obj = JSON.parse(text); } catch { throw new Error("Ce fichier n'est pas une sauvegarde de l'app."); }
  if (obj?.format === 'app-budget-chiffre') {
    if (!pass) throw new Error('NEEDS_PASSWORD');
    obj = JSON.parse(await decrypt(obj, pass));
  }
  if (obj?.app !== 'app-budget' || typeof obj.schema !== 'number' || !obj.data) throw new Error("Ce fichier n'est pas une sauvegarde de l'app.");
  if (obj.schema > SCHEMA_VERSION) throw new Error("Cette sauvegarde vient d'une version plus récente de l'app. Mets l'app à jour avant de la restaurer.");
  for (const t of TABLES) if (!Array.isArray(obj.data[t] ?? [])) throw new Error(`Table « ${t} » invalide dans la sauvegarde.`);
  return obj as BackupPayload;
}

export function summarize(p: BackupPayload) {
  const tx = (p.data.transactions ?? []) as Transaction[];
  const dates = tx.map(t => t.date).sort();
  return {
    exportedAt: p.exportedAt,
    accounts: ((p.data.accounts ?? []) as Account[]).length,
    categories: ((p.data.categories ?? []) as Category[]).length,
    transactions: tx.length,
    recurrences: (p.data.recurrences ?? []).length,
    first: dates[0] ?? null,
    last: dates[dates.length - 1] ?? null,
  };
}

/** Remplace toutes les données par celles de la sauvegarde, dans une seule transaction (tout ou rien). */
export async function restore(p: BackupPayload) {
  await db.transaction('rw', TABLES.map(t => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      const rows = p.data[t] ?? [];
      if (rows.length) await db.table(t).bulkAdd(rows as any[]);
    }
  });
  await logAction('Restauration', `Sauvegarde du ${p.exportedAt}`);
}

export async function exportBackupFile(pass: string | null): Promise<{ blob: Blob; filename: string }> {
  const snap = await snapshot();
  const json = JSON.stringify(snap);
  const content = pass ? JSON.stringify(await encrypt(json, pass)) : json;
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `budget-sauvegarde-${stamp}${pass ? '-chiffree' : ''}.json`;
  await saveSettings({ lastBackup: Date.now() });
  await logAction('Sauvegarde exportée', pass ? 'chiffrée' : 'non chiffrée');
  return { blob: new Blob([content], { type: 'application/json' }), filename };
}

/** Partage via la feuille de partage d'iOS (Enregistrer dans Fichiers), ou téléchargement en repli. */
export async function shareOrDownload(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as any;
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: filename }); return 'shared'; }
    catch (e: any) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

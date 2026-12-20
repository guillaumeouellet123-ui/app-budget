import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { liveQuery } from 'dexie';
import { db, getSettings } from '../lib/db';
import type { Account, BudgetOverride, Category, Recurrence, Settings, Transaction } from '../lib/types';
import { DEFAULT_SETTINGS } from '../lib/types';

// ---------- Données en direct ----------
export interface Data {
  accounts: Account[]; categories: Category[]; txs: Transaction[]; recs: Recurrence[];
  budgets: BudgetOverride[]; settings: Settings; ready: boolean;
}
const EMPTY: Data = { accounts: [], categories: [], txs: [], recs: [], budgets: [], settings: DEFAULT_SETTINGS, ready: false };

export function useData(): Data {
  const [d, setD] = useState<Data>(EMPTY);
  useEffect(() => {
    const sub = liveQuery(async () => {
      const [accounts, categories, txs, recs, budgets, settings] = await Promise.all([
        db.accounts.orderBy('order').toArray(), db.categories.orderBy('order').toArray(), db.transactions.toArray(),
        db.recurrences.toArray(), db.budgets.toArray(), getSettings(),
      ]);
      return { accounts, categories, txs, recs, budgets, settings, ready: true };
    }).subscribe({ next: setD, error: e => console.error(e) });
    return () => sub.unsubscribe();
  }, []);
  return d;
}

// ---------- Toast et confirmations ----------
type ToastMsg = { text: string; action?: { label: string; run: () => void } };
let pushToast: (t: ToastMsg) => void = () => {};
export const toast = (text: string, action?: ToastMsg['action']) => pushToast({ text, action });

export function ToastHost() {
  const [t, setT] = useState<ToastMsg | null>(null);
  useEffect(() => {
    let timer: number | undefined;
    pushToast = m => { setT(m); clearTimeout(timer); timer = window.setTimeout(() => setT(null), m.action ? 5000 : 2800); };
  }, []);
  if (!t) return null;
  return <div class="toast" role="status"><span>{t.text}</span>{t.action && <button onClick={() => { t.action!.run(); setT(null); }}>{t.action.label}</button>}</div>;
}

type ConfirmReq = { title: string; body?: string; ok: string; danger?: boolean; resolve: (v: boolean) => void };
let pushConfirm: (c: ConfirmReq) => void = () => {};
export const confirmBox = (title: string, body?: string, ok = 'Confirmer', danger = false) =>
  new Promise<boolean>(resolve => pushConfirm({ title, body, ok, danger, resolve }));

export function ConfirmHost() {
  const [c, setC] = useState<ConfirmReq | null>(null);
  useEffect(() => { pushConfirm = setC; }, []);
  if (!c) return null;
  const close = (v: boolean) => { c.resolve(v); setC(null); };
  return <>
    <div class="dialog-bg" onClick={() => close(false)} />
    <div class="dialog" role="alertdialog">
      <h3>{c.title}</h3>{c.body && <p>{c.body}</p>}
      <button class={'btn' + (c.danger ? ' danger' : '')} onClick={() => close(true)}>{c.ok}</button>
      <button class="btn sec" onClick={() => close(false)}>Annuler</button>
    </div>
  </>;
}

// ---------- Composants ----------
export function Sheet(p: { title: string; onClose: () => void; action?: ComponentChildren; children: ComponentChildren }) {
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  return <>
    <div class="sheet-bg" onClick={p.onClose} />
    <div class="sheet" role="dialog" aria-label={p.title}>
      <div class="grab" />
      <div class="head"><button onClick={p.onClose}>Fermer</button><h3>{p.title}</h3><span style="min-width:52px;text-align:right">{p.action}</span></div>
      {p.children}
    </div>
  </>;
}

export function Field(p: { label: string; children: ComponentChildren; hint?: string }) {
  return <label class="field"><span>{p.label}</span>{p.children}{p.hint && <span class="small c-muted" style="display:block;margin:4px 2px 0">{p.hint}</span>}</label>;
}

export function Top(p: { title: string; back?: () => void; right?: ComponentChildren }) {
  return <header class="top">
    <div>{p.back && <button class="back" onClick={p.back}>‹ Retour</button>}<h1>{p.title}</h1></div>
    {p.right}
  </header>;
}

export function Bar(p: { ratio: number; invert?: boolean }) {
  const r = p.ratio, cls = r >= 1 ? 'bad' : r >= 0.8 ? 'warn' : '';
  return <div class={'bar ' + cls}><i style={{ width: `${Math.max(0, Math.min(100, r * 100))}%` }} /></div>;
}

export function Spark(p: { values: number[]; height?: number; zero?: boolean }) {
  const v = p.values; const h = p.height ?? 120, w = 340, pad = 6;
  if (v.length < 2) return null;
  let min = Math.min(...v), max = Math.max(...v);
  if (p.zero) { min = Math.min(min, 0); max = Math.max(max, 0); }
  const x = (i: number) => pad + i * (w - 2 * pad) / (v.length - 1);
  const y = (n: number) => h - pad - (n - min) / ((max - min) || 1) * (h - 2 * pad);
  const pts = v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ');
  return <svg class="chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ height: h }} aria-hidden="true">
    {p.zero && min < 0 && <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="var(--bad)" stroke-dasharray="4 4" stroke-width="1" />}
    <polygon points={`${x(0)},${h} ${pts} ${x(v.length - 1)},${h}`} fill="var(--accent-soft)" />
    <polyline points={pts} fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
  </svg>;
}

export const Icon = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  budget: <><circle cx="12" cy="12" r="9" /><path d="M12 3v9l6 6" /></>,
  tx: <path d="M4 6h16M4 12h16M4 18h10" />,
  prev: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  plus: <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>,
};

import { useMemo, useState } from 'preact/hooks';
import { Sheet, toast, confirmBox, type Data } from '../ui/kit';
import { money, money0, parseMoney, centsToInput } from '../lib/money';
import { addDays, monthKey, today } from '../lib/dates';
import { addTx, deleteTx, restoreTxs, updateTx, txGroup, type TxInput } from '../lib/store';
import { spentByCategory, budgetFor } from '../lib/engine';
import { ACCOUNT_TYPES, type Transaction } from '../lib/types';

export interface TxPreset { kind?: TxInput['kind']; accountId?: number; toAccountId?: number; amount?: number; payee?: string; categoryId?: number }

/** Saisie rapide (nouvelle transaction) ou modification d'une transaction existante. */
export function TxForm(p: { d: Data; onClose: () => void; edit?: Transaction; preset?: TxPreset }) {
  const { d } = p;
  const accounts = d.accounts.filter(a => !a.archived);
  const [editGroup, setEditGroup] = useState<Transaction[] | null>(null);
  const init = useMemo(() => {
    if (p.edit) {
      const e = p.edit;
      const kind = e.kind === 'adjust' ? 'expense' : e.kind;
      if (kind === 'transfer') {
        txGroup(e).then(setEditGroup);
        return { kind, cents: Math.abs(e.amount), acc: e.amount < 0 ? e.accountId : undefined, to: e.amount > 0 ? e.accountId : undefined, cat: undefined, date: e.date, payee: e.payee ?? '', note: e.note ?? '' };
      }
      return { kind, cents: Math.abs(e.amount), acc: e.accountId, to: undefined, cat: e.categoryId, date: e.date, payee: e.payee ?? '', note: e.note ?? '' };
    }
    const def = d.settings.defaultAccountId ?? (accounts.find(a => a.type === 'credit') ?? accounts.find(a => a.spending) ?? accounts[0])?.id;
    return { kind: p.preset?.kind ?? 'expense', cents: p.preset?.amount ?? 0, acc: p.preset?.accountId ?? def, to: p.preset?.toAccountId, cat: p.preset?.categoryId, date: today(), payee: p.preset?.payee ?? '', note: '' };
  }, []);
  const [kind, setKind] = useState<TxInput['kind']>(init.kind as TxInput['kind']);
  const [cents, setCents] = useState(init.cents);
  const [acc, setAcc] = useState<number | undefined>(init.acc);
  const [to, setTo] = useState<number | undefined>(init.to);
  const [cat, setCat] = useState<number | undefined>(init.cat);
  const [date, setDate] = useState(init.date);
  const [payee, setPayee] = useState(init.payee);
  const [note, setNote] = useState(init.note);
  const [allCats, setAllCats] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);

  // Groupe de transfert chargé : compléter les comptes source et destination
  if (editGroup && editGroup.length === 2 && (acc === undefined || to === undefined)) {
    const out = editGroup.find(g => g.amount < 0), inn = editGroup.find(g => g.amount > 0);
    if (out && acc === undefined) setAcc(out.accountId);
    if (inn && to === undefined) setTo(inn.accountId);
  }

  const catsOfKind = d.categories.filter(c => !c.archived && (kind === 'income' ? c.kind === 'income' : c.kind !== 'income'));
  const frequent = useMemo(() => {
    const since = addDays(today(), -90), count = new Map<number, number>();
    for (const t of d.txs) if (t.categoryId != null && t.recurrenceId == null && t.date >= since) count.set(t.categoryId, (count.get(t.categoryId) ?? 0) + 1);
    const fixedLast = (k: string) => k === 'fixed' ? 1 : 0;
    return [...catsOfKind].sort((a, b) => fixedLast(a.kind) - fixedLast(b.kind) || (count.get(b.id!) ?? 0) - (count.get(a.id!) ?? 0) || a.order - b.order);
  }, [kind, d.categories, d.txs]);
  const shown = allCats ? frequent : frequent.slice(0, 8);
  if (cat && !shown.some(c => c.id === cat) && !allCats) { const c = frequent.find(x => x.id === cat); if (c) shown[shown.length - 1] = c; }

  const key = (k: string) => {
    setTyped(null);
    if (k === '⌫') setCents(c => Math.floor(c / 10));
    else setCents(c => c >= 1e9 ? c : k === '00' ? c * 100 : c * 10 + Number(k));
  };
  const valid = cents > 0 && acc != null && (kind === 'transfer' ? to != null && to !== acc : cat != null);

  const save = async () => {
    if (!valid) return;
    const input: TxInput = { kind, amount: cents, date, accountId: acc!, toAccountId: kind === 'transfer' ? to : undefined, categoryId: kind === 'transfer' ? undefined : cat, payee, note };
    try {
      if (p.edit) { await updateTx(p.edit, input); toast('Transaction modifiée'); }
      else {
        await addTx(input);
        if (kind === 'expense' && cat) {
          const c = d.categories.find(x => x.id === cat)!;
          const m = monthKey(date);
          const b = budgetFor(c, m, d.budgets);
          const s = (spentByCategory(d.txs, m).get(cat) ?? 0) + cents;
          toast(b > 0 ? `${money(cents)} en ${c.name} · ${b - s >= 0 ? money0(b - s) + ' restants' : 'dépassé de ' + money0(s - b)}` : `${money(cents)} en ${c.name}`);
        } else toast(kind === 'transfer' ? 'Transfert enregistré' : 'Revenu enregistré');
      }
      p.onClose();
    } catch (e: any) { toast(e.message ?? 'Erreur'); }
  };

  const del = async () => {
    if (!p.edit) return;
    if (!(await confirmBox('Supprimer cette transaction?', p.edit.kind === 'transfer' ? 'Les deux côtés du transfert seront supprimés.' : undefined, 'Supprimer', true))) return;
    const rows = await deleteTx(p.edit);
    p.onClose();
    toast('Transaction supprimée', { label: 'Annuler', run: () => restoreTxs(rows) });
  };

  const accLabel = (id: number) => { const a = d.accounts.find(x => x.id === id); return a ? a.name : ''; };

  return <Sheet title={p.edit ? 'Modifier' : 'Nouvelle transaction'} onClose={p.onClose}>
    <div class="seg">
      {([['expense', 'Dépense'], ['income', 'Revenu'], ['transfer', 'Transfert']] as const).map(([k, l]) =>
        <button class={kind === k ? 'on' : ''} onClick={() => { setKind(k); setCat(undefined); }}>{l}</button>)}
    </div>
    {typed === null
      ? <button class="qa-amt" style="display:block;width:100%" onClick={() => setTyped(cents ? centsToInput(cents) : '')} aria-label="Montant">{money(cents)}</button>
      : <input class="input qa-amt" style="text-align:center" inputMode="decimal" autoFocus value={typed}
          onInput={e => { const v = (e.target as HTMLInputElement).value; setTyped(v); const c = parseMoney(v); if (c != null && c >= 0) setCents(c); }} onBlur={() => setTyped(null)} />}
    <div class="qa-meta">
      <input type="date" value={date} onInput={e => setDate((e.target as HTMLInputElement).value || today())} aria-label="Date" />
      <select value={acc ?? ''} onChange={e => setAcc(Number((e.target as HTMLSelectElement).value))} aria-label={kind === 'transfer' ? 'De' : 'Compte'}>
        {accounts.map(a => <option value={a.id}>{kind === 'transfer' ? 'De : ' : ''}{a.name}</option>)}
      </select>
      {kind === 'transfer' && <select value={to ?? ''} onChange={e => setTo(Number((e.target as HTMLSelectElement).value))} aria-label="Vers">
        <option value="" disabled>Vers…</option>
        {accounts.filter(a => a.id !== acc).map(a => <option value={a.id}>Vers : {a.name}{ACCOUNT_TYPES[a.type].liability ? ' (paiement)' : ''}</option>)}
      </select>}
    </div>
    {kind !== 'transfer' && <>
      <div class="cats">
        {shown.map(c => <button class={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}><span class="e">{c.icon}</span>{c.name}</button>)}
      </div>
      {catsOfKind.length > 8 && <button class="link small" style="display:block;margin:-4px auto 10px" onClick={() => setAllCats(!allCats)}>{allCats ? 'Moins de catégories' : 'Toutes les catégories'}</button>}
    </>}
    {kind === 'transfer' && acc && to && <p class="sub" style="text-align:center;margin:0 0 10px">{accLabel(acc)} → {accLabel(to)}. Un transfert n'est jamais compté comme une dépense.</p>}
    <div class="keys">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map(k => <button onClick={() => key(k)} aria-label={k === '⌫' ? 'Effacer' : k}>{k}</button>)}</div>
    <div class="row" style="margin-top:10px">
      <input class="input" placeholder="Marchand (facultatif)" value={payee} onInput={e => setPayee((e.target as HTMLInputElement).value)} />
      <input class="input" placeholder="Note" value={note} onInput={e => setNote((e.target as HTMLInputElement).value)} />
    </div>
    <button class="btn" style="margin-top:10px" disabled={!valid} onClick={save}>Enregistrer</button>
    {p.edit && <button class="btn danger" onClick={del}>Supprimer</button>}
  </Sheet>;
}

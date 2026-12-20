import { useState } from 'preact/hooks';
import { Sheet, Field, Spark, toast, confirmBox, type Data } from '../ui/kit';
import type { Computed } from '../ui/compute';
import { money, money0, parseMoney, centsToInput } from '../lib/money';
import { addDays, fmtMonth, fmtShort, fmtShortY, monthKey, relDays, today, type ISODate } from '../lib/dates';
import { projection, occurrences } from '../lib/engine';
import { markOccurrencePaid, skipOccurrence } from '../lib/store';
import { db } from '../lib/db';
import type { Freq, Recurrence } from '../lib/types';
import type { ForecastItem } from '../lib/engine';

export const FREQ_LABEL: Record<Freq, string> = { once: 'Une seule fois', weekly: 'Chaque semaine', biweekly: 'Aux deux semaines', monthly: 'Chaque mois', bimonthly: 'Aux deux mois', quarterly: 'Chaque trimestre', yearly: 'Chaque année' };

export function Forecast(p: { d: Data; c: Computed }) {
  const { d, c } = p;
  const [days, setDays] = useState(90);
  const [editRec, setEditRec] = useState<Recurrence | 'new' | 'once' | null>(null);
  const [item, setItem] = useState<ForecastItem | null>(null);
  const [view, setView] = useState<'list' | 'recs'>('list');
  const spending = c.active.filter(a => a.spending);
  const ids = new Set(spending.map(a => a.id!));
  const start = spending.reduce((s, a) => s + (c.bal.get(a.id!) ?? 0), 0);
  const items = c.items.filter(i => i.date <= addDays(c.t, days));
  const proj = projection(start, ids, items, c.t, days);
  const low = proj.reduce((m, x) => x.balance < m.balance ? x : m, proj[0]);
  const byMonth: Array<[string, ForecastItem[]]> = [];
  for (const it of items) { const k = it.overdue ? 'retard' : monthKey(it.date); const last = byMonth[byMonth.length - 1]; if (last && last[0] === k) last[1].push(it); else byMonth.push([k, [it]]); }
  const big = items.filter(i => i.rec.freq === 'yearly' || i.rec.freq === 'once').filter(i => i.rec.kind === 'expense' && !i.overdue && i.rec.amount >= 20000);
  const sign = (r: Recurrence) => r.kind === 'income' ? '+' : r.kind === 'transfer' ? '' : '-';

  return <>
    <header class="top"><h1>Prévisions</h1></header>
    <div class="seg"><button class={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>Calendrier</button><button class={view === 'recs' ? 'on' : ''} onClick={() => setView('recs')}>Paiements récurrents</button></div>
    {view === 'list' ? <>
      <div class="seg">{[30, 60, 90].map(n => <button class={days === n ? 'on' : ''} onClick={() => setDays(n)}>{n} jours</button>)}</div>
      {spending.length > 0 && <div class="card"><h2>Solde projeté · comptes courants</h2>
        <Spark values={proj.map(x => x.balance)} height={130} zero />
        <div class="between small c-muted"><span>Aujourd'hui {money0(start)}</span><span>Point bas : <b class={low.balance < 0 ? 'c-bad' : ''}>{money0(low.balance)}</b> le {fmtShort(low.date)}</span></div>
      </div>}
      {low && low.balance < 0 && <div class="banner bad">⚠️ <span>Découvert prévu le {fmtShort(low.date)} ({money0(low.balance)}). Déplace une dépense ou prévois un transfert.</span></div>}
      {big.map(b => {
        const n = d.recs.filter(r => r.isPay).flatMap(r => occurrences(r, c.t, b.date)).length;
        return n > 1 ? <div class="banner info">📌 <span>{b.rec.label} : {money(b.rec.amount)} le {fmtShortY(b.date)}. Mets {money0(Math.ceil(b.rec.amount / n))} de côté sur chacune des {n} paies d'ici là.</span></div> : null;
      })}
      {items.length === 0 && <div class="empty">Aucune échéance. Ajoute ta paie, ton loyer, tes paiements de dettes et tes abonnements.</div>}
      {byMonth.map(([k, its]) => <>
        <div class="day">{k === 'retard' ? 'À confirmer' : fmtMonth(k)}</div>
        <div class="card tight list">{its.map(i => <button class="it" onClick={() => setItem(i)}>
          <div class="ic">{i.rec.categoryId ? c.catById.get(i.rec.categoryId)?.icon : '⇄'}</div>
          <div class="mid"><div class="a">{i.rec.label}{i.overdue && <span class="tag bad">en retard</span>}</div><div class="b">{fmtShort(i.date)} · {c.accById.get(i.rec.accountId)?.name}{i.rec.kind === 'transfer' ? ' → ' + c.accById.get(i.rec.toAccountId!)?.name : ''}</div></div>
          <div class={'amt' + (i.rec.kind === 'income' ? ' pos' : '')}>{sign(i.rec)}{money(i.rec.amount)}</div>
        </button>)}</div>
      </>)}
      <button class="btn sec" style="margin-top:12px" onClick={() => setEditRec('once')}>+ Prévoir une dépense ponctuelle</button>
      <button class="btn sec" onClick={() => setEditRec('new')}>+ Ajouter un paiement récurrent</button>
    </> : <>
      {d.recs.length === 0 && <div class="empty">Aucun paiement récurrent.</div>}
      <div class="card tight list">{[...d.recs].sort((a, b) => Number(b.active) - Number(a.active) || a.label.localeCompare(b.label)).map(r => <button class="it" onClick={() => setEditRec(r)}>
        <div class="ic">{r.categoryId ? c.catById.get(r.categoryId)?.icon : '⇄'}</div>
        <div class="mid"><div class="a">{r.label}{r.isPay && <span class="tag">paie</span>}{!r.active && <span class="tag">inactif</span>}</div><div class="b">{FREQ_LABEL[r.freq]}{r.auto ? ' · automatique' : ''}</div></div>
        <div class={'amt' + (r.kind === 'income' ? ' pos' : '')}>{sign(r)}{money(r.amount)}</div>
      </button>)}</div>
      <button class="btn sec" style="margin-top:12px" onClick={() => setEditRec('new')}>+ Ajouter un paiement récurrent</button>
    </>}
    {item && <OccurrenceSheet d={d} it={item} onClose={() => setItem(null)} onEdit={() => { setEditRec(item.rec); setItem(null); }} />}
    {editRec && <RecurrenceForm d={d} rec={typeof editRec === 'object' ? editRec : undefined} once={editRec === 'once'} onClose={() => setEditRec(null)} />}
  </>;
}

function OccurrenceSheet(p: { d: Data; it: ForecastItem; onClose: () => void; onEdit: () => void }) {
  const { it } = p;
  const [amt, setAmt] = useState(centsToInput(it.rec.amount));
  const [date, setDate] = useState<ISODate>(it.date < today() ? today() : it.date <= today() ? today() : today());
  const paid = async () => {
    const cents = parseMoney(amt);
    if (!cents || cents <= 0) return toast('Montant invalide');
    await markOccurrencePaid(it.rec, it.date, cents, date);
    toast('Échéance enregistrée'); p.onClose();
  };
  const skip = async () => {
    if (!(await confirmBox('Sauter cette échéance?', `${it.rec.label} du ${fmtShortY(it.date)} ne sera ni payée ni prévue.`, 'Sauter'))) return;
    await skipOccurrence(it.rec, it.date); toast('Échéance sautée'); p.onClose();
  };
  return <Sheet title={it.rec.label} onClose={p.onClose} action={<button onClick={p.onEdit}>Modifier</button>}>
    <p class="sub" style="margin-top:0">Échéance du {fmtShortY(it.date)} ({relDays(today(), it.date)}).</p>
    <Field label="Montant réel"><input class="input" inputMode="decimal" value={amt} onInput={e => setAmt((e.target as HTMLInputElement).value)} /></Field>
    <Field label="Date du paiement"><input class="input" type="date" value={date} onInput={e => setDate((e.target as HTMLInputElement).value)} /></Field>
    <button class="btn" onClick={paid}>Marquer comme payé</button>
    <button class="btn sec" onClick={skip}>Sauter cette échéance</button>
  </Sheet>;
}

export function RecurrenceForm(p: { d: Data; rec?: Recurrence; once?: boolean; onClose: () => void; preset?: Partial<Recurrence> }) {
  const r = p.rec;
  const accounts = p.d.accounts.filter(a => !a.archived);
  const init: Partial<Recurrence> = r ?? { kind: 'expense', freq: p.once ? 'once' : 'monthly', start: addDays(today(), 1), auto: false, active: true, accountId: accounts.find(a => a.spending)?.id ?? accounts[0]?.id, ...p.preset };
  const [label, setLabel] = useState(init.label ?? '');
  const [kind, setKind] = useState<Recurrence['kind']>(init.kind!);
  const [amount, setAmount] = useState(init.amount ? centsToInput(init.amount) : '');
  const [acc, setAcc] = useState(init.accountId);
  const [to, setTo] = useState(init.toAccountId);
  const [cat, setCat] = useState(init.categoryId);
  const [freq, setFreq] = useState<Freq>(init.freq!);
  const [start, setStart] = useState(init.start!);
  const [end, setEnd] = useState(init.end ?? '');
  const [auto, setAuto] = useState(!!init.auto);
  const [isPay, setIsPay] = useState(!!init.isPay);
  const [active, setActive] = useState(init.active !== false);
  const cats = p.d.categories.filter(c => !c.archived && (kind === 'income' ? c.kind === 'income' : c.kind !== 'income'));

  const save = async () => {
    const cents = parseMoney(amount);
    if (!label.trim()) return toast('Donne un nom à ce paiement');
    if (!cents || cents <= 0) return toast('Montant invalide');
    if (!acc) return toast('Choisis un compte');
    if (kind === 'transfer' && (!to || to === acc)) return toast('Choisis un compte destinataire différent');
    if (kind !== 'transfer' && !cat) return toast('Choisis une catégorie');
    const rec: Recurrence = { ...(r ?? {}), label: label.trim(), kind, amount: cents, accountId: acc, toAccountId: kind === 'transfer' ? to : undefined, categoryId: kind === 'transfer' ? undefined : cat, freq, start, end: end || undefined, auto, isPay: kind === 'income' && isPay, active, skipped: r?.skipped ?? [] };
    if (r?.id) await db.recurrences.put(rec); else await db.recurrences.add(rec);
    toast(r ? 'Modifié' : 'Ajouté'); p.onClose();
  };
  const del = async () => {
    if (!r?.id) return;
    if (!(await confirmBox('Supprimer ce paiement récurrent?', 'Les transactions déjà enregistrées sont conservées. Les échéances futures disparaissent des prévisions.', 'Supprimer', true))) return;
    await db.recurrences.delete(r.id); toast('Supprimé'); p.onClose();
  };
  const sel = (v: string) => v ? Number(v) : undefined;

  return <Sheet title={r ? 'Modifier' : p.once ? 'Dépense à venir' : 'Paiement récurrent'} onClose={p.onClose}>
    <div class="seg">{([['expense', 'Dépense'], ['income', 'Revenu'], ['transfer', 'Transfert / dette']] as const).map(([k, l]) => <button class={kind === k ? 'on' : ''} onClick={() => { setKind(k); setCat(undefined); }}>{l}</button>)}</div>
    <Field label="Nom"><input class="input" value={label} placeholder={kind === 'income' ? 'Paie' : kind === 'transfer' ? 'Paiement Mastercard' : 'Loyer, Hydro-Québec…'} onInput={e => setLabel((e.target as HTMLInputElement).value)} /></Field>
    <Field label="Montant"><input class="input" inputMode="decimal" value={amount} onInput={e => setAmount((e.target as HTMLInputElement).value)} /></Field>
    <Field label={kind === 'transfer' ? 'De' : kind === 'income' ? 'Déposé dans' : 'Payé depuis'}>
      <select class="input" value={acc ?? ''} onChange={e => setAcc(sel((e.target as HTMLSelectElement).value))}>{accounts.map(a => <option value={a.id}>{a.name}</option>)}</select>
    </Field>
    {kind === 'transfer' && <Field label="Vers (compte ou dette)"><select class="input" value={to ?? ''} onChange={e => setTo(sel((e.target as HTMLSelectElement).value))}><option value="">Choisir…</option>{accounts.filter(a => a.id !== acc).map(a => <option value={a.id}>{a.name}</option>)}</select></Field>}
    {kind !== 'transfer' && <Field label="Catégorie"><select class="input" value={cat ?? ''} onChange={e => setCat(sel((e.target as HTMLSelectElement).value))}><option value="">Choisir…</option>{cats.map(c => <option value={c.id}>{c.icon} {c.name}</option>)}</select></Field>}
    <div class="row">
      <Field label="Fréquence"><select class="input" value={freq} onChange={e => setFreq((e.target as HTMLSelectElement).value as Freq)}>{(Object.keys(FREQ_LABEL) as Freq[]).map(f => <option value={f}>{FREQ_LABEL[f]}</option>)}</select></Field>
      <Field label={freq === 'once' ? 'Date' : 'Première échéance'}><input class="input" type="date" value={start} onInput={e => setStart((e.target as HTMLInputElement).value)} /></Field>
    </div>
    {freq !== 'once' && <Field label="Date de fin (facultatif)"><input class="input" type="date" value={end} onInput={e => setEnd((e.target as HTMLInputElement).value)} /></Field>}
    <label class="check"><input type="checkbox" checked={auto} onChange={e => setAuto((e.target as HTMLInputElement).checked)} />Enregistrer automatiquement à l'échéance (prélèvement, dépôt direct)</label>
    {kind === 'income' && <label class="check"><input type="checkbox" checked={isPay} onChange={e => setIsPay((e.target as HTMLInputElement).checked)} />C'est ma paie (sert au calcul « disponible jusqu'à la paie »)</label>}
    {r && <label class="check"><input type="checkbox" checked={active} onChange={e => setActive((e.target as HTMLInputElement).checked)} />Actif</label>}
    <button class="btn" onClick={save}>Enregistrer</button>
    {r && <button class="btn danger" onClick={del}>Supprimer</button>}
  </Sheet>;
}

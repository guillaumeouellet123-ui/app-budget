import { useMemo, useState } from 'preact/hooks';
import type { Data } from '../ui/kit';
import type { Computed } from '../ui/compute';
import { money, moneySigned } from '../lib/money';
import { fmtLong, monthKey, fmtMonth } from '../lib/dates';
import type { Transaction } from '../lib/types';

type Filter = 'all' | 'expense' | 'income' | 'transfer';

export function Transactions(p: { d: Data; c: Computed; onEdit: (t: Transaction) => void }) {
  const { d, c } = p;
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>('all');
  const [acc, setAcc] = useState<number | 0>(0);
  const [cat, setCat] = useState<number | 0>(0);
  const [month, setMonth] = useState<string>('');
  const [limit, setLimit] = useState(150);

  const months = useMemo(() => [...new Set(d.txs.map(t => monthKey(t.date)))].sort().reverse(), [d.txs]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const num = needle.replace(/\s/g, '').replace(',', '.');
    return d.txs.filter(t => {
      if (f === 'expense' && t.kind !== 'expense') return false;
      if (f === 'income' && t.kind !== 'income') return false;
      if (f === 'transfer' && t.kind !== 'transfer') return false;
      if (f === 'transfer' && t.amount > 0) return false; // un transfert = une ligne (côté sortie)
      if (acc && t.accountId !== acc) return false;
      if (cat && t.categoryId !== cat) return false;
      if (month && monthKey(t.date) !== month) return false;
      if (needle) {
        const hay = `${t.payee ?? ''} ${t.note ?? ''} ${t.categoryId ? c.catById.get(t.categoryId)?.name : ''} ${c.accById.get(t.accountId)?.name ?? ''}`.toLowerCase();
        const amt = (Math.abs(t.amount) / 100).toFixed(2);
        if (!hay.includes(needle) && !(num && amt.startsWith(num))) return false;
      }
      return true;
    }).sort((a, b) => b.date.localeCompare(a.date) || (b.id! - a.id!));
  }, [d.txs, q, f, acc, cat, month]);

  const total = list.reduce((s, t) => s + (t.kind === 'transfer' ? 0 : t.amount), 0);
  const shown = list.slice(0, limit);
  const byDay: Array<[string, Transaction[]]> = [];
  for (const t of shown) { const last = byDay[byDay.length - 1]; if (last && last[0] === t.date) last[1].push(t); else byDay.push([t.date, [t]]); }

  const label = (t: Transaction) => {
    const a = c.accById.get(t.accountId)?.name ?? '';
    if (t.kind === 'transfer') {
      const other = t.transferId ? d.txs.find(x => x.transferId === t.transferId && x.id !== t.id) : undefined;
      const o = other ? c.accById.get(other.accountId)?.name : '';
      return t.amount < 0 ? `${a} → ${o}` : `${o} → ${a}`;
    }
    const cn = t.kind === 'adjust' ? 'Mise à jour du solde' : t.categoryId ? c.catById.get(t.categoryId)?.name : 'Sans catégorie';
    return `${cn} · ${a}`;
  };

  return <>
    <header class="top"><h1>Transactions</h1></header>
    <input class="input" type="search" placeholder="Marchand, note, catégorie ou montant" value={q} onInput={e => setQ((e.target as HTMLInputElement).value)} style="margin-bottom:10px" />
    <div class="chips">
      {([['all', 'Tout'], ['expense', 'Dépenses'], ['income', 'Revenus'], ['transfer', 'Transferts']] as const).map(([k, l]) =>
        <button class={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{l}</button>)}
    </div>
    <div class="row" style="margin-bottom:8px">
      <select class="input" value={month} onChange={e => setMonth((e.target as HTMLSelectElement).value)} aria-label="Mois">
        <option value="">Tous les mois</option>{months.map(m => <option value={m}>{fmtMonth(m)}</option>)}
      </select>
      <select class="input" value={acc} onChange={e => setAcc(Number((e.target as HTMLSelectElement).value))} aria-label="Compte">
        <option value={0}>Tous les comptes</option>{d.accounts.map(a => <option value={a.id}>{a.name}</option>)}
      </select>
    </div>
    <select class="input" value={cat} onChange={e => setCat(Number((e.target as HTMLSelectElement).value))} aria-label="Catégorie" style="margin-bottom:8px">
      <option value={0}>Toutes les catégories</option>{d.categories.map(x => <option value={x.id}>{x.icon} {x.name}</option>)}
    </select>
    <div class="between sub" style="margin:6px 4px"><span>{list.length} transaction{list.length > 1 ? 's' : ''}</span>{f !== 'transfer' && <span>Net : {moneySigned(total)}</span>}</div>
    {list.length === 0 && <div class="empty">Aucune transaction. Touche « + » pour en ajouter une.</div>}
    {byDay.map(([day, ts]) => <>
      <div class="day">{fmtLong(day)}</div>
      <div class="card tight list">{ts.map(t => {
        const cat = t.categoryId ? c.catById.get(t.categoryId) : undefined;
        return <button class="it" onClick={() => p.onEdit(t)}>
          <div class="ic">{t.kind === 'transfer' ? '⇄' : t.kind === 'adjust' ? '✎' : cat?.icon ?? '•'}</div>
          <div class="mid"><div class="a">{t.payee || cat?.name || (t.kind === 'transfer' ? 'Transfert' : '—')}</div><div class="b">{label(t)}{t.note ? ' · ' + t.note : ''}</div></div>
          <div class={'amt' + (t.amount > 0 && t.kind !== 'transfer' ? ' pos' : '')}>{t.kind === 'transfer' ? money(Math.abs(t.amount)) : moneySigned(t.amount)}</div>
        </button>;
      })}</div>
    </>)}
    {list.length > limit && <button class="btn sec" onClick={() => setLimit(limit + 200)}>Afficher plus</button>}
  </>;
}

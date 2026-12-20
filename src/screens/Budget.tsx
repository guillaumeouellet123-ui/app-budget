import { useState } from 'preact/hooks';
import { Bar, Sheet, Field, toast, type Data } from '../ui/kit';
import { catStatus, type Computed } from '../ui/compute';
import { money0, parseMoney, centsToInput, money, pct } from '../lib/money';
import { addMonthKey, daysInMonth, fmtMonth, monthKey } from '../lib/dates';
import { paysPerMonth, spentByCategory, monthTotals } from '../lib/engine';
import { db } from '../lib/db';
import type { Category } from '../lib/types';

const GROUPS: Array<[Category['kind'], string]> = [['variable', 'Dépenses variables'], ['fixed', 'Dépenses fixes'], ['exceptional', 'Dépenses exceptionnelles']];

export function Budget(p: { d: Data; c: Computed }) {
  const { d, c } = p;
  const [month, setMonth] = useState(c.month);
  const [edit, setEdit] = useState<Category | null>(null);
  const spent = month === c.month ? c.spent : spentByCategory(d.txs, month);
  const [y, m] = month.split('-').map(Number);
  const dim = daysInMonth(y, m);
  const elapsed = month < c.month ? dim : month > c.month ? 0 : Number(c.t.slice(8));
  const pays = paysPerMonth(d.recs, month, 1).get(month) ?? 0;
  const mt = monthTotals(d.txs, month);
  const cats = d.categories.filter(x => !x.archived && x.kind !== 'income');
  const varCats = cats.filter(x => x.kind === 'variable');
  const varB = varCats.reduce((s, x) => s + catStatus(x, month, d, spent).budget, 0);
  const varS = varCats.reduce((s, x) => s + (spent.get(x.id!) ?? 0), 0);
  const unbudgeted = cats.filter(x => catStatus(x, month, d, spent).budget === 0 && (spent.get(x.id!) ?? 0) > 0);
  const totalB = cats.reduce((s, x) => s + catStatus(x, month, d, spent).budget, 0);

  return <>
    <header class="top"><h1>Budget</h1></header>
    <div class="month">
      <button onClick={() => setMonth(addMonthKey(month, -1))} aria-label="Mois précédent">‹</button>
      <span class="m">{fmtMonth(month)}{month === c.month ? '' : ''}</span>
      <button onClick={() => setMonth(addMonthKey(month, 1))} aria-label="Mois suivant">›</button>
    </div>
    {pays === 3 && <div class="banner info">💰 <span>Mois à 3 paies : décide d'avance où va la paie supplémentaire (dette, épargne).</span></div>}
    <div class="card">
      <div class="row">
        <div class="pill"><div class="l">Revenus</div><div class="v c-ok">{money0(mt.income)}</div></div>
        <div class="pill"><div class="l">Dépenses</div><div class="v">{money0(mt.expense)}</div></div>
        <div class="pill"><div class="l">Épargne</div><div class={'v ' + (mt.income - mt.expense < 0 ? 'c-bad' : '')}>{mt.savingsRate == null ? '—' : pct(mt.savingsRate * 100)}</div></div>
      </div>
      {varB > 0 && <>
        <div class="between" style="margin-top:12px"><span class="sub">Variables : {money0(varS)} sur {money0(varB)}</span><span class="sub">Jour {elapsed}/{dim}</span></div>
        <Bar ratio={varS / varB} />
        <div class="small c-muted" style="margin-top:6px">{pct(varS / varB * 100)} du budget variable utilisé pour {pct(elapsed / dim * 100)} du mois.</div>
      </>}
      {totalB === 0 && <p class="sub" style="margin:10px 0 0">Aucun budget fixé. Touche une catégorie pour lui donner un montant mensuel.</p>}
    </div>
    {GROUPS.map(([k, label]) => {
      const list = cats.filter(x => x.kind === k);
      if (!list.length) return null;
      return <div class="card"><h2>{label}</h2>
        {list.map(x => {
          const s = catStatus(x, month, d, spent);
          return <button class="cat" onClick={() => setEdit(x)}>
            <div class="between"><span>{x.icon} {x.name}</span>
              <span class={'small ' + (s.budget === 0 ? 'c-muted' : s.rest < 0 ? 'c-bad' : s.ratio >= .8 ? 'c-warn' : 'c-muted')} style="font-weight:600">
                {s.budget === 0 ? (s.spent ? money0(s.spent) + ' · sans budget' : 'Sans budget') : s.rest < 0 ? `Dépassé de ${money0(-s.rest)}` : `${money0(s.rest)} restants`}</span></div>
            {s.budget > 0 && <><Bar ratio={s.ratio} /><div class="small c-muted" style="margin-top:4px">{money0(s.spent)} sur {money0(s.budget)}</div></>}
          </button>;
        })}
      </div>;
    })}
    {unbudgeted.length > 0 && <p class="note">{unbudgeted.length} catégorie(s) avec des dépenses mais sans budget ce mois-ci.</p>}
    {edit && <BudgetEdit d={d} cat={edit} month={month} onClose={() => setEdit(null)} />}
  </>;
}

function BudgetEdit(p: { d: Data; cat: Category; month: string; onClose: () => void }) {
  const ov = p.d.budgets.find(b => b.month === p.month && b.categoryId === p.cat.id);
  const [val, setVal] = useState(centsToInput(ov ? ov.amount : p.cat.budget));
  const [scope, setScope] = useState<'all' | 'month'>(ov ? 'month' : 'all');
  // Moyenne des 3 derniers mois complets, pour suggérer un montant
  const avg = [1, 2, 3].map(i => spentByCategory(p.d.txs, addMonthKey(monthKey(p.month + '-01'), -i)).get(p.cat.id!) ?? 0).reduce((a, b) => a + b, 0) / 3;
  const save = async () => {
    const cents = parseMoney(val);
    if (cents == null || cents < 0) return toast('Montant invalide');
    if (scope === 'all') {
      await db.categories.update(p.cat.id!, { budget: cents });
      if (ov) await db.budgets.delete(ov.id!);
    } else if (ov) await db.budgets.update(ov.id!, { amount: cents });
    else await db.budgets.add({ month: p.month, categoryId: p.cat.id!, amount: cents });
    toast('Budget mis à jour'); p.onClose();
  };
  return <Sheet title={`${p.cat.icon} ${p.cat.name}`} onClose={p.onClose}>
    <Field label="Budget mensuel" hint={avg > 0 ? `Moyenne des 3 derniers mois : ${money(Math.round(avg))}` : undefined}>
      <input class="input" inputMode="decimal" value={val} onInput={e => setVal((e.target as HTMLInputElement).value)} />
    </Field>
    <div class="seg">
      <button class={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Tous les mois</button>
      <button class={scope === 'month' ? 'on' : ''} onClick={() => setScope('month')}>{fmtMonth(p.month)} seulement</button>
    </div>
    <button class="btn" onClick={save}>Enregistrer</button>
  </Sheet>;
}

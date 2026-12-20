import { Bar, Spark, type Data } from '../ui/kit';
import { catStatus, type Computed } from '../ui/compute';
import { money, money0 } from '../lib/money';
import { addDays, fmtLong, fmtShort, relDays, monthKey } from '../lib/dates';
import { monthTotals } from '../lib/engine';
import type { Nav } from '../App';
import { DebtSignals } from '../ui/DebtSignals';

export function Home(p: { d: Data; c: Computed; nav: Nav }) {
  const { d, c, nav } = p;
  const days = d.settings.lastBackup ? Math.floor((Date.now() - d.settings.lastBackup) / 864e5) : null;
  const backupLate = days === null || days >= d.settings.backupReminderDays;
  const watch = d.categories.filter(x => !x.archived && x.kind !== 'income').map(x => ({ x, s: catStatus(x, c.month, d, c.spent) }))
    .filter(o => o.s.budget > 0 && o.x.kind !== 'fixed' && o.s.spent > 0).sort((a, b) => b.s.ratio - a.s.ratio).slice(0, 3);
  const mt = monthTotals(d.txs, c.month);
  const budTotal = d.categories.filter(x => x.kind !== 'income' && !x.archived).reduce((s, x) => s + catStatus(x, c.month, d, c.spent).budget, 0);
  const next7 = c.items.filter(i => i.date <= addDays(c.t, 7));
  const overdue = c.items.filter(i => i.overdue).length;
  const debtTotal = c.debts.reduce((s, a) => s + Math.max(0, -(c.bal.get(a.id!) ?? 0)), 0);
  const low = c.active.filter(a => a.spending).some(a => (c.bal.get(a.id!) ?? 0) < 0);

  // Valeur nette des 12 derniers mois (soldes en fin de mois)
  const nwHist: number[] = [];
  const firstOpen = d.accounts.reduce((m, a) => a.openingDate < m ? a.openingDate : m, c.t);
  for (let i = 11; i >= 0; i--) {
    const end = addDays(monthKey(addDays(c.t, -30 * i)) + '-01', 31).slice(0, 7) + '-01';
    const asOf = addDays(end, -1) > c.t ? c.t : addDays(end, -1);
    if (asOf < firstOpen) continue;
    let net = 0;
    for (const a of d.accounts) {
      if (a.openingDate > asOf) continue;
      net += a.openingBalance + d.txs.filter(t => t.accountId === a.id && t.date >= a.openingDate && t.date <= asOf).reduce((s, t) => s + t.amount, 0);
    }
    nwHist.push(net);
  }

  const nwDelta = nwHist.length >= 2 ? nwHist[nwHist.length - 1] - nwHist[nwHist.length - 2] : 0;
  return <>
    <header class="top"><div><div class="sub">{fmtLong(c.t)}</div><h1>Bonjour</h1></div></header>
    {backupLate && <div class="banner">💾 <span>{days === null ? 'Aucune sauvegarde faite' : `Dernière sauvegarde il y a ${days} jours`}</span><button class="act" onClick={() => nav.go('plus', 'backup')}>Sauvegarder</button></div>}
    {overdue > 0 && <div class="banner bad">⏰ <span>{overdue} échéance{overdue > 1 ? 's' : ''} à confirmer</span><button class="act" onClick={() => nav.go('prev')}>Voir</button></div>}
    {low && <div class="banner bad">⚠️ <span>Un compte courant est à découvert.</span></div>}

    <div class="card">
      <h2>Disponible jusqu'à la paie</h2>
      <div class={'big' + (c.avail.available < 0 ? ' c-bad' : '')}>{money(c.avail.available)}</div>
      <div class="sub">{c.pay ? `Prochaine paie le ${fmtShort(c.pay)} · ${relDays(c.t, c.pay)}` : 'Ajoute ta paie dans Prévisions pour un calcul exact'}</div>
      <details style="margin-top:8px"><summary class="small c-muted">Détail du calcul</summary>
        <div class="kv"><span>Comptes courants</span><span>{money(c.avail.cash)}</span></div>
        {d.settings.includeCardsInAvailable && <div class="kv"><span>Soldes des cartes</span><span>{money(c.avail.cardsOwed)}</span></div>}
        <div class="kv"><span>Échéances d'ici la paie</span><span>{money(c.avail.planned)}</span></div>
      </details>
      <div class="row" style="margin-top:12px">
        <div class="pill"><div class="l">Dépensé ce mois</div><div class="v">{money0(mt.expense)}</div></div>
        <div class="pill"><div class="l">Budget du mois</div><div class="v">{budTotal ? money0(budTotal) : '—'}</div></div>
      </div>
    </div>

    {watch.length > 0 && <div class="card"><h2>À surveiller</h2>
      {watch.map(({ x, s }) => <button class="cat" onClick={() => nav.go('budget')}>
        <div class="between"><span>{x.icon} {x.name}</span>
          <span class={'small ' + (s.rest < 0 ? 'c-bad' : s.ratio >= .8 ? 'c-warn' : 'c-muted')} style="font-weight:600">{s.rest < 0 ? `Dépassé de ${money0(-s.rest)}` : `${money0(s.rest)} restants`}</span></div>
        <Bar ratio={s.ratio} />
      </button>)}
    </div>}

    {c.debts.length > 0 && <button class="card" style="display:block;width:100%;text-align:left" onClick={() => nav.go('plus', 'debts')}>
      <h2>Dettes</h2>
      <div class="between"><span class="mid-big c-bad">{money0(debtTotal)}</span><span class="link small">Plan de remboursement ›</span></div>
    </button>}
    {c.debts.length > 0 && <DebtSignals d={d} c={c} compact />}

    <button class="card" style="display:block;width:100%;text-align:left" onClick={() => nav.go('plus', 'accounts')}>
      <h2>Valeur nette</h2>
      <div class="between"><span class="mid-big">{money0(c.nw.net)}</span>
        {nwHist.length >= 2 ? <span class={'small ' + (nwDelta >= 0 ? 'c-ok' : 'c-bad')} style="font-weight:600">{nwDelta >= 0 ? '+' : ''}{money0(nwDelta)} ce mois</span> : <span class="small c-muted">Historique dès le mois prochain</span>}</div>
      {nwHist.length >= 2 && <Spark values={nwHist} height={70} />}
    </button>

    <div class="card"><h2>Prochains 7 jours</h2>
      {next7.length === 0 ? <div class="empty">Aucune échéance prévue.</div> :
        <div class="list">{next7.map(i => <div class="it"><div class="ic">{i.rec.categoryId ? c.catById.get(i.rec.categoryId)?.icon : '⇄'}</div>
          <div class="mid"><div class="a">{i.rec.label}</div><div class="b">{i.overdue ? 'En retard · ' : ''}{fmtShort(i.date)}</div></div>
          <div class={'amt' + (i.rec.kind === 'income' ? ' pos' : '')}>{i.rec.kind === 'income' ? '+' : '-'}{money(i.rec.amount)}</div></div>)}</div>}
    </div>
  </>;
}

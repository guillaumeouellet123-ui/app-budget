import type { Data } from './kit';
import type { Computed } from './compute';
import { debtIndicators, monthlyMin } from '../lib/debt';
import { money0, pct } from '../lib/money';
import { fmtShort } from '../lib/dates';
import { ACCOUNT_TYPES } from '../lib/types';

const LIAB = new Set(Object.entries(ACCOUNT_TYPES).filter(([, v]) => v.liability).map(([k]) => k));

export function useDebtSignals(d: Data, c: Computed) {
  const ind = debtIndicators(d.accounts, d.txs, c.t, LIAB);
  const planMin = c.debts.filter(a => a.debt?.inPlan && !a.debt.balanceUnknown && (c.bal.get(a.id!) ?? 0) < 0).reduce((s, a) => s + monthlyMin(a.debt!), 0);
  const goal = planMin + d.settings.debtExtra;
  return { ind, goal };
}

type Tone = 'ok' | 'warn' | 'bad' | '';
function Tile(p: { label: string; value: string; sub?: string; tone: Tone }) {
  return <div class="pill" style={{ borderLeft: `4px solid ${p.tone ? `var(--${p.tone})` : 'var(--line)'}` }}>
    <div class="l">{p.label}</div>
    <div class={'v' + (p.tone ? ' c-' + p.tone : '')} style="font-size:18px">{p.value}</div>
    {p.sub && <div class="l" style="margin-top:2px">{p.sub}</div>}
  </div>;
}

/** Indicateurs de remboursement, codés par couleur (vert = bonne direction). */
export function DebtSignals(p: { d: Data; c: Computed; compact?: boolean }) {
  const { ind, goal } = useDebtSignals(p.d, p.c);
  if (ind.owed === 0 && ind.startOwed === 0) return null;
  const down = ind.monthChange < 0, flat = ind.monthChange === 0;
  const streakTone: Tone = !ind.lastDraw && ind.daysSinceDraw < 7 ? '' : ind.daysSinceDraw >= 30 ? 'ok' : ind.daysSinceDraw >= 7 ? 'warn' : 'bad';
  const util = ind.utilization;
  const utilTone: Tone = util == null ? '' : util < 0.3 ? 'ok' : util < 0.7 ? 'warn' : 'bad';
  const net = ind.repaidMonth - ind.drawnMonth;
  const goalRatio = goal > 0 ? ind.repaidMonth / goal : 0;

  const tiles = [
    <Tile label="Dette ce mois" tone={flat ? '' : down ? 'ok' : 'bad'} value={flat ? 'Stable' : `${down ? '↓' : '↑'} ${money0(Math.abs(ind.monthChange))}`} sub={flat ? undefined : down ? 'en baisse' : 'en hausse'} />,
    <Tile label="Sans réemprunter" tone={streakTone} value={`${ind.daysSinceDraw} jour${ind.daysSinceDraw > 1 ? 's' : ''}`} sub={ind.lastDraw ? `dernier retrait le ${fmtShort(ind.lastDraw)}` : 'depuis le début du suivi'} />,
    <Tile label="Coût des intérêts" tone={ind.interestPerDay >= 500 ? 'bad' : ind.interestPerDay > 0 ? 'warn' : 'ok'} value={`${money0(ind.interestPerDay)} / jour`} sub={`≈ ${money0(ind.interestPerDay * 365 / 12)} par mois`} />,
    <Tile label="Crédit utilisé" tone={utilTone} value={util == null ? '—' : pct(util * 100)} sub="cible : moins de 30 %" />,
  ];

  return <div class="card">
    <h2>Indicateurs de remboursement</h2>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">{p.compact ? tiles.slice(0, 2) : tiles}</div>
    {goal > 0 && <div style="margin-top:12px">
      <div class="between small"><span>Objectif de remboursement du mois</span><b class={goalRatio >= 1 ? 'c-ok' : ''}>{money0(ind.repaidMonth)} / {money0(goal)}</b></div>
      <div class={'bar'}><i style={{ width: `${Math.min(100, goalRatio * 100)}%`, background: goalRatio >= 1 ? 'var(--ok)' : 'var(--accent)' }} /></div>
    </div>}
    {(ind.repaidMonth > 0 || ind.drawnMonth > 0) && <div class={'small ' + (net >= 0 ? 'c-ok' : 'c-bad')} style="margin-top:8px;font-weight:600">
      Ce mois : {money0(ind.repaidMonth)} remboursés, {money0(ind.drawnMonth)} réempruntés, net {net >= 0 ? '+' : '−'}{money0(Math.abs(net))}
    </div>}
    {ind.startOwed > 0 && !p.compact && <div style="margin-top:12px">
      <div class="between small"><span>Remboursé depuis le début du suivi</span><b>{pct(ind.progress * 100)}</b></div>
      <div class="bar"><i style={{ width: `${ind.progress * 100}%`, background: 'var(--ok)' }} /></div>
    </div>}
  </div>;
}

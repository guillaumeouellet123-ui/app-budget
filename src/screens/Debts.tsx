import { useState } from 'preact/hooks';
import { Bar, Field, Top, toast, type Data } from '../ui/kit';
import { debtProjection, type Computed } from '../ui/compute';
import { money, money0, parseMoney, centsToInput, pct } from '../lib/money';
import { addMonths, fmtMonthShort, fmtShortY, monthKey } from '../lib/dates';
import { simulatePlan, monthlyInterest, monthlyMin, type PlanDebt } from '../lib/debt';
import { saveSettings } from '../lib/db';
import { ACCOUNT_TYPES, type Account } from '../lib/types';
import type { TxPreset } from './TxForm';
import { DebtSignals } from '../ui/DebtSignals';

const FREQ = { monthly: '/mois', biweekly: '/2 sem.', weekly: '/sem.' } as const;

export function Debts(p: { d: Data; c: Computed; back: () => void; pay: (preset: TxPreset) => void; editAccount: (a: Account) => void }) {
  const { d, c } = p;
  const debts = c.debts;
  const owed = (a: Account) => Math.max(0, -(c.bal.get(a.id!) ?? 0));
  const total = debts.reduce((s, a) => s + owed(a), 0);
  const monthInt = debts.reduce((s, a) => s + (a.debt ? monthlyInterest(owed(a), a.debt) : 0), 0);
  const [extra, setExtra] = useState(centsToInput(d.settings.debtExtra));
  const strategy = d.settings.debtStrategy;

  const planDebts: PlanDebt[] = debts.filter(a => a.debt?.inPlan && !a.debt.balanceUnknown && owed(a) > 0).map(a => ({ id: a.id!, name: a.name, balance: owed(a), debt: a.debt! }));
  const extraC = parseMoney(extra) ?? 0;
  const base = simulatePlan(planDebts, 0, strategy, false);
  const plan = simulatePlan(planDebts, extraC, strategy, true);
  const other = simulatePlan(planDebts, extraC, strategy === 'avalanche' ? 'snowball' : 'avalanche', true);
  const freeDate = (m: number) => Number.isFinite(m) ? fmtMonthShort(monthKey(addMonths(c.t, m))) : 'jamais';
  const yrs = (m: number) => !Number.isFinite(m) ? '' : m < 12 ? `${m} mois` : `${Math.floor(m / 12)} an${m >= 24 ? 's' : ''}${m % 12 ? ` ${m % 12} mois` : ''}`;
  const minTotal = planDebts.reduce((s, x) => s + monthlyMin(x.debt), 0);

  // Retraits sur les dettes renouvelables ce mois-ci (avances, virements marge vers compte)
  const draws = d.txs.filter(t => t.date >= c.month + '-01' && t.amount < 0 && debts.some(a => a.id === t.accountId && (a.type === 'marge' || a.type === 'credit')) && t.kind === 'transfer').reduce((s, t) => s - t.amount, 0);
  const repaid = d.txs.filter(t => t.date >= c.month + '-01' && t.amount > 0 && t.kind === 'transfer' && debts.some(a => a.id === t.accountId && (a.type === 'marge' || a.type === 'credit'))).reduce((s, t) => s + t.amount, 0);

  return <>
    <Top title="Dettes" back={p.back} />
    <div class="card">
      <h2>Total dû</h2>
      <div class="big c-bad">{money(total)}</div>
      <div class="sub">Environ {money0(monthInt)} d'intérêts par mois au rythme actuel</div>
      {(draws > 0 || repaid > 0) && <div class="row" style="margin-top:12px">
        <div class="pill"><div class="l">Remboursé ce mois (cartes, marges)</div><div class="v c-ok">{money0(repaid)}</div></div>
        <div class="pill"><div class="l">Réemprunté ce mois</div><div class={'v ' + (draws > repaid ? 'c-bad' : '')}>{money0(draws)}</div></div>
      </div>}
      {draws > repaid && <p class="small c-bad" style="margin:8px 0 0">Tu retires plus que tu rembourses : la dette augmente.</p>}
    </div>

    <DebtSignals d={d} c={c} />
    {debts.map(a => {
      const o = owed(a), proj = debtProjection(a, c.bal.get(a.id!) ?? 0, c.t);
      const lim = a.debt?.creditLimit;
      return <div class="card">
        <div class="between"><b>{a.name}</b><span class="amt c-bad">{a.debt?.balanceUnknown ? 'Solde à confirmer' : money(o)}</span></div>
        <div class="small c-muted">{ACCOUNT_TYPES[a.type].label}{a.debt ? ` · ${a.debt.rate > 0 ? pct(a.debt.rate, 2) : 'taux inconnu'} · ${money(a.debt.minPayment)}${FREQ[a.debt.paymentFreq]}` : ''}</div>
        {lim ? <><Bar ratio={o / lim} /><div class="small c-muted" style="margin-top:4px">{pct(o / lim * 100)} de la limite de {money0(lim)} utilisée</div></> : null}
        {!a.debt && <p class="small c-warn">Ajoute le taux et le paiement pour voir la date de libération.</p>}
        {proj && !a.debt?.balanceUnknown && o > 0 && (proj.payable
          ? <p class="small" style="margin:8px 0 0">Au paiement actuel : libéré en <b>{fmtShortY(proj.endDate!)}</b>, {money0(proj.interest)} d'intérêts restants.</p>
          : <p class="small c-bad" style="margin:8px 0 0">Le paiement ne couvre pas les intérêts : cette dette ne diminue pas.</p>)}
        <div class="row" style="margin-top:10px">
          <button class="btn" style="padding:10px;font-size:15px" onClick={() => p.pay({ kind: 'transfer', toAccountId: a.id, amount: a.debt?.minPayment, accountId: c.active.find(x => x.spending)?.id })}>Payer</button>
          <button class="btn sec" style="padding:10px;font-size:15px" onClick={() => p.editAccount(a)}>Modifier</button>
        </div>
      </div>;
    })}
    {debts.length === 0 && <div class="empty">Aucune dette. Ajoute une carte, une marge ou un prêt dans Comptes.</div>}

    {planDebts.length > 0 && <div class="card">
      <h2>Plan de remboursement</h2>
      <div class="seg">
        <button class={strategy === 'avalanche' ? 'on' : ''} onClick={() => saveSettings({ debtStrategy: 'avalanche' })}>Avalanche</button>
        <button class={strategy === 'snowball' ? 'on' : ''} onClick={() => saveSettings({ debtStrategy: 'snowball' })}>Boule de neige</button>
      </div>
      <p class="small c-muted" style="margin-top:0">{strategy === 'avalanche' ? 'Le surplus va d’abord à la dette au taux le plus élevé : le moins d’intérêts possible.' : 'Le surplus va d’abord au plus petit solde : des victoires rapides pour garder la motivation.'} Chaque dette remboursée libère son paiement pour la suivante.</p>
      <Field label="Montant supplémentaire par mois" hint={`Paiements minimums inclus dans le plan : ${money(minTotal)} par mois`}>
        <input class="input" inputMode="decimal" value={extra} onInput={e => setExtra((e.target as HTMLInputElement).value)} onBlur={() => { const v = parseMoney(extra); if (v != null && v >= 0) saveSettings({ debtExtra: v }); else toast('Montant invalide'); }} />
      </Field>
      <div class="kv"><span>Minimums seulement</span><span>{base.payable ? `${freeDate(base.months)} · ${money0(base.interest)} d'intérêts` : 'jamais remboursé'}</span></div>
      <div class="kv"><span><b>Avec ce plan</b></span><span><b>{plan.payable ? `${freeDate(plan.months)} · ${money0(plan.interest)}` : 'jamais remboursé'}</b></span></div>
      {base.payable && plan.payable && base.interest > plan.interest && <div class="kv"><span>Économie</span><span class="c-ok">{money0(base.interest - plan.interest)} et {yrs(base.months - plan.months)} plus tôt</span></div>}
      {plan.payable && other.payable && <div class="kv"><span>Méthode {strategy === 'avalanche' ? 'boule de neige' : 'avalanche'}</span><span>{freeDate(other.months)} · {money0(other.interest)}</span></div>}
      {plan.order.length > 0 && <>
        <div class="day" style="margin-left:0">Ordre de remboursement</div>
        {plan.order.map((id, i) => <div class="kv"><span>{i + 1}. {planDebts.find(x => x.id === id)?.name}</span><span>{freeDate(plan.payoffMonth.get(id)!)}</span></div>)}
      </>}
      <p class="small c-muted">Hypothèses : taux actuels constants, aucun nouvel emprunt, paiements faits chaque mois. L'hypothèque est exclue par défaut (modifiable dans la fiche de la dette).</p>
    </div>}
  </>;
}

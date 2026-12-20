import { useState } from 'preact/hooks';
import { Field, Sheet, Top, toast, confirmBox, type Data } from '../ui/kit';
import type { Computed } from '../ui/compute';
import { money, money0, parseMoney, centsToInput, parsePercent } from '../lib/money';
import { today } from '../lib/dates';
import { db, saveSettings, logAction, requestPersistence } from '../lib/db';
import { adjustBalance } from '../lib/store';
import { exportBackupFile, exportAnalysisFile, changesSince, parseBackup, restore, shareOrDownload, summarize, type BackupPayload } from '../lib/backup';
import { transactionsCSV } from '../lib/csv';
import { ACCOUNT_TYPES, type Account, type AccountType, type Category, type DebtInfo } from '../lib/types';
import { Debts } from './Debts';
import type { TxPreset } from './TxForm';

export type PlusView = 'menu' | 'accounts' | 'debts' | 'categories' | 'backup' | 'settings';

export function Plus(p: { d: Data; c: Computed; view: PlusView; setView: (v: PlusView) => void; pay: (preset: TxPreset) => void }) {
  const { d, c, view, setView } = p;
  const [editAcc, setEditAcc] = useState<Account | 'new' | null>(null);
  const back = () => setView('menu');
  if (view === 'debts') return <>
    <Debts d={d} c={c} back={back} pay={p.pay} editAccount={a => setEditAcc(a)} />
    {editAcc && <AccountForm d={d} c={c} acc={editAcc === 'new' ? undefined : editAcc} onClose={() => setEditAcc(null)} />}
  </>;
  if (view === 'accounts') return <>
    <Accounts d={d} c={c} back={back} edit={setEditAcc} />
    {editAcc && <AccountForm d={d} c={c} acc={editAcc === 'new' ? undefined : editAcc} onClose={() => setEditAcc(null)} />}
  </>;
  if (view === 'categories') return <Categories d={d} back={back} />;
  if (view === 'backup') return <Backup d={d} back={back} />;
  if (view === 'settings') return <SettingsView d={d} back={back} />;
  const items: Array<[PlusView, string, string]> = [
    ['accounts', '🏦', `Comptes et valeur nette · ${money0(c.nw.net)}`],
    ['debts', '📉', `Dettes et plan de remboursement · ${money0(-c.nw.debts)}`],
    ['categories', '🏷️', 'Catégories'],
    ['backup', '💾', 'Sauvegarde, restauration et export'],
    ['backup', '📊', 'Exporter pour analyse par Claude'],
    ['settings', '⚙️', 'Réglages'],
  ];
  return <>
    <header class="top"><h1>Plus</h1></header>
    <div class="card tight list">{items.map(([v, i, l]) => <button class="it" onClick={() => setView(v)}><div class="ic">{i}</div><div class="mid"><div class="a">{l}</div></div><span class="chev">›</span></button>)}</div>
    <p class="note">Tes données restent sur cet appareil. Aucune n'est envoyée sur Internet.</p>
  </>;
}

function Accounts(p: { d: Data; c: Computed; back: () => void; edit: (a: Account | 'new') => void }) {
  const { c } = p;
  const groups = new Map<string, Account[]>();
  for (const a of p.d.accounts) { const g = a.archived ? 'Archivés' : ACCOUNT_TYPES[a.type].group; groups.set(g, [...(groups.get(g) ?? []), a]); }
  const order = ['Liquidités', 'Placements', 'Biens', 'Dettes', 'Archivés'];
  return <>
    <Top title="Comptes" back={p.back} />
    <div class="card"><h2>Valeur nette</h2><div class="mid-big">{money(c.nw.net)}</div>
      <div class="row" style="margin-top:10px"><div class="pill"><div class="l">Actifs</div><div class="v">{money0(c.nw.assets)}</div></div><div class="pill"><div class="l">Dettes</div><div class="v c-bad">{money0(c.nw.debts)}</div></div></div></div>
    {order.filter(g => groups.has(g)).map(g => <>
      <div class="day">{g} · {money0(groups.get(g)!.reduce((s, a) => s + (c.bal.get(a.id!) ?? 0), 0))}</div>
      <div class="card tight list">{groups.get(g)!.map(a => <button class="it" onClick={() => p.edit(a)}>
        <div class="mid"><div class="a">{a.name}{a.spending && <span class="tag">courant</span>}{a.debt?.balanceUnknown && <span class="tag warn">à confirmer</span>}</div><div class="b">{ACCOUNT_TYPES[a.type].label}{a.institution ? ' · ' + a.institution : ''}</div></div>
        <div class={'amt' + ((c.bal.get(a.id!) ?? 0) < 0 ? ' c-bad' : '')}>{money(c.bal.get(a.id!) ?? 0)}</div></button>)}</div>
    </>)}
    <button class="btn sec" style="margin-top:12px" onClick={() => p.edit('new')}>+ Ajouter un compte</button>
  </>;
}

export function AccountForm(p: { d: Data; c?: Computed; acc?: Account; onClose: () => void }) {
  const a = p.acc;
  const cur = a && p.c ? p.c.bal.get(a.id!) ?? 0 : 0;
  const [name, setName] = useState(a?.name ?? '');
  const [type, setType] = useState<AccountType>(a?.type ?? 'cheques');
  const info = ACCOUNT_TYPES[type];
  const [inst, setInst] = useState(a?.institution ?? '');
  const [bal, setBal] = useState(centsToInput(Math.abs(a ? cur : 0)));
  const [spending, setSpending] = useState(a?.spending ?? info.spending);
  const [rate, setRate] = useState(a?.debt ? String(a.debt.rate).replace('.', ',') : '');
  const [comp, setComp] = useState<DebtInfo['compounding']>(a?.debt?.compounding ?? (type === 'hypotheque' ? 'semiannual' : 'monthly'));
  const [minPay, setMinPay] = useState(a?.debt ? centsToInput(a.debt.minPayment) : '');
  const [pfreq, setPfreq] = useState<DebtInfo['paymentFreq']>(a?.debt?.paymentFreq ?? 'monthly');
  const [due, setDue] = useState(a?.debt?.dueDay ? String(a.debt.dueDay) : '');
  const [limit, setLimit] = useState(a?.debt?.creditLimit ? centsToInput(a.debt.creditLimit) : '');
  const [inPlan, setInPlan] = useState(a?.debt?.inPlan ?? type !== 'hypotheque');
  const [unknown, setUnknown] = useState(!!a?.debt?.balanceUnknown);

  const save = async () => {
    if (!name.trim()) return toast('Donne un nom au compte');
    const b = parseMoney(bal); if (b == null) return toast('Solde invalide');
    const signed = info.liability ? -Math.abs(b) : b;
    let debt: DebtInfo | undefined;
    if (info.liability) {
      const r = parsePercent(rate || '0'); const mp = parseMoney(minPay || '0');
      if (r == null) return toast('Taux invalide'); if (mp == null) return toast('Paiement invalide');
      debt = { rate: r, compounding: comp, minPayment: Math.abs(mp), paymentFreq: pfreq, dueDay: due ? Math.min(31, Math.max(1, Number(due))) : undefined, creditLimit: limit ? parseMoney(limit) ?? undefined : undefined, inPlan, balanceUnknown: unknown || undefined };
    }
    if (a?.id) {
      await db.accounts.update(a.id, { name: name.trim(), type, institution: inst || undefined, spending, debt });
      if (signed !== cur) { await adjustBalance(a.id, cur, signed); await logAction('Solde mis à jour', `${name}: ${money(cur)} → ${money(signed)}`); }
    } else {
      const order = (p.d.accounts.reduce((m, x) => Math.max(m, x.order), 0) || 0) + 1;
      await db.accounts.add({ name: name.trim(), type, institution: inst || undefined, openingBalance: signed, openingDate: today(), spending, debt, order });
    }
    toast('Compte enregistré'); p.onClose();
  };
  const archive = async () => {
    if (!a?.id) return;
    if (!(await confirmBox(a.archived ? 'Réactiver ce compte?' : 'Archiver ce compte?', a.archived ? undefined : 'Il disparaît des listes, mais son historique est conservé.', a.archived ? 'Réactiver' : 'Archiver'))) return;
    await db.accounts.update(a.id, { archived: !a.archived }); p.onClose();
  };
  return <Sheet title={a ? 'Modifier le compte' : 'Nouveau compte'} onClose={p.onClose}>
    <Field label="Nom"><input class="input" value={name} placeholder="Compte chèques Desjardins" onInput={e => setName((e.target as HTMLInputElement).value)} /></Field>
    <div class="row">
      <Field label="Type"><select class="input" value={type} onChange={e => { const t = (e.target as HTMLSelectElement).value as AccountType; setType(t); if (!a) setSpending(ACCOUNT_TYPES[t].spending); if (t === 'hypotheque') { setComp('semiannual'); setInPlan(false); } }}>
        {(Object.keys(ACCOUNT_TYPES) as AccountType[]).map(t => <option value={t}>{ACCOUNT_TYPES[t].label}</option>)}</select></Field>
      <Field label="Institution"><input class="input" value={inst} onInput={e => setInst((e.target as HTMLInputElement).value)} /></Field>
    </div>
    <Field label={info.liability ? 'Montant dû aujourd’hui' : a ? 'Solde ou valeur aujourd’hui' : 'Solde actuel'} hint={a ? 'Une modification crée un ajustement daté d’aujourd’hui; l’historique est conservé.' : undefined}>
      <input class="input" inputMode="decimal" value={bal} onInput={e => setBal((e.target as HTMLInputElement).value)} />
    </Field>
    {!info.liability && <label class="check"><input type="checkbox" checked={spending} onChange={e => setSpending((e.target as HTMLInputElement).checked)} />Compte courant (compté dans « disponible jusqu'à la paie »)</label>}
    {info.liability && <>
      <div class="row">
        <Field label="Taux annuel (%)"><input class="input" inputMode="decimal" value={rate} placeholder="20,90" onInput={e => setRate((e.target as HTMLInputElement).value)} /></Field>
        <Field label="Capitalisation"><select class="input" value={comp} onChange={e => setComp((e.target as HTMLSelectElement).value as any)}><option value="monthly">Mensuelle</option><option value="semiannual">Semestrielle (hypothèque)</option></select></Field>
      </div>
      <div class="row">
        <Field label="Paiement prévu"><input class="input" inputMode="decimal" value={minPay} onInput={e => setMinPay((e.target as HTMLInputElement).value)} /></Field>
        <Field label="Fréquence"><select class="input" value={pfreq} onChange={e => setPfreq((e.target as HTMLSelectElement).value as any)}><option value="monthly">Mensuelle</option><option value="biweekly">Aux 2 semaines</option><option value="weekly">Hebdomadaire</option></select></Field>
      </div>
      <div class="row">
        <Field label="Jour d'échéance"><input class="input" inputMode="numeric" value={due} placeholder="30" onInput={e => setDue((e.target as HTMLInputElement).value)} /></Field>
        <Field label="Limite de crédit"><input class="input" inputMode="decimal" value={limit} onInput={e => setLimit((e.target as HTMLInputElement).value)} /></Field>
      </div>
      <label class="check"><input type="checkbox" checked={inPlan} onChange={e => setInPlan((e.target as HTMLInputElement).checked)} />Inclure dans le plan de remboursement</label>
      <label class="check"><input type="checkbox" checked={unknown} onChange={e => setUnknown((e.target as HTMLInputElement).checked)} />Solde à confirmer</label>
    </>}
    <button class="btn" onClick={save}>Enregistrer</button>
    {a && <button class="btn sec" onClick={archive}>{a.archived ? 'Réactiver' : 'Archiver'}</button>}
  </Sheet>;
}

function Categories(p: { d: Data; back: () => void }) {
  const [edit, setEdit] = useState<Category | 'new' | null>(null);
  const kinds: Array<[Category['kind'], string]> = [['income', 'Revenus'], ['fixed', 'Fixes'], ['variable', 'Variables'], ['exceptional', 'Exceptionnelles']];
  return <>
    <Top title="Catégories" back={p.back} />
    {kinds.map(([k, l]) => <>
      <div class="day">{l}</div>
      <div class="card tight list">{p.d.categories.filter(c => c.kind === k).map(c => <button class="it" onClick={() => setEdit(c)}>
        <div class="ic">{c.icon}</div><div class="mid"><div class="a">{c.name}{c.archived && <span class="tag">archivée</span>}</div><div class="b">{c.budget ? `Budget ${money0(c.budget)} / mois` : 'Sans budget'}</div></div><span class="chev">›</span></button>)}</div>
    </>)}
    <button class="btn sec" style="margin-top:12px" onClick={() => setEdit('new')}>+ Ajouter une catégorie</button>
    {edit && <CategoryForm d={p.d} cat={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
  </>;
}

function CategoryForm(p: { d: Data; cat?: Category; onClose: () => void }) {
  const c = p.cat;
  const [name, setName] = useState(c?.name ?? '');
  const [icon, setIcon] = useState(c?.icon ?? '🏷️');
  const [kind, setKind] = useState<Category['kind']>(c?.kind ?? 'variable');
  const save = async () => {
    if (!name.trim()) return toast('Nom requis');
    if (c?.id) await db.categories.update(c.id, { name: name.trim(), icon: icon || '🏷️', kind });
    else await db.categories.add({ name: name.trim(), icon: icon || '🏷️', kind, budget: 0, order: p.d.categories.length });
    p.onClose();
  };
  const archive = async () => { if (c?.id) { await db.categories.update(c.id, { archived: !c.archived }); p.onClose(); } };
  return <Sheet title={c ? 'Modifier la catégorie' : 'Nouvelle catégorie'} onClose={p.onClose}>
    <div class="row"><Field label="Icône"><input class="input" value={icon} maxLength={4} onInput={e => setIcon((e.target as HTMLInputElement).value)} style="max-width:80px;text-align:center" /></Field>
      <Field label="Nom"><input class="input" value={name} onInput={e => setName((e.target as HTMLInputElement).value)} /></Field></div>
    <Field label="Type"><select class="input" value={kind} onChange={e => setKind((e.target as HTMLSelectElement).value as any)}><option value="income">Revenu</option><option value="fixed">Dépense fixe</option><option value="variable">Dépense variable</option><option value="exceptional">Dépense exceptionnelle</option></select></Field>
    <button class="btn" onClick={save}>Enregistrer</button>
    {c && <button class="btn sec" onClick={archive}>{c.archived ? 'Réactiver' : 'Archiver'}</button>}
  </Sheet>;
}

export function Backup(p: { d: Data; back?: () => void }) {
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ text: string; payload?: BackupPayload; needPass?: boolean } | null>(null);
  const [rpass, setRpass] = useState('');
  const last = p.d.settings.lastBackup;
  const [lost, setLost] = useState(0);
  const analyse = async () => {
    if (!(await confirmBox('Exporter pour analyse?', 'Le fichier n’est pas chiffré, pour que Claude puisse le lire. Envoie-le seulement dans ta conversation avec Claude, puis supprime-le de Fichiers.', 'Exporter'))) return;
    setBusy(true);
    try { const { blob, filename } = await exportAnalysisFile(); const r = await shareOrDownload(blob, filename); if (r !== 'cancelled') toast('Fichier d’analyse prêt à envoyer'); }
    catch (e: any) { toast(e.message ?? 'Erreur'); } finally { setBusy(false); }
  };

  const doExport = async (encrypted: boolean) => {
    if (encrypted && (pass.length < 8 || pass !== pass2)) return toast(pass.length < 8 ? 'Phrase de passe : 8 caractères minimum' : 'Les deux phrases ne correspondent pas');
    setBusy(true);
    try { const { blob, filename } = await exportBackupFile(encrypted ? pass : null); const r = await shareOrDownload(blob, filename); if (r !== 'cancelled') toast('Sauvegarde exportée'); }
    catch (e: any) { toast(e.message ?? 'Erreur'); } finally { setBusy(false); }
  };
  const csv = async () => {
    const content = transactionsCSV(p.d.txs, p.d.accounts, p.d.categories);
    await shareOrDownload(new Blob([content], { type: 'text/csv;charset=utf-8' }), `budget-transactions-${today()}.csv`);
  };
  const pick = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = '';
    if (!f) return;
    const text = await f.text();
    try { const pl = await parseBackup(text); setLost(pl.basedOn ? await changesSince(pl.basedOn) : 0); setPending({ text, payload: pl }); }
    catch (err: any) { if (err.message === 'NEEDS_PASSWORD') setPending({ text, needPass: true }); else toast(err.message); }
  };
  const unlock = async () => {
    try { const pl = await parseBackup(pending!.text, rpass); setLost(pl.basedOn ? await changesSince(pl.basedOn) : 0); setPending({ text: pending!.text, payload: pl }); setRpass(''); }
    catch (err: any) { toast(err.message); }
  };
  const doRestore = async () => {
    const pl = pending!.payload!;
    const hasData = p.d.txs.length + p.d.accounts.length > 0;
    const warn = lost > 0 ? ` Attention : ${lost} transaction(s) saisie(s) dans l’app depuis l’export d’analyse ne sont pas dans ce fichier et seront perdues.` : '';
    if (hasData && !(await confirmBox(pl.basedOn ? 'Appliquer la mise à jour de Claude?' : 'Remplacer toutes les données?', 'Les données actuelles de l’app seront remplacées par celles du fichier. Exporte d’abord une sauvegarde si tu veux pouvoir revenir en arrière.' + warn, 'Remplacer', true))) return;
    await restore(pl); await requestPersistence(); setPending(null); toast('Restauration terminée');
  };
  const s = pending?.payload ? summarize(pending.payload) : null;

  return <>
    {p.back ? <Top title="Sauvegarde" back={p.back} /> : null}
    <div class="card"><h2>Exporter une sauvegarde</h2>
      <p class="sub" style="margin-top:0">{last ? `Dernière sauvegarde : ${new Date(last).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'Aucune sauvegarde faite.'} Enregistre le fichier dans Fichiers ou iCloud Drive. Si tu supprimes l'app de l'écran d'accueil, tes données sont effacées : la sauvegarde est ta seule copie.</p>
      <Field label="Phrase de passe (chiffrement)" hint="Sans elle, le fichier est illisible, y compris pour toi : garde-la dans ton gestionnaire de mots de passe.">
        <input class="input" type="password" autoComplete="new-password" value={pass} onInput={e => setPass((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Confirmer la phrase de passe"><input class="input" type="password" autoComplete="new-password" value={pass2} onInput={e => setPass2((e.target as HTMLInputElement).value)} /></Field>
      <button class="btn" disabled={busy} onClick={() => doExport(true)}>Exporter (chiffrée)</button>
      <button class="btn sec" disabled={busy} onClick={csv}>Exporter les transactions (CSV pour Excel)</button>
    </div>
    <div class="card"><h2>Échanger avec Claude</h2>
      <p class="sub" style="margin-top:0">Exporte tes données au moment de ton choix et envoie le fichier dans ta conversation avec Claude. Tu recevras un rapport financier et, au besoin, un fichier de mise à jour à restaurer ci-dessous. L’app ne communique jamais d’elle-même.</p>
      {p.d.settings.lastAnalysisExport && <p class="small c-muted">Dernier export pour analyse : {new Date(p.d.settings.lastAnalysisExport).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
      <button class="btn" disabled={busy} onClick={analyse}>Exporter pour analyse</button>
    </div>
    <div class="card"><h2>Restaurer une sauvegarde ou une mise à jour</h2>
      {!pending && <label class="btn sec" style="cursor:pointer">Choisir un fichier de sauvegarde<input type="file" accept=".json,application/json" style="display:none" onChange={pick} /></label>}
      {pending?.needPass && !pending.payload && <>
        <Field label="Phrase de passe de la sauvegarde"><input class="input" type="password" value={rpass} onInput={e => setRpass((e.target as HTMLInputElement).value)} /></Field>
        <button class="btn" onClick={unlock}>Déverrouiller</button><button class="btn sec" onClick={() => setPending(null)}>Annuler</button>
      </>}
      {s && <>
        {pending?.payload?.basedOn && <div class={'banner ' + (lost > 0 ? 'bad' : 'info')}>🤝 <span>Mise à jour préparée par Claude à partir de ton export du {new Date(pending.payload.basedOn).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long' })}.{pending.payload.note ? ' ' + pending.payload.note : ''}{lost > 0 ? ` ${lost} transaction(s) saisie(s) depuis seraient perdues : fais un nouvel export d’analyse plutôt.` : ''}</span></div>}
        <div class="kv"><span>Créée le</span><span>{new Date(s.exportedAt).toLocaleString('fr-CA')}</span></div>
        <div class="kv"><span>Comptes</span><span>{s.accounts}</span></div>
        <div class="kv"><span>Transactions</span><span>{s.transactions}{s.first ? ` (${s.first} au ${s.last})` : ''}</span></div>
        <div class="kv"><span>Paiements récurrents</span><span>{s.recurrences}</span></div>
        <button class="btn" style="margin-top:12px" onClick={doRestore}>Restaurer cette sauvegarde</button>
        <button class="btn sec" onClick={() => setPending(null)}>Annuler</button>
      </>}
    </div>
  </>;
}

function SettingsView(p: { d: Data; back: () => void }) {
  const s = p.d.settings;
  const [persist, setPersist] = useState<string>('');
  const check = async () => { const r = await requestPersistence(); setPersist(r === true ? 'Stockage persistant accordé par Safari.' : r === false ? 'Stockage persistant refusé pour l’instant : les sauvegardes sont d’autant plus importantes.' : 'Non pris en charge sur cet appareil.'); };
  const wipe = async () => {
    if (!(await confirmBox('Effacer toutes les données?', 'Action irréversible. Exporte une sauvegarde avant.', 'Tout effacer', true))) return;
    if (!(await confirmBox('Dernière confirmation', 'Toutes tes données de l’app seront supprimées de cet appareil.', 'Effacer définitivement', true))) return;
    await db.delete(); location.reload();
  };
  return <>
    <Top title="Réglages" back={p.back} />
    <div class="card">
      <Field label="Apparence"><select class="input" value={s.theme} onChange={e => saveSettings({ theme: (e.target as HTMLSelectElement).value as any })}><option value="auto">Automatique (selon l'iPhone)</option><option value="light">Clair</option><option value="dark">Sombre</option></select></Field>
      <Field label="Compte par défaut de la saisie rapide"><select class="input" value={s.defaultAccountId ?? ''} onChange={e => saveSettings({ defaultAccountId: Number((e.target as HTMLSelectElement).value) || undefined })}><option value="">Automatique</option>{p.d.accounts.filter(a => !a.archived).map(a => <option value={a.id}>{a.name}</option>)}</select></Field>
      <Field label="Rappel de sauvegarde après (jours)"><input class="input" inputMode="numeric" value={String(s.backupReminderDays)} onChange={e => { const n = Number((e.target as HTMLInputElement).value); if (n >= 1 && n <= 90) saveSettings({ backupReminderDays: n }); }} /></Field>
      <label class="check"><input type="checkbox" checked={s.includeCardsInAvailable} onChange={e => saveSettings({ includeCardsInAvailable: (e.target as HTMLInputElement).checked })} />Déduire les soldes de cartes de crédit du « disponible »</label>
    </div>
    <div class="card"><h2>Stockage</h2><button class="btn sec" onClick={check}>Demander le stockage persistant</button>{persist && <p class="small c-muted">{persist}</p>}</div>
    <div class="card"><h2>Zone sensible</h2><button class="btn danger" onClick={wipe}>Effacer toutes les données</button></div>
    <p class="note">Budget · version {__APP_VERSION__}</p>
  </>;
}

declare global { const __APP_VERSION__: string; }

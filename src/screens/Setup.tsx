import { useState } from 'preact/hooks';
import { Field, toast, type Data } from '../ui/kit';
import { parseMoney } from '../lib/money';
import { addDays, today } from '../lib/dates';
import { db, saveSettings, requestPersistence } from '../lib/db';
import { seedCategories } from '../lib/store';
import { Backup } from './Plus';

/** Premier lancement : restaurer une sauvegarde ou configurer l'essentiel. */
export function Setup(p: { d: Data }) {
  const [mode, setMode] = useState<'choice' | 'restore' | 'config'>('choice');
  const [accName, setAccName] = useState('Compte chèques');
  const [bal, setBal] = useState('');
  const [pay, setPay] = useState('');
  const [payDate, setPayDate] = useState(addDays(today(), 1));

  const finish = async () => {
    const b = parseMoney(bal || '0'); const pc = parseMoney(pay || '0');
    if (b == null) return toast('Solde invalide');
    if (pc == null || pc < 0) return toast('Paie invalide');
    await seedCategories();
    const accId = await db.accounts.add({ name: accName.trim() || 'Compte chèques', type: 'cheques', openingBalance: b, openingDate: today(), spending: true, order: 0 });
    if (pc > 0) {
      const sal = await db.categories.where('kind').equals('income').first();
      await db.recurrences.add({ label: 'Paie', kind: 'income', amount: pc, accountId: accId, categoryId: sal?.id, freq: 'biweekly', start: payDate, isPay: true, auto: true, active: true, skipped: [] });
    }
    await saveSettings({ setupDone: true });
    await requestPersistence();
  };

  if (mode === 'restore') return <div class="app">
    <header class="top"><div><button class="back" onClick={() => setMode('choice')}>‹ Retour</button><h1>Restaurer</h1></div></header>
    <Backup d={p.d} />
    {p.d.accounts.length > 0 && <button class="btn" onClick={() => saveSettings({ setupDone: true })}>Commencer</button>}
  </div>;

  if (mode === 'config') return <div class="app">
    <header class="top"><div><button class="back" onClick={() => setMode('choice')}>‹ Retour</button><h1>Configuration</h1></div></header>
    <div class="card"><h2>Ton compte courant</h2>
      <Field label="Nom"><input class="input" value={accName} onInput={e => setAccName((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Solde actuel"><input class="input" inputMode="decimal" placeholder="0,00" value={bal} onInput={e => setBal((e.target as HTMLInputElement).value)} /></Field>
    </div>
    <div class="card"><h2>Ta paie (aux deux semaines)</h2>
      <Field label="Montant net"><input class="input" inputMode="decimal" placeholder="0,00" value={pay} onInput={e => setPay((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Date de la prochaine paie"><input class="input" type="date" value={payDate} onInput={e => setPayDate((e.target as HTMLInputElement).value)} /></Field>
    </div>
    <p class="sub">Tu pourras ajouter tes autres comptes, cartes, dettes et paiements récurrents ensuite. Un jeu de catégories adapté au Québec est créé automatiquement.</p>
    <button class="btn" onClick={finish}>Terminer</button>
  </div>;

  return <div class="app" style="display:flex;flex-direction:column;justify-content:center;min-height:90vh">
    <h1 style="font-size:34px;margin:0 0 6px">Budget</h1>
    <p class="sub" style="font-size:16px;margin:0 0 24px">Tes finances, sur ton iPhone seulement. Aucune donnée ne quitte l'appareil.</p>
    <button class="btn" onClick={() => setMode('config')}>Commencer la configuration</button>
    <button class="btn sec" onClick={() => setMode('restore')}>Restaurer une sauvegarde</button>
    <p class="note">Conseil : installe d'abord l'app avec Partager › « Sur l'écran d'accueil » dans Safari. Les données d'une app installée sont séparées de celles de Safari.</p>
  </div>;
}

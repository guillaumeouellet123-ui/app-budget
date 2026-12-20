import { useEffect, useState } from 'preact/hooks';
import { ConfirmHost, ToastHost, Icon, useData, toast } from './ui/kit';
import { useComputed } from './ui/compute';
import { Home } from './screens/Home';
import { Budget } from './screens/Budget';
import { Transactions } from './screens/Transactions';
import { Forecast } from './screens/Forecast';
import { Plus, type PlusView } from './screens/Plus';
import { Setup } from './screens/Setup';
import { TxForm, type TxPreset } from './screens/TxForm';
import { runAutoPostings, seedCategories } from './lib/store';
import type { Transaction } from './lib/types';

type Tab = 'home' | 'budget' | 'tx' | 'prev' | 'plus';
export interface Nav { go: (t: Tab, sub?: PlusView) => void }

const TABS: Array<[Tab, string]> = [['home', 'Accueil'], ['budget', 'Budget'], ['tx', 'Transactions'], ['prev', 'Prévisions'], ['plus', 'Plus']];

export function App(p: { updateReady: boolean; applyUpdate: () => void }) {
  const d = useData();
  const c = useComputed(d);
  const [tab, setTab] = useState<Tab>('home');
  const [plusView, setPlusView] = useState<PlusView>('menu');
  const [form, setForm] = useState<{ edit?: Transaction; preset?: TxPreset } | null>(null);

  useEffect(() => {
    const r = document.documentElement;
    if (d.settings.theme === 'auto') delete r.dataset.theme; else r.dataset.theme = d.settings.theme;
  }, [d.settings.theme]);

  useEffect(() => {
    if (!d.ready || !d.settings.setupDone) return;
    seedCategories().then(runAutoPostings).then(n => { if (n) toast(`${n} échéance${n > 1 ? 's' : ''} automatique${n > 1 ? 's' : ''} enregistrée${n > 1 ? 's' : ''}`); });
    const onVis = () => { if (document.visibilityState === 'visible') runAutoPostings(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [d.ready, d.settings.setupDone]);

  if (!d.ready) return <div class="app" />;
  if (!d.settings.setupDone) return <><Setup d={d} /><ToastHost /><ConfirmHost /></>;

  const nav: Nav = { go: (t, sub) => { setTab(t); if (t === 'plus') setPlusView(sub ?? 'menu'); window.scrollTo(0, 0); } };

  return <>
    <main class="app">
      {p.updateReady && <div class="banner info">✨ <span>Nouvelle version disponible.</span><button class="act" onClick={p.applyUpdate}>Mettre à jour</button></div>}
      {tab === 'home' && <Home d={d} c={c} nav={nav} />}
      {tab === 'budget' && <Budget d={d} c={c} />}
      {tab === 'tx' && <Transactions d={d} c={c} onEdit={t => setForm({ edit: t })} />}
      {tab === 'prev' && <Forecast d={d} c={c} />}
      {tab === 'plus' && <Plus d={d} c={c} view={plusView} setView={v => { setPlusView(v); window.scrollTo(0, 0); }} pay={preset => setForm({ preset })} />}
    </main>
    <button class="fab" aria-label="Nouvelle transaction" onClick={() => setForm({})}>+</button>
    <nav class="tabbar"><div class="in">{TABS.map(([k, l]) =>
      <button class={'tab' + (tab === k ? ' on' : '')} onClick={() => nav.go(k)} aria-current={tab === k ? 'page' : undefined}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{Icon[k === 'tx' ? 'tx' : k]}</svg>{l}
      </button>)}</div></nav>
    {form && <TxForm d={d} edit={form.edit} preset={form.preset} onClose={() => setForm(null)} />}
    <ToastHost /><ConfirmHost />
  </>;
}

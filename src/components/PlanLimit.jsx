import { useEffect, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { useI18n } from '../lib/i18n.js';
import { supabase } from '../lib/supabase.js';
import Sheet from './Sheet.jsx';

const features = { agent: 'ai_requests', flight: 'flight_lookups', share: 'invite_emails' };
const plusUrl = import.meta.env.VITE_PLUS_URL?.trim();
const checkoutReady = /^https:\/\//i.test(plusUrl ?? '');

// Only render for a confirmed account limit, never an upstream provider outage.
export default function PlanLimit({ feature }) {
  const { t } = useI18n();
  const [plans, setPlans] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.rpc('my_plan_comparison');
      if (active && !error) setPlans(data);
    }
    load().catch(() => {}); // The reset message still works without plan details.
    return () => { active = false; };
  }, []);

  const field = features[feature];
  const limit = plans?.current?.[field];
  const plus = plans?.plus?.[field];
  if (plans?.current?.name !== 'free' || !Number.isInteger(limit)) {
    return <p className="text-sm text-muted">{t(`${feature}.dailyLimit`)}</p>;
  }
  return <div className="mt-2 rounded-lg border border-line bg-raised p-3 text-sm text-fg">
    <p>{t(`planLimit.${feature}`, { limit })}</p>
    <p className="mt-1 text-xs text-muted">{t('planLimit.reset')}</p>
    {Number.isInteger(plus) && plus > limit && <>
      <button type="button" className="btn-soft mt-2 min-h-11 max-w-full whitespace-normal" onClick={() => setOpen(true)}>
        {t('planLimit.explore')} <ArrowRight size={16} className="shrink-0 rtl:-scale-x-100" aria-hidden />
      </button>
      {open && <Sheet label={t('planLimit.title')} onClose={() => setOpen(false)}>
        {close => <section className="overflow-auto p-5 text-start text-fg">
          <header className="flex items-center justify-between gap-3">
            <h2 className="display text-2xl">{t('planLimit.title')}</h2>
            <button type="button" className="icon-btn min-h-11 min-w-11" onClick={close} aria-label={t('share.close')}><X size={18} /></button>
          </header>
          <p className="mt-2 text-sm">{t(`planLimit.${feature}Plus`, { plus })}</p>
          <table className="mt-4 w-full text-sm">
            <thead><tr><th className="py-2 text-start">{t('planLimit.daily')}</th><th>{t('planLimit.free')}</th><th>{t('planLimit.plus')}</th></tr></thead>
            <tbody>{Object.entries(features).map(([name, key]) => <tr key={name} className={`border-t border-line ${key === field ? 'bg-accent-soft text-accent-ink' : ''}`}>
              <th scope="row" className="py-3 ps-1 text-start font-medium">{t(`planLimit.${name}Label`)}</th>
              <td className="tabular px-2 text-center">{plans.current[key]}</td>
              <td className="tabular px-2 text-center font-semibold">{plans.plus[key]}</td>
            </tr>)}</tbody>
          </table>
          <p className="mt-3 text-xs text-muted">{t('planLimit.requests')}</p>
          {checkoutReady ? <a href={plusUrl} target="_blank" rel="noopener noreferrer" className="btn-primary mt-5 min-h-11 w-full">{t('planLimit.upgrade')}</a>
            : <p className="mt-4 text-sm font-medium">{t('planLimit.comingSoon')}</p>}
          <button type="button" className="btn-ghost mt-2 min-h-11 w-full" onClick={close}>{t('planLimit.keepFree')}</button>
        </section>}
      </Sheet>}
    </>}
  </div>;
}

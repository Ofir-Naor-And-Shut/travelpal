import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, Cloud, Link2, MapPinned, Plane, Send, Sparkles, Users, X } from 'lucide-react';
import { useI18n } from '../lib/i18n.js';
import { supabase } from '../lib/supabase.js';
import Sheet from './Sheet.jsx';

const features = { agent: 'ai_requests', flight: 'flight_lookups', share: 'invite_emails' };
const plusUrl = import.meta.env.VITE_PLUS_URL?.trim();
const checkoutReady = /^https:\/\//i.test(plusUrl ?? '');

const benefits = [
  ['active_trips', 'trips', MapPinned],
  ['activation_days', 'switch', CalendarDays],
  ['collaborators_per_trip', 'editors', Users],
  ['storage_mb', 'storage', Cloud],
  ['links_per_trip', 'links', Link2],
  [features.agent, 'agent', Sparkles],
  [features.flight, 'flight', Plane],
  [features.share, 'share', Send],
];

function PlanComparison({ plans, highlighted }) {
  const { t } = useI18n();
  function format(field, value) {
    if (field === 'activation_days') return value === 0 ? t('planLimit.anytime') : t('planLimit.interval', { days: value });
    if (field === 'storage_mb') return value && value % 1024 === 0 ? `${value / 1024} GB` : `${value} MB`;
    return value;
  }
  return <table className="mt-3 w-full table-fixed text-sm sm:[@media(max-height:680px)]:mt-1">
    <thead><tr>
      <th scope="col" className="w-1/2 py-2 text-start text-xs font-medium text-muted">{t('planLimit.benefits')}</th>
      <th scope="col" className="text-muted">{t('planLimit.free')}</th>
      <th scope="col" className="rounded-t-lg bg-accent-soft text-accent-ink">{t('planLimit.plus')}</th>
    </tr></thead>
    <tbody>{benefits.map(([field, name, Icon]) => {
      const free = plans.current[field], plus = plans.plus[field];
      if (!Number.isInteger(free) || !Number.isInteger(plus)) return null;
      return <tr key={field} className={`border-t border-line ${field === highlighted ? 'bg-accent-soft text-accent-ink' : ''}`}>
        <th scope="row" className="py-2 pe-2 text-start font-medium sm:py-1.5 sm:[@media(max-height:680px)]:py-1">
          <span className="flex items-center gap-2"><Icon aria-hidden size={15} className="shrink-0 text-accent" />{t(`planLimit.${name}Label`)}</span>
        </th>
        <td className="tabular px-1 text-center text-muted"><bdi>{format(field, free)}</bdi></td>
        <td className="tabular bg-accent-soft px-1 text-center font-semibold text-accent-ink"><bdi>{format(field, plus)}</bdi></td>
      </tr>;
    })}</tbody>
  </table>;
}

// Only render for a confirmed account limit, never an upstream provider outage.
export default function PlanLimit({ feature }) {
  const { t } = useI18n();
  const [plans, setPlans] = useState(null);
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
    {Number.isInteger(plus) && plus > limit && <PlanOfferButton plans={plans} field={field} feature={feature} />}
  </div>;
}

export function PlanOfferButton({ plans, field, feature }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const plus = plans.plus[field];
  return <>
      <button type="button" className="btn-soft mt-2 min-h-11 max-w-full whitespace-normal" onClick={() => setOpen(true)}>
        {t('planLimit.explore')} <ArrowRight size={16} className="shrink-0 rtl:-scale-x-100" aria-hidden />
      </button>
      {open && <Sheet wide label={t('planLimit.title')} onClose={() => setOpen(false)}>
        {close => <section className="flex min-h-0 flex-col text-start text-fg">
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-2 sm:[@media(max-height:680px)]:py-0">
            <h2 className="display text-2xl">{t('planLimit.title')}</h2>
            <button type="button" className="icon-btn min-h-11 min-w-11" onClick={close} aria-label={t('share.close')}><X size={18} /></button>
          </header>
          <div tabIndex={0} role="region" aria-label={t('planLimit.benefits')}
            className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5 sm:[@media(max-height:680px)]:py-1.5">
            <p className="text-base font-semibold">{t(`planLimit.${feature}Plus`, { plus })}</p>
            <p className="mt-1 text-sm text-muted">{t('planLimit.summary')}</p>
            <PlanComparison plans={plans} highlighted={field} />
            <p className="mt-2 text-xs text-muted">{t('planLimit.requests')}</p>
            <p className="mt-2 text-sm text-muted"><strong className="font-semibold text-fg">{t('planLimit.included')}: </strong>{t('planLimit.common')}</p>
          </div>
          <footer className="flex shrink-0 flex-col items-center gap-1 border-t border-line px-4 py-2 pb-[max(.5rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-between sm:gap-3 sm:px-5">
            {checkoutReady ? <a href={plusUrl} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-11 w-full sm:w-auto">{t('planLimit.upgrade')}</a>
              : <p className="text-center text-xs font-medium text-muted sm:text-start sm:text-sm">{t('planLimit.comingSoon')}</p>}
            <button type="button" className="btn-ghost min-h-11 w-full shrink-0 sm:w-auto" onClick={close}>{t('planLimit.keepFree')}</button>
          </footer>
        </section>}
      </Sheet>}
  </>;
}

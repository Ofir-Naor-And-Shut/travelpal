import { useEffect, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { activatePlanningTrip, createPlanningTrip, undoPlanningTrip } from '../lib/planning.js';
import { setLocalOnly } from '../lib/auth.js';
import { hasSupabase } from '../lib/supabase.js';
import { useI18n } from '../lib/i18n.js';
import PlusOffer from './PlusOffer.jsx';
import Sheet from './Sheet.jsx';

const switchInterval = 30 * 24 * 60 * 60 * 1000;
const date = (time, locale) => new Date(time).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

// Always calculate from the server deadlines, including after a background tab wakes.
function useDeadlines(planning) {
  const [now, setNow] = useState(Date.now);
  const undo = +new Date(planning.undo_until);
  const next = +new Date(planning.switch_at);
  const seconds = undo > now ? Math.ceil((undo - now) / 1000) : 0;
  const waiting = next > now;
  useEffect(() => {
    if (!seconds && !waiting) return;
    const tick = () => setNow(Date.now());
    const timer = setTimeout(tick, seconds ? 1000 : Math.min(60000, next - now));
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [now, seconds, waiting, next]);
  return { seconds, waiting, next };
}

export function PlanningStatus({ planning, trips, onRequest }) {
  const { t, intlLocale } = useI18n();
  const { seconds, waiting, next } = useDeadlines(planning);
  const { plan, active_ids: ids = [], capacity, needs_selection, loading, error } = planning;
  const current = planning.replace_id ?? ids[0];
  const trip = trips.find(item => item.id === current);
  const free = plan === 'free';
  if (loading || error) return <p role="status" className="mb-5 text-sm text-muted">
    {t(loading ? 'planning.loading' : 'planning.error')}
  </p>;
  return <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 text-sm">
    <div className="min-w-0">
      <p className="font-semibold text-fg">
        {t(`planning.${plan}`, { used: ids.length, capacity })}
        {free && trip && !needs_selection && <> · <bdi className="break-words">{trip.title}</bdi></>}
      </p>
      {free && <p className="mt-1 text-muted">{needs_selection ? t('planning.downgrade')
        : waiting ? t('planning.wait', { date: date(next, intlLocale) })
          : t(current ? 'planning.available' : 'planning.rule')}</p>}
      {plan === 'plus' && planning.expires_at && <p className="mt-1 text-muted">
        {t('planning.expires', { date: date(planning.expires_at, intlLocale) })}
      </p>}
    </div>
    {free && !needs_selection && current && seconds > 0 && <button type="button" className="btn-soft min-h-11"
      onClick={() => onRequest({ undo: current })}>
      <Undo2 size={16} aria-hidden />{t('planning.undo')}
      <bdi dir="ltr" className="tabular">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</bdi>
    </button>}
    {free && (waiting || needs_selection) && <PlusOffer feature={waiting ? 'switch' : 'trips'} />}
  </section>;
}

export function PlanningDialog({ request, planning, trips, onSelect, onClose }) {
  const { t, intlLocale } = useI18n();
  const { seconds, waiting, next } = useDeadlines(planning);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [chosen, setChosen] = useState('');
  const { trip, partial, undo } = request;
  const { plan, active_ids: ids = [], capacity, needs_selection } = planning;
  const guest = plan === 'guest' && !(partial && planning.guestCanCreate);
  const free = plan === 'free';
  const full = plan === 'plus' && ids.length >= capacity;
  // Plus can also hold a reservation for a trip the user can no longer see.
  const inaccessible = plan === 'plus' && planning.replace_id && !ids.includes(planning.replace_id);
  const replace = full ? chosen : inaccessible ? planning.replace_id
    : free && !needs_selection ? planning.replace_id ?? ids[0] : null;
  const previous = trips.find(item => item.id === replace);
  const blocked = !undo && free && !needs_selection && (waiting || failure === 'cooldown');
  const issue = planning.loading ? 'loading' : planning.error ? 'error'
    : undo && !seconds ? 'expired' : failure;
  const action = undo ? 'undo' : guest ? 'register' : needs_selection ? 'choose'
    : full || replace ? 'switch' : partial ? 'create' : 'activate';
  const title = t(`planning.${guest ? 'guest' : blocked ? 'free' : action}`);

  async function confirm() {
    if (busy) return;
    if (guest) return setLocalOnly(false);
    setBusy(true);
    try {
      const response = undo ? await undoPlanningTrip(undo)
        : partial ? await createPlanningTrip(partial, replace ?? null)
          : await activatePlanningTrip(trip.id, replace ?? null);
      if (response.result !== 'active' && !(undo && response.result === 'undone')) {
        setFailure(response.result);
        return;
      }
      onClose();
      if (!undo) onSelect(response.id);
    } catch {
      setFailure('error');
    } finally {
      setBusy(false);
    }
  }

  return <Sheet label={title} blockDismiss={busy} onClose={onClose}>
    {close => <div className="space-y-3 overflow-auto p-5 text-sm text-muted">
      <h2 className="text-xl font-semibold text-fg">{title}</h2>
      {!undo && !guest && <p className="break-words font-medium text-fg"><bdi>{(trip ?? partial).title}</bdi></p>}
      {issue && <p role="alert">{t(`planning.${issue}`)}</p>}
      {!issue && (guest ? <p>{t(hasSupabase ? 'planning.guestPrompt' : 'planning.local')}</p>
        : undo ? <p>{t('planning.undoDetail')}</p>
          : blocked ? <p>{t('planning.wait', { date: date(next, intlLocale) })}</p>
            : <>
              {free && <p>{t('planning.confirm', { date: date(Date.now() + switchInterval, intlLocale) })}</p>}
              {inaccessible && <p>{t('planning.reclaim')}</p>}
              {needs_selection && <p>{t('planning.downgrade')}</p>}
              {full && <label className="block">{t('planning.replace', { capacity })}
                <select className="mt-2 block min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-fg"
                  value={chosen} onChange={event => setChosen(event.target.value)} disabled={busy}>
                  <option value="">{t('planning.select')}</option>
                  {ids.map((id, index) => <option key={id} value={id}>
                    {trips.find(item => item.id === id)?.title ?? t('planning.missing', { n: index + 1 })}
                  </option>)}
                </select>
              </label>}
              {replace && !inaccessible && <p className="break-words">{previous
                ? t('planning.previous', { name: previous.title }) : t('planning.release')}</p>}
            </>)}
      {free && !undo && (!issue || issue === 'cooldown') && <PlusOffer feature={blocked ? 'switch' : 'trips'} />}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" autoFocus className="btn-ghost min-h-11" onClick={close} disabled={busy}>{t('common.cancel')}</button>
        {!issue && !blocked && (!guest || hasSupabase) && <button type="button" className="btn-primary min-h-11 disabled:opacity-50"
          disabled={busy || (full && !ids.includes(chosen))} onClick={confirm}>
          {t(busy ? 'planning.saving' : `planning.${action}`)}
        </button>}
      </div>
    </div>}
  </Sheet>;
}

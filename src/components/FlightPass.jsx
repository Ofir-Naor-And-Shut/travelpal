import { format, isValid, parseISO } from 'date-fns';
import { useState } from 'react';
import { ChevronDown, Plane, RefreshCw, Search, Ticket } from 'lucide-react';
import { useSession } from '../lib/auth.js';
import { supabase } from '../lib/supabase.js';
import { formatDuration } from '../lib/money.js';
import { useI18n } from '../lib/i18n.js';
import { destName, setSegmentStation, updateSegment } from '../lib/store.js';
import PlaceSearchInput from './PlaceSearchInput.jsx';
import TimeField from './TimeField.jsx';
import { useEditorReadOnly } from './EditorAccess.js';
import PlanLimit from './PlanLimit.jsx';
import { isDailyLimit } from '../lib/usage.js';

const airports = ['airport'];

export function FlightPass({ segment, departureDate = segment.flight?.departureDate, from, to, summary, open }) {
  const { t, dateLocale } = useI18n();
  const flight = segment.flight ?? {};
  // Only timeline passes toggle an editor. Standalone previews and shared
  // itineraries have room for the full-size ticket.
  const compact = open != null;
  const stub = ['boarding', 'gate', 'seat'].filter(key => flight[key]);

  function endpoint(place, city, side) {
    const name = place.name || destName(city) || t(`flight.${side}`);
    const date = parseISO((side === 'departure' ? departureDate : flight.arrivalDate) || '');
    const time = flight[`${side}Time`];
    const terminal = side === 'departure' ? flight.terminal : flight.arrivalTerminal;
    const code = name.length <= 4;
    return <span className="min-w-0 space-y-0.5">
      <span className={compact ? `flex flex-wrap items-baseline gap-x-1.5 ${side === 'arrival' ? 'justify-end' : ''}` : 'block space-y-0.5'}>
        <bdi className={`block text-balance font-semibold [overflow-wrap:anywhere] ${code ? (compact ? 'text-lg leading-6' : 'text-2xl') : 'text-base'}`} title={name}>{name}</bdi>
        {time && <bdi className={`tabular block font-medium ${compact ? 'text-base' : 'text-xl'}`} dir="ltr">{time}</bdi>}
      </span>
      {isValid(date) && <span className="block text-xs text-muted">{format(date, 'd MMM yyyy', { locale: dateLocale })}</span>}
      {terminal && <span className="block text-xs font-medium text-accent-ink [overflow-wrap:anywhere]">{t('flight.terminal')} <bdi>{terminal}</bdi></span>}
    </span>;
  }

  return <span className="block w-full min-w-0 rounded-xl border border-line bg-surface text-start text-fg shadow-xs">
    <span className={`flex items-center gap-2 rounded-t-xl bg-accent px-3 text-sm font-medium text-on-accent ${compact ? 'py-1.5' : 'py-2'}`}>
      <Ticket size={17} aria-hidden />
      <span className="truncate">{flight.airline || t('flight.pass')}</span>
      <span className="ms-auto shrink-0 font-bold tracking-wide"><bdi dir="ltr">{flight.number}</bdi></span>
      {open != null && <ChevronDown aria-hidden size={17} className={`shrink-0 ${open ? 'rotate-180' : ''}`} />}
    </span>
    {flight.referenceDate && <span className="block bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent-ink">
      {t('flight.estimated', { date: format(parseISO(flight.referenceDate), 'd MMM yyyy', { locale: dateLocale }) })}
    </span>}
    <span className={`grid items-start [&>:last-child]:text-end ${compact ? 'grid-cols-[1fr_14%_1fr] gap-1 px-3 py-2' : 'grid-cols-[1fr_18%_1fr] gap-2 px-4 py-3'}`}>
      {endpoint(segment.origin, from, 'departure')}
      <span aria-hidden className="relative grid place-items-center self-center text-accent">
        <span className="absolute w-full border-t border-dashed border-accent" />
        <Plane size={compact ? 22 : 26} className="relative rotate-45 bg-surface p-0.5 rtl:-rotate-[135deg]" />
      </span>
      {endpoint(segment.destination, to, 'arrival')}
    </span>
    {(stub.length > 0 || compact || summary?.length > 0) && <span className={`relative flex flex-wrap items-center gap-x-3 border-t border-dashed border-line-strong px-4 text-xs ${compact ? 'gap-y-1 py-1.5' : 'gap-y-2 py-2'}`}>
      {['start', 'end'].map(edge => <span key={edge} aria-hidden className={`absolute -top-2 size-4 rounded-full border border-line bg-canvas ${edge === 'start' ? '-start-2' : '-end-2'}`} />)}
      {stub.length > 0 && <span className="flex grow flex-wrap justify-between gap-x-3 gap-y-1">
        {stub.map(key => <span key={key} className={`text-muted ${compact ? 'inline-flex gap-1' : 'grid'}`}>{t(`flight.${key}`)}<bdi dir="ltr" className="font-semibold text-fg rtl:text-end">{flight[key]}</bdi></span>)}
      </span>}
      {summary?.length > 0 && <span className="tabular text-muted">{summary.join(' · ')}</span>}
      {open != null && <span className="ms-auto font-medium text-accent-ink">{t(open ? 'flight.close' : 'flight.details')}</span>}
    </span>}
  </span>;
}

function Source() {
  return <a className="text-xs text-muted underline underline-offset-2" href="https://aerodatabox.com/" target="_blank" rel="noopener">AeroDataBox</a>;
}

function FlightLookup({ segment, destId, date }) {
  const { t, dateLocale } = useI18n();
  const { session } = useSession();
  const [result, setResult] = useState(null);
  const flight = segment.flight ?? {};
  const { number } = flight;
  const local = import.meta.env.LOCAL_FLIGHTS;
  const enabled = local || (import.meta.env.VITE_FLIGHT_LOOKUP === 'true' && session?.user);
  const refresh = flight.source === 'aerodatabox' && flight.lookupKey === `${number}/${date}`;
  const Icon = refresh ? RefreshCw : Search;

  async function search() {
    setResult({ loading: true });
    try {
      const body = { number, date };
      let data;
      if (local) {
        data = await fetch('/api/flight-lookup', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        }).then(r => r.json());
      } else {
        const result = await supabase.functions.invoke('flight-lookup', { body });
        data = await isDailyLimit(result.error) ? { error: 'dailyLimit' } : result.data;
      }
      setResult(data?.options?.length ? data : {
        error: data?.error || (data?.options ? 'notFound' : 'unavailable'),
      });
    } catch {
      setResult({ error: 'unavailable' });
    }
  }

  function apply(option) {
    // Only import the schedule. Keep live changes in the preview and leave
    // personal fields, attachments and costs on the existing segment.
    const { origin, destination, durationMin, distanceKm } = option;
    const next = { ...flight, ...option.flight, source: 'aerodatabox' };
    if (!option.flight.referenceDate) delete next.referenceDate;
    // Drop withdrawn provider assignments, but retain a manually entered
    // gate/terminal when the provider has no information about it.
    next.imported = {};
    for (const key of ['terminal', 'arrivalTerminal', 'gate']) {
      if (!option.flight[key] && flight[key] === flight.imported?.[key]) delete next[key];
      if (option.flight[key]) next.imported[key] = option.flight[key];
    }
    next.lookupKey = `${next.number}/${next.departureDate}`;
    updateSegment(destId, segment.id, {
      origin, destination, flight: next,
      durationMin: durationMin ?? segment.durationMin,
      distanceKm: distanceKm ?? segment.distanceKm,
    });
    setResult(null);
  }

  const timestamp = value => `${format(parseISO(value.date), 'd MMM', { locale: dateLocale })} ${value.time}`;
  if (!enabled) return flight.source === 'aerodatabox' ? <Source /> : null;
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className="btn-soft min-h-11" disabled={!number?.trim() || !date || result?.loading}
        onClick={search}><Icon size={16} aria-hidden />{t(result?.loading ? 'flight.searching' : refresh ? 'flight.refresh' : 'flight.find')}</button>
      <Source />
    </div>
    <div aria-live="polite" className="space-y-3 text-sm">
      {result?.error === 'dailyLimit' ? <PlanLimit feature="flight" />
        : result?.error && <p className="text-muted">{t(`flight.${result.error}`)}</p>}
      {result?.options?.map((option, i) => {
        const statusKey = `flight.status.${option.status}`;
        const status = t(statusKey);
        const details = [option.durationMin && formatDuration(option.durationMin),
          option.distanceKm && `${option.distanceKm} ${t('unit.km')}`, option.aircraft,
          option.baggage && `${t('flight.baggage')} ${option.baggage}`].filter(Boolean);
        return <div key={i} className="space-y-2 rounded-xl bg-raised p-3">
          <FlightPass segment={option} />
          <p><bdi>{option.originName}</bdi> {t('flight.to')} <bdi>{option.destinationName}</bdi></p>
          <p className="text-xs text-muted">{details.join(' · ')}</p>
          {option.status && <p>{t('flight.status')}: <bdi>{status === statusKey ? option.status : status}</bdi></p>}
          {option.revisedDeparture && <p>{t('flight.revisedDeparture')}: {timestamp(option.revisedDeparture)}</p>}
          {option.revisedArrival && <p>{t('flight.revisedArrival')}: {timestamp(option.revisedArrival)}</p>}
          <p className="text-xs text-muted">{t(option.flight.referenceDate ? 'flight.estimateHint' : 'flight.applyHint')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary min-h-11" onClick={() => apply(option)}>{t(option.flight.referenceDate ? 'flight.useEstimate' : 'flight.apply')}</button>
            <button type="button" className="btn-ghost min-h-11" onClick={() => setResult(null)}>{t('flight.cancel')}</button>
          </div>
        </div>;
      })}
    </div>
  </div>;
}

export function FlightFields({ segment, departureDate, destId, originBias, destinationBias }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  const flight = segment.flight ?? {};
  // Keep airport-local dates independent: overnight and date-line flights
  // cannot be reconstructed from duration or the browser's time zone.
  function set(key, value) {
    updateSegment(destId, segment.id, { flight: { ...flight, [key]: value } });
  }

  function field(key, length = 8) {
    const date = key.endsWith('Date');
    const code = !date && key !== 'airline';
    return <label className="grid min-w-0 gap-1 text-xs text-muted">
      {t(key === 'terminal' ? 'flight.departureTerminal' : `flight.${key}`)}
      <input readOnly={readOnly} className="field min-w-0 px-1.5!" type={date ? 'date' : 'text'} dir={code ? 'ltr' : 'auto'}
        value={key === 'departureDate' ? departureDate : flight[key] ?? ''} maxLength={length} autoComplete="off"
        placeholder={key === 'number' ? 'LY 315' : undefined}
        onChange={e => set(key, code ? e.target.value.toUpperCase() : e.target.value)} />
    </label>;
  }
  function time(key) {
    return <TimeField label={t(`flight.${key}`)} value={flight[key]} onChange={value => set(key, value)}
      className="min-w-0 gap-1 [&>span]:text-xs [&>span]:text-muted [&>input]:px-1.5" />;
  }
  function airport(end, center, side) {
    const label = t(`flight.${side}Airport`);
    return <div className="min-w-0 text-xs text-muted">{label}
        <PlaceSearchInput value={segment[end]} center={center} types={airports} label={label}
          placeholder={t('flight.airport')} className="mt-1 [&_input]:text-base! lg:[&_input]:text-sm!"
          onChange={place => setSegmentStation(destId, segment.id, end, place)} />
    </div>;
  }
  return <div className="@container space-y-3 py-2">
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-2">{field('number', 10)}{field('departureDate')}</div>
    {!readOnly && <FlightLookup key={`${flight.number}/${departureDate}`} date={departureDate} segment={segment} destId={destId} />}
    {field('airline', 64)}
    <div className="grid gap-3 @[490px]:grid-cols-2">
      {airport('origin', originBias, 'departure')}
      {airport('destination', destinationBias, 'arrival')}
    </div>
    <div className="grid grid-cols-2 gap-2 @[390px]:grid-cols-[1fr_1fr_1.6fr]">
      {time('departureTime')}{time('arrivalTime')}
      <div className="col-span-2 @[390px]:col-span-1">{field('arrivalDate')}</div>
    </div>
    <p className="text-xs text-muted">{t('flight.local')}</p>
    <div className="grid grid-cols-2 gap-2 border-t border-dashed border-line-strong pt-3">
      {field('terminal')}{field('arrivalTerminal')}
    </div>
    <div className="grid grid-cols-3 gap-2">
      {time('boarding')}{field('gate')}{field('seat', 12)}
    </div>
  </div>;
}

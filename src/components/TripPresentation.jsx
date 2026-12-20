import { useMemo, useRef, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { ArrowRight, Bed, CalendarDays, Ticket } from 'lucide-react';
import { destCountry, destName, effectiveLastStop, formatDay, isPlaced, legOf, tripDays, tripStats, withDates } from '../lib/store.js';
import { formatDuration, formatMoney } from '../lib/money.js';
import { useI18n } from '../lib/i18n.js';
import { legacySections, stayFor } from '../lib/tripSections.js';
import { RouteMap } from './TripPreview.jsx';
import { TransportIcon } from './TransportLeg.jsx';
import { FlightPass } from './FlightPass.jsx';
import { flightTickets } from '../lib/flightTickets.js';
import TripAvatar from './TripAvatar.jsx';
import Wordmark from './Wordmark.jsx';
import AppControls from './AppControls.jsx';

// The owner preview and the public page render the same itinerary. Only
// public photos are eligible, never a private IndexedDB or Storage reference.
function publicPhoto(url) {
  return url?.startsWith('https://images.pexels.com/') ? url : '';
}

function Empty() {
  const { t } = useI18n();
  return <p className="text-sm text-muted">{t('shared.empty')}</p>;
}

function StayList({ days, price }) {
  const { t } = useI18n();
  const stays = [];
  for (const day of days) {
    const stay = stayFor(day);
    if (!stay?.name && !stay?.address) continue;
    const last = stays.at(-1);
    const rate = price(stay.cost);
    if (last && last.dest === day.dest && last.end === day.nightIndex &&
        last.name === stay.name && last.address === stay.address && last.rate === rate) {
      last.end++;
    } else {
      stays.push({ ...stay, key: day.key, dest: day.dest, start: day.date, end: day.nightIndex + 1, rate });
    }
  }
  if (!stays.length) return <Empty />;
  return <ul className="grid gap-3 @2xl:grid-cols-2">
    {stays.map(stay => {
      const checkout = addDays(stay.dest.startDate, stay.end);
      return <li key={stay.key} className="card space-y-2 p-5">
        <p className="flex items-center gap-2 text-sm text-muted"><Bed size={17} /> <bdi>{destName(stay.dest)}</bdi></p>
        <h3 className="display text-xl"><bdi>{stay.name || t('plan.accommodationCol')}</bdi></h3>
        <p className="tabular text-sm">{formatDay(stay.start)} – {formatDay(checkout)}</p>
        {stay.address && <p className="text-sm text-muted"><bdi>{stay.address}</bdi></p>}
        {stay.rate && <p className="text-sm font-medium text-accent">{stay.rate} {t('budget.perNight')}</p>}
      </li>;
    })}
  </ul>;
}

function TransportList({ trip, stops, price }) {
  const { t } = useI18n();
  const route = [trip.origin, ...stops, effectiveLastStop(trip)].filter(Boolean);
  const legs = route.slice(0, -1).flatMap((stop, index) => {
    const segments = legOf(stop).filter(segment => segment.mode !== 'none');
    return segments.length ? [{ from: stop, to: route[index + 1], segments }] : [];
  });
  if (!legs.length) return <Empty />;
  return <ol className="space-y-3">
    {legs.map(({ from, to, segments }) => (
      <li key={from.id} className="card px-5 py-4">
        <h3 className="display mb-2 flex flex-wrap items-center gap-2 text-xl">
          <bdi>{destName(from) || t('budget.origin')}</bdi><ArrowRight size={17} className="rtl:-scale-x-100" /><bdi>{destName(to) || t('budget.lastStop')}</bdi>
        </h3>
        <ol className="divide-y divide-line">
          {segments.map(segment => <li key={segment.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <TransportIcon mode={segment.mode} size={18} />
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium">{t(`mode.${segment.mode}`)}</p>
              <p className="text-muted"><bdi>{[segment.origin?.name, segment.destination?.name].filter(Boolean).join(' – ')}</bdi></p>
            </div>
            <span className="tabular text-muted">{[
              segment.durationMin ? formatDuration(segment.durationMin) : '',
              segment.distanceKm ? `${segment.distanceKm} ${t('unit.km')}` : '', price(segment.cost),
            ].filter(Boolean).join(' · ')}</span>
          </li>)}
        </ol>
      </li>
    ))}
  </ol>;
}

function DayList({ days, show, price }) {
  const { t } = useI18n();
  if (!days.length) return <Empty />;
  return <ol className="space-y-4">
    {days.map((day, index) => {
      const items = [
        ...(show('itinerary') ? day.entry.attractions.map(item => ({ item, booking: false })) : []),
        ...(show('reservations') ? day.entry.reservations.map(item => ({ item, booking: true })) : []),
      ].sort((a, b) => (a.item.time || '99').localeCompare(b.item.time || '99'));
      if (!show('itinerary') && !items.length) return null;
      return <li key={day.key} className="card overflow-hidden">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-accent-soft px-5 py-3 text-accent-ink">
          <span className="text-sm font-medium">{t('day.number', { n: index + 1 })}</span>
          <h3 className="display text-xl"><bdi>{destName(day.dest)}</bdi></h3>
          <span className="tabular ms-auto text-sm">{formatDay(day.date)}</span>
        </header>
        {!items.length && <p className="px-5 py-4 text-sm text-muted">{t('pdf.noPlans')}</p>}
        <ul className="divide-y divide-line px-4 @lg:px-5">
          {items.map(({ item, booking }) => (
            <li key={item.id} className="flex items-start gap-3 py-4">
              <span className="tabular w-11 shrink-0 text-sm font-semibold text-accent" dir="ltr">{item.time || '—'}</span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium"><bdi>{item.name || t(booking ? 'pdf.reservation' : 'pdf.attraction')}</bdi></p>
                {booking && <p className="flex items-center gap-1 text-xs text-muted"><Ticket size={14} />{t('pdf.reservation')}</p>}
                {item.address && <p className="text-sm text-muted"><bdi>{item.address}</bdi></p>}
                {item.openingHours && <p className="text-sm text-muted">{t('shared.hours')}: <bdi>{item.openingHours}</bdi></p>}
                {/^https?:\/\//i.test(item.website) && <a className="inline-flex min-h-11 items-center text-sm text-accent underline" href={item.website} target="_blank" rel="noreferrer">{t('shared.website')}</a>}
              </div>
              <span className="tabular text-sm">{price(item.cost)}</span>
            </li>
          ))}
        </ul>
      </li>;
    })}
  </ol>;
}

function Spending({ trip }) {
  const { t } = useI18n();
  // The server supplies aggregates so a budget can be shared without the
  // related hotels, bookings or individual expense descriptions.
  const stats = trip.budgetTotals ?? tripStats(trip);
  const categories = ['sleeping', 'transport', 'attractions', 'reservations'].filter(key => stats[key] != null);
  if (stats.general) categories.push('general');
  return <div className="card p-6">
    <p className="text-sm text-muted">{t('budget.total')}</p>
    <p className="tabular mt-2 text-4xl font-medium text-accent">{formatMoney(stats.total, trip.currency)}</p>
    <dl className="mt-4 grid gap-x-8 @2xl:grid-cols-2">
      {categories.map(key => <div key={key} className="flex items-center gap-3 border-t border-line py-3 text-sm">
        <dt className="flex flex-1 items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: `var(--color-cat-${key}, var(--c-muted))` }} />{t(`budget.${key === 'reservations' ? 'reserved' : key}`)}</dt>
        <dd className="tabular font-medium">{formatMoney(stats[key], trip.currency)}</dd>
      </div>)}
    </dl>
  </div>;
}

export default function TripPresentation({ trip, presentation, preview = false }) {
  const { t, dateLocale } = useI18n();
  const { sections = legacySections, presenter, message } = presentation ?? {};
  const show = id => sections.includes(id);
  const price = amount => show('budget') && amount ? formatMoney(amount, trip.currency) : '';
  const stops = useMemo(() => withDates(trip), [trip]);
  const placed = useMemo(() => stops.map((stop, i) => ({ ...stop, routeNumber: i + 1 })).filter(isPlaced), [stops]);
  const days = useMemo(() => tripDays(trip, stops), [trip, stops]);
  const [active, setActive] = useState(null);
  const headings = useRef({});
  const cover = show('photos') && (publicPhoto(trip.photoUrl) || (show('destinations') && stops.map(d => publicPhoto(d.photoUrl)).find(Boolean)));
  const parts = [];
  function add(key, content, title = t(`sections.${key}`)) {
    parts.push({ key, content, title });
  }
  if (show('map') && placed.length) add('map', <>
    <RouteMap stops={placed} active={active} className="h-60 @2xl:h-96" />
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
      {placed.map((stop, index) => <button key={stop.id} type="button" aria-pressed={active === index}
        onClick={() => setActive(index)} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm">
        <span className={`grid size-7 place-items-center rounded-full ${active === index ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent-ink'}`}>{stop.routeNumber}</span>
        <bdi>{destName(stop)}</bdi>
      </button>)}
    </div>
  </>);
  if (show('destinations')) add('destinations', stops.length ? <ol className="grid gap-3 @2xl:grid-cols-2">
    {stops.map((stop, i) => <li key={stop.id} className="card flex items-center gap-4 p-4">
      <div className="photo-panel grid size-20 shrink-0 place-items-center rounded-lg">
        {show('photos') && publicPhoto(stop.photoUrl) && <TripAvatar trip={{photoUrl: stop.photoUrl}} cover fallback={null} />}
        <span className="absolute grid size-8 place-items-center rounded-full bg-surface text-sm font-medium text-fg">{i+1}</span>
      </div>
      <div className="min-w-0">
        <h3 className="display text-city"><bdi>{destName(stop)}</bdi></h3>
        <p className="text-sm text-muted">{[destCountry(stop), stop.nights === 1 ? t('planner.oneNight') : t('picker.nights', {count: stop.nights})].filter(Boolean).join(' · ')}</p>
        <p className="tabular mt-1 text-sm">{formatDay(stop.startDate)} – {formatDay(stop.endDate)}</p>
      </div>
    </li>)}
  </ol> : <Empty />);
  if (show('itinerary') || show('reservations')) {
    const hasDays = show('itinerary') || days.some(day => day.entry.reservations.length);
    add('itinerary', hasDays ? <DayList days={days} show={show} price={price} /> : <Empty />,
      t(show('itinerary') ? 'tab.dayByDay' : 'sections.reservations'));
  }
  if (show('transport')) add('transport', <TransportList trip={trip} stops={stops} price={price} />);
  if (show('flights')) {
    const tickets = preview ? flightTickets(trip, stops) : trip.flightTickets ?? [];
    if (tickets.length) add('flights', <>
      <ol className="grid gap-5 @2xl:grid-cols-2">
        {tickets.map((segment, i) => <li key={i} className="min-w-0">
          <FlightPass segment={segment} summary={[
            segment.durationMin ? formatDuration(segment.durationMin) : '',
            segment.distanceKm ? `${segment.distanceKm} ${t('unit.km')}` : '', price(segment.cost),
          ].filter(Boolean)} />
        </li>)}
      </ol>
      {tickets.some(ticket => ticket.flight.source === 'aerodatabox') && <a className="mt-2 inline-block text-xs text-muted underline" href="https://aerodatabox.com/" target="_blank" rel="noopener">AeroDataBox</a>}
    </>);
  }
  if (show('stays')) add('stays', <StayList days={days} price={price} />);
  if (show('notes')) {
    const notes = stops.filter(stop => stop.notes?.trim());
    add('notes', notes.length ? <ul className="space-y-3">{notes.map(stop => <li key={stop.id} className="card p-5">
      <h3 className="display text-xl"><bdi>{destName(stop)}</bdi></h3>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed" dir="auto">{stop.notes}</p>
    </li>)}</ul> : <Empty />);
  }
  if (show('budget')) add('budget', <Spending trip={trip} />);

  return (
    <article className="@container mx-auto max-w-5xl px-gutter py-5 pb-16 text-fg [overflow-wrap:anywhere] lg:pt-8">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Wordmark compact />
          <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent-ink">{t('shared.badge')}</span>
        </div>
        {!preview && <AppControls />}
      </header>
      <div className={`photo-panel flex flex-col justify-end ${cover ? 'min-h-64 @2xl:min-h-96' : 'min-h-48'}`}>
        {cover && <div className="absolute inset-0 -z-10"><TripAvatar trip={{ photoUrl: cover }} cover fallback={null} /></div>}
        <div className="photo-caption relative!">
          {presenter && <p className="mb-3 text-sm font-medium">{t('shared.by', { name: presenter })}</p>}
          <h1 className="text-display font-medium">{trip.title || t('pdf.untitledTrip')}</h1>
          <p className="tabular mt-4 flex items-center gap-2 text-sm"><CalendarDays size={17} />
            {format(parseISO(trip.startDate), 'PP', {locale: dateLocale})} – {format(parseISO(trip.endDate), 'PP', {locale: dateLocale})}
          </p>
        </div>
      </div>
      {message && <p className="my-6 whitespace-pre-wrap border-s-2 border-brass ps-5 text-base leading-relaxed" dir="auto">{message}</p>}
      {parts.length > 1 && <nav aria-label={t('shared.menu')} className="mt-5 flex flex-wrap gap-x-1 border-b border-line pb-3">
        {parts.map(({ key, title }) => <button type="button" key={key} className="btn-ghost min-h-11 px-2 text-start" onClick={() => {
          headings.current[key].focus({ preventScroll: true });
          headings.current[key].scrollIntoView({ block: 'start' });
        }}>{title}</button>)}
      </nav>}
      {parts.map(({ key, content, title }) => <section key={key} className="mt-9">
        <h2 tabIndex={-1} ref={el => { headings.current[key] = el; }} className="display mb-4 flex scroll-mt-4 items-center gap-3 text-2xl font-medium @2xl:text-3xl">
          <span className="h-px w-7 bg-brass" aria-hidden />{title}
        </h2>
        {content}
      </section>)}
    </article>
  );
}

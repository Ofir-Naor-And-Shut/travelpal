import { useLayoutEffect, useMemo, useState } from 'react';
import { ArrowRight, MessageCircle, Moon, Route, X } from 'lucide-react';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import DirectionalPolyline from './DirectionalPolyline.jsx';
import L from 'leaflet';
import { arcPoints } from '../lib/arc.js';
import { useI18n } from '../lib/i18n.js';
import { minimalMap } from '../lib/minimalMap.js';
import { visitPins } from '../lib/visitPins.js';
import { placeVisitIcon } from '../lib/leafletVisit.js';
import { CURRENCIES } from '../lib/store.js';
import Sheet from './Sheet.jsx';
import Pip from './Pip.jsx';

// A native dialog is hidden until showModal(). Fit once it has a size and
// again when the map moves above the itinerary on a narrow screen.
function FitRoute({ points, padding }) {
  const map = useMap();
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      map.fitBounds(points, { padding: [padding, 35], maxZoom: 10, animate: false });
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, points, padding]);
  return null;
}

export function RouteMap({ stops, active, className = 'h-[clamp(9rem,24dvh,14rem)] sm:h-auto' }) {
  const { rtl } = useI18n();
  const pins = visitPins(stops, 48, rtl);
  const points = useMemo(() => stops.map(d => [d.lat, d.lng]), [stops]);
  return (
    <div dir="ltr" aria-hidden="true" className={`relative isolate overflow-hidden rounded-2xl bg-raised ${className}`}>
      <MapContainer className="map-paper absolute inset-0 size-full" center={points[0]} zoom={5} zoomSnap={0.1}
        attributionControl={false} zoomControl={false} keyboard={false} dragging={false} touchZoom={false}
        doubleClickZoom={false} scrollWheelZoom={false} boxZoom={false}>
        <FitRoute points={points} padding={Math.max(35, ...pins.map(pin => Math.abs(pin.x) + 24))} />
        <TileLayer url={minimalMap.url} />
        <TileLayer url={minimalMap.referenceUrl} />
        {points.slice(1).map((point, i) => (
          <DirectionalPolyline key={i} positions={arcPoints(points[i], point)} interactive={false} smoothFactor={0}
            pathOptions={{ color: 'var(--c-accent)', weight: 3, dashArray: '6 6' }} />
        ))}
        {points.map((point, i) => (
          <Marker key={i} position={point} keyboard={false} interactive={false} zIndexOffset={i === active ? 1000 : 0}
            icon={placeVisitIcon(L.divIcon({ className: '', iconSize: [32, 32], html: `<span class="pin ${i === active ? 'pin-active' : ''}">${Number.isInteger(stops[i].routeNumber) ? stops[i].routeNumber : i + 1}</span>` }), pins[i])} />
        ))}
      </MapContainer>
      <span className="absolute bottom-0 end-0 z-[500] rounded-ss-lg bg-surface/90 px-2 py-0.5 text-xs text-muted">{minimalMap.attribution}</span>
    </div>
  );
}

export default function TripPreview({ draft, online, currency, onCurrencyChange, onRefine, onCreate }) {
  const { t } = useI18n();
  const [active, setActive] = useState(0);
  const stops = draft.destinations;
  const nights = stops.reduce((total, d) => total + d.nights, 0);
  const duration = count => count === 1 ? t('planner.oneNight') : t('picker.nights', { count });
  return (
    <Sheet centered label={`${t('planner.preview')}: ${draft.title}`} onClose={onRefine}>
      {close => <>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
          <header className="mb-3 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:mb-4">
            <Pip size={44} />
            <h2 className="display text-2xl font-medium [overflow-wrap:anywhere] sm:text-3xl"><bdi>{draft.title}</bdi></h2>
            <button type="button" className="icon-btn size-11! shrink-0" aria-label={t('photo.close')} onClick={close}><X size={20} /></button>
            <div className="col-span-full flex flex-wrap items-center gap-x-3 text-sm text-muted sm:col-start-2 sm:gap-x-5">
                <span className="inline-flex items-center gap-1.5"><Route size={16} aria-hidden />{stops.length === 1 ? t('planner.oneStop') : t('picker.stops', { count: stops.length })}</span>
                <span className="inline-flex items-center gap-1.5"><Moon size={15} aria-hidden />{duration(nights)}</span>
                <select aria-label={t('header.currency')} value={currency} onChange={e => onCurrencyChange(e.target.value)}
                  className="min-h-11 cursor-pointer rounded-lg bg-surface px-1 font-medium text-accent hover:bg-raised">
                  {CURRENCIES.map(({ code, symbol }) => <option key={code} value={code}>{code} {symbol}</option>)}
                </select>
            </div>
          </header>
          <div className="grid gap-3 sm:h-[clamp(16rem,43dvh,26rem)] sm:grid-cols-2 sm:gap-5">
            <RouteMap stops={stops} active={active} />
            <ol className="min-w-0 sm:overflow-y-auto sm:pe-1">
              {stops.map((stop, i) => (
                <li key={i} className="relative py-0.5">
                  {i < stops.length - 1 && <span aria-hidden className="absolute start-6 top-1/2 h-full border-s border-dashed border-line-strong" />}
                  <button type="button" aria-pressed={i === active} onClick={() => setActive(i)} onFocus={() => setActive(i)}
                    className={`relative flex w-full items-center gap-3 rounded-xl px-2 py-3 text-start focus-visible:-outline-offset-2 ${i === active ? 'bg-accent-soft text-accent-ink' : 'hover:bg-raised'}`}>
                    <span className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums ${i === active ? 'bg-accent text-on-accent' : 'border border-line-strong bg-surface'}`}>{i + 1}</span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <bdi className="display block text-xl font-medium">{stop.name}</bdi>
                      {stop.country && stop.country !== stop.name && <bdi className="block text-sm text-muted">{stop.country}</bdi>}
                    </span>
                    <span className="text-sm font-medium tabular-nums">{stop.nights ? duration(stop.nights) : t('planner.dayStop')}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <footer className="shrink-0 border-t border-line bg-surface p-4 sm:px-6">
          {!online && <p role="status" className="mb-2 text-sm text-muted">{t('agent.offline')}</p>}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
            <button type="button" className="btn-soft" onClick={close}><MessageCircle size={18} />{t('planner.refine')}</button>
            <button type="button" className="btn-primary" disabled={!online} onClick={onCreate}>{t('planner.createOpen')}<ArrowRight size={18} className="rtl:-scale-x-100" /></button>
          </div>
        </footer>
      </>}
    </Sheet>
  );
}

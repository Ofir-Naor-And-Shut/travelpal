import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useReducedMotion } from 'framer-motion';
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import { Flag, Focus, Home, Minus, Plus, X } from "lucide-react";
import { TransportIcon } from "./TransportLeg.jsx";
import DirectionalPolyline from './DirectionalPolyline.jsx';
import { arcPoints, splitArc } from "../lib/arc.js";
import {
  TRANSPORT_MODES,
  formatDay,
  isPlaced,
  legOf,
  modeColor,
  destName,
} from "../lib/store.js";
import { hasGoogleKey } from "../lib/googlePlaces.js";
import { useI18n } from "../lib/i18n.js";
import { useTheme } from "../lib/theme.js";
import { minimalMap } from '../lib/minimalMap.js';
import { visitPins } from '../lib/visitPins.js';
import { placeVisitIcon } from '../lib/leafletVisit.js';

/**
 * Basemaps. "Streets" (OSM standard) leads as the most familiar, legible
 * default; "Minimal" (Wikimedia) is the lighter, decluttered alternative.
 * Both are genuinely key-free — CARTO's raster CDN, used here previously,
 * started requiring a paid API key and now serves a watermarked placeholder
 * tile without one.
 *
 * `darkUrl` swaps in a natively dark tileset where one exists, which reads far
 * better than dimming a light one with a CSS filter.
 */
const BASEMAPS = [
  {
    id: "voyager",
    key: "map.streets",
    // CARTO's raster CDN now requires a paid API key (serves a watermarked
    // placeholder tile without one) — the official OSM tile server is the
    // key-free replacement.
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    maxZoom: 19,
    attribution: "© OpenStreetMap contributors",
  },
  minimalMap,
  {
    id: "terrain",
    key: "map.terrain",
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    subdomains: "abc",
    maxZoom: 17,
    attribution: "© OpenTopoMap · © OpenStreetMap",
  },
  {
    id: "satellite",
    key: "map.satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    subdomains: "abc",
    maxZoom: 19,
    attribution: "© Esri · Maxar · Earthstar Geographics",
  },
];

// A separate, non-Leaflet entry: picking it swaps the whole map surface for
// the Google Maps JS API instead of adding a tile layer. Google's terms don't
// allow pulling its raster tiles into a third-party map library directly, so
// this is the only way to offer it — gated on a key being present at all,
// same graceful-degradation rule as Google Places search.
const GOOGLE_BASEMAP = { id: "google", key: "map.google", google: true };

const STYLE_KEY = "project-travel:basemap";

// Code-split: @vis.gl/react-google-maps (and the Maps JS SDK it loads) should
// only ever be downloaded by someone who actually has a Google key configured.
const GoogleTripMap = lazy(() => import("./GoogleTripMap.jsx"));

const SPRITE_ID = (mode) => `mode-icon-${mode}`;
const ORIGIN_SPRITE_ID = "origin-pin-icon";
const LAST_STOP_SPRITE_ID = "last-stop-pin-icon";

/**
 * Off-screen copies of the mode icons that the Leaflet badges point at.
 *
 * Leaflet icons are HTML strings, not React nodes. Rendering lucide components
 * to markup would mean pulling `react-dom/server` into the browser bundle —
 * ~58 kB gzipped for six glyphs. Referencing one hidden copy per mode with
 * `<use>` costs nothing extra and keeps the map badges and the itinerary pills
 * drawing from the same icon set.
 */
function ModeIconSprite() {
  return (
    <svg width="0" height="0" aria-hidden className="absolute">
      {TRANSPORT_MODES.map((m) => (
        <TransportIcon
          key={m.id}
          id={SPRITE_ID(m.id)}
          mode={m.id}
          size={24}
          strokeWidth={2.4}
        />
      ))}
      <Home id={ORIGIN_SPRITE_ID} size={24} strokeWidth={2.4} />
      <Flag id={LAST_STOP_SPRITE_ID} size={24} strokeWidth={2.4} />
    </svg>
  );
}

function modeBadgeIcon(mode, color, small) {
  const box = small ? 22 : 26;
  const glyph = small ? 12 : 14;

  return L.divIcon({
    className: "",
    // `currentColor` inside the referenced icon resolves against this element.
    html:
      `<div class="leg-badge" style="color:${color};width:${box}px;height:${box}px">` +
      `<svg viewBox="0 0 24 24" width="${glyph}" height="${glyph}">` +
      `<use href="#${SPRITE_ID(mode)}"/></svg></div>`,
    iconSize: [box, box],
    iconAnchor: [box / 2, box / 2],
    popupAnchor: [0, -box / 2],
  });
}

/**
 * Popup body for a link. The headline is the two destinations, because that is
 * what the line actually connects; stations sit underneath as detail.
 */
function LegSummary({ leg, t }) {
  const origin = leg.station?.origin;
  const destination = leg.station?.destination;

  return (
    <>
      <p className="text-sm font-medium">
        {leg.from.name} → {leg.to.name}
      </p>
      <p className="text-xs text-muted">
        {t(`mode.${leg.mode}`)}
      </p>
      {(origin || destination) && (
        <p className="mt-0.5 text-xs text-muted">
          {origin || "—"} → {destination || "—"}
        </p>
      )}
    </>
  );
}

function numberedIcon(index, active, dark, small = false, clickable = false) {
  const classes = [
    "pin",
    small && "pin-sm",
    active && "pin-active",
    dark && "pin-on-dark",
    clickable && "pin-clickable",
  ]
    .filter(Boolean)
    .join(" ");

  return L.divIcon({
    className: "",
    html: `<div class="${classes}">${index + 1}</div>`,
    iconSize: small ? [26, 26] : [32, 32],
    iconAnchor: small ? [13, 13] : [16, 16],
    popupAnchor: [0, small ? -14 : -18],
  });
}

/**
 * The trip's optional starting point — dashed and toneless rather than
 * numbered, since it isn't a stop in the itinerary.
 */
function originIcon(active, dark) {
  const classes = [
    "pin",
    "pin-origin",
    active && "pin-active",
    dark && "pin-on-dark",
  ]
    .filter(Boolean)
    .join(" ");

  return L.divIcon({
    className: "",
    html:
      `<div class="${classes}">` +
      `<svg viewBox="0 0 24 24" width="14" height="14">` +
      `<use href="#${ORIGIN_SPRITE_ID}"/></svg></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
  });
}

/**
 * The trip's optional final stop — the mirror of `originIcon`. Shares the
 * same dashed, toneless `.pin-origin` look (only the glyph differs) since
 * neither is a numbered part of the itinerary.
 */
function lastStopIcon(active, dark) {
  const classes = [
    "pin",
    "pin-origin",
    active && "pin-active",
    dark && "pin-on-dark",
  ]
    .filter(Boolean)
    .join(" ");

  return L.divIcon({
    className: "",
    html:
      `<div class="${classes}">` +
      `<svg viewBox="0 0 24 24" width="14" height="14">` +
      `<use href="#${LAST_STOP_SPRITE_ID}"/></svg></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
  });
}

/**
 * Leaflet caches its container size, so a panel resize leaves the map showing
 * stale tiles and mis-placed pins until it's told to re-measure.
 */
function AutoResize() {
  const map = useMap();

  useEffect(() => {
    const observer = new ResizeObserver(() =>
      map.invalidateSize({ animate: false }),
    );
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  return null;
}

/**
 * Keeps the viewport framed around the route, arcs included.
 *
 * `fitKey` is a primitive summary of the geometry: the effect must re-run when
 * the route actually changes, but not on every unrelated render, and the array
 * of points is a fresh reference each time.
 */
function FitBounds({ points, fallback, soloZoom, maxZoom, fitKey, paddingX, paddingY }) {
  const map = useMap();

  useEffect(() => {
    // Leaflet mounts inside a hidden pane on phones. Fit only after it has
    // dimensions, including when a breakpoint reveals the pane again.
    const node = map.getContainer();
    let visible = false;
    const observer = new ResizeObserver(() => {
      if (!node.clientWidth || !node.clientHeight) {
        visible = false;
        return;
      }
      if (visible) return;
      visible = true;
      map.invalidateSize({ animate: false });
      frameRoute();
    });
    observer.observe(node);
    return () => observer.disconnect();

    function frameRoute() {
      if (points.length === 0) {
        if (fallback) map.setView([fallback.lat, fallback.lng], fallback.zoom, { animate: false });
        return;
      }
      if (points.length === 1) {
        map.setView(points[0], soloZoom, { animate: false });
        return;
      }
      map.fitBounds(L.latLngBounds(points), {
        padding: [paddingX, Math.max(paddingY, node.clientWidth < 480 ? 112 : 80)],
        maxZoom,
        animate: false,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey, paddingX, paddingY]);

  return null;
}

/** Hoists the Leaflet map instance up to the parent, so the custom zoom/
 * recenter buttons (rendered outside `MapContainer`) can drive it. */
function MapInstanceCapture({ onReady }) {
  const map = useMap();
  useEffect(() => onReady(map), [map, onReady]);
  return null;
}

export default function TripMap({
  destinations,
  origin,
  lastStop,
  activeId,
  onHover,
  dayRoute,
  onOpenDetails,
  onClose,
}) {
  const { t, rtl } = useI18n();
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [styleId, setStyleId] = useState(
    () => localStorage.getItem(STYLE_KEY) ?? "positron",
  );
  const [leafletMap, setLeafletMap] = useState(null);
  // Bumped by the recenter button to re-run the same fit-to-route effect
  // FitBounds already does on route changes, without duplicating its logic.
  const [refitNonce, setRefitNonce] = useState(0);
  const overlayOpen = Boolean(onClose);
  useEffect(() => {
    if (!overlayOpen) return;
    const onKey = event => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, overlayOpen]);

  // Google only shows up as a choice once a key is configured — same
  // graceful-degradation rule the search inputs follow.
  const availableBasemaps = hasGoogleKey()
    ? [...BASEMAPS, GOOGLE_BASEMAP]
    : BASEMAPS;

  const basemap =
    availableBasemaps.find((b) => b.id === styleId) ?? availableBasemaps[0];
  const isDark = theme === "dark";
  const tileUrl = (isDark && basemap.darkUrl) || basemap.url;
  // True when the tiles themselves are dark, so pins and casings need to flip.
  const onDark =
    basemap.id === "satellite" || isDark;

  function chooseStyle(id) {
    setStyleId(id);
    try {
      localStorage.setItem(STYLE_KEY, id);
    } catch {
      // Non-fatal: the choice just won't survive a reload.
    }
  }

  // In Day by day the map narrows to one day's attraction route; elsewhere it
  // shows the whole trip. Both are just "an ordered list of placed points with
  // a mode on each hop", so the rendering below is shared.
  const inDayMode = Boolean(dayRoute);

  // Opt-in and only once it's a real place — otherwise there's nowhere to put
  // the pin. Prepending it here is enough: the leg-building loop below just
  // treats it as stop zero, no special-casing needed for the arc into stop 1.
  const originStop =
    !inDayMode && origin?.showOnMap && isPlaced(origin) ? origin : null;

  // Mirror image of the origin: appended last, so the existing leg-building
  // loop picks up whatever leg the real last destination already carries.
  const lastStopStop =
    !inDayMode && lastStop?.showOnMap && isPlaced(lastStop) ? lastStop : null;

  const stops = useMemo(() => {
    const base = inDayMode ? dayRoute.stops : destinations.filter(isPlaced);
    return [
      ...(originStop ? [originStop] : []),
      ...base,
      ...(lastStopStop ? [lastStopStop] : []),
    ];
  }, [inDayMode, dayRoute, destinations, originStop, lastStopStop]);
  const pins = useMemo(() => visitPins(stops, 48, rtl), [stops, rtl]);

  // A stable primitive key stops the arcs and fitBounds from being rebuilt on
  // every unrelated render (renaming a stop, editing a cost, …). The centre is
  // part of it so moving between two still-empty days still re-frames the map.
  const routeKey = [
    inDayMode ? "day" : "trip",
    inDayMode && dayRoute.center
      ? `@${dayRoute.center.lat},${dayRoute.center.lng}`
      : "",
    ...stops.map((s) => {
      // Station names ride along so their popups refresh, but they carry no
      // coordinates here — the geometry depends only on the destinations.
      const hops = inDayMode
        ? [s.legOut?.mode ?? "-"]
        : legOf(s).map(
            (seg) => `${seg.mode}:${seg.origin.name}>${seg.destination.name}`,
          );
      return `${s.id}:${s.lat},${s.lng}:${hops.join("+") || "-"}`;
    }),
  ].join("|");

  const legs = useMemo(() => {
    const out = [];

    for (let i = 0; i < stops.length - 1; i += 1) {
      const from = stops[i];
      const to = stops[i + 1];
      const a = [from.lat, from.lng];
      const b = [to.lat, to.lng];
      // City hops are short, so a gentler bow reads better than the sweeping
      // arc used between cities.
      const curvature = inDayMode ? 0.08 : 0.18;

      // A day route still has exactly one mode per hop.
      const segments = inDayMode
        ? [{ id: "day", mode: from.legOut?.mode ?? "walk" }]
        : legOf(from);

      if (segments.length === 0) {
        // No transport chosen yet — still show the connection, neutrally.
        const points = arcPoints(a, b, { curvature });
        out.push({
          id: `${from.id}->${to.id}`,
          from,
          to,
          mode: "none",
          color: modeColor("none"),
          dashed: true,
          points,
          midpoint: points[Math.floor(points.length / 2)],
          badge: null,
        });
        continue;
      }

      /**
       * Links run destination to destination. Stations are informative only —
       * they never move the line, because a station's coordinates say nothing
       * about the shape of the journey between two cities.
       *
       * One curve is drawn for the whole leg and then cut into a piece per hop,
       * so every mode gets its own colour while the leg stays a single smooth
       * sweep. Resolution is a multiple of the hop count so the cuts land on
       * exact boundaries.
       */
      const wholeArc = arcPoints(a, b, {
        curvature,
        segments: Math.max(96, segments.length * 48),
      });
      const pieces = splitArc(wholeArc, segments.length);

      segments.forEach((segment, s) => {
        const color = modeColor(segment.mode);
        const points = pieces[s];
        const noTransport = segment.mode === "none";

        out.push({
          id: `${from.id}->${to.id}#${segment.id}`,
          from,
          to,
          mode: segment.mode,
          color,
          dashed: noTransport,
          points,
          // Sits on the arc itself rather than the straight midpoint, so the
          // badge never floats off the line it belongs to.
          midpoint: points[Math.floor(points.length / 2)],
          badge: noTransport
            ? null
            : modeBadgeIcon(segment.mode, color, inDayMode),
          station: !inDayMode
            ? {
                origin: segment.origin?.name || null,
                destination: segment.destination?.name || null,
              }
            : null,
        });
      });
    }

    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  // Bounds follow the drawn geometry so a bowed leg never gets cropped.
  const boundsPoints = useMemo(() => {
    const pts = stops.map((s) => [s.lat, s.lng]);
    legs.forEach((leg) => pts.push(...leg.points));
    return pts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  const usedModes = useMemo(
    () => [...new Set(legs.map((l) => l.mode))].filter((m) => m !== "none"),
    [legs],
  );

  return (
    <div className="relative h-full w-full">
      <ModeIconSprite />

      {basemap.google ? (
        <Suspense fallback={<div className="h-full w-full bg-canvas" />}>
          <GoogleTripMap
            stops={stops}
            pins={pins}
            destinations={destinations}
            originStop={originStop}
            lastStopStop={lastStopStop}
            activeId={activeId}
            onHover={onHover}
            dayRoute={dayRoute}
            onOpenDetails={onOpenDetails}
          />
        </Suspense>
      ) : (
        <MapContainer
          center={[45.4642, 9.19]}
          zoom={5}
          scrollWheelZoom
          zoomControl={false}
          zoomAnimation={!reduced}
          fadeAnimation={!reduced}
          markerZoomAnimation={!reduced}
          className={`h-full w-full ${basemap.id === 'satellite' ? 'map-satellite' : 'map-paper'}`}
          attributionControl={false}
        >
          <MapInstanceCapture onReady={setLeafletMap} />
          <TileLayer
            key={`${basemap.id}:${isDark}`}
            url={tileUrl}
            subdomains={basemap.subdomains ?? "abc"}
            maxZoom={basemap.maxZoom}
            detectRetina
            // A natively dark tileset shouldn't also get the CSS dimming filter.
            className={basemap.darkUrl ? "tile-no-dim" : undefined}
          />
          {/* Labels for basemaps whose base tileset is unlabelled (Esri's
              light-gray canvas) — stacked on top of the base layer above. */}
          {basemap.referenceUrl && (
            <TileLayer
              key={`${basemap.id}:reference`}
              url={basemap.referenceUrl}
              maxZoom={basemap.maxZoom}
              detectRetina
              className={basemap.darkUrl ? "tile-no-dim" : undefined}
            />
          )}

          {/* Casing under every leg keeps thin colour readable on any basemap;
            it flips to a dark halo where the tiles themselves are dark. */}
          {legs.map((leg) => (
            <Polyline
              key={`casing-${leg.id}`}
              positions={leg.points}
              pathOptions={{
                color: onDark ? "var(--color-photo-shade)" : "var(--color-on-photo)",
                weight: 8,
                opacity: onDark ? 0.5 : 0.85,
                lineCap: "round",
                lineJoin: "round",
                interactive: false,
                dashArray: leg.dashed ? "1 12" : undefined,
                // Leaflet's default simplification would straighten the arc.
                smoothFactor: 0,
              }}
            />
          ))}

          {legs.map((leg) => (
            <DirectionalPolyline
              key={leg.id}
              hasBadge={Boolean(leg.badge)}
              positions={leg.points}
              pathOptions={{
                color: leg.color,
                weight: 4,
                opacity: 0.95,
                lineCap: "round",
                lineJoin: "round",
                dashArray: leg.dashed ? "1 12" : undefined,
                smoothFactor: 0,
              }}
            >
              <Popup>
                <LegSummary leg={leg} t={t} />
              </Popup>
            </DirectionalPolyline>
          ))}

          {/* Mode badge sitting on each link, so the chosen transport is legible
            without cross-referencing the colour legend. */}
          {legs
            .filter((leg) => leg.badge)
            .map((leg) => (
              <Marker
                title={t(`mode.${leg.mode}`)}
                key={`badge-${leg.id}`}
                position={leg.midpoint}
                icon={leg.badge}
                // Keep pins above badges where they overlap.
                zIndexOffset={-200}
              >
                <Tooltip direction="top" offset={[0, -10]}>
                  <span className="text-xs font-medium">
                    {t(`mode.${leg.mode}`)}
                  </span>
                </Tooltip>
                <Popup>
                  <LegSummary leg={leg} t={t} />
                </Popup>
              </Marker>
            ))}

          {stops.map((stop, i) => {
            const isOrigin = Boolean(originStop) && stop.id === originStop.id;
            const isLastStop =
              Boolean(lastStopStop) && stop.id === lastStopStop.id;
            // Trip pins number by position in the full itinerary, not in the
            // filtered list, so an unplaced stop doesn't shift the numbering.
            const index = inDayMode
              ? i
              : destinations.findIndex((d) => d.id === stop.id);
            const name = inDayMode ? stop.name : destName(stop);
            const openStop = () => {
              if (!inDayMode && !isOrigin && !isLastStop) onOpenDetails?.(stop.id);
            };
            const title = pins[i].count > 1 && !inDayMode && !isOrigin && !isLastStop
              ? `${t('details.stop', { n: index + 1 })} · ${name} · ${formatDay(stop.startDate)} – ${formatDay(stop.endDate)}`
              : name;
            const icon = isOrigin
              ? originIcon(activeId === stop.id, onDark)
              : isLastStop
                ? lastStopIcon(activeId === stop.id, onDark)
                : numberedIcon(index, activeId === stop.id, onDark, inDayMode, !inDayMode);
            return (
              <Marker
                key={`${stop.id}:${title}`}
                title={title}
                position={[stop.lat, stop.lng]}
                icon={placeVisitIcon(icon, pins[i])}
                eventHandlers={{
                  add: ({ target }) => target.getElement()?.setAttribute('aria-label', title),
                  mouseover: () => onHover?.(stop.id),
                  mouseout: () => onHover?.(null),
                  // A destination pin is a shortcut into its Details tab; the
                  // origin/last-stop and day pins (attractions) have no
                  // details of their own.
                  click: openStop,
                  keydown: ({ originalEvent }) => {
                    if (inDayMode || isOrigin || isLastStop) return;
                    if (originalEvent.key === 'Enter' || originalEvent.key === ' ') {
                      originalEvent.preventDefault();
                      openStop();
                    }
                  },
                }}
              >
                {inDayMode ? (
                  <Popup>
                    <p className="text-sm font-medium">
                      {stop.name || t("attractions.fallback")}
                    </p>
                    {stop.time && (
                      <p className="tabular text-xs text-muted">{stop.time}</p>
                    )}
                    {stop.address && (
                      <p className="text-xs text-muted">{stop.address}</p>
                    )}
                  </Popup>
                ) : isOrigin || isLastStop ? (
                  <Tooltip direction="top" offset={[0, -16]}>
                    <span className="text-sm font-medium">
                      {destName(stop)}
                    </span>
                  </Tooltip>
                ) : (
                  /* Hover rather than a popup, so the click stays free to
                   navigate while the same information is still reachable. */
                  <Tooltip direction="top" offset={[0, -18]}>
                    <span className="text-sm font-medium">
                      {pins[i].count > 1 && `${t('details.stop', { n: index + 1 })} · `}
                      {destName(stop)}
                    </span>
                    <span className="block text-xs text-muted">
                      {formatDay(stop.startDate)} – {formatDay(stop.endDate)}
                    </span>
                    <span className="block text-xs text-muted">
                      {stop.nights}{" "}
                      {stop.nights === 1
                        ? t("plan.night")
                        : t("plan.nightsPlural")}
                    </span>
                    <span className="mt-1 block text-xs text-subtle">
                      {t("map.openDetails")}
                    </span>
                  </Tooltip>
                )}
              </Marker>
            );
          })}

          <AutoResize />
          <FitBounds
            points={boundsPoints}
            paddingX={Math.max(48, ...pins.map(pin => Math.abs(pin.x) + 24))}
            paddingY={Math.max(0, ...pins.map(pin => Math.abs(pin.y) + 24))}
            fitKey={`${routeKey}#${refitNonce}`}
            // City work needs a much closer view than hopping between countries.
            soloZoom={inDayMode ? 15 : 9}
            maxZoom={inDayMode ? 16 : 11}
            fallback={
              inDayMode && dayRoute.center
                ? { ...dayRoute.center, zoom: 13 }
                : null
            }
          />
        </MapContainer>
      )}

      {/* --- Map controls: close (overlay only) + basemap picker ----------- */}
      <div className="absolute end-3 top-3 z-[600] flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2">
        {/* Only the phone overlay is dismissable; the docked desktop pane has
            nothing to close, so onClose is only wired up there. Sits above the
            picker in the same stack so the two never overlap. */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label={t("map.close")}
            className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface text-fg shadow-sm transition-colors hover:bg-raised lg:hidden"
          >
            <X size={16} />
          </button>
        )}

        {/* Every style stays one tap away — a short, fixed list reads better
            as a segmented row than a dropdown with an extra click. */}
        <div
          role="radiogroup"
          aria-label={t("map.style")}
          className="flex max-w-full flex-wrap items-center justify-end gap-0.5 rounded-xl border border-line bg-surface/95 p-1 shadow-md backdrop-blur-md"
        >
          {availableBasemaps.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={b.id === basemap.id}
              onClick={() => chooseStyle(b.id)}
              className={`shrink-0 rounded-lg px-1.5 py-2 text-xs hover:bg-raised lg:px-2 ${
                b.id === basemap.id
                  ? "is-selected font-medium"
                  : "text-muted hover:bg-raised hover:text-fg"
              }`}
            >
              {t(b.key)}
            </button>
          ))}
        </div>
      </div>

      {/* --- Zoom + fit-to-route, Leaflet only (Google keeps its own UI) --- */}
      {!basemap.google && (
        <div className="absolute bottom-20 end-3 z-[600] flex flex-col items-end gap-2 lg:bottom-3">
          <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
            <button
              type="button"
              onClick={() => leafletMap?.zoomIn()}
              aria-label={t("map.zoomIn")}
              className="grid size-9 place-items-center border-b border-line text-fg transition-colors hover:bg-raised lg:size-8"
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              onClick={() => leafletMap?.zoomOut()}
              aria-label={t("map.zoomOut")}
              className="grid size-9 place-items-center text-fg transition-colors hover:bg-raised lg:size-8"
            >
              <Minus size={16} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setRefitNonce((n) => n + 1)}
            aria-label={t("map.recenter")}
            className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-fg shadow-sm transition-colors hover:bg-raised lg:size-8"
          >
            <Focus size={16} />
          </button>
        </div>
      )}

      {/* --- Legend, only for modes actually on the route ------------------- */}
      {usedModes.length > 0 && (
        <ul className="absolute bottom-10 start-3 z-[600] flex max-w-[calc(100%-6rem)] flex-wrap gap-x-3 gap-y-1 rounded-lg border border-line bg-surface/95 px-3 py-2 shadow-sm">
          {usedModes.map((mode) => (
            <li
              key={mode}
              className="flex items-center gap-1.5 text-xs text-fg"
            >
              <span
                aria-hidden
                className="h-1 w-4 rounded-full"
                style={{ background: modeColor(mode) }}
              />
              {t(`mode.${mode}`)}
            </li>
          ))}
        </ul>
      )}

      {/* Google renders its own "Google" wordmark/ToS link on the map itself;
          a second attribution line would be redundant and, for the other
          basemaps, wrong. Tucked at the very bottom corner, well below the
          legend, so it never collides with the zoom/recenter cluster on the
          opposite side. */}
      {!basemap.google && (
        <p className="pointer-events-none absolute bottom-1 start-1 z-[600] rounded bg-surface/80 px-1.5 py-0.5 text-2xs text-muted">
          <span dir="ltr">{basemap.attribution}</span>
        </p>
      )}

      {/* Badge naming the day being shown, so the narrowed view is obvious. */}
      {inDayMode && (
        <p className="absolute start-3 top-3 z-[600] max-w-[65%] truncate rounded-lg bg-fg px-3 py-2 text-xs font-medium text-surface shadow-sm lg:top-28">
          {t("map.dayRoute", { name: dayRoute.label })}
        </p>
      )}

      {stops.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[500] grid place-items-center">
          <p className="rounded-lg border border-line bg-surface/95 px-4 py-2 text-xs text-muted shadow-sm">
            {inDayMode ? t("map.dayEmpty") : t("map.empty")}
          </p>
        </div>
      )}
    </div>
  );
}

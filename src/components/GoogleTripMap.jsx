import { useEffect, useMemo, useRef } from "react";
import {
  APIProvider,
  AdvancedMarker,
  Map,
  useMap,
} from "@vis.gl/react-google-maps";
import { Flag, Home } from "lucide-react";
import { arcPoints, splitArc } from "../lib/arc.js";
import { TransportIcon } from "./TransportLeg.jsx";
import { destName, formatDay, isPlaced, legOf, modeColor } from "../lib/store.js";
import { googleMapsKey } from "../lib/googlePlaces.js";
import { useI18n } from "../lib/i18n.js";
import { useTheme } from "../lib/theme.js";

// A minimal dark styling so the "Google" basemap choice still respects the
// app's theme rather than always rendering Google's default light roadmap.
const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const darkStyle = () => [
  { elementType: "geometry", stylers: [{ color: token('--c-surface') }] },
  { elementType: "labels.text.stroke", stylers: [{ color: token('--c-surface') }] },
  { elementType: "labels.text.fill", stylers: [{ color: token('--c-muted') }] },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: token('--c-line') }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: token('--c-canvas') }],
  },
  {
    featureType: "poi",
    elementType: "labels",
    stylers: [{ visibility: "off" }],
  },
];

/**
 * One imperative `google.maps.Polyline` per leg.
 *
 * `@vis.gl/react-google-maps` has no declarative `<Polyline>` — this mirrors
 * the library's own recommended pattern of driving the raw Maps JS object
 * from a `useMap()` handle.
 */
function GooglePolyline({ path, color, casing, dashed }) {
  const map = useMap();
  const lineRef = useRef(null);

  useEffect(() => {
    if (!map || !window.google) return undefined;

    // Google Maps has no stroke-dasharray equivalent — a dashed line is a
    // solid stroke hidden (opacity 0) with a small line symbol repeated along it.
    const dashIcon = dashed
      ? [
          {
            icon: {
              path: "M 0,-1 0,1",
              strokeOpacity: 1,
              strokeColor: color,
              scale: casing ? 4 : 2,
            },
            offset: "0",
            repeat: "14px",
          },
        ]
      : undefined;

    const line = new window.google.maps.Polyline({
      path: path.map(([lat, lng]) => ({ lat, lng })),
      strokeColor: color,
      strokeOpacity: dashed ? 0 : casing ? 0.85 : 0.95,
      strokeWeight: casing ? 8 : 4,
      icons: dashIcon,
      zIndex: casing ? 1 : 2,
      map,
    });
    lineRef.current = line;

    return () => line.setMap(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, color, casing, dashed, JSON.stringify(path)]);

  return null;
}

/**
 * `defaultCenter`/`defaultZoom` on `<Map>` only apply once, at initial mount —
 * this is the reactive counterpart, keeping the viewport in step every time
 * the geometry (whole trip vs. one day's route) actually changes.
 */
function FitBounds({ stops, fallbackCenter, soloZoom, fitZoom, fitKey }) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;

    if (stops.length === 0) {
      if (fallbackCenter) map.panTo(fallbackCenter);
      map.setZoom(fitZoom);
      return;
    }

    if (stops.length === 1) {
      map.panTo({ lat: stops[0].lat, lng: stops[0].lng });
      map.setZoom(soloZoom);
      return;
    }

    const bounds = new window.google.maps.LatLngBounds();
    stops.forEach((s) => bounds.extend({ lat: s.lat, lng: s.lng }));
    map.fitBounds(bounds, 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey]);

  return null;
}

function ModeBadge({ position, mode, color }) {
  return (
    <AdvancedMarker
      position={{ lat: position[0], lng: position[1] }}
      zIndex={1}
    >
      <div className="leg-badge" style={{ color, width: 22, height: 22 }}>
        <TransportIcon mode={mode} size={12} strokeWidth={2.4} />
      </div>
    </AdvancedMarker>
  );
}

function StopPin({
  stop,
  index,
  active,
  onHover,
  onOpenDetails,
  inDayMode,
  isOrigin,
  isLastStop,
  t,
}) {
  return (
    <AdvancedMarker
      position={{ lat: stop.lat, lng: stop.lng }}
      onClick={() => {
        if (!inDayMode && !isOrigin && !isLastStop) onOpenDetails?.(stop.id);
      }}
      onMouseEnter={() => onHover?.(stop.id)}
      onMouseLeave={() => onHover?.(null)}
      title={
        isOrigin || isLastStop
          ? destName(stop)
          : inDayMode
            ? stop.name || t("attractions.fallback")
            : `${destName(stop)} — ${formatDay(stop.startDate)} – ${formatDay(stop.endDate)}`
      }
    >
      {isOrigin || isLastStop ? (
        <div className="pin pin-origin">
          {isLastStop ? <Flag size={14} /> : <Home size={14} />}
        </div>
      ) : (
        <div
          className={`pin ${inDayMode ? "pin-sm" : ""} ${active ? "pin-active" : ""}`}
        >
          {index + 1}
        </div>
      )}
    </AdvancedMarker>
  );
}

/**
 * Google Maps rendering of the same trip geometry `TripMap` draws with
 * Leaflet. Feature parity is close but not exact — Google's own attribution
 * and controls replace the custom basemap/legend chrome for this surface,
 * and popups on hover are swapped for a plain marker title/tooltip since
 * `AdvancedMarker` has no built-in hover popup.
 */
export default function GoogleTripMap({
  destinations,
  origin,
  lastStop,
  activeId,
  onHover,
  dayRoute,
  onOpenDetails,
}) {
  const { t } = useI18n();
  const { theme } = useTheme();

  const inDayMode = Boolean(dayRoute);

  // Same rule as the Leaflet map: opt-in, and only once it's a real place.
  const originStop =
    !inDayMode && origin?.showOnMap && isPlaced(origin) ? origin : null;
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

  // A stable primitive key so the geometry only rebuilds when the route
  // itself changes, not on every unrelated render. The centre rides along too
  // so moving between two still-empty days still re-frames the map.
  const routeKey = [
    inDayMode && dayRoute.center
      ? `@${dayRoute.center.lat},${dayRoute.center.lng}`
      : "",
    ...stops.map((s) => `${s.id}:${s.lat},${s.lng}:${s.legOut?.mode ?? ""}`),
  ].join("|");

  const legs = useMemo(() => {
    const out = [];
    for (let i = 0; i < stops.length - 1; i += 1) {
      const from = stops[i];
      const to = stops[i + 1];
      const a = [from.lat, from.lng];
      const b = [to.lat, to.lng];
      const curvature = inDayMode ? 0.08 : 0.18;
      const segments = inDayMode
        ? [{ id: "day", mode: from.legOut?.mode ?? "walk" }]
        : legOf(from);

      if (segments.length === 0) {
        const points = arcPoints(a, b, { curvature });
        out.push({
          id: `${from.id}->${to.id}`,
          mode: "none",
          color: modeColor("none"),
          dashed: true,
          points,
          midpoint: points[Math.floor(points.length / 2)],
        });
        continue;
      }

      const wholeArc = arcPoints(a, b, {
        curvature,
        segments: Math.max(96, segments.length * 48),
      });
      const pieces = splitArc(wholeArc, segments.length);

      segments.forEach((segment, s) => {
        const points = pieces[s];
        out.push({
          id: `${from.id}->${to.id}#${segment.id}`,
          mode: segment.mode,
          color: modeColor(segment.mode),
          dashed: segment.mode === "none",
          points,
          midpoint: points[Math.floor(points.length / 2)],
        });
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inDayMode, routeKey]);

  const center = stops.length
    ? { lat: stops[0].lat, lng: stops[0].lng }
    : { lat: 45.4642, lng: 9.19 };

  return (
    <APIProvider apiKey={googleMapsKey()} libraries={["marker"]}>
      <Map
        mapId="project-travel-trip"
        defaultCenter={center}
        defaultZoom={inDayMode ? 13 : 5}
        gestureHandling="greedy"
        disableDefaultUI={false}
        styles={theme === "dark" ? darkStyle() : undefined}
        className="h-full w-full"
      >
        {legs.map((leg) => (
          <GooglePolyline
            key={`casing-${leg.id}`}
            path={leg.points}
            color={token('--color-on-photo')}
            casing
            dashed={leg.dashed}
          />
        ))}
        {legs.map((leg) => (
          <GooglePolyline
            key={leg.id}
            path={leg.points}
            color={leg.color}
            dashed={leg.dashed}
          />
        ))}
        {legs
          .filter((leg) => leg.mode !== "none")
          .map((leg) => (
            <ModeBadge
              key={`badge-${leg.id}`}
              position={leg.midpoint}
              mode={leg.mode}
              color={leg.color}
            />
          ))}
        {stops.map((stop, i) => {
          const isOrigin = Boolean(originStop) && stop.id === originStop.id;
          const isLastStop =
            Boolean(lastStopStop) && stop.id === lastStopStop.id;
          const index = inDayMode
            ? i
            : destinations.findIndex((d) => d.id === stop.id);
          return (
            <StopPin
              key={stop.id}
              stop={stop}
              index={index}
              active={activeId === stop.id}
              onHover={onHover}
              onOpenDetails={onOpenDetails}
              inDayMode={inDayMode}
              isOrigin={isOrigin}
              isLastStop={isLastStop}
              t={t}
            />
          );
        })}
        <FitBounds
          stops={stops}
          fitKey={routeKey}
          soloZoom={inDayMode ? 15 : 9}
          fitZoom={inDayMode ? 13 : 5}
          fallbackCenter={inDayMode && dayRoute.center ? dayRoute.center : null}
        />
      </Map>
    </APIProvider>
  );
}

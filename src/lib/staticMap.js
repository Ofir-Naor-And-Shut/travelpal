/**
 * Renders a static snapshot of the trip map for the PDF export: Minimal
 * basemap tiles (the app's default light basemap, legible on white paper), the
 * colour-per-segment route arcs, and numbered destination pins. It mirrors
 * TripMap's whole-trip view — origin/last stop are shown only when opted in and
 * placed — so the printout matches what the user sees on screen.
 *
 * Everything is best-effort: if tiles can't be fetched (offline) the route and
 * pins still draw over a plain background, and any hard failure returns null so
 * the caller can simply omit the map rather than break the export.
 */
import { arcPoints, splitArc } from "./arc.js";
import { visitPins } from './visitPins.js';
import { minimalMap } from './minimalMap.js';
import { print } from './pdfTheme.js';
import { currentLang, dirOf } from './i18n.js';
import { effectiveLastStop, isPlaced, legOf, modeColor } from "./store.js";

const TILE = 256;
const PAD = 72; // px kept clear around the route so pins/labels aren't clipped

const worldSize = (zoom) => TILE * 2 ** zoom;
const lngToWorldX = (lng, scale) => ((lng + 180) / 360) * scale;
function latToWorldY(lat, scale) {
  const s = Math.min(
    Math.max(Math.sin((lat * Math.PI) / 180), -0.9999),
    0.9999,
  );
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale;
}

function loadTile(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timeout = setTimeout(() => resolve(null), 4500);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); resolve(null); };
    img.src = url;
  });
}

/** origin (opt-in) + placed destinations, in order, + last stop (opt-in). */
function collectStops(trip, destinations) {
  const stops = [];
  if (trip.origin?.showOnMap && isPlaced(trip.origin)) {
    stops.push({ point: trip.origin, kind: "origin", label: null });
  }
  for (const [index, d] of destinations.entries()) {
    if (!isPlaced(d)) continue;
    stops.push({ point: d, kind: "dest", label: String(index + 1) });
  }
  const last = effectiveLastStop(trip);
  if (trip.lastStop?.showOnMap && last && isPlaced(last)) {
    stops.push({ point: last, kind: "last", label: null });
  }
  return stops;
}

/** Coloured arc pieces between consecutive stops, mirroring TripMap's legs. */
function buildLegs(stops) {
  const legs = [];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const from = stops[i].point;
    const to = stops[i + 1].point;
    const a = [from.lat, from.lng];
    const b = [to.lat, to.lng];
    const segments = legOf(from);
    if (segments.length === 0) {
      legs.push({
        points: arcPoints(a, b),
        color: modeColor("none"),
        mode: null,
      });
      continue;
    }
    const whole = arcPoints(a, b, {
      segments: Math.max(96, segments.length * 48),
    });
    const pieces = splitArc(whole, segments.length);
    segments.forEach((seg, s) => {
      legs.push({
        points: pieces[s],
        color: modeColor(seg.mode),
        mode: seg.mode,
      });
    });
  }
  return legs;
}

export async function renderTripMapImage(trip, destinations, canvasW = 800, canvasH = 520) {
  const stops = collectStops(trip, destinations);
  if (stops.length === 0) return null;

  const legs = buildLegs(stops);

  // Bounds cover the arcs too (they bow outside the straight chords), so the
  // whole route stays inside the frame.
  const coords = [
    ...stops.map((s) => [s.point.lat, s.point.lng]),
    ...legs.flatMap((l) => l.points),
  ];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of coords) {
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
  }

  // Largest zoom at which the whole route fits the frame; a single point can't
  // set a scale, so it's capped to a sensible city-level zoom.
  const distinct = new Set(stops.map((s) => `${s.point.lat},${s.point.lng}`))
    .size;
  let zoom = 0;
  for (let z = minimalMap.maxZoom; z >= 1; z -= 1) {
    const scale = worldSize(z);
    const w = Math.abs(lngToWorldX(maxLng, scale) - lngToWorldX(minLng, scale));
    const h = Math.abs(latToWorldY(maxLat, scale) - latToWorldY(minLat, scale));
    if (w <= canvasW - PAD * 2 && h <= canvasH - PAD * 2) {
      zoom = z;
      break;
    }
  }
  if (distinct < 2) zoom = Math.min(zoom, 11);

  const scale = worldSize(zoom);
  const project = (lat, lng) => [
    lngToWorldX(lng, scale),
    latToWorldY(lat, scale),
  ];

  const [minX, maxY] = [lngToWorldX(minLng, scale), latToWorldY(minLat, scale)];
  const [maxX, minY] = [lngToWorldX(maxLng, scale), latToWorldY(maxLat, scale)];
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = print.linen;
  ctx.fillRect(0, 0, canvasW, canvasH);

  const originPxX = centerX - canvasW / 2;
  const originPxY = centerY - canvasH / 2;
  const toCanvas = (lat, lng) => {
    const [wx, wy] = project(lat, lng);
    return [wx - originPxX, wy - originPxY];
  };

  // --- Tiles ---------------------------------------------------------------
  const tiles = 2 ** zoom;
  const txMin = Math.floor(originPxX / TILE);
  const txMax = Math.floor((originPxX + canvasW) / TILE);
  const tyMin = Math.floor(originPxY / TILE);
  const tyMax = Math.floor((originPxY + canvasH) / TILE);
  const jobs = [];
  let hasTiles = false;
  for (let tx = txMin; tx <= txMax; tx += 1) {
    for (let ty = tyMin; ty <= tyMax; ty += 1) {
      if (ty < 0 || ty >= tiles) continue;
      const wx = ((tx % tiles) + tiles) % tiles;
      const dx = tx * TILE - originPxX;
      const dy = ty * TILE - originPxY;
      if (navigator.onLine === false) continue;
      const layers = [minimalMap.url, minimalMap.referenceUrl].map(template =>
        loadTile(template.replace('{z}', zoom).replace('{x}', wx).replace('{y}', ty)),
      );
      jobs.push(Promise.all(layers).then(images => {
        for (const img of images) {
          if (!img) continue;
          ctx.drawImage(img, dx, dy, TILE, TILE);
          hasTiles = true;
        }
      }));
    }
  }
  await Promise.all(jobs);

  // --- Route arcs ----------------------------------------------------------
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const leg of legs) {
    if (leg.points.length < 2) continue;
    ctx.beginPath();
    leg.points.forEach(([lat, lng], i) => {
      const [x, y] = toCanvas(lat, lng);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    // White halo under the colour keeps the line legible over busy tiles.
    ctx.strokeStyle = print.paper;
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = leg.color;
    ctx.lineWidth = 4.5;
    if (!leg.mode || leg.mode === 'none') ctx.setLineDash([2, 10]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // --- Pins ----------------------------------------------------------------
  const PIN = { origin: print.muted, dest: print.evergreen, last: print.brass };
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const pins = visitPins(stops.map(stop => stop.point), 42, dirOf(currentLang()) === 'rtl');
  for (const [index, stop] of stops.entries()) {
    const [cx, cy] = toCanvas(stop.point.lat, stop.point.lng);
    const x = cx + pins[index].x;
    const y = cy + pins[index].y;
    const r = stop.kind === "dest" ? 19 : 12;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = PIN[stop.kind];
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = print.paper;
    ctx.stroke();
    if (stop.label) {
      ctx.fillStyle = print.paper;
      ctx.font = "bold 23px Arial, sans-serif";
      ctx.fillText(stop.label, x, y + 0.5);
    }
  }

  // --- Attribution (required by the tile provider) -------------------------
  if (hasTiles) {
    const credit = minimalMap.attribution;
    ctx.font = '17px Arial, sans-serif';
    const tw = ctx.measureText(credit).width;
    ctx.fillStyle = print.paper;
    ctx.fillRect(canvasW - tw - 18, canvasH - 28, tw + 18, 28);
    ctx.fillStyle = print.muted;
    ctx.textAlign = 'right';
    ctx.fillText(credit, canvasW - 9, canvasH - 14);
  }

  // Unique modes actually used, in route order, so the caller can draw a legend.
  const modes = [];
  for (const leg of legs) {
    if (leg.mode && !modes.includes(leg.mode)) modes.push(leg.mode);
  }

  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: canvasW,
    height: canvasH,
    modes,
  };
}

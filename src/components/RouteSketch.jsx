import { modeColor } from "../lib/store.js";
import { useI18n } from '../lib/i18n.js';
import { visitPins } from '../lib/visitPins.js';

const PAD = 16;
const R = 9;

/**
 * A trip drawn as its route: the placed stops, numbered, joined by the same
 * bowed arcs the map uses, each hop in the colour of its transport mode. It is
 * the picker's thumbnail for a trip — the one place a list of trips gets
 * colour — so it reads as "this trip" rather than a generic icon.
 *
 * `labels` writes each stop's name under its pin, for the larger sketch on the
 * sign-in screen. Geography is never mirrored for RTL; only the layout is.
 */
export default function RouteSketch({
  stops = [],
  width = 280,
  height = 128,
  labels = false,
  className = "h-32",
}) {
  // Labels sit beside the pins; keep side room for them instead of below.
  const { rtl } = useI18n();
  const pins = visitPins(stops, 22, rtl);
  const extraX = Math.max(0, ...pins.map(pin => Math.abs(pin.x) - PAD));
  const extraY = Math.max(0, ...pins.map(pin => Math.abs(pin.y) - PAD));
  const box = { w: width, h: height, side: (labels ? 72 : 0) + extraX, extraY };
  const pts = project(stops, box);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`block w-full ${className}`}
      // Geography reads the same in every language; without this an RTL page
      // flips text-anchor and drops each label onto its own pin.
      direction="ltr"
      aria-hidden
    >
      {pts.length === 0 ? (
        <Placeholder w={width} h={height} />
      ) : (
        <>
          {pts.slice(0, -1).map((a, i) => {
            const mode = stops[i].mode;
            return (
              <path
                key={i}
                d={arc(a, pts[i + 1])}
                fill="none"
                stroke={mode ? modeColor(mode) : "var(--c-line-strong)"}
                strokeWidth={2}
                strokeLinecap="round"
                strokeDasharray={mode ? undefined : "3 4"}
              />
            );
          })}
          {pts.map(([x, y], i) => (
            <g key={i} transform={`translate(${pins[i].x} ${pins[i].y})`}>
              <circle
                cx={x}
                cy={y}
                r={R}
                fill="var(--c-surface)"
                stroke="var(--c-fg)"
                strokeWidth={1.5}
              />
              <text
                x={x}
                y={y}
                dy="0.35em"
                textAnchor="middle"
                fontSize={11}
                fontWeight={500}
                fill="var(--c-fg)"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {i + 1}
              </text>
              {labels && stops[i].name && (
                // Beside the pin, on the side away from its neighbours, so
                // the label never sits on the legs running into the stop.
                <text
                  x={labelLeft(pts, i) ? x - R - 6 : x + R + 6}
                  y={y}
                  dy="0.35em"
                  textAnchor={labelLeft(pts, i) ? "end" : "start"}
                  fontSize={12}
                  fill="var(--c-muted)"
                >
                  {stops[i].name}
                </text>
              )}
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

/** An empty trip: two hollow stops and a dashed line waiting to be planned. */
function Placeholder({ w, h }) {
  const a = [w / 2 - 56, h / 2 + 8];
  const b = [w / 2 + 56, h / 2 - 8];
  return (
    <>
      <path
        d={arc(a, b)}
        fill="none"
        stroke="var(--c-line-strong)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray="3 4"
      />
      {[a, b].map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r={R - 2}
          fill="var(--c-surface)"
          stroke="var(--c-line-strong)"
          strokeWidth={1.5}
        />
      ))}
    </>
  );
}

/**
 * Fit lat/lng into the box with an equirectangular projection scaled by the
 * cosine of the mean latitude, so a north-south trip isn't stretched wide.
 * One scale for both axes keeps the route's real shape.
 */
function project(stops, { w, h, side, extraY }) {
  if (stops.length === 0) return [];
  const meanLat = stops.reduce((sum, s) => sum + s.lat, 0) / stops.length;
  const k = Math.cos((meanLat * Math.PI) / 180);
  const raw = stops.map((s) => [s.lng * k, -s.lat]);

  const xs = raw.map((p) => p[0]);
  const ys = raw.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;

  const innerW = w - PAD * 2 - R * 2 - side * 2;
  const innerH = Math.max(1, h - (PAD + extraY) * 2 - R * 2);
  const span = Math.max(spanX / innerW, spanY / innerH);
  if (span === 0) return raw.map(() => [w / 2, h / 2]);

  const scale = 1 / span;
  const offX = (w - spanX * scale) / 2;
  const offY = (h - spanY * scale) / 2;
  return raw.map(([x, y]) => [
    offX + (x - minX) * scale,
    offY + (y - minY) * scale,
  ]);
}

/** True when a stop's neighbours lie mostly to its right, so its label goes left. */
function labelLeft(pts, i) {
  const [x] = pts[i];
  const near = [pts[i - 1], pts[i + 1]].filter(Boolean);
  if (near.length === 0) return false;
  const dx = near.reduce((sum, [nx]) => sum + (nx - x), 0);
  return dx > 0;
}

/** The map's bowed leg (see lib/arc.js), in screen space. */
function arc([x1, y1], [x2, y2], curvature = 0.18) {
  const cx = (x1 + x2) / 2 - (y2 - y1) * curvature;
  const cy = (y1 + y2) / 2 + (x2 - x1) * curvature;
  return `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`;
}

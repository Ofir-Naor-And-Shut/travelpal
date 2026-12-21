import { cancelFrame, frame } from 'framer-motion';

// Point up in local coordinates: Google rotates symbols along the path,
// while Leaflet uses the tangent of its rendered SVG curve.
export const arrowShape = 'M0,-9 L7,6 L0,3 L-7,6 Z';

export function routeMotion(reduced, draw) {
  let progress = 0.15;
  let length = 0;

  function tick({ delta }) {
    // Roughly 30 screen pixels per second, with no sudden jump on zoom.
    progress = (progress + delta / Math.max(5000, length * 1000 / 30)) % 1;
    const edge = Math.min(progress, 1 - progress) * length;
    draw(progress, Math.min(1, edge / 14));
  }

  const stop = () => cancelFrame(tick);

  function layout(pixels, hasBadge) {
    // Keep clear of the pin at the end and the mode badge at halfway.
    if (pixels < (hasBadge ? 88 : 56)) {
      stop();
      length = 0;
      return draw(null);
    }
    if (reduced) return draw(hasBadge ? 0.75 : 0.6, 1);
    if (!length) frame.update(tick, true);
    length = pixels;
  }

  return { layout, stop };
}

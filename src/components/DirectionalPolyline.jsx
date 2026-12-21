import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Polyline } from 'react-leaflet';
import { arrowShape, routeMotion } from '../lib/routeMotion.js';

export default function DirectionalPolyline({ hasBadge = false, pathOptions, ...props }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const color = pathOptions.color;

  useEffect(() => {
    const line = ref.current;
    const path = line?.getElement();
    if (!path) return;
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    arrow.setAttribute('d', arrowShape);
    arrow.setAttribute('fill', color);
    arrow.setAttribute('stroke', 'var(--color-on-photo)');
    arrow.setAttribute('stroke-width', '1.6');
    arrow.setAttribute('stroke-linejoin', 'round');
    arrow.setAttribute('pointer-events', 'none');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.style.opacity = '0';
    arrow.classList.add('route-direction');
    path.after(arrow);

    // Sample the same clipped path Leaflet paints, including its pixel rounding.
    // A short baseline smooths out individual stair steps at low zoom.
    let length;
    const motion = routeMotion(reduced, (progress, opacity = 0) => {
      arrow.style.opacity = opacity;
      if (progress == null) return;
      const distance = length * progress;
      const point = path.getPointAtLength(distance);
      const a = path.getPointAtLength(distance - 6);
      const b = path.getPointAtLength(distance + 6);
      const angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 90;
      arrow.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle})`);
    });
    function layout() {
      length = path.getTotalLength();
      motion.layout(length, hasBadge);
    }
    // Leaflet replaces d on pan, zoom, resize and route edits.
    const observer = new MutationObserver(layout);
    observer.observe(path, { attributes: true, attributeFilter: ['d'] });
    layout();
    return () => {
      observer.disconnect();
      motion.stop();
      arrow.remove();
    };
  }, [color, reduced, hasBadge]);

  return <Polyline ref={ref} pathOptions={pathOptions} {...props} />;
}

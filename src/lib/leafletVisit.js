import L from 'leaflet';
import { visitClass } from './visitPins.js';

// Leaflet positions the marker from its anchor, not its CSS transform. Move
// the hit area, keyboard outline, tooltip and popup with the visible pin.
export function placeVisitIcon(icon, pin) {
  if (pin.count === 1) return icon;
  const { x, y } = pin;
  const [, popupY] = icon.options.popupAnchor ?? [0, 0];
  return L.divIcon({
    className: 'visit-marker',
    html: `<span class="${visitClass(pin)}">${icon.options.html}</span>`,
    iconSize: [44, 44],
    iconAnchor: [22 - x, 22 - y],
    tooltipAnchor: [x, y],
    popupAnchor: [x, popupY + y],
  });
}

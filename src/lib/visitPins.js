/**
 * Layout only: never move a stop or the endpoints of its route arcs. Repeated
 * visits share a small strip of pins centred on the place. Offsets are pixels
 * so the badges stay apart at every zoom. Keep the original route order.
 */
export function visitPins(stops, spacing = 48, rtl = false) {
  const groups = new Map();
  const pins = stops.map(({ lat, lng }) => {
    // Ignore sub-metre rounding differences, not names (which can be edited
    // or translated, and are occasionally shared by unrelated places).
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    if (!groups.has(key)) groups.set(key, []);
    const pin = { x: 0, y: 0, count: 1 };
    groups.get(key).push(pin);
    return pin;
  });

  for (const group of groups.values()) {
    const count = group.length;
    if (count === 1) continue;
    const columns = count === 4 ? 2 : Math.min(count, 3);
    const rows = Math.ceil(count / columns);
    group.forEach((pin, index) => {
      const row = Math.floor(index / columns);
      const length = Math.min(columns, count - row * columns);
      const column = rtl ? length - 1 - index % columns : index % columns;
      pin.x = (column - (length - 1) / 2) * spacing;
      pin.y = (row - (rows - 1) / 2) * spacing;
      pin.count = count;
      pin.joinBefore = column > 0;
      pin.joinAfter = column < length - 1;
    });
  }
  return pins;
}

export function visitClass(pin) {
  return `visit-cell${pin.joinBefore ? ' visit-before' : ''}${pin.joinAfter ? ' visit-after' : ''}`;
}

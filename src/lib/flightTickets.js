import { format, isValid } from 'date-fns';
import { destName, effectiveLastStop, legOf } from './store.js';

export function flightDeparture(from, to, index) {
  const segments = legOf(from);
  const previous = segments[index - 1];
  const connection = previous?.mode === 'plane' && previous.flight?.arrivalDate;
  const day = from.endDate ?? to?.startDate;
  return segments[index].flight?.departureDate || connection || (isValid(day) ? format(day, 'yyyy-MM-dd') : '');
}

// Resolve dates and city fallbacks while the full route is available. Never
// assume intermediate hops depart from or arrive at the outer cities.
export function flightTickets(trip, stops) {
  const route = [trip.origin, ...stops, effectiveLastStop(trip)].filter(Boolean);
  return route.slice(0, -1).flatMap((from, i) => {
    const to = route[i + 1];
    return legOf(from).flatMap((segment, index, segments) => segment.mode !== 'plane' ? [] : [{
      origin: { name: segment.origin?.name || (index === 0 ? destName(from) : '') },
      destination: { name: segment.destination?.name || (index === segments.length - 1 ? destName(to) : '') },
      flight: { ...segment.flight, departureDate: flightDeparture(from, to, index) },
      durationMin: segment.durationMin, distanceKm: segment.distanceKm, cost: segment.cost, currency: segment.currency,
    }]);
  });
}

// PDF and public links use the same section IDs. The database independently
// enforces the link selection before any trip data leaves Supabase.
export const sections = [
  'photos', 'map', 'destinations', 'transport', 'flights', 'itinerary',
  'reservations', 'stays', 'budget', 'notes',
];

export const presets = {
  friends: ['photos', 'map', 'destinations', 'itinerary'],
  clients: sections.filter(id => id !== 'budget' && id !== 'notes'),
  full: sections.filter(id => id !== 'notes'),
};

// Preserve the scope of links issued before per-link settings existed.
export const legacySections = ['photos', 'destinations', 'itinerary', 'reservations', 'budget'];

export function stayFor(day) {
  return day.entry.accommodation ?? day.dest.sleeping;
}

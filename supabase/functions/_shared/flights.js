const host = 'aerodatabox.p.rapidapi.com';
const day = 86400000;
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
const terminal = value => String(value ?? '').trim() || undefined;
const normalizeNumber = value => value?.toUpperCase().replace(/[ -]/g, '')
  .replace(/^([A-Z]{3}|[A-Z]\d|\d[A-Z]|[A-Z]{2})0+(?=\d)/, '$1');

function station(airport) {
  return {
    name: airport.iata || airport.icao || airport.name,
    lat: airport.location?.lat ?? 0,
    lng: airport.location?.lon ?? 0,
  };
}

function local(time) {
  const match = time?.local?.match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)/);
  return match && { date: match[1], time: match[2] };
}

function revised(movement) {
  const next = local(movement.actualTime) || local(movement.revisedTime);
  const scheduled = local(movement.scheduledTime);
  if (next && (next.date !== scheduled.date || next.time !== scheduled.time)) return next;
}

export function flightOptions(rows, date) {
  const options = [];
  for (const row of rows) {
    const { departure, arrival } = row;
    const out = local(departure?.scheduledTime);
    const back = local(arrival?.scheduledTime);
    // An arrival on the requested date can belong to yesterday's departure.
    if (out?.date !== date || !back || !departure.airport || !arrival.airport) continue;
    const origin = station(departure.airport);
    const destination = station(arrival.airport);
    if (!origin.name || !destination.name) continue;
    const utc = movement => Date.parse(movement.scheduledTime.utc?.replace(' ', 'T'));
    const minutes = Math.round((utc(arrival) - utc(departure)) / 60000);
    options.push({
      origin, destination,
      originName: departure.airport.name, destinationName: arrival.airport.name,
      durationMin: minutes > 0 ? minutes : undefined,
      distanceKm: Math.round(row.greatCircleDistance?.km) || undefined,
      flight: {
        airline: row.airline?.name, number: row.number,
        departureDate: out.date, departureTime: out.time,
        arrivalDate: back.date, arrivalTime: back.time,
        terminal: terminal(departure.terminal), arrivalTerminal: terminal(arrival.terminal),
        gate: departure.gate || undefined,
      },
      status: row.status, aircraft: row.aircraft?.model,
      baggage: arrival.baggageBelt,
      revisedDeparture: revised(departure), revisedArrival: revised(arrival),
    });
  }
  return options;
}

// Work in calendar days, independent of the server's timezone and DST.
function referenceDates(date, today) {
  const daysAhead = (Date.parse(date) - today) / day;
  if (daysAhead < 30) return [];
  const first = today + (14 + daysAhead % 7) * day;
  let second = first + 14 * day;
  if (new Date(second).getUTCMonth() === new Date(today).getUTCMonth()) second += 7 * day;
  return [first, second].filter(ms => ms < Date.parse(date)).map(isoDay);
}

function estimate(option, date) {
  const { origin, destination, originName, destinationName, durationMin, distanceKm, flight } = option;
  const offset = Date.parse(flight.arrivalDate) - Date.parse(flight.departureDate);
  // A different day's operational data (especially gates) is not predictive.
  return {
    origin, destination, originName, destinationName, durationMin, distanceKm,
    flight: {
      ...flight, gate: undefined, referenceDate: flight.departureDate,
      departureDate: date, arrivalDate: isoDay(Date.parse(date) + offset),
    },
  };
}

async function requestSchedule(number, date, key) {
  const response = await fetch(`https://${host}/flights/number/${number}/${date}?dateLocalRole=Departure&withLocation=false&withAircraftImage=false`, {
    headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': host },
    redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  if (response.status === 429) return { error: 'limit' };
  if ([204, 404].includes(response.status)) return { options: [] };
  if (response.status === 400) {
    const { message } = await response.json();
    if (/must not be later than .* ahead/i.test(message)) return { options: [] };
  }
  if (!response.ok) return { error: 'unavailable' };
  return { options: flightOptions(await response.json(), date) };
}

/** @param {() => Promise<Response | null>} [beforeLookup] */
export async function lookupFlight(body, key, beforeLookup) {
  const number = typeof body?.number === 'string' && normalizeNumber(body.number);
  const date = body?.date;
  if (!number || !/^(?:[A-Z]{3}|[A-Z]\d|\d[A-Z]|[A-Z]{2})\d{1,4}[A-Z]?$/.test(number) ||
      typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    return { error: 'invalid' };
  }
  if (!key) return { error: 'unavailable' };
  if (beforeLookup) {
    const denied = await beforeLookup();
    if (denied) return denied;
  }
  try {
    const exact = await requestSchedule(number, date, key);
    if (exact.error || exact.options.length) return exact;
    const today = Date.parse(isoDay(Date.now()));
    for (const reference of referenceDates(date, today)) {
      // RapidAPI's free tier permits one request per second.
      await new Promise(resolve => setTimeout(resolve, 1050));
      const result = await requestSchedule(number, reference, key);
      if (result.error) return result;
      const options = result.options.filter(option =>
        normalizeNumber(option.flight.number) === number && !/^cancell?ed$/i.test(option.status));
      if (options.length) return { options: options.map(option => estimate(option, date)) };
    }
    return exact;
  } catch {
    return { error: 'unavailable' };
  }
}

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format, isValid, parseISO } from 'date-fns';
import { flightTickets } from './flightTickets.js';
import { formatDuration } from './money.js';
import {
  destinationCost, destCountry, destName, effectiveLastStop, expenseCost, legOf, legTotals,
  modeColor, tripDays, tripStats, withDates,
} from './store.js';
import { getSession, sessionEmail } from './auth.js';
import { currentDateLocale, currentLang, currentLocale, dirOf, translate } from './i18n.js';
import { renderTripMapImage } from './staticMap.js';
import { pdfCover } from './pdfCover.js';
import { print as ink } from './pdfTheme.js';
import { presets, stayFor } from './tripSections.js';
import bodyFont from '../assets/fonts/NotoSansHebrew-Book.ttf?inline';
import displayFont from '../assets/fonts/Fraunces-Medium.ttf?inline';
import hebrewDisplay from '../assets/fonts/IBMPlexSansHebrew-Medium.ttf?inline';

const BODY = 'NotoSansHebrew';
const DISPLAY = 'Fraunces';
const HEBREW = 'PlexHebrew';
const margin = 36;
const top = 60;
const bottom = 56;

function registerFonts(doc, rtl) {
  // jsPDF needs TrueType rather than the browser's WOFF2 fonts. Inline the
  // local subsets so the export also works after losing connectivity.
  for (const [name, data] of [[BODY, bodyFont], [DISPLAY, displayFont], [HEBREW, hebrewDisplay]]) {
    doc.addFileToVFS(`${name}.ttf`, data.split(',')[1]);
    doc.addFont(`${name}.ttf`, name, 'normal');
  }

  // AutoTable wraps logical text first. Reorder each finished line exactly
  // once, keeping embedded times, prices and Latin place names intact.
  const text = doc.text.bind(doc);
  doc.text = (value, x, y, options, transform) => text(value, x, y, {
    ...options, isInputVisual: false, isOutputVisual: true,
    isInputRtl: rtl && /[\u0590-\u05ff]/.test(String(value)),
    isOutputRtl: false, isSymmetricSwapping: true,
  }, transform);
}

function displayFace(text) {
  if (/^[\u0590-\u05ff\s-]+$/.test(text)) return HEBREW;
  // Mixed-script titles need the full body face, including punctuation.
  return /^[\x20-\xff\u2010-\u2026]+$/.test(text) ? DISPLAY : BODY;
}

function sanitizeFilename(name) {
  return name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/[. ]+$/, '') || 'trip';
}

function roundedImage(doc, image, kind, x, y, width, height, radius) {
  doc.saveGraphicsState();
  doc.roundedRect(x, y, width, height, radius, radius, null);
  doc.clip();
  doc.discardPath();
  doc.addImage(image, kind, x, y, width, height);
  doc.restoreGraphicsState();
}

/** A4 travel guide. All layout dimensions are in points, measured from the
 * reading edge. Map geography and photographs themselves never mirror. */
export async function exportTripPdf(trip, selected = presets.full) {
  const show = id => selected.includes(id);
  const lang = currentLang();
  const rtl = dirOf(lang) === 'rtl';
  const t = (key, vars) => translate(lang, key, vars);
  const locale = currentDateLocale();
  const date = (value, pattern = 'd MMM yyyy') => format(value, pattern, { locale });
  const numbers = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: trip.currency === 'JPY' ? 0 : 2 });
  const money = amount => `${numbers.format(amount)} ${trip.currency}`;
  const title = trip.title?.trim() || t('pdf.untitledTrip');
  const destinations = withDates(trip);
  const days = tripDays(trip, destinations);
  const stats = tripStats(trip);
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  registerFonts(doc, rtl);
  doc.setProperties({ title, creator: t('app.name') });
  doc.setLanguage(lang);

  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const content = width - margin * 2;
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const at = (offset, size = 0) => rtl ? width - margin - offset - size : margin + offset;
  const line = (offset, y, length, color = ink.line) => {
    doc.setDrawColor(color).setLineWidth(.7).line(at(offset), y, at(offset + length), y);
  };
  const write = (value, offset, y, size, color = ink.ink, face = BODY, align = start) => {
    doc.setFont(face, 'normal').setFontSize(size).setTextColor(color);
    doc.text(String(value), at(offset), y, { align });
  };
  const heading = (label, offset, y) => {
    line(offset, y - 6, 16, ink.brass);
    write(label, offset + 23, y, 18, ink.evergreen, displayFace(label));
  };

  const dateRange = `${date(parseISO(trip.startDate))} – ${date(parseISO(trip.endDate))}`;
  const generated = show('author') ? t('pdf.generatedBy', {
    date: date(new Date(), 'd MMM yyyy, HH:mm'),
    username: sessionEmail(getSession()) || t('pdf.localDevice'),
  }) : t('pdf.summary');
  const stopsLabel = destinations.length === 1 ? t('planner.oneStop') : t('picker.stops', { count: destinations.length });
  const nightsLabel = t('header.nightsPlanned', { value: stats.plannedNights, total: stats.totalNights });
  const categories = [
    ['sleeping', t('budget.sleeping')], ['transport', t('budget.transport')],
    ['attractions', t('budget.attractions')], ['reservations', t('budget.reserved')],
    ...(stats.general ? [['general', t('budget.general')]] : []),
  ];

  // Capture the translated data before waiting for the cover or map.
  const onward = stop => legOf(stop).map(seg => {
    const stations = [seg.origin?.name, seg.destination?.name].filter(Boolean).join(' – ');
    return [t(`mode.${seg.mode}`), stations].filter(Boolean).join(': ');
  }).join('\n') || '–';
  const place = (stop, fallback = '–') => [destName(stop) || fallback, destCountry(stop)].filter(Boolean).join('\n');
  const last = effectiveLastStop(trip);
  const tickets = show('flights') ? flightTickets(trip, destinations) : [];
  const route = [
    ...(show('transport') && trip.origin ? [['', place(trip.origin, t('budget.origin')), '–', '–', '–', onward(trip.origin), money(legTotals(trip.origin, trip).cost)]] : []),
    ...destinations.map((stop, i) => [
      String(i + 1), place(stop), String(stop.nights), date(stop.startDate, 'd MMM'),
      date(stop.endDate, 'd MMM'), onward(stop), money(destinationCost(trip, stop)),
    ]),
    ...(show('transport') && last ? [['', place(last, t('budget.lastStop')), '–', '–', '–', '–', '–']] : []),
  ];
  const daily = days.map((day, i) => {
    const { attractions, reservations } = day.entry;
    const stay = stayFor(day);
    const activity = (item, fallback) => [item.time, item.name || t(fallback)].filter(Boolean).join('  ');
    const plans = [
      ...(show('itinerary') ? attractions.map(a => activity(a, 'pdf.attraction')) : []),
      ...(show('reservations') ? reservations.map(r => activity(r, 'pdf.reservation')) : []),
    ];
    return [String(i + 1), date(day.date, 'EEE d MMM'), destName(day.dest) || '–',
      [stay?.name, stay?.address].filter(Boolean).join('\n') || '–', plans.join('\n') || t('pdf.noPlans')];
  });

  const face = displayFace(title);
  let size = 34;
  doc.setFont(face, 'normal').setFontSize(size);
  let lines = doc.splitTextToSize(title, content - 48);
  while (lines.length > 2 && size > 16) {
    size -= 2;
    doc.setFontSize(size);
    lines = doc.splitTextToSize(title, content - 48);
  }
  if (lines.length > 4) {
    lines = lines.slice(0, 4);
    lines[3] = `${lines[3].slice(0, -3)}...`;
  }
  const coverHeight = show('photos') ? 178 : 70 + lines.length * size * 1.2;
  const mapWidth = show('budget') ? 264 : content;
  const mapHeight = show('budget') ? 160 : 202;
  const [cover, map] = await Promise.all([
    show('photos') && pdfCover(trip, content, coverHeight, rtl).catch(() => null),
    show('map') && renderTripMapImage(
      show('transport') ? trip : {},
      show('transport') ? destinations : destinations.map(d => ({ ...d, transportOut: [] })),
      Math.round(mapWidth * 2.5), mapHeight * 2.5,
    ).catch(() => null),
  ]);
  if (cover) roundedImage(doc, cover, 'JPEG', margin, top, content, coverHeight, 14);
  else doc.setFillColor(ink.evergreen).roundedRect(margin, top, content, coverHeight, 14, 14, 'F');
  let y = top + coverHeight;
  lines.forEach((text, i) => write(text, 24, y - 48 - (lines.length - i - 1) * size * 1.2, size, ink.paper, face));
  write(dateRange, 24, y - 22, 11, ink.paper);
  if (show('destinations')) write(nightsLabel, content - 24, y - 22, 10, ink.paper, BODY, end);

  // Map and spending share one spread. An unplaced trip gets a full-width
  // budget instead of an empty map or a placeholder page.
  y += 36;
  const budgetOffset = map ? mapWidth + 23 : 0;
  const budgetWidth = content - budgetOffset;
  if (map) {
    heading(t('pdf.map'), 0, y);
    roundedImage(doc, map.dataUrl, 'PNG', at(0, mapWidth), y + 12, mapWidth, mapHeight, 10);
    let offset = 0;
    let legendY = y + mapHeight + 27;
    for (const mode of map.modes) {
      const label = t(`mode.${mode}`);
      doc.setFont(BODY, 'normal').setFontSize(9);
      const itemWidth = doc.getTextWidth(label) + 29;
      if (offset + itemWidth > mapWidth) { offset = 0; legendY += 14; }
      doc.setFillColor(modeColor(mode)).roundedRect(at(offset, 11), legendY - 5, 11, 3, 1, 1, 'F');
      write(label, offset + 16, legendY, 9, ink.muted);
      offset += itemWidth;
    }
  }
  if (show('budget')) {
    heading(t('tab.budget'), budgetOffset, y);
    doc.setFillColor(ink.linen).roundedRect(at(budgetOffset, budgetWidth), y + 12, budgetWidth, 190, 10, 10, 'F');
    const inset = budgetOffset + 16;
    write(t('budget.total'), inset, y + 33, 9, ink.muted);
    const total = money(stats.total);
    doc.setFont(DISPLAY, 'normal').setFontSize(23);
    write(total, inset, y + 58, Math.min(23, 23 * (budgetWidth - 32) / doc.getTextWidth(total)), ink.evergreen, DISPLAY);
    const barWidth = budgetWidth - 32;
    doc.setFillColor(ink.line).rect(at(inset, barWidth), y + 69, barWidth, 6, 'F');
    let progress = 0;
    categories.forEach(([key, label], i) => {
      const share = stats.total ? stats[key] / stats.total : 0;
      const length = share * barWidth;
      doc.setFillColor(ink[key]);
      if (length > 0) doc.rect(at(inset + progress, length), y + 69, length, 6, 'F');
      progress += length;
      const rowY = y + 95 + i * (categories.length === 5 ? 22 : 28);
      doc.circle(at(inset + 3), rowY - 3, 3, 'F');
      write(label, inset + 12, rowY, 9.5);
      write(`${Math.round(share * 100)}%`, inset + barWidth * .54, rowY, 8.5, ink.muted, BODY, end);
      write(money(stats[key]), content - 16, rowY, 9.5, ink.ink, BODY, end);
    });
  }
  if (map || show('budget')) y += map && !show('budget') ? mapHeight + 62 : 237;

  // Reverse the actual columns, not just the text alignment. AutoTable keeps
  // a day's items together when possible and repeats headers across pages.
  function table(label, headers, widths, rows, { caption, schedule = false, prices = false } = {}) {
    if (!rows.length) return;
    const minimum = schedule ? 41 + Math.min(3, rows.length) * 42 : 94;
    if (y + minimum > height - bottom) { doc.addPage(); y = top + 12; }
    const order = row => rtl ? [...row].reverse() : row;
    const columns = order(widths);
    const numberColumn = rtl ? widths.length - 1 : 0;
    const section = baseline => {
      heading(label, 0, baseline);
      if (caption) write(caption, content, baseline, 10, ink.muted, BODY, end);
    };
    section(y);
    autoTable(doc, {
      theme: 'plain',
      startY: y + 13,
      margin: { top: top + 25, bottom, left: margin, right: margin },
      head: [order(headers)], body: rows.map(order),
      rowPageBreak: 'avoid',
      styles: {
        font: BODY, fontStyle: 'normal', fontSize: 9.5, textColor: ink.ink,
        halign: start, valign: 'middle', cellPadding: { horizontal: 6, vertical: 8 },
        minCellHeight: schedule ? 40 : 32, overflow: 'linebreak',
      },
      columnStyles: Object.fromEntries(columns.map((cellWidth, i) => [i, { cellWidth }])),
      headStyles: { fillColor: ink.evergreen, textColor: ink.paper, fontStyle: 'normal', fontSize: 9, minCellHeight: 28 },
      alternateRowStyles: { fillColor: ink.linen },
      willDrawPage: data => { if (data.pageNumber > 1) section(top + 12); },
      didParseCell({ column, cell, section }) {
        if (column.index === numberColumn) cell.styles.halign = 'center';
        if (column.index === (rtl ? 0 : widths.length - 1)) {
          if (prices) cell.styles.halign = end;
          else if (schedule && section === 'body' && cell.raw === t('pdf.noPlans')) cell.styles.textColor = ink.muted;
        }
      },
      willDrawCell({ section, column, cell }) {
        if (section !== 'body' || column.index !== numberColumn || !cell.text[0]) return;
        // Paint the cell ourselves so copying a row doesn't copy its number twice.
        if (cell.styles.fillColor === ink.linen) {
          doc.setFillColor(ink.linen).rect(cell.x, cell.y, cell.width, cell.height, 'F');
        }
        const center = cell.x + cell.width / 2;
        const mid = cell.y + cell.height / 2;
        doc.setFillColor(schedule ? ink.mint : ink.evergreen).circle(center, mid, 10, 'F');
        doc.setTextColor(schedule ? ink.evergreen : ink.paper).setFont(BODY, 'normal').setFontSize(9);
        doc.text(cell.text[0], center, mid + 3, { align: 'center' });
        return false;
      },
    });
    y = doc.lastAutoTable.finalY + 34;
  }

  // Remove hidden columns entirely, including prices embedded in the route.
  function selectedTable(label, columns, rows, options) {
    const visible = columns.filter(column => column.enabled !== false);
    const fixed = visible.reduce((sum, column) => sum + (column.width || 0), 0);
    const flexible = visible.filter(column => !column.width).length;
    table(label, visible.map(column => column.label),
      visible.map(column => column.width || (content - fixed) / flexible),
      rows.map(row => visible.map(column => row[column.index])), options);
  }
  if (show('destinations') || show('transport')) {
    selectedTable(t(show('destinations') ? 'tab.destinations' : 'sections.transport'), [
      { index: 0, label: '', width: 32 },
      { index: 1, label: t('plan.destination') },
      { index: 2, label: t('plan.nights'), width: 46, enabled: show('destinations') },
      { index: 3, label: t('pdf.from'), width: 56, enabled: show('destinations') },
      { index: 4, label: t('pdf.to'), width: 56, enabled: show('destinations') },
      { index: 5, label: t('pdf.onwardTransport'), enabled: show('transport') },
      { index: 6, label: t('pdf.cost'), width: 92, enabled: show('budget') && show('destinations') },
    ], route, { caption: stopsLabel, prices: show('budget') && show('destinations') });
  }
  if (show('destinations') && !route.length) {
    heading(t('tab.destinations'), 0, y);
    write(t('plan.emptyTitle'), 0, y + 24, 11, ink.muted);
    y += 55;
  }
  // Each pass is a single printable unit. Use text and vector paths so
  // airport codes and times stay searchable even on a monochrome printout.
  function ticketCard(ticket, first) {
    const { flight, origin, destination } = ticket;
    const flightDate = value => isValid(parseISO(value || '')) ? date(parseISO(value)) : '';
    const fields = ['boarding', 'gate', 'seat'].filter(key => flight[key]);
    const summary = [ticket.durationMin && formatDuration(ticket.durationMin),
      ticket.distanceKm && `${ticket.distanceKm} ${t('unit.km')}`,
      show('budget') && ticket.cost && money(expenseCost(trip, ticket))].filter(Boolean).join(' · ');
    const estimate = flightDate(flight.referenceDate);
    const endpoints = [origin.name || t('flight.departure'), destination.name || t('flight.arrival')];
    const names = endpoints.map(name => {
      const size = name.length <= 4 ? 20 : 12;
      doc.setFont(BODY, 'normal').setFontSize(size);
      return { size, lines: doc.splitTextToSize(name, content / 2 - 70) };
    });
    const extra = (Math.max(...names.map(name => name.lines.length)) - 1) * 15;
    const terminalRow = flight.terminal || flight.arrivalTerminal ? 15 : 0;
    const body = 110 + extra + terminalRow + (estimate ? 19 : 0);
    const cardHeight = body + (fields.length || summary ? 40 : 0);
    if (y + cardHeight + (first ? 16 : 0) > height - bottom) {
      doc.addPage(); y = top + 12; first = true;
    }
    if (first) {
      heading(t('sections.flights'), 0, y);
      if (tickets.some(item => item.flight.source === 'aerodatabox')) {
        write('AeroDataBox', content, y, 9, ink.muted, BODY, end);
        doc.link(at(content - 65, 65), y - 11, 65, 14, { url: 'https://aerodatabox.com/' });
      }
      y += 16;
    }
    doc.setFillColor(ink.linen).roundedRect(margin, y, content, cardHeight, 10, 10, 'F');
    doc.setFillColor(ink.evergreen).roundedRect(margin, y, content, 30, 10, 10, 'F');
    doc.rect(margin, y + 15, content, 15, 'F');
    const airline = flight.airline || t('flight.pass');
    doc.setFont(BODY, 'normal').setFontSize(12);
    write(airline, 16, y + 20, Math.min(12, 12 * (content - 130) / doc.getTextWidth(airline)), ink.paper);
    write(flight.number || '', content - 16, y + 20, 12, ink.paper, BODY, end);
    if (estimate) write(t('flight.estimated', { date: estimate }), content / 2, y + 45, 9, ink.evergreen, BODY, 'center');
    const base = y + body - terminalRow;
    names.forEach(({ lines, size }, i) => {
      const x = i ? content - 16 : 16;
      const align = i ? end : start;
      const side = i ? 'arrival' : 'departure';
      const terminal = i ? flight.arrivalTerminal : flight.terminal;
      lines.forEach((text, j) => write(text, x, base - 54 - extra + j * 15, size, ink.evergreen, BODY, align));
      write(flight[`${side}Time`] || '', x, base - 32, 16, ink.ink, BODY, align);
      write(flightDate(flight[`${side}Date`]), x, base - 14, 10, ink.muted, BODY, align);
      if (terminal) write(`${t('flight.terminal')} ${terminal}`, x, base + 1, 10, ink.evergreen, BODY, align);
    });
    const mid = content / 2;
    const planeY = base - 39;
    doc.setLineDashPattern([3, 3], 0);
    line(mid - 46, planeY, 32, ink.brass); line(mid + 14, planeY, 32, ink.brass);
    if (fields.length || summary) line(0, y + body, content);
    doc.setLineDashPattern([], 0);
    const sign = rtl ? -1 : 1;
    doc.setFillColor(ink.evergreen).lines([[8,-1],[ -4,-8],[2,0],[7,8],[5,0],[2,1],[-2,1],[-5,0],[-7,8],[-2,0],[4,-8],[-8,-1]], at(mid - 10), planeY, [sign,1], 'F', true);
    if (fields.length || summary) {
      const stub = y + body;
      for (const edge of [0, content]) doc.setFillColor(ink.paper).circle(at(edge), stub, 5, 'F');
      fields.forEach((key, i) => {
        write(t(`flight.${key}`), 16 + i * 84, stub + 14, 8, ink.muted);
        write(flight[key], 16 + i * 84, stub + 29, 10, ink.ink);
      });
      write(summary, content - 16, stub + 24, 9, ink.evergreen, BODY, end);
    }
    y += cardHeight + 14;
  }
  tickets.forEach((ticket, index) => ticketCard(ticket, index === 0));
  if (tickets.length) y += 18;
  const plans = show('itinerary') || show('reservations');
  if (plans || show('stays')) {
    selectedTable(t(plans ? 'tab.dayByDay' : 'sections.stays'), [
      { index: 0, label: t('pdf.day'), width: 32 },
      { index: 1, label: t('pdf.date'), width: 82 },
      { index: 2, label: t('pdf.stop'), width: 90 },
      { index: 3, label: t('plan.accommodationCol'), enabled: show('stays') },
      { index: 4, label: t(show('itinerary') ? 'pdf.plan' : 'sections.reservations'), enabled: plans },
    ], daily, { schedule: true });
  }
  if (show('notes')) {
    const notes = destinations.flatMap((d, i) => d.notes?.trim() ? [[String(i + 1), destName(d), d.notes]] : []);
    table(t('sections.notes'), ['', t('pdf.stop'), t('details.notes')], [32, 125, content - 157], notes);
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    const cx = at(11);
    const sign = rtl ? -1 : 1;
    doc.setFillColor(ink.evergreen).circle(cx, 33, 11, 'F');
    doc.setDrawColor(ink.paper).setLineWidth(1.1);
    doc.lines([[11 * sign, -6], [-5 * sign, 11], [-1.5 * sign, -4.5], [-4.5 * sign, -.5]], cx - 5.5 * sign, 33.5);
    doc.line(cx - sign, 34, cx + 5.5 * sign, 27.5);
    write(t('app.name'), 29, 39, 17, ink.evergreen, DISPLAY);
    doc.setFont(BODY, 'normal').setFontSize(8.5);
    const byline = doc.splitTextToSize(generated, content - 140);
    byline.forEach((part, i) => write(part, content, 36 + (i - (byline.length - 1) / 2) * 10, 8.5, ink.muted, BODY, end));
    line(0, height - 42, content);
    line(0, height - 42, 28, ink.brass);
    write(t('pdf.footer', { app: t('app.name') }), 0, height - 24, 9, ink.muted);
    write(t('pdf.page', { page, pages }), content, height - 24, 9, ink.evergreen, BODY, end);
  }
  doc.save(`${sanitizeFilename(title)}.pdf`);
}

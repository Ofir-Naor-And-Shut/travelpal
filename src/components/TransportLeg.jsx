import { useCallback, useId, useState } from "react";
import { flightDeparture } from '../lib/flightTickets.js';
import Reveal from './Reveal.jsx';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bus,
  Car,
  ChevronDown,
  CircleDashed,
  Clock,
  Coins,
  Footprints,
  GripVertical,
  Paperclip,
  Plane,
  Plus,
  Ruler,
  Ship,
  TrainFront,
  Trash2,
  X,
} from "lucide-react";
import PlaceSearchInput from "./PlaceSearchInput.jsx";
import { FlightFields, FlightPass } from './FlightPass.jsx';
import DocumentsPanel from "./DocumentsPanel.jsx";
import {
  TRANSPORT_MODES,
  addSegment,
  addSegmentDoc,
  destName,
  legOf,
  legTotals,
  modeColor,
  num,
  removeSegment,
  removeSegmentDoc,
  reorderSegments,
  setSegmentStation,
  updateSegment,
  useTrip,
} from "../lib/store.js";
import { formatDuration, formatExpense } from "../lib/money.js";
import ExpenseField from './ExpenseField.jsx';
import { useDragReorder } from "../lib/useDragReorder.js";
import { useI18n } from "../lib/i18n.js";
import { useEditorReadOnly } from './EditorAccess.js';

const ICONS = {
  none: CircleDashed,
  plane: Plane,
  train: TrainFront,
  bus: Bus,
  car: Car,
  ferry: Ship,
  walk: Footprints,
};

export function TransportIcon({ mode, ...props }) {
  const Icon = ICONS[mode] ?? TrainFront;
  return <Icon {...props} />;
}

export default function TransportLeg({ from, to, suggestedKm }) {
  const readOnly = useEditorReadOnly();
  const trip = useTrip();
  const { t } = useI18n();
  const [expanded, setExpanded] = useState([]);
  const [added, setAdded] = useState(null);
  const segments = legOf(from);
  const multiple = segments.length > 1;
  const drag = useDragReorder((a, b) => reorderSegments(from.id, a, b));
  const metrics = item => [
    num(item.durationMin) ? formatDuration(item.durationMin) : '',
    num(item.distanceKm) ? `${item.distanceKm} ${t('unit.km')}` : '',
    num(item.cost) ? formatExpense(trip, item) : '',
  ].filter(Boolean);
  const totals = multiple ? metrics(legTotals(from, trip)) : [];

  function add() {
    const id = addSegment(from.id);
    setAdded(id);
    setExpanded(ids => [...ids, id]);
  }
  function toggle(id) {
    setExpanded(ids => ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id]);
  }

  return (
    <div className="relative max-w-2xl">
      <ol aria-label={t('transport.journey', { name: destName(to) })}>
        {segments.map((segment, i) => <SegmentRow
          key={segment.id} segment={segment} index={i} total={segments.length}
          originCenter={from} destinationCenter={to}
          departureDate={flightDeparture(from, to, i)} summary={metrics(segment)}
          open={expanded.includes(segment.id)} toggle={() => toggle(segment.id)}
          drag={drag} suggestedKm={suggestedKm} autoFocus={added === segment.id}
          onFocused={() => setAdded(null)}
        />)}
      </ol>
      {(multiple || !segments.length || expanded.includes(segments[0].id)) && (
        <div className="relative flex flex-wrap items-center justify-between gap-x-3 pb-1 ps-12">
          <span aria-hidden className="absolute inset-y-0 start-[27px] w-0.5 bg-line-strong" />
          {multiple && <span className="tabular flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {segments.length === 2 ? t('transport.change') : t('transport.changes', { n: segments.length - 1 })}
            {totals.length > 0 && <span className="font-medium text-fg">
              <span className="sr-only">{t('transport.journeyTotal')}: </span>{totals.join(' · ')}
            </span>}
          </span>}
          {!readOnly && <button type="button" className="btn-ghost min-h-11 px-1 text-sm text-accent-ink" onClick={add}>
            <Plus size={15} /> {t(segments.length ? 'transport.addSegment' : 'transport.add')}
          </button>}
        </div>
      )}
    </div>
  );
}

function SegmentRow({
  segment,
  departureDate,
  index,
  total,
  originCenter,
  destinationCenter,
  drag, open, toggle, summary, suggestedKm, autoFocus, onFocused,
}) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  const panel = useId();
  const multiple = total > 1;
  const flight = segment.mode === 'plane';
  const from = segment.origin.name || (index === 0 ? destName(originCenter) : '');
  const to = segment.destination.name || (index === total - 1 ? destName(destinationCenter) : '');
  const showRoute = segment.origin.name || segment.destination.name ||
    (!multiple && segment.mode !== 'none' && (from || to));
  const color = modeColor(segment.mode);

  return (
    <li
      {...(readOnly ? {} : drag.itemProps(index))}
      className={`relative py-1.5 ${drag.dragIndex === index ? 'opacity-40' : ''}`}
    >
      <span aria-hidden className="absolute inset-y-0 start-[27px] w-0.5 opacity-50" style={{ background: color }} />
      {drag.dragging && drag.overIndex === index && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-accent ${
            drag.overAfter ? "-bottom-px" : "-top-px"
          }`}
        />
      )}

      <div className="relative flex items-center">
        <button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={toggle}
          className="group flex min-h-11 min-w-0 flex-1 items-center rounded-xl bg-transparent ps-3 text-start">
          <span aria-hidden className="relative me-3 grid size-8 shrink-0 place-items-center rounded-full border bg-surface ring-4 ring-canvas"
            style={{ borderColor: color, color: `color-mix(in srgb, ${color} 48%, var(--c-fg))` }}>
            <TransportIcon mode={segment.mode} size={17} />
            {multiple && <span className="tabular absolute -end-1.5 -bottom-1 grid size-4 place-items-center rounded-full bg-fg text-2xs font-semibold text-surface ring-2 ring-canvas">{index + 1}</span>}
          </span>
          {multiple && <span className="sr-only">{t('transport.leg', { n: index + 1 })}: </span>}
          {flight ? <FlightPass segment={segment} departureDate={departureDate}
            from={index === 0 ? originCenter : null} to={index === total - 1 ? destinationCenter : null}
            summary={summary} open={open} /> : (
            <span className={`flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 py-2.5 transition-colors group-hover:bg-raised
              ${open ? 'border-accent bg-accent-soft' : 'border-line bg-surface'}`}>
              <span className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="font-semibold text-fg">{t(!readOnly && segment.mode === 'none' ? 'transport.add' : `mode.${segment.mode}`)}</span>
                  {showRoute && <span className="flex min-w-0 items-center gap-1.5 text-muted">
                    <bdi>{from || t('transport.originStation')}</bdi>
                    <ArrowRight aria-hidden size={14} className="shrink-0 rtl:-scale-x-100" />
                    <bdi>{to || t('transport.destinationStation')}</bdi>
                  </span>}
                </span>
                {summary.length > 0 && <span className="tabular block text-xs text-muted">{summary.join(' · ')}</span>}
              </span>
              {segment.documents.length > 0 && <span className="flex items-center gap-1 text-xs text-muted"><Paperclip size={13} />{segment.documents.length}</span>}
              <ChevronDown aria-hidden size={15} className={`shrink-0 text-muted motion-safe:transition-transform ${open ? 'rotate-180' : ''}`} />
            </span>
          )}
        </button>
        {!readOnly && multiple && <span {...drag.gripProps()} title={t('transport.dragHint')} aria-hidden
          className="hidden h-11 w-8 shrink-0 cursor-grab place-items-center text-subtle hover:text-fg active:cursor-grabbing lg:grid">
          <GripVertical size={18} />
        </span>}
      </div>

      <Reveal open={open} className="relative mt-2 rounded-xl border border-line bg-surface p-3 shadow-sm @[480px]:ms-14">
        <SegmentEditor panel={panel} segment={segment} departureDate={departureDate}
          originCenter={originCenter} destinationCenter={destinationCenter} index={index} total={total}
          suggestedKm={suggestedKm} autoFocus={autoFocus} onFocused={onFocused} />
      </Reveal>
    </li>
  );
}

function SegmentEditor({ panel, segment, departureDate, originCenter, destinationCenter,
  index, total, suggestedKm, autoFocus, onFocused }) {
  const { t } = useI18n();
  const destId = originCenter.id;
  const [showDocs, setShowDocs] = useState(false);
  const readOnly = useEditorReadOnly();
  const originBias = index === 0 ? originCenter : destinationCenter;
  const destinationBias = index === total - 1 ? destinationCenter : originCenter;
  const handleAddDoc = useCallback(
    (meta) => addSegmentDoc(destId, segment.id, meta),
    [destId, segment.id],
  );
  const handleRemoveDoc = useCallback(
    (doc) => removeSegmentDoc(destId, segment.id, doc.id),
    [destId, segment.id],
  );

  return (
    <div id={panel} className="@container">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="sr-only" aria-live="polite">
          {t('transport.leg', { n: index + 1 })}
        </span>

        <select
          disabled={readOnly}
          className="field min-w-0 !w-auto !py-1 !text-xs"
          autoFocus={autoFocus}
          onFocus={autoFocus ? onFocused : undefined}
          value={segment.mode}
          onChange={(e) =>
            updateSegment(destId, segment.id, { mode: e.target.value })
          }
          aria-label={t("transport.mode")}
        >
          {/* Not a real choice — a passively-created leg's placeholder value,
              so the select reads correctly until a mode is actually picked. */}
          <option value="none" hidden disabled>
            {t("mode.none")}
          </option>
          {TRANSPORT_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {t(`mode.${m.id}`)}
            </option>
          ))}
        </select>

        <span className="flex-1" />

        <button
          type="button"
          onClick={() => setShowDocs((v) => !v)}
          aria-expanded={showDocs}
          aria-label={t("transport.docs", { n: index + 1 })}
          title={t("transport.docLabel")}
          className={`relative grid size-11 lg:size-8 shrink-0 place-items-center rounded-full border transition-colors
            focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              showDocs
                ? "border-line-strong bg-raised text-fg"
                : segment.documents.length > 0
                  ? "border-line-strong bg-surface text-fg"
                  : "border-line-strong bg-surface text-subtle hover:text-fg"
            }`}
        >
          <Paperclip size={14} />
          {segment.documents.length > 0 && (
            <span className="tabular absolute -end-1 -top-1 grid size-4 place-items-center rounded-full bg-fg text-2xs font-medium text-surface ring-2 ring-surface">
              {segment.documents.length}
            </span>
          )}
        </button>

        {!readOnly && <button
          type="button"
          className="icon-btn size-11 lg:size-8"
          onClick={() => removeSegment(destId, segment.id)}
          aria-label={t("transport.removeSegment", { n: index + 1 })}
        >
          <Trash2 size={14} />
        </button>}
      </div>

      {segment.mode === 'plane' ? <FlightFields segment={segment} departureDate={departureDate} destId={destId} originBias={originBias} destinationBias={destinationBias} />
        : <div className="grid gap-2 @[390px]:grid-cols-2">
        <label className="text-xs text-muted">
          {t("transport.originStation")}
          <PlaceSearchInput
            value={segment.origin}
            onChange={(station) =>
              setSegmentStation(destId, segment.id, "origin", station)
            }
            center={originBias}
            placeholder={t("transport.originPlaceholder")}
            label={t("transport.originStation")}
            className="mt-1"
          />
        </label>

        <label className="text-xs text-muted">
          {t("transport.destinationStation")}
          <PlaceSearchInput
            value={segment.destination}
            onChange={(station) =>
              setSegmentStation(destId, segment.id, "destination", station)
            }
            center={destinationBias}
            placeholder={t("transport.destinationPlaceholder")}
            label={t("transport.destinationStation")}
            className="mt-1"
          />
        </label>
      </div>}

      <ExtraFields destId={destId} segment={segment} />

      {!readOnly && (total > 1 ? <div className="mt-3 flex items-center gap-1 border-t border-line pt-1">
        <span className="me-auto text-xs text-muted">{t('transport.leg', { n: index + 1 })}</span>
        {[ArrowUp, ArrowDown].map((Icon, i) => {
          const target = index + (i === 0 ? -1 : 1);
          const label = t(i === 0 ? 'transport.earlier' : 'transport.later', { n: index + 1 });
          return <button type="button" key={i} className="icon-btn size-11" title={label} aria-label={label}
            disabled={target < 0 || target >= total} onClick={() => reorderSegments(destId, index, target)}>
            <Icon size={17} />
          </button>;
        })}
      </div> : suggestedKm > 0 && (
        <button type="button" className="mt-2 text-xs text-muted underline underline-offset-2 hover:text-fg"
          onClick={() => updateSegment(destId, segment.id, { distanceKm: suggestedKm })}>
          {t('transport.useStraight', { km: suggestedKm })}
        </button>
      ))}

      {showDocs && (
        <div className="mt-2 border-t border-line pt-2">
          <DocumentsPanel
            slot={`segment:${segment.id}`}
            docs={segment.documents}
            onAdd={handleAddDoc}
            onRemove={handleRemoveDoc}
            label={t("transport.docLabel")}
            hint={t("transport.docHint")}
            compact
          />
        </div>
      )}
    </div>
  );
}

/**
 * Duration, distance and cost are optional. Most hops only need a mode and a
 * pair of stations, so the numbers stay out of the way until asked for: a
 * field appears once it holds a value or the user adds it, and removing it
 * clears the value rather than leaving a stray zero in the totals.
 */
const EXTRAS = [
  {
    key: "durationMin",
    labelKey: "transport.duration",
    chipKey: "transport.durationShort",
    icon: Clock,
    step: "1",
  },
  {
    key: "distanceKm",
    labelKey: "transport.distance",
    chipKey: "transport.distanceShort",
    icon: Ruler,
    step: "0.1",
  },
  {
    key: "cost",
    labelKey: "transport.cost",
    chipKey: "transport.cost",
    icon: Coins,
    step: "0.01",
  },
];

function ExtraFields({ destId, segment }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  // Fields added in this session that are still empty; a value of its own is
  // enough to keep a field on screen across renders.
  const [pinned, setPinned] = useState(() => new Set());

  const isShown = (key) => num(segment[key]) > 0 || pinned.has(key);

  const show = (key) => setPinned((prev) => new Set(prev).add(key));

  const hide = (key) => {
    setPinned((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (num(segment[key]) !== 0)
      updateSegment(destId, segment.id, { [key]: 0 });
  };

  const shown = EXTRAS.filter((f) => isShown(f.key));
  const hidden = EXTRAS.filter((f) => !isShown(f.key));

  return (
    <>
      {shown.length > 0 && (
        <div className="mt-2 grid gap-2 @[540px]:grid-cols-[1fr_1fr_12rem]">
          {shown.map((field) => {
            const label = t(field.labelKey);
            const remove = !readOnly && (
              <button type="button" onClick={() => hide(field.key)}
                aria-label={t('transport.removeField', { field: label })}
                className="rounded-full p-0.5 text-subtle transition-colors hover:bg-raised hover:text-fg">
                <X size={12} />
              </button>
            );
            if (field.key === 'cost') return (
              <ExpenseField key={field.key} item={segment} action={remove} className="@[540px]:col-start-3"
                autoFocus={pinned.has(field.key) && !segment.cost}
                onChange={patch => updateSegment(destId, segment.id, patch)} />
            );
            return (
              <label
                key={field.key}
                className="text-xs text-muted"
              >
                <span className="flex items-center justify-between gap-1">
                  {label}
                  {remove}
                </span>
                {field.key === "durationMin" ? (
                  <DurationInputs
                    minutes={segment.durationMin}
                    onChange={(v) =>
                      updateSegment(destId, segment.id, { durationMin: v })
                    }
                    autoFocus={pinned.has(field.key) && !segment[field.key]}
                  />
                ) : (
                  <input
                    readOnly={readOnly}
                    type="number"
                    min="0"
                    step={field.step}
                    className="field tabular mt-1 !py-1 !text-xs"
                    value={segment[field.key] || ""}
                    placeholder="0"
                    autoFocus={pinned.has(field.key) && !segment[field.key]}
                    aria-label={label}
                    onChange={(e) =>
                      updateSegment(destId, segment.id, {
                        [field.key]: num(e.target.value),
                      })
                    }
                  />
                )}
              </label>
            );
          })}
        </div>
      )}

      {!readOnly && hidden.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {hidden.map((field) => {
            const Icon = field.icon;
            return (
              <button
                key={field.key}
                type="button"
                onClick={() => show(field.key)}
                className="inline-flex min-h-11 lg:min-h-0 items-center gap-1 rounded-full border border-line-strong bg-surface px-2 py-0.5
                           text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
              >
                <Plus size={12} />
                <Icon size={12} />
                {t(field.chipKey)}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/**
 * Hours + minutes side by side, easier to reason about than one raw minutes
 * total. Store-agnostic — the caller decides what `onChange(totalMinutes)`
 * does, so both a transport segment and an attraction leg can reuse it.
 */
export function DurationInputs({ minutes, onChange, autoFocus }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  const total = num(minutes);
  const hours = Math.floor(total / 60);
  const mins = total % 60;

  const commit = (h, m) => {
    const clampedH = Math.max(0, Math.round(h) || 0);
    const clampedM = Math.min(59, Math.max(0, Math.round(m) || 0));
    onChange(clampedH * 60 + clampedM);
  };

  return (
    <div className="mt-1 flex items-center gap-1">
      <input
        readOnly={readOnly}
        type="number"
        min="0"
        step="1"
        className="field tabular !w-14 !py-1 !text-xs"
        value={hours || ""}
        placeholder="0"
        autoFocus={autoFocus}
        aria-label={t("transport.hours")}
        onChange={(e) => commit(e.target.value, mins)}
      />
      <span className="text-2xs text-subtle">
        {t("transport.hoursShort")}
      </span>
      <input
        readOnly={readOnly}
        type="number"
        min="0"
        max="59"
        step="1"
        className="field tabular !w-14 !py-1 !text-xs"
        value={mins || ""}
        placeholder="0"
        aria-label={t("transport.minutes")}
        onChange={(e) => commit(hours, e.target.value)}
      />
      <span className="text-2xs text-subtle">
        {t("transport.minutesShort")}
      </span>
    </div>
  );
}

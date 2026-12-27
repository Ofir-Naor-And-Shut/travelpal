import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from 'framer-motion';
import Reveal from './Reveal.jsx';
import {
  Bed,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";
import {
  addDestDoc,
  destCountry,
  destName,
  ensureDestinationNames,
  ensureDestinationPhoto,
  moveDestination,
  removeDestDoc,
  removeDestination,
  setNights,
  updateDestination,
} from "../lib/store.js";
import { formatDay } from "../lib/store.js";
import { useEditorReadOnly } from './EditorAccess.js';
import DocumentsPanel from "./DocumentsPanel.jsx";
import HotelSearchInput from "./HotelSearchInput.jsx";
import { openLightbox } from "../lib/lightbox.js";
import { useI18n } from "../lib/i18n.js";
import ExpenseField from './ExpenseField.jsx';

export default function DestinationRow({
  dest,
  index,
  isFirst,
  isLast,
  active,
  onHover,
  onOpenDay,
  dragProps = {},
  gripProps = {},
  isDragging = false,
  dropBefore = false,
  dropAfter = false,
}) {
  const { t, lang } = useI18n();
  const readOnly = useEditorReadOnly();
  const stayLabel = readOnly ? t('plan.accommodationCol') : t('plan.addAccommodation');

  // The URL of a stored photo that failed to load — hides that image and
  // falls back to the order badge alone.
  const [failedPhoto, setFailedPhoto] = useState("");
  const [accOpen, setAccOpen] = useState(false);

  // Fill in a Pexels photo once the stop is placed; the store no-ops if it
  // already has one or there's no key.
  useEffect(() => {
    if (!readOnly && !dest.photoUrl) ensureDestinationPhoto(dest.id);
  }, [dest.id, dest.photoUrl, readOnly]);

  // Look up the stop's name in the other language once. Runs for trips saved
  // before per-language naming existed, so they fill in just by being shown.
  useEffect(() => {
    if (!readOnly) ensureDestinationNames(dest.id);
  }, [dest.id, readOnly]);

  const nightWord =
    dest.nights === 1 ? t("plan.night") : t("plan.nightsPlural");

  const reduce = useReducedMotion();
  return (
    // Keep native HTML drag handlers on the li. Motion consumes onDragStart
    // and onDragEnd as gesture callbacks rather than forwarding them.
    <li
      {...dragProps}
      onMouseEnter={() => onHover?.(dest.id)}
      onMouseLeave={() => onHover?.(null)}
    >
    <motion.div layout="position"
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: isDragging ? -4 : 0, scale: isDragging ? 1.015 : 1 }}
      transition={{ type: 'spring', stiffness: 490, damping: 38, opacity: {duration: .16, delay: Math.min(index, 5) * .025} }}
      className={`glass-card relative ${isDragging ? "z-10 shadow-lg" : ""} ${
        active && !isDragging ? "glass-card-active" : ""
      }`}
    >
      {/* Insertion line: shows exactly where the row will land, which reads
          the same whether you came from above or below. */}
      {(dropBefore || dropAfter) && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full bg-accent ${
            dropBefore ? "-top-px" : "-bottom-px"
          }`}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2 p-3 @[700px]:flex-nowrap @[700px]:gap-4">
        {/* Grip + order badge + name + derived dates */}
        <div className="relative flex min-w-0 flex-1 basis-full items-center gap-2 @[700px]:basis-48">
          {!readOnly && <span
            {...gripProps}
            title={t("plan.dragHint")}
            aria-hidden
            className="-ms-1 cursor-grab text-subtle transition-colors hover:text-fg active:cursor-grabbing"
          >
            <GripVertical size={16} />
          </span>}
          <span
            aria-hidden
            className={`tabular absolute start-3 top-0 z-10 grid size-7 shrink-0 place-items-center rounded-full border text-xs font-medium transition-colors ${
              active
                ? "border-accent bg-accent text-on-accent"
                : "border-line-strong bg-surface text-muted"
            }`}
          >
            {index + 1}
          </span>
          {dest.photoUrl && dest.photoUrl !== failedPhoto ? (
            <button
              type="button"
              onClick={() => openLightbox(dest.photoUrl)}
              aria-label={t("photo.view", { name: dest.name })}
              className="shrink-0 overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <img
                src={dest.photoUrl}
                alt=""
                aria-hidden
                onError={() => {
                  setFailedPhoto(dest.photoUrl);
                }}
                loading="lazy"
                className="h-24 w-20 object-cover hover:opacity-90 @[480px]:w-28"
              />
            </button>
          ) : (
            <span aria-hidden className="photo-panel grid h-24 w-20 shrink-0 place-items-center rounded-lg font-display text-3xl @[480px]:w-28">
              {Array.from(destName(dest))[0]}
            </span>
          )}
          <div className="min-w-0 flex-1 ps-1">
            <input
              readOnly={readOnly}
              value={destName(dest)}
              // Renaming sets the name for the language on screen only, which
              // is how a stop with no Hebrew name gets one without disturbing
              // its English.
              onChange={(e) =>
                updateDestination(dest.id, {
                  names: { ...dest.names, [lang]: e.target.value },
                })
              }
              onDoubleClick={(e) => {
                // Overrides the browser's select-a-word, which is the trade the
                // shortcut asks for.
                e.preventDefault();
                onOpenDay?.(dest.id);
              }}
              aria-label={t("plan.nameLabel", { n: index + 1 })}
              title={t("plan.openDayHint")}
              className="w-full truncate rounded border-none bg-transparent p-0 font-display text-city font-medium text-fg"
            />
            <p className="tabular truncate text-xs text-muted">
              {formatDay(dest.startDate)} – {formatDay(dest.endDate)}
              {destCountry(dest) && ` · ${destCountry(dest)}`}
            </p>
            <button
              type="button"
              onClick={() => setAccOpen((v) => !v)}
              aria-expanded={accOpen}
              title={dest.sleeping?.name ? undefined : stayLabel}
              className={`mt-1 inline-flex h-7 max-w-full items-center gap-1.5 truncate rounded-md border px-2 text-xs transition-colors hover:bg-raised hover:text-fg ${
                dest.sleeping?.name
                  ? "border-line-strong text-fg"
                  : "border-dashed border-line-strong text-muted"
              }`}
            >
              <Bed size={14} className="shrink-0 text-subtle" />
              <span
                className="truncate"
              >
                {dest.sleeping?.name || stayLabel}
              </span>
            </button>
          </div>
        </div>

        {/* Nights stepper. The fixed width only applies once the pane is wide
            enough to show the column header, where alignment matters; below
            that the row wraps and natural sizing keeps it compact. */}
        <div className="flex shrink-0 items-center justify-center gap-2 @[700px]:w-38 lg:@[700px]:w-29">
          <div className="flex items-center gap-1 rounded-full bg-raised px-1 py-1">
            {!readOnly && <button
              type="button"
              className="stepper-btn !size-6"
              onClick={() => setNights(dest.id, dest.nights - 1)}
              disabled={dest.nights <= 0}
              aria-label={t("plan.removeNight", { name: dest.name })}
            >
              <Minus size={14} />
            </button>}
            <span className="tabular w-10 text-center text-sm font-medium">
              {dest.nights}
              <span className="block text-2xs font-normal text-subtle">
                {nightWord}
              </span>
            </span>
            {!readOnly && <button
              type="button"
              className="stepper-btn !size-6"
              onClick={() => setNights(dest.id, dest.nights + 1)}
              aria-label={t("plan.addNight", { name: dest.name })}
            >
              <Plus size={14} />
            </button>}
          </div>
        </div>

        {/* Reorder + delete */}
        {!readOnly && <div className="flex shrink-0 items-center justify-end gap-0.5 border-s border-line ps-2 @[700px]:w-38 lg:@[700px]:w-26">
          <button
            type="button"
            className="icon-btn"
            disabled={isFirst}
            onClick={() => moveDestination(dest.id, -1)}
            aria-label={t("plan.moveEarlier", { name: dest.name })}
          >
            <ChevronUp size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={isLast}
            onClick={() => moveDestination(dest.id, 1)}
            aria-label={t("plan.moveLater", { name: dest.name })}
          >
            <ChevronDown size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => removeDestination(dest.id)}
            aria-label={t("plan.remove", { name: dest.name })}
          >
            <Trash2 size={16} />
          </button>
        </div>}
      </div>

      <Reveal open={accOpen} className="border-t border-line p-4">
          <DestinationAccommodation dest={dest} />
      </Reveal>
    </motion.div>
    </li>
  );
}

/**
 * The destination's default accommodation — every night here uses it unless
 * that night sets its own (see the Daily planner's per-night card, which this
 * mirrors: same fields, same document panel). Its files land in `sleepingDocs`,
 * so they show up under the Details tab exactly like today.
 */
function DestinationAccommodation({ dest }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  const sleeping = dest.sleeping ?? { name: "", cost: 0, address: "" };

  const handleAdd = useCallback(
    (meta) => addDestDoc(dest.id, "sleepingDocs", meta),
    [dest.id],
  );
  const handleRemove = useCallback(
    (doc) => removeDestDoc(dest.id, "sleepingDocs", doc.id),
    [dest.id],
  );

  const patch = (fields) =>
    updateDestination(dest.id, { sleeping: { ...sleeping, ...fields } });

  return (
    <section className="rounded-lg border border-line bg-raised p-3">
      <h4 className="col-head">{t("dayStay.title")}</h4>
      <p className="mt-1 text-xs text-subtle">
        {t("plan.accommodationHint")}
      </p>

      <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-2">
        <label className="text-xs text-muted">
          {t("dayStay.name")}
          <HotelSearchInput
            name={sleeping.name}
            onPatch={patch}
            lat={dest.lat}
            lng={dest.lng}
          />
        </label>
        <ExpenseField item={sleeping} onChange={patch} />
      </div>

      <label className="mt-2 block text-xs text-muted">
        {t("dayStay.address")}
        <input
          readOnly={readOnly}
          className="field mt-1 !py-1 !text-xs"
          placeholder={t("dayStay.addressPlaceholder")}
          value={sleeping.address}
          onChange={(e) => patch({ address: e.target.value })}
        />
      </label>

      <div className="mt-2 border-t border-line pt-2">
        <DocumentsPanel
          slot={`sleepingDocs:${dest.id}`}
          docs={dest.sleepingDocs}
          onAdd={handleAdd}
          onRemove={handleRemove}
          label={t("dayStay.docs")}
          hint={t("dayStay.docsHint")}
          icon={Bed}
          compact
        />
      </div>
    </section>
  );
}

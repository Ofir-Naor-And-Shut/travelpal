import { useCallback, useEffect, useState } from "react";
import Sheet from './Sheet.jsx';
import TripAvatar from './TripAvatar.jsx';
import {
  ArrowRight,
  Bed,
  Download,
  Eye,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Receipt,
  Ticket,
  Trash2,
  X,
} from "lucide-react";
import DocumentsPanel, { AttachmentRow, PreviewModal } from "./DocumentsPanel.jsx";
import {
  addDestDoc,
  addGeneralExpense,
  addGeneralExpenseDoc,
  addSegmentDoc,
  dayKey,
  destinationDocuments,
  effectiveLastStop,
  formatDay,
  getDay,
  legOf,
  expenseCost,
  removeDayAccommodationDoc,
  removeDestDoc,
  removeGeneralExpense,
  removeGeneralExpenseDoc,
  removeReservationDoc,
  removeSegmentDoc,
  updateDestination,
  updateGeneralExpense,
  destCountry,
  destName,
} from "../lib/store.js";
import {
  ICON_FOR,
  deleteDocEverywhere,
  downloadDoc,
  formatBytes,
  kindOf,
} from "../lib/docs.js";
import { formatMoney } from "../lib/money.js";
import ExpenseField from './ExpenseField.jsx';
import { useI18n } from "../lib/i18n.js";
import { useEditorReadOnly } from './EditorAccess.js';

// Sentinel tab value for the trip-wide expenses sub-tab (not a destination id).
const GENERAL = "__general__";

// Transport is stored on the departure point, including the optional origin.
// Both views reference that same segment, even after the stops are reordered.
function documentsForStop(trip, index) {
  const dest = trip.destinations[index];
  const previous = trip.destinations[index - 1] ?? trip.origin;
  const next = trip.destinations[index + 1] ?? effectiveLastStop(trip);
  const arriving = { from: previous, to: dest, direction: 'arriving' };
  const departing = { from: dest, to: next, direction: 'departing' };
  const incoming = legOf(previous).flatMap((segment, segmentIndex) =>
    segment.documents.map(doc => ({
      doc, kind: 'transport', route: arriving, segmentId: segment.id,
      segmentIndex, mode: segment.mode,
    })),
  );
  const own = destinationDocuments(trip, dest).map(item =>
    item.kind === 'transport' ? { ...item, route: departing } : item,
  );
  return { arriving, departing, items: [...incoming, ...own] };
}

function RouteLabel({ route }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1 [overflow-wrap:anywhere]">
      <bdi>{destName(route.from) || t('budget.origin')}</bdi>
      {route.to && <>
        <ArrowRight size={14} aria-hidden className="rtl:-scale-x-100" />
        <bdi>{destName(route.to) || t('budget.lastStop')}</bdi>
      </>}
    </span>
  );
}

function TransportDocuments({ route }) {
  const { t } = useI18n();
  const segments = legOf(route.from);
  return (
    <div className="space-y-4">
      <h3 className="display text-2xl">{t(`details.${route.direction}`)}</h3>
      {route.from && route.to && <p className="text-sm"><RouteLabel route={route} /></p>}
      {!segments.length && <p className="text-sm text-muted">{t('details.noTransport')}</p>}
      {segments.map((segment, i) => (
        <div key={segment.id} className="border-t border-line pt-4">
          <DocumentsPanel
            slot={`segment:${segment.id}`}
            compact
            label={<span className="grid gap-1">
              <span>{segments.length > 1 && `${i + 1}. `}{t(`mode.${segment.mode}`)}</span>
              {(segment.origin?.name || segment.destination?.name) && (
                <span className="text-xs font-normal">
                  <RouteLabel route={{from: segment.origin?.name ? segment.origin : route.from, to: segment.destination?.name ? segment.destination : route.to}} />
                </span>
              )}
            </span>}
            hint={t('transport.docHint')}
            docs={segment.documents}
            onAdd={meta => addSegmentDoc(route.from.id, segment.id, meta)}
            onRemove={doc => removeSegmentDoc(route.from.id, segment.id, doc.id)}
          />
        </div>
      ))}
    </div>
  );
}

// Common trip-wide costs offered as one-tap starting points. i18n keys, so the
// button label localizes and the "already added" check compares by label.
const GENERAL_EXAMPLES = [
  "details.exInsurance",
  "details.exDriving",
  "details.exVisa",
  "details.exVaccination",
  "details.exSim",
  "details.exParking",
];

/** Every distinct accommodation name set across the stop's own nights (each
 * falling back to the destination's default when a night has no override of
 * its own), or a "not set"/"multiple" summary. */
function accommodationSummary(trip, dest, t) {
  const names = new Set();
  for (let n = 0; n < dest.nights; n += 1) {
    const name = (
      getDay(trip, dayKey(dest.id, n)).accommodation?.name ||
      dest.sleeping?.name ||
      ""
    ).trim();
    if (name) names.add(name);
  }
  if (names.size === 0) return t("details.accommodationNone");
  if (names.size === 1) return [...names][0];
  return t("details.accommodationMultiple", { n: names.size });
}

export default function DetailsView({
  trip,
  destinations,
  focusDestId,
  onFocusHandled,
}) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState(destinations[0]?.id ?? null);

  // Arriving from a map pin: jump to that stop, then release the request so a
  // later manual tab change isn't snapped back.
  useEffect(() => {
    if (!focusDestId) return;
    setSelectedId(focusDestId);
    onFocusHandled?.();
  }, [focusDestId, onFocusHandled]);

  // Follow along if the selected stop is renamed away, deleted or reordered —
  // but never yank the user off the trip-wide "General" tab.
  useEffect(() => {
    if (selectedId === GENERAL) return;
    if (destinations.length === 0) {
      setSelectedId(null);
    } else if (!destinations.some((d) => d.id === selectedId)) {
      setSelectedId(destinations[0].id);
    }
  }, [destinations, selectedId]);

  const isGeneral = selectedId === GENERAL;
  const dest = destinations.find((d) => d.id === selectedId);
  const index = dest ? destinations.indexOf(dest) : -1;
  const generalCount = (trip.generalExpenses ?? []).length;
  const documents = destinations.map((_, i) => documentsForStop(trip, i));

  return (
    <div className="mx-auto max-w-6xl px-5 py-5 md:px-8">
      {/* Destination sub-tabs on one end; the trip-wide "General" tab pinned
          to the other, set apart from the stops it doesn't belong to. */}
      <div
        role="tablist"
        aria-label={t("details.destinations")}
        className="mb-5 flex items-center gap-2"
      >
        <div className="-mx-1 flex min-w-0 flex-1 gap-2 overflow-x-auto px-1 pb-1">
          {destinations.map((d, i) => {
            const selected = d.id === selectedId;
            const count = documents[i].items.length;
            return (
              <button
                key={d.id}
                role="tab"
                type="button"
                aria-selected={selected}
                onClick={() => setSelectedId(d.id)}
                className={`flex h-9 shrink-0 items-center gap-2 rounded-lg border ps-1.5 pe-3 text-sm transition-colors
                  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    selected
                      ? "border-accent/25 is-selected font-medium"
                      : "border-line bg-surface text-muted hover:text-fg"
                  }`}
              >
                <span
                  className={`tabular grid size-6 place-items-center rounded-full border text-2xs font-medium ${
                    selected
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line-strong bg-surface text-fg"
                  }`}
                >
                  {i + 1}
                </span>
                <span className="max-w-[10rem] truncate">{destName(d)}</span>
                {count > 0 && (
                  <span className="tabular text-xs text-subtle">{count}</span>
                )}
              </button>
            );
          })}
        </div>

        <span aria-hidden className="h-6 w-px shrink-0 bg-line" />

        <button
          role="tab"
          type="button"
          aria-selected={isGeneral}
          onClick={() => setSelectedId(GENERAL)}
          className={`flex h-9 shrink-0 items-center gap-2 rounded-lg border ps-1.5 pe-3 text-sm transition-colors
            focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              isGeneral
                ? "border-accent/25 is-selected font-medium"
                : "border-line bg-surface text-muted hover:text-fg"
            }`}
        >
          <span
            className={`grid size-6 place-items-center rounded-full border ${
              isGeneral
                ? "border-accent bg-accent text-on-accent"
                : "border-line-strong bg-surface text-fg"
            }`}
          >
            <Receipt size={12} />
          </span>
          <span>{t("details.general")}</span>
          {generalCount > 0 && (
            <span className="tabular text-xs text-subtle">{generalCount}</span>
          )}
        </button>
      </div>

      {isGeneral ? (
        <GeneralExpensesPanel trip={trip} />
      ) : dest ? (
        <DestinationDetails key={dest.id} trip={trip} dest={dest} index={index} documents={documents[index]} />
      ) : (
        <p className="px-8 py-12 text-center text-sm text-muted">
          {t("details.empty")}
        </p>
      )}
    </div>
  );
}

/** One destination's notes, accommodation summary and documents. */
function DestinationDetails({ trip, dest, index, documents }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  const [openDocs, setOpenDocs] = useState(null);
  const { items } = documents;
  const groups = [
    { id: 'arriving', icon: PlaneLanding, count: items.filter(i => i.route?.direction === 'arriving').length },
    { id: 'staying', icon: Bed, count: items.filter(i => i.kind === 'sleeping' || i.kind === 'accommodation').length },
    { id: 'departing', icon: PlaneTakeoff, count: items.filter(i => i.route?.direction === 'departing').length },
  ];
  const travel = openDocs === 'travelDocs';
  const slot = travel ? 'travelDocs' : 'sleepingDocs';

  return (
    <>
      <div role="tabpanel" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="contents lg:col-span-7 lg:flex lg:flex-col lg:gap-6">
          <section className="card overflow-hidden">
            <div className="photo-panel h-48 rounded-none lg:h-64">
              <TripAvatar trip={dest} cover fallback={null} />
              <div className="photo-caption">
            <h2 className="display truncate text-4xl font-medium lg:text-5xl"><bdi>{destName(dest)}</bdi></h2>
            <p className="tabular mt-2 text-sm">
              {t("details.stop", { n: index + 1 })} ·{" "}
              {formatDay(dest.startDate)} – {formatDay(dest.endDate)} ·{" "}
              {dest.nights}{" "}
              {dest.nights === 1 ? t("plan.night") : t("plan.nightsPlural")}
            </p>

              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 p-5">
              <div className="min-w-0">
                <span className="text-xs text-subtle">
                  {t("details.accommodation")}
                </span>
                <p className="mt-1 truncate text-sm font-medium text-fg">
                  {accommodationSummary(trip, dest, t)}
                </p>
              </div>
              <div className="min-w-0">
                <span className="text-xs text-subtle">
                  {t("details.country")}
                </span>
                <p className="mt-1 truncate text-sm font-medium text-fg">
                  {destCountry(dest) || "—"}
                </p>
              </div>
            </div>
          </section>

          <section className="card order-last flex flex-1 flex-col p-5">
            <h3 className="col-head mb-3">{t("details.notes")}</h3>
            <textarea
              readOnly={readOnly}
              rows={8}
              className="field min-h-[220px] flex-1 resize-y"
              placeholder={t("details.notesPlaceholder")}
              value={dest.notes}
              onChange={(e) =>
                updateDestination(dest.id, { notes: e.target.value })
              }
            />
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:col-span-5">
          <div className="grid grid-cols-3 gap-2 lg:gap-3">
            {groups.map(({ id, icon: Icon, count }) => (
              <button key={id} type="button" onClick={() => setOpenDocs(id)}
                className="card card-interactive flex flex-col items-center gap-1 px-1 py-4">
                <Icon size={21} className={`mb-2 text-accent ${id !== 'staying' ? 'rtl:-scale-x-100' : ''}`} />
                <span className="text-sm font-medium">{t(`details.${id}`)}</span>
                <span className="tabular text-xs text-muted">{count} {t(count === 1 ? 'docs.file' : 'docs.files')}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn-ghost w-full justify-start" onClick={() => setOpenDocs('travelDocs')}>
            <Ticket size={16} /> {t('details.otherTravelDocs')}
            <span className="tabular ms-auto text-xs">{dest.travelDocs.length}</span>
            <Plus size={16} />
          </button>
          <AllDocumentsSection items={items} dest={dest} />
        </div>
      </div>

      {openDocs && (
        <DocsModal label={t(`details.${openDocs}`)} onClose={() => setOpenDocs(null)}>
          {openDocs === 'arriving' || openDocs === 'departing' ? (
            <TransportDocuments route={documents[openDocs]} />
          ) : (
            <DocSlot destId={dest.id} slot={slot} docs={dest[slot]}
              icon={travel ? Ticket : Bed} label={t(`details.${slot}`)}
              hint={t(travel ? 'details.travelHint' : 'details.sleepingHint')}
            />
          )}
          {openDocs === 'staying' && (
            <PerNightAccommodationDocs trip={trip} dest={dest} />
          )}
        </DocsModal>
      )}
    </>
  );
}

function DocsModal({ label, onClose, children }) {
  const { t } = useI18n();
  return (
    <Sheet label={label} onClose={onClose}>
      {close => <div className="min-h-0 overflow-auto p-6">
        <button
          type="button"
          className="btn-ghost absolute end-3 top-3 z-10 !px-2"
          onClick={close}
          aria-label={t("docs.closePreview")}
        >
          <X size={18} />
        </button>
        <div className="pe-8">{children}</div>
      </div>}
    </Sheet>
  );
}

/**
 * Trip-wide costs that belong to no single stop — insurance, visas, an
 * international driving licence. Each rolls into the budget total and can keep
 * its own paperwork, exactly like a reservation or a stay. Shown as its own
 * Details sub-tab, alongside the destinations.
 */
function GeneralExpensesPanel({ trip }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();
  const expenses = trip.generalExpenses ?? [];
  const total = expenses.reduce((sum, e) => sum + expenseCost(trip, e), 0);

  // Don't re-offer an example that's already been added by name.
  const taken = new Set(
    expenses.map((e) => e.name.trim().toLowerCase()).filter(Boolean),
  );
  const suggestions = GENERAL_EXAMPLES.filter(
    (key) => !taken.has(t(key).toLowerCase()),
  );

  return (
    <div role="tabpanel" className="mx-auto max-w-3xl">
      <section className="card p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="col-head">{t("details.general")}</h2>
          {expenses.length > 0 && (
            <span className="tabular text-sm font-medium text-fg">
              {formatMoney(total, trip.currency)}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-subtle">{t("details.generalDesc")}</p>

        {!readOnly && suggestions.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-xs text-subtle">
              {t("details.generalExamples")}
            </p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => addGeneralExpense({ name: t(key) })}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs text-fg transition-colors hover:bg-raised"
                >
                  <Plus size={12} className="text-muted" /> {t(key)}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {expenses.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line-strong bg-surface px-4 py-8 text-center text-sm text-muted">
              {t("details.generalEmpty")}
            </p>
          ) : (
            expenses.map((expense) => (
              <GeneralExpenseRow
                key={expense.id}
                expense={expense}
              />
            ))
          )}
        </div>

        {!readOnly && <button
          type="button"
          className="btn-soft mt-3 !py-1.5 text-sm"
          onClick={() => addGeneralExpense()}
        >
          <Plus size={16} /> {t("details.generalAdd")}
        </button>}
        {trip.unfiled?.length > 0 && <>
          <h3 className="col-head mt-5">{t('docs.unfiled')}</h3>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {trip.unfiled.map(doc => <AttachmentRow key={doc.id} doc={doc} />)}
          </ul>
        </>}
      </section>
    </div>
  );
}

function GeneralExpenseRow({ expense }) {
  const readOnly = useEditorReadOnly();
  const { t } = useI18n();

  // Stable callbacks so the uploader doesn't re-run its effect on every render.
  const handleAdd = useCallback(
    (meta) => addGeneralExpenseDoc(expense.id, meta),
    [expense.id],
  );
  const handleRemove = useCallback(
    (doc) => removeGeneralExpenseDoc(expense.id, doc.id),
    [expense.id],
  );

  function remove() {
    expense.documents.filter(doc => !doc.attachment).forEach(doc => deleteDocEverywhere(doc));
    removeGeneralExpense(expense.id);
  }

  return (
    <div className="rounded-lg border border-line bg-raised p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-[2_1_12rem] text-xs text-muted">
          {t("details.generalName")}
          <input
            readOnly={readOnly}
            className="field mt-1 !py-1 !text-xs"
            placeholder={t("details.generalNamePlaceholder")}
            value={expense.name}
            onChange={(e) =>
              updateGeneralExpense(expense.id, { name: e.target.value })
            }
          />
        </label>
        <ExpenseField item={expense} className="flex-[1_1_11rem]"
          onChange={patch => updateGeneralExpense(expense.id, patch)} />
        {!readOnly && <button
          type="button"
          className="icon-btn"
          onClick={remove}
          aria-label={t("details.generalRemove")}
          title={t("details.generalRemove")}
        >
          <Trash2 size={14} />
        </button>}
      </div>

      <div className="mt-2 border-t border-line pt-2">
        <DocumentsPanel
          slot={`expense:${expense.id}`}
          docs={expense.documents}
          onAdd={handleAdd}
          onRemove={handleRemove}
          label={t("details.generalDocs")}
          hint={t("dayStay.docsHint")}
          icon={Receipt}
          compact
        />
      </div>
    </div>
  );
}

function AllDocumentsSection({ items, dest }) {
  const { t } = useI18n();
  const [preview, setPreview] = useState(null);

  function tagFor(item) {
    switch (item.kind) {
      case "travel":
        return t("details.travelDocs");
      case "sleeping":
        return t("details.sleepingDocs");
      case "accommodation":
        return t("details.tagAccommodation", { n: item.nightIndex + 1 });
      case "reservation":
        return t("details.tagReservation", {
          n: item.nightIndex + 1,
          name: item.reservationName || t("reserved.fallback"),
        });
      case "transport":
        return (
          <span className="grid gap-1">
            <span>{t(`details.${item.route.direction}`)} · {t(`mode.${item.mode}`)}
              {legOf(item.route.from).length > 1 && ` ${item.segmentIndex + 1}`}
            </span>
            <RouteLabel route={item.route} />
          </span>
        );
      default:
        return "";
    }
  }

  function remove(item) {
    if (item.kind === "travel" || item.kind === "sleeping") {
      removeDestDoc(
        dest.id,
        item.kind === "travel" ? "travelDocs" : "sleepingDocs",
        item.doc.id,
      );
    } else if (item.kind === "accommodation") {
      removeDayAccommodationDoc(item.key, item.doc.id);
    } else if (item.kind === "reservation") {
      removeReservationDoc(item.key, item.reservationId, item.doc.id);
    } else if (item.kind === "transport") {
      removeSegmentDoc(item.route.from.id, item.segmentId, item.doc.id);
    }
    deleteDocEverywhere(item.doc);
  }

  return (
    <section className="card flex-1 p-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="col-head">{t("details.allDocuments")}</h3>
        <span className="tabular text-xs text-subtle">
          {items.length || t("docs.none")}{" "}
          {items.length === 1 ? t("docs.file") : t("docs.files")}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-muted">{t("details.allDocumentsEmpty")}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
          {items.map((item) => {
            const doc = item.doc;
            if (doc.attachment) return <AttachmentRow key={doc.id} doc={doc} tag={tagFor(item)} />;
            const kind = kindOf(doc.type, doc.name);
            const Icon = ICON_FOR[kind];
            return (
              <li
                key={doc.id}
                className="group flex flex-wrap items-center justify-end gap-1 px-3 py-2 text-sm hover:bg-raised lg:gap-2"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-raised text-muted">
                  <Icon size={16} />
                </span>
                <span className="min-w-0 flex-1 basis-[calc(100%-3rem)] lg:basis-0">
                    <bdi className="block font-medium text-fg [overflow-wrap:anywhere]">{doc.name}</bdi>
                  <span className="flex flex-wrap items-center gap-1 text-xs text-muted">
                    <span className="tabular">{formatBytes(doc.size)}</span>
                    <span aria-hidden>·</span>
                    <span className="min-w-0 text-xs text-muted">
                      {tagFor(item)}
                    </span>
                  </span>
                </span>

                {kind !== "file" && (
                  <button
                    type="button"
                    className="icon-btn transition-[opacity,background-color,color] lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                    onClick={() => setPreview(doc)}
                    aria-label={t("docs.preview", { name: doc.name })}
                  >
                    <Eye size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn transition-[opacity,background-color,color] lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                  onClick={() => downloadDoc(doc.id, doc.name, doc.storagePath)}
                  aria-label={t("docs.download", { name: doc.name })}
                >
                  <Download size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn transition-[opacity,background-color,color] lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                  onClick={() => remove(item)}
                  aria-label={t("docs.delete", { name: doc.name })}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {preview && (
        <PreviewModal doc={preview} onClose={() => setPreview(null)} />
      )}
    </section>
  );
}

/**
 * The destination's per-night accommodation files — added a night at a time in
 * the daily planner — surfaced read-only inside the Lodging documents modal so
 * every place a stay's paperwork can live shows up together. New uploads still
 * belong to the night, so they stay in the planner card.
 */
function PerNightAccommodationDocs({ trip, dest }) {
  const { t } = useI18n();
  const [preview, setPreview] = useState(null);
  const items = destinationDocuments(trip, dest).filter(
    (i) => i.kind === "accommodation",
  );

  if (items.length === 0) return null;

  function remove(item) {
    removeDayAccommodationDoc(item.key, item.doc.id);
    deleteDocEverywhere(item.doc);
  }

  return (
    <div className="mt-5 border-t border-line pt-4">
      <h4 className="col-head mb-2">{t("details.perNightDocs")}</h4>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {items.map((item) => {
          const doc = item.doc;
          if (doc.attachment) return <AttachmentRow key={doc.id} doc={doc}
            tag={t('details.tagAccommodation', { n: item.nightIndex + 1 })} />;
          const kind = kindOf(doc.type, doc.name);
          const Icon = ICON_FOR[kind];
          return (
            <li
              key={doc.id}
              className="flex items-center gap-3 px-3 py-2 text-sm"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-raised text-muted">
                <Icon size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-fg">
                  {doc.name}
                </span>
                <span className="flex flex-wrap items-center gap-1 text-xs text-muted">
                  <span className="tabular">{formatBytes(doc.size)}</span>
                  <span aria-hidden>·</span>
                  <span className="rounded border border-line px-1 text-2xs text-muted">
                    {t("details.tagAccommodation", { n: item.nightIndex + 1 })}
                  </span>
                </span>
              </span>

              {kind !== "file" && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPreview(doc)}
                  aria-label={t("docs.preview", { name: doc.name })}
                >
                  <Eye size={16} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={() => downloadDoc(doc.id, doc.name, doc.storagePath)}
                aria-label={t("docs.download", { name: doc.name })}
              >
                <Download size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => remove(item)}
                aria-label={t("docs.delete", { name: doc.name })}
              >
                <Trash2 size={16} />
              </button>
            </li>
          );
        })}
      </ul>

      {preview && (
        <PreviewModal doc={preview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

function DocSlot({ destId, slot, docs, icon: Icon, label, hint }) {
  // Stable callbacks so the uploader doesn't re-run its effect on every render.
  const handleAdd = useCallback(
    (meta) => addDestDoc(destId, slot, meta),
    [destId, slot],
  );
  const handleRemove = useCallback(
    (doc) => removeDestDoc(destId, slot, doc.id),
    [destId, slot],
  );

  return (
    <DocumentsPanel
      slot={`${slot}:${destId}`}
      docs={docs}
      onAdd={handleAdd}
      onRemove={handleRemove}
      label={label}
      hint={hint}
      icon={Icon}
    />
  );
}

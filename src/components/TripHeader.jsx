import { useEffect, useRef, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { CalendarDays, Check, HelpCircle, Moon, Pencil } from "lucide-react";
import Pip from "./Pip.jsx";
import { TripCurrencySelect } from './CurrencyAccess.jsx';
import ProgressRing from "./ProgressRing.jsx";
import AppControls from "./AppControls.jsx";
import TripMenu from "./TripMenu.jsx";
import TripPhotoControl from "./TripPhotoControl.jsx";
import { updateTrip } from "../lib/store.js";
import { hasSupabase } from "../lib/supabase.js";
import { formatMoney } from "../lib/money.js";
import { startTour } from "../lib/tour.js";
import { useClampToViewport } from "../lib/useClampToViewport.js";
import { useI18n } from "../lib/i18n.js";

const isISODate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") &&
  !Number.isNaN(parseISO(value).getTime());

export default function TripHeader({ trip, stats, onBackToTrips, assisting, onAssistantChange }) {
  const [editing, setEditing] = useState(false);
  // Date inputs report "" while a segment is half-typed (e.g. day "01"
  // before the month/year are changed). Keep those intermediate values in
  // local drafts and only commit a complete, in-order range to the store —
  // committing "" used to persist a broken trip that crashed every load.
  const [startDraft, setStartDraft] = useState(null);
  const [endDraft, setEndDraft] = useState(null);
  const { t, dateLocale } = useI18n();

  const startValue = startDraft ?? trip.startDate;
  const endValue = endDraft ?? trip.endDate;

  const openEditing = () => {
    setStartDraft(trip.startDate);
    setEndDraft(trip.endDate);
    setEditing(true);
  };

  const commitDates = (startDate, endDate) => {
    if (isISODate(startDate) && isISODate(endDate) && endDate > startDate) {
      updateTrip({ startDate, endDate });
      return true;
    }
    return false;
  };

  const finishEditing = () => {
    // Whatever is still in the drafts, leave a valid range behind: fall back
    // to the stored dates, and push the end a day past the start if needed.
    const startDate = isISODate(startValue) ? startValue : trip.startDate;
    const endDate =
      isISODate(endValue) && endValue > startDate
        ? endValue
        : format(addDays(parseISO(startDate), 1), "yyyy-MM-dd");
    updateTrip({ startDate, endDate });
    setStartDraft(null);
    setEndDraft(null);
    setEditing(false);
  };

  // One date style across the app (picker, rows, header): day and short month,
  // with the year once at the end of the range.
  const opts = { locale: dateLocale };
  const range = `${format(parseISO(trip.startDate), "d MMM", opts)} – ${format(
    parseISO(trip.endDate),
    "d MMM yyyy",
    opts,
  )}`;

  return (
    <header className="@container shrink-0 border-b border-line bg-surface px-3 pb-3 pt-2 lg:border-none lg:px-6 lg:pt-4">
      {/* Language + theme sit at the inline-start of the header; the app menu
          (with the way back to All trips) sits alongside it. */}
      <div className="mb-1 flex flex-wrap items-center gap-1 lg:mb-3 lg:gap-2">
        <span data-tour="trip-menu" className="inline-flex">
          <TripMenu trip={trip} onBackToTrips={onBackToTrips} onOpenAssistant={() => onAssistantChange(true)} />
        </span>
        <AppControls />
        <button
          type="button"
          onClick={() => startTour("editor")}
          aria-label={t("tour.help")}
          title={t("tour.help")}
          className="inline-grid size-9 place-items-center rounded-lg border border-line bg-surface
                     text-muted transition-colors hover:bg-raised hover:text-fg lg:size-8
                     focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <HelpCircle size={14} />
        </button>
        {hasSupabase && (
          <button type="button" onClick={() => onAssistantChange(!assisting)} aria-haspopup="dialog" aria-expanded={assisting}
            data-assistant-launcher data-tour={assisting ? undefined : 'pip'}
            aria-label={t('agent.button')} title={t('agent.button')}
            className={`btn-primary gap-1.5 py-1 ps-1 pe-2.5 text-xs lg:fixed lg:bottom-6 lg:end-20 lg:z-[840] lg:pe-5 lg:text-sm lg:shadow-lg ${assisting ? 'lg:hidden' : ''}`}>
            <Pip size={36} />
            <span className="@[480px]:hidden">{t('agent.short')}</span>
            <span className="hidden @[480px]:inline">{t('agent.button')}</span>
          </button>
        )}
        <MobileBudgetWidget trip={trip} stats={stats} t={t} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="flex flex-wrap items-end gap-2">
              <input
                className="field !w-auto max-w-64 text-lg font-medium"
                value={trip.title}
                autoFocus
                onChange={(e) => updateTrip({ title: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && finishEditing()}
                aria-label={t("header.title")}
              />
              <label className="flex flex-col text-xs font-medium text-muted">
                {t("header.startDate")}
                <input
                  type="date"
                  className="field tabular mt-1 !w-auto"
                  value={startValue}
                  onChange={(e) => {
                    const startDate = e.target.value;
                    setStartDraft(startDate);
                    // Keep end date after start date — push it forward if the
                    // newly picked start date would land on or after it.
                    if (isISODate(startDate) && startDate >= endValue) {
                      const endDate = format(
                        addDays(parseISO(startDate), 1),
                        "yyyy-MM-dd",
                      );
                      setEndDraft(endDate);
                      commitDates(startDate, endDate);
                    } else {
                      commitDates(startDate, endValue);
                    }
                  }}
                />
              </label>
              <label className="flex flex-col text-xs font-medium text-muted">
                {t("header.endDate")}
                <input
                  type="date"
                  className="field tabular mt-1 !w-auto"
                  value={endValue}
                  min={startValue}
                  onChange={(e) => {
                    // Draft only until the range is complete and in order:
                    // typing day "01" before month/year briefly yields ""
                    // or an end before the start, and neither may be stored.
                    setEndDraft(e.target.value);
                    commitDates(startValue, e.target.value);
                  }}
                />
              </label>
              <button
                type="button"
                className="btn-soft"
                onClick={finishEditing}
              >
                <Check size={16} /> {t("header.done")}
              </button>
            </div>
          ) : (
            <>
              <h1 className="flex items-center gap-2 text-2xl font-medium text-fg lg:text-3xl">
                <TripPhotoControl trip={trip} />
                <span className="truncate" dir="auto">{trip.title}</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={openEditing}
                  aria-label={t("header.editTrip")}
                >
                  <Pencil size={16} />
                </button>
              </h1>
              <p className="tabular ms-[3.25rem] flex items-center gap-1.5 text-xs text-muted lg:text-sm">
                <CalendarDays size={14} className="text-subtle" />
                {range}
              </p>
            </>
          )}
        </div>

        {/* Desktop keeps the full card inline; on phones it's replaced by the
            floating corner widget below so it doesn't crowd the title. */}
        <div
          data-tour="budget-card"
          className="hidden shrink-0 items-center gap-3 rounded-xl bg-accent-soft px-3 py-2 lg:@[640px]:flex"
        >
          <BudgetProgressDetails trip={trip} stats={stats} t={t} />
        </div>
      </div>


      {stats.overplanned && (
        <p className="mt-3 rounded-lg border border-line bg-raised px-3 py-2 text-xs text-fg">
          {t("header.overplanned", {
            planned: stats.plannedNights,
            total: stats.totalNights,
          })}
        </p>
      )}
    </header>
  );
}

/** The cost + currency and nights-ring blocks, shared by the desktop card and
 * the phone popover so they never drift apart. */
function BudgetProgressDetails({ trip, stats, t }) {
  return (
    <>
      <div className="text-end">
        <p className="tabular text-xl font-medium text-fg">
          {formatMoney(stats.total, trip.currency)}
        </p>
        <div className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted">
          {t("header.costIn")}
          <TripCurrencySelect currency={trip.currency} />
        </div>
      </div>

      <div className="flex items-center gap-2.5 border-s border-line ps-4">
        <ProgressRing
          value={stats.plannedNights}
          total={stats.totalNights}
          over={stats.overplanned}
          label={t("header.nightsPlanned", {
            value: stats.plannedNights,
            total: stats.totalNights,
          })}
        />
        <div className="text-sm leading-tight">
          <p className="flex items-center gap-1 font-medium text-fg">
            <Moon size={14} className="text-subtle" />
            {t("header.nights")}
          </p>
          <p className="text-muted">{t("header.planned")}</p>
        </div>
      </div>
    </>
  );
}

/**
 * Phone-only stand-in for the desktop budget card: a small pill fixed to the
 * top-right of the viewport (so it stays reachable while scrolling, like the
 * bottom nav), showing just the nights ring and total cost. Tapping it opens
 * the same details the desktop card shows, in a popover anchored beneath it.
 */
function MobileBudgetWidget({ trip, stats, t }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const panelRef = useRef(null);
  const shift = useClampToViewport(open, panelRef);

  useEffect(() => {
    if (!open) return undefined;
    const onAway = (e) => {
      if (!boxRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onAway);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onAway);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative z-40 ms-auto lg:@[640px]:hidden">
      <button
        type="button"
        data-tour="budget-card"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("header.budgetSummary")}
        className="flex items-center gap-1 rounded-full bg-accent-soft px-2 py-1.5
                   focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true">
          <ProgressRing
            value={stats.plannedNights}
            total={stats.totalNights}
            over={stats.overplanned}
            size={28}
            stroke={3}
          />
        </span>
        <span className={`tabular pe-0.5 text-xs font-medium text-fg ${hasSupabase ? 'hidden @[350px]:inline' : ''}`}>
          <span className={`text-muted ${hasSupabase ? 'hidden @[420px]:inline' : ''}`}>
            {stats.plannedNights}/{stats.totalNights} ·{" "}
          </span>
          {formatMoney(stats.total, trip.currency)}
        </span>
      </button>

      {open && (
        <div
          ref={panelRef}
          style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}
          className="popover absolute top-full end-0 mt-2 flex items-center gap-4 p-4"
        >
          <BudgetProgressDetails trip={trip} stats={stats} t={t} />
        </div>
      )}
    </div>
  );
}

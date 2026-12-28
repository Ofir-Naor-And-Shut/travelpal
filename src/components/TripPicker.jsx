import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from 'framer-motion';
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import {
  Check,
  HelpCircle,
  ImagePlus,
  LogOut,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import AppControls from "./AppControls.jsx";
import AccountDeletion from "./AccountDeletion.jsx";
import AgentChat from "./AgentChat.jsx";
import { PlanningDialog, PlanningStatus } from './PickerPlanning.jsx';
import { activatePlanningTrip, createPlanningTrip, usePlanning } from '../lib/planning.js';
import Skeleton from './Skeleton.jsx';
import RouteSketch from "./RouteSketch.jsx";
import TripAvatar from "./TripAvatar.jsx";
import TourGuide from "./TourGuide.jsx";
import Wordmark from "./Wordmark.jsx";
import {
  acceptTripInvitation,
  createTrip,
  deleteTrip,
  leaveSharedTrip,
  useCloudMode,
  useTripInvitations,
  useTripList,
} from "../lib/store.js";
import { MAX_FILE_BYTES, formatBytes } from "../lib/docs.js";
import { saveTripCover } from "../lib/tripCover.js";
import {
  setLocalOnly,
  signOut,
  useLocalOnly,
  useSession,
} from "../lib/auth.js";
import { hasSupabase } from "../lib/supabase.js";
import { PICKER_TOUR, hasSeenTour, startTour } from "../lib/tour.js";
import { useI18n } from "../lib/i18n.js";

// Time-based, from dates alone — no separate "trip status" is stored.
function statusOf(trip) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (parseISO(trip.endDate) < today) return "past";
  if (parseISO(trip.startDate) > today) return "upcoming";
  return "active";
}

/**
 * The landing screen: every trip the user has, as cards. Selecting one hands
 * its id up to App, which switches the store to it and drops into the editor.
 *
 * This is a pure list over the trip registry — it never reads a trip's full
 * contents — so it stays cheap no matter how many trips exist. Each card
 * shows the trip's cover photo when it has one, otherwise a sketch of its
 * route from the registry's slim list of placed stops.
 */
export default function TripPicker({ onSelect }) {
  const reduce = useReducedMotion();
  const { t, dateLocale } = useI18n();
  const { trips } = useTripList();
  const invitations = useTripInvitations();
  const { session } = useSession();
  const localOnly = useLocalOnly();
  const cloudMode = useCloudMode();
  const planning = usePlanning();
  const [request, setRequest] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  const legacy = planning.plan === 'legacy' && !planning.loading && !planning.error;
  const guest = planning.plan === 'guest';
  const ready = !planning.loading && !planning.error;
  // Show saved journeys on arrival even if the last one has already ended.
  const [filter, setFilter] = useState(() =>
    trips.length && trips.every(trip => statusOf(trip) === 'past') ? 'past' : 'upcoming',
  );

  // Greet first-time visitors with the landing-screen walkthrough.
  useEffect(() => {
    if (!hasSeenTour("picker")) startTour("picker");
  }, []);

  const meta = (trip) => {
    if (!trip.startDate || !trip.endDate) return { dates: '', detail: '' };
    const start = parseISO(trip.startDate);
    const end = parseISO(trip.endDate);
    if (Number.isNaN(+start) || Number.isNaN(+end)) return { dates: '', detail: '' };
    const nights = Math.max(0, differenceInCalendarDays(end, start));
    const opts = { locale: dateLocale };
    const stops = trip.stops?.length ?? 0;
    return {
      dates: `${format(start, "d MMM", opts)} – ${format(end, "d MMM yyyy", opts)}`,
      detail: [
        t("picker.nights", { count: nights }),
        trip.stops && (stops > 0 ? t("picker.stops", { count: stops }) : t("picker.noStops")),
      ].filter(Boolean).join(" · "),
    };
  };

  const visibleTrips = trips.filter((trip) =>
    filter === "past" ? statusOf(trip) === "past" : statusOf(trip) !== "past",
  );

  const remove = (trip) => {
    if (!window.confirm(t("trips.confirmDelete", { name: trip.title }))) return;
    deleteTrip(trip.id);
  };

  const leave = (trip) => {
    if (!window.confirm(t("picker.confirmLeave", { name: trip.title }))) return;
    leaveSharedTrip(trip.id);
  };

  const plusFull = planning.plan === 'plus' && planning.active_ids.length >= planning.capacity &&
    !(planning.replace_id && !planning.active_ids.includes(planning.replace_id));
  async function createDirect(partial) {
    if (openingId) return;
    setOpeningId('new');
    try {
      const response = await createPlanningTrip(partial, planning.replace_id ?? null);
      if (response.result === 'active') onSelect(response.id);
      else setRequest({ partial });
    } finally {
      setOpeningId(null);
    }
  }

  function startNew() {
    const partial = { title: t('trips.newTitle') };
    if (legacy) onSelect(createTrip(partial));
    else if (planning.plan === 'plus' && !plusFull) void createDirect(partial);
    else setRequest({ partial });
  }

  function createDraft(draft, currency) {
    if (legacy) onSelect(draft.create(currency));
    else if (planning.plan === 'plus' && !plusFull) void createDirect({ title: draft.title, currency, destinations: draft.destinations });
    else setRequest({ partial: { title: draft.title, currency, destinations: draft.destinations } });
  }

  async function openTrip(trip) {
    if (openingId) return;
    if (legacy || guest || planning.plan !== 'plus' || planning.active_ids.includes(trip.id)) return onSelect(trip.id);
    if (plusFull || planning.needs_selection) return setRequest({ trip });
    setOpeningId(trip.id);
    try {
      const response = await activatePlanningTrip(trip.id, planning.replace_id ?? null);
      if (response.result === 'active') onSelect(trip.id);
      else setRequest({ trip });
    } finally {
      setOpeningId(null);
    }
  }

  // A trip happening right now is the one status worth the accent; the rest
  // are quiet labels on the cover.
  const STATUS_STYLE = {
    active: "bg-accent text-on-accent",
    upcoming: "border border-line bg-surface/90 text-muted",
    past: "border border-line bg-surface/90 text-subtle",
  };

  const iconBtn =
    "grid size-11 lg:size-8 place-items-center rounded-lg border border-line bg-surface/90 text-muted transition-colors " +
    "hover:bg-surface hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  return (
    <div className="min-h-full bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex min-h-16 max-w-7xl flex-wrap items-center justify-between gap-2 px-gutter py-2 lg:min-h-20">
          <Wordmark compact />
          <div className="flex items-center gap-2">
            <span data-tour="account" className="inline-flex">
              <AccountBar session={session} localOnly={localOnly} t={t} />
            </span>
            <button
              type="button"
              onClick={() => startTour("picker")}
              aria-label={t("tour.launch")}
              title={t("tour.launch")}
              className="inline-grid size-9 place-items-center rounded-lg border border-line bg-surface
                         text-muted transition-colors hover:bg-raised hover:text-fg lg:size-8
                         focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <HelpCircle size={14} />
            </button>
            <AppControls />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-gutter pb-16 pt-5 lg:pt-8">
        {hasSupabase && (
          <AgentChat
            key={session?.user.id ?? 'local'}
            onSelect={onSelect}
            onCreateDraft={createDraft}
            canPlan={Boolean(session && cloudMode)}
          />
        )}
        {invitations.length > 0 && (
          <section className="mb-12">
            <h2 className="text-lg font-medium text-fg">
              {t("picker.invitationsTitle")}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {t("picker.invitationsSubtitle")}
            </p>
            <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {invitations.map((trip) => {
                const { dates, detail } = meta(trip);
                return (
                  <li key={trip.id} className="card p-2">
                    <div className="h-32 overflow-hidden rounded-md bg-raised">
                      <TripAvatar trip={trip} cover />
                    </div>
                    <div className="px-3 pb-3 pt-3">
                      <span className="block truncate text-base font-medium text-fg">
                        {trip.title}
                      </span>
                      <span className="tabular mt-1 block text-sm text-muted">
                        {dates}
                      </span>
                      <span className="tabular mt-0.5 block text-xs text-subtle">
                        {detail}
                      </span>
                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          onClick={() => acceptTripInvitation(trip.id)}
                          aria-label={t("picker.acceptInvitation", {
                            name: trip.title,
                          })}
                          className="btn-primary flex-1 !py-1.5"
                        >
                          <Check size={16} />
                          {t("picker.accept")}
                        </button>
                        <button
                          type="button"
                          onClick={() => leaveSharedTrip(trip.id)}
                          aria-label={t("picker.declineInvitation", {
                            name: trip.title,
                          })}
                          className="btn-ghost !py-1.5"
                        >
                          <X size={16} />
                          {t("picker.decline")}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-medium text-fg lg:text-4xl">
              {t("picker.title")}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              className="flex items-center rounded-lg bg-raised p-1 text-sm"
            >
              {["upcoming", "past"].map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  aria-pressed={filter === id}
                  className={`h-8 rounded-md px-3 transition-colors ${
                    filter === id
                      ? "bg-surface font-medium text-fg shadow-sm"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  {t(id === "past" ? "picker.filterPast" : "picker.filterUpcoming")}
                </button>
              ))}
            </div>
            <button
              type="button"
              data-tour="new-trip"
              onClick={startNew}
              className="btn-primary min-h-11 shrink-0"
            >
              <Plus size={16} />
              {t("picker.new")}
            </button>
          </div>
        </header>

        {!legacy && <PlanningStatus planning={planning} trips={trips} onRequest={setRequest} />}

        {visibleTrips.length === 0 && (hasSupabase ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface p-5 lg:p-7">
            <p className="text-muted">{t(filter === 'past' ? 'picker.emptyPast' : 'picker.emptyUpcoming')}</p>
            <button type="button" className="btn-soft" onClick={() => setFilter(filter === 'past' ? 'upcoming' : 'past')}>
              {t(filter === 'past' ? 'picker.seeUpcoming' : 'picker.seePast')}
            </button>
          </div>
        ) : (
          <div className="photo-panel flex min-h-80 flex-col justify-end lg:min-h-[26rem]">
            <img alt="" src="/venice.jpg" loading="lazy" className="absolute inset-0 size-full object-cover" />
            <div className="photo-caption">
              <p className="display max-w-lg text-2xl lg:text-4xl">{t(filter === "past" ? "picker.emptyPast" : "picker.emptyUpcoming")}</p>
              <button className="btn-soft mt-4" onClick={() => setFilter(filter === 'past' ? 'upcoming' : 'past')}>
                {t(filter === 'past' ? 'picker.seeUpcoming' : 'picker.seePast')}
              </button>
            </div>
          </div>
        ))}

        <ul
          data-tour="trip-grid"
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] gap-6 lg:grid-cols-3"
        >
          {visibleTrips.map((trip, index) => {
            const { dates, detail } = meta(trip);
            const tripStatus = statusOf(trip);
            const editable = legacy || (ready && !planning.needs_selection &&
              (guest ? trips.length === 1 || trip.id === (planning.active_ids?.[0] ?? trips[0].id)
                : planning.active_ids?.includes(trip.id)));
            return (
              <motion.li key={trip.id} className="relative flex min-w-0 flex-col first:lg:col-span-2 only:lg:col-span-full"
                initial={reduce ? false : {opacity:0,y:10}} animate={{opacity:1,y:0}}
                transition={{duration:.24,delay:Math.min(index,4)*.035}} whileHover={{y:-3}}>
                <button
                  type="button"
                  onClick={() => void openTrip(trip)}
                  disabled={openingId === trip.id}
                  aria-busy={openingId === trip.id}
                  aria-label={t("picker.open", { name: trip.title })}
                  className="photo-panel block flex-1 min-h-72 w-full text-start shadow-md lg:min-h-96
                             focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <motion.div className="absolute inset-0" whileHover={{scale:1.035}} transition={{duration:.32}}>
                    <TripAvatar
                      trip={trip}
                      cover
                      fallback={<RouteSketch stops={trip.stops} className="mt-8 h-1/2" />}
                    />
                  </motion.div>
                    <span
                      className={`absolute start-4 top-4 rounded-full px-3 py-1.5 text-xs font-semibold ${STATUS_STYLE[tripStatus]}`}
                    >
                      {t(
                        `picker.status${tripStatus[0].toUpperCase()}${tripStatus.slice(1)}`,
                      )}
                    </span>
                  <div className="photo-caption">
                    <span className="flex items-center gap-2">
                      <span className="display line-clamp-2 text-3xl font-medium lg:text-4xl">
                        {trip.title}
                      </span>
                      {trip.role === "editor" && (
                        <span className="shrink-0 rounded border border-line px-1.5 text-xs">
                          {t("picker.sharedBadge")}
                        </span>
                      )}
                    </span>
                    <span className="tabular mt-3 block text-base">
                      {dates}
                    </span>
                    <span className="tabular mt-1 block text-sm">
                      {detail}
                    </span>
                  </div>
                </button>

                {!legacy && <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
                  <span className={editable ? 'font-medium text-accent' : 'text-muted'}>
                    {t(editable ? 'planning.editable' : 'planning.view')}
                  </span>
                  {!editable && planning.plan === 'plus' && !plusFull && !planning.needs_selection &&
                    <span className="text-muted">{t('planning.openToEdit')}</span>}
                  {!editable && ready && planning.plan !== 'plus' && <button type="button" className="btn-soft min-h-11"
                    aria-label={t('planning.chooseNamed', { name: trip.title })}
                    onClick={() => setRequest({ trip })}>
                    {t(planning.needs_selection ? 'planning.choose' : 'planning.activate')}
                  </button>}
                  {!editable && planning.plan === 'plus' && (plusFull || planning.needs_selection) && ready &&
                    <button type="button" className="btn-soft min-h-11"
                    aria-label={t('planning.chooseNamed', { name: trip.title })}
                    onClick={() => setRequest({ trip })}>
                    {t('planning.activate')}
                  </button>}
                </div>}
                {/* Card actions sit on the cover's top end corner. The store
                    keeps at least one trip, so the last can't go either way —
                    delete for the owner, leave for a collaborator. */}
                <div className="absolute end-4 top-4 flex gap-1">
                  {editable && <CoverUpload
                    trip={trip}
                    cloudMode={cloudMode}
                    className={iconBtn}
                  />}
                  {trips.length > 1 && trip.role === "owner" && (
                    <button
                      type="button"
                      onClick={() => remove(trip)}
                      aria-label={t("trips.delete", { name: trip.title })}
                      className={iconBtn}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                  {trips.length > 1 && trip.role === "editor" && (
                    <button
                      type="button"
                      onClick={() => leave(trip)}
                      aria-label={t("picker.leaveTrip", { name: trip.title })}
                      className={iconBtn}
                    >
                      <LogOut size={14} />
                    </button>
                  )}
                </div>
              </motion.li>
            );
          })}
        </ul>
      </main>
      <TourGuide name="picker" steps={PICKER_TOUR} />
      {request && <PlanningDialog key={`${session?.user.id}:${planning.plan}`}
        request={request} planning={planning} trips={trips} onSelect={onSelect}
        onClose={() => setRequest(null)} />}
    </div>
  );
}

/**
 * Upload a cover photo for a trip straight from the picker. The bytes go to
 * IndexedDB (and, signed in, Storage) exactly like a trip document; the trip
 * keeps only the reference. Sits on the card cover as a small image button.
 */
function CoverUpload({ trip, cloudMode, className }) {
  const { t } = useI18n();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function ingest(file) {
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) {
      setError(t("cover.imageOnly"));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(
        t("docs.tooBig", {
          name: file.name,
          size: formatBytes(file.size),
          max: formatBytes(MAX_FILE_BYTES),
        }),
      );
      return;
    }

    setBusy(true);
    try {
      await saveTripCover({
        tripId: trip.id,
        role: trip.role,
        file,
        cloudMode,
      });
    } catch (err) {
      console.error("Cover upload failed", err);
      setError(t("cover.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        aria-label={t("cover.change", { name: trip.title })}
        className={`${className} disabled:cursor-progress`}
      >
        {busy ? (
          <Skeleton />
        ) : (
          <ImagePlus size={14} />
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        aria-label={t('cover.change', { name: trip.title })}
        onChange={(e) => {
          ingest(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && (
        <p
          role="alert"
          className="absolute end-0 top-full z-10 mt-1 w-56 rounded-md border border-line bg-surface px-2 py-1 text-xs text-danger shadow-sm"
        >
          {error}
        </p>
      )}
    </>
  );
}

function AccountBar({ session, localOnly, t }) {
  if (session?.user && !localOnly) {
    return (
      <>
        <AccountDeletion key={session.user.id} user={session.user} />
        <button
          type="button"
          className="btn-ghost h-9 !py-0 text-xs lg:h-8"
          onClick={signOut}
          aria-label={t('picker.signOut')}
        >
          <LogOut size={14} className="rtl:-scale-x-100" />
          <span className="hidden sm:inline">{t("picker.signOut")}</span>
        </button>
      </>
    );
  }

  // Local-only, but Supabase is available to sign into.
  if (localOnly && hasSupabase) {
    return (
      <div className="flex items-center gap-3 text-xs">
        <span className="hidden text-subtle md:inline">
          {t("picker.localMode")}
        </span>
        <button
          type="button"
          className="btn-soft h-9 whitespace-nowrap !px-3 !py-0 text-xs lg:h-8"
          onClick={() => setLocalOnly(false)}
        >
          {t("picker.signInToSync")}
        </button>
      </div>
    );
  }

  // No Supabase configured at all — nothing to say about accounts.
  return null;
}

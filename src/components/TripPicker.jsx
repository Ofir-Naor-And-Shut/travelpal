import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { Check, LogOut, Plus, Trash2, X } from "lucide-react";
import AppControls from "./AppControls.jsx";
import RouteSketch from "./RouteSketch.jsx";
import Wordmark from "./Wordmark.jsx";
import {
  acceptTripInvitation,
  createTrip,
  deleteTrip,
  leaveSharedTrip,
  useTripInvitations,
  useTripList,
} from "../lib/store.js";
import {
  sessionEmail,
  setLocalOnly,
  signOut,
  useLocalOnly,
  useSession,
} from "../lib/auth.js";
import { hasSupabase } from "../lib/supabase.js";
import { useI18n } from "../lib/i18n.js";

/**
 * The landing screen: every trip the user has, as cards. Selecting one hands
 * its id up to App, which switches the store to it and drops into the editor.
 *
 * This is a pure list over the trip registry — it never reads a trip's full
 * contents — so it stays cheap no matter how many trips exist. The registry
 * carries a slim list of placed stops, enough to sketch each trip's route.
 */
export default function TripPicker({ onSelect }) {
  const { t, dateLocale } = useI18n();
  const { trips } = useTripList();
  const invitations = useTripInvitations();
  const { session } = useSession();
  const localOnly = useLocalOnly();

  const meta = (trip) => {
    const start = parseISO(trip.startDate);
    const end = parseISO(trip.endDate);
    const nights = Math.max(0, differenceInCalendarDays(end, start));
    const opts = { locale: dateLocale };
    const stops = trip.stops?.length ?? 0;
    return {
      dates: `${format(start, "d MMM", opts)} – ${format(end, "d MMM yyyy", opts)}`,
      detail: [
        t("picker.nights", { count: nights }),
        stops > 0 ? t("picker.stops", { count: stops }) : t("picker.noStops"),
      ].join(" · "),
    };
  };

  const remove = (trip) => {
    if (!window.confirm(t("trips.confirmDelete", { name: trip.title }))) return;
    deleteTrip(trip.id);
  };

  const leave = (trip) => {
    if (!window.confirm(t("picker.confirmLeave", { name: trip.title }))) return;
    leaveSharedTrip(trip.id);
  };

  const startNew = () => onSelect(createTrip({ title: t("trips.newTitle") }));

  return (
    <div className="min-h-full bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-5 md:px-8">
          <Wordmark compact />
          <div className="flex items-center gap-2">
            <AccountBar session={session} localOnly={localOnly} t={t} />
            <AppControls />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-5 pb-16 pt-8 md:px-8 lg:pt-12">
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
                    <div className="rounded-md bg-raised">
                      <RouteSketch stops={trip.stops} />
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

        <header className="mb-6 flex items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium text-fg md:text-3xl">
              {t("picker.title")}
            </h1>
            <p className="mt-1 text-sm text-muted">{t("picker.subtitle")}</p>
          </div>
          <button type="button" onClick={startNew} className="btn-primary shrink-0">
            <Plus size={16} />
            {t("picker.new")}
          </button>
        </header>

        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {trips.map((trip) => {
            const { dates, detail } = meta(trip);
            return (
              <li key={trip.id} className="relative">
                <button
                  type="button"
                  onClick={() => onSelect(trip.id)}
                  aria-label={t("picker.open", { name: trip.title })}
                  className="card group block h-full w-full p-2 text-start transition-colors hover:border-line-strong
                             focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <div className="rounded-md bg-raised transition-colors group-hover:bg-line/60">
                    <RouteSketch stops={trip.stops} />
                  </div>
                  <div className="px-3 pb-3 pt-3">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-base font-medium text-fg">
                        {trip.title}
                      </span>
                      {trip.role === "editor" && (
                        <span className="shrink-0 rounded border border-line px-1.5 text-2xs text-muted">
                          {t("picker.sharedBadge")}
                        </span>
                      )}
                    </span>
                    <span className="tabular mt-1 block text-sm text-muted">
                      {dates}
                    </span>
                    <span className="tabular mt-0.5 block text-xs text-subtle">
                      {detail}
                    </span>
                  </div>
                </button>

                {/* The store keeps at least one trip, so the last can't go
                    either way — delete for the owner, leave for a collaborator. */}
                {trips.length > 1 && trip.role === "owner" && (
                  <button
                    type="button"
                    onClick={() => remove(trip)}
                    aria-label={t("trips.delete", { name: trip.title })}
                    className="absolute end-4 top-4 grid size-8 place-items-center rounded-lg
                               bg-surface/80 text-subtle transition-colors hover:bg-surface hover:text-fg
                               focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                {trips.length > 1 && trip.role === "editor" && (
                  <button
                    type="button"
                    onClick={() => leave(trip)}
                    aria-label={t("picker.leaveTrip", { name: trip.title })}
                    className="absolute end-4 top-4 grid size-8 place-items-center rounded-lg
                               bg-surface/80 text-subtle transition-colors hover:bg-surface hover:text-fg
                               focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <LogOut size={16} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function AccountBar({ session, localOnly, t }) {
  const email = sessionEmail(session);

  if (email) {
    return (
      <button type="button" className="btn-ghost h-9 !py-0 text-xs lg:h-8" onClick={signOut}>
        <LogOut size={14} />
        <span className="hidden sm:inline">{t("picker.signOut")}</span>
      </button>
    );
  }

  // Local-only, but Supabase is available to sign into.
  if (localOnly && hasSupabase) {
    return (
      <div className="flex items-center gap-3 text-xs">
        <span className="hidden text-subtle md:inline">{t("picker.localMode")}</span>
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

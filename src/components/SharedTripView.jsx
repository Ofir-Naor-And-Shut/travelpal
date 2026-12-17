import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import AppControls from "./AppControls.jsx";
import TripAvatar from "./TripAvatar.jsx";
import Wordmark from "./Wordmark.jsx";
import { fetchSharedTrip } from "../lib/sharing.js";
import {
  formatDay,
  normalize,
  tripDays,
  tripStats,
  withDates,
  destName,
} from "../lib/store.js";
import { formatMoney } from "../lib/money.js";
import { useI18n } from "../lib/i18n.js";

/**
 * The public, unauthenticated view for a `#/shared/<token>` link — read-only,
 * no sign-in, no editor. Deliberately its own simple page rather than reusing
 * the editor's view components, which are all wired to the active trip in the
 * store and its mutation functions.
 */
export default function SharedTripView({ token }) {
  const { t, dateLocale } = useI18n();
  const [state, setState] = useState({ status: "loading", trip: null });

  useEffect(() => {
    let cancelled = false;
    fetchSharedTrip(token)
      .then((data) => {
        if (cancelled) return;
        setState(
          data
            ? { status: "ready", trip: normalize(data) }
            : { status: "notfound", trip: null },
        );
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", trip: null });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (state.status === "loading") {
    return (
      <div className="grid min-h-full place-items-center bg-canvas">
        <Wordmark className="opacity-60" />
      </div>
    );
  }

  if (state.status !== "ready") {
    return (
      <div className="flex min-h-full flex-col items-center justify-center gap-3 bg-canvas px-5 text-center">
        <p className="text-lg font-medium text-fg">
          {t(
            state.status === "notfound"
              ? "shared.notFoundTitle"
              : "shared.loadError",
          )}
        </p>
        {state.status === "notfound" && (
          <p className="max-w-sm text-sm text-muted">
            {t("shared.notFoundBody")}
          </p>
        )}
        <a href="#" className="btn-soft mt-2">
          {t("shared.openApp", { app: t("app.name") })}
        </a>
      </div>
    );
  }

  const trip = state.trip;
  const destinations = withDates(trip);
  const days = tripDays(trip, destinations);
  const stats = tripStats(trip);

  return (
    <div className="min-h-full bg-canvas">
      <div className="mx-auto max-w-5xl px-gutter py-5 lg:py-10">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Wordmark />
            <span className="rounded-md border border-line px-2 py-0.5 text-xs text-muted">
              {t("shared.badge")}
            </span>
          </div>
          <AppControls />
        </div>

        <header className="photo-panel mb-10 h-64 lg:h-96">
          <TripAvatar trip={trip} cover fallback={null} />
          <div className="photo-caption">
          <h1 className="line-clamp-2 text-display font-medium">
            <bdi>{trip.title}</bdi>
          </h1>
          <p className="tabular mt-3 text-base">
            {format(parseISO(trip.startDate), 'PP', { locale: dateLocale })} –{" "}
            {format(parseISO(trip.endDate), 'PP', { locale: dateLocale })}
          </p>
          </div>
        </header>

        <section className="mb-8">
          <h2 className="col-head mb-3">
            {t("tab.destinations")}
          </h2>
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {destinations.map((d) => (
              <li key={d.id} className="card p-4">
                <p className="display truncate text-city font-medium text-fg">
                  {destName(d)}
                  {d.country ? `, ${d.country}` : ""}
                </p>
                <p className="text-sm text-muted">
                  {t("picker.nights", { count: d.nights })}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-8">
          <h2 className="col-head mb-3">
            {t("tab.dayByDay")}
          </h2>
          <ul className="space-y-3">
            {days.map((day) => {
              const items = [
                ...day.entry.attractions,
                ...day.entry.reservations,
              ];
              return (
                <li key={day.key} className="card p-4">
                  <p className="mb-2 text-sm font-medium text-fg">
                    {destName(day.dest)} · {formatDay(day.date)}
                  </p>
                  {items.length === 0 ? (
                    <p className="text-sm text-muted">{t("pdf.noPlans")}</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 text-fg"
                        >
                          <span className="truncate">
                            {item.name || t("pdf.attraction")}
                          </span>
                          <span className="tabular shrink-0 text-muted">
                            {[
                              item.time,
                              item.cost
                                ? formatMoney(item.cost, trip.currency)
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h2 className="col-head mb-3">
            {t("tab.budget")}
          </h2>
          <p className="tabular text-xl font-medium text-fg">
            {formatMoney(stats.total, trip.currency)}
          </p>
        </section>
      </div>
    </div>
  );
}

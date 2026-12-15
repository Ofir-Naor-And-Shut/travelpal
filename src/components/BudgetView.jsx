import { Flag, Home } from "lucide-react";
import {
  destinationCost,
  effectiveLastStop,
  legTotals,
  num,
} from "../lib/store.js";
import { formatMoney } from "../lib/money.js";
import { useI18n } from "../lib/i18n.js";

/* The share bar has to tell four series apart, so each gets its own hue:
   sleeping (usually the biggest slice) carries the brand accent, transport
   borrows the map's rail teal, and the two smaller categories take quieter
   ochre and clay so they never outshout it. Mid-tones that hold on both the
   light and dark surfaces. */
const CATEGORIES = [
  { id: "sleeping", key: "budget.sleeping", color: "var(--c-accent)" },
  { id: "transport", key: "budget.transport", color: "#17858F" },
  { id: "attractions", key: "budget.attractions", color: "#C98B2B" },
  { id: "reservations", key: "budget.reserved", color: "#B5654A" },
];

export default function BudgetView({ trip, destinations, stats }) {
  const { t } = useI18n();
  const { currency } = trip;
  const totals = {
    sleeping: stats.sleeping,
    transport: stats.transport,
    attractions: stats.attractions,
    reservations: stats.reservations,
  };
  const perNight = stats.plannedNights ? stats.total / stats.plannedNights : 0;
  const maxDestCost = Math.max(
    0,
    ...destinations.map((d) => destinationCost(trip, d)),
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-5 py-6 md:px-8">
      <section className="card p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="col-head">{t("budget.total")}</h2>
            <p className="tabular mt-2 text-4xl font-medium leading-none">
              {formatMoney(stats.total, currency)}
            </p>
          </div>
          <p className="tabular text-end text-sm text-muted">
            <span className="block text-base font-medium text-fg">
              {formatMoney(perNight, currency)}
            </span>
            {t("budget.perNight")}
          </p>
        </div>

        {/* Share-of-total bar: the one chart on this screen. A hairline gap
            between slices keeps adjacent colours from bleeding together. */}
        <div className="mt-6 flex h-3 gap-0.5 overflow-hidden rounded-full bg-raised">
          {CATEGORIES.map((cat) => {
            const share = stats.total
              ? (totals[cat.id] / stats.total) * 100
              : 0;
            if (share <= 0) return null;
            return (
              <span
                key={cat.id}
                style={{ width: `${share}%`, background: cat.color }}
                title={`${t(cat.key)}: ${formatMoney(totals[cat.id], currency)}`}
              />
            );
          })}
        </div>

        <ul className="mt-6 grid gap-x-8 sm:grid-cols-2">
          {CATEGORIES.map((cat) => {
            const share = stats.total
              ? Math.round((totals[cat.id] / stats.total) * 100)
              : 0;
            return (
              <li
                key={cat.id}
                className="flex h-10 items-center gap-3 border-b border-line text-sm"
              >
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: cat.color }}
                />
                <span className="min-w-0 flex-1 truncate text-muted">
                  {t(cat.key)}
                </span>
                <span className="tabular shrink-0 text-xs text-subtle">
                  {t("budget.shareOfTotal", { n: share })}
                </span>
                <span className="tabular w-20 shrink-0 text-end font-medium text-fg">
                  {formatMoney(totals[cat.id], currency)}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card overflow-hidden">
        <h2 className="col-head border-b border-line px-6 py-3">
          {t("budget.byDestination")}
        </h2>

        {destinations.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-muted">
            {t("budget.empty")}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {trip.origin && (
              <li className="px-6 py-3">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-subtle"
                  >
                    <Home size={12} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-muted">
                      {trip.origin.name || t("budget.origin")}
                    </span>
                    <span className="tabular block text-xs text-subtle">
                      {t("budget.originTransport")}
                    </span>
                  </span>
                  <span className="tabular shrink-0 text-sm font-medium">
                    {formatMoney(legTotals(trip.origin).cost, currency)}
                  </span>
                </div>
              </li>
            )}
            {destinations.map((dest, i) => {
              const cost = destinationCost(trip, dest);
              // Ranked against the priciest stop, not the trip total, so the
              // bars use the full width and differences between stops show.
              const share = maxDestCost ? (cost / maxDestCost) * 100 : 0;
              return (
                <li key={dest.id} className="px-6 py-3">
                  <div className="flex items-center gap-3">
                    <span className="tabular grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-2xs font-medium">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {dest.name}
                      </span>
                      <span className="tabular block text-xs text-subtle">
                        {dest.nights}{" "}
                        {dest.nights === 1
                          ? t("plan.night")
                          : t("plan.nightsPlural")}
                        {num(dest.sleeping?.cost) > 0 &&
                          ` · ${t("budget.perNightRate", {
                            amount: formatMoney(
                              num(dest.sleeping.cost),
                              currency,
                            ),
                          })}`}
                      </span>
                    </span>
                    <span className="tabular shrink-0 text-sm font-medium">
                      {formatMoney(cost, currency)}
                    </span>
                  </div>
                  <div className="ms-9 mt-2 h-1 overflow-hidden rounded-full bg-raised">
                    <span
                      className="block h-full rounded-full bg-muted/50"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                </li>
              );
            })}
            {trip.lastStop && (
              <li className="px-6 py-3">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden
                    className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-subtle"
                  >
                    <Flag size={12} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-muted">
                      {effectiveLastStop(trip)?.name || t("budget.lastStop")}
                    </span>
                    <span className="tabular block text-xs text-subtle">
                      {t("budget.lastStopNote")}
                    </span>
                  </span>
                  <span className="tabular shrink-0 text-sm text-subtle">
                    –
                  </span>
                </div>
              </li>
            )}
          </ul>
        )}
      </section>

      <p className="px-1 text-xs text-subtle">{t("budget.note")}</p>
    </div>
  );
}

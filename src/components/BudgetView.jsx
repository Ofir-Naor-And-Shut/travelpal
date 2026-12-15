import { Flag, Home } from "lucide-react";
import {
  dayKey,
  destinationCost,
  effectiveLastStop,
  getDay,
  legTotals,
  num,
  sleepingCost,
  destName,
} from "../lib/store.js";
import { formatMoney } from "../lib/money.js";
import { useI18n } from "../lib/i18n.js";

/* The share bar has to tell the categories apart, so each keeps its own
   category colour (see --color-cat-* in index.css): sleeping carries the
   brand, transport the map's rail teal, the smaller two quieter ochre and
   clay. */
const CATEGORIES = [
  { id: "sleeping", key: "budget.sleeping", color: "var(--color-cat-sleeping)" },
  { id: "transport", key: "budget.transport", color: "var(--color-cat-transport)" },
  { id: "attractions", key: "budget.attractions", color: "var(--color-cat-attractions)" },
  { id: "reservations", key: "budget.reserved", color: "var(--color-cat-reservations)" },
];

/* Trip-wide costs with no single destination (insurance, visas, licences).
   Only shown in the summary once there is one, so the four-category layout is
   untouched for trips that never use it. A neutral step, not another hue. */
const GENERAL_CATEGORY = {
  id: "general",
  key: "budget.general",
  color: "var(--c-muted)",
};

/** A stop's cost split the same way the trip-wide stats are, for the
 * by-destination breakdown table. */
function categoryCosts(trip, dest) {
  const days = Array.from({ length: dest.nights }, (_, n) =>
    getDay(trip, dayKey(dest.id, n)),
  );
  return {
    sleeping: sleepingCost(trip, dest),
    transport: legTotals(dest).cost,
    attractions: days.reduce(
      (s, day) => s + day.attractions.reduce((s2, a) => s2 + num(a.cost), 0),
      0,
    ),
    reservations: days.reduce(
      (s, day) => s + day.reservations.reduce((s2, r) => s2 + num(r.cost), 0),
      0,
    ),
  };
}

export default function BudgetView({ trip, destinations, stats }) {
  const { t } = useI18n();
  const { currency } = trip;
  const totals = {
    sleeping: stats.sleeping,
    transport: stats.transport,
    attractions: stats.attractions,
    reservations: stats.reservations,
    general: stats.general,
  };
  const summaryCategories =
    stats.general > 0 ? [...CATEGORIES, GENERAL_CATEGORY] : CATEGORIES;
  const perNight = stats.plannedNights ? stats.total / stats.plannedNights : 0;

  const th = "px-4 py-3 text-end text-xs font-medium text-subtle";

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-5 py-6 md:px-8">
      <section className="card p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="col-head">{t("budget.total")}</h2>
            <p className="tabular mt-2 text-4xl font-medium leading-none text-fg">
              {formatMoney(stats.total, currency)}
            </p>
          </div>
          <div className="tabular text-end text-sm text-muted">
            <span className="block text-base font-medium text-fg">
              {formatMoney(perNight, currency)}
            </span>
            {t("budget.perNight")}
            {stats.unplannedNights > 0 && (
              <span className="mt-1 block text-xs text-subtle">
                {t("budget.unplannedNights", { n: stats.unplannedNights })}
              </span>
            )}
          </div>
        </div>

        {/* Share-of-total bar: the one chart on this screen. A hairline gap
            between slices keeps adjacent colours from bleeding together. */}
        <div className="mt-6 flex h-3 gap-0.5 overflow-hidden rounded-full bg-raised">
          {summaryCategories.map((cat) => {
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
          {summaryCategories.map((cat) => {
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-start text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="px-6 py-3 text-start text-xs font-medium text-subtle">
                    {t("budget.destination")}
                  </th>
                  {CATEGORIES.map((cat) => (
                    <th key={cat.id} className={th}>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className="size-2 rounded-full"
                          style={{ background: cat.color }}
                        />
                        {t(cat.key)}
                      </span>
                    </th>
                  ))}
                  <th className="px-6 py-3 text-end text-xs font-medium text-fg">
                    {t("budget.total")}
                  </th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {trip.origin && (
                  <tr>
                    <td className="px-6 py-3">
                      <span className="flex items-center gap-2 text-muted">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-subtle">
                          <Home size={12} />
                        </span>
                        <span className="truncate">
                          {trip.origin.name || t("budget.origin")}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-end text-subtle">–</td>
                    <td className="px-4 py-3 text-end text-muted">
                      {formatMoney(legTotals(trip.origin).cost, currency)}
                    </td>
                    <td className="px-4 py-3 text-end text-subtle">–</td>
                    <td className="px-4 py-3 text-end text-subtle">–</td>
                    <td className="px-6 py-3 text-end font-medium text-muted">
                      {formatMoney(legTotals(trip.origin).cost, currency)}
                    </td>
                  </tr>
                )}
                {destinations.map((dest, i) => {
                  const c = categoryCosts(trip, dest);
                  const total = destinationCost(trip, dest);
                  return (
                    <tr
                      key={dest.id}
                      className="transition-colors hover:bg-raised"
                    >
                      <td className="px-6 py-3">
                        <span className="flex items-center gap-2 font-medium text-fg">
                          <span className="tabular grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-2xs font-medium">
                            {i + 1}
                          </span>
                          <span className="truncate">{destName(dest)}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-end text-muted">
                        {formatMoney(c.sleeping, currency)}
                      </td>
                      <td className="px-4 py-3 text-end text-muted">
                        {formatMoney(c.transport, currency)}
                      </td>
                      <td className="px-4 py-3 text-end text-muted">
                        {formatMoney(c.attractions, currency)}
                      </td>
                      <td className="px-4 py-3 text-end text-muted">
                        {formatMoney(c.reservations, currency)}
                      </td>
                      <td className="px-6 py-3 text-end font-medium text-fg">
                        {formatMoney(total, currency)}
                      </td>
                    </tr>
                  );
                })}
                {trip.lastStop && (
                  <tr>
                    <td className="px-6 py-3">
                      <span className="flex items-center gap-2 text-muted">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-subtle">
                          <Flag size={12} />
                        </span>
                        <span className="truncate">
                          {effectiveLastStop(trip)?.name ||
                            t("budget.lastStop")}
                        </span>
                      </span>
                    </td>
                    <td
                      colSpan={4}
                      className="px-4 py-3 text-end text-xs text-subtle"
                    >
                      {t("budget.lastStopNote")}
                    </td>
                    <td className="px-6 py-3 text-end text-subtle">–</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="tabular border-t border-line-strong bg-raised">
                  <td className="px-6 py-3 font-medium text-fg">
                    {t("budget.total")}
                  </td>
                  <td className="px-4 py-3 text-end text-muted">
                    {formatMoney(stats.sleeping, currency)}
                  </td>
                  <td className="px-4 py-3 text-end text-muted">
                    {formatMoney(stats.transport, currency)}
                  </td>
                  <td className="px-4 py-3 text-end text-muted">
                    {formatMoney(stats.attractions, currency)}
                  </td>
                  <td className="px-4 py-3 text-end text-muted">
                    {formatMoney(stats.reservations, currency)}
                  </td>
                  <td className="px-6 py-3 text-end font-medium text-fg">
                    {formatMoney(stats.total, currency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <p className="px-1 text-xs text-subtle">{t("budget.note")}</p>
    </div>
  );
}

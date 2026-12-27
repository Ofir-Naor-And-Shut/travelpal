import { Flag, Map as MapIcon, Trash2 } from "lucide-react";
import {
  isPlaced,
  removeLastStop,
  setLastStopSameAsOrigin,
  updateLastStop,
} from "../lib/store.js";
import { useI18n } from "../lib/i18n.js";
import { useEditorReadOnly } from './EditorAccess.js';

/**
 * The trip's optional final stop — the mirror of OriginRow. When
 * `sameAsOrigin` is on, the name/place mirror the trip origin live (the name
 * field is disabled) rather than keeping an independent, possibly-stale copy.
 */
export default function LastStopRow({ lastStop, effective, hasOrigin }) {
  const { t } = useI18n();
  const readOnly = useEditorReadOnly();
  const placed = isPlaced(effective);
  const locked = lastStop.sameAsOrigin && hasOrigin;

  return (
    <div className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-accent-soft px-3 py-2.5">
      <span
        aria-hidden
        className="grid size-7 shrink-0 place-items-center rounded-full border border-line bg-surface text-subtle"
      >
        <Flag size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <input
          readOnly={readOnly}
          value={effective?.name ?? ""}
          onChange={(e) => updateLastStop({ name: e.target.value })}
          disabled={locked}
          aria-label={t("plan.lastStopNameLabel")}
          className="w-full truncate rounded border-none bg-transparent p-0 text-base text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:cursor-not-allowed"
        />
        {effective?.country && (
          <p className="truncate text-xs text-subtle">{effective.country}</p>
        )}
      </div>
      {hasOrigin && (
        <button
          type="button"
          disabled={readOnly}
          onClick={() => setLastStopSameAsOrigin(!lastStop.sameAsOrigin)}
          aria-pressed={lastStop.sameAsOrigin}
          title={t("plan.sameAsOrigin")}
          className={`btn-ghost !px-2 !py-1 text-xs ${
            lastStop.sameAsOrigin ? "text-accent" : ""
          }`}
        >
          {t("plan.sameAsOrigin")}
        </button>
      )}
      {!readOnly && <>
      <button
        type="button"
        disabled={!placed}
        onClick={() => updateLastStop({ showOnMap: !lastStop.showOnMap })}
        aria-pressed={lastStop.showOnMap}
        aria-label={t("plan.originShowOnMap")}
        title={placed ? t("plan.originShowOnMap") : t("plan.originNotPlaced")}
        className={`icon-btn ${
          lastStop.showOnMap && placed ? "text-accent" : ""
        }`}
      >
        <MapIcon size={16} />
      </button>
      <button
        type="button"
        className="icon-btn"
        onClick={removeLastStop}
        aria-label={t("plan.removeLastStop")}
      >
        <Trash2 size={16} />
      </button>
      </>}
    </div>
  );
}

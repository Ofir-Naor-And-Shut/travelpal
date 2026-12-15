import { useI18n } from "../lib/i18n.js";

/**
 * The product name with its mark: two stops joined by a bowed leg — the route
 * line the whole app is built around, drawn flat in the text colour.
 */
export default function Wordmark({ className = "", compact = false }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-2 text-base font-medium text-fg ${className}`}
    >
      <svg
        viewBox="0 0 20 20"
        className="size-5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        aria-hidden
      >
        <path d="M5 15 Q4 6 15 5" strokeLinecap="round" />
        <circle cx={5} cy={15} r={2.5} fill="var(--c-surface)" />
        <circle cx={15} cy={5} r={2.5} fill="currentColor" />
      </svg>
      {/* Compact: the mark alone on phones, where the header is tight. */}
      <span className={compact ? "max-sm:sr-only" : "whitespace-nowrap"}>
        {t("app.name")}
      </span>
    </span>
  );
}

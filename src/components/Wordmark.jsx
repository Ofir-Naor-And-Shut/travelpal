import { useI18n } from "../lib/i18n.js";

/**
 * The product name with its mark: the TravelPal paper plane (the same shape
 * as the favicon), drawn flat in the text colour so it sits quietly in the
 * chrome rather than as a coloured tile.
 */
export default function Wordmark({ className = "", compact = false }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-2 font-display text-2xl font-medium tracking-tight text-accent ${className}`}
    >
      <svg
        viewBox="10 10 28 28"
        className="size-8 shrink-0 rounded-full bg-accent p-1.5 text-on-accent rtl:-scale-x-100"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinejoin="round"
        strokeLinecap="round"
        aria-hidden
      >
        <path d="M13 25.5 35 13 24.5 35l-3-9-8.5-.5Z" />
        <path d="M21.5 26 35 13" />
      </svg>
      {/* Compact: the mark alone on phones, where the header is tight. */}
      <span className={compact ? "max-sm:sr-only" : "whitespace-nowrap"}>
        {t("app.name")}
      </span>
    </span>
  );
}

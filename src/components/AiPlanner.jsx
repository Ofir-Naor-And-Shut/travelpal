import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Loader2,
  PencilLine,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import AppControls from "./AppControls.jsx";
import { useI18n } from "../lib/i18n.js";
import { useSession } from "../lib/auth.js";
import { agentConfigured, runPlanner, summarizeAction } from "../lib/agent.js";
import { createTrip } from "../lib/store.js";
import FormattedText from "./FormattedText.jsx";

let msgId = 0;
const nextId = () => ++msgId;

// Bound a single prompt so a pasted wall of text can't smuggle instructions or
// blow the token budget.
const MAX_INPUT = 2000;

/**
 * The front door: describe a trip in free text and the planner sketches the
 * route (stops + nights + rough coordinates), then hands it to the editor to
 * refine. The AI path spends the account's LLM tokens, so it needs a signed-in
 * session; without one — local-only, or no Supabase at all — the chat is
 * disabled and only the manual escapes (browse trips, start blank) remain.
 *
 * @param {object} props
 * @param {(tripId: string) => void} props.onSelect       open a trip in the editor
 * @param {() => void}               props.onBrowseTrips  switch to the trip picker
 */
export default function AiPlanner({ onSelect, onBrowseTrips }) {
  const { t, rtl } = useI18n();
  const { session } = useSession();
  const canPlan = agentConfigured() && Boolean(session);

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [builtTripId, setBuiltTripId] = useState(null);
  // Changes wait here for the user's go-ahead; nothing is built until approved.
  const [pending, setPending] = useState(null); // { actions, resolve } | null
  // The last turn failed; offer a one-tap retry instead of a dead end.
  // null = fine, "rate" = out of tokens, "generic" = anything else.
  const [failReason, setFailReason] = useState(null);

  const historyRef = useRef([]);
  const lastTextRef = useRef("");
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [msgs, busy]);

  const add = (role, text) =>
    setMsgs((prev) => [...prev, { id: nextId(), role, text }]);

  // Surface the batch for approval and resolve once the user decides.
  const confirm = (actions) =>
    new Promise((resolve) => setPending({ actions, resolve }));

  function decide(ok) {
    pending?.resolve(ok);
    setPending(null);
  }

  async function runTurn(value) {
    setFailReason(null);
    setBusy(true);
    try {
      const { reply, history, tripId, declined } = await runPlanner(
        value,
        historyRef.current,
        { onAction: (summary) => add("action", summary), confirm },
      );
      historyRef.current = history;
      if (declined) add("assistant", t("agent.declined"));
      else if (reply) add("assistant", reply);
      if (tripId) setBuiltTripId(tripId);
    } catch (err) {
      setFailReason(err?.code === "rate_limited" ? "rate" : "generic");
    } finally {
      setPending(null);
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function send(text) {
    const value = text.trim().slice(0, MAX_INPUT);
    if (!value || busy || !canPlan) return;
    setInput("");
    add("user", value);
    lastTextRef.current = value;
    runTurn(value);
  }

  // Re-run the last prompt after a failure — same text, same history.
  function retry() {
    if (busy || !canPlan || !lastTextRef.current) return;
    runTurn(lastTextRef.current);
  }

  const startBlank = () => onSelect(createTrip({ title: t("trips.newTitle") }));

  const examples = [
    t("planner.example1"),
    t("planner.example2"),
    t("planner.example3"),
  ];

  return (
    <div
      dir={rtl ? "rtl" : "ltr"}
      className="bg-wander relative min-h-full overflow-hidden"
    >
      <div className="relative mx-auto flex min-h-full max-w-2xl flex-col px-5 py-8">
        {/* Account + app controls */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt={t("app.name")}
              className="h-9 w-9 rounded-xl shadow-sm"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBrowseTrips}
              className="btn-ghost !py-1.5 text-sm"
            >
              {t("planner.myTrips")}
            </button>
            <AppControls />
          </div>
        </div>

        {/* Hero */}
        <div className="mb-6 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Sparkles size={24} strokeWidth={2.1} />
          </span>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-fg">
            {t("planner.title")}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            {t("planner.subtitle")}
          </p>
        </div>

        {/* Conversation */}
        {msgs.length > 0 && (
          <div
            ref={scrollRef}
            className="mb-4 max-h-[40vh] flex-1 space-y-2 overflow-y-auto rounded-2xl border border-line bg-surface/60 p-4"
          >
            {msgs.map((m) => {
              if (m.role === "user") {
                return (
                  <div key={m.id} className="flex justify-end">
                    <span className="max-w-[85%] rounded-2xl rounded-ee-sm bg-accent px-3 py-1.5 text-sm text-on-accent">
                      {m.text}
                    </span>
                  </div>
                );
              }
              if (m.role === "action") {
                return (
                  <p key={m.id} className="text-xs font-medium text-accent">
                    ✓ {m.text}
                  </p>
                );
              }
              return (
                <div key={m.id} className="flex justify-start">
                  <span className="max-w-[85%] rounded-2xl rounded-ss-sm bg-canvas px-3 py-1.5 text-sm text-fg">
                    <FormattedText text={m.text} />
                  </span>
                </div>
              );
            })}

            {pending && (
              <div className="rounded-2xl border border-line bg-canvas px-3 py-2.5">
                <p className="mb-2 text-sm font-semibold text-fg">
                  {pending.actions.length > 1
                    ? t("agent.confirm.titlePlural")
                    : t("agent.confirm.title")}
                </p>
                <ul className="mb-2.5 space-y-1">
                  {pending.actions.map((a, i) => (
                    <li key={i} className="text-sm text-fg">
                      {summarizeAction(a, t)}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => decide(true)}
                    className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-sm
                               font-medium text-on-accent transition hover:brightness-110"
                  >
                    <Check size={15} />
                    {t("agent.confirm.apply")}
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(false)}
                    className="rounded-full border border-line-strong px-3 py-1.5 text-sm font-medium
                               text-fg transition hover:bg-raised"
                  >
                    {t("agent.confirm.cancel")}
                  </button>
                </div>
              </div>
            )}

            {busy && !pending && (
              <div className="flex justify-start">
                <span className="inline-flex items-center gap-1 rounded-2xl rounded-ss-sm bg-canvas px-3.5 py-3">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.3s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:-0.15s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" />
                </span>
              </div>
            )}

            {failReason && !busy && !pending && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-ss-sm bg-canvas px-3 py-2">
                  <p className="text-sm text-muted">
                    {t(
                      failReason === "rate"
                        ? "planner.errorRate"
                        : "planner.error",
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={retry}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-line-strong
                               px-2.5 py-1 text-xs font-medium text-fg transition hover:bg-raised"
                  >
                    <RotateCcw size={13} />
                    {t("agent.retry")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Open-the-built-trip call to action */}
        {builtTripId && (
          <button
            type="button"
            onClick={() => onSelect(builtTripId)}
            className="btn-primary mb-4 w-full justify-center"
          >
            {t("planner.openTrip")}
            <ArrowRight size={16} className={rtl ? "rotate-180" : ""} />
          </button>
        )}

        {/* Prompt */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            ref={inputRef}
            value={input}
            maxLength={MAX_INPUT}
            onChange={(e) => setInput(e.target.value)}
            disabled={!canPlan || busy || Boolean(pending)}
            placeholder={
              canPlan ? t("planner.placeholder") : t("planner.signInHint")
            }
            className="min-w-0 flex-1 rounded-full border border-line-strong bg-canvas px-4 py-3 text-sm
                       text-fg placeholder:text-muted focus:border-accent focus:outline-none
                       disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canPlan || busy || !input.trim()}
            aria-label={t("planner.send")}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent
                       text-on-accent transition hover:brightness-110 disabled:opacity-40"
          >
            {busy ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Send size={18} />
            )}
          </button>
        </form>

        {/* Example prompts — only when the chat is usable and still empty */}
        {canPlan && msgs.length === 0 && (
          <div className="mt-4">
            <p className="text-xs text-subtle">{t("planner.examplesTitle")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {examples.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => send(ex)}
                  className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-muted
                             transition hover:border-accent hover:text-fg"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Manual escape — always available */}
        <button
          type="button"
          onClick={startBlank}
          className="btn-ghost mt-6 self-center !py-1.5 text-sm"
        >
          <PencilLine size={15} />
          {t("planner.startBlank")}
        </button>
      </div>
    </div>
  );
}

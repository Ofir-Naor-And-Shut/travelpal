import { useEffect, useRef, useState } from "react";
import { Check, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useI18n } from "../lib/i18n.js";
import { useSession } from "../lib/auth.js";
import { agentConfigured, runAgent, summarizeAction } from "../lib/agent.js";
import FormattedText from "./FormattedText.jsx";

let msgId = 0;
const nextId = () => ++msgId;

// Keep a single prompt bounded so a pasted wall of text can't be used to
// smuggle instructions or blow the token budget.
const MAX_INPUT = 2000;

/**
 * Floating trip assistant. A plain chat that drives the agent in agent.js,
 * which edits the live trip through the store. Signed-in only — the proxy it
 * calls spends the account's LLM tokens — so it simply isn't rendered without
 * a session or without Supabase configured (same graceful-degradation gate the
 * rest of the cloud features use).
 */
export default function AgentChat() {
  const { t, rtl } = useI18n();
  const { session } = useSession();

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState([]);
  // When the model wants to commit changes we park them here and wait for the
  // user to approve or cancel — nothing is applied until they do.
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

  if (!agentConfigured() || !session) return null;

  const add = (role, text) =>
    setMsgs((prev) => [...prev, { id: nextId(), role, text }]);

  // Surface the batch for approval and resolve once the user decides.
  const confirm = (actions) =>
    new Promise((resolve) => setPending({ actions, resolve }));

  function decide(ok) {
    pending?.resolve(ok);
    setPending(null);
  }

  async function runTurn(text) {
    setFailReason(null);
    setBusy(true);
    try {
      const { reply, history, declined } = await runAgent(
        text,
        historyRef.current,
        {
          onAction: (summary) => add("action", summary),
          confirm,
        },
      );
      historyRef.current = history;
      if (declined) add("assistant", t("agent.declined"));
      else if (reply) add("assistant", reply);
    } catch (err) {
      setFailReason(err?.code === "rate_limited" ? "rate" : "generic");
    } finally {
      setPending(null);
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function submit(e) {
    e.preventDefault();
    const text = input.trim().slice(0, MAX_INPUT);
    if (!text || busy) return;
    setInput("");
    add("user", text);
    lastTextRef.current = text;
    runTurn(text);
  }

  // Re-run the last message after a failure — same text, same history.
  function retry() {
    if (busy || !lastTextRef.current) return;
    runTurn(lastTextRef.current);
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("agent.open")}
          className="fixed bottom-4 end-4 z-[850] inline-flex h-12 w-12 items-center justify-center
                     rounded-full bg-accent text-on-accent shadow-lg transition hover:brightness-110
                     focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Sparkles size={22} strokeWidth={2.1} />
        </button>
      )}

      {open && (
        <div
          dir={rtl ? "rtl" : "ltr"}
          className="fixed bottom-4 end-4 z-[850] flex max-h-[70vh] w-[min(22rem,calc(100vw-2rem))]
                     flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5">
            <Sparkles size={18} className="text-accent" />
            <h2 className="flex-1 text-sm font-semibold text-fg">
              {t("agent.title")}
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("agent.close")}
              className="rounded-full p-1 text-muted transition hover:text-fg"
            >
              <X size={18} />
            </button>
          </header>

          <div
            ref={scrollRef}
            className="flex-1 space-y-2 overflow-y-auto px-3 py-3"
          >
            <p className="text-xs text-muted">{t("agent.intro")}</p>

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
                      failReason === "rate" ? "agent.errorRate" : "agent.error",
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

          <form
            onSubmit={submit}
            className="flex shrink-0 items-center gap-2 border-t border-line px-3 py-2.5"
          >
            <input
              ref={inputRef}
              value={input}
              maxLength={MAX_INPUT}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("agent.placeholder")}
              disabled={Boolean(pending)}
              className="min-w-0 flex-1 rounded-full border border-line-strong bg-canvas px-3 py-2 text-sm
                         text-fg placeholder:text-muted focus:border-accent focus:outline-none
                         disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label={t("agent.send")}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent
                         text-on-accent transition hover:brightness-110 disabled:opacity-40"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}

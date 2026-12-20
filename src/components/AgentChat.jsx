import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, Compass, MapPin, RotateCcw, Send, X } from "lucide-react";
import { setLocalOnly } from "../lib/auth.js";
import { useI18n } from "../lib/i18n.js";
import { useOnline } from "../lib/network.js";
import { getTripById } from "../lib/store.js";
import FormattedText from "./FormattedText.jsx";
import Sheet from "./Sheet.jsx";
import Skeleton from "./Skeleton.jsx";

const MAX_INPUT = 2000;

// Both AI entry points use the same conversation, approval and retry UI.
// Keep the conversation when the sheet closes, but never across trips.
export default function AgentChat({ open = true, onClose, onSelect, canPlan = true }) {
  const { t } = useI18n();
  const online = useOnline();
  const planner = Boolean(onSelect);
  const mode = planner ? "planner" : "agent";
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [failure, setFailure] = useState(null);
  const [builtId, setBuiltId] = useState(null);
  const history = useRef([]);
  const scroll = useRef(null);
  const field = useRef(null);
  const turn = useRef(null);

  useEffect(() => () => turn.current?.abort(), []);
  useEffect(() => {
    if (open && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, messages, busy, pending, failure]);

  function add(role, text) {
    setMessages(prev => [...prev, { role, text }]);
  }

  async function send(prompt, retry = false) {
    const text = prompt.trim().slice(0, MAX_INPUT);
    if (!canPlan || !online || busy || !text) return;
    if (!retry) {
      setInput("");
      add("user", text);
    }
    setFailure(null);
    setBusy(true);
    const controller = new AbortController();
    turn.current = controller;
    const { signal } = controller;
    let applied = false;
    try {
      const { runAgent, runPlanner, summarizeAction } = await import("../lib/agent.js");
      signal.throwIfAborted();
      const run = planner ? runPlanner : runAgent;
      const result = await run(text, history.current, {
        signal,
        confirm: actions => new Promise(resolve => {
          const summaries = actions.map(action => summarizeAction(action, t));
          const cancel = () => resolve(false);
          signal.addEventListener("abort", cancel, { once: true });
          setPending({
            summaries,
            decide(ok) {
              signal.removeEventListener("abort", cancel);
              setPending(null);
              resolve(ok);
            },
          });
        }),
        onAction: () => { applied = true; },
        onBuilt: setBuiltId,
      });
      history.current = result.history;
      if (result.declined) add("assistant", t("agent.declined"));
      else if (result.reply) add("assistant", result.reply);
    } catch (error) {
      if (signal.aborted) return;
      // Replaying a turn after a successful tool call could duplicate a trip.
      const reason = error.code === "rate_limited" ? "errorRate" : "error";
      setFailure({ text, key: applied ? "agent.checkTrip" : `${mode}.${reason}`, retry: !applied });
    } finally {
      setBusy(false);
      setPending(null);
      if (!planner) field.current?.focus({ preventScroll: true });
    }
  }

  if (!open) return null;
  const title = t(`${mode}.title`);
  const built = builtId && getTripById(builtId);
  const started = messages.length > 0;
  const conversation = (
    <>
      {(!planner || started) && (
        <div ref={scroll} role="log" aria-label={title} className="max-h-[40dvh] min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5 text-sm leading-relaxed text-fg [overflow-wrap:anywhere]">
          {!planner && <p className="text-muted">{t('agent.intro')}</p>}
          {messages.map(({ role, text }, i) => role === "user" ? (
            <p key={i} className="ms-auto w-fit max-w-[90%] rounded-xl rounded-ee-sm bg-accent-soft px-4 py-2 text-accent-ink"><bdi>{text}</bdi></p>
          ) : <FormattedText key={i} text={text} />)}
          {pending ? (
            <div className="space-y-3 rounded-xl bg-raised p-4">
              <p className="font-semibold">{t(pending.summaries.length > 1 ? "agent.confirm.titlePlural" : "agent.confirm.title")}</p>
              <ul className="list-disc space-y-2 ps-5">
                {pending.summaries.map((summary, i) => <li key={i}>{summary}</li>)}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary" disabled={!online} onClick={() => pending.decide(true)}>{t("agent.confirm.apply")}</button>
                <button type="button" className="btn-soft" onClick={() => pending.decide(false)}>{t("agent.confirm.cancel")}</button>
              </div>
            </div>
          ) : busy && <p className="flex items-center gap-2 text-muted"><Skeleton className="h-3 w-12" />{t(`${mode}.thinking`)}</p>}
          {failure && <div role="alert">
            <p>{t(failure.key)}</p>
            {failure.retry && <button type="button" className="btn-ghost mt-1" disabled={!online} onClick={() => send(failure.text, true)}>
              <RotateCcw size={16} /> {t("agent.retry")}
            </button>}
          </div>}
          {built && !busy && <button type="button" className="btn-primary w-full" onClick={() => onSelect(builtId)}>
            {t("planner.openTrip")} <ArrowRight size={16} className="rtl:-scale-x-100" />
          </button>}
        </div>
      )}
      {!online && <p role="status" className="p-4 text-sm text-muted">{t('agent.offline')}</p>}
      <form className={`flex shrink-0 items-center gap-2 p-2 ps-5 text-fg ${!planner || started ? 'border-t border-line' : ''}`}
        onSubmit={event => { event.preventDefault(); send(input); }}>
        <input ref={field} className="min-w-0 flex-1 rounded-sm bg-transparent text-base placeholder:text-subtle" maxLength={MAX_INPUT} value={input}
          aria-label={t(`${mode}.placeholder`)} placeholder={t(`${mode}.placeholder`)}
          disabled={!online || Boolean(pending)} onChange={event => setInput(event.target.value)} />
        <button type="submit" className="btn-primary size-11 shrink-0 p-0 disabled:bg-raised disabled:text-muted disabled:opacity-100" disabled={!online || busy || !input.trim()} aria-label={t(`${mode}.send`)}>
          {planner ? <ArrowUp size={20} /> : <Send size={18} className="rtl:-scale-x-100" />}
        </button>
      </form>
    </>
  );

  if (planner) {
    return (
      <section aria-label={t('planner.planWithAi')} className="photo-panel mb-8 px-5 py-8 lg:mb-12 lg:px-14 lg:py-12">
        <img alt="" src="/moraine-lake.jpg" fetchPriority="high" className="absolute inset-0 -z-20 size-full object-cover" />
        <div aria-hidden className="planner-shade absolute inset-0 -z-10 rtl:-scale-x-100" />
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Compass size={18} /> {t('planner.planWithAi')}
            <span className="h-px w-12 bg-on-photo/50" />
          </div>
          <h2 className={`display mt-3 font-medium ${started ? 'text-3xl' : 'text-display'}`}>{title}</h2>
          {!started && <p className="mt-3 max-w-md text-sm leading-relaxed lg:text-base">{t('planner.subtitle')}</p>}
          {canPlan ? (
            <div className={`mt-6 overflow-hidden bg-surface shadow-md ${started || !online ? 'rounded-2xl' : 'rounded-full'}`}>
              {conversation}
            </div>
          ) : (
            <button type="button" className="btn-soft mt-6" onClick={() => setLocalOnly(false)}>
              {t('planner.signInHint')} <ArrowRight size={16} className="rtl:-scale-x-100" />
            </button>
          )}
          {canPlan && online && !started && (
            <div role="group" aria-label={t('planner.examplesTitle')} className="mt-4 flex flex-wrap gap-1.5 lg:gap-2">
              {[1, 2, 3].map(n => {
                const example = t(`planner.example${n}`);
                return (
                  <button key={n} type="button" onClick={() => send(example)} title={example} aria-label={example}
                    className="rounded-full border border-on-photo/40 bg-photo-shade/60 px-2.5 py-2 text-xs text-on-photo hover:bg-photo-shade/90 lg:px-4 lg:text-sm">
                    <span className="lg:hidden">{t(`planner.short${n}`)}</span>
                    <span className="hidden lg:inline">{example}</span>
                  </button>
                );
              })}
            </div>
          )}
          {started && !busy && (
            <button type="button" className="mt-3 inline-flex items-center gap-2 rounded-lg bg-photo-shade/60 px-3 py-2 text-sm hover:bg-photo-shade"
              onClick={() => {
                history.current = [];
                setMessages([]);
                setBuiltId(null);
                setInput('');
                setFailure(null);
              }}>
              <RotateCcw size={14} /> {t('planner.reset')}
            </button>
          )}
        </div>
        <span className="absolute bottom-5 end-6 hidden items-center gap-1.5 rounded-full bg-photo-shade/70 px-3 py-1.5 text-xs lg:flex">
          <MapPin size={14} /> {t('planner.location')}
        </span>
      </section>
    );
  }

  return (
    <Sheet label={title} onClose={onClose}>
      {close => <>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="display text-2xl">{title}</h2>
          <button type="button" onClick={close} aria-label={t("agent.close")} className="icon-btn"><X size={18} /></button>
        </header>
        {conversation}
      </>}
    </Sheet>
  );
}

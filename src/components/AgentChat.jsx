import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, MapPin, RotateCcw, Route, Send } from "lucide-react";
import { setLocalOnly } from "../lib/auth.js";
import { useI18n } from "../lib/i18n.js";
import { useOnline } from "../lib/network.js";
import TripPreview from './TripPreview.jsx';
import FormattedText from "./FormattedText.jsx";
import FloatingAssistant from "./FloatingAssistant.jsx";
import Pip from "./Pip.jsx";
import Skeleton from "./Skeleton.jsx";
import PlanLimit from './PlanLimit.jsx';

const MAX_INPUT = 2000;

// Both AI entry points use the same conversation, approval and retry UI.
// Keep the conversation when minimized, but never across trips.
export default function AgentChat({ open = true, onClose, onSelect, onCreateDraft, canPlan = true }) {
  const { t } = useI18n();
  const online = useOnline();
  const planner = Boolean(onSelect);
  const mode = planner ? "planner" : "agent";
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [failure, setFailure] = useState(null);
  const [draft, setDraft] = useState(null);
  const [currency, setCurrency] = useState(null);
  const [preview, setPreview] = useState(false);
  const history = useRef([]);
  const scroll = useRef(null);
  const field = useRef(null);
  const turn = useRef(null);

  useEffect(() => () => turn.current?.abort(), []);
  useEffect(() => {
    if (draft && !preview) field.current?.focus();
  }, [draft, preview]);
  useEffect(() => {
    const log = scroll.current;
    if (!open || !log) return;
    // Keep the start of a long reply readable instead of jumping to its end.
    const latest = log.lastElementChild;
    const padding = parseFloat(getComputedStyle(log).paddingBlockStart);
    log.scrollTop = latest && !pending && !busy && !failure
      ? latest.offsetTop - padding
      : log.scrollHeight;
  }, [open, messages, busy, pending, failure, preview]);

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
      const result = planner ? await runPlanner(text, history.current, { signal }) : await runAgent(text, history.current, {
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
      });
      history.current = result.history;
      if (result.draft) {
        setDraft(result.draft);
        setPreview(true);
        add('assistant', t('planner.draftReady', { title: result.draft.title }));
      } else if (result.declined) add("assistant", t("agent.declined"));
      else if (result.reply) add("assistant", result.reply);
    } catch (error) {
      if (signal.aborted) return;
      // Replaying a turn after a successful tool call could duplicate a trip.
      const reason = error.code === "rate_limited" ? "errorRate" : "error";
      const daily = error.code === 'daily_limit';
      setFailure({ text, daily, key: applied ? 'agent.checkTrip' : daily ? null : `${mode}.${reason}`, retry: !applied && !daily });
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  if (!open) return null;
  const title = t(`${mode}.title`);
  const started = messages.length > 0;
  const conversation = (
    <>
      {(!planner || started) && (
        <div ref={scroll} role="log" aria-label={title} tabIndex={0}
          className={`relative min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5 text-sm leading-relaxed text-fg [overflow-wrap:anywhere] ${planner ? 'flex-1' : 'max-h-[48dvh]'}`}>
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
            {failure.key && <p>{t(failure.key)}</p>}
            {failure.daily && <PlanLimit feature="agent" />}
            {failure.retry && <button type="button" className="btn-ghost mt-1" disabled={!online} onClick={() => send(failure.text, true)}>
              <RotateCcw size={16} /> {t("agent.retry")}
            </button>}
          </div>}
          {draft && !busy && <button type="button" className="btn-soft w-full" onClick={() => setPreview(true)}>
            <Route size={18} /> {t('planner.preview')}
          </button>}
        </div>
      )}
      {!online && <p role="status" className="p-4 text-sm text-muted">{t('agent.offline')}</p>}
      <form data-tour={planner ? 'pip' : undefined} className={`flex shrink-0 items-center gap-2 p-2 ps-5 text-fg ${!planner || started ? 'border-t border-line' : ''}`}
        onSubmit={event => { event.preventDefault(); send(input); }}>
        <input ref={field} className="min-w-0 flex-1 rounded-sm bg-transparent text-base placeholder:text-subtle" maxLength={MAX_INPUT} value={input}
          aria-label={t(`${mode}.placeholder`)} placeholder={draft ? t('planner.refinePrompt') : t(`${mode}.placeholder`)}
          disabled={!online || Boolean(pending)} onChange={event => setInput(event.target.value)} />
        <button type="submit" className="btn-primary size-11 shrink-0 p-0 disabled:bg-raised disabled:text-muted disabled:opacity-100" disabled={!online || busy || !input.trim()} aria-label={t(`${mode}.send`)}>
          {planner ? <ArrowUp size={20} /> : <Send size={18} className="rtl:-scale-x-100" />}
        </button>
      </form>
    </>
  );

  if (planner) {
    return (
      <section aria-label={t('planner.planWithAi')}
        className={`relative isolate mb-8 overflow-hidden rounded-2xl bg-surface lg:mb-12 ${started
          ? 'grid grid-rows-[auto_minmax(0,1fr)] shadow-sm lg:h-[clamp(25rem,50dvh,34rem)] lg:grid-cols-[38%_minmax(0,1fr)] lg:grid-rows-1'
          : 'px-5 py-8 lg:px-14 lg:py-12'}`}>
        {/* Once chat starts the photo gets its own pane, independent of the log. */}
        <div className={started ? 'relative isolate flex items-center justify-between gap-3 p-5 lg:flex-col lg:items-start lg:justify-end lg:p-9' : ''}>
          <div className="photo-panel absolute! inset-0 -z-10 rounded-none">
            <img alt="" src="/moraine-lake.jpg" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
            <div aria-hidden className={`absolute inset-0 ${started ? 'bg-photo-shade/65' : 'planner-shade rtl:-scale-x-100'}`} />
          </div>
          <div className="text-on-photo">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Pip size={32} busy={busy} /> {t('planner.planWithAi')}
              <span className="h-px w-12 bg-on-photo/50" />
            </div>
            <h2 className={`display mt-3 font-medium ${started ? 'text-2xl lg:text-4xl' : 'text-display'}`}>{title}</h2>
            {!started && <p className="mt-3 max-w-md text-sm leading-relaxed lg:text-base">{t('planner.subtitle')}</p>}
          </div>
          {started && (
            <button type="button" disabled={busy} aria-label={t('planner.reset')} title={t('planner.reset')}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-on-photo/50 bg-photo-shade/60 p-3 text-sm text-on-photo hover:bg-photo-shade disabled:opacity-50 lg:mt-3 lg:px-4"
              onClick={() => {
                history.current = [];
                setMessages([]);
                setDraft(null);
                setCurrency(null);
                setInput('');
                setFailure(null);
                field.current?.focus();
              }}>
              <RotateCcw size={16} /> <span className="hidden lg:inline">{t('planner.reset')}</span>
            </button>
          )}
          {!started && <span className="absolute bottom-5 end-6 hidden items-center gap-1.5 rounded-full bg-photo-shade/70 px-3 py-1.5 text-xs text-on-photo lg:flex">
            <MapPin size={14} /> {t('planner.location')}
          </span>}
        </div>
        <div className={started ? 'min-h-0 min-w-0' : 'max-w-2xl'}>
          {canPlan ? (
            <div className={started
              ? 'flex h-[clamp(18rem,45dvh,26rem)] flex-col lg:h-full'
              : `mt-6 overflow-hidden bg-surface shadow-md ${online ? 'rounded-full' : 'rounded-2xl'}`}>
              {conversation}
            </div>
          ) : (
            <button type="button" data-tour="pip" className="btn-soft mt-6" onClick={() => setLocalOnly(false)}>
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
        </div>
        {draft && preview && canPlan && <TripPreview draft={draft} online={online}
          currency={currency ?? draft.currency} onCurrencyChange={setCurrency}
          onRefine={() => setPreview(false)} onCreate={async () => {
            try {
              if (onCreateDraft) {
                setPreview(false);
                await onCreateDraft(draft, currency ?? draft.currency);
                return;
              }
              onSelect(draft.create(currency ?? draft.currency));
            } catch {
              setPreview(false);
              setFailure({ key: 'planner.createError' });
            }
          }} />}
      </section>
    );
  }

  return (
    <FloatingAssistant busy={busy && !pending} onClose={onClose}>
      {canPlan ? conversation : (
        <div className="overflow-auto p-5">
          <p className="mb-4 text-sm text-muted">{t('agent.intro')}</p>
          <button type="button" className="btn-primary" onClick={() => setLocalOnly(false)}>
            {t('planner.signInHint')}
          </button>
        </div>
      )}
    </FloatingAssistant>
  );
}

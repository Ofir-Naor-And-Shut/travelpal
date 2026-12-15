import { useEffect, useState } from "react";
import { Check, LogIn, MailCheck, RefreshCw, Send } from "lucide-react";
import AppControls from "./AppControls.jsx";
import RouteSketch from "./RouteSketch.jsx";
import { TransportIcon } from "./TransportLeg.jsx";
import Wordmark from "./Wordmark.jsx";
import { modeColor } from "../lib/store.js";
import { formatDuration } from "../lib/money.js";
import {
  sendMagicLink,
  setLocalOnly,
  signInWithPassword,
} from "../lib/auth.js";
import { useI18n } from "../lib/i18n.js";

// Deliberately forgiving — the real check is Supabase sending the mail. This
// just catches an obviously empty or malformed entry before a round-trip.
const looksLikeEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

// The sample trip the app seeds new users with, so the sign-in screen shows
// what a planned route actually looks like. Names come from i18n.
const DEMO_ROUTE = [
  { lat: 45.4642, lng: 9.19, mode: "train", nights: 2, legMin: 147 },
  { lat: 45.4408, lng: 12.3155, mode: "train", nights: 3, legMin: 133 },
  { lat: 43.7696, lng: 11.2558, mode: "car", nights: 3, legMin: 180 },
  { lat: 41.9028, lng: 12.4964, mode: null, nights: 4, legMin: 0 },
];

/**
 * Passwordless sign-in / sign-up. One email field: the first link for an
 * address creates the account, every later one just logs in — so there's no
 * separate "sign up" to get wrong. "Continue without an account" drops into the
 * local-only path the whole app still supports.
 */
export default function AuthScreen() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("idle"); // idle | sending | sent | error
  const [resend, setResend] = useState("idle"); // idle | sending | sent | error
  const sent = status === "sent";

  // A password-based alternative, off by default — only an account with a
  // password set (in practice, the one admin account) can use it; a regular
  // magic-link-only account just gets "incorrect email or password".
  const [showPassword, setShowPassword] = useState(false);
  const [pwEmail, setPwEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pwStatus, setPwStatus] = useState("idle"); // idle | sending | error

  // Let the "Link sent" confirmation settle, then re-arm the button so a second
  // resend is possible if the first mail still hasn't arrived.
  useEffect(() => {
    if (resend !== "sent") return undefined;
    const id = setTimeout(() => setResend("idle"), 4000);
    return () => clearTimeout(id);
  }, [resend]);

  const submitPassword = async (e) => {
    e.preventDefault();
    if (pwStatus === "sending") return;
    setPwStatus("sending");
    try {
      await signInWithPassword(pwEmail.trim(), password);
      // On success, onAuthStateChange (auth.js) picks up the session and this
      // screen unmounts — nothing else to do here.
    } catch {
      setPwStatus("error");
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (status === "sending") return;
    if (!looksLikeEmail(email)) {
      setStatus("error");
      return;
    }
    setStatus("sending");
    try {
      await sendMagicLink(email.trim());
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  };

  const resendLink = async () => {
    if (resend === "sending") return;
    setResend("sending");
    try {
      await sendMagicLink(email.trim());
      setResend("sent");
    } catch {
      // Keep the confirmation screen — the address is still valid, only the
      // send failed — and report it inline rather than dropping to the form.
      setResend("error");
    }
  };

  const demoNames = t("auth.demoTrip").split(" · ");
  const demoStops = DEMO_ROUTE.map((s, i) => ({ ...s, name: demoNames[i] }));

  return (
    <div className="flex min-h-full flex-col bg-canvas">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-5 md:px-8">
        <Wordmark />
        <AppControls />
      </header>

      {/* Phones read top to bottom: the promise, the form, then the sample
          route. From lg the route moves under the headline and the form takes
          its own column. */}
      <main
        className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 content-center gap-8 px-5 pb-16 pt-8
                   md:px-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-x-16 lg:gap-y-10 lg:pb-24"
      >
        <div className="lg:col-start-1 lg:row-start-1">
          <h1 className="text-3xl font-medium leading-tight text-fg md:text-4xl lg:text-5xl lg:leading-[1.08] lg:rtl:leading-tight">
            {t("auth.headline")}
          </h1>
          <p className="mt-4 max-w-xl text-base text-muted lg:text-lg">
            {t("auth.tagline")}
          </p>
        </div>

        <figure className="card p-2 lg:col-start-1 lg:row-start-2">
          <div className="grid items-center gap-2 rounded-md bg-raised p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <RouteSketch
              stops={demoStops}
              width={320}
              height={280}
              labels
              className="h-auto"
            />
            <ol className="rounded border border-line bg-surface p-4">
              {demoStops.map((stop, i) => (
                <li key={i}>
                  <div className="flex items-center gap-3">
                    <span className="tabular grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-xs font-medium text-fg">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">
                      {stop.name}
                    </span>
                    <span className="tabular shrink-0 text-xs text-subtle">
                      {t("picker.nights", { count: stop.nights })}
                    </span>
                  </div>
                  {stop.mode && (
                    <div className="ms-3 flex items-center gap-2 border-s border-line py-2 ps-5 text-xs text-muted">
                      <TransportIcon
                        mode={stop.mode}
                        size={14}
                        style={{ color: modeColor(stop.mode) }}
                      />
                      <span className="tabular">
                        {t(`mode.${stop.mode}`)} · {formatDuration(stop.legMin)}
                      </span>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </figure>

        <section className="card w-full self-center p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {sent ? (
            <div className="text-center">
              <MailCheck size={20} className="mx-auto mb-3 text-muted" />
              <p className="font-medium text-fg">{t("auth.sentTitle")}</p>
              <p className="mt-1 text-sm text-muted">
                {t("auth.sentBody", { email: email.trim() })}
              </p>
              <div className="mt-5 flex flex-col items-center gap-2">
                <button
                  type="button"
                  className="btn-soft !py-1.5 text-xs"
                  onClick={resendLink}
                  disabled={resend === "sending"}
                >
                  {resend === "sent" ? (
                    <Check size={14} className="text-positive" />
                  ) : (
                    <RefreshCw
                      size={14}
                      className={resend === "sending" ? "animate-spin" : ""}
                    />
                  )}
                  {resend === "sending"
                    ? t("auth.resending")
                    : resend === "sent"
                      ? t("auth.resent")
                      : t("auth.resend")}
                </button>
                {resend === "error" && (
                  <p role="alert" className="text-xs text-danger">
                    {t("auth.error")}
                  </p>
                )}
                <button
                  type="button"
                  className="btn-ghost !py-1 text-xs"
                  onClick={() => {
                    setStatus("idle");
                    setResend("idle");
                    setEmail("");
                  }}
                >
                  {t("auth.differentEmail")}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <label
                htmlFor="auth-email"
                className="mb-2 block text-sm font-medium text-fg"
              >
                {t("auth.emailLabel")}
              </label>
              <input
                id="auth-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                dir="ltr"
                className="field h-11 text-start"
                placeholder={t("auth.emailPlaceholder")}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (status === "error") setStatus("idle");
                }}
                aria-invalid={status === "error"}
              />
              {status === "error" && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {looksLikeEmail(email)
                    ? t("auth.error")
                    : t("auth.invalidEmail")}
                </p>
              )}

              <button
                type="submit"
                className="btn-primary mt-4 h-11 w-full"
                disabled={status === "sending"}
              >
                <Send size={16} className="rtl:-scale-x-100" />
                {status === "sending" ? t("auth.sending") : t("auth.send")}
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-line pt-5">
            <button
              type="button"
              className="btn-soft h-11 w-full"
              onClick={() => setLocalOnly(true)}
            >
              {t("auth.localOnly")}
            </button>
            <p className="mt-2 text-center text-xs text-subtle">
              {t("auth.localOnlyHint")}
            </p>
          </div>

          <div className="mt-4 text-center">
            {showPassword ? (
              <form onSubmit={submitPassword} className="text-start">
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  dir="ltr"
                  className="field text-start"
                  placeholder={t("auth.emailPlaceholder")}
                  value={pwEmail}
                  onChange={(e) => {
                    setPwEmail(e.target.value);
                    if (pwStatus === "error") setPwStatus("idle");
                  }}
                />
                <input
                  type="password"
                  autoComplete="current-password"
                  className="field mt-2"
                  placeholder={t("auth.passwordLabel")}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (pwStatus === "error") setPwStatus("idle");
                  }}
                  aria-invalid={pwStatus === "error"}
                />
                {pwStatus === "error" && (
                  <p role="alert" className="mt-2 text-sm text-danger">
                    {t("auth.passwordError")}
                  </p>
                )}
                <button
                  type="submit"
                  className="btn-soft mt-3 w-full !py-1.5"
                  disabled={pwStatus === "sending"}
                >
                  <LogIn size={16} className="rtl:-scale-x-100" />
                  {pwStatus === "sending"
                    ? t("auth.passwordSigningIn")
                    : t("auth.passwordSignIn")}
                </button>
                <button
                  type="button"
                  className="btn-ghost mt-2 w-full !py-1 text-xs"
                  onClick={() => {
                    setShowPassword(false);
                    setPwStatus("idle");
                    setPassword("");
                  }}
                >
                  {t("auth.backToMagicLink")}
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="text-xs text-subtle underline-offset-2 transition-colors hover:text-muted hover:underline"
                onClick={() => setShowPassword(true)}
              >
                {t("auth.passwordToggle")}
              </button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

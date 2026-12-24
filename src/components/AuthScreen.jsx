import { useEffect, useState } from "react";
import { Check, Lock, LogIn, MailCheck, RefreshCw, UserPlus } from "lucide-react";
import Skeleton from './Skeleton.jsx';
import AppControls from "./AppControls.jsx";
import RouteSketch from "./RouteSketch.jsx";
import { TransportIcon } from "./TransportLeg.jsx";
import Wordmark from "./Wordmark.jsx";
import { modeColor } from "../lib/store.js";
import { formatDuration } from "../lib/money.js";
import {
  googleSignInEnabled,
  sendPasswordResetLink,
  setLocalOnly,
  signInWithGoogle,
  signInWithPassword,
  signUpWithPassword,
} from "../lib/auth.js";
import { useI18n } from "../lib/i18n.js";

// Lucide has no brand icons; Google's isn't stylable as one flat color.
function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="var(--google-blue)"
        d="M23.52 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.87c2.27-2.09 3.58-5.17 3.58-8.87Z"
      />
      <path
        fill="var(--google-green)"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="var(--google-yellow)"
        d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.6H1.27a12 12 0 0 0 0 10.8l4-3.11Z"
      />
      <path
        fill="var(--google-red)"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.94 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.6l4 3.11C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  );
}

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
 * Email + password sign-in / sign-up, plus a "forgot password" mode that also
 * carries the whole "no account yet" backward-compat case: signing up on an
 * email that already exists (e.g. an old magic-link-only account) is handled
 * silently by auth.js as a password-reset send, so the "check your inbox"
 * panel here is deliberately identical for every case that reaches it —
 * never revealing whether the account already existed.
 */
export default function AuthScreen({ embedded = false }) {
  const { t } = useI18n();
  const [mode, setMode] = useState("signin"); // signin | signup | forgot
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState("idle"); // idle | sending | error
  const [errorKey, setErrorKey] = useState("auth.error");
  const [sent, setSent] = useState(false);
  const [resend, setResend] = useState("idle"); // idle | sending | sent | error
  const [googleStatus, setGoogleStatus] = useState("idle"); // idle | sending | error

  // Let the "sent" confirmation settle, then re-arm the button so a second
  // resend is possible if the first mail still hasn't arrived.
  useEffect(() => {
    if (resend !== "sent") return undefined;
    const id = setTimeout(() => setResend("idle"), 4000);
    return () => clearTimeout(id);
  }, [resend]);

  const resetMessages = () => {
    if (status === "error") setStatus("idle");
  };

  const changeMode = (next) => {
    setMode(next);
    setStatus("idle");
    setSent(false);
    setResend("idle");
    setPassword("");
    setConfirmPassword("");
  };

  const sendLink = async () => {
    if (mode === "signup") await signUpWithPassword(email.trim(), password);
    else await sendPasswordResetLink(email.trim());
  };

  const submit = async (e) => {
    e.preventDefault();
    if (status === "sending") return;
    if (!looksLikeEmail(email)) {
      setErrorKey("auth.invalidEmail");
      setStatus("error");
      return;
    }

    if (mode === "signin") {
      setStatus("sending");
      try {
        await signInWithPassword(email.trim(), password);
        // On success, onAuthStateChange (auth.js) picks up the session and
        // this screen unmounts — nothing else to do here.
      } catch {
        setErrorKey("auth.signInError");
        setStatus("error");
      }
      return;
    }

    if (mode === "signup") {
      if (password.length < 8) {
        setErrorKey("auth.passwordTooShort");
        setStatus("error");
        return;
      }
      if (password !== confirmPassword) {
        setErrorKey("auth.passwordMismatch");
        setStatus("error");
        return;
      }
    }

    setStatus("sending");
    try {
      await sendLink();
      setSent(true);
    } catch {
      setErrorKey("auth.error");
      setStatus("error");
    }
  };

  const resendLink = async () => {
    if (resend === "sending") return;
    setResend("sending");
    try {
      await sendLink();
      setResend("sent");
    } catch {
      // Keep the confirmation screen — the address is still valid, only the
      // send failed — and report it inline rather than dropping to the form.
      setResend("error");
    }
  };

  const handleGoogle = async () => {
    if (googleStatus === "sending") return;
    setGoogleStatus("sending");
    try {
      await signInWithGoogle();
      // Redirects the whole page away and back; nothing else to do here.
    } catch {
      setGoogleStatus("error");
    }
  };

  const linkClass =
    embedded ? 'min-h-11 text-sm font-semibold text-accent-ink hover:underline' :
      "text-xs text-subtle underline-offset-2 transition-colors hover:text-muted hover:underline";

  if (embedded) return renderForm();
  const demoNames = t("auth.demoTrip").split(" · ");
  const demoStops = DEMO_ROUTE.map((s, i) => ({ ...s, name: demoNames[i] }));

  return (
    <div className="flex min-h-full flex-col bg-canvas">
      <header className="mx-auto flex h-16 w-full max-w-7xl shrink-0 items-center justify-between gap-3 px-gutter lg:h-20">
        <Wordmark />
        <AppControls />
      </header>

      {/* Phones read top to bottom: the promise, the form, then the sample
          route. From lg the route moves under the headline and the form takes
          its own column. */}
      <main
        className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 content-center items-center gap-4 px-gutter pb-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-x-16 lg:pb-12"
      >
        <div className="photo-panel h-[clamp(8rem,16svh,16rem)] lg:col-start-1 lg:row-span-2 lg:h-full lg:min-h-[38rem]">
          <img src="/venice.jpg" alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
          <div className="photo-caption lg:pb-14 lg:ps-12 lg:pt-52">
          <h1 className="max-w-xl text-3xl font-medium leading-tight lg:text-display">
            {t("auth.headline")}
          </h1>
          <p className="mt-5 hidden max-w-md text-lg lg:block">
            {t("auth.tagline")}
          </p>
          </div>
        </div>

        <details className="order-last mx-auto w-full max-w-md lg:col-start-2 lg:row-start-2 lg:self-start">
          <summary className="min-h-11 cursor-pointer text-center text-sm font-medium text-muted">{t('auth.demoTrip')}</summary>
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
        </details>

        <section className="mx-auto w-full max-w-md self-center py-2 lg:col-start-2 lg:row-start-1 lg:py-8">
          {renderForm()}
        </section>
      </main>
    </div>
  );

  function renderForm() {
    return (
      <>
          {!sent && <h2 className={`display mb-2 text-2xl ${embedded ? 'pe-10' : 'lg:text-4xl'}`}>{t(mode === 'signup' ? 'auth.signUp' : mode === 'forgot' ? 'auth.forgotPassword' : 'auth.passwordSignIn')}</h2>}
          {!sent && !embedded && (
            <p className="mb-5 hidden text-sm text-muted lg:block">{t("auth.welcomeSubtitle")}</p>
          )}
          {!sent && embedded && mode !== 'forgot' && <p className="mb-5 text-sm text-muted">{t('currency.authHint')}</p>}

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
                    resend === 'sending' ? <Skeleton /> : <RefreshCw size={14} />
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
                    changeMode(mode);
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
                dir="ltr"
                className="field h-11 text-start"
                placeholder={t("auth.emailPlaceholder")}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  resetMessages();
                }}
                aria-invalid={status === "error"}
              />

              {mode !== "forgot" && (
                <>
                  <label
                    htmlFor="auth-password"
                    className="mb-2 mt-4 block text-sm font-medium text-fg"
                  >
                    {t("auth.passwordLabel")}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={
                      mode === "signup" ? "new-password" : "current-password"
                    }
                    className="field h-11"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      resetMessages();
                    }}
                    aria-invalid={status === "error"}
                  />
                  {mode === "signup" && (
                    <p className="mt-1 text-xs text-subtle">
                      {t("auth.passwordHint")}
                    </p>
                  )}
                </>
              )}

              {mode === "signup" && (
                <>
                  <label
                    htmlFor="auth-confirm-password"
                    className="mb-2 mt-4 block text-sm font-medium text-fg"
                  >
                    {t("auth.confirmPasswordLabel")}
                  </label>
                  <input
                    id="auth-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    className="field h-11"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      resetMessages();
                    }}
                    aria-invalid={status === "error"}
                  />
                </>
              )}

              {mode === "signin" && (
                <button
                  type="button"
                  className={`mt-2 ${linkClass}`}
                  onClick={() => changeMode("forgot")}
                >
                  {t("auth.forgotPassword")}
                </button>
              )}

              {status === "error" && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {t(errorKey)}
                </p>
              )}

              <button
                type="submit"
                className="btn-primary mt-4 h-11 w-full"
                disabled={status === "sending"}
              >
                {mode === "signup" ? (
                  <UserPlus size={16} />
                ) : (
                  <LogIn size={16} className="rtl:-scale-x-100" />
                )}
                {mode === "signin" &&
                  (status === "sending"
                    ? t("auth.passwordSigningIn")
                    : t("auth.passwordSignIn"))}
                {mode === "signup" &&
                  (status === "sending"
                    ? t("auth.signingUp")
                    : t("auth.signUp"))}
                {mode === "forgot" &&
                  (status === "sending"
                    ? t("auth.sending")
                    : t("auth.forgotSubmit"))}
              </button>
            </form>
          )}

          {googleSignInEnabled && !sent && mode !== "forgot" && (
            <>
              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-line" />
                <span className="text-xs text-subtle">{t("auth.orDivider")}</span>
                <div className="h-px flex-1 bg-line" />
              </div>
              <button
                type="button"
                className="btn-soft h-11 w-full"
                onClick={handleGoogle}
                disabled={googleStatus === "sending"}
              >
                <GoogleIcon />
                {t("auth.continueWithGoogle")}
              </button>
              {googleStatus === "error" && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  {t("auth.error")}
                </p>
              )}
            </>
          )}

          {!sent && (
            <div className="mt-4 text-center">
              {mode === "signin" && (
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => changeMode("signup")}
                >
                  {t("auth.signUpToggle")}
                </button>
              )}
              {mode === "signup" && (
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => changeMode("signin")}
                >
                  {t("auth.signInToggle")}
                </button>
              )}
              {mode === "forgot" && (
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => changeMode("signin")}
                >
                  {t("auth.backToSignIn")}
                </button>
              )}
            </div>
          )}

          {!embedded && <div className="mt-2 border-t border-line pt-3 lg:mt-6 lg:pt-5">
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
          </div>}

          {!embedded && <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-subtle">
            <Lock size={12} className="shrink-0" />
            {t("auth.trustNote")}
          </p>}
      </>
    );
  }
}

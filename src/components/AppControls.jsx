import { useEffect, useRef, useState } from 'react'
import { Check, Globe, Laptop, Moon, Sun, User } from 'lucide-react'
import { LANGUAGES, setLanguage, useI18n } from '../lib/i18n.js'
import { THEMES, setTheme, useTheme } from '../lib/theme.js'
import { sessionEmail, useSession } from '../lib/auth.js'

const THEME_ICON = { light: Sun, dark: Moon, system: Laptop }

/**
 * Language and theme controls. Anchored to the inline-start of the header, so
 * they sit top-left in English and top-right in Hebrew — the mirrored position
 * a reader of each script expects.
 */
export default function AppControls() {
  const { t, lang } = useI18n()
  const { preference, theme } = useTheme()
  const { session } = useSession()
  const email = sessionEmail(session)

  const [open, setOpen] = useState(false)
  const [acctOpen, setAcctOpen] = useState(false)
  const boxRef = useRef(null)
  const acctRef = useRef(null)

  useEffect(() => {
    if (!open && !acctOpen) return undefined
    const onAway = (e) => {
      if (open && !boxRef.current?.contains(e.target)) setOpen(false)
      if (acctOpen && !acctRef.current?.contains(e.target)) setAcctOpen(false)
    }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      setAcctOpen(false)
    }
    document.addEventListener('mousedown', onAway)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onAway)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, acctOpen])

  const active = LANGUAGES.find((l) => l.code === lang)

  return (
    <div className="flex items-center gap-1.5">
      <div ref={boxRef} className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={t('lang.change')}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5
                     text-xs font-medium text-fg transition-colors hover:bg-raised lg:h-8
                     focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Globe size={14} className="text-muted" />
          <span className="hidden lg:inline">{active?.native}</span>
        </button>

        {open && (
          <ul
            role="listbox"
            aria-label={t('lang.label')}
            className="popover absolute top-full z-50 mt-1 min-w-36 overflow-hidden p-1 start-0"
          >
            {LANGUAGES.map((l) => (
              <li key={l.code} role="option" aria-selected={l.code === lang}>
                <button
                  type="button"
                  onClick={() => {
                    setLanguage(l.code)
                    setOpen(false)
                  }}
                  dir={l.dir}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-sm transition-colors ${
                    l.code === lang
                      ? 'bg-raised font-medium text-fg'
                      : 'text-muted hover:bg-raised hover:text-fg'
                  }`}
                >
                  {l.native}
                  {l.code === lang && <Check size={14} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        role="group"
        aria-label={t('theme.label')}
        className="flex items-center rounded-lg border border-line bg-surface p-0.5"
      >
        {THEMES.map((mode) => {
          const Icon = THEME_ICON[mode]
          const selected = preference === mode
          return (
            <button
              key={mode}
              type="button"
              onClick={() => setTheme(mode)}
              aria-pressed={selected}
              title={t(`theme.${mode}`)}
              aria-label={t(`theme.${mode}`)}
              className={`grid size-8 place-items-center rounded-md transition-colors lg:size-7
                focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  selected
                    ? 'bg-line text-fg'
                    : 'text-subtle hover:text-fg'
                }`}
            >
              <Icon size={14} />
            </button>
          )
        })}
        <span className="sr-only">
          {t('theme.switchTo', { mode: t(`theme.${theme}`) })}
        </span>
      </div>

      {/* Signed-in identity. Only shown when there's an account behind the
          session, so the sign-in screen and local-only mode stay uncluttered. */}
      {email && (
        <div ref={acctRef} className="relative">
          <button
            type="button"
            onClick={() => setAcctOpen((v) => !v)}
            aria-expanded={acctOpen}
            aria-haspopup="dialog"
            aria-label={t('account.viewAccount')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5
                       text-xs font-medium text-fg transition-colors hover:bg-raised lg:h-8
                       focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <User size={14} className="text-muted" />
            <span className="hidden max-w-[10rem] truncate lg:inline">{email}</span>
          </button>

          {acctOpen && (
            <div
              role="dialog"
              aria-label={t('account.label')}
              className="popover absolute top-full z-50 mt-1 min-w-48 max-w-64 p-3 end-0"
            >
              <p className="text-xs text-muted">{t('account.label')}</p>
              <p className="mt-0.5 break-all text-sm font-medium text-fg">{email}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

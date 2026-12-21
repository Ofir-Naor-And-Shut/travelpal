import { createContext, useContext, useEffect, useState } from 'react';
import { Info, LockKeyhole, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CURRENCIES, updateTrip } from '../lib/store.js';
import { useI18n } from '../lib/i18n.js';
import { hasSupabase } from '../lib/supabase.js';
import Sheet from './Sheet.jsx';

const CurrencyPrompt = createContext(null);

// Keep the sheet outside the header popover and collapsible expense rows so
// moving focus into the form can't dismiss it along with the trigger.
export function CurrencyAccess({ signedIn, form, children }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const reduced = useReducedMotion();
  const { t } = useI18n();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <CurrencyPrompt.Provider value={signedIn ? null : { setOpen, setNotice }}>
      {children}
      <AnimatePresence>
        {!signedIn && notice && !open && (
          <motion.div role="status" initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .18 }}
            className="pointer-events-none fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[1000] mx-auto flex w-fit max-w-sm items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-fg shadow-lg lg:bottom-6">
            <Info aria-hidden size={18} className="shrink-0 text-accent-ink" />
            <span>{t('currency.relabelled', { currency: notice })} {hasSupabase && t('currency.convertHint')}</span>
          </motion.div>
        )}
      </AnimatePresence>
      {!signedIn && open && (
        <Sheet label={t('currency.locked')} onClose={() => setOpen(false)}>
          {close => (
            <div className="overflow-y-auto overscroll-contain px-6 pt-6 pb-4 lg:px-8">
              <button type="button" className="icon-btn absolute end-3 top-3 size-11" aria-label={t('share.close')} onClick={close}>
                <X size={18} />
              </button>
              {form}
            </div>
          )}
        </Sheet>
      )}
    </CurrencyPrompt.Provider>
  );
}

export function TripCurrencySelect({ currency }) {
  const guest = useContext(CurrencyPrompt);
  const { t } = useI18n();
  function changeCurrency(event) {
    const next = event.target.value;
    updateTrip({ currency: next }, { convertCurrency: !guest });
    guest?.setNotice(next);
  }
  return (
    <select value={currency} onChange={changeCurrency} aria-label={t('header.currency')}
      className="cursor-pointer rounded border-none bg-transparent py-1 font-medium text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 lg:py-0">
      {CURRENCIES.map(({ code, symbol }) => (
        <option key={code} value={code} className="bg-surface text-fg">{code} {symbol}</option>
      ))}
    </select>
  );
}

export function CurrencyControl({ currency, children }) {
  const prompt = useContext(CurrencyPrompt);
  const { t } = useI18n();
  if (!prompt) return children;
  return (
    <button type="button" disabled={!hasSupabase} aria-haspopup="dialog"
      aria-label={`${currency} · ${t('currency.locked')}`} title={t('currency.locked')}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted transition-colors enabled:hover:bg-raised enabled:hover:text-accent-ink"
      onClick={() => { prompt.setNotice(null); prompt.setOpen(true); }}>
      {currency} <LockKeyhole aria-hidden size={13} />
    </button>
  );
}

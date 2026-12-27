import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { CURRENCIES, expenseCost, num, startConversion, useTrip } from '../lib/store.js';
import { formatMoney } from '../lib/money.js';
import { useI18n } from '../lib/i18n.js';
import { CurrencyControl } from './CurrencyAccess.jsx';
import { useEditorReadOnly } from './EditorAccess.js';

export default function ExpenseField({ item, onChange, className = '', action, autoFocus }) {
  const trip = useTrip();
  const { t } = useI18n();
  const id = useId();
  const reduced = useReducedMotion();
  const currency = item.currency || trip.currency;
  const foreign = currency !== trip.currency;
  const readOnly = useEditorReadOnly();

  return (
    <div className={`min-w-0 text-xs text-muted ${className}`}>
      <div className="mb-1 flex flex-wrap items-center gap-x-1.5">
        <label htmlFor={id}>{t('field.cost')}</label>
        <output htmlFor={id} className="tabular ms-auto font-semibold text-accent-ink">
          {foreign && <motion.bdi key={currency + trip.currency} dir="ltr"
            initial={reduced ? false : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .16 }}>
            ≈ {formatMoney(expenseCost(trip, item), trip.currency)}
          </motion.bdi>}
        </output>
        {action}
      </div>
      {readOnly ? <bdi className="tabular flex min-h-11 items-center text-fg" dir="ltr">
        {formatMoney(item.cost || 0, currency)}
      </bdi> : <div className="field flex items-stretch border-0 p-0 ring-1 ring-line ring-inset hover:ring-line-strong focus-within:ring-accent">
        <input id={id} type="number" inputMode="decimal" min="0" step="0.01" placeholder="0"
          className="tabular min-h-11 min-w-0 flex-1 rounded-s-lg bg-transparent px-2 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          autoFocus={autoFocus} value={item.cost || ''}
          onChange={e => onChange({ cost: num(e.target.value) })} />
        <div className="relative flex items-center text-accent-ink">
          <span className="absolute start-0 h-5 border-s border-line-strong" />
          <CurrencyControl currency={currency}>
          <select aria-label={t('field.currency')} value={currency}
            className="min-h-11 cursor-pointer appearance-none rounded-e-lg bg-transparent ps-2.5 pe-6 font-semibold transition-colors hover:bg-accent-soft"
            onChange={e => { onChange({ currency: e.target.value }); startConversion(); }}>
            {CURRENCIES.map(c => <option className="bg-surface text-fg" key={c.code} value={c.code}>{c.code}</option>)}
          </select>
          <ChevronDown aria-hidden size={13} className="pointer-events-none absolute end-2" />
          </CurrencyControl>
        </div>
      </div>}
    </div>
  );
}

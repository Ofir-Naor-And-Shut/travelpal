import Sheet from './Sheet.jsx';
import { useI18n } from '../lib/i18n.js';

export default function ConfirmSheet({ title, message, onConfirm, onClose }) {
  const { t } = useI18n();
  return <Sheet label={title} onClose={onClose}>
    {close => <div className="overflow-auto p-5">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-2 text-sm text-muted [overflow-wrap:anywhere]">{message}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost min-h-11" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn-primary min-h-11" onClick={() => { onClose(); onConfirm(); }}>{title}</button>
      </div>
    </div>}
  </Sheet>;
}

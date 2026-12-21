import { useState } from 'react';
import { FileDown, X } from 'lucide-react';
import { presets } from '../lib/tripSections.js';
import { useI18n } from '../lib/i18n.js';
import SectionPicker from './SectionPicker.jsx';
import Sheet from './Sheet.jsx';

export default function ExportModal({ trip, onClose }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(presets.full);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download(close) {
    setBusy(true);
    setFailed(false);
    try {
      const { exportTripPdf } = await import('../lib/exportPdf.js');
      await exportTripPdf(trip, selected);
      close();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <Sheet wide label={t('header.exportPdf')} onClose={onClose}>
      {close => <>
        <header className="flex items-center justify-between gap-4 bg-accent-soft px-5 py-4">
          <h2 className="display text-2xl">{t('header.exportPdf')}</h2>
          <button type="button" className="icon-btn" aria-label={t('share.close')} onClick={close}><X size={18} /></button>
        </header>
        <div className="min-h-0 overflow-y-auto p-5 lg:p-7">
          <fieldset disabled={busy}>
            <SectionPicker value={selected} onChange={setSelected} pdf />
          </fieldset>
          {failed && <p role="alert" className="mt-3 text-sm text-danger">{t('pdf.failed')}</p>}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-line p-4">
          <button type="button" onClick={close} className="btn-ghost" disabled={busy}>{t('agent.confirm.cancel')}</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => download(close)}>
            <FileDown size={17} /> {t(busy ? 'pdf.preparing' : 'pdf.download')}
          </button>
        </footer>
      </>}
    </Sheet>
  );
}

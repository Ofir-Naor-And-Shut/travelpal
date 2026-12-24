import { useRef, useState } from 'react';
import { UserRoundX } from 'lucide-react';
import { deleteOwnAccount, finishAccountDeletion } from '../lib/accountDeletion.js';
import { useI18n } from '../lib/i18n.js';
import { useOnline } from '../lib/network.js';
import Sheet from './Sheet.jsx';

export default function AccountDeletion({ user }) {
  const { t } = useI18n();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const title = t('accountDeletion.title');

  async function submit(event) {
    event.preventDefault();
    if (submitting.current || (!deleted && !online)) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    let confirmed = deleted;
    try {
      if (!confirmed) {
        await deleteOwnAccount(user.id);
        confirmed = true;
        setDeleted(true);
      }
      await finishAccountDeletion(user.id);
      setOpen(false);
    } catch {
      setError(confirmed ? 'accountDeletion.cleanupFailed' : 'accountDeletion.failed');
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  return <>
    <button type="button" className="btn-ghost min-h-11 !py-0 text-xs" aria-label={title} title={title}
      onClick={() => { setError(''); setOpen(true); }}>
      <UserRoundX size={15} aria-hidden="true" />
      <span className="hidden sm:inline">{title}</span>
    </button>
    {open && <Sheet label={title} onClose={() => setOpen(false)} blockDismiss={busy || deleted}>
      {close => <form className="overflow-auto p-5" onSubmit={submit}>
        <h2 className="text-lg font-semibold">{title}</h2>
        {user.email && <p className="mt-1 break-all text-sm text-muted"><bdi>{user.email}</bdi></p>}
        {!deleted && <p className="mt-3 text-sm text-muted">{t('accountDeletion.consequences')}</p>}
        {!online && !deleted && <p className="mt-3 text-sm text-muted" role="status">{t('accountDeletion.offline')}</p>}
        {error && <p role="alert" className="mt-3 text-sm text-danger">{t(error)}</p>}
        <p role="status" className="sr-only">{busy ? t('accountDeletion.busy') : ''}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {!deleted && <button type="button" className="btn-ghost min-h-11" autoFocus disabled={busy}
            onClick={close}>{t('common.cancel')}</button>}
          <button type="submit" className="btn-soft min-h-11 text-danger disabled:opacity-50" disabled={busy || (!deleted && !online)}>
            {busy ? t('accountDeletion.busy') : deleted ? t('accountDeletion.retryCleanup') : title}
          </button>
        </div>
      </form>}
    </Sheet>}
  </>;
}

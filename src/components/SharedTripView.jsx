import { useEffect, useState } from 'react';
import { fetchSharedTrip } from '../lib/sharing.js';
import { normalize } from '../lib/store.js';
import { useI18n } from '../lib/i18n.js';
import TripPresentation from './TripPresentation.jsx';
import Wordmark from './Wordmark.jsx';
import Skeleton from './Skeleton.jsx';

// A public link never opens the editor or writes to the viewer's trip store.
export default function SharedTripView({ token }) {
  const { t } = useI18n();
  const [state, setState] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchSharedTrip(token).then(data => {
      if (!cancelled) setState({ token, trip: data ? normalize(data) : null });
    }).catch(() => {
      if (!cancelled) setState({ token, error: true });
    });
    return () => { cancelled = true; };
  }, [token]);

  if (state?.token !== token) return (
    <div className="grid min-h-full place-content-center justify-items-center gap-4">
      <Wordmark /><Skeleton className="h-1 w-32" />
    </div>
  );
  if (!state.trip) return (
    <div className="grid min-h-full place-content-center justify-items-center gap-4 px-5 text-center">
      <Wordmark />
      <h1 className="text-3xl">{t(state.error ? 'shared.loadError' : 'shared.notFoundTitle')}</h1>
      {!state.error && <p className="max-w-sm text-muted">{t('shared.notFoundBody')}</p>}
      <a href="#" className="btn-soft">{t('shared.openApp', { app: t('app.name') })}</a>
    </div>
  );
  return <TripPresentation key={token} trip={state.trip} presentation={state.trip.presentation} />;
}

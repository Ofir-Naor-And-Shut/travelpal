import { createContext, useEffect, useMemo, useRef, useState } from 'react';
import { listAttachments, withAttachments } from './attachments.js';

export const AttachmentContext = createContext(null);
const empty = [];

export function useAttachments(trip, account, online) {
  const scope = account && `${account}:${trip.id}`;
  const [snapshot, setSnapshot] = useState(null);
  const revision = useRef(0);
  const activeScope = useRef(null);
  const current = scope && snapshot?.scope === scope ? snapshot : null;
  const rows = current?.rows ?? empty;
  const model = useMemo(() => withAttachments(trip, rows), [trip, rows]);

  useEffect(() => {
    if (!scope || !online) return;
    activeScope.current = scope;
    let active = true;
    async function refresh() {
      const ticket = ++revision.current;
      try {
        const rows = await listAttachments(trip.id);
        if (active && ticket === revision.current) setSnapshot({ scope, rows });
      } catch {
        if (active && ticket === revision.current) setSnapshot({ scope, failed: true });
      }
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      activeScope.current = null;
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [scope, trip.id, online]);

  function update(doc, remove = false) {
    // A focus-triggered fetch started before this mutation may return after it.
    if (scope !== activeScope.current || doc.trip_id !== trip.id || !current?.rows) return;
    revision.current++;
    setSnapshot(previous => {
      if (previous?.scope !== scope || !previous.rows) return previous;
      const rows = [...previous.rows];
      const index = rows.findIndex(row => row.id === doc.id);
      if (index >= 0) rows.splice(index, 1, ...(remove ? [] : [doc]));
      else if (!remove) rows.push(doc);
      return { scope, rows };
    });
  }
  return { model, account, ready: Boolean(current?.rows && online), failed: current?.failed, update };
}

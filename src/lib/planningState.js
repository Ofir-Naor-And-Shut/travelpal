import { getSession } from './auth.js';
import { supabase } from './supabase.js';

// Enable with the matching SQL migration, so an older backend stays usable.
export const planningEnabled = import.meta.env?.VITE_PLANNING_ENABLED === 'true';
const initial = { plan: 'legacy', capacity: 0, active_ids: [], replace_id: null,
  needs_selection: false, undo_until: null, switch_at: null, usage: null, loading: false, error: false };
let snapshot = initial;
let revision = 0;
let expiryTimer;
const listeners = new Set();

export function subscribePlanning(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const planningSnapshot = () => snapshot;

function publish(next) {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function resetPlanning(account) {
  revision++;
  clearTimeout(expiryTimer);
  publish(account && planningEnabled ? { ...initial, account, plan: 'free', loading: true } : initial);
}

export function canPlan(account, id) {
  if (!planningEnabled || !account) return true;
  return snapshot.account === account && !snapshot.loading && !snapshot.error && snapshot.active_ids.includes(id);
}

export async function refreshPlanning() {
  const account = getSession()?.user.id;
  if (!planningEnabled || !account || account !== snapshot.account) return;
  const ticket = ++revision;
  try {
    const [state, capacity, comparison] = await Promise.all([
      supabase.rpc('my_planning_state'), supabase.rpc('my_capacity_usage'), supabase.rpc('my_plan_comparison'),
    ]);
    if (ticket !== revision || getSession()?.user.id !== account) return;
    const data = state.data;
    if (state.error || !['free', 'plus'].includes(data?.plan) || !Array.isArray(data.active_ids)) {
      throw new Error('Planning state unavailable');
    }
    publish({ ...initial, ...data, account, usage: capacity.data, comparison: comparison.data });
    clearTimeout(expiryTimer);
    if (data.expires_at) {
      const delay = Date.parse(data.expires_at) - Date.now();
      expiryTimer = setTimeout(refreshPlanning, Math.min(Math.max(delay + 1000, 30000), 2147483647));
    }
  } catch {
    if (ticket === revision) publish({ ...initial, account, plan: 'free', error: true });
  }
}

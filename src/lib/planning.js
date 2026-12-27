import { useSyncExternalStore } from 'react';
import { getSession } from './auth.js';
import { supabase } from './supabase.js';
import {
  createTrip, createGuestTrip, getTripRegistry, makeNewTrip, preparePlanningChange,
  registerPlanningTrip, useCloudMode, useTripList,
} from './store.js';
import { planningSnapshot, refreshPlanning, subscribePlanning } from './planningState.js';

export { refreshPlanning };

export function usePlanning() {
  const state = useSyncExternalStore(subscribePlanning, planningSnapshot, planningSnapshot);
  const cloud = useCloudMode();
  const { trips } = useTripList();
  if (cloud) return state;
  return { ...state, plan: 'guest', capacity: 1, active_ids: trips.slice(0, 1).map(t => t.id),
    guestCanCreate: !trips.length || (trips.length === 1 && trips[0].example === true) };
}

let changing = false;
async function change(name, params, id, trip) {
  const session = getSession();
  if (changing || !session || planningSnapshot().account !== session.user.id) return { result: 'error' };
  changing = true;
  try {
    if (!await preparePlanningChange(session.user.id)) return { result: 'error' };
    const { data, error } = await supabase.rpc(name, params)
      .setHeader('Authorization', `Bearer ${session.access_token}`);
    if (getSession()?.user.id !== session.user.id) return { result: 'unavailable' };
    if (error) throw error;
    const result = name === 'undo_first_planning_trip'
      ? (data === true ? 'undone' : 'unavailable') : data?.[0]?.result;
    if (trip && result === 'active') registerPlanningTrip(trip);
    await refreshPlanning();
    if (getSession()?.user.id !== session.user.id) return { result: 'unavailable' };
    return { result: result ?? 'error', id };
  } catch {
    await refreshPlanning();
    return { result: 'error' };
  } finally {
    changing = false;
  }
}

export function activatePlanningTrip(id, replaceId = null) {
  return change('activate_planning_trip', { requested_trip: id, replace_trip: replaceId }, id);
}

export function undoPlanningTrip(id) {
  return change('undo_first_planning_trip', { expected_trip: id }, id);
}

export async function createPlanningTrip(partial, replaceId = null) {
  if (!getSession()) {
    const id = createGuestTrip(partial);
    return { result: id ? 'active' : 'selection_required', id };
  }
  if (planningSnapshot().plan === 'legacy') {
    const previous = getTripRegistry().activeId;
    const id = createTrip(partial);
    return { result: previous !== id ? 'active' : 'error', id };
  }
  const trip = makeNewTrip(partial);
  return change('create_planning_trip', { trip_data: trip, replace_trip: replaceId }, trip.id, trip);
}

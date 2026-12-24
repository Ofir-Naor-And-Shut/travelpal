import { getSession } from './auth.js';
import { clearAccountDownloads } from './offlineCache.js';
import { forgetAccountTripChanges } from './store.js';
import { supabase } from './supabase.js';

export async function deleteOwnAccount(userId) {
  if (!userId || getSession()?.user.id !== userId) throw new Error('Current account required');
  const { data, error } = await supabase.rpc('delete_my_account', { expected_user_id: userId });
  if (error || data !== true) throw error ?? new Error('Account deletion not confirmed');
}

export async function finishAccountDeletion(userId) {
  forgetAccountTripChanges(userId);
  await clearAccountDownloads(userId);
  if (getSession()?.user.id !== userId) return;
  // The account and refresh tokens are already gone. Use the SDK to clear the
  // local session and notify this tab and other tabs through the regular gate.
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error && getSession()?.user.id === userId) throw error;
}

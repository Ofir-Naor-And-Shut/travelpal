// A provider or gateway may also return HTTP 429. Only an explicit TravelPal
// daily limit should send a traveler to the plan comparison.
export async function isDailyLimit(error) {
  if (error?.context?.status !== 429) return false;
  try {
    return (await error.context.json())?.code === 'daily_limit';
  } catch {
    return false;
  }
}

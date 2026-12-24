// Use the caller's identity for both Auth and the atomic reservation. A missing
// migration or temporary database outage must not trigger billable requests.
export async function checkUsage(req, feature, headers, url, publishableKey) {
  const authorization = req.headers.get('Authorization');
  const reject = (status, code) => Response.json({ code }, { status, headers });
  if (!authorization) return reject(401, 'sign_in_required');
  const auth = { authorization, apikey: publishableKey };
  try {
    const user = await fetch(`${url}/auth/v1/user`, { headers: auth });
    if (!user.ok) return reject(user.status >= 500 ? 503 : 401, 'auth_unavailable');
    if (!(await user.json()).id) return reject(401, 'sign_in_required');
    const result = await fetch(`${url}/rest/v1/rpc/reserve_daily_usage`, {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ feature_name: feature }),
    });
    if (result.ok) {
      const allowed = await result.json();
      if (allowed === true) return null;
      if (allowed === false) return reject(429, 'daily_limit');
    }
  } catch {
    // Keep provider and database details out of the response.
  }
  return reject(503, 'usage_unavailable');
}

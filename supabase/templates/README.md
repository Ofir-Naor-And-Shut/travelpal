# TravelPal Auth email

These are transactional Supabase Auth templates for signup, password recovery
(including setting a first password), and invitations to people without a
TravelPal account. Every message includes English and Hebrew. The sender does
not need the recipient's app language, which may be unknown before sign-in.

Each action uses `{{ .ConfirmationURL }}` unchanged. Supabase verifies the
one-time link and redirects to the app with its usual session fragment; recovery
uses the fragment to show **Set your password**. The invite link signs in the
recipient, who then accepts or declines the trip in TravelPal. Existing account
holders get an in-app trip invitation without an Auth email. The templates do
not display a trip title, recipient or inviter address, or other user metadata
and do not load remote images or fonts. Local-only use has no mail dependency.

## Operator inputs and approval

See [TravelPal's domain and SMTP setup](../../DOMAIN_AND_SMTP.md) for the current
EU.org delegation, Cloudflare DNS and Resend setup.

Before hosted work, confirm the target Supabase project references, approved
staging return URL and canonical production HTTPS app URL, sender domain (or
subdomain) and DNS access, chosen transactional SMTP provider, and sender address
on that verified domain. Use `TravelPal` as the display name. The provider
supplies the SMTP host, port, username, password and required DNS records. The
operator enters the SMTP credentials directly in the Supabase dashboard; keep
them out of repository files, Vite variables, chat, logs and test evidence.
Confirm a project mail limit within provider capacity and collect disposable
mailboxes you control, including a non-project-team address and, if relevant to
your users, a mailbox behind an enterprise link scanner.

## Configure staging first

1. Confirm the selected project is **TravelPal-Staging**. Record its current
   Auth settings, template subjects/bodies and active mail provider for rollback
   without copying credentials. Verify the staging trip schema with pending
   member acceptance and the `send-trip-invite` Edge Function are deployed
   before the invite test. Function deployment is covered in
   [Operations §9.5](../../OPERATIONS.md#95-deploy-the-invite-edge-function).
2. Verify the sending domain at the SMTP provider. Apply the provider's DNS
   records for DKIM/SPF and configure aligned DMARC. Check the provider is
   out of any recipient-restricted sandbox. Turn off link and open tracking for
   Auth mail before sending: link rewriting can break one-time links. Use the
   provider's transaction stream and keep marketing mail separate.
3. In **Authentication → Email** (provider settings), enable email sign-in,
   allow email signups, and turn on **Confirm email**. Set minimum password
   length to **8**, matching the app. Under
   **Authentication → URL Configuration**, set the project's **Site URL** to
   its approved app base URL and explicitly allow that exact return URL. Pin
   `VITE_SITE_URL` on the client and the invite function's **`SITE_URL`** to the
   corresponding app return URL. With `npm run dev:staging`, the browser runs at
   `http://127.0.0.1:5187` and already requests that callback; allow that exact
   URL in staging and set the staging function's `SITE_URL` to it for this test.
   Open the link in a browser on the machine running the dev server. Restore
   temporary staging redirect settings after testing. Production should use
   only approved HTTPS return URLs, without localhost or wildcard previews.
4. In [Supabase SMTP Settings](https://supabase.com/dashboard/project/_/auth/smtp)
   enable custom SMTP and enter the sender name/address and the provider's host,
   port, username and password. Verify **Authentication → Rate Limits** and
   coordinate provider limits and alerts. Supabase's built-in sender is
   team-only and currently limited to about two emails per hour; it cannot
   prove public deliverability.
5. In [Supabase Email Templates](https://supabase.com/dashboard/project/_/auth/templates),
   paste each complete HTML file into its matching template's HTML body and
   use the corresponding subject from [`local-auth.toml`](local-auth.toml).
   Save and re-open each template to confirm the correct subject and body.

   | Dashboard template | HTML body | Subject key section |
   | --- | --- | --- |
   | Confirm signup | [`confirmation.html`](confirmation.html) | `auth.email.template.confirmation` |
   | Reset password | [`recovery.html`](recovery.html) | `auth.email.template.recovery` |
   | Invite user | [`invite.html`](invite.html) | `auth.email.template.invite` |

### Optional local preview

In a disposable, unlinked local Supabase CLI project, copy the three HTML
files into `supabase/templates/`. Merge [`local-auth.toml`](local-auth.toml) into
that project's `supabase/config.toml` (replace `enable_confirmations` under the
existing `[auth.email]` instead of adding a duplicate section). Set local Auth
`site_url` and `additional_redirect_urls` to match the local app origin, restart
the isolated local stack, and inspect its capture inbox (Mailpit). If connecting
the app to it, point the app to the local API and use the local publishable key
in the disposable checkout only. Local preview does not exercise hosted delivery.
The TOML fragment is for local use; use the dashboard steps for hosted projects.

## Verify delivery and app behavior

With hosted approval, record the starting fixture state and run these checks in
isolated browser profiles with disposable accounts and no real trips/documents.
Use the actual messages delivered to the disposable inboxes, not dashboard
previews. Check From, subject, SPF/DKIM/DMARC in received headers, both language
blocks including RTL, the CTA at phone width, and inbox placement. Check the
action URL is on the expected Supabase Auth host and returns to the expected app
origin. Never copy full action URLs, session fragments, or mailbox addresses
into evidence.

| Check | Expected outcome |
| --- | --- |
| New email + password signup | No session before confirmation. The delivered confirmation link signs the test user in at the correct app and shows the trip picker. Sign out and confirm password sign-in works. |
| Forgot password | Neutral check-inbox feedback; link shows **Set your password** before the trip picker. After saving, the new password works on fresh sign-in and the old one fails. |
| First-time password / repeated signup | From a disposable invited or older passwordless account, request recovery to set its first password. After any cooldown, also try signup again with an already confirmed test address: it shows the neutral inbox message and sends the recovery template. |
| Invite a new address from a real test trip | The owner sees a saved invitation. The delivered Auth link signs in the invitee and the trip is pending in the picker. Open **Accept** in the app before expecting edit access. On another fixture, decline and confirm the trip stays inaccessible. |
| Invite an existing account | The existing user sees a pending invitation in TravelPal; no new Auth invitation email is expected. |
| Used or expired link | In a fresh signed-out profile, reusing a consumed link or opening one that has expired must not create a new session. Confirm a fresh confirmation or recovery request (as appropriate) works after rate limits allow it. An invited account can use **Forgot your password?** to establish password sign-in if its invite link was consumed or expired. |
| Local use | A separate clean profile can still choose **Continue without an account** and use a local trip with no email. |

Links may be followed by inbox security scanners before the user clicks. A
real inbox test, including managed mailboxes if applicable, is required. If a
fresh link is already consumed, confirm provider tracking is off and compare
delivery and Auth event timing without recording tokens. If scanners still
consume links on a supported mail system, resolve this before rolling out to
that audience; a user-confirmed landing page or OTP would require a separate
app change. Keep email confirmation enabled during troubleshooting.

Even on failure, sign out test sessions and remove only the fixture trips,
memberships/invitations, accounts/identities/sessions, mailbox messages and test
browser profiles/local data. Delete fixture trips and their invitations before
the corresponding Auth accounts. Verify cleanup against the starting state.
Record environment, branch/commit, date, template checked, outcome and any
leftovers. Local rendering, staging delivery and production delivery are
separate evidence.

## Production and rollback

After staging passes and the owner approves, repeat the dashboard setup in the
production project with production URLs and credentials. Confirm the production
build and invite function target that same project and return URL. Run a small,
approved synthetic smoke test for all three messages before public signup. If a
template fails, restore the previous subject/body; if transport or redirects
fail, restore the last known working SMTP and redirect settings. Keep public
signup gated if only the built-in test sender is available or delivery is not
verified. Retest after rollback and clean up fixtures.

References: [Supabase Auth email templates](https://supabase.com/docs/guides/auth/auth-email-templates),
[custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp),
[redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

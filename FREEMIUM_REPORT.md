# TravelPal Freemium — Implementation Report

Updated: 2026-12-27  
Branch: `production-readiness`  
Latest integrated commit: `a528d33`

## Bottom line

TravelPal now has a complete local implementation of the Free/Plus subscription
model. It has **not** been deployed to staging or production, and there is no
payment checkout yet. The rules were designed so a Plus owner cannot lend a
Free collaborator extra editing rights by creating, archiving, restoring or
deleting extra trips.

## The three account types

| Capability | Guest | Free account | Plus account |
|---|---:|---:|---:|
| Trip editing slots | 1 local trip | 1 trip at a time | 100 trips |
| Switch editable trip | Sign in for more | Every 30 days | Anytime within capacity |
| First-choice undo | Not applicable | Once, within 15 minutes | Not needed |
| Collaborators on a trip you own | None | 1 | 10 |
| AI requests | None | 30/day | 100/day |
| Flight searches | None | 20/day | 100/day |
| Invitation emails | None | 10/day | 50/day |
| Cloud document storage | Device only | 100 MiB | 2 GiB |
| View-only links per owned trip | None | 10 | 50 |
| Viewing, maps, budget, offline trips, PDF export | Yes | Yes | Yes |

“Collaborators” excludes the owner. A Free owner can therefore have one other
editor; a Plus owner can have ten.

## How the trip rule works

- The limit follows the **person editing**, not the trip owner.
- Owned trips and trips shared with you use the same personal slots.
- Dates do not affect the allowance. Changing dates, archiving or restoring a
  trip you can still access does not reset the 30-day clock. Deleting the trip,
  leaving it, or losing access to it frees the slot immediately.
- Staying on the same trip does not restart the clock.
- The first Free activation can be undone once within 15 minutes. Undo only
  releases the slot; the trip, edits, files and membership remain.
- The next activation starts a fresh 30-day clock and receives no grace period.
- When Plus expires with more than 100 slots used, the user must choose which
  trips remain editable. Nothing is deleted.
- Viewing is unlimited. A trip without an active slot opens read-only, while
  viewing, maps, documents permitted by sharing, offline use, PDF export,
  personal document deletion and account controls remain available.

## Sharing and storage rules

- The **trip owner's plan** determines collaborator seats and view-link counts.
- Pending invitations reserve seats. Accepting an invitation consumes that
  reservation rather than using a second seat.
- Storage follows the **uploader**, including when a shared file is handed to
  the trip owner after the uploader leaves. Existing files are never deleted
  merely because a plan downgrades; new growth is restricted.
- Private files remain private by default. Shared files stay with the trip
  when a collaborator leaves, consistent with the existing Phase 7 rules.
- Individual attachments remain limited to 25 MiB.

## What was implemented

### Database and server

- Configurable Free and Plus plans, expiring entitlements and daily counters.
- Atomic daily reservations for AI, flight searches and invitation emails.
- Personal planning slots, rolling activation deadlines and the one-time undo.
- Atomic trip creation plus activation, so failed quota checks cannot leave
  an editable orphan trip.
- Server update policy requiring an active planning slot.
- Sharing-capacity triggers for collaborators and active links.
- Storage reservations based on file sizes and actual Storage metadata.
- Graceful downgrade state requiring an explicit trip selection.

### Application

- Central planning state refreshed on sign-in, reconnection and window focus.
- Trip picker showing editable/view-only status, switch date, countdown,
  confirmation, downgrade choice and undo.
- Atomic AI-draft creation through the same planning flow.
- Read-only editor controls while preserving viewing, options, sharing
  management, document privacy actions and exports.
- Contextual Free-limit explanations and a bilingual Free/Plus comparison.
- Upgrade prompts only for a confirmed Free daily limit; outages and Plus
  limits do not trigger an upsell.
- English and Hebrew interfaces.

## Verification

- 45 automated tests passed.
- Focused database suites passed for permissions, planning slots, capacity,
  usage allowances and scheduled cleanup.
- Browser suites passed individually for attachments/sharing, picker planning,
  read-only editing and plan limits in English and Hebrew.
- Production build passed. Lint reports one pre-existing unrelated warning.

## Deployment status

- **2026-12-28:** Freemium SQL and the metered Edge Functions are deployed to
  **TravelPal-Staging**. Hosted API checks with temporary accounts passed for
  planning slots, atomic creation, sharing capacity, per-uploader storage and
  daily AI reservation. Fixtures were removed. The matching staging launcher
  enables planning. Production is unchanged.
- Prices and checkout are undecided. The comparison currently says subscriptions
  are not available yet unless an approved HTTPS `VITE_PLUS_URL` is configured.
- Operator-assigned Plus entitlements can be used for private testing after
  the staging rollout; automatic billing remains future work.
- EU.org delegation, Resend verification and real email delivery remain pending.

## Next step

Use the staging Free tester to inspect the picker, then decide on production
rollout, pricing and billing separately.

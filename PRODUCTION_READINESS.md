# TravelPal production readiness

Branch: `production-readiness` (from `ui-polish`). Baseline: 2026-12-21.
This is the working record for “what next?”. The older `PRODUCTION_PLAN.md`
is background. Public release is pending. Track local, CI, staging and production
evidence separately. Do not mark a hosted check complete based on local tests.

## Resume here

0. **Claude Opus handoff (2026-12-27):** another model completed the Freemium
   integration after three subagents exhausted quota. Pause, inspect the latest
   commits/diff and rerun checks before editing. Their original worktrees may
   still exist; this branch contains the integrated versions. Do not revert them
   without evidence.

1. `TravelPal-Staging` (eu-west-1) initialized with owner approval on 2026-12-21
   using `supabase/schema.sql` at `52be20f`. Verified the staging client target,
   Auth settings response and empty-result share RPC with the saved public key.
   Run `npm run dev:staging` (port 5187). The approved three-account staging
   API exercise passed on 2026-12-21. Temporary preconfirmed accounts used normal
   password sign-in. Cleanup verified zero users, identities, sessions, trips,
   memberships, pending invites, links, attachment rows and Storage objects.
   Email delivery, browser flows and production were outside this run. Keep the regular
   CLI link separate; coordinate any future production rollout because older
   clients will not show pending invitations under the new policies.
2. Phase 7 deployed to staging only with approval on 2026-12-24. Both exit
   paths passed with synthetic accounts and actual PNGs: private rows and bytes
   removed, shared files retained with owner management, peer files intact,
   rejoining did not restore private files. Also confirmed trip deletion drained
   remaining attachment objects. Five-minute cron active, one successful scheduled
   run observed. Tests advanced only fixture queue timestamps and invoked the
   same dispatcher directly to verify HTTP 200 and Storage removal. Final counts
   zero for accounts, identities, sessions, trips, memberships, invitations, links,
   attachments, files, deletion queue and pending jobs. See OPERATIONS.md §6.4.
3. Integrated interrupted upload recovery, offline revalidation, self-service
   account deletion, and bilingual Auth email templates on `production-readiness`.
   Local combined verification: 39 automated tests, 10 browser tests, build and lint.
   Staging rollout approved and applied on 2026-12-24 at `5482e02`. Cleanup
   worker v2 and the five-minute schedule are active. Hosted API checks verified
   private recovery, expiry of empty uploads, retryable account deletion,
   deletion from both Storage buckets and byte-for-byte retention of a shared
   file on a surviving trip. Used the scheduler's dispatcher on synthetic
   fixtures; final counts for users, sessions, trips, files and queued work
   returned to zero. The matching local staging client targets this project.
4. Hosted browser reconnection verified on 2026-12-24: an editor downloaded
   their own trip and a shared trip, then previewed a private attachment. The
   owner removed the editor while the browser was offline. Reconnection closed
   the shared trip and preview and removed their IndexedDB entries, while the
   editor's own downloaded trip stayed available. Clean staging counts verified
   after testing, including Auth sessions and the deletion queue.
5. Authentication/deployment checks on 2026-12-24: staging's public Auth settings
   report email enabled, confirmation required, signups allowed and Google disabled.
   Google is now opt-in for release builds and hidden in the staging launcher.
   The existing Vercel origin redirected HTTP to HTTPS and returned HSTS. Added
   `vercel.json` with framing, MIME, referrer and browser capability headers.
   Approved protected Vercel Preview of `f46b00d` deployed on 2026-12-24
   (`dpl_HinUQq9YUxMviTMp8EgKKf3QnLUv`). Built locally with only staging Supabase
   settings and no production environment files. Verified the four headers on
   both HTML and JavaScript with an authenticated browser, plus the staging URL
   in the served bundle. The same build and headers served locally passed real
   default map tiles, PDF download, and an anonymous staging share link; synthetic
   staging fixtures were removed. The production alias was not updated. Optional
   Google Maps and hosted Auth email callbacks were not tested. Choose the canonical
   app URL, match Supabase and invite return URLs, and evaluate a report-only CSP
   against enabled services.
   Resend is selected;
   EU.org delegation is awaiting manual approval. See [domain and SMTP setup](DOMAIN_AND_SMTP.md).
   No production deployment or legacy document
   migration approved.
6. Freemium deployed to staging on 2026-12-28: usage, planning and capacity SQL
   applied; `agent-chat`, `flight-lookup` and `send-trip-invite` redeployed.
   Temporary-account API checks passed for planning slots, atomic creation,
   collaborator/link capacity, per-uploader storage and daily AI reservation.
   The matching staging launcher enables planning. The requested Free tester
   (`free-tester@example.com`) remains the only account; test fixtures were
   removed. Production deployment still needs separate approval.

## Product decisions

- **2026-12-27 — approved for implementation.** Guests get one local trip,
  no AI or collaboration. Preserve existing saves. Free / Plus storage: 100 MiB /
  2 GiB, and 10 / 50 active viewing links per owned trip. Publish the branch to
  GitHub; automatic Vercel builds on this branch are disabled because Preview
  inherits Production environment variables. Use isolated staging-only previews.
- **2026-12-24 — Free limit messaging.** Every Free-only restriction should
  name the plan, explain the allowance or wait, show what Plus adds and offer
  an upgrade path. Do not upsell outages, access denials or Plus limits. AI,
  flight and invite email limits use `PlanLimit` now. Apply the same pattern
  when building planning-slot, collaborator and storage enforcement. Checkout
  is not live; until then the comparison explains that subscriptions are pending.
  The comparison previews the eight plan differences and describes what both
  plans include. For an isolated interactive
  preview run `node e2e/plan-limits.mjs --preview` and close the window to exit.
- **2026-12-24 — Option C grace period for Option D.** A Free account may
  explicitly undo its first planning activation once, before 15 minutes elapse
  on the server. This releases only its slot; edits, files and membership stay.
  The next choice starts a fresh 30-day clock without another grace period.
  No automatic replacement or emergency reset. The reservation functions are
  local only; integrate the picker, countdown and write rules before rollout.

- **2026-12-24 — freemium, Option D.** Each Free account can edit one trip at a
  time (owned or shared) and can activate a different trip once every rolling
  30 days. Staying on the same trip costs nothing and never extends the timer.
  Once eligible, switching makes the previous trip read-only for that person.
  Plus accounts can edit 100 trips with no cooldown. Viewing is unlimited.
  The owner's plan sets collaborator seats (1 / 10, owner excluded); it never
  grants extra planning slots. AI provider requests are personal (30 / 100 daily).
- Invitations, viewing, automatic demo creation, date changes, archiving and
  restoration cannot start or reset someone else's clock. Access still requires
  ownership or current accepted membership. If the reserved trip is deleted or
  access is lost, that slot is free immediately; switching away from a trip you
  can still access keeps the 30-day rule. Show the switch date before confirmation.
  Keep personal file privacy, deletion and export available independently of
  planning limits. Pricing, billing and staging rollout are separate decisions.
- **2026-12-24 — v1 has no My Documents feature.** When an accepted editor
  leaves or is removed, their shared files stay shared under the trip owner's
  control. Remove their private attachments for that trip only. No transfer of
  private files, no personal vault, no restoration on rejoining. Confirm before
  leaving/removing, and explain retention at sharing time.
- **Always clean up** test accounts, trips, files and other fixtures even on failure.
  Verify against the starting state. No permanent staging users or real documents.
- New signed-in documents are **private to the uploader by default**. Only explicit sharing
  makes them available to accepted editors. Existing uploads: no migration approved.
  Existing files and trip covers retain legacy behavior. Apply the matching
  schema before any client rollout; uploads are disabled if it is unavailable.
- **Keep offline copies per account** across sign-out; offer an explicit clear
  action for shared devices. Preserve local-only trips and unsynced work. Older
  unscoped trip downloads stay untouched and are not displayed: download again
  while online before travel. Account separation in the app is not device encryption.
- Ask before changing hosted infrastructure, spending money, publishing, or
  migrating/deleting user data. Never request private keys or passwords.

## Access contract

| Role | Trip | Collaboration | Files |
| --- | --- | --- | --- |
| Owner | Read, edit, delete | Manage invitations and links | Own private and explicitly shared |
| Accepted editor | Read and edit; no trip deletion | Leave | Own private and explicitly shared |
| Pending invitee | ID, title and dates only | Accept or decline own invitation | None |
| Link visitor | Read only the chosen presentation, no private labels or file metadata | None | None |
| Unrelated account | None without an active shared link | None | None |
| Administrator | Existing schema permits trip read/edit/delete | Review assignments and require MFA | No implicit file access |

## Phase 1 — required before public launch

| ID | Requirement | Evidence / remaining work |
| --- | --- | --- |
| P0-01 | Database and Storage policies | Staging: RLS enabled on all five app tables and storage.objects, 14 app and 7 Storage policies. Both buckets private, 25 MiB limit. Staging role checks below; production verification pending. |
| P0-02 | Permission matrix | Local `test/permissions.test.js` plus staging: owner creation, pending preview, editor acceptance and editing, owner-only deletion and link listing, unrelated account isolation and membership removal passed. Admin role not tested. |
| P0-03 | Selective sharing | Staging: anonymous destination, flight, budget and legacy presentations passed, including hidden notes/labels, section-specific fields and revocation of each link. |
| P0-04 | Document privacy | Staging API verified sharing, departure, cleanup and interrupted uploads. Local capacity enforcement now reserves actual storage per uploader and preserves downgraded files. Hosted capacity rollout pending. |
| P0-05 | Offline isolation | Hosted staging browser verified reconnect closes a revoked open trip and removes its snapshot/preview. Planning state is refreshed on reconnect/focus only when enabled; legacy mode preserves prior behavior. Still-authorized pending edits retry within the same tab. |
| P0-06 | Email and recovery | Bilingual templates rendered locally. [EU.org and Cloudflare setup](DOMAIN_AND_SMTP.md) documented; pending delegation, Resend verification, Supabase SMTP and real delivery tests. |
| P0-07 | Authentication | Staging Auth reports email confirmation required. Google hidden in staging and opt-in for release builds; English and Hebrew sign-in screens verified locally. Confirm hosted callback/allowlist, password length, admin MFA and email delivery. |
| P0-08 | Credentials | Server-only names and rotation procedure documented in OPERATIONS.md §7. Verify production values/restrictions in dashboards; never share values. |
| P0-09 | Quotas | Local integrated planning, collaborator/link/storage capacity, daily AI/flight/invite counters and read-only editor tested. Staging rollout and provider-wide budgets/alerts remain. See OPERATIONS.md §10. |
| P0-10 | Privacy and deletion | Staging API verified self-service deletion, retry, retained shared files and Storage cleanup. Browser cleanup verified locally with simulated APIs. Retention/privacy terms and complete export remain. |
| P0-11 | Hosting | Existing Vercel URL has HTTPS redirect and HSTS. Baseline headers verified on protected staging-only Vercel Preview HTML and JavaScript. Production release, canonical URL, Auth redirects and CSP evaluation remain. |
| P0-12 | Recovery | Separate database and file backups, document and exercise a synthetic restore. |
| P0-13 | GitHub | Branch published. [GitHub checks](https://github.com/Ofir-Naor-And-Shut/travelpal/actions/runs/50807880244) passed for `52be20f`. Confirm security updates and required checks. |
| P0-14 | AI and third parties | Local regression test verifies AI context excludes notes, addresses, costs and document filenames. Provider-data disclosure and dashboard budget/approval checks remain. |

Local checks: `npm test`, `npm run lint`, `npm run build`, `npm run test:attachments`
(isolated Chrome contexts, simulated APIs, English and Hebrew). Focused SQL check:
`node --test test/permissions.test.js`. No hosted database connection required.

## Phase 2 — soon

Separate staging and development (bring staging forward for Phase 1 verification),
privacy-safe error monitoring, offline management, finer file visibility, link
expiry and access overview, sync conflict handling, current architecture docs,
incident response, browser regression tests, admin governance and restore drills.

## Phase 3 — future

Optional user MFA, passkeys, device sessions, login notifications,
sharing history, advanced offline controls, automated retention, admin tools,
independent assessment and formal compliance planning.

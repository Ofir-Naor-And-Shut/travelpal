# TravelPal domain and email setup

## Current status — 2026-12-24

- Requested domain: `travelpal.int.eu.org`, under [EU.org’s international zone](https://nic.eu.org/opendomains.html).
- DNS host: Cloudflare Free, with `brett.ns.cloudflare.com` and `karsyn.ns.cloudflare.com` assigned to the zone.
- EU.org’s IPv4, IPv6, SOA and NS checks all passed. The request was saved for manual validation. Public delegation was not yet visible when submitted.
- Email provider selected: Resend. Planned sending domain: `mail.travelpal.int.eu.org`. Resend verification and Supabase SMTP configuration are pending.

## What we set up

1. Create a contact in the [EU.org registry](https://nic.eu.org/arf/en/contact/create/), read its [policy](https://nic.eu.org/policy.html), and confirm the email. The form warns that Gmail blocks its verification messages. Use the private contact option if appropriate.
2. In [Cloudflare](https://dash.cloudflare.com/), onboard `travelpal.int.eu.org` on the **Free** plan as a DNS zone. The **Overview** page lists the two assigned nameservers below the registrar instructions. Adding the zone does not register it with EU.org.
3. In the [EU.org registry](https://nic.eu.org/arf/), submit a **New Domain** request for `travelpal.int.eu.org` with those two Cloudflare hostnames. Leave their IP fields blank; the nameservers are outside the requested zone. They're entered on the EU.org form, not added as DNS records in Cloudflare.
4. Wait for EU.org's approval email. Its [registration guide](https://nic.eu.org/register.html) says human validation can take a few days; it gives no guaranteed turnaround. Cloudflare’s waiting message is expected until EU.org publishes the delegation.

## Verify after approval

In PowerShell:

```powershell
Resolve-DnsName travelpal.int.eu.org -Type NS -Server 1.1.1.1
Resolve-DnsName travelpal.int.eu.org -Type NS -Server 8.8.8.8
```

Expect both assigned nameservers in public DNS and the Cloudflare zone to show **Active**. Querying the assigned servers directly before approval can confirm their setup, but does not confirm public delegation. No website hosting is needed to verify the sending domain.

## Connect Resend to staging

1. In [Resend Domains](https://resend.com/domains), add `mail.travelpal.int.eu.org`. Whether Resend accepts this delegation is unverified. If it rejects the domain, record the error and reassess before changing Supabase.
2. Copy the exact DNS records Resend supplies into the Cloudflare zone. Check the names and values carefully, including whether the dashboard expects a relative name. Wait for Resend to show **Verified** and turn off click/open tracking for auth email.
3. Follow the [Supabase Auth email runbook](supabase/templates/README.md) to configure and test staging SMTP. Proposed sender: `TravelPal <no-reply@mail.travelpal.int.eu.org>`. Use the host and port shown by Resend. Enter credentials only in the Supabase dashboard; do not put them in Git, chat, logs, or Vite environment variables.
4. Test signup confirmation, password recovery, and new-account invitations with temporary staging accounts and inboxes. Verify fixture cleanup even after failures. Production requires separate approval and verification.

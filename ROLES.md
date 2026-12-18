# Who can do what in Zinq Mail

Plain-language rules. The code that enforces them is `src/lib/roles.ts`; the tests are `tests/roles.test.ts`.

## The roles

| Role | Who | How they get it |
|---|---|---|
| **Superadmin** (platform owner) | Project owner | Email listed in `ZINQ_SUPERADMIN_EMAILS` on the server. Needs 2FA in production. |
| **Platform staff** | Helpers the owner adds later (support, billing, trust & safety, ops) | Added by the superadmin on /superadmin. Each gets only the parts they need. |
| **Organization owner** | The person who created a business organization | Signs up for a business plan, or creates an organization from a free/personal account. |
| **Organization admin** | People the owner trusts to run the mailboxes | Made admin by an owner. |
| **Organization member** | Everyone else in a business | Mailbox created by an owner or admin. |
| **Free user** | One address on zinqmail.app or zinq.im | Free sign-up. Lives in the shared Zinq Free space, always as a plain member. |
| **Personal user ($2/mo)** | A free user who upgraded | Both free addresses in one inbox, 10 GB, 5 extra aliases, 20 throwaway addresses, tagged addresses, a booking page, no footer, IMAP/SMTP, 25 MB attachments, priority support. Still no admin powers. |

## What each role can do

| Action | Superadmin | Staff | Owner | Admin | Member | Free / Personal |
|---|---|---|---|---|---|---|
| Read and send own mail, change own settings, 2FA | yes | yes | yes | yes | yes | yes |
| Add own aliases | yes | – | yes | yes | ask admin | reserved name only (Personal: ~5) |
| Ask for an extra address (Settings > Addresses), approved in Admin > Shared addresses | – | – | – | – | yes | no |
| Throwaway addresses that can be switched off (Settings > Addresses), up to 20 | yes | yes | yes | yes | yes | Personal only, never Free |
| Tagged addresses (name+word@) | yes | yes | yes | yes | yes | Personal only, never Free |
| Booking page: a public link to pick a free time (Calendar) | yes | yes | yes | yes | yes | Personal only, never Free |
| Tasks, and muting a conversation | yes | yes | yes | yes | yes | yes |
| Set password rules for the organisation (Admin > Security) | – | – | yes | yes | no | no |
| Keep private team notes on an organisation (/superadmin) | yes | yes (author or owner can remove) | no | no | no | no |
| Create / suspend / delete **members** | – | – | yes | yes | no | no |
| Make someone **admin**, or remove admin | – | – | yes | no | no | no |
| Make someone **owner**, or change/delete an owner | – | – | yes | no | no | no |
| Add / remove / verify **domains** | – | – | yes | yes | no | no (create an org first) |
| See and change **billing** (plan, card, cancel) | – | billing staff | yes | view only | no | own personal plan |
| Organization settings, SSO, retention, compliance | – | – | yes | yes | no | no |
| See all organizations, suspend an organization | yes | some staff | no | no | no | no |
| Handle abuse reports, block IPs | yes | trust & safety / ops | no | no | no | no |
| Add / remove platform staff | yes | no | no | no | no | no |
| Read anyone's mail | **never** (not even superadmin) | never | never | never | never | never |
| Legal-hold export of one mailbox (Enterprise) | no | no | yes, with a written reason; audited and shown in that person's security log | no | no | no |

Safety rules the code always keeps:
- An organization always has at least one owner: the last owner can't be demoted, suspended or deleted.
- Nobody can change their own role, suspend or delete themselves.
- An admin can't touch an owner or another admin's role.
- Nobody in the shared Zinq Free space is ever treated as an admin, whatever their row says, so a free user can never see or manage other free users.
- Every query stays inside the caller's own organization (see AGENTS.md rule 3).

## Superadmin duties

1. Keep 2FA on for your account; /superadmin refuses without it.
2. Watch /superadmin: new organizations, abuse reports, blocked IPs, failed jobs.
3. Suspend an organization that sends spam or doesn't pay (billing does this automatically when access ends).
4. Add staff only with the smallest role they need; remove them when they leave.
5. Answer support questions about accounts, but never read customer mail. You can reset nothing inside a customer's mailbox; their owner/admin does that.
6. Approve every deploy.

## Free or personal user → own organization

A free or personal user can click **Create organization**:
1. A new organization is made with them as **owner**, on a 14-day trial of the business plan they choose.
2. Their mailbox moves into it untouched: same address (e.g. `name@zinqmail.app`), same mail, same password, and the held name on the other free domain stays theirs.
3. They add their own domain. Zinq adds it to Mailgun through the API, and shows the DNS records to put wherever their DNS is hosted (one-click for Cloudflare users).
4. They can then create mailboxes for their team on that domain.

## Domains, Mailgun and DNS

Mailgun's API adds the domain and **gives us** the DNS records it needs (SPF, DKIM, tracking). It can't write them into the customer's DNS: only whoever hosts the DNS (GoDaddy, Namecheap, Cloudflare…) can. So Zinq shows the records to copy, and for customers whose DNS is at Cloudflare there is an optional button that writes them automatically with the customer's own Cloudflare token. Nothing about Cloudflare is needed for Zinq itself.

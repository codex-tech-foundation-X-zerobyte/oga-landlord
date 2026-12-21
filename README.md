# Oga Landlord

> Picking this up in a new session? Read **CONTINUE.md** first: it has the decisions, the current state and the exact next steps.

React + TypeScript + Vite front end, Supabase database and auth.

## Run locally
1. `npm install`
2. `cp .env.example .env` and fill in your Supabase URL and anon key
3. `npm run dev`

## Set up Supabase
1. `supabase link --project-ref YOUR-PROJECT-REF`
2. `supabase db push` (applies every migration, 0001 to 0033 (plus `supabase/seed/agreement_draft.sql`, run by hand))
3. **Authentication > URL Configuration:** set the Site URL to your live address and add `https://your-domain.com/login`, `https://your-domain.com/reset` and the `http://localhost:5173` versions of both as redirect URLs.
4. **Authentication > Providers > Email:** keep "Confirm email" on.
5. **Authentication > Emails > SMTP Settings: set up your own email service** (Resend, Brevo, Mailgun, Zoho and similar). Supabase's built-in sender is for testing only. It is limited to a few emails an hour and, on many projects, only delivers to your own team's addresses, which is the usual reason a new user "never gets the confirmation email". Verify your sending domain (SPF and DKIM) so messages do not land in spam.
6. Authentication > Sign In / Providers: "Allow new users to sign up" must be **on** so landlords can create their own accounts.

The public waitlist was removed on 18 November 2026: the site now sends visitors to Sign up and Log in. The `waitlist` table (migration 0001) and the `/admin` page that lists those earlier sign-ups are kept so you can still contact them or export the list. If you ever deployed the old edge function, remove it with `supabase functions delete join-waitlist`.

## Security notes
- Row-level security decides what every person can see or change; the browser's anon key is public by design. Never put the service role key in any `VITE_` variable or commit `.env`.
- Production builds include a strict CSP (scripts and styles from the site itself only, network calls only to your Supabase project). Also set these headers at your host: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and HSTS.
- Phone numbers and tenant details are personal data under NDPA: keep the privacy notice current and delete a person's data on request.

## Design
- The landing page (`src/styles.css`, `src/components/`) and the app (`src/app/app.css`) share one look: deep green, gold and terracotta on warm cream, Instrument Serif headings, inline line icons (`src/components/Icons.tsx`), initials avatars and SVG progress bars (`src/app/ui.tsx`).
- Inline `style` attributes are blocked by the CSP: use classes (progress bars are SVG for this reason).
- **See it without a Supabase project:** `python3 scripts/design-preview/appshots.py <prefix> /app,/app/money 1280 390` builds the app against a mocked backend with sample Nigerian data and saves screenshots (see the file's header for options).

## Admin page (`/admin`)
1. Run `supabase db push` to apply migration `0002` (admins table, `is_admin()` and admin-only policies).
2. In Supabase > Authentication: keep MFA (TOTP) enabled, and leave "Allow new users to sign up" **on** so landlords can create accounts. Admin rights come only from the `admins` table (step 4), so a new sign-up can never become an admin.
3. Authentication > Users > Add user: your email and a strong, unique password (auto-confirm).
4. In the SQL editor: `insert into public.admins (user_id) select id from auth.users where email = 'YOU@EXAMPLE.COM';`
5. Open `/admin`, sign in, and **set up two-step sign-in straight away**. Until you do, the password alone is the only protection.
6. Your host must serve `index.html` for `/admin` and every `/admin/<section>` address (single-page-app fallback). The Vite dev server already does.

What the page does — a console of 17 sections in three groups, with a sidebar, deep links (`/admin/<section>`) and a ⌘K command palette:
- **Control room:** Overview (live counts, sign-ups and rent charts, plans in use, CSV snapshot), Analytics (sign-ups, rent recorded, plans in use, top landlords), Landlords (counts, searchable list with each landlord's plan, status, units and agents, and Change plan), Properties (properties, units, leases, charges and payments — read-only), Tenants (name, phone and lease only), Plans (price, limits, tenant portal, media space, on sale), Revenue (plan payments from Paystack, kept separate from rent landlords recorded), Health center (subscriptions, billing, data checks, capacity, customers, security in one scan), Monitoring (live probes of Supabase and the three Paystack functions).
- **Governance:** Agreements (templates per state — see below), Maintenance (repair requests, read-only), Activity (a permanent, filterable record of everything changed from this page, with who did it), Feedback (landlord feedback: answer it and change its status), Admins (who can run the platform: grant or remove), Waitlist (the earlier sign-ups).
- **Account:** Profile (your admin identity and two-step status), Settings (start page, appearance, password, connection check).
- **Plans:** set each plan's price, unit and agent limits, the tenant portal, media limit and whether it is on sale. The price is read from here when a landlord pays — there is nothing to create in Paystack first, and a new price applies to new payments only (landlords who already paid keep the month they paid for). Lowering a limit never cuts anyone off: it only stops new units and connections.
- **Agreements:** for each state, edit the draft, preview it, and publish it once a lawyer has reviewed it (you enter the lawyer's name). Publishing is refused while any `[LAWYER ...]` note is left or a detail name is unknown. A published template can never be edited: start a new version, or withdraw it.
- **Landlords:** tenant records and payments are never shown in full here — the Properties and Tenants sections show a tenant's name, phone and lease, and payments only as landlord-level amounts (property, amount, method, date). Tenant payment detail and portal internals are never shown.

How it is protected:
- Access is decided in the database. `is_admin()` is true only for listed admins who passed two-step verification (`aal2`), so a stolen password alone shows nothing.
- Admins can never read `ip_hash`. Only `contacted_at` can be changed, and delete is for removal requests.
- Sessions live in `sessionStorage` (end when the tab closes) and sign out after 15 minutes idle.
- CSV export neutralises spreadsheet formulas. The page is marked `noindex`.

## Dependencies
`.npmrc` disables install scripts and pins exact versions. Run `npm audit` before each release (currently 0 findings).

## Core schema (migration `0003`)
Tables: profiles, plans, subscriptions, properties, units, tenants, leases, charges, payments, maintenance_requests,
reminders, agent_assignments, agent_invites, tenant_invites, agreement_templates, plus the `lease_balances` view.

Who can do what:
- **Landlord** owns everything under their account. When a subscription lapses, their data stays readable but nothing new can be added.
- **Agent** signs up themselves. They see nothing until a landlord sends an invite code (`create_agent_invite`); the agent redeems it (`accept_agent_invite`). The landlord chooses the properties and three permissions (record payments, manage tenants, edit rent) and can revoke at any time.
- **Tenant** never signs up. The landlord (or a permitted agent) creates an invite (`create_tenant_invite`); your server-side function creates the tenant's login with `app_metadata.role = 'tenant'` and then calls `app.accept_tenant_invite(code, user_id)`. Tenants can read only their own lease, charges, payments and property, and can file maintenance requests.
- **Admin** can read profiles, properties, subscriptions, tenant names/phones/leases and landlord-level payment amounts for support, never tenant payment detail or portal internals, and only after two-step sign-in. Admins are managed from Admin → Admins (grant by email, remove); the last admin cannot be removed.

Built-in safety:
- Payments cannot be edited or deleted, only voided with a reason. Receipt numbers are assigned by the database per landlord, and `recorded_by` is stamped by the database.
- Composite foreign keys stop a record being attached to another landlord's property, unit, tenant or lease.
- Invite codes are random, expire after 7 days, work once, and only their hash is stored.
- Plan limits (units, agents, tenant portal) are enforced in the database and read from the `plans` table.
- Agreement templates are visible only after `lawyer_reviewed_at` is set.
- Money is stored in kobo.

**Placeholders to replace:** the unit and agent limits in the `plans` rows are guesses (`beta` 50 units and 5 agents, `starter` 10 and 1, `growth` 30 and 5, `portfolio` 100 and 20). Update them once you decide each plan's limits.

**Sign-ups are now open by design:** the landing page sends visitors to Sign up, so "Allow new users to sign up" must be **on** in Supabase. Admin access is unaffected because it depends on the `admins` table and two-step sign-in.

## The app (`/login`, `/signup`, `/app`)
Landing page at `/`, the signed-in app under `/app`, the admin page at `/admin`. Each part loads only where it is used.

Built so far: sign up, log in, forgot and reset password, role-based navigation, your account page with Connect ID; for landlords: Home dashboard, properties and units, payment instructions per property, people (add tenant with lease, tenant page, spreadsheet import), money (payments, receipts as WhatsApp text and PDF, voiding, reminders), agents, available units, blocking and inviting tenants to the portal; for agents: the same screens limited to what each landlord shares, plus invitations and requests. tenants: join with an invite code, then see their own rent, what is waiting, how to pay, receipts (with PDF) and their landlord's contact. repair requests: tenants report a problem and follow its status, landlords and agents see them on Home and in More, move them along and reply on WhatsApp. tenancy agreements: a lease's page has a **Tenancy agreement** button that fills the lawyer-reviewed template for the property's state (names, rent in figures and words, dates, caution fee) into a multi-page PDF with signature and witness lines; it says "not available for this state yet" until a template has been reviewed. billing: landlords pick a monthly plan on **Plan and billing** and pay on Paystack's own page; plans, limits and cancellation follow Paystack's signed messages. Admin: a full console (Overview, Analytics, Landlords, Properties, Tenants, Plans, Revenue, Health center, Monitoring, Agreements, Maintenance, Activity, Feedback, Admins, Waitlist, Profile, Settings) mirroring the Zerøbyte admin. Still to build: the real agreement wording per state (a lawyer's job), and a first-run checklist.

Supabase settings for the app (Authentication):
1. **Email confirmation: on.** Sign-up sends a confirm link.
2. **Password rules:** minimum length 10, and require letters and digits (the app enforces this too).
3. **URL configuration:** set the Site URL to your domain, and add `https://YOUR-DOMAIN/login` and `https://YOUR-DOMAIN/reset` (plus the `localhost` versions) to the allowed redirect URLs.
4. **Sign-ups:** "Allow new users to sign up" must be **on**, otherwise the sign-up page says sign-ups are closed. Also set up your own SMTP email service (see Set up Supabase): without it, confirmation and reset emails may never arrive.
5. Your host must serve `index.html` for every path (single-page-app fallback), not only `/admin`.

Security notes: users can only choose landlord or agent when signing up (tenants are created by invite, on the server). Reset emails give the same message whether or not the address exists. Everything shown or changed is limited by the database rules, so the screens cannot expose more than a person is allowed to see.

## Connecting landlords and agents (migration `0004`)
Every landlord and agent has a permanent **Connect ID** (for example `OGA-L-7K4M2X9Q` or `OGA-A-3RD8WN5H`). It is random, avoids look-alike characters, and only lets someone **ask**. Nothing is shared until the other person approves.

- **Agent enters a landlord's ID**, or **a landlord enters an agent's ID**. The sender first sees a masked name (for example "Chinedu O.") and confirms it is the right person. The other side sees the sender's full name (never their phone) and approves or declines. When a landlord approves an agent's request, the landlord chooses the properties and the three permissions.
- After approval each side gets a **contact card** (full name and WhatsApp number). Before approval nobody can read the other's profile.
- **Plan rules:** agents are free. The landlord's plan decides how many agents can be active, checked when a connection is approved (pending requests do not count). `app.apply_plan_limits(owner_id)` is for your billing webhook: after a plan change it pauses the newest agents over the limit, or all agents if the plan lapsed. Paused agents lose access but keep the connection; the landlord can resume them within the limit. Revoked is final.
- **Agents can leave** at any time; **landlords can pause or revoke**. Both go through `update_connection()`, so limits cannot be bypassed.
- **Abuse protection:** lookups are limited to 30 an hour, requests to 10 a day, a declined request cannot be repeated for 30 days, requests expire after 7 days, and either side can block the other (blocking also ends any connection). An unknown ID, a block and a lapsed plan all give the same error, so nothing is revealed. Anyone can generate a new ID once a day, which cancels requests sent to the old one.
- The one-time invite codes from migration `0003` still work as a "share a link" option.

**Available units:** a landlord (and only a landlord) switches a unit to available and sets an asking price. A unit with an active lease cannot be listed, and signing a lease takes it off the market automatically. Connected agents see listings through the `available_units` view, for the properties assigned to them only.

**Screens will need:** `lookup_connect_id`, `send_connection_request`, `respond_connection_request`, `cancel_connection_request`, `list_connection_requests`, `update_connection`, `regenerate_connect_id`, the `connection_blocks` table, and the `available_units` view.

### Running the access tests
The files in `supabase/tests/` try to break every rule above. Run them in order against a **local or scratch database only** (they create test users and delete waitlist rows):
`supabase start`, then `supabase db reset`, then
`psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f supabase/tests/01_access_rules.sql -f supabase/tests/02_connections.sql`
Each file ends with a line saying that all of its tests passed.

## Rent schedule, instructions, audit log (migration `0005`)
- `rent_kobo` on a lease is the **annual** rent. `generate_lease_charges(lease_id)` creates one charge per cycle (1 for annual, 2 for bi-annual, 12 for monthly, repeated for longer leases) plus a caution charge if set. It runs once per lease.
- Each property can hold payment instructions (bank, account name, 10-digit account number, note). Tenants with portal access and connected agents can read them; only the landlord can edit.
- Tenants with portal access can read their landlord's name and WhatsApp number, and nothing else about them.
- **How a tenant joins (migration 0011).** Tenants never self-register. On a tenant's page the landlord (or an agent who manages tenants) taps **Invite to portal**; the app shows a one-time code and a ready WhatsApp message with a link (`/join#code=...`; the code sits after the `#`, so it is never sent to a server). The tenant creates an ordinary login, which has no profile and sees nothing. After signing in they enter the code; `claim_tenant_invite` checks it and only then makes the account a tenant linked to that one record. Codes are 16 random characters, single use, valid 7 days, and a new invite replaces the old one. Landlords, agents and admins can never become tenants this way, a login can belong to one tenant record, and ten wrong guesses in an hour block further tries. Only the landlord can switch a tenant's access off or on.
- Landlords can save their own reminder wording (`landlord_settings`).
- `audit_log` records payments, voids, agent connections and status changes, and portal access changes. It is written only by the database and readable only by the landlord.

## People and spreadsheet import (Sprint 1)
- **Add tenant** is a three-step wizard. The last step shows the rent schedule the database will create. That preview (`src/app/lib/schedule.ts`) is checked against the real database function: `node --experimental-strip-types supabase/tests/harness/diff-schedule.mjs` runs 600 random leases through both and expects an exact match.
- **Import** (`/app/import`) reads a CSV (max 1 MB, 300 rows). Download the template from the page. One row per unit; add tenant columns for occupied units. Dates can be `31/12/2027` or `2027-12-31`; amounts are naira digits only; `paid` is annual, biannual or monthly; an empty `lease_end` means one year from `lease_start`. Rows with problems are listed and skipped; the rest import row by row. Excel users: Save As, CSV.
- A tenant's phone number is compulsory everywhere: the wizard, the import and the edit screen.
- Offline checks: `node --experimental-strip-types scripts/check-schedule.mjs`, `scripts/check-csv.mjs`, and `node scripts/check-import.mjs`.

## Money and receipts (Sprint 2)
- **Money** (`/app/money`) lists unpaid charges: overdue, coming up in the next 30 days, and recent payments, with totals. **Record payment** opens a short form (amount, date, how, reference, note) and then the receipt.
- A payment can never exceed what is still owed on its charge; the database refuses it (migration 0007), so a typo cannot overpay.
- **Receipts** (`/app/receipts/:id`) show the receipt, a ready WhatsApp message (opens WhatsApp with the text filled in), copy, and print. A landlord can **void** a payment with a reason; payments are never deleted and a voided payment stays on record.
- Tenant pages show each charge as paid, part paid, overdue or not yet due, the balance owed, and the payments received.
- Offline check: `node scripts/check-money.mjs`. The database rules are tested in `supabase/tests/05_payments.sql`.

## Dashboard and reminders (Sprint 3, first half)
- **Home** shows overdue rent, rent due in the next 30 days, money collected this month and how many units are let. The setup checklist disappears once a property, unit, tenant and payment exist.
- **Remind** appears on every overdue charge (Money and the tenant page). It writes a polite message from your saved wording and the property's bank details, then opens WhatsApp or your email app with the text filled in. Nothing is sent by us: you press send. Each reminder is logged and the tenant page shows when they were last reminded. **Change wording** edits the template for all your reminders; placeholders are {name} {amount} {for} {unit} {property} {due} {payment} {landlord}.
- Offline check: `node scripts/check-reminders.mjs`. Database rules: `supabase/tests/06_reminders.sql`.

## Agents and available units (Sprint 3, second part)
- **Agents** (`/app/agents`, under More): invite an agent with their Connect ID (you only see part of their name until they accept), choose which properties they see and what they can do (record payments, manage tenants, change rent), approve or decline requests from agents, and pause, resume or remove agents. Requests expire after 7 days. Nothing is shared until the other person accepts.
- **Available units** (`/app/available`): list an empty unit with its asking rent, a start date and a note. Connected agents see listed units for the properties you gave them. Adding a tenant takes the unit off the list automatically.
- Offline check: `node scripts/check-connect.mjs`. Database rules: `supabase/tests/07_list_connections.sql` (and `02_connections.sql` for the connection rules themselves).

## Agents
- An agent signs up as "Agent or caretaker", then either accepts a landlord's invitation or asks a landlord by Connect ID (Account, then Landlords). The landlord chooses which properties the agent sees and what they may do.
- Agents see the same Home, Properties, People and Money screens, only for what was shared. They can record payments, send reminders and receipts, and (if allowed) add or edit tenants. They cannot import, change properties and units, void payments or delete tenants. Their receipts and reminders are signed "Agent for Landlord".
- Offline check: `node scripts/check-access.mjs`. Database rules: `supabase/tests/08_agent_journey.sql`. To preview the agent's view: `AGENT=1 python3 scripts/design-preview/appshots.py ag /app,/app/money 1280`.

## Blocking and PDF receipts
- **Blocking:** on the Agents screen (landlords) and the Landlords screen (agents) use "Decline and block", "Remove and block" or "Leave and block". A blocked person can't find you or send requests and is not told; any connection or pending request with them ends. Unblock from the Blocked list at the bottom of the same screen. Database rules: `supabase/tests/09_blocking.sql`.
- **PDF receipts:** the receipt page has Download PDF (and Share PDF on phones that can share files). The PDF is built in the browser with no extra library. Offline check: `node scripts/check-pdf.mjs`.


## Going live

`GO-LIVE.md` is the step-by-step runbook (Supabase project, migrations, sign-in settings, hosting, your admin account, payments in test mode, a dress rehearsal, the checks before real users). After every deployment run `node scripts/smoke-live.mjs --site https://your-site --url https://REF.supabase.co --anon-key KEY`: it looks at the live project the way a stranger would and must end with 0 FAILED.

## Photos and videos

A landlord adds photos and short videos to a property and to each unit (property page, "Photos and videos"). Agents connected to the property can view them; a tenant sees their own home and the shared parts of the building, and loses access when the lease ends. Photos are shrunk on the phone before upload (so they are quick on mobile data); videos can be up to 90 seconds and 40 MB. Limits are 60 files and 6 videos per property and 250 MB per landlord. Everything is stored privately in Supabase Storage (bucket `property-media`, created by migration 0015) and shown through short-lived links. On the first live run, check the bucket exists and is private and that one photo uploads. Property cards and the Available units list show a small cover picture (the first photo of the building, or of the unit). A landlord can tick "Can add photos and videos" for an agent on the Agents screen: that agent then adds photos and videos to the properties they work on (counted against the landlord's space) and can remove only what they added; they cannot caption or reorder (migration 0023).

## Agreement templates: the lawyer step

No agreement text is shown to anyone until a lawyer has reviewed it and you have published it. `supabase/seed/agreement_draft.sql` puts a **draft** (every state, version 1, not reviewed, with `[LAWYER ...]` notes) into the database; the app cannot see it. For each state: a lawyer qualified there reviews the text and replaces every `[LAWYER ...]` note with the right wording (notice periods, caution fee rules, governing law, stamping or registration). Then open `/admin`, Agreements tab, open the state, paste the final text, save, enter the lawyer's name, tick the confirmation and publish. Later wording changes are a new version (the **Start version** button), never an edit: a published template cannot be changed, even in the SQL editor, and a wrong one can be withdrawn. The app also refuses to make a document from a template that still has a `[LAWYER ...]` or `[TODO ...]` note or a detail name it does not know.

## Billing with Paystack: setup

Billing needs three small server functions (`supabase/functions/`) because the Paystack secret key and webhook must never be in the browser. The rules for granting a plan are in the database (migration 0013, `billing_apply`) and are tested; the functions only check Paystack's signature, tidy the event and pass it on.

1. In Paystack create a separate business for Oga Landlord. Do this in TEST mode first. There are no plans to create in Paystack: the prices live in **Admin → Plans** (starter ₦7,500, growth ₦15,000, portfolio ₦25,000 a month), and Paystack is only told the amount at payment time.
2. In the admin page (Plans tab) set each plan's price, limits and photo space. A plan that is switched off cannot be bought.
3. Deploy: `supabase functions deploy paystack-checkout`, `supabase functions deploy paystack-manage`, and `supabase functions deploy paystack-webhook --no-verify-jwt` (Paystack cannot send a login token; the signature is the protection).
4. Secrets: `supabase secrets set PAYSTACK_SECRET_KEY=sk_test_... SITE_URL=https://your-site` (no trailing slash; only that address may call the functions from a browser).
5. In Paystack set the webhook URL to `https://<project-ref>.supabase.co/functions/v1/paystack-webhook`.
6. Test with a Paystack test card, then check `select * from app.billing_events order by received_at desc;`. Every real event should show an outcome such as `activated` or `cancelled`; `rejected_...` or `unmatched` means an event did not look as expected and needs investigating before going live.

A plan is granted only for a payment that matches a checkout the app created for that landlord (right reference, plan, amount and currency), never because a message says so. Payments are one-time for one month: nothing renews automatically and no card is stored. Paying for another plan while a paid month is still running switches to the new plan as soon as the payment lands, so there is nothing to cancel. The free beta does not expire by itself.

## Changing a landlord's plan by hand (migration `0016`)
**Admin → Landlords → Change plan** moves one landlord to another plan or status (for example when the free beta ends, or to give a month free).
It needs a written reason (5 to 300 letters), an optional end date, and is logged in Activity. It does not charge or email anyone. Agents above the
new plan's limit are paused at once. A landlord whose subscription is still linked to a live Paystack subscription is refused
(`paystack_subscription_live`): they cancel under Manage billing first, or you cancel in Paystack; once the status is cancelled the change is allowed.
Proved by `supabase/tests/17_admin_set_subscription.sql` (every rule broken on purpose once, each break caught).

## Agents and reminder wording (migration `0017`)
`landlord_settings` stays landlord-only. `get_reminder_template(owner)` returns only the reminder wording, to the landlord and to an active agent of
that landlord (the same people who may send a reminder). Test: `18_reminder_wording.sql`.

## Photo and video space by plan (migration `0018`)
Each plan has `plans.media_mb` (50 to 20000, 250 to begin with), set in Admin → Plans (`admin_set_plan_media`, which also reports how many landlords are
already above the new space; nothing is ever deleted). `create_media` and `confirm_media` check the landlord's plan; the app shows the plan's space.
Test: `19_media_by_plan.sql`; `scripts/check-media.mjs` keeps the app and the database in step.

## Logo in PDFs
The receipt header and every agreement page carry the crest, embedded once as a small JPEG (`src/app/lib/logoData.ts`, about 12 KB) by the PDF writer
(`lib/pdf.ts`, `Page.logo`). A PDF that draws no logo contains no picture. To change the crest, replace `brand/oga-crest-original.png` (the blue version; the old brown one is `brand/oga-crest-brown-original.png`) and regenerate:
```python
from PIL import Image; import io, base64
im = Image.open("brand/oga-crest-original.png").convert("RGB"); w, h = im.size; c = int(w * 0.05)
im = im.crop((c, c, w - c, h - c)).resize((176, 176), Image.LANCZOS)
b = io.BytesIO(); im.save(b, "JPEG", quality=82, optimize=True, progressive=False, subsampling=0)
print(base64.b64encode(b.getvalue()).decode())   # paste into LOGO_JPEG_BASE64; keep LOGO_PX = 176
```
It must stay a baseline (not progressive) 3-channel JPEG: `scripts/check-pdf.mjs` verifies this.

Plan changes: on Plan and billing, a landlord who has days left can add another month of the same plan (the month is added after the days left), upgrade to a dearer plan for its price minus a credit for the unused days, and sees that a cheaper plan opens when the current plan ends. An admin can clear leftover photo and video files from the Health center.

Tenants who pay by bank transfer can upload their receipt in the portal; the landlord checks it and confirms, which records the payment and its receipt. A landlord can also record a payment that is not a charge (with a reason shown on the receipt), and an admin sees landlord emails.

Tenants can pay rent online with Paystack when the landlord has added a payout account and switched it on: the money goes straight to the landlord's bank account through a Paystack subaccount (Oga Landlord takes no share and pays no fee), and the payment is recorded with a receipt when Paystack confirms it.

Plans are Basic, Pro and Business; Business is for landlords who contact the admin. The admin can switch the free beta on and off (when off, landlords still on it can see everything but must subscribe to add or change anything).

Each state's agreement template can offer optional clauses (written by the lawyer, final once published). A landlord ticks the ones they and the tenant agreed; they are added as "Additional terms" and kept with the saved copy.

Every paid plan can be bought monthly or for a year (12 months for the price of 11). Sharing the link shows a picture and short description (see public/og-image.png and index.html).

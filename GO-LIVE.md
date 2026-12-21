# Go-live runbook

From an empty Supabase project to the first real landlord, in order. Every step ends with a **check**: do not move on until it holds.
Nothing here has been run against a real project yet, so treat the first pass as a dress rehearsal and write down anything that differs
(dashboard labels in particular move around; search the dashboard for the name if you cannot find a menu).

Use **test mode** for Paystack throughout, and switch to live only in step 9.

---

## 0. Before you start

- [ ] A **Supabase** account, and a password manager for the database password.
- [ ] A **host for the website**: Cloudflare Pages or Netlify work with no extra files (`public/_redirects` and `public/_headers` are already there). Vercel is covered by `vercel.json` (see step 4).
- [ ] A **domain** you control, and the address you will use, for example `https://app.yourdomain.ng` (no trailing slash). Below this is `SITE`.
- [ ] A **Paystack** business account (test mode is enough for now).
- [ ] An **email-sending service** for sign-up and password-reset emails (Resend, Brevo, Mailgun, SendGrid or similar). Supabase's built-in sender is only for trying things out: its limit is very low and the emails often land in spam.
- [ ] A computer with Node 20 or newer and this project (`npm ci` has been run).

## 1. Create the Supabase project

1. New project. Pick the region **closest to Nigeria that is offered** (Cape Town if listed, otherwise Europe). The region cannot be changed later.
2. Note three things from the project settings: the **project reference** (`REF`), the **URL** (`https://REF.supabase.co`), and the **anon key** (public).
3. Also note the **service role key**, and then forget it. It must never go in the website, in `.env`, or in any variable starting with `VITE_`.

**Check:** you have `REF`, the URL and the anon key written down, and the service role key is nowhere in this project folder.

## 2. Put the database in place

```bash
npx supabase login
npx supabase link --project-ref REF
npx supabase db push          # applies migrations 0001 to 0019
```

Then open the project's **SQL editor**, paste the whole of `supabase/seed/agreement_draft.sql`, and run it (it is not part of `db push`).

**Check** (SQL editor, one query at a time):

```sql
select count(*) from public.states;                         -- 37
select count(*) from public.agreement_templates;            -- 37, every one a draft
select count(*) from public.agreement_templates where lawyer_reviewed_at is not null;   -- 0
select code, price_kobo, max_units, max_agents, media_mb from public.plans order by price_kobo;   -- 4 plans (beta ₦0, starter ₦7,500, growth ₦15,000, portfolio ₦25,000), media_mb 250 each
select id, public, file_size_limit from storage.buckets where id = 'property-media';     -- one row: false, 41943040
select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'property_media_%';   -- 3 rows
```

If the last check returns 0 rows instead of 3, the storage policies could not be created from the command line (`db push` prints a notice
starting *MEDIA POLICIES NOT CREATED*; it does not stop, and the later migrations are applied). Run the three `create policy ... on storage.objects`
statements from the end of `supabase/migrations/0015_property_media.sql` (the lines between `begin` and `exception`) in the SQL editor, then
re-run the last two checks above.

Migration 0023 (agents who may add photos and videos) replaces those same three storage policies. If `db push` prints *MEDIA POLICIES NOT UPDATED*, run the
statements in the last block of `supabase/migrations/0023_agent_media_upload.sql` (the lines between `begin` and `exception`) in the SQL editor too, or an
agent allowed to upload will be refused at the upload step (everything else keeps working).

## 3. Sign-in settings (Authentication in the dashboard)

- [ ] **Site URL** = `SITE`. **Redirect URLs**: add `SITE/**` (sign-up confirmation and password-reset links come back here).
- [ ] **Email provider on, "Confirm email" on.** Without it anyone can register an address that is not theirs.
- [ ] **Custom SMTP** set to your email-sending service, with a "from" address on your own domain. Send a test.
- [ ] **Minimum password length** 8 or more.
- [ ] **Multi-factor authentication (TOTP)** enabled (the admin page needs it).
- [ ] **Every other sign-in provider off.** The app only uses email and password.
- [ ] **Sign-ups on.**

**Check:** later, in step 4, `smoke-live` reports "New sign-ups are on" and "Email confirmation is required" with no warning about providers.

## 4. Deploy the website

Build settings on the host:

| Setting | Value |
|---|---|
| Build command | `npm ci && npm run build` |
| Output folder | `dist` |
| Node version | 20 or newer |
| Variable `VITE_SUPABASE_URL` | `https://REF.supabase.co` |
| Variable `VITE_SUPABASE_ANON_KEY` | the **anon** key |

- Cloudflare Pages and Netlify: nothing else. `public/_redirects` makes `/app`, `/login` and `/admin` work when opened or refreshed, and `public/_headers` stops other sites framing yours.
- Vercel: nothing else. `vercel.json` (already in the project) holds the single-page rewrite AND the same security headers as `public/_headers`, so they apply on Vercel with no dashboard settings. `node scripts/check-headers.mjs` proves the two files agree. After a deploy, `scripts/smoke-live.mjs` should show "Framing by other sites is blocked".
- Attach your domain and make sure it is served over https.

Then, from this project folder, run the outside check:

```bash
node scripts/smoke-live.mjs --site SITE --url https://REF.supabase.co --anon-key ANON_KEY
```

**Check:** the last line reads `N passed, 0 FAILED`. It looks at the live project as a stranger would: no table readable, no function callable, no photo listing, no secret key inside the website, the payment functions closed to outsiders. Warnings are advice; read each one. Until the payment functions are deployed (step 7) you will see two or three "not deployed yet" warnings, which is expected.

Run it again after every change to the database, the host or the sign-in settings.

## 5. Your own admin account

1. On the live site, sign up as a normal user with your own email and confirm it.
2. In the SQL editor:
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'you@yourdomain.ng';
   ```
3. Open `SITE/admin`, sign in, and enrol an authenticator app when asked. The admin pages only work with the two-step code, and sign you out after 15 minutes without activity.
4. If you ever lose the phone: in the SQL editor, `delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'you@yourdomain.ng');`, then enrol again.

**Check:** you can see the admin console — Overview, Landlords, Plans, Agreements, Activity and Waitlist sections (and the rest of the sidebar) — and the Landlords section shows yourself. Admins are managed from Admin → Admins once you are in (grant by email, remove); the last admin cannot be removed.

## 6. Agreement wording

Landlords cannot create an agreement for a state until a lawyer-reviewed template is published there.

- For the rehearsal: in **Admin → Agreements**, open one state, replace the `[LAWYER ...]` notes with any plain wording, save, enter a name such as "TEST - not reviewed", tick the box and publish.
- For real use: a lawyer qualified in each state reviews the text first. See `supabase/seed/agreement_draft.sql` and the README section "Agreement templates".
- Do not leave the test template published when real landlords arrive.

**Check:** a test landlord can make an agreement PDF for that state, and cannot for a state with no published template.

## 7. Payments, in Paystack test mode

1. Deploy the three functions and set the secrets (no trailing slash on `SITE`):
   ```bash
   npx supabase functions deploy paystack-checkout
   npx supabase functions deploy paystack-manage
   npx supabase functions deploy paystack-webhook --no-verify-jwt
   npx supabase secrets set PAYSTACK_SECRET_KEY=sk_test_... SITE_URL=SITE
   ```
2. In Paystack set the webhook URL to `https://REF.supabase.co/functions/v1/paystack-webhook`.
3. In **Admin → Plans** set each plan's price, unit and agent limits and its **Photo and video space (MB per landlord)** (it starts at 250 for every plan). The price is read from here when a landlord pays — there is nothing to create in Paystack first, and a new price applies to new payments only.
4. As a test landlord choose a plan and pay with one of Paystack's test cards (see Paystack's documentation for current test card numbers).

**Check:** after paying, the landlord's plan shows as active until a date about one month out, and paying again extends it; the Landlords tab shows "Active"; `smoke-live` now shows the three payment functions as refusing strangers and not allowing other websites.

## 8. The dress rehearsal (about 45 minutes, three real email addresses)

Use three addresses you control (for example `you+landlord@...`, `you+agent@...`, `you+tenant@...`) and, if you can, a real phone for the tenant.

| As | Do | You should see |
|---|---|---|
| Landlord | Sign up, confirm the email, add a property and three units | The property page lists them; the setup checklist on Home ticks off |
| Landlord | Add a tenant and a lease with an annual rent | A rent schedule appears under Money, with the right amounts |
| Landlord | Record a part payment, then the balance | A numbered receipt each time; the balance falls; a receipt PDF downloads |
| Landlord | Open an overdue charge and send a reminder | A WhatsApp link opens with the right name, amount and bank details |
| Landlord | Add two photos and one short video to the building and one photo to a unit | They appear in the list, shrunk, and open in the viewer |
| Landlord | Note the Connect ID under More | A code like `OGA-L-XXXXXXXX` |
| Agent | Sign up as an agent, send a connection request with that ID | The landlord sees a request |
| Landlord | Approve it, giving access to the property | The agent now sees the property |
| Agent | Open the property | Sees the building and unit photos; cannot add, edit or remove anything |
| Landlord | Invite the tenant to the portal | A tenant invite code |
| Tenant | Sign up with the code | Sees their balance, receipts and their own flat's photos plus the building's, **not** the other flats' |
| Tenant | Report a repair | The landlord sees it on Home and under Repair requests |
| Landlord | End the tenant's lease (on the tenant's page) | The tenant no longer sees any photos |
| Landlord | Make an agreement for the published test state | A PDF with the right names and rent |
| Landlord | Download a receipt PDF and an agreement PDF | The Oga Landlord crest is in the receipt's brown header and in every agreement page's top corner |
| Agent | Open a reminder on an overdue charge (after the landlord saved their own reminder wording under Money) | The agent sees the landlord's wording, not the standard one |
| Admin | Open the Landlords section, find the rehearsal landlord, **Change plan**: move them to a plan with fewer agents than they have, with a written reason | "Saved", the number of agents paused is shown, and the landlord's agents list shows the extra agents paused |
| Admin | Open the Landlords section, then Activity | The rehearsal landlord is listed; your plan, photo space, landlord plan changes and template changes are in the log |

**Check:** every row behaves as described. Anything that does not is a bug to fix before real users. Then run `smoke-live` once more.

## 9. Before real landlords

- [ ] **Backups.** The free Supabase plan does not keep daily backups. Move to a paid plan, or at least export the database on a schedule, before you hold anyone's real rent records.
- [ ] **Space.** The free plan holds 1 GB in total (database and photos together). Each landlord's photo and video space comes from their plan (Admin → Plans, 250 MB to begin with); watch the total (`select sum(size_bytes) from public.property_media;`) and lower a plan's space if you need to. Lowering never deletes anything: it only stops that plan's landlords adding more.
- [ ] **Paystack live.** There are no plans to create in Paystack: the prices live in **Admin → Plans**. Switch the secret key to live (`npx supabase secrets set PAYSTACK_SECRET_KEY=sk_live_...`) and point the **live** webhook to the same function URL. Make one real small subscription yourself and refund it.
- [ ] **Legal.** A lawyer has reviewed the privacy notice and every state's agreement wording you intend to offer.
- [ ] **Clean out the test data**: the rehearsal users (Authentication → Users), and the test agreement template (publish a real one or withdraw it).
- [ ] **A way to reach you**: a WhatsApp number or email shown on the site that you will actually answer.
- [ ] An uptime monitor on `SITE` (a free one is enough) that messages you when it goes down.
- [ ] `node scripts/smoke-live.mjs ...` shows **0 FAILED** and you have read every warning.

## 10. Every week after launch

```bash
node scripts/smoke-live.mjs --site SITE --url https://REF.supabase.co --anon-key ANON_KEY
```

and in the SQL editor:

```sql
select status, count(*) from public.subscriptions group by 1;          -- who pays, who is overdue
select count(*) from public.media_orphans;                              -- should stay near 0 (files waiting to be removed)
select sum(size_bytes) / 1048576 as mb_used from public.property_media; -- photo and video space
select action, target, created_at from public.admin_actions order by created_at desc limit 20;
```

Also look at the Supabase logs for repeated errors, and the Landlords tab for people shown as "Payment due".

## 11. If something goes wrong

| Problem | What to do |
|---|---|
| A bad release | On the host, redeploy the previous successful build. The database is unaffected. |
| A bad migration | Do not edit an applied migration. Write the next numbered one that fixes it. Restoring the database needs a paid plan's backups. |
| A key leaked | Anon key: it is public, but if the service key leaked, rotate it in the project's API settings, then redeploy functions. Paystack: roll the secret key in Paystack, then `supabase secrets set` the new one. |
| Spam sign-ups | Switch sign-ups off in Authentication until you have dealt with it (`smoke-live` will then warn, which is correct). |
| Fake payment attempts | The webhook refuses anything without Paystack's signature; check Admin → Activity and the subscriptions query above. |
| Lost admin phone | Step 5, point 4. |

## What is still open (decisions only you can make)

1. Has the Paystack business account been created and approved for live payments?
2. Which email-sending service will send the sign-up emails?
3. Which lawyer will review the agreement wording, and for which states first?
4. Which domain and host will the site use?
5. When does the free beta end, and how will beta landlords be moved onto a paid plan? (The tool exists: **Admin → Landlords → Change plan**, one landlord at a time, with a reason that goes in the activity log. It does not charge anyone and does not email anyone, so tell the landlord first. A landlord with a live Paystack subscription linked cannot be changed this way; they cancel under Manage billing first. A landlord who only paid once can be changed, since nothing renews.)


## Added 14 December 2026 (migrations 0024 and 0025)
1. `supabase db push` applies 0021 to 0032 in order.
2. Deploy two functions: `supabase functions deploy admin-media-cleanup` and, because the shared file `_shared/paystack.ts` gained an error word, `supabase functions deploy paystack-checkout` (the webhook and paystack-manage do not need it).
3. Admin → Health center → Capacity should show "Leftover photo and video files". Click "Clear leftover files" once and read the message.
4. Samuel must approve the plan-change rule before this goes live: see "Changing plan" in CONTINUE.md section 5 (renewals add a month after the days left; upgrades get a credit for unused days; cheaper plans open when the current plan ends). With a real test-mode payment, upgrade from a cheaper plan and check the amount Paystack asks for is the reduced one.

## Added 16 December 2026 (migrations 0026, 0027, 0028)
- 0026 and 0027 need nothing else (the admin receipt shows the plan credit; the admin Landlords list shows emails).
- 0028 creates the private bucket `payment-proofs` and two storage policies. If `db push` prints *PAYMENT PROOF BUCKET/POLICIES NOT CREATED*, create the bucket by hand (private, 5 MB limit, jpg/png/webp/pdf) and run the two `create policy` statements at the end of `supabase/migrations/0028_payment_claims.sql` in the SQL editor. Test it: as a tenant with the portal on, send a payment notice with a receipt photo; as the landlord, open Money → To confirm, view the receipt and confirm.

## Added 16 December 2026 (migration 0029: online rent)
1. Deploy `paystack-payout-account` and `paystack-rent-checkout` (new), and `paystack-webhook` again (it now routes rent payments). Same secrets as the other Paystack functions; the webhook URL in Paystack does not change.
2. First try it in Paystack TEST mode with test keys: as a landlord, add a payout account in Settings (a test bank account), tick "Let tenants pay rent online"; as a tenant with the portal on, tap Pay online and pay with a Paystack test card. Check: the payment appears on the tenant's receipts with method "Paid online", the landlord's balance went down, and nothing was recorded twice if you resend the webhook from the Paystack dashboard.
3. Check in the test dashboard that the transaction shows the landlord's subaccount and that Oga Landlord's share is 0 and the fee is on the subaccount. If Paystack's reply fields differ from what the functions expect (see CONTINUE.md), fix `paystack-payout-account`, `rent_apply`'s inputs in `_shared/paystack.ts` and the Deno tests together.
4. Before launch, on Paystack's live dashboard: each new landlord's subaccount must be verified there (Subaccounts page) before their first payout is released; then press "Mark verified" in Admin → Health center → Landlord payout accounts.

## Added 17 December 2026 (migration 0030: plans and the beta switch)
1. After `db push`, open Admin → Plans. Check the three paid plans read Basic N10,000, Pro N15,000 and Business ("Contact the admin"); change anything there, it is saved straight away.
2. In Admin → Plans → Launch settings, type the contact line landlords see on the Business plan (a WhatsApp number or email).
3. The free beta is ON until you switch it off there. Before you switch it OFF at launch: every landlord still on the Beta plan (the card tells you how many) can still see everything but cannot add or change anything until they subscribe, and new sign-ups start the same way. Switching it back on undoes it at once.
4. A landlord you put on the Business plan: Admin → Landlords → their row → set their plan (the existing set-subscription control).

## Added 18 December 2026 (migration 0031: optional agreement clauses)
1. Nothing to deploy beyond `db push` and the web app. The app ships no clause wording.
2. For each state, the lawyer's optional clauses go in Admin → Agreements → open the state's DRAFT → "Optional clauses" → Add a clause → Save clauses, before that version is published (clauses are final with the version). A state that already has a published version needs "Start a new version" first; the new draft starts with the old clauses.
3. Try it once: make an agreement for a lease in a state that has a published version with clauses, tick one, download, then check the PDF, the saved copy and the tenant's portal all show it under "Additional terms".

## Added 19 December 2026 (migration 0032: yearly plans, and the sharing image)
1. Redeploy `paystack-checkout` (it now takes the months). Nothing else to deploy.
2. The yearly price is 11 times the monthly price on Admin → Plans, so there is nothing to set. Check Plan and billing: the Yearly switch shows for example Pro at "N165,000 for 12 months".
3. Share link: once the domain is live, paste the link into WhatsApp and check the picture and the words. If the address is not ogalandlord.com.ng, change the four addresses in `index.html` first (see CONTINUE.md).

### The Paystack test-mode payment (do this once, with TEST keys, before launch)
Never send a Paystack key to anyone. The secret key is set only as a Supabase function secret (`supabase secrets set PAYSTACK_SECRET_KEY=...`), and the webhook URL is set in the Paystack dashboard.
1. Landlord: Settings → Online rent payments → pick a bank, enter a 10-digit TEST account number, Check account name, Save, tick "Let tenants pay rent online". In Paystack's test dashboard a subaccount with 0% for you should appear.
2. Tenant (portal on, with a charge owing): Pay online → Continue to Paystack → pay with a Paystack test card.
3. Within a minute: the tenant's receipts show the payment (method "Paid online") and the landlord's balance went down. In the Paystack test dashboard the transaction should show the subaccount and no share for you.
4. From the Paystack dashboard, resend the same webhook: nothing new is recorded.
5. Also try one plan payment (Plan and billing → Subscribe) and a yearly one, and look at the admin receipt.
If a step fails, send the error text or a screenshot, never a key.

## Added 21 December 2026 (migration 0033: security audit fixes)

Deploy in this order: `supabase db push` (applies 0033), then `supabase functions deploy paystack-payout-account`, then the website. The new function needs the new database function, and the old website cannot save a bank account with the new function.

- [ ] Authentication settings: **Secure password change** on, and minimum password length **10**. Without the first, someone holding an open session can change the password and then pass the new password check.
- [ ] Do not switch on Supabase CAPTCHA without first updating the app: the payout password check signs in from the server and would fail.
- [ ] Online rent now needs a verified payout account: verify on the Paystack dashboard, Mark verified in Admin, then the landlord switches it on.
- [ ] Admin, Health: check "Rent paid but not recorded" regularly. Closing an entry records no payment and moves no money.
- [ ] On staging: check that an agent limited to one property cannot invite another property's tenant, and that changing a bank account switches online rent off.

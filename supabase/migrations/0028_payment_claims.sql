-- 0028: a tenant says "I have paid by bank transfer" and uploads the receipt; the landlord (or an agent who may record payments)
-- checks it against their bank and confirms or declines. Confirming records a normal payment with a receipt number; the tenant's
-- proof is kept and linked to it. Nothing here moves money, so nothing here can be wrong about money by itself: a claim changes no
-- balance until a person who may record payments confirms it.
--
--   uploading   the claim exists and the tenant is sending the file          (only the tenant sees it)
--   pending     the file is stored; waiting for the landlord
--   confirmed   a payment was recorded (payment_id)
--   declined    the landlord said no, with a reason the tenant sees
--   withdrawn   the tenant took it back
-- One open claim per charge at a time. Files: jpg, png, webp or pdf, up to 5 MB, in the private bucket payment-proofs under the
-- tenant's own folder. No one but the tenant, the landlord and agents allowed to record payments can read a file.

create table public.payment_claims (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null,
  property_id    uuid not null,
  lease_id       uuid not null,
  charge_id      uuid not null,
  tenant_id      uuid not null,
  claimed_by     uuid not null references auth.users (id),
  amount_kobo    bigint not null check (amount_kobo > 0),
  paid_on        date not null,
  reference      text check (reference is null or char_length(reference) <= 100),
  note           text check (note is null or char_length(note) <= 300),
  proof_path     text not null unique,
  proof_mime     text not null check (proof_mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  proof_size     bigint not null check (proof_size between 1 and 5242880),
  status         text not null default 'uploading' check (status in ('uploading', 'pending', 'confirmed', 'declined', 'withdrawn')),
  decline_reason text check (decline_reason is null or char_length(decline_reason) between 3 and 300),
  payment_id     uuid references public.payments (id),
  decided_by     uuid references auth.users (id),
  decided_at     timestamptz,
  created_at     timestamptz not null default now(),
  foreign key (lease_id, property_id, owner_id) references public.leases (id, property_id, owner_id),
  foreign key (charge_id, lease_id) references public.charges (id, lease_id),
  check ((status = 'confirmed') = (payment_id is not null)),
  check ((status = 'declined') = (decline_reason is not null))
);
create unique index one_open_claim_per_charge on public.payment_claims (charge_id) where status in ('uploading', 'pending');
create index payment_claims_owner on public.payment_claims (owner_id, status, created_at desc);
create index payment_claims_tenant on public.payment_claims (claimed_by, created_at desc);

alter table public.payment_claims enable row level security;
revoke all on table public.payment_claims from anon, authenticated;
grant select on public.payment_claims to authenticated;      -- every change goes through the functions below
create policy claims_read on public.payment_claims for select to authenticated using (
  owner_id = (select auth.uid()) or claimed_by = (select auth.uid()) or app.agent_can(property_id, 'payments'));

-- ---------- the tenant starts a claim ----------
create function public.create_payment_claim(p_charge uuid, p_amount bigint, p_paid_on date, p_reference text, p_note text, p_mime text, p_size bigint)
returns table (out_id uuid, out_path text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_charge record; v_id uuid := gen_random_uuid(); v_ext text;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), ''); v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  select c.id as charge_id, c.lease_id, l.owner_id, l.property_id, l.tenant_id, b.remaining_kobo into v_charge
    from public.charges c
    join public.leases l on l.id = c.lease_id
    join public.charge_balances b on b.charge_id = c.id
   where c.id = p_charge and l.tenant_id in (select app.my_tenant_ids());
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
  if not app.owner_active(v_charge.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
  if v_charge.remaining_kobo <= 0 then raise exception 'already_paid' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > v_charge.remaining_kobo then raise exception 'claim_amount_too_big' using errcode = 'P0001'; end if;
  if p_paid_on is null or p_paid_on > current_date or p_paid_on < current_date - 90 then raise exception 'claim_bad_date' using errcode = 'P0001'; end if;
  if v_ref is not null and char_length(v_ref) > 100 then raise exception 'claim_text_too_long' using errcode = 'P0001'; end if;
  if v_note is not null and char_length(v_note) > 300 then raise exception 'claim_text_too_long' using errcode = 'P0001'; end if;
  v_ext := case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'application/pdf' then 'pdf' end;
  if v_ext is null then raise exception 'claim_bad_type' using errcode = 'P0001'; end if;
  if p_size is null or p_size < 1 or p_size > 5242880 then raise exception 'claim_too_big' using errcode = 'P0001'; end if;
  if (select count(*) from public.payment_claims x where x.claimed_by = v_uid and x.created_at > now() - interval '1 day') >= 10 then
    raise exception 'claim_limit' using errcode = 'P0001';
  end if;
  begin
    insert into public.payment_claims (id, owner_id, property_id, lease_id, charge_id, tenant_id, claimed_by, amount_kobo, paid_on, reference, note, proof_path, proof_mime, proof_size)
    values (v_id, v_charge.owner_id, v_charge.property_id, v_charge.lease_id, v_charge.charge_id, v_charge.tenant_id, v_uid, p_amount, p_paid_on, v_ref, v_note,
            v_uid::text || '/' || v_id::text || '.' || v_ext, p_mime, p_size);
  exception when unique_violation then
    raise exception 'claim_already_open' using errcode = 'P0001';
  end;
  return query select v_id, v_uid::text || '/' || v_id::text || '.' || v_ext;
end $$;

-- ---------- the tenant has sent the file ----------
create function public.finish_payment_claim(p_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := (select auth.uid()); v_row public.payment_claims; v_size bigint; v_type text;
begin
  select * into v_row from public.payment_claims where id = p_id and claimed_by = v_uid for update;
  if not found then raise exception 'claim_not_found' using errcode = 'P0001'; end if;
  if v_row.status = 'pending' then return 'pending'; end if;
  if v_row.status <> 'uploading' then raise exception 'claim_not_found' using errcode = 'P0001'; end if;
  select nullif(o.metadata ->> 'size', '')::bigint, o.metadata ->> 'mimetype' into v_size, v_type
    from storage.objects o where o.bucket_id = 'payment-proofs' and o.name = v_row.proof_path;
  if not found then raise exception 'proof_upload_missing' using errcode = 'P0001'; end if;
  if v_type is distinct from v_row.proof_mime then update public.payment_claims set status = 'withdrawn' where id = p_id; return 'bad_type'; end if;
  if v_size is null or v_size < 1 or v_size > 5242880 then update public.payment_claims set status = 'withdrawn' where id = p_id; return 'too_big'; end if;
  update public.payment_claims set status = 'pending', proof_size = v_size where id = p_id;
  return 'pending';
end $$;

create function public.withdraw_payment_claim(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.payment_claims set status = 'withdrawn'
   where id = p_id and claimed_by = (select auth.uid()) and status in ('uploading', 'pending');
  if not found then raise exception 'claim_not_found' using errcode = 'P0001'; end if;
end $$;

-- ---------- the landlord decides ----------
-- confirm: records a transfer payment on the charge (a receipt number is given as for any payment) for the amount the landlord checked
-- against their bank (default: what the tenant claimed, never more than is still owed). decline: needs a reason, which the tenant sees.
create function public.decide_payment_claim(p_id uuid, p_decision text, p_amount_kobo bigint default null, p_reason text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid()); v_row public.payment_claims; v_remaining bigint; v_amount bigint; v_pay uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_row from public.payment_claims where id = p_id and status = 'pending' for update;
  if not found or not (v_row.owner_id = v_uid or app.agent_can(v_row.property_id, 'payments')) then raise exception 'claim_not_found' using errcode = 'P0001'; end if;
  if p_decision = 'decline' then
    if v_reason is null or char_length(v_reason) < 3 then raise exception 'decline_reason_needed' using errcode = 'P0001'; end if;
    update public.payment_claims set status = 'declined', decline_reason = left(v_reason, 300), decided_by = v_uid, decided_at = now() where id = p_id;
    return 'declined';
  elsif p_decision = 'confirm' then
    if not app.owner_active(v_row.owner_id) then raise exception 'plan_inactive' using errcode = 'P0001'; end if;
    select b.remaining_kobo into v_remaining from public.charge_balances b where b.charge_id = v_row.charge_id;
    if coalesce(v_remaining, 0) <= 0 then raise exception 'already_paid' using errcode = 'P0001'; end if;
    v_amount := coalesce(p_amount_kobo, v_row.amount_kobo);
    if v_amount <= 0 or v_amount > v_remaining then raise exception 'claim_amount_too_big' using errcode = 'P0001'; end if;
    insert into public.payments (owner_id, property_id, lease_id, charge_id, amount_kobo, paid_on, method, reference, note)
    values (v_row.owner_id, v_row.property_id, v_row.lease_id, v_row.charge_id, v_amount, v_row.paid_on, 'transfer', v_row.reference,
            left(coalesce(v_row.note || ' · ', '') || 'Paid by the tenant; proof uploaded in the app and checked.', 300))
    returning id into v_pay;
    update public.payment_claims set status = 'confirmed', payment_id = v_pay, decided_by = v_uid, decided_at = now() where id = p_id;
    return v_pay::text;
  end if;
  raise exception 'claim_not_found' using errcode = 'P0001';
end $$;

revoke all on function public.create_payment_claim(uuid, bigint, date, text, text, text, bigint), public.finish_payment_claim(uuid),
  public.withdraw_payment_claim(uuid), public.decide_payment_claim(uuid, text, bigint, text) from public, anon;
grant execute on function public.create_payment_claim(uuid, bigint, date, text, text, text, bigint), public.finish_payment_claim(uuid),
  public.withdraw_payment_claim(uuid), public.decide_payment_claim(uuid, text, bigint, text) to authenticated;

-- ---------- storage: a private bucket (see 0015: run by hand if this login does not own storage) ----------
do $storage$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('payment-proofs', 'payment-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

  drop policy if exists payment_proofs_read on storage.objects;
  create policy payment_proofs_read on storage.objects for select to authenticated
    using (bucket_id = 'payment-proofs' and exists (select 1 from public.payment_claims c where c.proof_path = name));     -- the table's own rules decide who sees the claim
  drop policy if exists payment_proofs_upload on storage.objects;
  create policy payment_proofs_upload on storage.objects for insert to authenticated
    with check (bucket_id = 'payment-proofs' and exists (
      select 1 from public.payment_claims c where c.proof_path = name and c.claimed_by = (select auth.uid()) and c.status = 'uploading'));
exception when insufficient_privilege then
  raise notice 'PAYMENT PROOF BUCKET/POLICIES NOT CREATED: this login does not own storage. Create the private bucket payment-proofs (5 MB; jpg, png, webp, pdf) and the two policies from 0028_payment_claims.sql in the dashboard.';
end
$storage$;

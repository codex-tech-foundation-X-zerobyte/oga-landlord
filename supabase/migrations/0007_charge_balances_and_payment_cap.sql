-- 0007: per-charge balances (for the Money screen) and a guard against paying a charge more than it is worth.

-- One row per charge with what has been paid on it (voided payments do not count) and what is left.
-- security_invoker: the caller only sees charges and payments the access rules already let them see.
create view public.charge_balances with (security_invoker = true) as
select c.id as charge_id, c.owner_id, c.property_id, c.lease_id, c.kind, c.description, c.due_date, c.amount_kobo,
       coalesce(p.paid, 0)::bigint as paid_kobo,
       (c.amount_kobo - coalesce(p.paid, 0))::bigint as remaining_kobo
from public.charges c
left join lateral (
  select sum(x.amount_kobo) as paid from public.payments x where x.charge_id = c.id and x.voided_at is null
) p on true;
revoke all on table public.charge_balances from public, anon, authenticated;
grant select on public.charge_balances to authenticated;

-- A payment linked to a charge may not push the total paid on that charge above the charge amount.
-- The charge row is locked first so two payments recorded at the same moment cannot both slip through.
-- Payments not linked to any charge are not limited here.
create function app.payments_cap() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_amount bigint; v_paid bigint;
begin
  if new.charge_id is null then return new; end if;
  select c.amount_kobo into v_amount from public.charges c where c.id = new.charge_id for update;
  select coalesce(sum(p.amount_kobo), 0) into v_paid from public.payments p where p.charge_id = new.charge_id and p.voided_at is null;
  if v_paid + new.amount_kobo > v_amount then
    raise exception 'payment_exceeds_charge' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger payments_cap before insert on public.payments for each row execute function app.payments_cap();

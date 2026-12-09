-- Maintenance requests: who can file, see and change them, and the guard rails. Run after 01-10. Local or scratch database only.

insert into auth.users (id, raw_app_meta_data, raw_user_meta_data) values
 ('0a100000-0000-0000-0000-0000000000a1', '{}', '{"role":"landlord","full_name":"Fix Landlord"}'),
 ('0a200000-0000-0000-0000-0000000000a2', '{}', '{"role":"landlord","full_name":"Other Fix Landlord"}'),
 ('0a300000-0000-0000-0000-0000000000a3', '{}', '{"role":"agent","full_name":"Fix Agent With Rights"}'),
 ('0a400000-0000-0000-0000-0000000000a4', '{}', '{"role":"agent","full_name":"Fix Agent View Only"}'),
 ('0a500000-0000-0000-0000-0000000000a5', '{}', '{"role":"agent","full_name":"Fix Stranger Agent"}'),
 ('0a600000-0000-0000-0000-0000000000a6', '{}', '{"full_name":"Fix Tenant One"}'),
 ('0a700000-0000-0000-0000-0000000000a7', '{}', '{"full_name":"Fix Tenant Two"}'),
 ('0a800000-0000-0000-0000-0000000000a8', '{}', '{"full_name":"Fix Tenant Gone"}');

insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('0b100000-0000-0000-0000-0000000000b1', '0a100000-0000-0000-0000-0000000000a1', 'Fix Court', '1 Fix Rd', 'Enugu', '0a100000-0000-0000-0000-0000000000a1'),
 ('0b200000-0000-0000-0000-0000000000b2', '0a200000-0000-0000-0000-0000000000a2', 'Other Fix Court', '2 Fix Rd', 'Enugu', '0a200000-0000-0000-0000-0000000000a2');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('0c100000-0000-0000-0000-0000000000c1', '0a100000-0000-0000-0000-0000000000a1', '0b100000-0000-0000-0000-0000000000b1', 'Flat F1', 60000000, 'annual'),
 ('0c200000-0000-0000-0000-0000000000c2', '0a100000-0000-0000-0000-0000000000a1', '0b100000-0000-0000-0000-0000000000b1', 'Flat F2', 60000000, 'annual'),
 ('0c300000-0000-0000-0000-0000000000c3', '0a100000-0000-0000-0000-0000000000a1', '0b100000-0000-0000-0000-0000000000b1', 'Flat F3', 60000000, 'annual'),
 ('0c400000-0000-0000-0000-0000000000c4', '0a200000-0000-0000-0000-0000000000a2', '0b200000-0000-0000-0000-0000000000b2', 'Flat G1', 60000000, 'annual');
insert into public.tenants (id, owner_id, full_name, phone, user_id, portal_access) values
 ('0d100000-0000-0000-0000-0000000000d1', '0a100000-0000-0000-0000-0000000000a1', 'Fix Tenant One', '+2348031110011', '0a600000-0000-0000-0000-0000000000a6', true),
 ('0d200000-0000-0000-0000-0000000000d2', '0a200000-0000-0000-0000-0000000000a2', 'Fix Tenant Two', '+2348031110012', '0a700000-0000-0000-0000-0000000000a7', true),
 ('0d300000-0000-0000-0000-0000000000d3', '0a100000-0000-0000-0000-0000000000a1', 'Fix Tenant Gone', '+2348031110013', '0a800000-0000-0000-0000-0000000000a8', true);
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
 ('0e100000-0000-0000-0000-0000000000f1', '0a100000-0000-0000-0000-0000000000a1', '0b100000-0000-0000-0000-0000000000b1', '0c100000-0000-0000-0000-0000000000c1', '0d100000-0000-0000-0000-0000000000d1', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('0e200000-0000-0000-0000-0000000000f2', '0a200000-0000-0000-0000-0000000000a2', '0b200000-0000-0000-0000-0000000000b2', '0c400000-0000-0000-0000-0000000000c4', '0d200000-0000-0000-0000-0000000000d2', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('0e300000-0000-0000-0000-0000000000f3', '0a100000-0000-0000-0000-0000000000a1', '0b100000-0000-0000-0000-0000000000b1', '0c200000-0000-0000-0000-0000000000c2', '0d300000-0000-0000-0000-0000000000d3', '2026-01-01', '2026-12-31', 60000000, 'annual');
insert into public.agent_assignments (owner_id, agent_id, can_manage_tenants) values
 ('0a100000-0000-0000-0000-0000000000a1', '0a300000-0000-0000-0000-0000000000a3', true),
 ('0a100000-0000-0000-0000-0000000000a1', '0a400000-0000-0000-0000-0000000000a4', false);

do $$
declare L uuid := '0a100000-0000-0000-0000-0000000000a1'; S uuid := '0a200000-0000-0000-0000-0000000000a2';
        AG uuid := '0a300000-0000-0000-0000-0000000000a3'; AV uuid := '0a400000-0000-0000-0000-0000000000a4'; AX uuid := '0a500000-0000-0000-0000-0000000000a5';
        T1 uuid := '0a600000-0000-0000-0000-0000000000a6'; T2 uuid := '0a700000-0000-0000-0000-0000000000a7'; T3 uuid := '0a800000-0000-0000-0000-0000000000a8';
        P text := '0b100000-0000-0000-0000-0000000000b1'; TEN1 text := '0d100000-0000-0000-0000-0000000000d1'; LS1 text := '0e100000-0000-0000-0000-0000000000f1';
        TEN3 text := '0d300000-0000-0000-0000-0000000000d3'; LS3 text := '0e300000-0000-0000-0000-0000000000f3';
        req uuid; before_ts timestamptz; i int; ins text;
begin
  ins := $f$insert into public.maintenance_requests (owner_id, property_id, lease_id, tenant_id, title, details) values (%L, %L, %L, %L, %L, %L)$f$;

  -- filing
  perform test.is(test.try(T1, format(ins, L, P, LS1, TEN1, 'Leaking tap', 'Kitchen tap drips all night')), 'OK', 'a tenant reports a problem');
  select id into req from public.maintenance_requests where tenant_id = TEN1::uuid and title = 'Leaking tap';
  perform test.is((select status from public.maintenance_requests where id = req), 'open', 'it starts open');
  perform test.fails(test.try(T1, format(ins, S, '0b200000-0000-0000-0000-0000000000b2', '0e200000-0000-0000-0000-0000000000f2', '0d200000-0000-0000-0000-0000000000d2', 'Not mine', null)), 'a tenant files on someone else''s lease');
  perform test.fails(test.try(T1, format(ins, L, P, LS1, '0d200000-0000-0000-0000-0000000000d2', 'Posing', null)), 'a tenant files as another tenant');
  perform test.fails(test.try(T1, format(ins, S, P, LS1, TEN1, 'Wrong owner', null)), 'a tenant names the wrong landlord');
  perform test.fails(test.try(T1, $f$insert into public.maintenance_requests (owner_id, property_id, lease_id, tenant_id, title, status) values ('0a100000-0000-0000-0000-0000000000a1','0b100000-0000-0000-0000-0000000000b1','0e100000-0000-0000-0000-0000000000f1','0d100000-0000-0000-0000-0000000000d1','Already done','done')$f$), 'a tenant cannot file a request as already done');
  perform test.fails(test.try(L, format(ins, L, P, LS1, TEN1, 'Landlord filing', null)), 'a landlord cannot file for a tenant');
  perform test.fails(test.try(AG, format(ins, L, P, LS1, TEN1, 'Agent filing', null)), 'an agent cannot file for a tenant');
  perform test.fails(test.try(T1, format(ins, L, P, LS1, TEN1, '', null)), 'an empty title is refused');
  perform test.fails(test.try(T1, format(ins, L, P, LS1, TEN1, repeat('x', 121), null)), 'a title over 120 characters is refused');
  perform test.fails(test.try(T1, format(ins, L, P, LS1, TEN1, 'Long details', repeat('x', 2001))), 'details over 2000 characters are refused');

  -- who can see it
  perform test.is(test.q(T1, 'select 1 from public.maintenance_requests'), 1::bigint, 'the tenant sees their request');
  perform test.is(test.q(L, 'select 1 from public.maintenance_requests'), 1::bigint, 'the landlord sees it');
  perform test.is(test.q(AG, 'select 1 from public.maintenance_requests'), 1::bigint, 'an agent on the property sees it');
  perform test.is(test.q(AV, 'select 1 from public.maintenance_requests'), 1::bigint, 'a view-only agent sees it');
  perform test.is(test.q(AX, 'select 1 from public.maintenance_requests'), 0::bigint, 'an agent not connected to this landlord sees nothing');
  perform test.is(test.q(S, 'select 1 from public.maintenance_requests'), 0::bigint, 'another landlord sees nothing');
  perform test.is(test.q(T2, 'select 1 from public.maintenance_requests'), 0::bigint, 'another tenant sees nothing');

  -- changing the status
  perform test.is(test.affected(T1, format($f$update public.maintenance_requests set status = 'done' where id = %L$f$, req)), 0::bigint, 'a tenant cannot change the status');
  perform test.fails(test.try(T1, format($f$update public.maintenance_requests set title = 'Edited' where id = %L$f$, req)), 'a tenant cannot edit the title');
  perform test.is(test.affected(AV, format($f$update public.maintenance_requests set status = 'done' where id = %L$f$, req)), 0::bigint, 'a view-only agent cannot change the status');
  perform test.is(test.affected(S, format($f$update public.maintenance_requests set status = 'done' where id = %L$f$, req)), 0::bigint, 'another landlord cannot change it');
  perform test.fails(test.try(L, format($f$update public.maintenance_requests set status = 'finished' where id = %L$f$, req)), 'an unknown status is refused');
  perform test.fails(test.try(L, format($f$update public.maintenance_requests set title = 'Edited' where id = %L$f$, req)), 'the landlord cannot rewrite what the tenant wrote');
  perform test.fails(test.try(L, format($f$update public.maintenance_requests set updated_at = '2020-01-01' where id = %L$f$, req)), 'nobody sets updated_at by hand');
  select updated_at into before_ts from public.maintenance_requests where id = req;
  perform pg_sleep(0.05);
  perform test.is(test.affected(L, format($f$update public.maintenance_requests set status = 'in_progress' where id = %L$f$, req)), 1::bigint, 'the landlord marks it in progress');
  perform test.is((select updated_at > before_ts from public.maintenance_requests where id = req), true, 'updated_at moved');
  perform test.is(test.affected(AG, format($f$update public.maintenance_requests set status = 'done' where id = %L$f$, req)), 1::bigint, 'an agent who manages tenants marks it done');
  perform test.is(test.val(T1, format($f$select status from public.maintenance_requests where id = %L$f$, req)), 'done', 'and the tenant sees it done');
  select updated_at into before_ts from public.maintenance_requests where id = req;
  perform pg_sleep(0.05);
  perform test.is(test.affected(L, format($f$update public.maintenance_requests set status = 'done' where id = %L$f$, req)), 1::bigint, 'setting the same status again');
  perform test.is((select updated_at = before_ts from public.maintenance_requests where id = req), true, 'does not move updated_at');
  perform test.fails(test.try(L, format($f$delete from public.maintenance_requests where id = %L$f$, req)), 'requests are never deleted, even by the landlord');
  perform test.is((select count(*) from public.maintenance_requests where tenant_id = TEN1::uuid), 1::bigint, 'the request is still there');
end $$;

-- guard rails: ended lease, portal off, a lapsed plan, and the cap on open requests
do $$
declare L uuid := '0a100000-0000-0000-0000-0000000000a1'; T1 uuid := '0a600000-0000-0000-0000-0000000000a6'; T3 uuid := '0a800000-0000-0000-0000-0000000000a8';
        P text := '0b100000-0000-0000-0000-0000000000b1'; TEN1 text := '0d100000-0000-0000-0000-0000000000d1'; LS1 text := '0e100000-0000-0000-0000-0000000000f1';
        TEN3 text := '0d300000-0000-0000-0000-0000000000d3'; LS3 text := '0e300000-0000-0000-0000-0000000000f3';
        i int; ins text; r text; first_id uuid;
begin
  ins := $f$insert into public.maintenance_requests (owner_id, property_id, lease_id, tenant_id, title) values (%L, %L, %L, %L, %L)$f$;

  -- an ended lease cannot take new requests
  update public.leases set status = 'ended' where id = LS3::uuid;
  r := test.try(T3, format(ins, L, P, LS3, TEN3, 'After moving out'));
  perform test.is(r like '%lease_not_active%', true, 'no new request once the lease has ended');
  update public.leases set status = 'active' where id = LS3::uuid;
  perform test.is(test.try(T3, format(ins, L, P, LS3, TEN3, 'Back on an active lease')), 'OK', 'and it works on an active lease');

  -- portal switched off
  update public.tenants set portal_access = false where id = TEN3::uuid;
  perform test.fails(test.try(T3, format(ins, L, P, LS3, TEN3, 'Portal off')), 'a tenant with the portal off cannot file');
  perform test.is(test.q(T3, 'select 1 from public.maintenance_requests'), 0::bigint, 'nor see their old requests');
  update public.tenants set portal_access = true where id = TEN3::uuid;

  -- lapsed landlord plan
  update public.subscriptions set status = 'cancelled' where owner_id = L;
  perform test.fails(test.try(T3, format(ins, L, P, LS3, TEN3, 'Plan lapsed')), 'no new requests while the landlord plan has lapsed');
  update public.subscriptions set status = 'trialing' where owner_id = L;

  -- at most 10 that are not done (tenant 1 already has one that is done)
  for i in 1..10 loop
    perform test.is(test.try(T1, format(ins, L, P, LS1, TEN1, 'Request ' || i)), 'OK', 'request ' || i || ' of 10 is accepted');
  end loop;
  r := test.try(T1, format(ins, L, P, LS1, TEN1, 'Request 11'));
  perform test.is(r like '%too_many_requests%', true, 'the 11th open request is refused');
  perform test.is((select count(*) from public.maintenance_requests where tenant_id = TEN1::uuid), 11::bigint, 'ten open plus the one that is done');
  select id into first_id from public.maintenance_requests where tenant_id = TEN1::uuid and title = 'Request 1';
  perform test.is(test.affected(L, format($f$update public.maintenance_requests set status = 'done' where id = %L$f$, first_id)), 1::bigint, 'the landlord finishes one');
  perform test.is(test.try(T1, format(ins, L, P, LS1, TEN1, 'Request 12')), 'OK', 'which frees a place');
  perform test.is(test.q(T3, 'select 1 from public.maintenance_requests'), 1::bigint, 'the other tenant is not affected by that cap');
end $$;

select 'maintenance checks passed' as result;

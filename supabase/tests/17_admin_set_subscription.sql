-- Admin override of a landlord's plan and status (migration 0016). Run after 01-16. Local or scratch database only.

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('4e100000-0000-0000-0000-0000000000a1', 'ov.admin@example.test', '{}', '{}'),
 ('4e200000-0000-0000-0000-0000000000a2', 'ov.one@example.test', '{}', '{"role":"landlord","full_name":"Ngozi Override Test"}'),
 ('4e300000-0000-0000-0000-0000000000a3', 'ov.two@example.test', '{}', '{"role":"landlord","full_name":"Tunde Override Test"}'),
 ('4e400000-0000-0000-0000-0000000000a4', 'ov.agent1@example.test', '{}', '{"role":"agent","full_name":"Agent One Override"}'),
 ('4e500000-0000-0000-0000-0000000000a5', 'ov.agent2@example.test', '{}', '{"role":"agent","full_name":"Agent Two Override"}'),
 ('4e600000-0000-0000-0000-0000000000a6', 'ov.agent3@example.test', '{}', '{"role":"agent","full_name":"Agent Three Override"}');
insert into public.admins (user_id) values ('4e100000-0000-0000-0000-0000000000a1');

-- the first landlord has three active agents (the beta allows more); the second has a live Paystack subscription
insert into public.agent_assignments (owner_id, agent_id, can_manage_tenants) values
 ('4e200000-0000-0000-0000-0000000000a2', '4e400000-0000-0000-0000-0000000000a4', true),
 ('4e200000-0000-0000-0000-0000000000a2', '4e500000-0000-0000-0000-0000000000a5', true),
 ('4e200000-0000-0000-0000-0000000000a2', '4e600000-0000-0000-0000-0000000000a6', true);
update public.subscriptions set plan_code = 'starter', status = 'active', paystack_subscription_code = 'SUB_override1', paystack_customer_code = 'CUS_override1'
 where owner_id = '4e300000-0000-0000-0000-0000000000a3';
update public.plans set max_agents = 1 where code = 'starter';
update public.plans set max_agents = 50 where code = 'beta';

do $$
declare
  AD uuid := '4e100000-0000-0000-0000-0000000000a1'; L1 uuid := '4e200000-0000-0000-0000-0000000000a2'; L2 uuid := '4e300000-0000-0000-0000-0000000000a3';
  AG uuid := '4e400000-0000-0000-0000-0000000000a4'; fn text; n_before bigint; r text;
begin
  -- ===== only a two-step admin =====
  fn := format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, 'complimentary month')$f$, L1);
  perform test.is(test.try(L1, fn) like '%not_allowed%', true, 'a landlord cannot change their own plan this way');
  perform test.is(test.try(AG, fn) like '%not_allowed%', true, 'an agent is refused');
  perform test.is(test.try(AD, fn, 'aal1') like '%not_allowed%', true, 'an admin without two-step is refused');
  perform test.is(has_function_privilege('anon', 'public.admin_set_subscription(uuid, text, text, timestamptz, text)', 'execute'), false, 'a signed-out visitor cannot call it');
  perform test.is((select plan_code from public.subscriptions where owner_id = L1), 'beta', 'nothing changed after the refusals');

  -- ===== refusals for an admin =====
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, 'complimentary month')$f$, '4e999999-0000-0000-0000-000000000001'), 'aal2') like '%landlord_unknown%', true, 'an unknown person is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, 'complimentary month')$f$, AG), 'aal2') like '%landlord_unknown%', true, 'an agent has no subscription to change');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'nope', 'active', null, 'complimentary month')$f$, L1), 'aal2') like '%plan_unknown%', true, 'an unknown plan is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'weird', null, 'complimentary month')$f$, L1), 'aal2') like '%invalid_status%', true, 'an unknown status is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', null, null, 'complimentary month')$f$, L1), 'aal2') like '%invalid_status%', true, 'a missing status is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, '')$f$, L1), 'aal2') like '%reason_needed%', true, 'a reason is required');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, 'abcd')$f$, L1), 'aal2') like '%reason_needed%', true, 'a four-letter reason is too short');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, null)$f$, L1), 'aal2') like '%reason_needed%', true, 'a missing reason is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, repeat('x', 301))$f$, L1), 'aal2') like '%reason_needed%', true, 'a very long reason is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', now() + interval '50 years', 'complimentary month')$f$, L1), 'aal2') like '%period_end_invalid%', true, 'an absurd end date is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', now() - interval '50 years', 'complimentary month')$f$, L1), 'aal2') like '%period_end_invalid%', true, 'an absurd past date is refused');
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'cancelled', null, 'moving them over')$f$, L2), 'aal2') like '%paystack_subscription_live%', true, 'a landlord with a live Paystack subscription cannot be changed');
  perform test.is((select plan_code || status from public.subscriptions where owner_id = L2), 'starteractive', 'and their subscription is untouched');
  perform test.is((select count(*) from public.admin_actions where action = 'subscription_set'), 0::bigint, 'refused attempts leave no log entry');

  -- ===== a good change =====
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'starter', 'active', now() + interval '30 days', 'Beta ended, moved to Starter by agreement')$f$, L1), 'aal2'), 'OK', 'an admin moves a beta landlord to Starter');
  perform test.is((select plan_code || '/' || status from public.subscriptions where owner_id = L1), 'starter/active', 'the plan and status are saved');
  perform test.is((select current_period_end > now() + interval '29 days' from public.subscriptions where owner_id = L1), true, 'the end date is saved');
  perform test.is((select count(*) from public.agent_assignments where owner_id = L1 and status = 'active'), 1::bigint, 'agents above the new plan limit were paused (Starter allows 1)');
  perform test.is((select count(*) from public.agent_assignments where owner_id = L1 and status = 'paused'), 2::bigint, 'two agents were paused');
  perform test.is((select agent_id from public.agent_assignments where owner_id = L1 and status = 'active'), AG, 'the oldest agent stays active');
  perform test.is((select detail ->> 'reason' from public.admin_actions where action = 'subscription_set' and target = L1::text), 'Beta ended, moved to Starter by agreement', 'the reason is logged');
  perform test.is((select detail -> 'before' ->> 'plan' from public.admin_actions where action = 'subscription_set' and target = L1::text), 'beta', 'the old plan is logged');
  perform test.is((select detail -> 'after' ->> 'plan' from public.admin_actions where action = 'subscription_set' and target = L1::text), 'starter', 'the new plan is logged');
  perform test.is((select (detail ->> 'agents_paused')::int from public.admin_actions where action = 'subscription_set' and target = L1::text), 2, 'the number of paused agents is logged');
  perform test.is((select admin_id from public.admin_actions where action = 'subscription_set' and target = L1::text), AD, 'who did it is logged');
  perform test.is(test.q(AD, format($f$select 1 from public.admin_list_subscribers() where out_owner_id = %L and out_plan_code = 'starter' and out_status = 'active'$f$, L1), 'aal2'), 1::bigint, 'the landlord list shows the change');

  -- a change clears a pending "will not renew" flag
  update public.subscriptions set cancels_at_period_end = true where owner_id = L1;
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, 'Upgraded for one month free')$f$, L1), 'aal2'), 'OK', 'a second change works');
  perform test.is((select cancels_at_period_end from public.subscriptions where owner_id = L1), false, 'a pending cancel flag is cleared');
  perform test.is((select current_period_end is null from public.subscriptions where owner_id = L1), true, 'an empty end date is stored as empty');

  -- cancelling a landlord: no agent can stay active, and the landlord can no longer record payments
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'starter', 'cancelled', now(), 'Asked to close the account')$f$, L1), 'aal2'), 'OK', 'an admin cancels a landlord');
  perform test.is((select count(*) from public.agent_assignments where owner_id = L1 and status = 'active'), 0::bigint, 'a cancelled landlord keeps no active agent');
  perform test.is(app.owner_active(L1), false, 'a cancelled landlord is not active');

  -- a landlord whose Paystack subscription is cancelled can be changed
  update public.subscriptions set status = 'cancelled' where owner_id = L2;
  perform test.is(test.try(AD, format($f$select * from public.admin_set_subscription(%L, 'growth', 'active', null, 'Paystack subscription ended, comped')$f$, L2), 'aal2'), 'OK', 'once the Paystack subscription is cancelled the admin may change it');

  -- the log is permanent and the landlord cannot read or change it
  perform test.is(test.q(L1, 'select 1 from public.admin_actions'), 0::bigint, 'a landlord cannot read the admin log');
  perform test.fails(test.try(L1, $f$update public.subscriptions set plan_code = 'portfolio', status = 'active' where owner_id = auth.uid()$f$), 'a landlord cannot write their own subscription');
end $$;

select 'admin override checks passed' as result;

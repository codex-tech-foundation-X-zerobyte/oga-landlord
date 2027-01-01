-- Migration 0035: in-app messaging only where a real relationship exists, and the Ads page
-- (submit pending, admin approves, expiry hides). Run after 01-32. Local or scratch database only.

-- L1 landlord with property Msg Court (+ Msg Annex); L2 unrelated landlord.
-- AG1 assigned to L1/Msg Court; AG3 assigned to L1/Msg Annex only; AGALL assigned to L1 for all
-- properties; AGREV's assignment from L1 is revoked; AG2 works for L2.
-- T1 portal tenant of L1 on Msg Court; T3 tenant of L1 with portal access off; T2 portal tenant of L2.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('33000000-0000-0000-0000-000000000001', 'm33.l1@example.test', '{}', '{"role":"landlord","full_name":"Msg Landlord One"}'),
 ('33000000-0000-0000-0000-000000000002', 'm33.l2@example.test', '{}', '{"role":"landlord","full_name":"Msg Landlord Two"}'),
 ('33000000-0000-0000-0000-000000000003', 'm33.ag1@example.test', '{}', '{"role":"agent","full_name":"Msg Agent One"}'),
 ('33000000-0000-0000-0000-000000000004', 'm33.ag2@example.test', '{}', '{"role":"agent","full_name":"Msg Agent Two"}'),
 ('33000000-0000-0000-0000-000000000005', 'm33.t1@example.test', '{"role":"tenant"}', '{"full_name":"Msg Tenant One"}'),
 ('33000000-0000-0000-0000-000000000006', 'm33.t2@example.test', '{"role":"tenant"}', '{"full_name":"Msg Tenant Two"}'),
 ('33000000-0000-0000-0000-000000000007', 'm33.ag3@example.test', '{}', '{"role":"agent","full_name":"Msg Agent Three"}'),
 ('33000000-0000-0000-0000-000000000008', 'm33.t3@example.test', '{"role":"tenant"}', '{"full_name":"Msg Tenant Three"}'),
 ('33000000-0000-0000-0000-000000000009', 'm33.adm@example.test', '{}', '{"full_name":"Msg Admin"}'),
 ('33000000-0000-0000-0000-00000000000a', 'm33.agall@example.test', '{}', '{"role":"agent","full_name":"Msg Agent All"}'),
 ('33000000-0000-0000-0000-00000000000b', 'm33.agrev@example.test', '{}', '{"role":"agent","full_name":"Msg Agent Revoked"}');
insert into public.admins (user_id) values ('33000000-0000-0000-0000-000000000009');

insert into public.properties (id, owner_id, name, address, state, created_by) values
 ('33100000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', 'Msg Court', '1 Msg Rd', 'Enugu', '33000000-0000-0000-0000-000000000001'),
 ('33100000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000001', 'Msg Annex', '2 Msg Rd', 'Enugu', '33000000-0000-0000-0000-000000000001'),
 ('33100000-0000-0000-0000-000000000003', '33000000-0000-0000-0000-000000000002', 'Other Msg Court', '3 Msg Rd', 'Lagos', '33000000-0000-0000-0000-000000000002');
insert into public.units (id, owner_id, property_id, label, rent_kobo, rent_cycle) values
 ('33200000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', '33100000-0000-0000-0000-000000000001', 'Flat 1', 60000000, 'annual'),
 ('33200000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000002', '33100000-0000-0000-0000-000000000003', 'Flat 9', 90000000, 'annual');
insert into public.tenants (id, owner_id, full_name, user_id, portal_access) values
 ('33300000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', 'Msg Tenant One', '33000000-0000-0000-0000-000000000005', true),
 ('33300000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000002', 'Msg Tenant Two', '33000000-0000-0000-0000-000000000006', true),
 ('33300000-0000-0000-0000-000000000003', '33000000-0000-0000-0000-000000000001', 'Msg Tenant Three', '33000000-0000-0000-0000-000000000008', false);
insert into public.leases (id, owner_id, property_id, unit_id, tenant_id, start_date, end_date, rent_kobo, rent_cycle) values
 ('33400000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000001', '33100000-0000-0000-0000-000000000001', '33200000-0000-0000-0000-000000000001', '33300000-0000-0000-0000-000000000001', '2026-01-01', '2026-12-31', 60000000, 'annual'),
 ('33400000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000002', '33100000-0000-0000-0000-000000000003', '33200000-0000-0000-0000-000000000002', '33300000-0000-0000-0000-000000000002', '2026-01-01', '2026-12-31', 90000000, 'annual');
insert into public.agent_assignments (owner_id, agent_id, property_id, status) values
 ('33000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000003', '33100000-0000-0000-0000-000000000001', 'active'),
 ('33000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-000000000007', '33100000-0000-0000-0000-000000000002', 'active'),
 ('33000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-00000000000a', null, 'active'),
 ('33000000-0000-0000-0000-000000000002', '33000000-0000-0000-0000-000000000004', '33100000-0000-0000-0000-000000000003', 'active'),
 ('33000000-0000-0000-0000-000000000001', '33000000-0000-0000-0000-00000000000b', null, 'revoked');

-- runs a statement as the signed-out visitor; 'OK' or the error text
create or replace function pg_temp.anon_try_33(q text) returns text language plpgsql as $$
begin set local role anon; execute q; reset role; return 'OK'; exception when others then reset role; return sqlerrm; end $$;
-- test.val with an assurance level, for admin functions that return an id
create or replace function pg_temp.val_aal_33(uid uuid, q text, aal text) returns text language plpgsql as $$
declare v text;
begin
  perform test.as_user(uid, aal);
  begin execute q into v; exception when others then reset role; raise; end;
  reset role; return v;
end $$;

-- 1. contacts list exactly the people each person may message
do $$
declare
  L1 uuid := '33000000-0000-0000-0000-000000000001'; L2 uuid := '33000000-0000-0000-0000-000000000002';
  AG1 uuid := '33000000-0000-0000-0000-000000000003'; AG2 uuid := '33000000-0000-0000-0000-000000000004';
  T1 uuid := '33000000-0000-0000-0000-000000000005'; T2 uuid := '33000000-0000-0000-0000-000000000006';
  AG3 uuid := '33000000-0000-0000-0000-000000000007'; T3 uuid := '33000000-0000-0000-0000-000000000008';
  AGALL uuid := '33000000-0000-0000-0000-00000000000a'; AGREV uuid := '33000000-0000-0000-0000-00000000000b';
begin
  perform test.is(test.q(L1, 'select 1 from public.my_message_contacts()'), 4::bigint,
    'landlord contacts: portal tenant plus three assigned agents');
  perform test.is(test.q(L1, format($f$select 1 from public.my_message_contacts()
    where out_user_id = %L and out_role = 'tenant' and out_context = 'Msg Court'$f$, T1)), 1::bigint,
    'landlord sees the tenant with the property as context');
  perform test.is(test.q(L1, format('select 1 from public.my_message_contacts() where out_user_id in (%L, %L, %L, %L)', T2, AG2, T3, AGREV)),
    0::bigint, 'landlord does not see the other landlord''s tenant/agent, portal-off tenant or revoked agent');
  perform test.is(test.q(T1, 'select 1 from public.my_message_contacts()'), 3::bigint,
    'tenant contacts: landlord plus the two agents covering the property');
  perform test.is(test.q(T1, format('select 1 from public.my_message_contacts() where out_user_id in (%L, %L, %L)', L1, AG1, AGALL)),
    3::bigint, 'tenant sees landlord, property agent and all-properties agent');
  perform test.is(test.q(T1, format('select 1 from public.my_message_contacts() where out_user_id = %L', AG3)), 0::bigint,
    'tenant does not see the agent assigned to a different property');
  perform test.is(test.q(AG1, 'select 1 from public.my_message_contacts()'), 2::bigint,
    'agent contacts: the landlord and the tenant on the covered property');
  perform test.is(test.q(AG3, 'select 1 from public.my_message_contacts()'), 1::bigint,
    'agent for the annex sees only the landlord, no tenant');
  perform test.is(test.q(L2, 'select 1 from public.my_message_contacts()'), 2::bigint,
    'second landlord contacts: own tenant and own agent');
  perform test.is(test.q(T3, 'select 1 from public.my_message_contacts()'), 0::bigint,
    'portal-off tenant has no contacts');
  perform test.is(test.q(AGREV, 'select 1 from public.my_message_contacts()'), 0::bigint,
    'revoked agent has no contacts');
end $$;

-- 2. starting a conversation without a relationship is refused, in every direction
do $$
declare
  L1 uuid := '33000000-0000-0000-0000-000000000001'; L2 uuid := '33000000-0000-0000-0000-000000000002';
  AG1 uuid := '33000000-0000-0000-0000-000000000003'; AG2 uuid := '33000000-0000-0000-0000-000000000004';
  T1 uuid := '33000000-0000-0000-0000-000000000005'; T2 uuid := '33000000-0000-0000-0000-000000000006';
  AG3 uuid := '33000000-0000-0000-0000-000000000007'; T3 uuid := '33000000-0000-0000-0000-000000000008';
  ADM uuid := '33000000-0000-0000-0000-000000000009'; AGREV uuid := '33000000-0000-0000-0000-00000000000b';
begin
  perform test.fails(test.try(L1, format('select public.start_conversation(%L)', T2)), 'landlord messages another landlord''s tenant');
  perform test.fails(test.try(L2, format('select public.start_conversation(%L)', T1)), 'other landlord messages my tenant');
  perform test.fails(test.try(L1, format('select public.start_conversation(%L)', L2)), 'landlord messages an unrelated landlord');
  perform test.fails(test.try(AG1, format('select public.start_conversation(%L)', AG3)), 'agent messages another agent');
  perform test.fails(test.try(T1, format('select public.start_conversation(%L)', T2)), 'tenant messages another tenant');
  perform test.fails(test.try(AG3, format('select public.start_conversation(%L)', T1)), 'agent for a different property messages the tenant');
  perform test.fails(test.try(T1, format('select public.start_conversation(%L)', AG3)), 'tenant messages an agent who does not cover the property');
  perform test.fails(test.try(AG2, format('select public.start_conversation(%L)', T1)), 'another landlord''s agent messages the tenant');
  perform test.fails(test.try(L1, format('select public.start_conversation(%L)', T3)), 'landlord messages a portal-off tenant');
  perform test.fails(test.try(T3, format('select public.start_conversation(%L)', L1)), 'portal-off tenant messages the landlord');
  perform test.fails(test.try(AGREV, format('select public.start_conversation(%L)', L1)), 'revoked agent messages the landlord');
  perform test.fails(test.try(L1, format('select public.start_conversation(%L)', AGREV)), 'landlord messages a revoked agent');
  perform test.fails(test.try(L1, format('select public.start_conversation(%L)', L1)), 'nobody messages themselves');
  perform test.fails(test.try(L1, $q$select public.start_conversation('33000000-0000-0000-0000-0000000000ff')$q$), 'nobody messages a person who does not exist');
  perform test.fails(test.try(ADM, format('select public.start_conversation(%L)', L1), 'aal2'), 'an admin has no messaging relationship');
end $$;

-- 3. the three allowed pairings can start, exchange messages, and unread counts are right
do $$
declare
  L1 uuid := '33000000-0000-0000-0000-000000000001'; L2 uuid := '33000000-0000-0000-0000-000000000002';
  AG1 uuid := '33000000-0000-0000-0000-000000000003';
  T1 uuid := '33000000-0000-0000-0000-000000000005'; T2 uuid := '33000000-0000-0000-0000-000000000006';
  AG3 uuid := '33000000-0000-0000-0000-000000000007'; ADM uuid := '33000000-0000-0000-0000-000000000009';
  c_lt text; c_la text; c_at text;
begin
  c_lt := test.val(L1, format('select public.start_conversation(%L)::text', T1));
  c_la := test.val(L1, format('select public.start_conversation(%L)::text', AG1));
  c_at := test.val(AG1, format('select public.start_conversation(%L)::text', T1));
  perform test.is(test.val(T1, format('select public.start_conversation(%L)::text', L1)), c_lt,
    'starting from the other side returns the same landlord-tenant chat');
  perform test.is(test.val(AG1, format('select public.start_conversation(%L)::text', L1)), c_la,
    'starting from the other side returns the same landlord-agent chat');
  perform test.is(test.val(T1, format('select public.start_conversation(%L)::text', AG1)), c_at,
    'starting from the other side returns the same agent-tenant chat');
  perform test.is((select count(*) from public.conversations
                    where user_a = least(L1, T1) and user_b = greatest(L1, T1)), 1::bigint,
    'a pair has exactly one conversation row');

  -- landlord <-> tenant exchange and unread counts
  perform test.is(test.try(L1, format($f$select public.send_message(%L, 'Hello tenant')$f$, c_lt)), 'OK',
    'landlord messages the tenant');
  perform test.is(test.val(T1, 'select public.my_unread_messages()::text'), '1', 'tenant has one unread');
  perform test.is(test.val(L1, 'select public.my_unread_messages()::text'), '0', 'sender has no unread from own message');
  perform test.is(test.q(T1, format($f$select 1 from public.my_conversations()
    where out_conversation_id = %L and out_other_id = %L and out_other_name = 'Msg Landlord One'
      and out_other_role = 'landlord' and out_last_message_body = 'Hello tenant'
      and out_last_message_at is not null and out_unread_count = 1$f$, c_lt, L1)), 1::bigint,
    'tenant chat list shows landlord, preview and unread count');
  perform test.is(test.try(T1, format($f$select public.send_message(%L, 'Hello landlord')$f$, c_lt)), 'OK',
    'tenant replies to the landlord');
  perform test.is(test.val(L1, 'select public.my_unread_messages()::text'), '1', 'landlord now has one unread');
  perform test.is(test.val(L1, format('select public.mark_conversation_read(%L)::text', c_lt)), '1',
    'marking read reports the one message marked');
  perform test.is(test.val(L1, 'select public.my_unread_messages()::text'), '0', 'landlord unread clears');
  perform test.is(test.val(T1, 'select public.my_unread_messages()::text'), '1',
    'the other person''s unread is untouched by my mark-read');
  perform test.is(test.val(L1, format('select public.mark_conversation_read(%L)::text', c_lt)), '0',
    'marking read again marks nothing');
  perform test.is(test.val(T1, format('select public.mark_conversation_read(%L)::text', c_lt)), '1',
    'tenant marks the landlord''s message read');
  perform test.is(test.val(T1, 'select public.my_unread_messages()::text'), '0', 'tenant unread clears');

  -- landlord <-> agent exchange
  perform test.is(test.try(AG1, format($f$select public.send_message(%L, 'Agent here')$f$, c_la)), 'OK',
    'agent messages the landlord');
  perform test.is(test.try(L1, format($f$select public.send_message(%L, 'Thanks agent')$f$, c_la)), 'OK',
    'landlord replies to the agent');
  perform test.is(test.val(L1, 'select public.my_unread_messages()::text'), '1', 'landlord unread from the agent');
  perform test.is(test.val(AG1, 'select public.my_unread_messages()::text'), '1', 'agent unread from the landlord');

  -- agent <-> tenant exchange
  perform test.is(test.try(AG1, format($f$select public.send_message(%L, 'Rent reminder')$f$, c_at)), 'OK',
    'agent messages the tenant on the covered property');
  perform test.is(test.try(AG1, format($f$select public.send_message(%L, 'Second note')$f$, c_at)), 'OK',
    'agent sends a second message');
  perform test.is(test.try(T1, format($f$select public.send_message(%L, 'Noted, thanks')$f$, c_at)), 'OK',
    'tenant replies to the agent');
  perform test.is(test.val(T1, 'select public.my_unread_messages()::text'), '2', 'tenant has two unread from the agent');
  perform test.is(test.val(AG1, 'select public.my_unread_messages()::text'), '2',
    'agent unread totals across both chats');
  perform test.is(test.q(AG1, format($f$select 1 from public.my_conversations()
    where out_conversation_id = %L and out_other_role = 'tenant'
      and out_last_message_body = 'Noted, thanks' and out_unread_count = 1$f$, c_at)), 1::bigint,
    'agent chat list shows the tenant chat preview and unread count');
  perform test.is((select last_message_at from public.conversations where id = c_at::uuid),
                  (select max(created_at) from public.messages where conversation_id = c_at::uuid),
    'last_message_at follows the newest message');

  -- outsiders cannot read, join or mark read in someone else's chat
  perform test.is(test.q(L2, format('select 1 from public.conversations where id = %L', c_lt)), 0::bigint,
    'unrelated landlord cannot see the conversation');
  perform test.is(test.q(L2, format('select 1 from public.messages where conversation_id = %L', c_lt)), 0::bigint,
    'unrelated landlord cannot read the messages');
  perform test.is(test.q(AG3, format('select 1 from public.messages where conversation_id = %L', c_at)), 0::bigint,
    'agent for another property cannot read the agent-tenant messages');
  perform test.is(test.q(T2, format('select 1 from public.conversations where id = %L', c_at)), 0::bigint,
    'another tenant cannot see the conversation');
  perform test.is(test.q(ADM, 'select 1 from public.conversations', 'aal2'), 0::bigint,
    'an admin cannot read conversations');
  perform test.is(test.q(ADM, 'select 1 from public.messages', 'aal2'), 0::bigint,
    'an admin cannot read messages');
  perform test.fails(test.try(L2, format($f$select public.send_message(%L, 'Let me in')$f$, c_lt)),
    'unrelated landlord cannot post into the chat');
  perform test.fails(test.try(AG3, format($f$select public.send_message(%L, 'Let me in')$f$, c_at)),
    'agent for another property cannot post into the chat');
  perform test.fails(test.try(T2, format($f$select public.send_message(%L, 'Let me in')$f$, c_lt)),
    'another tenant cannot post into the chat');
  perform test.fails(test.try(L2, format('select public.mark_conversation_read(%L)', c_lt)),
    'unrelated landlord cannot mark the chat read');
  perform test.is(test.val(T1, 'select public.my_unread_messages()::text'), '2',
    'failed outsider mark-read changed nothing');

  -- the tables themselves are read-only through the API; writes go through the functions
  perform test.fails(test.try(L1, format($f$insert into public.messages (conversation_id, sender_id, body)
    values (%L, %L, 'direct')$f$, c_lt, L1)), 'direct message insert is refused');
  perform test.fails(test.try(L1, format('insert into public.conversations (user_a, user_b) values (%L, %L)',
    least(L1, L2), greatest(L1, L2))), 'direct conversation insert is refused');
  perform test.fails(test.try(L1, $q$update public.messages set body = 'edited'$q$), 'messages cannot be edited');
  perform test.fails(test.try(L1, $q$update public.messages set read_at = now()$q$), 'read_at cannot be set directly');
  perform test.fails(test.try(L1, $q$delete from public.messages$q$), 'messages cannot be deleted');
  perform test.fails(test.try(L1, $q$update public.conversations set last_message_at = now()$q$),
    'conversations cannot be edited directly');
  perform test.fails(test.try(L1, format($f$select public.send_message(%L, '   ')$f$, c_lt)), 'a blank message is refused');
  perform test.fails(test.try(L1, format($f$select public.send_message(%L, repeat('x', 2001))$f$, c_lt)),
    'a message over 2000 characters is refused');
  perform test.fails(pg_temp.anon_try_33('select 1 from public.conversations'), 'signed-out visitor sees no conversations');
  perform test.fails(pg_temp.anon_try_33('select 1 from public.messages'), 'signed-out visitor sees no messages');
  perform test.fails(pg_temp.anon_try_33(format('select public.start_conversation(%L)', T1)),
    'signed-out visitor cannot start a conversation');
  perform test.fails(pg_temp.anon_try_33('select public.my_unread_messages()'), 'signed-out visitor has no unread count');
end $$;

-- 4. losing the relationship stops new messages but keeps the history readable
do $$
declare
  L1 uuid := '33000000-0000-0000-0000-000000000001';
  T1 uuid := '33000000-0000-0000-0000-000000000005';
  AGALL uuid := '33000000-0000-0000-0000-00000000000a';
  c text;
begin
  c := test.val(AGALL, format('select public.start_conversation(%L)::text', T1));
  perform test.is(test.try(AGALL, format($f$select public.send_message(%L, 'All-properties agent here')$f$, c)), 'OK',
    'all-properties agent messages the tenant');
  update public.agent_assignments set status = 'revoked' where owner_id = L1 and agent_id = AGALL;
  perform test.fails(test.try(AGALL, format($f$select public.send_message(%L, 'Still here?')$f$, c)),
    'revoked agent cannot keep sending');
  perform test.fails(test.try(T1, format($f$select public.send_message(%L, 'Hello?')$f$, c)),
    'tenant cannot keep sending to a revoked agent');
  perform test.is(test.q(AGALL, format('select 1 from public.messages where conversation_id = %L', c)), 1::bigint,
    'the old message stays readable after revoking');
  update public.agent_assignments set status = 'active' where owner_id = L1 and agent_id = AGALL;
end $$;

-- 5. ads: submit pending, invisible to others, admin approves, expiry hides
do $$
declare
  L1 uuid := '33000000-0000-0000-0000-000000000001'; L2 uuid := '33000000-0000-0000-0000-000000000002';
  T1 uuid := '33000000-0000-0000-0000-000000000005'; ADM uuid := '33000000-0000-0000-0000-000000000009';
  ad1 text; ad2 text; house text;
begin
  ad1 := test.val(L1, format($f$insert into public.ads (title, body, category, contact, submitted_by)
    values ('Two-bed in Msg Court', 'Clean flat, water running.', 'property', 'Call 08030000001', %L)
    returning id::text$f$, L1));
  perform test.is((select status from public.ads where id = ad1::uuid), 'pending', 'a submitted ad starts pending');
  perform test.is((select approved_at is null and expires_at is null from public.ads where id = ad1::uuid), true,
    'a pending ad has no approval or expiry stamps');
  perform test.is(test.q(L1, format('select 1 from public.ads where id = %L', ad1)), 1::bigint,
    'the submitter sees their own pending ad');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad1)), 0::bigint,
    'another user cannot see the pending ad');
  perform test.is(test.q(T1, format('select 1 from public.ads where id = %L', ad1)), 0::bigint,
    'a tenant cannot see the pending ad either');
  perform test.fails(pg_temp.anon_try_33('select 1 from public.ads'), 'signed-out visitor sees no ads');

  -- the submitter cannot approve, extend, edit, delete or submit as someone else
  perform test.fails(test.try(L1, format($f$insert into public.ads (title, body, category, contact, submitted_by, status)
    values ('Sneaky', 'Already live', 'other', 'x', %L, 'active')$f$, L1)), 'submitter cannot set the status on insert');
  perform test.fails(test.try(L1, format($f$insert into public.ads (title, body, category, contact, submitted_by)
    values ('Forged', 'Not mine', 'other', 'x', %L)$f$, L2)), 'submitter cannot submit as someone else');
  perform test.fails(test.try(L1, format($f$update public.ads set status = 'active' where id = %L$f$, ad1)),
    'submitter cannot approve their own ad');
  perform test.fails(test.try(L1, format('delete from public.ads where id = %L', ad1)), 'submitter cannot delete an ad');
  perform test.fails(test.try(L1, format($f$insert into public.ads (title, body, category, contact, submitted_by)
    values ('Bad category', 'Nope', 'crypto', 'x', %L)$f$, L1)), 'an unknown category is refused');

  -- admin functions refuse everyone else, and an admin without two-step sign-in
  perform test.fails(test.try(L1, 'select 1 from public.admin_list_ads()'), 'a normal user cannot list ads as admin');
  perform test.fails(test.try(ADM, 'select 1 from public.admin_list_ads()', 'aal1'),
    'an admin without two-step sign-in cannot list ads');
  perform test.fails(test.try(L1, format($f$select public.admin_set_ad_status(%L, 'active')$f$, ad1)),
    'a normal user cannot approve an ad');
  perform test.fails(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'active')$f$, ad1), 'aal1'),
    'an admin without two-step sign-in cannot approve an ad');
  perform test.fails(test.try(L1, $q$select public.admin_create_ad('House', 'Body', 'other', 'x')$q$),
    'a normal user cannot create a live ad');
  perform test.is(test.q(ADM, format($f$select 1 from public.admin_list_ads('pending') where out_id = %L$f$, ad1), 'aal2'),
    1::bigint, 'admin with two-step sees the pending ad');
  perform test.fails(test.try(ADM, $q$select 1 from public.admin_list_ads('bogus')$q$, 'aal2'),
    'listing an unknown ad state is refused');

  -- approval makes it visible, with an expiry
  perform test.is(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'active', 30)$f$, ad1), 'aal2'), 'OK',
    'admin approves the ad');
  perform test.is((select status = 'active' and approved_at is not null
                     and expires_at > now() + interval '29 days' and expires_at < now() + interval '31 days'
                    from public.ads where id = ad1::uuid), true, 'approval stamps approved_at and a 30-day expiry');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad1)), 1::bigint,
    'an approved ad is visible to other users');
  perform test.is(test.q(T1, format('select 1 from public.ads where id = %L', ad1)), 1::bigint,
    'an approved ad is visible to tenants');

  -- expiry hides it again, however it expires
  perform test.is(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'expired')$f$, ad1), 'aal2'), 'OK',
    'admin expires the ad');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad1)), 0::bigint,
    'an expired ad is hidden from other users');
  perform test.is(test.q(L1, format('select 1 from public.ads where id = %L', ad1)), 1::bigint,
    'the submitter still sees their expired ad');
  perform test.is(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'active', null)$f$, ad1), 'aal2'), 'OK',
    'admin re-approves with no expiry');
  perform test.is((select expires_at is null from public.ads where id = ad1::uuid), true, 'no expiry is stored as null');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad1)), 1::bigint, 'the ad is visible again');
  update public.ads set expires_at = now() - interval '1 day' where id = ad1::uuid;
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad1)), 0::bigint,
    'an active ad past its expiry date is hidden');
  perform test.is(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'active', 10)$f$, ad1), 'aal2'), 'OK',
    'admin approves it again for ten days');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad1)), 1::bigint, 'and it is visible again');

  -- rejection, a tenant submission, and a house ad created live by the admin
  ad2 := test.val(L2, format($f$insert into public.ads (title, body, category, contact, submitted_by)
    values ('Moving van', 'We move anything.', 'moving', 'Call 08030000002', %L) returning id::text$f$, L2));
  perform test.is(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'rejected')$f$, ad2), 'aal2'), 'OK',
    'admin rejects an ad');
  perform test.is(test.q(L1, format('select 1 from public.ads where id = %L', ad2)), 0::bigint,
    'a rejected ad is hidden from other users');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', ad2)), 1::bigint,
    'the submitter sees their rejected ad');
  perform test.is(test.q(ADM, format($f$select 1 from public.admin_list_ads('rejected') where out_id = %L$f$, ad2), 'aal2'),
    1::bigint, 'admin can list rejected ads');

  perform test.is(test.try(T1, format($f$insert into public.ads (title, body, category, contact, submitted_by)
    values ('Sofa for sale', 'Barely used.', 'furnishing', 'Call 08030000003', %L)$f$, T1)), 'OK',
    'a tenant may submit an ad too');

  house := pg_temp.val_aal_33(ADM,
    $q$select public.admin_create_ad('Oga Landlord tips', 'Pay rent on time.', 'other', 'In the app')::text$q$, 'aal2');
  perform test.is((select status = 'active' and approved_at is not null and submitted_by is null
                    from public.ads where id = house::uuid), true,
    'an admin-created ad is live at once, with no submitter profile');
  perform test.is(test.q(L2, format('select 1 from public.ads where id = %L', house)), 1::bigint,
    'a house ad is visible to signed-in users');
  perform test.fails(test.try(ADM, $q$select public.admin_create_ad('Bad', 'Body', 'crypto', 'x')$q$, 'aal2'),
    'an admin ad with an unknown category is refused');
  perform test.fails(test.try(ADM, $q$select public.admin_set_ad_status('33500000-0000-0000-0000-000000000001', 'active')$q$, 'aal2'),
    'setting the status of an ad that does not exist is refused');
  perform test.fails(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'bogus')$f$, ad1), 'aal2'),
    'setting an unknown ad status is refused');
  perform test.fails(test.try(ADM, format($f$select public.admin_set_ad_status(%L, 'active', 0)$f$, ad1), 'aal2'),
    'approving for zero days is refused');
  perform test.fails(pg_temp.anon_try_33('select 1 from public.admin_list_ads()'),
    'signed-out visitor cannot list ads as admin');
  perform test.is((select count(*) >= 3 from public.admin_actions
                    where action in ('ad_status_set', 'ad_created')), true,
    'admin ad changes are written to the admin log');
end $$;

select 'messaging and ads checks passed' as result;

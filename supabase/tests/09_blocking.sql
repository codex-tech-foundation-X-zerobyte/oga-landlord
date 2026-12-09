-- Blocking from the app, by Connect ID. Run after 01-08. Local or scratch database only.

insert into auth.users (id, raw_user_meta_data) values
 ('a9000000-0000-0000-0000-0000000000a9', '{"role":"landlord","full_name":"Block Landlord"}'),
 ('b9000000-0000-0000-0000-0000000000b9', '{"role":"landlord","full_name":"Stranger Landlord"}'),
 ('c9100000-0000-0000-0000-0000000000c1', '{"role":"agent","full_name":"Pushy Agent"}'),
 ('c9200000-0000-0000-0000-0000000000c2', '{"role":"agent","full_name":"Fine Agent"}'),
 ('d9000000-0000-0000-0000-0000000000d9', '{"role":"agent","full_name":"Never Met Agent"}');

do $$
declare L uuid := 'a9000000-0000-0000-0000-0000000000a9'; S uuid := 'b9000000-0000-0000-0000-0000000000b9';
        P uuid := 'c9100000-0000-0000-0000-0000000000c1'; F uuid := 'c9200000-0000-0000-0000-0000000000c2'; N uuid := 'd9000000-0000-0000-0000-0000000000d9';
        lid text; pid text; fid text; nid text; req uuid;
begin
  select connect_id into lid from public.profiles where user_id = L;
  select connect_id into pid from public.profiles where user_id = P;
  select connect_id into fid from public.profiles where user_id = F;
  select connect_id into nid from public.profiles where user_id = N;

  -- two agents ask the landlord; the landlord approves one and blocks the other
  req := test.val(P, format($f$select public.send_connection_request(%L)$f$, lid))::uuid;
  perform test.is(test.q(L, format('select 1 from public.list_connection_requests() where id = %L and status = ''pending''', req)), 1::bigint, 'the pushy agent request is pending');
  perform test.is(test.try(L, format($f$select public.block_connect_id(%L)$f$, pid)), 'OK', 'landlord blocks the agent who asked');
  perform test.is(test.q(L, format('select 1 from public.list_connection_requests() where id = %L and status = ''cancelled''', req)), 1::bigint, 'blocking cancelled the pending request');
  perform test.is(test.q(P, format($f$select 1 from public.lookup_connect_id(%L)$f$, lid)), 0::bigint, 'the blocked agent can no longer find the landlord');
  perform test.fails(test.try(P, format($f$select public.send_connection_request(%L)$f$, lid)), 'and cannot send another request');
  perform test.is(test.q(L, format($f$select 1 from public.lookup_connect_id(%L)$f$, pid)), 1::bigint, 'the landlord can still look the agent up (blocks are one way)');

  -- the list shows a masked name, never a full one
  perform test.is(test.q(L, 'select 1 from public.list_my_blocks()'), 1::bigint, 'the landlord sees one blocked person');
  perform test.is(test.val(L, 'select connect_id from public.list_my_blocks()'), pid, 'identified by Connect ID');
  perform test.is(test.val(L, 'select (display_name <> ''Pushy Agent'')::text from public.list_my_blocks()'), 'true', 'the name is masked');
  perform test.is(test.q(P, 'select 1 from public.list_my_blocks()'), 0::bigint, 'the blocked person sees nothing about it');

  -- blocking ends a live connection too
  req := test.val(F, format($f$select public.send_connection_request(%L)$f$, lid))::uuid;
  perform test.is(test.try(L, format($f$select public.respond_connection_request(%L, true)$f$, req)), 'OK', 'landlord approves the fine agent');
  perform test.is(test.q(F, 'select 1 from public.list_my_connections()'), 1::bigint, 'the fine agent is connected');
  perform test.is(test.try(F, format($f$select public.block_connect_id(%L)$f$, lid)), 'OK', 'the agent blocks the landlord (it goes both ways)');
  perform test.is(test.q(F, 'select 1 from public.list_my_connections()'), 0::bigint, 'blocking ended the connection');
  perform test.is(test.q(L, format($f$select 1 from public.lookup_connect_id(%L)$f$, fid)), 0::bigint, 'and now the landlord cannot find the agent');

  -- limits
  perform test.fails(test.try(L, format($f$select public.block_connect_id(%L)$f$, nid)), 'cannot block someone you never dealt with');
  perform test.fails(test.try(L, $f$select public.block_connect_id('OGA-A-NOTREAL1')$f$), 'cannot block an unknown ID');
  perform test.fails(test.try(L, format($f$select public.block_connect_id(%L)$f$, lid)), 'cannot block yourself');
  perform test.fails(test.try(S, format($f$select public.block_connect_id(%L)$f$, pid)), 'a stranger cannot block on someone else behalf');
  perform test.is(test.q(S, 'select 1 from public.list_my_blocks()'), 0::bigint, 'and sees none of this');

  -- unblocking
  perform test.is(test.try(L, format($f$select public.unblock_connect_id(%L)$f$, pid)), 'OK', 'landlord unblocks');
  perform test.is(test.q(L, 'select 1 from public.list_my_blocks()'), 0::bigint, 'the blocked list is empty again');
  perform test.is(test.q(P, format($f$select 1 from public.lookup_connect_id(%L)$f$, lid)), 1::bigint, 'the agent can find the landlord again');
  perform test.is(test.try(S, format($f$select public.unblock_connect_id(%L)$f$, pid)), 'OK', 'unblocking someone you never blocked does nothing');
  perform test.is(test.q(F, 'select 1 from public.list_my_blocks()'), 1::bigint, 'the agent own block is untouched by the landlord unblocking');
end $$;

select 'ALL BLOCKING TESTS PASSED' as result;

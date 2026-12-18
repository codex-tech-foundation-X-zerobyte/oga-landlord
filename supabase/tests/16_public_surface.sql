-- What a stranger (signed out) can reach. This must stay tiny: the list of states, and nothing else.
-- A new migration that accidentally opens a table or function to the public fails here. scripts/check-live.mjs
-- makes the same claim about a deployed project, from outside.

do $$
declare r record; n int;
begin
  -- tables and views
  for r in select c.relname, c.relkind from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') order by 1 loop
    if r.relname = 'states' then
      perform test.is(has_table_privilege('anon', 'public.states', 'select'), true, 'a stranger may read the list of states');
    else
      perform test.is(has_table_privilege('anon', format('public.%I', r.relname), 'select'), false, 'a stranger cannot read ' || r.relname);
    end if;
    perform test.is(has_table_privilege('anon', format('public.%I', r.relname), 'insert') or has_table_privilege('anon', format('public.%I', r.relname), 'update')
                    or has_table_privilege('anon', format('public.%I', r.relname), 'delete'), false, 'a stranger cannot change ' || r.relname);
  end loop;
  -- functions
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public';
  perform test.is(n >= 35, true, 'the check sees the public functions (' || n || ')');
  perform test.is((select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                    where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')), 0::bigint, 'a stranger can run no public function');
  -- the internal schema is not reachable at all
  perform test.is(has_schema_privilege('anon', 'app', 'usage'), false, 'a stranger cannot even look inside the internal schema, so its functions are out of reach');
  -- storage: nothing for a stranger
  perform test.is(has_table_privilege('anon', 'storage.objects', 'select') or has_table_privilege('anon', 'storage.objects', 'insert'), false, 'a stranger has no access to stored files');
  perform test.is((select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and 'anon' = any(roles)), 0::bigint, 'and no storage rule names a stranger');
  perform test.is((select count(*) from pg_policies where schemaname = 'public' and tablename <> 'states' and 'anon' = any(roles)), 0::bigint, 'no table rule except the list of states names a stranger');
  -- the signed-in role may not run the admin and internal helpers meant for the database itself
  perform test.is((select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                    where s.nspname = 'app' and p.proname in ('require_admin', 'log_admin', 'media_to_orphans', 'template_problems', 'template_known_names', 'template_required_names', 'owner_media_bytes', 'media_owner_for')
                      and has_function_privilege('authenticated', p.oid, 'execute')), 0::bigint, 'signed-in people cannot run the internal admin and media helpers');
end $$;

select 'public surface checks passed' as result;

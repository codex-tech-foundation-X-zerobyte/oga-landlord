-- 0017: agents send reminders in the landlord's own wording.
-- landlord_settings stays readable by the landlord only. This function hands over just the reminder wording (nothing else in that
-- table) to the landlord and to an active agent of that landlord, the same people who may send a reminder (reminders_insert).
-- Returns null when no wording is saved (the standard wording is used) or when the caller has no right to see it.

create function public.get_reminder_template(p_owner uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select s.reminder_template
    from public.landlord_settings s
   where s.owner_id = p_owner
     and (select auth.uid()) is not null
     and (s.owner_id = (select auth.uid()) or app.agent_can_owner(s.owner_id, 'view'))
$$;

revoke all on function public.get_reminder_template(uuid) from public, anon;
grant execute on function public.get_reminder_template(uuid) to authenticated;

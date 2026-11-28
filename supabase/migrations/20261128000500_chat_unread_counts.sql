-- Unread counter per conversation.
-- A message counts as unread when it is not from me and arrived after my
-- last_read_at marker. Runs as the caller so the existing RLS on messages and
-- conversation_members decides what is visible.

create or replace function public.unread_counts()
returns table (conversation_id uuid, unread_count bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select cm.conversation_id, count(m.id)::bigint as unread_count
  from conversation_members cm
  join messages m
    on m.conversation_id = cm.conversation_id
   and m.sender_id is distinct from auth.uid()
   and m.created_at > cm.last_read_at
  where cm.user_id = auth.uid()
  group by cm.conversation_id;
$$;

revoke execute on function public.unread_counts() from public, anon;
grant execute on function public.unread_counts() to authenticated;

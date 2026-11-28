-- GOY BOY chat — Realtime wiring.
-- Run after the schema migration, in the Supabase SQL editor.

-- Postgres Changes for messages. RLS still applies per subscriber, so a client
-- only receives rows from conversations it is a member of.
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- Filters on conversation_id need the full row in the WAL.
alter table public.messages replica identity full;

-- Private broadcast topics (`conv:<uuid>`) for typing indicators. The topic id
-- comes from the browser, so validate the prefix before casting to uuid.
drop policy if exists conv_topic_read on realtime.messages;
create policy conv_topic_read on realtime.messages
  for select to authenticated
  using (
    realtime.topic() like 'conv:%'
    and public.is_member((split_part(realtime.topic(), ':', 2))::uuid)
  );

drop policy if exists conv_topic_write on realtime.messages;
create policy conv_topic_write on realtime.messages
  for insert to authenticated
  with check (
    realtime.topic() like 'conv:%'
    and public.is_member((split_part(realtime.topic(), ':', 2))::uuid)
  );

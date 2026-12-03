-- Second owner account: dihlover88 gets the same panel as oskar.
-- Idempotent, and a no-op while the account does not exist yet.
-- The live database already holds this row; this keeps a rebuilt project the
-- same without anyone having to click through the admin list.

insert into public.app_admins (user_id, note)
select id, 'owner' from public.profiles where username = 'dihlover88'
on conflict (user_id) do update set note = coalesce(public.app_admins.note, excluded.note);

-- OPTIONAL — run this AFTER you have created your own account.
-- Refuses any further sign-ups at the database level, even if "Allow new users
-- to sign up" is accidentally re-enabled in the Supabase dashboard.
-- To undo:  drop trigger if exists reading_room_single_user on auth.users;

create or replace function public.reading_room_block_new_users()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from auth.users) >= 1 then
    raise exception 'The Reading Room is a private, single-user library.';
  end if;
  return new;
end;
$$;

drop trigger if exists reading_room_single_user on auth.users;
create trigger reading_room_single_user
  before insert on auth.users
  for each row execute function public.reading_room_block_new_users();

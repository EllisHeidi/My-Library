-- =============================================================================
-- THE READING ROOM — initial schema
-- Tables, constraints, indexes, Row Level Security, storage buckets & policies.
--
-- Ownership model: every user-owned row carries `user_id`. Child tables reference
-- books/collections through COMPOSITE foreign keys (book_id, user_id), so the
-- database itself refuses a row that points at somebody else's book — RLS is a
-- second, independent line of defence.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles
-- -----------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text check (username is null or char_length(username) between 1 and 60),
  email       text,
  avatar_url  text,                                   -- path inside the private `avatars` bucket
  preferences jsonb not null default '{}'::jsonb,     -- synced app settings (theme, reader, library)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically whenever an auth user is created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, username)
  values (new.id, new.email, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill: if your account was created before this migration ran.
insert into public.profiles (id, email, username)
select id, email, split_part(email, '@', 1) from auth.users
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- books
-- -----------------------------------------------------------------------------
create table public.books (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 500),
  author           text check (author is null or char_length(author) <= 300),
  description      text check (description is null or char_length(description) <= 10000),
  cover_url        text,          -- path inside the private `covers` bucket (signed on demand)
  pdf_storage_path text not null, -- path inside the private `books` bucket
  file_size        bigint not null default 0 check (file_size >= 0),
  total_pages      integer not null default 0 check (total_pages >= 0),
  isbn             text check (isbn is null or isbn ~ '^[0-9Xx\- ]{10,17}$'),
  published_year   integer check (published_year is null or published_year between 0 and 2100),
  favourite        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint books_pdf_path_unique unique (pdf_storage_path),
  constraint books_pdf_path_owner check (split_part(pdf_storage_path, '/', 1) = user_id::text),
  constraint books_cover_path_owner check (cover_url is null or split_part(cover_url, '/', 1) = user_id::text),
  constraint books_id_user_unique unique (id, user_id)  -- target for composite FKs
);

create index books_user_created_idx on public.books (user_id, created_at desc);
create index books_user_title_idx   on public.books (user_id, lower(title));
create index books_user_author_idx  on public.books (user_id, lower(author));
create index books_user_fav_idx     on public.books (user_id) where favourite;

create trigger books_updated_at before update on public.books
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- reading_progress (one row per user + book)
-- -----------------------------------------------------------------------------
create table public.reading_progress (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id             uuid not null,
  current_page        integer not null default 1 check (current_page >= 1),
  progress_percentage numeric(5,2) not null default 0 check (progress_percentage between 0 and 100),
  last_read_at        timestamptz not null default now(),
  completed           boolean not null default false,
  completed_at        timestamptz,
  updated_at          timestamptz not null default now(),
  constraint reading_progress_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id) on delete cascade,
  constraint reading_progress_unique unique (user_id, book_id)
);

create index reading_progress_user_last_read_idx on public.reading_progress (user_id, last_read_at desc);
create index reading_progress_book_idx on public.reading_progress (book_id);

create trigger reading_progress_updated_at before update on public.reading_progress
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- collections
-- -----------------------------------------------------------------------------
create table public.collections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint collections_id_user_unique unique (id, user_id)
);

create unique index collections_user_name_unique on public.collections (user_id, lower(btrim(name)));

create trigger collections_updated_at before update on public.collections
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- book_collections (many-to-many)
-- -----------------------------------------------------------------------------
create table public.book_collections (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id       uuid not null,
  collection_id uuid not null,
  created_at    timestamptz not null default now(),
  constraint book_collections_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id) on delete cascade,
  constraint book_collections_collection_fk foreign key (collection_id, user_id)
    references public.collections (id, user_id) on delete cascade,
  constraint book_collections_unique unique (book_id, collection_id)  -- no duplicate assignments
);

create index book_collections_collection_idx on public.book_collections (collection_id);
create index book_collections_user_idx on public.book_collections (user_id);

-- -----------------------------------------------------------------------------
-- bookmarks
-- -----------------------------------------------------------------------------
create table public.bookmarks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id     uuid not null,
  page_number integer not null check (page_number >= 1),
  note        text check (note is null or char_length(note) <= 2000),
  created_at  timestamptz not null default now(),
  constraint bookmarks_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id) on delete cascade,
  constraint bookmarks_unique_page unique (user_id, book_id, page_number)
);

create index bookmarks_book_idx on public.bookmarks (book_id, page_number);

-- -----------------------------------------------------------------------------
-- notes (page notes, highlights and the reading journal)
--   kind = note | quote | idea | reflection | highlight
--   book_id is optional so journal reflections can stand on their own.
--   For highlights: `quote` holds the selected text, `rects` holds the selection
--   rectangles normalised to the page (0–1), so they render at any zoom level.
-- -----------------------------------------------------------------------------
create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id     uuid,
  page_number integer check (page_number is null or page_number >= 1),
  kind        text not null default 'note' check (kind in ('note', 'quote', 'idea', 'reflection', 'highlight')),
  content     text not null default '' check (char_length(content) <= 20000),
  quote       text check (quote is null or char_length(quote) <= 5000),
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  rects       jsonb check (rects is null or jsonb_typeof(rects) = 'array'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint notes_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id) on delete cascade,
  constraint notes_has_body check (char_length(btrim(content)) > 0 or quote is not null),
  constraint notes_page_needs_book check (page_number is null or book_id is not null)
);

create index notes_user_created_idx on public.notes (user_id, created_at desc);
create index notes_book_page_idx on public.notes (book_id, page_number);

create trigger notes_updated_at before update on public.notes
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- reading_activity (one row per user + book + day; powers statistics)
-- -----------------------------------------------------------------------------
create table public.reading_activity (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_id       uuid not null,
  activity_date date not null,
  pages_read    integer not null default 0 check (pages_read >= 0),
  seconds_read  integer not null default 0 check (seconds_read >= 0),
  updated_at    timestamptz not null default now(),
  constraint reading_activity_book_fk foreign key (book_id, user_id)
    references public.books (id, user_id) on delete cascade,
  constraint reading_activity_unique unique (user_id, book_id, activity_date)
);

create index reading_activity_user_date_idx on public.reading_activity (user_id, activity_date desc);

-- Atomically add pages/seconds to today's activity row (runs as the caller, RLS applies).
create or replace function public.log_reading_activity(
  p_book_id uuid, p_date date, p_pages integer, p_seconds integer
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.reading_activity (user_id, book_id, activity_date, pages_read, seconds_read, updated_at)
  values (auth.uid(), p_book_id, p_date, greatest(p_pages, 0), least(greatest(p_seconds, 0), 86400), now())
  on conflict (user_id, book_id, activity_date) do update
    set pages_read   = public.reading_activity.pages_read + excluded.pages_read,
        seconds_read = least(public.reading_activity.seconds_read + excluded.seconds_read, 86400),
        updated_at   = now();
$$;

revoke execute on function public.log_reading_activity(uuid, date, integer, integer) from public, anon;
grant execute on function public.log_reading_activity(uuid, date, integer, integer) to authenticated;

-- Conflict-aware progress sync. Each device sends the moment it last read; the
-- newest reading position wins, so progress saved offline on one device can never
-- overwrite more recent progress made on another. Returns the authoritative row.
create or replace function public.sync_reading_progress(
  p_book_id uuid,
  p_current_page integer,
  p_progress_percentage numeric,
  p_completed boolean,
  p_last_read_at timestamptz
)
returns public.reading_progress
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_at  timestamptz := least(coalesce(p_last_read_at, now()), now());  -- ignore clocks set in the future
  v_row public.reading_progress;
begin
  insert into public.reading_progress as rp
    (user_id, book_id, current_page, progress_percentage, completed, completed_at, last_read_at)
  values
    (auth.uid(), p_book_id, greatest(p_current_page, 1), least(greatest(p_progress_percentage, 0), 100),
     p_completed, case when p_completed then v_at end, v_at)
  on conflict (user_id, book_id) do update
    set current_page        = excluded.current_page,
        progress_percentage = excluded.progress_percentage,
        completed           = excluded.completed,
        completed_at        = case
                                when excluded.completed and not rp.completed then excluded.last_read_at
                                when excluded.completed then rp.completed_at
                                else null
                              end,
        last_read_at        = excluded.last_read_at
    where rp.last_read_at <= excluded.last_read_at
  returning * into v_row;

  if v_row.id is null then
    -- A newer position already exists (e.g. from another device) — keep it.
    select * into v_row from public.reading_progress
    where user_id = auth.uid() and book_id = p_book_id;
  end if;
  return v_row;
end;
$$;

revoke execute on function public.sync_reading_progress(uuid, integer, numeric, boolean, timestamptz) from public, anon;
grant execute on function public.sync_reading_progress(uuid, integer, numeric, boolean, timestamptz) to authenticated;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles          enable row level security;
alter table public.books             enable row level security;
alter table public.reading_progress  enable row level security;
alter table public.collections       enable row level security;
alter table public.book_collections  enable row level security;
alter table public.bookmarks         enable row level security;
alter table public.notes             enable row level security;
alter table public.reading_activity  enable row level security;

-- The anonymous role never needs these tables.
revoke all on public.profiles, public.books, public.reading_progress, public.collections,
  public.book_collections, public.bookmarks, public.notes, public.reading_activity from anon;

-- profiles: you can see and edit only your own profile.
create policy "profiles: read own"   on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profiles: insert own" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Generic owner policies for every user-owned table.
do $$
declare t text;
begin
  foreach t in array array['books', 'reading_progress', 'collections', 'book_collections', 'bookmarks', 'notes', 'reading_activity']
  loop
    execute format('create policy "%1$s: select own" on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: insert own" on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: update own" on public.%1$I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: delete own" on public.%1$I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- =============================================================================
-- Storage: three PRIVATE buckets, files stored under "<user_id>/..."
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('books',   'books',   false, null,    array['application/pdf']),
  ('covers',  'covers',  false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Only the owner (first folder segment = their user id) may read or write a file.
create policy "reading room: read own files" on storage.objects for select to authenticated
  using (bucket_id in ('books', 'covers', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "reading room: upload own files" on storage.objects for insert to authenticated
  with check (bucket_id in ('books', 'covers', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "reading room: update own files" on storage.objects for update to authenticated
  using (bucket_id in ('books', 'covers', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('books', 'covers', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "reading room: delete own files" on storage.objects for delete to authenticated
  using (bucket_id in ('books', 'covers', 'avatars') and (storage.foldername(name))[1] = (select auth.uid())::text);

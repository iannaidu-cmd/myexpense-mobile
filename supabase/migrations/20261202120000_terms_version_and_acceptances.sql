-- Terms of service versioning and a record of every acceptance.
--
-- profiles.terms_version: which version of the terms the user last accepted
-- (constants/legal.ts TERMS_VERSION). Rows that already have
-- terms_accepted_at but no version accepted version 1 (15 July 2026); the app
-- treats a NULL version that way, so no backfill is needed.
--
-- terms_acceptances: one row per acceptance (user, version, time, where it
-- happened). Insert-only for users: they can add their own rows and read
-- them, but never change or delete them, so it stands as a dated record of
-- what each person agreed to.

alter table public.profiles
  add column if not exists terms_version integer;

create table if not exists public.terms_acceptances (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  terms_version integer not null,
  accepted_at   timestamptz not null default now(),
  source        text not null check (source in ('sign_up', 'terms_screen')),
  platform      text,
  app_version   text,
  created_at    timestamptz not null default now()
);

create index if not exists terms_acceptances_user_id_idx
  on public.terms_acceptances (user_id);

alter table public.terms_acceptances enable row level security;

drop policy if exists "terms_acceptances insert own" on public.terms_acceptances;
create policy "terms_acceptances insert own"
  on public.terms_acceptances for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "terms_acceptances select own" on public.terms_acceptances;
create policy "terms_acceptances select own"
  on public.terms_acceptances for select
  to authenticated
  using (user_id = auth.uid());

-- No update or delete policies: users can't alter the record.

notify pgrst, 'reload schema';

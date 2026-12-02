-- ============================================================
--  MindHack 2.0 — Techfest arena registrations (v3)
--  Run ONCE in Supabase → SQL Editor (project used by supabase-client.js).
--  Safe to re-run: every statement is idempotent.
--
--  Who can do what (Row Level Security):
--    • Public visitors (anon key on the website): may INSERT a registration
--      only. They can never read, change or delete any registration.
--    • Signed-in admins (Supabase Auth, same accounts as admin-login.html):
--      may read and update all registrations (siteadmin.html ledger).
-- ============================================================

create table if not exists public.techfest_registrations (
  id                 text primary key
                     check (id ~ '^TF(PP|FX|CV)-[0-9A-F]{6}$'),
  arena              text not null
                     check (arena in ('prompt2pixel', 'formula-x', 'crickverse')),
  created_at         timestamptz not null default now(),
  primary_email      text not null
                     check (char_length(primary_email) <= 160 and primary_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  team_name          text not null check (char_length(team_name) between 2 and 60),
  team_size          integer not null check (team_size between 2 and 5),
  leader_name        text not null check (char_length(leader_name) between 2 and 80),
  leader_phone       text not null check (leader_phone ~ '^\+?[0-9\s\-()]{7,20}$'),
  college            text not null check (char_length(college) between 2 and 160),
  city               text not null check (char_length(city) between 2 and 80),
  teammates          jsonb not null default '[]'::jsonb
                     check (jsonb_typeof(teammates) = 'array'),
  agreement_accepted boolean not null check (agreement_accepted),
  status             text not null default 'SUBMITTED'
                     check (status in ('SUBMITTED', 'CONFIRMED', 'CANCELLED')),
  constraint techfest_team_matches_size check (jsonb_array_length(teammates) = team_size - 1)
);

-- One registration per email per arena (the form shows a friendly message on duplicates)
create unique index if not exists techfest_registrations_arena_email_key
  on public.techfest_registrations (arena, lower(primary_email));

create index if not exists techfest_registrations_arena_created_idx
  on public.techfest_registrations (arena, created_at desc);

-- Server decides the timestamp and starting status (visitors can't forge them)
create or replace function public.techfest_registrations_defaults()
returns trigger
language plpgsql
as $$
begin
  new.created_at := now();
  new.status := 'SUBMITTED';
  return new;
end;
$$;

drop trigger if exists techfest_registrations_defaults on public.techfest_registrations;
create trigger techfest_registrations_defaults
  before insert on public.techfest_registrations
  for each row execute function public.techfest_registrations_defaults();

-- Row Level Security
alter table public.techfest_registrations enable row level security;

drop policy if exists "Public can submit techfest registrations" on public.techfest_registrations;
create policy "Public can submit techfest registrations"
  on public.techfest_registrations
  for insert
  to anon, authenticated
  with check (agreement_accepted);

drop policy if exists "Admins can read techfest registrations" on public.techfest_registrations;
create policy "Admins can read techfest registrations"
  on public.techfest_registrations
  for select
  to authenticated
  using (true);

drop policy if exists "Admins can update techfest registrations" on public.techfest_registrations;
create policy "Admins can update techfest registrations"
  on public.techfest_registrations
  for update
  to authenticated
  using (true)
  with check (true);

-- Table-level grants (RLS above still applies on top of these)
grant insert on public.techfest_registrations to anon;
grant select, insert, update on public.techfest_registrations to authenticated;

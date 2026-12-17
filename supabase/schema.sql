-- 7.77 크로노 Supabase PostgreSQL 전체 스키마
-- Supabase 대시보드 > SQL Editor에서 아래 전체 SQL을 실행하세요.

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  total_attempts integer not null default 0,
  perfect_count integer not null default 0,
  best_abs_delta_cs integer,
  best_time_cs integer,
  current_close_streak integer not null default 0,
  best_close_streak integer not null default 0,
  best_rush_total_error_cs integer,
  constraint players_name_length check (char_length(trim(name)) between 1 and 16)
);

create unique index if not exists players_name_lower_idx
  on public.players (lower(name));

create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  player_id uuid references public.players(id) on delete cascade,
  player_name text not null,
  mode text not null check (mode in ('classic', 'blind', 'rush')),
  elapsed_ms integer not null check (elapsed_ms >= 0 and elapsed_ms <= 15000),
  stopped_cs integer not null check (stopped_cs >= 0 and stopped_cs <= 1500),
  delta_cs integer not null,
  tier text not null check (tier in ('PERFECT', 'ALMOST', 'GREAT', 'GOOD', 'MISS')),
  created_at timestamptz not null default now()
);

create index if not exists attempts_created_at_idx
  on public.attempts (created_at desc);

create index if not exists attempts_player_id_idx
  on public.attempts (player_id, created_at desc);

-- 공개키(anon / publishable)로도 앱이 정상 동작하도록 RLS 활성화 및 정책 설정
alter table public.players enable row level security;
alter table public.attempts enable row level security;

drop policy if exists "players_select_all" on public.players;
create policy "players_select_all" on public.players
  for select to anon, authenticated using (true);

drop policy if exists "players_insert_all" on public.players;
create policy "players_insert_all" on public.players
  for insert to anon, authenticated with check (char_length(trim(name)) between 1 and 16);

drop policy if exists "players_update_all" on public.players;
create policy "players_update_all" on public.players
  for update to anon, authenticated using (true) with check (char_length(trim(name)) between 1 and 16);

drop policy if exists "players_delete_all" on public.players;
create policy "players_delete_all" on public.players
  for delete to anon, authenticated using (true);

drop policy if exists "attempts_select_all" on public.attempts;
create policy "attempts_select_all" on public.attempts
  for select to anon, authenticated using (true);

drop policy if exists "attempts_insert_all" on public.attempts;
create policy "attempts_insert_all" on public.attempts
  for insert to anon, authenticated with check (stopped_cs between 0 and 1500 and elapsed_ms between 0 and 15000);

drop policy if exists "attempts_delete_all" on public.attempts;
create policy "attempts_delete_all" on public.attempts
  for delete to anon, authenticated using (true);


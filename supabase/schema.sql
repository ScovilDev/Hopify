-- Hopify: облачные пользователи (бесплатный проект Supabase).
-- Выполни этот SQL в панели Supabase: SQL Editor → New query → Run.
-- После этого впиши в .env приложения VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY
-- (Project Settings → API) и пересобери. Таблица приватная: RLS пускает
-- каждого пользователя только к его собственной строке профиля.

create table if not exists public.profiles (
  id          uuid primary key,              -- = auth.users.id облачного аккаунта
  nick        text not null,
  role        text not null default 'user',  -- 'owner' | 'user' (зеркало локальной роли)
  donor_total numeric not null default 0,    -- подтверждённые донаты, руб
  plays       integer not null default 0,    -- засчитанных прослушиваний
  avatar_seed text,
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "own profile all" on public.profiles;
create policy "own profile all" on public.profiles
  for all
  using (auth.uid() = id)
  with check (auth.uid() = id);

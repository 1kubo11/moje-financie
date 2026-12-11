-- =====================================================================
-- Moje financie – krok 2: import výpisov a pravidlá triedenia
-- Spusti v Supabase: SQL Editor → New query → vlož celý súbor → Run.
-- Dá sa spustiť aj opakovane.
-- =====================================================================

-- Uložené formáty výpisov jednotlivých bánk (priradenie stĺpcov)
create table if not exists public.bank_profiles (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 60),
  header_signature text not null,
  header_row       int not null default 0,
  mapping          jsonb not null,
  default_wallet   text not null default 'rodina' check (default_wallet in ('rodina','zivnost','stavba','investicie')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists bank_profiles_user_idx on public.bank_profiles(user_id);

-- Pravidlá triedenia: ak popis/protistrana obsahuje text → kategória (alebo neimportovať)
create table if not exists public.category_rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pattern     text not null check (char_length(pattern) between 2 and 60),
  category_id uuid references public.categories(id) on delete cascade,
  action      text not null default 'category' check (action in ('category','skip')),
  created_at  timestamptz not null default now(),
  unique (user_id, pattern),
  check (action = 'skip' or category_id is not null)
);

grant select, insert, update, delete on public.bank_profiles, public.category_rules to authenticated;
revoke all on public.bank_profiles, public.category_rules from anon;

alter table public.bank_profiles  enable row level security;
alter table public.category_rules enable row level security;

drop policy if exists "own bank profiles" on public.bank_profiles;
drop policy if exists "own rules" on public.category_rules;

create policy "own bank profiles" on public.bank_profiles
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own rules" on public.category_rules
  for all using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and (category_id is null or exists (
      select 1 from public.categories c where c.id = category_id and c.user_id = auth.uid()))
  );

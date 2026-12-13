-- =====================================================================
-- Moje financie – databázová schéma (Supabase / PostgreSQL)
-- Spusti celý súbor v Supabase: SQL Editor → New query → Run.
-- Skript je možné spustiť opakovane (nič nezmaže).
-- =====================================================================

-- ---------- Kategórie ----------
create table if not exists public.categories (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  wallet        text not null check (wallet in ('rodina','zivnost','stavba','investicie')),
  kind          text not null default 'vydavok' check (kind in ('vydavok','prijem')),
  name          text not null check (char_length(name) between 1 and 60),
  icon          text not null default '📁',
  monthly_budget numeric(12,2) check (monthly_budget is null or monthly_budget >= 0),
  sort          int not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists categories_user_idx on public.categories(user_id, wallet);

-- ---------- Pohyby (transakcie) ----------
create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  wallet        text not null check (wallet in ('rodina','zivnost','stavba','investicie')),
  type          text not null check (type in ('vydavok','prijem')),
  amount        numeric(12,2) not null check (amount > 0),
  date          date not null default current_date,
  category_id   uuid references public.categories(id) on delete set null,
  note          text,
  counterparty  text,                          -- protistrana (pre import výpisov)
  source        text not null default 'manual' check (source in ('manual','import','receipt','recurring')),
  import_hash   text,                          -- detekcia duplicít pri importe
  receipt_path  text,                          -- cesta k fotke bločku v Storage
  created_at    timestamptz not null default now()
);
create index if not exists transactions_user_date_idx on public.transactions(user_id, date desc);
create unique index if not exists transactions_import_hash_uq
  on public.transactions(user_id, import_hash) where import_hash is not null;

-- ---------- Nastavenia (napr. rozpočet stavby) ----------
create table if not exists public.settings (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  build_budget  numeric(12,2),
  updated_at    timestamptz not null default now()
);

-- ---------- Prístup pre prihláseného používateľa ----------
-- Nové Supabase projekty nedávajú prístup k tabuľkám automaticky.
-- Ktoré riadky smie vidieť, aj tak určuje Row Level Security nižšie.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.categories, public.transactions, public.settings to authenticated;
revoke all on public.categories, public.transactions, public.settings from anon;

-- ---------- Row Level Security: každý vidí len svoje dáta ----------
alter table public.categories   enable row level security;
alter table public.transactions enable row level security;
alter table public.settings     enable row level security;

drop policy if exists "own categories"   on public.categories;
drop policy if exists "own transactions" on public.transactions;
drop policy if exists "own settings"     on public.settings;

create policy "own categories" on public.categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own transactions" on public.transactions
  for all using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and (category_id is null or exists (
      select 1 from public.categories c where c.id = category_id and c.user_id = auth.uid()))
  );

create policy "own settings" on public.settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Predvolené kategórie (zavolá appka pri prvom prihlásení) ----------
create or replace function public.seed_default_categories()
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Neprihlásený používateľ';
  end if;
  if exists (select 1 from categories where user_id = uid) then
    return;
  end if;

  insert into categories (user_id, wallet, kind, name, icon, sort) values
    -- Rodina / osobné
    (uid,'rodina','vydavok','Jedlo a potraviny','🛒',1),
    (uid,'rodina','vydavok','Hypotéka','🏦',2),
    (uid,'rodina','vydavok','Bývanie a energie','💡',2),
    (uid,'rodina','vydavok','Auto – nafta','⛽',3),
    (uid,'rodina','vydavok','Auto – servis','🔧',4),
    (uid,'rodina','vydavok','Auto – poistenie','🚙',5),
    (uid,'rodina','vydavok','Deti','🧸',6),
    (uid,'rodina','vydavok','Oblečenie','👕',7),
    (uid,'rodina','vydavok','Zdravie','💊',8),
    (uid,'rodina','vydavok','Zábava','🎉',9),
    (uid,'rodina','vydavok','Darčeky','🎁',10),
    (uid,'rodina','vydavok','Predplatné','📺',11),
    (uid,'rodina','vydavok','Ubytovanie v Nemecku','🏨',12),
    (uid,'rodina','vydavok','Iné','📦',13),
    (uid,'rodina','prijem','Prevod zo živnosti','💶',20),
    (uid,'rodina','prijem','Iný príjem','➕',21),
    -- Živnosť
    (uid,'zivnost','prijem','Príjmy od Martec SK','💼',1),
    (uid,'zivnost','prijem','Iné príjmy','➕',2),
    (uid,'zivnost','vydavok','Poistenie','🛡️',10),
    (uid,'zivnost','vydavok','Nafta / cestovanie','⛽',11),
    (uid,'zivnost','vydavok','Náradie a materiál','🧰',12),
    (uid,'zivnost','vydavok','Sociálna poisťovňa','🏛️',13),
    (uid,'zivnost','vydavok','Zdravotná poisťovňa','🏥',14),
    (uid,'zivnost','vydavok','Telefón','📱',15),
    (uid,'zivnost','vydavok','Účtovníctvo','🧾',16),
    (uid,'zivnost','vydavok','Iné','📦',17),
    -- Stavba domu Poloma
    (uid,'stavba','vydavok','Elektro','⚡',1),
    (uid,'stavba','vydavok','Voda / kúrenie','🚿',2),
    (uid,'stavba','vydavok','Podlahy','🪵',3),
    (uid,'stavba','vydavok','Steny a zateplenie','🧱',4),
    (uid,'stavba','vydavok','Svietidlá','💡',5),
    (uid,'stavba','vydavok','Materiál','🏗️',6),
    (uid,'stavba','vydavok','Remeselníci','👷',7),
    (uid,'stavba','vydavok','Iné','📦',8),
    -- Investície a sporenie
    (uid,'investicie','vydavok','XTB','📈',1),
    (uid,'investicie','vydavok','Finax','📊',2),
    (uid,'investicie','vydavok','Sporiaci účet','🏦',3),
    (uid,'investicie','prijem','Výber z investícií','↩️',10);
end;
$$;

grant execute on function public.seed_default_categories() to authenticated;


-- ===== Krok 2: import výpisov (rovnaké ako supabase/02_import.sql) =====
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


-- ===== Krok 3: účty (rovnaké ako supabase/03_accounts.sql) =====

create table if not exists public.accounts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  bank            text,
  kind            text not null default 'bezny' check (kind in ('bezny','sporiaci','investicny','uver','hotovost','majetok')),
  iban            text,                       -- číslo účtu (na rozpoznanie prevodov medzi vlastnými účtami)
  default_wallet  text not null default 'rodina' check (default_wallet in ('rodina','zivnost','stavba','investicie')),
  balance         numeric(14,2) not null default 0,   -- známy zostatok (pri úvere: zostatok dlhu, kladné číslo)
  balance_date    date not null default current_date, -- ku koncu tohto dňa
  monthly_payment numeric(12,2),              -- úver: mesačná splátka
  interest_rate   numeric(6,3),               -- úver: úrok v % p.a.
  original_amount numeric(14,2),              -- úver: pôvodná výška
  end_date        date,                       -- úver: koniec splácania
  sort            int not null default 0,
  archived        boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists accounts_user_idx on public.accounts(user_id);

alter table public.transactions  add column if not exists account_id uuid references public.accounts(id) on delete set null;
alter table public.transactions  add column if not exists is_transfer boolean not null default false;
alter table public.bank_profiles add column if not exists account_id uuid references public.accounts(id) on delete set null;
create index if not exists transactions_account_idx on public.transactions(account_id, date);

grant select, insert, update, delete on public.accounts to authenticated;
revoke all on public.accounts from anon;
alter table public.accounts enable row level security;
drop policy if exists "own accounts" on public.accounts;
create policy "own accounts" on public.accounts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- pohyb a formát banky smú odkazovať len na vlastný účet
drop policy if exists "own transactions" on public.transactions;
create policy "own transactions" on public.transactions
  for all using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and (category_id is null or exists (select 1 from public.categories c where c.id = category_id and c.user_id = auth.uid()))
    and (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = auth.uid()))
  );
drop policy if exists "own bank profiles" on public.bank_profiles;
create policy "own bank profiles" on public.bank_profiles
  for all using (user_id = auth.uid()) with check (
    user_id = auth.uid()
    and (account_id is null or exists (select 1 from public.accounts a where a.id = account_id and a.user_id = auth.uid()))
  );

-- nová kategória Hypotéka pre existujúce účty
insert into public.categories (user_id, wallet, kind, name, icon, sort)
select distinct c.user_id, 'rodina', 'vydavok', 'Hypotéka', '🏦', 2
from public.categories c
where not exists (select 1 from public.categories x where x.user_id = c.user_id and x.wallet = 'rodina' and x.name = 'Hypotéka');

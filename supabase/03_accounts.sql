-- =====================================================================
-- Moje financie – krok 3: bankové účty, zostatky, hypotéka, prevody
-- Spusti v Supabase: SQL Editor → New query → vlož celý súbor → Run.
-- Dá sa spustiť aj opakovane.
-- =====================================================================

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

# Moje financie

Mobilná webová aplikácia (PWA) na správu financií: Rodina, Živnosť, Stavba Poloma, Investície.
React + Vite, dáta v Supabase (prihlásenie + PostgreSQL s Row Level Security).

## Čo je hotové (verzia 0.1)
- Prihlásenie e-mailom a heslom
- 4 peňaženky, prehľady za každú zvlášť aj spolu
- Kategórie: predvolené sa vytvoria pri prvom prihlásení, dajú sa upravovať, pridávať a mazať
- Ručné pridanie pohybu (suma → kategória → Uložiť), appka si pamätá posledné kategórie a peňaženku
- Hlavná obrazovka: koľko zostáva, koláčový graf výdavkov, porovnanie s minulým mesiacom, posledných 5 pohybov
- Rozpočty: mesačný limit ku kategórii, zelená / oranžová (nad 80 %) / červená (nad 100 %)
- Zoznam pohybov s vyhľadávaním a filtrom (dátum, suma, kategória, typ, peňaženka), úprava a mazanie
- Tmavý režim, záloha všetkých pohybov do CSV (pre slovenský Excel)

**Ako sa počíta „Zostáva“:** príjmy − výdavky − odložené. Pohyby v peňaženke Investície sa nepočítajú
ako výdavok, ale ako „odložené“ (podklad pre mieru sporenia).

## Nastavenie (stačí raz)

### 1. Supabase
1. Na https://supabase.com vytvor bezplatný projekt (región napr. Frankfurt).
2. **SQL Editor → New query** → vlož celý obsah súboru `supabase/schema.sql` → **Run**.
3. **Authentication → Users → Add user → Create new user** – zadaj svoj e-mail a heslo, zaškrtni *Auto Confirm User*.
4. **Authentication → Sign In / Providers → Email**: vypni **Allow new users to sign up**, aby si nikto iný nemohol vytvoriť účet.
5. **Project Settings → API**: skopíruj *Project URL* a *anon public* kľúč.

### 2. Lokálne spustenie (voliteľné)
```bash
cp .env.example .env      # doplň URL a anon kľúč
npm install
npm run dev               # otvor adresu, ktorú vypíše (aj z telefónu v rovnakej Wi-Fi)
```

### 3. Zverejnenie na internete (aby fungovala na telefóne)
Najjednoduchšie cez **Vercel** alebo **Netlify** (zadarmo):
1. Nahraj priečinok do GitHub repozitára.
2. Na vercel.com → *Add New Project* → vyber repozitár (Vite sa rozpozná sám).
3. V *Environment Variables* pridaj `VITE_SUPABASE_URL` a `VITE_SUPABASE_ANON_KEY`.
4. *Deploy*. Dostaneš adresu typu `https://moje-financie.vercel.app`.

Anon kľúč je verejný – bezpečnosť zabezpečuje Row Level Security v databáze (každý vidí len svoje riadky)
a vypnutá registrácia.

### 4. Pridanie na plochu telefónu
- **Android (Chrome):** otvor adresu → menu ⋮ → *Pridať na plochu* / *Inštalovať aplikáciu*.
- **iPhone (Safari):** otvor adresu → tlačidlo Zdieľať → *Pridať na plochu*.

## Štruktúra
```
supabase/schema.sql      tabuľky, RLS pravidlá, predvolené kategórie
src/data.tsx             načítanie dát, súhrny (príjmy/výdavky/odložené)
src/screens/             Domov, Pohyby, Rozpočty, Nastavenia, Prihlásenie
src/components/          formulár pohybu, graf, výber mesiaca/peňaženky…
```

## Ďalšie kroky
1. Import výpisov z banky (CSV/Excel, priradenie stĺpcov pre banku, duplicity, pravidlá kategórií)
2. Fotka bločku s AI (Supabase Storage + Edge Function)
3. Sporiace ciele
4. Prehľad Stavby (rozpočet stavby – tabuľka `settings` je už pripravená), Živnosť po mesiacoch + export, Ročný prehľad
5. Opakujúce sa platby s pripomienkou

Databáza už má pripravené stĺpce `counterparty`, `import_hash` (duplicity) a `receipt_path` (fotka bločku).

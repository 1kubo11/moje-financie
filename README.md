# Moje financie

Mobilná webová aplikácia (PWA) na správu financií: Rodina, Živnosť, Stavba Poloma, Investície.
React + Vite, dáta v Supabase (prihlásenie + PostgreSQL s Row Level Security).

## Čo je hotové (verzia 0.5)
- Prihlásenie e-mailom a heslom
- 4 peňaženky, prehľady za každú zvlášť aj spolu
- Kategórie: predvolené sa vytvoria pri prvom prihlásení, dajú sa upravovať, pridávať a mazať
- Ručné pridanie pohybu (suma → kategória → Uložiť), appka si pamätá posledné kategórie a peňaženku
- Hlavná obrazovka: koľko zostáva, koláčový graf výdavkov, porovnanie s minulým mesiacom, posledných 5 pohybov
- Rozpočty: mesačný limit ku kategórii, zelená / oranžová (nad 80 %) / červená (nad 100 %)
- Zoznam pohybov s vyhľadávaním a filtrom (dátum, suma, kategória, typ, peňaženka), úprava a mazanie
- Tmavý režim, záloha všetkých pohybov do CSV (pre slovenský Excel)
- **Import výpisov z banky** (Pohyby → ⬆️ Import výpisu): PDF, CSV aj Excel (.xlsx), aj staršie exporty vo Windows-1250
  - PDF: tabuľka sa poskladá podľa stĺpcov hlavičky, popis na viacerých riadkoch sa spojí, opakovaná hlavička a pätičky
    sa preskočia, dátumy bez roka ("05.12.") dostanú rok z výpisu; PDF chránené heslom sa opýta na heslo.
    Naskenované PDF (obrázok) prečítať nevie.
  - pri prvom výpise z banky priradíš stĺpce (dátum, suma alebo výdavky/príjmy zvlášť, popis, protistrana), formát sa zapamätá
  - duplicity: pohyby z predchádzajúceho importu sa preskočia, ručne zadané s rovnakou sumou v ten deň sa odškrtnú
  - kategórie sa navrhnú v poradí: tvoje pravidlá → kam si rovnakého obchodníka zaradil v minulosti → prevody medzi
    vlastnými účtami (neimportovať) → známi obchodníci (SK aj DE: XTB, Finax, Martec, tankovanie, známky, obchody, drogérie,
    elektro veľkoobchody, stavebniny, predplatné, energie, hypotéka…) → podobné slová ako v pohyboch, ktoré si už zaradil
  - Nastavenia → Import výpisov → 🪄 Zaradiť pohyby bez kategórie: pretriedi aj staršie pohyby
  - z tvojich opráv vznikajú pravidlá; nájdeš ich v Nastavenia → Import výpisov → Pravidlá triedenia
- **Účty a čistý majetok** (záložka 🏦 Účty, treba spustiť `supabase/03_accounts.sql`):
  - bežné a sporiace účty, investície, hotovosť, hypotéka/úver a dom/majetok (odhadovaná hodnota)
  - čistý majetok = účty + investície + majetok − dlh; zostatok účtu = zadaný zostatok + pohyby po tom dni
  - pri hypotéke: zostáva splatiť, splatené %, splátka, úrok, koľko ešte zostáva; podiel splátky na príjme
  - mesačný priemer za posledné 3 mesiace: príjmy, výdavky, odložené, voľné peniaze, miera sporenia
  - import výpisu sa priradí k účtu; ak má výpis stĺpec so zostatkom, zostatok účtu sa po importe aktualizuje sám
  - prevody medzi vlastnými účtami (podľa IBAN/čísla účtu alebo rovnakej sumy na inom účte do ±3 dní) sa označia
    „↔ prevod“ a nepočítajú sa do príjmov ani výdavkov; platba na číslo hypotekárneho účtu dostane kategóriu Hypotéka
  - výpis z hypotekárneho účtu len mení zostatok dlhu (výdavok je splátka z bežného účtu)

**Ako sa počíta „Zostáva“:** príjmy − výdavky − odložené. Pohyby v peňaženke Investície sa nepočítajú
ako výdavok, ale ako „odložené“ (podklad pre mieru sporenia).

## Nastavenie (stačí raz)

### 1. Supabase
1. Na https://supabase.com vytvor bezplatný projekt (región napr. Frankfurt).
2. **SQL Editor → New query** → vlož celý obsah súboru `supabase/schema.sql` → **Run**.
   (Ak si databázu zakladal skôr, spusti ešte `supabase/02_import.sql` a `supabase/03_accounts.sql` – v tomto poradí.)
3. **Authentication → Users → Add user → Create new user** – zadaj svoj e-mail a heslo, zaškrtni *Auto Confirm User*.
4. **Authentication → Sign In / Providers → Email**: vypni **Allow new users to sign up**, aby si nikto iný nemohol vytvoriť účet.
5. **Project Settings → API**: skopíruj *Project URL* a *anon public* kľúč.

### 2. Lokálne spustenie (voliteľné)
```bash
cp .env.example .env      # doplň URL a anon kľúč
npm install
npm run dev               # otvor adresu, ktorú vypíše (aj z telefónu v rovnakej Wi-Fi)
```

### 3. Zverejnenie na GitHub Pages (rovnako ako Deň po dni a Agoge)
Appka sa po každom nahratí do vetvy `main` sama zostaví a zverejní na
**https://1kubo11.github.io/moje-financie/**.

Raz treba nastaviť v repozitári na GitHube:
1. **Settings → Pages → Source:** zvoľ **GitHub Actions**.
2. **Settings → Secrets and variables → Actions → záložka Variables → New repository variable**:
   - `VITE_SUPABASE_URL` = Project URL zo Supabase
   - `VITE_SUPABASE_ANON_KEY` = anon public kľúč zo Supabase
3. **Actions → Zostavenie a nasadenie na GitHub Pages → Run workflow** (alebo nahraj ľubovoľnú zmenu).

Anon kľúč je verejný – bezpečnosť zabezpečuje Row Level Security v databáze (každý vidí len svoje riadky)
a vypnutá registrácia. Tvoje dáta sú v Supabase, nie na GitHube.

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
1. ~~Import výpisov z banky~~ ✅  ~~Účty a hypotéka~~ ✅
2. Fotka bločku s AI (Supabase Storage + Edge Function)
3. Sporiace ciele
4. Prehľad Stavby (rozpočet stavby – tabuľka `settings` je už pripravená), Živnosť po mesiacoch + export, Ročný prehľad
5. Opakujúce sa platby s pripomienkou

Databáza už má pripravené stĺpce `counterparty`, `import_hash` (duplicity) a `receipt_path` (fotka bločku).

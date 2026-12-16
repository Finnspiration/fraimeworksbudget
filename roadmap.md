# Phase 5: comparison, approval and revisions

- [x] Scenario key figures, tax proposals, break-even, liquidity and monthly charts.
- [x] Secure two-person approval, approver settings, locking and version snapshots.
- [x] Revision creation and original/revised follow-up in Resultat and Overblik.
- [x] Tests, 2026 baseline, authenticated end-to-end verification and save.

# 2026-sandkasse

- [x] Tre separate kladde-scenarier ved siden af det aktive 2026-budget.
- [x] Sikker oprettelse og redigering uden ændringer til originalbudgettet.
- [x] Alle syv trin, regressionstests og originalbudgettets kontrolsum verificeret.

# Reelt break-even

- [x] Beregn månedlig omsætning med resultat 0 kr. efter B-skat, inklusive privatudtræk og omsætningsafhængige poster.
- [x] Opdatér forklaringer og grafer i trin 7 samt regressionstests.

# Tilbudsfravalg

- [x] Fjern fravalgte og udgåede tilbud helt fra budgetguidens liste og test 0 kr. i budgettet.

# Konfigurerbar afdragsplan 2027

- [x] Redigerbar B-skat- og momsrestgæld fra 2026 samt forventet 20.000 kr. betaling til B-skat før årsskiftet.
- [x] Afdrag pr. måned i 2027 under Skat & Moms, gemt fælles og årsspecifikt.
- [x] Indregn afdrag i scenarier og driftskontoprognoser uden dobbelt momsbetaling eller ændret driftsresultat.
- [x] Tests og indlogget gem/genindlæs-kontrol af særskilt testplan; 2027 afventer brugerens valgte afdragsfordeling og aktivering.
- [x] B-skat Q4 2026 er yderligere 65.000 kr.; samlet restgæld efter forventet betaling: 162.000 kr.

# Finns privatudtræk

- [x] Samme skattemæssige behandling af Finns og Charlottes udbetaling i estimater, break-even og B-skat-overførsel.
- [x] 118 tests og indlogget kontrol; overførsel testet pr. dato med rollback uden varige ændringer til rater.

# Finns løn via Danløn

- [x] Finns bruttoløn (2217) er fradragsberettiget lønudgift i estimater, break-even og B-skat-overførsel; kun Charlottes udbetaling er privatudtræk.

# Løntyper

- [x] Vælg netto, brutto eller underleverandør % pr. person under 6. Løn; typen styrer skattegrundlaget i estimater, break-even og B-skat-overførsel.

# Gældsstyrelsen i afdragsplanen

- [x] "Anden gæld"/"Øvrig gæld" hedder Gældsstyrelsen; beløbet indgår i afdragsplanen med egen månedskolonne og likviditetslinje i stedet for ét decemberbeløb.

# Manuel primosaldo

- [x] Manuel primosaldo for driftskontoen pr. år efter 2026 under Skat & Moms, med nulstilling til beregnet saldo; testet og afprøvet i appen.

# Gennemgang af tallene (dec. 2026)

- [x] Beløbsfelter læser dansk talformat ("57.629" = 57.629 kr.); moms Q1 2027 og moms Q4 2026 i afdragsplanen rettet.
- [x] Betalt moms/B-skat realiseret tæller kun betalinger, ikke modposteringer; konto 6138 er ikke længere B-skat-konto.
- [x] Overblik: skyldig moms uden overlap mellem bogført saldo og budget; skat med samme grundlag som Skat & Moms.
- [x] 2027: anslået B-skat i driftskontoen når rater er 0; rater sep./nov. 2027; gæld fra afdragsplanen i samlet udestående.
- [x] 20.000 kr. forventet B-skatbetaling trækkes fra beregnet primo 2027; besked når bogførte måneder regnes som budget.
- [x] 140 tests og gennemgang i appen for 2026 og 2027; ingen budgetlinjer ændret.
- Afklaret: primo saldo 2027 = 0 kr. er med vilje; Gældsstyrelsen 15.000 kr. (2026) og 64.802,99 kr. (2027) er forskellige beløb; Fuzzy Front End tæller allerede 0 kr. (findes ikke længere i tilbuds-appen).

# Kassen i året (dec. 2026)

- [x] Kasseoversigt på scenariekortene (trin 7) og øverst i Resultatopgørelse: driftsresultat, afdrag på gammel gæld, B-skat og moms frem til saldo 31/12, med advarsel når kontoen går i minus (ingen kassekredit). 145 tests og kontrol i appen på 390 og 1440 px.

# B-skat 2027 og navigation i Skat & Moms (dec. 2026)

- [x] B-skat 2027 har Skats ti betalingsfrister; rater nummereres efter forfaldsdato. Kun datoer, ingen beløb (brugerens valg).
- [x] Skat & Moms delt i fanerne Overblik, Moms, B-skat, Afdragsplan og Indstillinger; kontrolleret i appen på 390 og 1440 px, 145 tests.

# Momsfrister 2027 (dec. 2026)

- [x] Q1 betales 1. juni 2027, Q2 1. september 2027, Q3 1. december 2027 og Q4 1. marts 2028; fælles frister i momsafregning, resultatopgørelse, scenarier og kasseoversigt uden dobbelttælling af afdragsplanens momsgæld.
- [x] 151 tests og kontrol i appen på 390 og 1440 px; Betalt moms vises kun i juni, september og december 2027.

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

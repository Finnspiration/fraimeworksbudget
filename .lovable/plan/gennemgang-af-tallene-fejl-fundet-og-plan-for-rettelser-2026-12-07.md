# Gennemgang af tallene: fejl fundet og plan for rettelser

Jeg har gennemgået beregningerne og de gemte tal i Skat & Moms, Likviditet & gæld, Overblik og Budgetguiden. Nedenfor står, hvad der er galt, og hvad jeg retter.

## Det du selv bemærkede: betalt moms for Q1 2027

Beløbet er gemt som **57,63 kr.** og ikke 57.629 kr. Feltet opfatter punktummet i "57.629" som decimaltegn. Derfor falder det udestående kun med 58 kr.

Samme fejl har ramt afdragsplanen: **Moms Q4 2026 er gemt som 29,72 kr.** i stedet for 29.719 kr. Momsafdragene er derfor fordelt ud fra ca. 20.030 kr. i stedet for ca. 49.719 kr., så der mangler ca. 29.700 kr. i likviditeten for 2027.

## Rettelser

### 1. Beløbsfelter forstår dansk skrivemåde
- Alle beløbsfelter (betalt moms, B-skat-rater, afdragsplan, primo saldo, Gældsstyrelsen, løn og omkostninger i guiden) læser "57.629" som 57.629 kr. og "57.629,50" som 57.629,50 kr.
- Felterne viser tallet med tusindtalsseparator, når man forlader dem, så en tastefejl kan ses med det samme.
- De to forkert gemte tal rettes til 57.629 kr. og 29.719 kr., og momsafdragene fordeles igen ligeligt over de 12 måneder.

### 2. Ting der tælles to gange
- **Betalt moms (realiseret) i Likviditet & gæld:** I juni 2026 vises 46.197 kr., fordi både betalingen (22.544) og modposteringen (23.653) på konto 6917 tælles med. Kun selve betalingerne skal tælles. Samme regel indføres for B-skat-kontoen 6138.
- **Skyldig moms på Overblik:** For måneder efter "realiserede måneder" lægges budgetteret moms oven i den bogførte momssaldo, selv om oktober-december 2026 allerede har posteringer. Den bogførte saldo skal kun række til og med de realiserede måneder, og budgettet dække resten.

### 3. Tal der ikke stemmer mellem skærmbilleder
- **Skat på Overblik** medregner ikke Charlottes udbetaling i skattegrundlaget, som Skat & Moms og scenariekortene gør. Overblik skal bruge samme grundlag.
- **Driftskonto 2027 i resultatopgørelsen** har ingen B-skat for 2027 (alle rater står til 0 kr.), mens scenariekortene i trin 7 regner med den anslåede B-skat. Resultatopgørelsen skal bruge den anslåede B-skat, indtil der er lagt rater ind, og vise det tydeligt som et skøn.
- **B-skat-rater 2027** har kun fire forfaldsdatoer (januar, marts, maj, juli). September og november tilføjes, så skatten fordeles som i 2026.
- **Samlet udestående** i Skat & Moms og på Overblik for 2027 viser kun Gældsstyrelsen, ikke B-skat- og momsgælden fra 2026 i afdragsplanen. Den gæld tilføjes som egen linje, så totalen stemmer med afdragsplanen.

### 4. Overgangen fra 2026 til 2027
- Den forventede betaling på 20.000 kr. til B-skat inden årsskiftet trækkes i dag ikke fra driftskontoen ultimo 2026. Den skal trækkes fra i december 2026 i den beregnede primo saldo for 2027.
- "Realiserede måneder" står til 9, selv om der er posteringer til og med december. Oktober-december regnes derfor som budget. Jeg ændrer ikke indstillingen, men viser en tydelig besked, når der findes posteringer i måneder, der stadig regnes som budget.

### 5. Kontrol
- Tests for hver rettelse: dansk talformat, moms- og B-skat-betalinger uden modposteringer, skyldig moms uden overlap, samme skattegrundlag på Overblik og Skat & Moms, B-skat i driftskontoen for 2027 og 20.000 kr. i primo saldo.
- Det godkendte Budget 2026 må ikke ændre sig; kontrolsummen tjekkes.
- Gennemgang i appen af Skat & Moms, resultatopgørelsen, Overblik og trin 7 for 2026 og 2027, hvor tallene sammenholdes.

## Spørgsmål jeg stiller undervejs (ændres ikke uden jeres svar)

1. **Primo saldo 2027 er sat manuelt til 0 kr.** Den beregnede saldo er ca. -167.000 kr. Er 0 kr. med vilje?
2. **Konto 6138 (B-skat) har to posteringer i september 2026: 25.427,85 kr. og 10.000 kr.** B-skat-tabellen siger 18.000 kr. betalt i alt, og 25.427,85 ligner momsbetalingen for Q2 (25.425 kr.). Hvis det er moms, tælles den både som B-skat og som moms. Hvad er de to posteringer?
3. **Gældsstyrelsen:** 2026 har 15.000 kr., som regnes som betalt i december 2026, og 2027 har 64.802,99 kr. Er de 15.000 kr. en del af de 64.802,99 kr.?
4. **Fuzzy Front End (25.725 kr., sendt tilbud)** er igen markeret som medregnet i 2027 med 50 % i februar. Skal det med?

## Ting der er i orden

- Ingen gamle Excel-posteringer ligger ved siden af e-conomic-posteringerne, og ingen kladdeposteringer er dubletter af bogførte.
- Moms- og B-skat-betalinger er adskilt pr. år.
- Afdragsplanen erstatter moms for Q3/Q4 2026 i januar og april 2027, så den tælles ikke to gange.
- Løn til Charlotte og Finn er ens i alle tre scenarier, og Jonathans honorar står for sig. Omkostningsreglen på konto 1310 (2.400 og 4.000 kr.) overlapper ikke honoraret.
- Pipeline-opgaver og tilbud er ikke koblet til hinanden, så intet tælles dobbelt dér.

## Tekniske detaljer

- Ny fælles helper `parseDkAmount`/`formatDkAmount` i `src/lib` og et lille `AmountInput`, der erstatter `type="number"`-felterne (28 steder i `src/components/budget`), med commit ved blur.
- `computeLiquiditySection`: `momsBetaltReal` og `bskatReal` tæller kun debetposteringer (belob > 0) på de konfigurerede konti i stedet for `Math.abs` af alle; fallback- og dubletregler bevares.
- `OverblikTab`: `computeEconomicMomsSkyldig` begrænses til måneder < nReal; budgetmoms flyttes til `computeBudgetMomsPerMonth` (lukker også gotcha 5); skat bruger `ownerDrawKonti` som `SkatTab`.
- `Index`/`use-db-state`: når årets rater summerer til 0 og året er > 2026, sendes `splitTax(estimat, dueDatesForYear)` som `bskat` til likviditeten i `ResultatTab`; ny migration indsætter rater 20-09-2027 og 20-11-2027 med 0 kr.
- `openingForYear`: trækker `repaymentPlans[y+1].expectedBskatPaymentBeforeYear` fra i december for år y, når planen er aktiv og december ikke er realiseret.
- Datarettelser via migration/insert-værktøj: `moms_betalt (2027, 1) = 57629`; `repayment_plan_2027.vatQ4 = 29719` med `vatMonths = spreadRepayment(49719, 0, 11)`.
- Advarsel i `SkatTab`/`ResultatTab`, når `txns` har måneder ≥ nReal.

# Omdøb "Kassekladde" til "Posteringer" og fjern manuel import

## Hvad ændres
- Fanen "Kassekladde" omdøbes til "Posteringer" (samme ikon-placering i fanebjælken).
- Kortet "Kontoplan" (Excel-import af kontoplan og visning) fjernes fra fanen.
- Kortet "Importér kassekladde" (manuel Excel-import) fjernes fra fanen.
- e-conomic-kortet bliver stående øverst, efterfulgt af posteringslisten.
- Posteringslistens titel ændres fra "📊 Kassekladde (N posteringer)" til "Posteringer (N)".
- Tom-tilstandsteksten ændres til "Ingen posteringer endnu. Tryk "Hent fra e-conomic nu" for at hente dem."
- Den eksisterende kontoplan i systemet bevares uændret; den bruges stadig til resultatopgørelsen.

## Bemærk
Tidligere var Excel-import aftalt som nødløsning. Med denne ændring forsvinder den fra skærmen; logikken bevares i koden, så den kan genindføres hurtigt hvis e-conomic er utilgængelig.

## Tekniske detaljer
- `src/pages/Index.tsx`: TabsTrigger-label "Kassekladde" → "Posteringer" (value `import` bevares).
- `src/components/budget/ImportTab.tsx`: fjern rendering af de to Collapsible-kort (linje ~343–513); behold parse-funktioner i `src/lib/import-utils.ts`. Ryd ubrugte imports/state.
- Opdater titel og tom-tekst i posteringskortet.
- Opdater memory (Kassekladde → Posteringer, import fjernet fra UI).

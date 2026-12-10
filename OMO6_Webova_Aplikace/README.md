# ElectroWorld – Reklamační portál (prototyp, Ú6)

Jednoduchá statická webová aplikace demonstrující kroky TO-BE procesu
vyřízení reklamace z Ú4. Bez závislostí, bez buildu – stačí otevřít
`index.html` nebo nasadit na GitHub Pages.

## Spuštění
- **GitHub Pages:** Settings → Pages → Branch `main` (root) → Save.
- **Lokálně:** `python3 -m http.server 8000` a otevřít `http://localhost:8000`.

## Pokrytí TO-BE (mapování)
| Krok TO-BE (Ú4) | Implementace | Poznámka |
|---|---|---|
| P1 – Validace povinných údajů a příloh | Formulář + JS validace před odesláním | Klientská validace; v TO-BE serverová po přijetí |
| P2/P5 – Jednotný reklamační spis a protokol | Detail reklamace + automaticky generovaný protokol po uzavření | Ruční přepis odstraněn |
| P3 – Kontrola dostupnosti náhradního kusu | Mock `checkStock()` – poslední číslice objednávky lichá = skladem | Deterministické pravidlo pro testování |
| P4 – Triáž sporného zamítnutí | Dvě tlačítka: „Zamítnout (nesporné)“ vs. „Zamítnout (sporné)“ → schválení vedoucím | V TO-BE by triáž byla pravidlová |
| Přechody stavů | RECEIVED → DIAGNOSING → ASSESSED_* → SOLUTION_* → CLOSED | Manuální tlačítka simulují kroky |

## Nepokryto (mimo rozsah prototypu)
- Připomenutí nečinnosti zákazníka (P1) – vyžaduje background job.
- Odmítnutá refundace a opakovaná nečinnost při refundaci.
- Reálné napojení na WMS, účetní systém a BI.
- Multi-user přístup a role (vše běží v jednom prohlížeči).

## Uložení dat
Data se ukládají do `localStorage` prohlížeče pod klíčem
`electroworld_complaints_v1`. Tlačítko „Smazat všechna data“ v seznamu
reklamací slouží k resetu mezi testy.
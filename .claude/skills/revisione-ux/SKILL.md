---
name: revisione-ux
description: Revisione UX e accessibilità di una o più pagine della web-ui di OilMillSoft. Cattura ogni pagina su desktop, tablet e telefono sullo stack E2E, la valuta con la checklist per pagina (gerarchia, una sola azione primaria, stati di caricamento, vuoto ed errore, form, tabelle, tastiera e focus, contrasto, touch 48 px, telefono, copy, privacy) con le euristiche di Nielsen e i criteri WCAG 2.2 AA, e riporta i rilievi con pagina, viewport, screenshot, elemento, criterio e severità. Sola lettura. Usala dopo una migrazione o un redesign di pagina, o quando l'utente chiede una revisione dell'interfaccia.
argument-hint: "<route> [route...] | <area>"
allowed-tools: Read, Grep, Glob, Bash(node *), Bash(flock *), Bash(dev/e2e/run.sh *), Bash(rm tests/e2e/zz-cattura.spec.js), Bash(mkdir -p *), Bash(mv *), Bash(docker compose -p *), Bash(docker inspect *), Bash(git rev-parse *), Bash(git diff *)
---

# Revisione UX e accessibilità

Pagine: `$ARGUMENTS`. Un'area è uno dei gruppi della navigazione:

| Area | Route |
|---|---|
| Lavorazione | `/dashboard`, `/weighings`, `/queue`, `/bookings`, `/tablet_customers`, `/public_queue` |
| Clienti e vendite | `/customers`, `/credits`, `/einvoices`, `/retail`, `/price_list`, `/revenue_today` |
| Cantina e produzione | `/tanks`, `/quality`, `/bottling`, `/products`, `/byproducts`, `/haccp` |
| Amministrazione | `/sian_registry`, `/reconciliation`, `/self_use`, `/purchases`, `/cooperative`, `/stats` |
| Sistema | `/users`, `/admin_policies`, `/notification_templates`, `/audit`, `/settings`, `/administration` |

Le route vere sono quelle di `ROUTES` in `apps/web-ui/src/routes.jsx`: controlla lì ruoli e percorso prima di catturare.

## 1. Catture
1. Per ogni pagina prepara le voci per la skill `cattura-pagine`:
   - `desktop` con il ruolo d'ufficio che la usa di più (`office`, o `admin` per le pagine `ADMINS`);
   - `tablet` con `tablet` se la pagina è sua (coda, clienti del tablet), altrimenti `office`;
   - `phone` con `office` e `pagina_intera: true`.

   Aggiungi gli stati che contano, con le `azioni`: il flyout di creazione aperto, un errore di validazione, un filtro senza risultati. Per gli stati che il seed non produce (errore API, lista vuota) leggi il codice, senza inventare catture.
2. Scegli `uscita` dentro il checkout (`tmp-ux/<pagina>`) e cattura. Dopo, sposta le immagini **fuori dal repository**, in `~/oilmillsoft-notes/ux/<AAAA-MM-GG>-<pagina>/`.
3. **Guarda ogni cattura** con `Read`. Una revisione senza aver guardato le immagini non vale.

## 2. Valutazione
- Applica [checklist-pagina.md](checklist-pagina.md) a ogni pagina e viewport.
- Per ogni punto in dubbio leggi il codice della pagina: `src/pages/...`, `src/features/...` e i componenti di `src/ui/`, se il checkout li ha. Ne ricavi gli stati non catturati, i ruoli (`src/capabilities.js`), le etichette (`src/locales/it/translation.json`) e gli attributi accessibili.
- **Tastiera e focus** non si vedono in un PNG statico. Valuta dal codice (ordine, `aria-label`, ritorno del focus, `data-autofocus`) o con una cattura dopo `{"press": "Tab"}`. Dichiara come l'hai verificato.
- **Contrasto**: calcolalo dai colori del tema (`src/ui/theme.js`, se esiste) o dal DOM, con la formula della luminanza relativa. Non stimarlo a occhio.
- **Accessibilità automatica (axe)**: `@axe-core/playwright` non è installato, ed è una dipendenza da far approvare al titolare. Senza, scrivi nel report che i controlli automatici non sono stati eseguiti. L'automazione trova comunque solo una parte dei problemi.

## 3. Report
Per pagina, una tabella:

| # | Viewport | Screenshot | Elemento | Punto | Criterio | Severità | Problema | Correzione |
|---|---|---|---|---|---|---|---|---|
| 1 | phone | `~/oilmillsoft-notes/ux/2026-12-28-weighings/weighings-phone.png` | `weighings-table` / `src/pages/WeighingsPage.jsx:412` | G3 | — | MEDIO | 13 pesate alte 5.000 px | riga compatta: ticket, cliente, kg netto |

- **Elemento**: `data-test-subj`, oppure `file:line` del codice che lo produce.
- **Punto**: l'identificativo della checklist (`A2`, `G1`...). **Criterio**: WCAG (`2.5.8`), Nielsen (`N9`) o UI (`UI-3`).
- **Correzione**: concreta, con i componenti di `src/ui/` se la pagina è migrata, altrimenti con il comportamento atteso. Non riscrivere la pagina nel report.
- Ordina per severità, poi un elenco "Funziona bene" breve (solo ciò che va tenuto in una riscrittura) e "Non verificato" (stati non catturati, tastiera non provata, axe non eseguito).

## Regole
- La palette del titolare, il motivo delle foglie e la mappa della navigazione sono decisioni prese, non rilievi.
- Niente gusti personali: ogni rilievo cita un punto della checklist e uno scenario ("l'operatore al tablet non raggiunge Completa senza scorrere").
- Non modificare codice. Le correzioni le fanno `migrazione-pagina` o `frontend-mantine`.
- Il report non contiene dati personali: le catture usano solo il seed.

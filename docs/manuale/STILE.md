# Guida di stile del manuale

Regole per chi scrive o aggiorna il manuale di OilMillSoft (persone e agenti). Il sito è in
`docs/manuale/` (Astro Starlight), le pagine in `src/content/docs/`. Come lo si avvia è in
[README.md](README.md).

## 1. Per chi scriviamo

| Sezione | Cartella | Lettore | Tipo di pagina |
|---|---|---|---|
| Per iniziare | `per-iniziare/` | chiunque usi il programma la prima volta | spiegazione |
| Guide per ruolo | `ruoli/` | una persona con un ruolo preciso (Ufficio, Tablet, Mulettista, ...) | percorso: la giornata tipo, con i link alle funzioni |
| Funzioni | `funzioni/<area>/` | chi deve fare un'operazione | guida pratica: "come fare" |
| Amministrazione | `amministrazione/` | titolare, Amministratore, Superuser | guida pratica e spiegazione delle regole |
| Installazione ed esercizio | `installazione/` | il tecnico che installa e mantiene il server | guida pratica con comandi |
| Riferimento | `riferimento/` | chi cerca un dato preciso | tabelle: permessi, variabili, glossario |

Il lettore delle sezioni utente lavora in frantoio: conosce olive, olio, campagna e clienti,
non conosce il programma né l'informatica. Il lettore dell'installazione sa usare Linux e
Docker, non conosce il frantoio.

## 2. Lingua e tono

- Italiano, seconda persona singolare, imperativo: "Apri **Pesate**", "Scegli il cliente".
  Come `docs/go-live.md`.
- Frasi brevi, una informazione per frase. Paragrafi di poche righe.
- Concreto: di' cosa succede, con quali dati e quale risultato. Niente frasi che starebbero
  bene in qualsiasi manuale.
- Vietati: aggettivi promozionali (potente, semplice, intuitivo, veloce, completo, moderno),
  "in pochi clic", "basta", "semplicemente", "facilmente", "è importante notare che",
  "in questa sezione vedremo", "ricorda che" a inizio frase, riepiloghi finali che ripetono la
  pagina, emoji, punti esclamativi.
- Niente anglicismi quando c'è il termine italiano del programma: "pesata", non "weighing";
  "partita", non "ticket". I termini tecnici dell'installazione (container, volume, proxy)
  restano in inglese.
- I termini di dominio sono quelli del glossario (`riferimento/glossario.md`). La prima volta
  che compaiono in una pagina, collegali al glossario se il lettore potrebbe non conoscerli.
- Termini fissati, quando la UI ne usa più d'uno: "cassone" (non "cassetta"), "partita" (non
  "ticket"), "pesata validata", "personale d'ufficio" (Superuser, Amministratore, Ufficio),
  "amministratori" (Superuser e Amministratore).

## 3. Cosa citare e come

- **Etichette della UI** (voci di menu, schede, pulsanti, campi, messaggi): in grassetto ed
  esattamente come nei file di `apps/web-ui/src/locales/it/` (uno per area, per esempio `weighings.json`). Cercale con `grep`, non
  inventarle e non tradurle dall'inglese. Se un'etichetta è costruita dal codice e non la
  trovi, descrivi l'azione senza grassetto.
- **Menu**: scrivi "Dal menu, in **Lavorazione**, apri **Pesate**.", con la sezione e la voce
  come in `nav_sections.json` e `nav.json`. Le sezioni sono in `apps/web-ui/src/routes.jsx`
  (campo `section`).
- **Pagine**: la route si scrive solo nel riferimento e nell'amministrazione, tra backtick
  (`/weighings`).
- **Ruoli**: con i nomi della UI, in grassetto la prima volta in una pagina: **Superuser**,
  **Amministratore**, **Ufficio**, **Tablet**, **Mulettista**, **Visualizzatore**. I gruppi:
  "gli amministratori" = Superuser e Amministratore; "il personale d'ufficio" = Superuser,
  Amministratore e Ufficio.
- **Comandi, file, variabili**: tra backtick; i comandi in blocchi `sh` da copiare così come
  sono.
- **Normativa**: le spiegazioni normative che la UI non mostra più finiscono qui, in breve,
  con la fonte (decreto, articolo, circolare) presa da `docs/specs/`. Mai inventare una norma
  o un termine. Se la specifica dice che una scelta è del titolare, scrivilo.

## 4. Verità sul comportamento

Il manuale descrive quello che il programma fa davvero oggi, sul ramo in cui scrivi.

- Ogni affermazione su permessi, blocchi, calcoli, stati e scadenze deve venire dal codice:
  `apps/web-ui/src/capabilities.js` e `apps/backend/oilmill/permissions.py` per i permessi,
  `apps/backend/oilmill/services/` per le regole, `routes.jsx` per le pagine.
- Le specifiche in `docs/specs/` spiegano il perché, ma possono descrivere cose non ancora
  fatte: in caso di dubbio vince il codice.
- Funzioni non implementate o solo previste: non documentarle come esistenti. Se serve,
  una nota "Non ancora disponibile".
- Se non riesci a verificare un punto, lascialo nel testo con un commento
  `<!-- DA VERIFICARE: cosa e dove hai guardato -->` e segnalalo a chi coordina.
- La pagina **Debug** e l'app `oilmill_dev` esistono solo negli stack di sviluppo: non vanno
  nei manuali utente. Le pagine tecniche le citano solo per dire che in produzione non ci sono.

## 5. Struttura delle pagine

Frontmatter obbligatorio:

```yaml
---
title: Pesate
description: Registrare, correggere e validare le pesate delle olive.   # una riga, appare nella ricerca
sidebar:
  order: 2        # posizione nella sezione
---
```

Pagina di funzione (`funzioni/`), in quest'ordine, togliendo le sezioni che non servono:

1. Un paragrafo iniziale: a cosa serve, chi la usa, dove si apre ("Dal menu apri **Pesate**").
2. `## Chi può fare cosa`: tabella azione × ruoli, presa da `capabilities.js`.
3. `## Come ...`: una sezione per operazione ("Registrare una pesata a mano",
   "Validare una pesata"), con passi numerati. Un passo = un'azione dell'utente; il risultato
   atteso va nella stessa riga o subito dopo la lista.
4. `## Regole e controlli`: cosa il programma impedisce o chiede, e perché.
5. `## Problemi frequenti`: sintomo in grassetto, causa, rimedio.

Nelle sezioni "Regole e controlli" e "Problemi frequenti" un grassetto a inizio paragrafo o
voce di elenco, chiuso dal punto, è un titoletto ("**Il fascicolo è un avviso, non un
blocco.**"), non un'etichetta della UI.
6. `## Vedi anche`: link ad altre pagine.

Guida per ruolo (`ruoli/`): cosa vede chi entra con quel ruolo (pagina iniziale, voci di
menu), la giornata tipo in ordine cronologico con i link alle pagine di funzione, cosa il
ruolo non può fare e a chi chiedere.

Pagina di installazione: prerequisiti, passi con i comandi, come verificare che ha
funzionato, come tornare indietro.

## 6. Avvisi

Starlight rende questi blocchi:

```md
:::note
Informazione utile che non cambia il risultato.
:::

:::tip
Un modo più rapido o un'abitudine consigliata.
:::

:::caution
Un'operazione che non si annulla, o che blocca altri.
:::

:::danger
Perdita di dati, obblighi di legge, sanzioni.
:::
```

Al massimo due avvisi per sezione: se tutto è un avviso, nessuno lo è.

## 7. Link

- Tra pagine del manuale: assoluti, con la base e la barra finale:
  `[Pesate](/manuale/funzioni/conferimento/pesate/)`. Ancore: `/manuale/.../pesate/#validare-una-pesata`
  (l'ancora è il titolo in minuscolo, con i trattini). Il build fallisce sui link rotti.
- Verso file del repository (solo nell'installazione): il percorso tra backtick, senza link.
- Nessun link a siti esterni nelle sezioni utente (`per-iniziare`, `ruoli`, `funzioni`,
  `amministrazione`, `riferimento/permessi`, `riferimento/glossario`), tranne le fonti normative
  ufficiali. Le pagine tecniche (`installazione`, `riferimento/variabili`, `riferimento/comandi`)
  citano indirizzi e URL tra backtick, come valori da scrivere, non come link.

## 8. Screenshot

Gli screenshot si generano con Playwright sullo stack E2E con i dati di seed, dopo il
redesign della UI. Per ora ogni pagina segna dove andranno con un commento, che lo script
leggerà:

```md
<!-- screenshot: weighings-elenco | /weighings | office | Elenco delle pesate di oggi -->
```

Campi: identificativo (diventa `src/assets/screenshot/<id>.png`), route, ruolo con cui
entrare, didascalia. Niente immagini fatte a mano, niente dati personali veri.

I PNG li genera la skill `screenshot-manuale`. Poi `npm run screenshot:immagini` mette sotto ogni
marcatore con il suo PNG la riga `![didascalia](../…/assets/screenshot/<id>.png)`, e la toglie se il
PNG non c'è più: non scriverla a mano. Il marcatore resta, perché è la fonte dell'immagine.

## 9. Dati negli esempi

Solo dati inventati e riconoscibili come tali: "Azienda agricola Esempio", "Cliente Prova".
Mai codici fiscali, partite IVA, telefoni o indirizzi veri, nemmeno presi dal seed.

## 10. Prima di consegnare

```sh
cd docs/manuale && npm run build   # fallisce su link rotti e frontmatter errato
```

Controlla poi a mano: etichette in grassetto trovate in `apps/web-ui/src/locales/it/`, ruoli e
permessi uguali a `capabilities.js`, nessun `DA VERIFICARE` dimenticato senza segnalazione.
Lo script della skill `verifica-manuale` fa gran parte di questi controlli: lancialo con
`--codice` sul checkout che le pagine descrivono (la UI per le pagine utente, `release/produzione`
per installazione e riferimento).

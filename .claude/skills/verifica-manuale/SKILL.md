---
name: verifica-manuale
description: "Controlla le pagine del manuale di OilMillSoft (docs/manuale, Astro Starlight) contro il codice di un checkout (etichette e menu nelle traduzioni italiane, route, ruoli, variabili, comandi, percorsi) e contro docs/manuale/STILE.md, con file:riga e suggerimento. Usala dopo aver scritto o modificato pagine del manuale, prima di un commit della documentazione, o quando la UI cambia etichette o route."
argument-hint: "[pagine o cartelle...] [--codice <checkout>]"
allowed-tools: Read, Grep, Glob, Bash(node *), Bash(git rev-parse *), Bash(git -C * rev-parse *), Bash(git -C * log *)
---

# Verifica del manuale

Argomenti: `$ARGUMENTS`. Sono pagine o cartelle relative a `docs/manuale/src/content/docs`, più eventualmente `--codice`. Senza argomenti si controlla tutto il manuale.

## 1. Scegli il codice di riferimento
Il manuale descrive la UI di un branch preciso, e le etichette cambiano con il redesign.
- Checkout con il manuale: !`git rev-parse --show-toplevel` (branch !`git rev-parse --abbrev-ref HEAD`)
- Il codice di riferimento è, di default, lo stesso checkout.
- Se la UI descritta sta in un altro worktree, passalo con `--codice <root del checkout>`: per esempio `.claude/worktrees/ui-redesign` per la UI in migrazione, `.claude/worktrees/release` per l'integrazione. Prima controlla con `git -C <checkout> log -1 --oneline` che sia il commit giusto.
- Se non sai quale branch descrive il manuale, chiedilo a chi coordina prima di correggere etichette: un "errore" contro il branch sbagliato porta a una correzione sbagliata.

## 2. Esegui lo script
Dalla root del checkout che contiene `docs/manuale`:
```bash
node ${CLAUDE_SKILL_DIR}/scripts/verifica_manuale.mjs [--codice <checkout>] [pagine...]
```
Opzioni: `--manuale <cartella docs/manuale>` se il manuale sta in un altro checkout, `--json` per un'uscita da elaborare.

Exit code:

| Codice | Significato |
|---|---|
| 0 | nessun errore |
| 1 | almeno un errore |
| 2 | cartelle mancanti o argomenti sbagliati |

**Quale checkout passare a `--codice`**: quello che le pagine descrivono.
- Le pagine utente descrivono la UI del branch del redesign o di integrazione.
- Le pagine di installazione descrivono `release/produzione` (Caddy, `infra/https`, compose di produzione).

Con il checkout sbagliato escono rilievi falsi: un `main` senza `infra/https` dà una decina di "file o variabile inesistente". Se le sezioni seguono branch diversi, lancia lo script due volte, una per gruppo di pagine (argomento `pagine`).

Come lo script confronta le etichette:
- legge tutti i `.json` di `apps/web-ui/src/locales/it/` del checkout passato con `--codice`, cioè `translation.json` o i file per namespace del redesign;
- appaia i grassetti per paragrafo, quindi un grassetto che va a capo resta uno solo;
- nel testo, "…", "...", "N", "#N" e una parola tra «» valgono come segnaposto: **Analisi N registrata**, **Aggiungi la cultivar «nome»**.
- risolve l'annidamento di i18next (`$t(nav.admin)`, `$t(ns:chiave)`) prima del confronto;
- un valore con segnaposto (`{{count}} in attesa`) vale come modello solo se il suo testo fisso copre almeno metà delle lettere dell'etichetta, altrimenti accetterebbe qualunque frase che finisce con "in attesa";
- i titoli dei PDF del backend (`title="..."`) valgono come testi della UI; gli altri messaggi del backend valgono solo tra i sintomi di "Problemi frequenti", altrove sono l'avviso `testo-del-backend`.

| Tipo | Livello | Cosa vuol dire | Cosa fare |
|---|---|---|---|
| `etichetta-inesistente` | errore | il grassetto non è un valore delle traduzioni italiane (`locales/it/*.json`) né un ruolo | Usa l'etichetta suggerita se è quella. Se è enfasi, togli il grassetto. Se l'etichetta è costruita dal codice, descrivi l'azione senza grassetto (STILE §3) |
| `etichetta-maiuscole`, `etichetta-parziale` | avviso | esiste con maiuscole diverse, oppure solo dentro una frase più lunga | Controlla nella UI come compare davvero e copia la stringa esatta |
| `sintomo-non-trovato` | avviso | grassetto sotto "## Problemi frequenti" che non è un'etichetta né un messaggio del backend | Se cita un messaggio, copialo dal codice (servizi, `detail` degli errori) con "…" al posto dei valori; se è la descrizione del sintomo, va bene |
| `immagine-mancante` | errore | un'immagine `![...](...)` punta a un file che non esiste | Rigenera gli screenshot (`/screenshot-manuale`) o correggi il percorso |
| `immagine-id`, `immagine-didascalia`, `immagine-senza-marcatore` | avviso | lo screenshot non corrisponde al marcatore `<!-- screenshot: ... -->` subito sopra (id del file o testo alternativo diversi dalla didascalia), o non ha un marcatore | Rilancia lo script delle immagini del manuale, che le riscrive dai marcatori |
| `testo-del-backend` | avviso | il grassetto è un messaggio di un'API, non un testo della UI | La UI può mostrare un suo testo al posto del messaggio (una chiave di traduzione): controlla sullo schermo e copia quello |
| `grassetto-titoletto` | avviso | grassetto a inizio paragrafo seguito da `.` o `:` che non è un'etichetta | Va bene come titoletto, ma solo se non è un'etichetta della UI scritta male |
| `grassetto-non-etichetta` | avviso | grassetto nell'installazione che non è un'etichetta | Programmi, file e comandi vanno tra backtick |
| `menu-inesistente` | errore | "Dal menu apri **X**" con X diverso da ogni voce `nav.*` | Usa la voce suggerita |
| `route-inesistente` | errore | route tra backtick che non è nel router né sul server (`config/urls.py`, nginx) | Correggi la route |
| `route-fuori-posto` | avviso | route citata fuori da riferimento, amministrazione e installazione | Scrivi il nome della pagina (STILE §3) |
| `variabile-inesistente`, `variabile-sviluppo` | errore, avviso | variabile non trovata, o trovata solo in dev/E2E | Correggi il nome, oppure togli la variabile dal manuale di produzione |
| `comando-inesistente`, `comando-sviluppo` | errore | `manage.py <cmd>` inesistente, o di `oilmill_dev` | Correggi il comando. I comandi di sviluppo non vanno nei manuali |
| `file-inesistente` | errore | percorso del repository che non esiste | Correggi il percorso |
| `frontmatter` | errore | mancano `title` o `description` | STILE §5 |
| `dato-personale` | errore | CF, P.IVA, IBAN, telefono o email dall'aspetto reale | Usa un dato inventato e riconoscibile (STILE §9) |
| `link-esterno` | errore | link a un sito non istituzionale in una sezione utente | Toglilo, o cita la fonte normativa ufficiale (STILE §7) |
| `solo-sviluppo` | errore | Debug, `oilmill_dev` o `seed_e2e` in una sezione utente | Togli il riferimento (STILE §4) |
| `avvisi` | errore | più di due `:::note/tip/caution/danger` nella stessa sezione `##` | Tieni i due che contano (STILE §6) |
| `stile` | errore o avviso | frase vietata, emoji o punto esclamativo (errore); aggettivo promozionale, vocabolario generico o coda in "-ndo" (avviso) | Riscrivi con il fatto concreto (STILE §2) |

L'elenco `DA VERIFICARE ancora aperti` non è un errore. Va riportato a chi coordina, con la pagina e la riga.

Lo script **non** controlla i link interni: li controlla il build (`cd docs/manuale && npm run build`).

## 3. Cosa lo script non può controllare
Questi punti si verificano a mano, leggendo il codice. Fanno parte di ogni verifica e sono il lavoro dell'agente `verificatore-manuale`.
1. **Etichette dubbie**: un'etichetta può esistere nelle traduzioni ma non essere più usata. Trova la chiave (`grep -rn '"Testo"' apps/web-ui/src/locales/it/`) e cerca la chiave nel codice (`grep -rn "chiave" apps/web-ui/src`). Le chiavi costruite a runtime (`t(\`nav.${id}\`)`) non compaiono letterali: in quel caso cerca il prefisso.
2. **Percorsi di menu**: la voce deve essere visibile al ruolo a cui si rivolge la pagina. Controlla `roles` della route in `routes.jsx` e il filtro di `src/components/Navigation.jsx`. Non citare i gruppi del menu finché il redesign non li fissa.
3. **Chi può fare cosa**: ogni cella della tabella va confrontata con `src/capabilities.js` (UI) e con le permission class della view in `apps/backend/oilmill/views/` e `permissions.py` (server). Se le due fonti divergono, vince il server, e la divergenza va segnalata come bug.
4. **Comportamento**: numeri, termini, stati, blocchi e calcoli citati devono avere una prova nel codice, con `file:line`. Esempi: 15 minuti per annullare una validazione, 30 secondi di aggiornamento, 1000 righe al massimo. Le prove stanno in servizi, view, pagine e `src/offline/`. Se la specifica in `docs/specs/` e il codice divergono, il manuale segue il codice.
5. **Funzioni inesistenti**: un pulsante o un flusso descritto deve esistere nel componente della pagina. Una funzione solo prevista va tolta, oppure va nella nota "Non ancora disponibile".
6. **Tipo di pagina** (Diátaxis, STILE §1):
   - `funzioni/` sono guide pratiche, con passi numerati, un'azione per passo e il risultato atteso;
   - `per-iniziare/` spiega;
   - `ruoli/` è un percorso nella giornata tipo;
   - `riferimento/` sono tabelle;
   - `installazione/` sono passi con comandi, la verifica e come tornare indietro.

   Le spiegazioni lunghe dentro una guida vanno spostate in una pagina di concetti, e i passi dentro un riferimento vanno spostati in una guida.
7. **Ordine delle sezioni** delle pagine di funzione (STILE §5): introduzione, Chi può fare cosa, Come..., Regole e controlli, Problemi frequenti, Vedi anche.
8. **Normativa**: ogni norma citata ha la fonte, presa da `docs/specs/`. Una scelta che la specifica attribuisce al titolare va presentata come tale.
9. **Marcatori degli screenshot**: `node ${CLAUDE_SKILL_DIR}/../screenshot-manuale/scripts/elenco_screenshot.mjs > /dev/null` controlla formato, id, ruoli e duplicati.

## 4. Riporta
Per ogni pagina con problemi, una tabella:

| Riga | Tipo | Problema | Prova nel codice (`file:line`) | Correzione |
|---|---|---|---|---|

Poi i totali (errori dello script, avvisi accettati con il motivo, problemi trovati a mano), l'elenco dei `DA VERIFICARE` e il codice di riferimento usato (checkout e commit). Non riportare come problema ciò che hai deciso di accettare: scrivi perché lo accetti.

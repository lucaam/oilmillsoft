---
name: caccia-slop
description: Trova lo "slop" (codice, commenti, copy e test che costano lettura e manutenzione senza portare informazione o comportamento) nel backend Django o nella web-ui React di OilMillSoft, con il catalogo concordato B1-B8 e F1-F11, gli script di misura (duplicati per AST, vulture con i falsi positivi di Django, conteggi frontend, inventario dei data-test-subj) e un report file:line con azione e rischio. Sola lettura. Usala prima di un refactoring o di una pulizia, per misurare un'area, o quando l'utente chiede di cercare AI slop, codice morto o duplicazioni.
argument-hint: "backend|frontend [percorsi...]"
allowed-tools: Read, Grep, Glob, Bash(python3 *), Bash(uvx *), Bash(node *), Bash(cd apps/backend *), Bash(git diff *), Bash(git log *), Bash(git grep *), Bash(git show *), Bash(bash *)
---

# Caccia allo slop

Ambito: `$ARGUMENTS` (primo argomento `backend` o `frontend`, poi i percorsi; senza percorsi, tutta l'area).

**Slop** è ciò che un lettore deve attraversare senza ricavarne informazione o comportamento:
- il commento che ripete la riga sotto;
- la seconda copia di un helper;
- il `try` che non può scattare;
- il messaggio da tre righe dove ne basta una;
- il test che passa anche col codice rotto.

La misura è il costo per chi legge e mantiene, non il gusto.

La skill **non modifica nulla**: produce un report. Le correzioni le fa `refactor-backend`, `frontend-mantine` o `refactor-frontend`, con la skill `refactor-sicuro`.

## Procedura
1. **Misura** l'area con gli script, prima di leggere. I numeri servono a scegliere dove guardare e a confrontare prima e dopo:
   - backend, dalla root del repository:
     - le misure: `bash ${CLAUDE_SKILL_DIR}/scripts/misura_backend.sh [percorsi]`;
     - i duplicati: `python3 ${CLAUDE_SKILL_DIR}/scripts/duplicati_ast.py apps/backend/oilmill` (opzioni in [catalogo-backend.md](catalogo-backend.md), B2);
     - il codice morto: la pipeline vulture **completa** di B4 nel catalogo, con whitelist, `--ignore-decorators` e `vulture_filtra.py`. vulture da solo dà centinaia di falsi positivi di Django;
   - frontend: `bash ${CLAUDE_SKILL_DIR}/scripts/misura_frontend.sh [percorsi]` e, se c'è un branch di base, `node ${CLAUDE_SKILL_DIR}/scripts/test_subj.mjs --base <ref>`.
2. **Leggi** i file dell'ambito, uno per uno, con il catalogo dell'area accanto: [catalogo-backend.md](catalogo-backend.md) oppure [catalogo-frontend.md](catalogo-frontend.md).
3. **Verifica ogni candidato** prima di scriverlo. Un falso positivo costa più di un rilievo mancato, perché chi corregge si fida del report.
   - Codice morto: cerca gli usi anche nei test, negli E2E, nelle stringhe e nel codice dinamico:
     - `getattr`, nomi di URL (`reverse("...")`), task Celery per nome, `receiver` dei signal, `Meta`, admin, management command;
     - chiavi i18n costruite con template string, `data-test-subj` usati solo da `tests/e2e`.
   - Duplicati: confronta il comportamento, non solo il testo. Due `_error` con messaggi diversi non sono la stessa funzione.
   - Difensivo: dimostra che il ramo non può scattare (tipo del campo, vincolo del DB, chiamante unico), oppure lascialo.
4. **Classifica** con gli identificativi del catalogo e scegli l'azione: `cancella`, `fondi in <dove>`, `riscrivi in una riga`, `sposta in <dove>`, `tieni` (eccezione voluta, con il motivo).
5. **Scrivi il report** nel formato sotto.

## Catalogo (identificativi)
| Id | Backend | Id | Frontend |
|---|---|---|---|
| B1 | Commenti e docstring che ripetono il codice, incollano le specifiche o raccontano la storia (ondate, pacchetti, giri di correzione) | F1 | Copy prolissa: più di titolo e una riga di descrizione per pagina; citazioni di legge, pagine della guida SIAN, nomi di formati interni nella UI |
| B2 | Duplicazioni tra moduli (classi d'errore, `_error`, `money`/`quantize`, `_user`, `_iso`, `_body`, `publish`, `_paginate`, `_int_param`) | F2 | Errori e successi fatti a mano (callout `danger` o verdi fissi) invece del componente condiviso e del toast |
| B3 | Alias, re-export e wrapper che passano solo argomenti | F3 | Commenti che citano ondate, pacchetti o spec; chiavi `_owner` nelle traduzioni |
| B4 | Codice morto (vulture filtrato, funzioni usate solo dai test, slot e stub di Fase 2 inutilizzati) | F4 | Più componenti per lo stesso pattern (cinque ReasonModal/VoidModal) |
| B5 | Codice difensivo che non può scattare (`except Exception` non voluti, `getattr` con default su campi certi, doppie validazioni) | F5 | Stili per singolo componente invece del tema (`TOUCH_TARGET`, `css`, `style` inline), CSS-in-JS nel codice nuovo |
| B6 | Reimplementazioni di ciò che lo stack offre (paginazione a mano, parsing dei decimali in ogni servizio) | F6 | Telefono: liste non compatte, righe-card alte, scroll orizzontale |
| B7 | Messaggi d'errore e `detail` prolissi, con citazioni normative | F7 | Slop React: `useEffect` per stato derivato o eventi, stato duplicato, `useMemo`/`useCallback` rituali, `catch` che ingoiano, `fetch` fuori da `src/lib/api.js`, `new Date()` sparso, `NumberInput` per quantità, `toFixed` per mostrare, testo senza `t()` |
| B8 | Test che non verificano niente, che verificano l'implementazione, o file di test e di helper nominati per storia (`test_wave_*`, `*_fix_round*`, `whp_helpers`) invece che per area | F8 | Codice morto JS: export non usati, file non importati, chiavi di traduzione non usate |
| | | F9 | `data-test-subj` rimosso o rinominato: rompe il contratto con gli E2E (≈2.600 riferimenti). È sempre ALTO |
| | | F10 | Import di `@elastic/eui`, `@emotion/*` o `moment`: non sono più dipendenze della web-ui, ogni import è un rilievo (e non compila) |
| | | F11 | Test vitest che non verificano niente: snapshot enormi, assert sull'implementazione, `findBy` con timeout allungati |

## Eccezioni da tenere (non sono slop)
- Il `try/except` intorno alla pubblicazione su Redis, websocket e push dopo il commit: un Redis giù non deve mai dare 500 (`CLAUDE.md`, invariante "Pubblicazione").
- Le note sull'ordine dei lock e sui rischi di concorrenza, purché concise (`docs/specs/amministrazione-sian-pacchetti.md` §1.4).
- Un riferimento normativo in una riga accanto alla regola che lo applica (es. `# D.Lgs. 231/2017 art. 17: un lotto, un proprietario`).
- Gli adattatori voluti in attesa di dati esterni: SIAN `provisional_csv_v0`, SdI `manual_xml_v1`, RT manuale con la sua astrazione.
- I vincoli di privacy espliciti (allow-list dei payload pubblici, `public_payloads.py`).
- I `data-test-subj`, anche se nessun test li usa ancora: sono il contratto per gli E2E futuri.

## Report
Scrivi il report nella risposta, o in `~/oilmillsoft-notes/slop/<area>-<AAAA-MM-GG>.md` se supera le 150 righe, e dai il percorso. Il report contiene, in ordine:

1. **Misure**: tabella delle metriche degli script (righe totali, righe di commento e docstring e percentuale, duplicati per gruppo, candidati vulture prima e dopo il filtro; frontend: callout fatti a mano, `TOUCH_TARGET`, riferimenti a ondate, import di EUI, Emotion o `moment`, che devono restare zero).
2. **Rilievi**: una riga per rilievo.

   | # | Id | `file:line` | Evidenza (breve) | Azione | Rischio | Righe |
   |---|---|---|---|---|---|---|

   - Rischio `nessuno`: solo commenti o codice morto verificato.
   - Rischio `test`: cambia il codice, ma i test esistenti lo coprono.
   - Rischio `contratto`: tocca URL, status, campi, `code`, formati, `data-test-subj`. Va deciso con chi coordina.
   - Righe: le righe che si tolgono.
3. **Gruppi**: i duplicati raccolti in gruppi, ciascuno con la copia da tenere e le altre.
4. **Priorità**: i 10 interventi con il miglior rapporto tra righe tolte e rischio.
5. **Non controllato**: cosa non hai letto o non hai potuto verificare.

Non gonfiare il report. Un rilievo di categoria B1 che vale per cento docstring di un file è **una** riga (`services/bottling.py: 23 docstring di funzione che ripetono il nome, 1–50 docstring di modulo`), non cento.

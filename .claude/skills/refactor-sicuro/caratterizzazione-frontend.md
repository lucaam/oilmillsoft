# Caratterizzare una pagina della web-ui prima di toccarla

Si caratterizza prima di rifattorizzare una pagina, di unificare componenti duplicati, di aggiornare una libreria (React 19, Mantine 9) o di riscrivere un flusso; nei checkout che hanno ancora EUI, prima di migrare una pagina a Mantine. Lo scopo è fissare **quello che la pagina fa oggi**, con test che passano prima e dopo senza modifiche. Un test di caratterizzazione registra il comportamento attuale anche quando sembra sbagliato: un bug trovato si annota e si corregge **dopo**, in un commit a parte con il suo test (Feathers, *Working Effectively with Legacy Code*).

## 1. Inventario (prima di scrivere codice)
1. **File della pagina**: la pagina (`src/pages/<Pagina>.jsx`, `src/pages/<area>/`), le sue feature (`src/features/<area>/`) e i componenti condivisi che usa. Elencali nel report.
2. **`data-test-subj` della pagina**: estrai quelli definiti nei suoi file:
   ```bash
   grep -rhoE "data-test-subj=(\"[^\"]+\"|\{\`[^\`]+\`\})|testSubj=\"[^\"]+\"" <file della pagina> | sort -u
   ```
   Per ciascuno, trova i test che lo usano: `grep -rln '<subj>' tests/e2e apps/web-ui/src`.

   L'inventario completo e il confronto con la base vengono da `node .claude/skills/caccia-slop/scripts/test_subj.mjs`; dopo la migrazione si lancia `--base <commit di partenza>`.
3. **Selettori interni della libreria** nei test della pagina: `confirmModalConfirmButton`, `confirmModalCancelButton`, `euiFlyoutCloseButton`, `comboBoxSearchInput`, `comboBoxToggleListButton`, `checkboxSelectRow-*`, `euiCollapsedItemActionsButton`, `.euiToast`. `test_subj.mjs` li elenca come "interno della libreria". Vanno sostituiti con `data-test-subj` nostri **nello stesso commit** della migrazione.
4. **E2E che toccano la pagina**:
   - `grep -rln "goto('/<route>'" tests/e2e`;
   - gli helper (`tests/e2e/helpers/*.js`) che la aprono;
   - gli spec che usano i suoi `data-test-subj`.

   Elencali.
5. **Test esistenti della pagina**: `src/pages/__tests__/<Pagina>.test.jsx` e `src/features/<area>/__tests__/`. Lanciali e annota il risultato: `npm run -w apps/web-ui test -- --run <file>`. Un test rosso **prima** di toccare è una condizione di stop: segnalalo, non correggerlo nel refactoring.

## 2. Test di caratterizzazione (vitest + Testing Library)
Scrivili solo dove i test esistenti non coprono il comportamento. Copri questi casi:

| Caso | Cosa asserire |
|---|---|
| Dati caricati | i valori come li vede l'utente, con attesi **letterali** scritti a mano ("1.234,567 kg", "28/12/2026"), mai calcolati con `src/lib/format.js` |
| Lista vuota | il messaggio di vuoto, distinto dall'errore |
| Errore API (500, 403) | l'errore è visibile e **non** sembra "nessun dato" |
| Ruoli | le azioni nascoste o disabilitate per un ruolo (utente diverso in `/auth/state/`), coerenti con `src/capabilities.js` |
| Azione principale | il corpo esatto del POST/PATCH (`toHaveBeenCalledWith` sul corpo: è il contratto con il backend) e ciò che la pagina mostra dopo |
| Doppio submit | un secondo clic durante l'invio non manda una seconda richiesta |
| Undo | si registra solo dopo una risposta `ok` |

### Come scriverli in questo repository
- **Rete**: stub di `fetch` al confine, con una mappa delle route, come in `src/pages/__tests__/WeighingsPage.test.jsx:33-55` (`vi.stubGlobal('fetch', fetchMock)`).
  - Le risposte hanno la **forma reale** dell'API: decimali come stringhe, paginazione `{count, next, results}`.
  - Una richiesta non prevista **fa fallire il test** (`throw new Error(\`richiesta non prevista: ${method} ${path}\`)`). Il default `return answer({})` di `WeighingsPage.test.jsx:52` lascia passare un test che chiama l'endpoint sbagliato.
- **Provider**: i test avvolgono la pagina in `UiProvider` di `src/ui/`, `MemoryRouter` e, dove serve, `ConnectivityProvider`. Nei checkout precedenti al pacchetto P10 c'era anche `EuiProvider`. Se `src/ui/` o `src/test/` offrono un helper di render, usa quello. Se non c'è, avvolgi a mano e segnala che manca.
- **Query**:
  - per i comportamenti visibili: `screen.getByRole('button', { name: '...' })` e `getByLabelText`, con il testo italiano (`src/test/setup.js` imposta `it`);
  - per verificare il contratto dei selettori: `getByTestId`, che legge `data-test-subj` (`src/test/setup.js` imposta `testIdAttribute`);
  - mai classi CSS della libreria, mai `container.querySelector`.
- **Indipendenti dalla libreria**: un test di caratterizzazione scritto prima del refactoring, o dell'aggiornamento di libreria, deve passare **identico** dopo. È questa la prova che il comportamento non è cambiato.
  - Se un test usa un selettore interno della libreria, sostituiscilo con il nostro `data-test-subj` o con ruolo e nome, **prima** del refactoring e in un commit separato.
  - Altrimenti cambialo nel commit della migrazione e scrivilo nel messaggio.
- **Notifiche**: i test esistenti mockano `NotificationProvider` e raccolgono i toast in un array (`WeighingsPage.test.jsx:11-14`). Dopo la migrazione, `notify` di `src/ui/` sostituisce `addToast`. Asserisci il testo del toast, non la chiamata.
- **Timeout**: non allungarli. Se un `findBy` scade, la causa è un'attesa sbagliata o un render troppo grande.

### Ogni test deve poter fallire
Prima di consegnare, per ogni test nuovo:
1. nomina la modifica di produzione che lo fa fallire, per esempio "se l'errore 500 non viene mostrato";
2. falla davvero: commenta la riga, lancia il test e verifica che fallisca per il motivo atteso;
3. ripristina la riga.

Un test che resta verde con la riga commentata non vale e va riscritto.

## 3. Linea di base degli E2E
Prima della migrazione lancia gli E2E della pagina, sullo stack isolato e sotto lock:
```bash
flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-<pacchetto>-e2e dev/e2e/run.sh tests/e2e/<spec>.js
```
Annota passati, falliti e saltati. Un fallimento già presente sulla base non si corregge di nascosto: va nel report come "già rosso sulla base".

Finché lo stack gira non modificare i file in `apps/web-ui/src`: sono montati in bind.

## 4. Catture prima e dopo (facoltative)
Con la skill `cattura-pagine` cattura la pagina sulle tre viewport prima e dopo la migrazione, con gli stessi `id` e due cartelle di uscita diverse. Il confronto lo fa una persona o `revisore-ux`: un PNG diverso non è un errore, una funzione sparita sì.

## 5. Dopo la migrazione
- I test di caratterizzazione passano **senza modifiche**, salvo i selettori interni della libreria dichiarati.
- `node .claude/skills/caccia-slop/scripts/test_subj.mjs --base <commit di partenza>` esce con 0.
- `grep -rlnE "from '(@elastic/eui|@emotion/|moment)" <file della pagina>` non trova niente.
- Lint, vitest e build sono verdi; gli E2E della linea di base hanno lo stesso esito.

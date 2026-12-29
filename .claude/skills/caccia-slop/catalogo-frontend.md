# Catalogo dello slop frontend (F1-F11)

Vale per `apps/web-ui/src` e per i test che lo toccano (`src/**/__tests__`, `*.test.*`, `tests/e2e`). Gli esempi sono verificati su `3d385a0`, l'ultimo commit prima della migrazione a Mantine.

Ogni voce ha sei parti:
- **pattern**;
- **come trovarlo** (comando);
- **evidenza necessaria** per scriverlo nel report;
- **falsi positivi** comuni;
- **azione**;
- **confidenza**: ALTA (si corregge senza discutere), MEDIA (serve leggere il contesto), BASSA (solo da segnalare).

Le misure complessive le dà `bash .claude/skills/caccia-slop/scripts/misura_frontend.sh [percorsi]`; i comandi qui sotto servono a trovare le righe.

Valgono le regole di `.claude/agents/frontend-mantine.md` (Mantine, `src/ui/`; durante la convivenza con EUI, le sue due modalità):
- design system in `src/ui/`, importato dal barrel `'../ui'`;
- `ErrorAlert` per gli errori, `notify` per i successi, `ConfirmModal` per le conferme, `ReasonModal` per le motivazioni;
- `DecimalInput` per le quantità e `DateField` per le date;
- la modalità touch come variante del tema.

Un rilievo che propone un'alternativa deve citare il componente di `src/ui/` che esiste davvero. Se `src/ui/` non ha ancora quel componente, l'azione è "segnala a chi scrive `src/ui`", non "creane uno nella pagina".

---

## F1. Copy prolissa e riferimenti interni nella UI
- **Pattern**: una pagina mostra più di un titolo e una riga di descrizione. Nei testi compaiono citazioni di legge, numeri di pagina della guida SIAN, nomi di formati interni (`provisional_csv_v0`, `manual_xml_v1`), codici di spec o di pacchetto. Oppure il testo è da marketing ("facilmente", "in pochi clic"), con punti esclamativi, messaggi generici ("Operazione completata con successo", "Si è verificato un errore") o bottoni vaghi ("OK", "Invia", "Conferma", "Sì").
- **Come trovarlo**:
  - `grep -rnE '"[^"]*": "[^"]*(art\. ?[0-9]|D\.Lgs|D\.M\.|DPR|Reg\. ?(UE|CE)|L\. [0-9]+/|pag(ina|\.) ?[0-9]+|circolare)' apps/web-ui/src/locales/it/*.json` (con `grep -rn`): 60 righe a `3d385a0`;
  - `awk 'length($0) > 260' apps/web-ui/src/locales/it/*.json`: 14 valori molto lunghi;
  - `grep -rnE '"(OK|Ok|Invia|Conferma|Sì|No)"' apps/web-ui/src/locales/it/*.json` (con `grep -rn`);
  - `grep -rnE 'con successo|Si è verificato un errore|andato storto|facilmente|semplicemente|!"' apps/web-ui/src/locales/it/*.json` (con `grep -rn`).
- **Esempi**:
  - `src/locales/it/translation.json:1594`: `cash_limit` cita il D.Lgs. 231/2007 art. 49;
  - `:1899`: `threshold_description` cita la L. 9/2013;
  - `:2708`: `catering_note` è un paragrafo normativo.
- **Evidenza necessaria**: la chiave e il punto in cui la pagina la mostra (`grep -rn "'<chiave>'" apps/web-ui/src`). Una chiave non usata è F8, non F1.
- **Falsi positivi**: la stessa citazione in un testo che non va alla UI, come un PDF stampato (DDT, ricevuta) o un export. Lì il riferimento di legge può essere obbligatorio. Controlla dove finisce la chiave prima di proporre di toglierla.
- **Azione**:
  - titolo e una riga di descrizione;
  - lo spiegone va nell'aiuto contestuale (icona "i" o popover) o nel manuale (`docs/manuale/`);
  - la citazione normativa resta, in una riga, nel commento del codice o nel manuale;
  - bottoni con verbo e oggetto ("Registra pesata"); errori che dicono cosa è fallito e come rimediare; successi che nominano la cosa ("Pesata registrata").

  Modifica `it` ed `en` nello stesso commit.
- **Confidenza**: MEDIA per i testi lunghi (decide chi coordina la UI), ALTA per "OK/Invia/Sì" ed esclamativi.

## F2. Errori e successi fatti a mano
- **Pattern**: un `EuiCallOut color="danger"` scritto nella pagina per mostrare un errore API (279 a `3d385a0`), o un callout verde fisso dopo un salvataggio (43). Dopo la migrazione, un `<Alert>` di Mantine fuori da `src/ui/`.
- **Come trovarlo**: `misura_frontend.sh` (righe "Callout EUI ..." e "`<Alert>` Mantine fuori da `src/ui`") e la tabella "File con più callout danger". Per le righe: `grep -rn -A3 '<EuiCallOut' <percorso> | grep -E 'color="(danger|success)"'`.
- **Esempi**:
  - `src/features/retail/RetailPolicyPanel.jsx:140`: callout verde `policy-retail-saved`;
  - `src/features/sian/SianCodesTab.jsx:141`: callout verde `sian-code-saved`;
  - `src/features/cooperative/SettlementsTab.jsx`: 7 callout danger.
- **Evidenza necessaria**: il callout mostra un errore o un esito transitorio, non un avviso permanente di stato.
- **Falsi positivi**:
  - un avviso **di stato** che deve restare visibile (blocco normativo, dato mancante, conflitto offline) non è un successo transitorio: resta un callout o un `Alert` di `src/ui/`, non un toast;
  - un errore di validazione accanto al campo va sul campo (`error` del form), non in `ErrorAlert`.
- **Azione**: errore → `ErrorAlert` di `src/ui/`; successo → `notify(...)` (toast).

  **Il `data-test-subj` resta**: se il callout verde aveva `data-test-subj="policy-retail-saved"`, il toast o l'elemento equivalente lo porta identico. Verifica nel DOM che ci arrivi: se `notify` non lo inoltra, fermati e segnala (F9).
- **Confidenza**: ALTA per gli errori API; MEDIA per i successi (controlla gli E2E che li leggono).

## F3. Commenti con la storia e chiavi `_owner`
- **Pattern**: commenti che citano ondate, pacchetti, spec, paragrafi o slot ("ADM-1 §3.2", "wave H", "WP-PAG", "Slot ...", "docs/specs/...", "fix round"), e chiavi `"_owner": "WP3"` nelle traduzioni. A `3d385a0` sono 716 righe nei sorgenti, 190 nei test e 28 chiavi `_owner` per lingua.
- **Come trovarlo**: `misura_frontend.sh` (tabella "File con più riferimenti a ondate e spec") e `grep -n '"_owner"' apps/web-ui/src/locales/*/*.json`.
- **Esempi**:
  - `src/capabilities.js:18-19` (`// ADM-1 §3.2`, `// F6+ADM-2 §4.2`);
  - `src/pages/QueuePage.jsx:33-34` ("Phase 2 slots of the page (fase-2-funzioni-competitor.md §5.5 ...)");
  - `src/locales/it/translation.json:536` (`"_owner": "WP3"`).
- **Evidenza necessaria**: il commento non dice nulla che il codice non mostri, oltre alla provenienza. Se contiene anche un *perché* non ovvio (una regola di dominio, un vincolo di privacy, un'eccezione di sicurezza), quel perché resta in una riga.
- **Falsi positivi**: un riferimento normativo in una riga accanto alla regola che lo applica. È tra le eccezioni del SKILL.md.
- **Azione**: cancella la storia (sta in git); riscrivi in una riga il perché, se c'è. Togli le chiavi `_owner` da `it` ed `en` insieme.
- **Confidenza**: ALTA.

## F4. Più componenti per lo stesso pattern
- **Pattern**: lo stesso dialogo o widget riscritto in più feature. A `3d385a0` ci sono otto modali di motivazione o annullo:
  - `src/features/sian/SianReasonModal.jsx:27`;
  - `src/features/haccp/VoidModal.jsx:25`;
  - `src/features/cooperative/ReasonModal.jsx:24`;
  - `src/features/purchases/PurchaseModals.jsx:29`;
  - `src/features/credits/VoidModal.jsx:32`;
  - `src/features/bottling/ReasonModal.jsx:26`;
  - `src/features/credits/ReasonModal.jsx:26`;
  - `src/features/booking/BookingFlyout.jsx:273` (`CancelModal`).
- **Come trovarlo**: `grep -rnE "function \w*(Reason|Void|Cancel)\w*Modal\b" apps/web-ui/src --include=*.jsx | grep -v __tests__`. Per altri pattern (flyout di form, badge di stato, empty state) cerca i nomi simili e confronta le props.
- **Evidenza necessaria**: le varianti fanno la stessa cosa (motivo obbligatorio di N caratteri, conferma, annulla). Elenca le differenze reali di props e comportamento (data minima, avviso offline, testo del bottone): diventano props di `ReasonModal`, non motivi per tenere le copie.
- **Falsi positivi**: un dialogo con regole proprie (data minima legata a un documento, campi in più) può essere una composizione di `ReasonModal` più un campo, non una copia.
- **Azione**: un solo componente in `src/ui/` (`ReasonModal`, `ConfirmModal`). Le feature passano props. I `data-test-subj` di ogni variante si conservano tramite una prop (`testSubj`) che produce gli stessi valori di prima.
- **Confidenza**: ALTA sull'unificazione, MEDIA sull'elenco delle props.

## F5. Stili per componente invece del tema
- **Pattern**:
  - `TOUCH_TARGET` o `touchCss` applicati a mano a ogni bottone (256 riferimenti a `TOUCH_TARGET` e 28 a `touchCss` a `3d385a0`). C'è anche una costante duplicata: `src/components/DataTable.jsx:35` (`{ minHeight: 48 }`) contro `src/hooks/useLayoutMode.js:67` (`{ minHeight: 48, minWidth: 48 }`);
  - prop `css=` di Emotion (454) e `style={{` inline (126);
  - colori esadecimali e px magici nei componenti.
- **Come trovarlo**: `misura_frontend.sh`; `grep -rnE "#[0-9a-fA-F]{3,8}\b|[0-9]+px" <percorso>` nei `.jsx`.
- **Evidenza necessaria**: lo stile ripete una decisione che vale per tutta l'app (altezza touch, spaziatura, colore del marchio).
- **Falsi positivi**: dimensioni legate al contenuto (larghezza di una colonna numerica, altezza di un grafico), la stampa (`src/lib/print.js`, DDT), lo schermo TV.
- **Azione**:
  - la modalità touch è una **variante del tema** di `src/ui/theme.js`, con `defaultProps` più grandi in `theme.components` (Mantine: `Button.extend({ defaultProps: { size: ... } })`), mai override per componente;
  - nel codice Mantine nuovo niente CSS-in-JS: props di stile di Mantine, tema e, raramente, CSS module;
  - colori solo dal tema: la palette del titolare è configurabile dagli amministratori, quindi un esadecimale scritto in un componente la scavalca.
- **Confidenza**: ALTA per `TOUCH_TARGET` e colori; MEDIA per `style` inline.

## F6. Telefono: liste non compatte
- **Pattern**: sul telefono (412×915) ogni riga diventa una card alta con tutte le colonne. A `3d385a0` una lista di 13 pesate è alta circa 5.000 px. Altri sintomi: scroll orizzontale, azioni nascoste in "⋯" senza alternativa, flyout che non va a tutto schermo.
- **Come trovarlo**: **non con grep**. Cattura la pagina con la skill `cattura-pagine` (`viewport: phone`, `pagina_intera: true`) e misura l'altezza del PNG. Il codice delle card sta in `src/components/DataTable.jsx` (prop `cards`, righe 307-372 a `3d385a0`) e, dopo la migrazione, in `src/ui/DataTable/`.
- **Evidenza necessaria**: lo screenshot e l'altezza, oppure la larghezza oltre 412 px (scroll orizzontale).
- **Falsi positivi**: le pagine che il titolare non prevede sul telefono (amministrazione, SIAN). Chiedi a chi coordina la UI quali pagine valgono sul telefono.
- **Azione**: riga compatta con 2-3 campi (identificativo, cliente, kg o stato), dettaglio su tocco, azione principale raggiungibile senza menu.
- **Confidenza**: MEDIA.

## F7. Slop React
| Pattern | Come trovarlo | Esempio a `3d385a0` | Azione |
|---|---|---|---|
| `useEffect` che imposta stato derivato da props o stato | `grep -rnE "useEffect\(\(\) => \{?\s*set[A-Z]\w*\(" <percorso>` | `src/pages/QueuePage.jsx:183` (`setDismissed(new Set())` a ogni cambio di `data.suggestions`); `src/pages/PublicQueueViewPage.jsx:275` | calcolo durante il render, oppure `key={...}` per azzerare un sottoalbero (react.dev, "You Might Not Need an Effect") |
| `catch` che ingoia l'errore | comando `F7-1` (sotto) | `src/features/quality/SampleFlyout.jsx:106` (`.catch(() => {})` su una fetch: la lista resta vuota e sembra "nessun dato") | mostra l'errore con `ErrorAlert` o rilancia. Tieni il `catch` solo se il fallimento è innocuo per contratto, con una riga che dice perché (`src/offline/readCache.js:188`: pulizia della cache, innocua) |
| `fetch` fuori da `src/lib/api.js` | `grep -rnE '\bfetch\(' <percorso>` | nessuno a `3d385a0` (migrazione finita nella Fase 1) | `apiFetch` / `fetchAll` |
| `new Date()` per decidere "oggi", la campagna o un default di data | `grep -rn 'new Date(' <percorso>` (56); `grep -rnE "toISOString\(\)\.slice\(0, 10\)" <percorso>` | `src/features/labels/StockTab.jsx:39` (`today()` col fuso del browser, copia sbagliata di `millToday` di `src/lib/format.js:98`, che usa Europe/Rome) | "oggi" e "campagna" li decide il backend o `src/lib/format.js` (`millToday`, `millTimeNow`); date con `DateField` / `@mantine/dates` e `dayjs`, mai `moment` (44 usi a `3d385a0`, es. `src/features/compliance/useCustomerDocumentActions.jsx:3`) |
| Quantità come numeri | comando `F7-2` (sotto) | `src/pages/PriceListPage.jsx:83`, `src/features/labels/LabelsPolicyPanel.jsx:31` (`Number(x).toFixed(2)`) | le quantità restano stringhe Decimal formattate da `src/lib/format.js`. Per kg, litri, euro e percentuali **mai** `NumberInput` di Mantine, che restituisce numeri: si usa `DecimalInput` di `src/ui/` |
| Testo senza `t()` | `grep -rnE '>[A-ZÀ-Ù][a-zà-ù]+( [a-zà-ù]+)+<' <percorso>` nei `.jsx` | da verificare caso per caso | `t('chiave')` con la chiave in `it` ed `en` |
| `useMemo`/`useCallback` rituali | conteggio per file; leggi se l'identità serve a una dipendenza o a una prop memoizzata | — | togli dove non serve; tieni `items` stabili delle tabelle (regola del progetto: il polling non deve riportare a pagina 1) |
| Controlli di ruolo sparsi | comando `F7-3` (sotto) | — | `can(user, CAPABILITIES.x)` di `src/capabilities.js` |
| `console.log` dimenticati | comando `F7-4` (sotto) (2) | — | togli |

Comandi della tabella:
```bash
# F7-1
grep -rnE "catch\s*(\(\w*\))?\s*\{\s*\}|\.catch\(\(\)\s*=>\s*(\{\s*\}|null|undefined)\)" <percorso>
# F7-2
grep -rnE 'parseFloat\(|\bNumber\(|toFixed\(' <percorso>
# F7-3
grep -rnE "\.role\s*===|is_superuser|is_staff" <percorso>
# F7-4
grep -rnE "console\.(log|debug)\(" <percorso>
```

- **Evidenza necessaria**: per l'effect, lo stato impostato si può calcolare dalle sole props e dallo stato; per il `catch`, il fallimento cambia ciò che l'utente vede.
- **Falsi positivi**:
  - effect che sincronizzano un sistema esterno (websocket, timer, `localStorage`, focus);
  - `new Date()` per un timestamp tecnico (`createdAt` di una notifica locale, `src/notifications/NotificationProvider.jsx:318`; l'ora dell'ultimo caricamento, `src/pages/CustomersPage.jsx:135`);
  - l'aritmetica di date ISO a mezzogiorno UTC (`shiftDay` in `src/pages/RevenueTodayPage.jsx:66`), che è corretta;
  - `Number(...)` su conteggi e indici, non su quantità.
- **Confidenza**: ALTA per `catch` vuoti su fetch e `NumberInput` per quantità; MEDIA per gli effect.

## F8. Codice morto JS
- **Pattern**: export mai importati, file non raggiungibili da `src/main.jsx`, chiavi di traduzione mai usate, props mai passate.
- **Come trovarlo**:
  - `npx --yes knip --directory apps/web-ui` e `npx --yes knip --directory apps/web-ui --production`. Il secondo conta perché i test importano il codice e nascondono quello morto. È uno strumento effimero: non aggiungerlo a `package.json` senza l'OK del titolare;
  - export singolo: `grep -rn "<nome>" apps/web-ui/src tests/e2e`;
  - chiavi di traduzione: cerca la chiave intera e i suoi prefissi, perché molte sono costruite (`t(\`stock.${kind}.title\`)`).
- **Esempi**: nessuno verificato a `3d385a0`. `src/serviceWorkerRegistration.js` sembra morto (l'offline è senza service worker) ma non lo è: `src/main.jsx:33` lo importa per **disinstallare** i service worker vecchi.
- **Evidenza necessaria**: zero usi, compresi i test, gli E2E, le chiavi costruite e gli import dinamici.
- **Falsi positivi**: gli slot e i punti di montaggio voluti. Le ondate sono chiuse: uno slot vuoto oggi è morto, salvo che il SKILL.md lo elenchi tra le eccezioni.
- **Azione**: cancella; per le chiavi, togli da `it` ed `en` insieme.
- **Confidenza**: ALTA con zero usi verificati, BASSA con la sola uscita di knip.

## F9. `data-test-subj` rimosso o rinominato
- **Pattern**: un `data-test-subj` presente alla base manca nella testa. Può succedere perché l'elemento è stato riscritto (EUI → Mantine), perché il callout è diventato un toast, o perché un componente unificato produce valori diversi.
- **Come trovarlo**: `node .claude/skills/caccia-slop/scripts/test_subj.mjs --base <ref>`. Esce con 1 se uno dei rimossi è usato da un test, della testa o della base.
- **Evidenza necessaria**: la riga dello script e il test che lo usa.
- **Valori derivati**: lo script conosce i componenti che costruiscono i loro subj da un prop (`ReasonModal` con `testSubj`, `FormDrawer` ed `ErrorAlert` con `data-test-subj`): da `<ReasonModal testSubj="recon-void" />` ricava `recon-void-modal`, `-reason`, `-confirm`, `-cancel`, `-error`. Il componente lo trova seguendo l'import del file, perché ci sono più `ReasonModal` locali. Segue anche l'inoltro: `VoidModal` di `features/credits` passa il suo `testSubj` al `ReasonModal` di `src/ui`, e quindi ne eredita i suffissi. Se un valore non si può dedurre, perché costruito da una variabile, dichiaralo in un commento vicino all'elemento: `// test-subj: recon-void-modal recon-void-reason`.
- **Falsi positivi**: lo stato "ora dinamico?" o "ancora come stringa" dello script: il valore esiste ancora, costruito in un altro modo. Verificalo a mano nel DOM o con il test.
- **Azione**: rimetti **lo stesso valore** sull'elemento equivalente. Non si "aggiornano i test" al nome nuovo: i `data-test-subj` sono il contratto con circa 2.600 selettori E2E.

  Fa eccezione la sostituzione dei selettori **interni della libreria** (`confirmModalConfirmButton`, `euiFlyoutCloseButton`, `comboBoxSearchInput`, `checkboxSelectRow-*`, `.euiToast`): nello stesso commit della migrazione diventano `data-test-subj` nostri. Lo script li elenca come "interno della libreria".
- **Severità**: sempre ALTO. **Confidenza**: ALTA.

## F10. EUI, Emotion o moment che rientrano
- **Pattern**: dopo il pacchetto P10 del redesign (`refactor/web-ui-p10-eui-out`), che toglie EUI, Emotion e `moment` da `package.json`, un file che li importa di nuovo, anche solo in un test. In un checkout precedente a P10: una pagina dichiarata migrata che importa ancora `@elastic/eui`, o un file che mescola EUI e Mantine.
- **Come trovarlo**: `misura_frontend.sh <percorsi>` (righe "File che importano ..."); `grep -rln "from '@elastic/eui'" <percorsi della pagina>`.
- **Evidenza necessaria**: l'elenco dei file della pagina (la pagina, i suoi componenti in `src/pages/<pagina>/` e la sua feature in `src/features/<area>/`) e l'import.
- **Falsi positivi**: solo prima di P10, un componente condiviso non ancora migrato (`src/components/DataTable.jsx` EUI conviveva con `src/ui/DataTable/`) usato da una pagina migrata. È un debito della convivenza: segnalalo come "dipende da". Dopo P10 non ci sono falsi positivi: ogni import è un rilievo.
- **Azione**: sostituisci con il componente di `src/ui/` o con Mantine (date con `dayjs`); dopo P10 l'import fa anche fallire il build, perché il pacchetto non c'è più.
- **Confidenza**: ALTA.

## F11. Test vitest che non verificano niente

Eccezione voluta: durante la convivenza EUI/Mantine `apps/web-ui/src/test/setup.js` porta il timeout di vitest a 15 s con `vi.setConfig`, documentato lì. Ogni test monta i provider di tutte e due le librerie, e sotto carico 5 s scadevano a caso. Torna a 5 s quando EUI esce. Non è un rilievo; lo è un timeout allungato su un singolo test o su un singolo `findBy`.
| Pattern | Come trovarlo | Esempio a `3d385a0` | Azione |
|---|---|---|---|
| Mock della rete con un default che risponde 200 `{}` a ogni URL sconosciuto: un test che chiama l'endpoint sbagliato passa lo stesso | `grep -rn "return answer({})" apps/web-ui/src` | `src/pages/__tests__/WeighingsPage.test.jsx:52` | rispondi 404 o fai fallire il test sulle richieste non previste (`throw new Error(\`richiesta non prevista: ${path}\`)`) |
| Timeout allungati per coprire la lentezza (117 righe) | comando `F11-1` (sotto) | `src/pages/__tests__/WeighingsPage.test.jsx:9` (`asyncUtilTimeout: 10_000`) | trova la causa (render troppo grande, attesa sbagliata); non allungare ancora |
| Asserzioni solo sul mock (`toHaveBeenCalled*` senza guardare la pagina) | leggi i test: un `it` che termina con soli `expect(fetchMock)...` | — | asserisci ciò che l'utente vede (testo, stato del bottone) e, per i POST, il corpo inviato |
| Atteso calcolato con il codice sotto test (`formatKg(...)` nell'atteso) | `grep -rn "import .*format" apps/web-ui/src/**/__tests__` | — | atteso letterale scritto a mano ("1.234,567 kg") |
| Snapshot di alberi interi | `grep -rn "toMatch(Inline)\?Snapshot" apps/web-ui/src` (0 a `3d385a0`) | — | asserzioni mirate |
| `fireEvent` dove serve la sequenza reale di eventi | conteggio | — | `@testing-library/user-event`, che non è installato: dipendenza da approvare |

Comandi della tabella:
```bash
# F11-1
grep -rnE "asyncUtilTimeout|timeout:\s*[0-9_]{5,}" apps/web-ui/src
```

- **Evidenza necessaria**: nomina la modifica di produzione che il test **non** rileverebbe (superpowers, "writing good tests"), e se puoi provala con una mutazione manuale: cambia la riga, lancia il test, ripristina.
- **Falsi positivi**: `toHaveBeenCalledWith` sul corpo di un POST è un'asserzione vera (è il contratto con il backend).
- **Azione**: correggi il test. **Mai indebolirlo** (togliere l'assert, allargare il matcher, aggiungere `skip`).
- **Confidenza**: ALTA per il mock con default 200, MEDIA per gli altri.

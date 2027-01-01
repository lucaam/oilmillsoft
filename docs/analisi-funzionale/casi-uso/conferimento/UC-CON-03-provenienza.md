---
id: UC-CON-03
titolo: Indicare la provenienza delle olive
area: Conferimento e pesate
attori: [Pesatore, Mulettista, Ufficio, Amministrazione]
revisori: [Ufficio, Pesatore]
stato: da revisionare
versione: 10
aggiornato: 2027-01-01
codice: 26fd266a
---

# UC-CON-03 · Indicare la provenienza delle olive

## In breve
Per ogni pesata si può registrare da dove vengono le olive: cultivar, data e metodo di raccolta, biologico, DOP o IGP e particelle catastali. Serve alla tracciabilità, a molire separatamente le olive biologiche e certificate, alle statistiche per cultivar e zona e al registro SIAN.

## Chi lo fa e quando
- **Mulettista, pesatore e ufficio**: al momento della pesata, finché non è validata.
- **Ufficio**: dopo la validazione, finché la partita non entra in molitura.
- **Amministrazione**: dopo l'inizio della molitura, per correggere; gestisce anche l'elenco delle cultivar.

## Prima di iniziare
- La pesata è registrata ([UC-CON-01](UC-CON-01-registrare-pesata.md)) e il gestionale è raggiungibile (la provenienza si scrive solo con la rete).
- La cultivar è nell'elenco; altrimenti un amministratore la aggiunge, anche dalla stessa scheda («Gestisci le cultivar»).

## Come si svolge
1. Dopo una pesata scritta a mano la scheda «Provenienza della pesata» si apre da sola. Per le altre pesate: azione «Provenienza» dalla riga o dalla scheda della pesata («Apri la pesata»).
2. Si sceglie la «Cultivar», la «Data di raccolta» e il «Metodo di raccolta» («A mano», «Meccanica», «Da terra», oppure «Non indicato»).
3. Si accende «Biologico (BIO)» se le olive sono certificate biologiche.
4. In «DOP / IGP» si sceglie «DOP», «IGP» o «Nessuna» e si scrive la «Denominazione» (per esempio «Terra di Bari»).
5. In «Particelle catastali» si aggiungono comune, sezione, foglio e particella, oppure si sceglie tra le «Particelle già usate dal cliente».
6. Si controllano gli eventuali avvisi in «Da controllare» e si preme «Salva provenienza».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Pesata validata, letta dal mulettista | La scheda si apre in sola lettura: «Pesata validata: la provenienza la corregge l'ufficio.» |
| V2 | Partita già in molitura, letta dall'ufficio | Sola lettura: «La partita è già in molitura: la provenienza la corregge un amministratore.» |
| V3 | Pesata creata senza rete | La scheda non si apre da sola; la riga mostra «Da indicare» finché qualcuno la compila. |
| V4 | Olive del frantoio (conto proprio) | La provenienza va anche nella registrazione SIAN di carico delle olive ([UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Nessun campo della provenienza è obbligatorio: la pesata si valida e si molisce anche senza. La riga mostra «Da indicare» finché non c'è nulla. | Avviso |
| R2 | La scheda si apre da sola solo dopo una pesata scritta a mano con la rete; per bilancia, muletto e pesate scritte senza rete si apre dalla riga. | Automatico |
| R3 | Prima della validazione modificano la provenienza ufficio, amministratori e mulettista. | Permesso |
| R4 | Dopo la validazione la modifica solo l'ufficio (e gli amministratori), finché la partita non entra in molitura. | Permesso |
| R5 | Da quando la partita è in molitura (anche completata o ritirata) la modifica solo un amministratore. | Permesso |
| R6 | La cultivar si sceglie dall'elenco; all'inizio l'elenco ha 22 voci, da «Coratina» a «Miscela / varie». | Blocco |
| R7 | Solo un amministratore aggiunge una cultivar: la scrive nel campo «Cultivar» e sceglie «Aggiungi la cultivar …», seguito dal nome scritto. Due cultivar non possono avere lo stesso nome, neanche con maiuscole diverse: «Esiste già una cultivar con questo nome.» | Permesso · cambiata il 29/12/2026 |
| R8 | Una cultivar già usata da una pesata o da un contratto di acquisto delle olive non si elimina: «Elimina» non compare. Se la cultivar viene data a una pesata mentre la pagina è aperta, il sistema rifiuta l'eliminazione: ««Coratina» è già usata da pesate o contratti: disattivala invece di eliminarla.» | Blocco · cambiata il 30/12/2026 |
| R9 | Una cultivar disattivata sparisce dalle scelte, ma resta sulle pesate che l'hanno già, indicata «(disattivata)». | Automatico |
| R10 | Il calendario della data di raccolta arriva al massimo a domani. | Blocco |
| R11 | Una data di raccolta successiva alla pesata è solo segnalata: «La data di raccolta è successiva alla pesata.» | Avviso |
| R12 | Olive raccolte più di 2 giorni prima della pesata: «Olive raccolte più di 2 giorni prima della pesata: verifica i tempi del disciplinare.» | Avviso |
| R13 | DOP o IGP con raccolta «Da terra»: «Molti disciplinari DOP/IGP escludono le olive raccolte da terra.» | Avviso |
| R14 | La denominazione (al massimo 120 caratteri) vale solo con DOP o IGP: con «Nessuna» si cancella. | Automatico |
| R15 | Due denominazioni che differiscono solo per maiuscole o spazi («Terra di Bari», «Terra Di Bari», o con uno spazio in più) sono la stessa: le pesate stanno nella stessa partita e la coda propone un solo suggerimento, con il nome scritto nella prima pesata. Denominazioni scritte con parole diverse restano diverse. | Calcolo · cambiata il 29/12/2026 |
| R16 | Una partita non mescola olive biologiche e convenzionali, né olive DOP/IGP con altre: «Una partita non mescola olive biologiche e convenzionali, né olive DOP/IGP con altre: accoda separatamente le pesate di provenienza diversa.» | Blocco |
| R17 | Per una pesata già in una partita in coda, cambiare BIO o DOP/IGP in modo diverso dalle altre pesate è rifiutato: «La pesata è in una partita con olive di provenienza diversa (BIO o DOP/IGP): toglila dalla partita prima di cambiarla.» | Blocco |
| R18 | Dopo l'inizio della molitura l'amministratore può cambiare BIO o DOP/IGP di una singola pesata anche se la partita diventa mista; la pesata resta nella partita. | Automatico |
| R19 | Per ogni particella servono il comune (dall'elenco ISTAT, cercando almeno 2 lettere), il foglio (al massimo 8 caratteri) e la particella (al massimo 12); la sezione è facoltativa (al massimo 4). | Blocco |
| R20 | Al massimo 20 particelle per pesata, nessuna ripetuta («Particella ripetuta»). | Blocco |
| R21 | Il sistema propone le ultime 50 particelle diverse già usate dallo stesso cliente. Se non riesce a leggerle lo dice sotto le particelle: «Le particelle già usate dal cliente non si leggono ora: inseriscile a mano.» | Automatico · cambiata il 30/12/2026 |
| R22 | Le particelle non compaiono mai sulla pagina pubblica del QR, nel portale del cliente o sulla TV. La ricevuta stampa cultivar, raccolta, biologico e certificazione, non le particelle. | Automatico |
| R23 | Per le olive del frantoio con l'assunzione già approvata, pagata o fatturata la provenienza non cambia: «La pesata ha un'assunzione di olive approvata, pagata o fatturata: revoca prima l'approvazione, il pagamento o il documento.» | Blocco |
| R24 | Se un'altra persona ha cambiato la pesata nel frattempo, il salvataggio è rifiutato: «La pesata è stata modificata nel frattempo: ricarica per vedere i dati attuali.» | Blocco |
| R25 | Dopo il salvataggio l'annulla in alto («Ripristina la provenienza della pesata N») rimette la provenienza di prima. | Automatico |
| R26 | Ogni modifica resta nel registro con i valori prima e dopo, particelle comprese. | Registro |
| R27 | Con «Gestisci le cultivar», sotto il campo «Cultivar», un amministratore rinomina una cultivar («Salva il nome»), la accende o la spegne («Attiva: si può scegliere sulle pesate») e, se nessuna pesata e nessun contratto la usano, la elimina («Elimina») dopo la conferma «Eliminare …?», con il nome della cultivar. | Permesso · cambiata il 30/12/2026 |
| R28 | Una cultivar già usata da una pesata o da un contratto di acquisto non si rinomina: «Salva il nome» dice ««Coratina» è già usata da pesate o contratti: il nome non si cambia. Crea una cultivar nuova e disattiva questa.» e offre solo «Annulla» e «Crea nuova e disattiva questa». Se la cultivar viene data a una pesata mentre la pagina è aperta, il sistema rifiuta il nome nuovo con lo stesso testo. Si rinomina solo una cultivar che nessuno usa ancora. Ricevute, portale del cliente e statistiche tengono così il nome con cui le olive sono state registrate. | Blocco · cambiata il 30/12/2026 |
| R29 | Per una cultivar che nessuno usa, «Salva il nome» chiede prima, per esempio per «Coratina»: ««Coratina» non è usata da pesate o contratti: rinominarla non cambia nient'altro.», con «Annulla», «Crea nuova e disattiva questa» e «Rinomina». | Conferma · cambiata il 30/12/2026 |
| R30 | «Crea nuova e disattiva questa» crea una cultivar con il nome scritto e spegne quella vecchia, che resta sulle pesate che l'hanno già. Se la cultivar nuova nasce ma la vecchia non si spegne, la pagina lo dice: «Creata «…», ma «…» è ancora attiva: disattivala tu (…).» | Automatico |
| R31 | Se l'elenco delle cultivar non si legge, la scheda «Provenienza della pesata» non mostra il modulo con un elenco vuoto: mostra l'errore di caricamento con «Riprova». Se l'elenco non si rilegge dopo una modifica fatta con «Gestisci le cultivar», la scheda tiene l'elenco di prima e quello che si era scritto. | Blocco |

## Esempio
Pesata del 12/11 alle 9:30, cliente n. 123. Il mulettista indica Coratina, raccolta «Meccanica» il 9/11, «Biologico» acceso, nessuna DOP, particella Bari, foglio 12, particella 345.
- Avviso: le olive sono state raccolte 3 giorni prima della pesata (R12). Si salva lo stesso.
- La riga mostra «BIO» e «Coratina»; la ricevuta stampa cultivar, raccolta, metodo e «Biologico: sì».
- Una seconda pesata dello stesso cliente, convenzionale, non entra nella stessa partita: si accoda a parte (R16).
- Una pesata con «DOP» e «Terra di Bari» e una con «DOP» e «Terra Di Bari» dello stesso cliente stanno invece nella stessa partita (R15).

## Che cosa resta registrato
- Sulla pesata: cultivar, data e metodo di raccolta, BIO, DOP/IGP con la denominazione, particelle.
- Nel «Registro attività»: ogni modifica con prima e dopo; creazione, modifica (nome, attiva o no) ed eliminazione delle cultivar, con il nome prima e dopo.
- La provenienza va poi nei badge della coda, nelle registrazioni SIAN, nelle etichette e nelle statistiche per cultivar e zona.

## Casi d'uso collegati
- [UC-CON-01 · Registrare la pesata](UC-CON-01-registrare-pesata.md) e [UC-CON-02 · Validare](UC-CON-02-validare-correggere-pesata.md): quando si compila e fino a quando.
- [UC-CON-04 · Ricevuta](UC-CON-04-ricevuta-conferimento.md): la provenienza stampata.
- [UC-MOL-01 · Formare la partita](../molitura/UC-MOL-01-formare-partita.md): partite separate per BIO e DOP/IGP.
- [UC-SIA-01 · Registrazioni SIAN](../sian/UC-SIA-01-bozze-dagli-eventi.md), [UC-PRO-03 · Etichette](../prodotto/UC-PRO-03-etichette.md), [UC-CTR-02 · Statistiche](../controllo/UC-CTR-02-statistiche-campagna.md): dove si usa.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Una data di raccolta successiva alla pesata va bloccata, invece che solo segnalata? | Titolare, Ufficio | Oggi è solo un avviso (R11); il sistema non controlla neanche le date future oltre il calendario (R10). |
| D2 | Dopo la molitura deve essere possibile cambiare BIO o DOP/IGP di una pesata? | Titolare | Oggi l'amministratore può, e la partita diventa mista senza avviso (R18). |
| D3 | Chi compila la provenienza in pratica, e quando? Per alcune olive (BIO, DOP) deve diventare obbligatoria? | Pesatore, Ufficio | Oggi è tutta facoltativa (R1). |
| D4 | L'elenco iniziale delle 22 cultivar è giusto per la vostra zona? | Titolare, Pesatore | R6. |
| D5 | Il programma ora fa così: due denominazioni che differiscono solo per maiuscole o spazi sono la stessa e le pesate stanno nella stessa partita (R15); un errore di battitura («Tera di Bari») le divide ancora. Va bene, o preferite scegliere le denominazioni da un elenco? | Ufficio, Titolare | Prima una maiuscola diversa divideva le partite. |
| D6 | Il programma ora fa così: una cultivar già usata da pesate o contratti non si rinomina e non si elimina; la pagina offre solo di crearne una nuova e disattivare la vecchia (R8, R28, R30). Per una cultivar mai usata «Salva il nome» chiede ancora conferma, dicendo che rinominarla non cambia nient'altro (R29). Va bene? Vi serve quella domanda, o si può rinominare subito? | Titolare, Ufficio | Prima il nome cambiava ovunque; poi la pagina chiedeva conferma e il nome cambiava lo stesso anche sulle pesate già molite; poi offriva ancora azioni che il sistema rifiutava, e la domanda per una cultivar mai usata parlava di pesate che non c'erano. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/provenance.py` (`clean`, `_check_role`, `can_edit`, `update`, `customer_parcels`, `save_cultivar`, `delete_cultivar`, `usage`, `in_use`; `MAX_PARCELS=20`, `CUSTOMER_PARCELS_LIMIT=50`, `PARCEL_LIMITS`, `MILLED_STATUSES`). Codici: `invalid_provenance`, `validated_weighing_staff_only` (403, da 26fd266a, #114; `services/provenance.py:127`), `partita_milling` (409), `partita_mixed` (409), `cultivar_in_use`, `duplicate_name`, `weighing_has_intake`. Cultivar in uso (e1693b41, 5478ec60): `usage()` vale se una `Weighing`, un `PurchaseContract` o un `PurchaseContractPrice` la usa; `save_cultivar` rifiuta un nome nuovo con 409 `cultivar_in_use` (da 3776e2bd «La cultivar è già usata da pesate o contratti registrati: creane una nuova e disattiva questa.», `services/provenance.py:256-258`; la pagina mostra il suo testo `provenance.cultivars.rename_in_use`), `delete_cultivar` con 409 `cultivar_in_use` («Cultivar già usata: disattivala invece di eliminarla.»).
- Viste: `views/provenance.py` (`GET/PUT weighings/{id}/provenance/` INTAKE, `cultivars/` ADMINS con lettura CUSTOMER_READERS, `provenance/customer-parcels/`). `GET /cultivars/` e `/cultivars/<id>/` danno `in_use` (5478ec60), che da 46c21a6c `CultivarsModal.jsx` legge (`used = cultivar.in_use !== false`): niente «Elimina» e niente `rename_confirm` per una cultivar usata. Da f8848e86 `rename_question` è ««{{name}}» non è usata da pesate o contratti: rinominarla non cambia nient'altro.», `rename_confirm` è «Rinomina», e `rename_in_use`/`delete_in_use` dicono «pesate o contratti».
- Gruppo della partita: `services/partita.partita_group_key` (nome come scritto, spazi compattati da `_denomination`) e `group_identity` (lo stesso con `casefold()`, 0ed5aac), usato da `_check_group`, `matches_group`, `provenance.update` e dai suggerimenti della coda; `provenance_of`. Altre aree (`stock`, `purchases`, `bulk_oil`) confrontano ancora con `partita_group_key`.
- UI: `apps/web-ui/src/features/provenance/ProvenanceFlyout.jsx` (`max={tomorrow}`, da 0ebc50ce `tomorrow = addDays(millToday(), 1)` con `lib/format.addDays`, così anche nel giorno di 25 ore è il domani del frantoio; `offerCreate` con `provenance.cultivar_create`; da 286ba925 `readCultivars` non trasforma più un errore di `GET /cultivars/?active=1` in un elenco vuoto: in `load` diventa `prov-load-error` con `prov-retry` (`describeError` con `provenance.load_failed`; da 0ebc50ce il «Riprova» è quello di `ui/ErrorAlert.jsx`, `onRetry` con `retryTestSubj`, testo `table.retry`, e la chiave `provenance.retry` non c'è più), mentre `cultivarsChanged` lo scrive in console e tiene l'elenco, R31; test in `__tests__/provenance.test.jsx` e, da 0b69df63, `__tests__/cultivars.test.jsx`; da 0ebc50ce ogni riga di particella ha un `rowId` suo, la chiave di React, così una riga tolta non passa i suggerimenti del comune alla riga dopo), `CultivarsModal.jsx` (PATCH `name`/`is_active` e DELETE `/cultivars/<pk>/`, 7c92bf70; conferma `provenance.cultivars.rename_question` e «Crea nuova e disattiva questa», POST `/cultivars/` poi PATCH `is_active: false`, 4e8efbe4, testo `replace_half_done` in ec0b74c7), `provenanceModel.js` (`warningsFor`, `HARVEST_WARNING_DAYS=2`, `validateForm`), `useProvenanceActions.jsx`, `QueueProvenanceBadges.jsx`; da 5591d049 il salvataggio di `ProvenanceFlyout.jsx` passa da `withUndo` (`provenance.undo_description`); capability `provenance.edit` (INTAKE), `cultivars.write` (ADMINS).
- Cultivar iniziali: migrazione `0051_seed_cultivars.py`.
- Conto proprio: `services/weighings.lock_own_intake`, `check_own_intake`, `own_intake_edited` (WH-P).
- Test: `apps/backend/oilmill/tests/test_provenance.py`; E2E `tests/e2e/provenance.spec.js` (PROV-1..4).
- Specifica: `docs/specs/fase-2-funzioni-competitor.md` §4 F2.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R10, R11 | `provenance.clean` accetta qualsiasi data ISO: futura o successiva alla pesata. Solo la UI limita il calendario a domani e segnala, senza bloccare. | Un controllo lato server (almeno: non futura); bloccare o no la data successiva alla pesata secondo D1. |
| X2 | R18 | Con una partita resa mista da un amministratore, `partita.provenance_of` (badge della coda) mostra il gruppo della **prima** pesata, mentre il SIAN usa `sian/sources.merged` (BIO solo se tutte lo sono). Nessun avviso all'amministratore. | Avviso o conferma con motivo quando la correzione rende mista una partita molita; D2. |
| X3 | R15 | `partita_group_key` confronta la denominazione con il solo `strip()`: «Terra di Bari» e «Terra Di Bari» sono gruppi diversi, quindi partite diverse e suggerimenti di coda separati. **Risolta in 0ed5aac il 29/12/2026**: maiuscole e spazi non contano (`group_identity`), senza un elenco di denominazioni; da confermare con D5. | Normalizzare (casefold, spazi) o usare un elenco di denominazioni; D5. |
| X4 | R6, R9 | `provenance.clean` accetta anche una cultivar disattivata (non controlla `is_active`); solo la UI la nasconde. | Rifiutare una cultivar disattivata, salvo quella già sulla pesata. |
| X5 | R27, R28 | Dal 29/12/2026 (7c92bf70) `CultivarsModal.jsx` espone il PATCH del nome già presente in `services/provenance.save_cultivar`, che non distingue una cultivar usata da una nuova: «Salva il nome» su una cultivar già sulle pesate cambia retroattivamente ricevute ristampate (`receipts._provenance_rows`), portale (`portal_weighing`) e statistiche per cultivar (`campaign_stats.cultivars`), senza avviso. Il SIAN non usa la cultivar. **In parte risolta in 4e8efbe4 il 29/12/2026**: la pagina chiede conferma e propone la cultivar nuova (R29, R30); resta che il server rinomina anche una cultivar usata (`save_cultivar`, `services/provenance.py:236-264`, non controlla le pesate), quindi il testo `provenance.cultivars.rename_in_use` della pagina aspetta un rifiuto 409 `cultivar_in_use` che non arriva mai. **Risolta in e1693b41 e 5478ec60 il 29/12/2026**: il server rifiuta il nome nuovo di una cultivar usata da pesate o contratti (R28) e la pagina mostra `rename_in_use`; è la prima opzione della Proposta. Da confermare con D6; per la domanda di R29, che resta, vedi X6. | Rinominare solo le cultivar non usate (le altre si spengono), oppure un avviso con il numero di pesate coinvolte; da decidere con D6. |
| X6 | R29 | Problema nuovo del rilascio: `CultivarsModal.jsx` non legge `in_use` (5478ec60). Su una cultivar usata «Salva il nome» chiede ancora «Il nome cambia anche sulle pesate…» (`provenance.cultivars.rename_question`, `features/provenance/CultivarsModal.jsx:85-104`) e offre «Rinomina anche sulle pesate», che il server rifiuta; su una cultivar mai usata la stessa domanda parla di pesate che non ci sono. Anche «Elimina» si offre su una cultivar usata, e i testi `rename_in_use`/`delete_in_use` dicono «pesate» anche quando la usa solo un contratto. **In parte risolta in 46c21a6c il 30/12/2026**: per una cultivar usata la pagina legge `in_use`, non offre più «Rinomina anche sulle pesate» né «Elimina» e dice subito `rename_in_use` (R8, R28). Restano la domanda `rename_question` su una cultivar mai usata, che parla di pesate che non ci sono (R29), e i testi che dicono «pesate» anche per un contratto. **Risolta in f8848e86 il 30/12/2026**: per una cultivar mai usata la domanda dice che rinominarla non cambia nient'altro e il pulsante è «Rinomina» (R29); i rifiuti dicono «pesate o contratti» (R8, R28), e da 3776e2bd anche il testo del server. Scarto dalla Proposta: per una cultivar non usata «Salva il nome» chiede ancora conferma; da confermare con D6. | Con `in_use`: per una cultivar usata nome bloccato e solo «Crea nuova e disattiva questa», niente «Elimina»; per una non usata «Salva il nome» senza domanda; D6. |
| X7 | R21 | Trovata nell'aggiornamento del 30/12/2026. 286ba925 mostra l'errore quando l'elenco delle cultivar non si legge (R31), ma le particelle già usate dal cliente si leggono ancora con `.catch(() => [])` (`features/provenance/ProvenanceFlyout.jsx:138`): se la lettura non riesce, «Particelle già usate dal cliente» non compare, come per un cliente che non ne ha, e chi compila non sa che i suggerimenti mancano. **Risolta in a6df55d4 il 30/12/2026** (R21): una lettura non riuscita dà `null` e mostra «Le particelle già usate dal cliente non si leggono ora: inseriscile a mano.» (`ProvenanceFlyout.jsx:140`, `:444-445`; `provenance.suggestions_failed`). Senza «Riprova»: il messaggio invita a inserirle a mano. | Dire sotto le particelle che i suggerimenti non si sono potuti leggere, con «Riprova». |

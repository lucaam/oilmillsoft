---
id: UC-CON-01
titolo: Registrare la pesata delle olive
area: Conferimento e pesate
attori: [Pesatore, Mulettista, Ufficio]
revisori: [Pesatore, Mulettista, Ufficio, Titolare]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CON-01 · Registrare la pesata delle olive

## In breve
Quando un cliente porta le olive, il carico si pesa. Il gestionale registra il peso lordo, toglie la tara dei cassoni e ottiene il peso netto, che è la base di tutto il resto: coda, molitura, resa, prezzo, autoconsumo, SIAN.

La pesata può arrivare in tre modi: dalla **bilancia** collegata, dal **muletto** Extrim K54, oppure **scritta a mano** dall'ufficio o dal mulettista. Appena registrata è «Da validare»: la validazione è il caso d'uso [UC-CON-02](UC-CON-02-validare-correggere-pesata.md).

## Chi lo fa e quando
- **Pesatore**: mette il carico sulla bilancia; il peso entra da solo.
- **Mulettista**: pesa con il muletto; il peso entra da solo dal registro del muletto. Può anche scrivere una pesata a mano.
- **Ufficio** (anche amministratori e titolare): scrive a mano le pesate quando la bilancia non è collegata o per correggere un'assenza.
- Durante tutta la campagna, a ogni conferimento.

## Prima di iniziare
- Per una pesata **scritta a mano**: il cliente deve esistere in anagrafica (si può crearlo al volo, vedi [UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md)).
- Per una pesata **dalla bilancia o dal muletto**: il dispositivo deve essere acceso e collegato. Lo stato dei dispositivi si vede nella «Dashboard».
- Le impostazioni della tara devono essere giuste (vedi sotto).

## Come si svolge

**Dalla bilancia**
1. Il pesatore appoggia il carico sulla bilancia.
2. Appena il peso è stabile, il sistema lo cattura **una sola volta** per quel carico.
3. La pesata compare nella pagina «Pesate» **senza cliente** e «Da validare».
4. L'ufficio assegna il cliente (vedi [UC-CON-02](UC-CON-02-validare-correggere-pesata.md)).

**Dal muletto K54**
1. Il mulettista pesa il carico e sul muletto indica il codice del cliente.
2. Il sistema legge il registro del muletto e crea la pesata con lordo, tara e codice cliente.
3. Se il codice corrisponde al numero di un cliente in anagrafica, la pesata è già di quel cliente; altrimenti resta senza cliente e la pagina «Pesate» mostra all'ufficio il codice letto (R22).

**A mano**
1. L'ufficio o il mulettista apre «Pesate» e preme «Nuova pesata».
2. Sceglie il cliente, la data e l'ora della pesata, e scrive il peso lordo.
3. Sceglie come calcolare la tara, in «Calcolo della tara»: «Dai cassoni» (indicando il numero di cassoni, oppure lasciandolo calcolare) o «A mano»; in questo caso il campo della tara suggerisce quella dei cassoni, con la virgola: «16,5» per 400 kg di lordo.
4. Il sistema mostra la tara e il netto, poi salva la pesata «Da validare».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La rete o il gestionale non rispondono mentre la bilancia pesa | Il peso viene salvato sul computer della bilancia e inviato appena il gestionale risponde (un nuovo tentativo ogni 30 secondi). Nessun peso va perso. |
| V2 | Il muletto non riesce a inviare | Il sistema ritenta più tardi dallo stesso punto del registro. Un carico rifiutato perché sbagliato finisce in un elenco a parte, senza bloccare gli altri. |
| V3 | Lo stesso carico arriva due volte (nuovo tentativo, registro di riserva del muletto, reimportazione) | Il sistema lo riconosce e non crea una seconda pesata. |
| V4 | Arriva dallo stesso dispositivo un carico con lo stesso riferimento ma pesi diversi | La pesata già registrata **non** cambia; nel «Registro attività» resta una segnalazione per l'ufficio. |
| V5 | Si conosce solo il peso netto (pesata a mano) | Si può scrivere solo il netto: in quel caso lordo e cassoni non vengono calcolati. |
| V6 | Pesate vecchie da un foglio Excel o da un file CSV del gestionale precedente | Si importano con pesi già netti, senza tara. Lo stesso file si riconosce e non si importa due volte. |
| V7 | Ufficio senza rete, pesata a mano | La pesata resta in attesa sul dispositivo e si invia al ritorno della rete (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V8 | Olive comprate dal frantoio o conferite da un socio della cooperativa | Prima della validazione si sceglie il conto della pesata: conto terzi, conto proprio o conferimento del socio (vedi [UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md) e [UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Peso netto = peso lordo − tara. | Calcolo |
| R2 | Se la tara non è indicata, è il numero di cassoni × la «Tara per cassone». | Calcolo · configurabile |
| R3 | Se il numero di cassoni non è indicato, fino al «Peso massimo per un cassone» si conta 1 cassone; oltre, il lordo diviso il peso massimo, arrotondato per eccesso. | Calcolo · configurabile |
| R4 | Una tara scritta a mano diversa da quella calcolata dai cassoni si salva solo dopo aver spuntato «Confermo la tara manuale». Non si chiede un motivo. | Conferma |
| R5 | Con la tara scritta a mano il numero di cassoni non viene registrato. | Calcolo |
| R6 | Il lordo deve essere maggiore di zero e la tara non può superare il lordo. | Blocco |
| R7 | Il netto deve essere maggiore di zero. | Blocco |
| R8 | Una pesata scritta a mano deve avere un cliente. | Blocco |
| R9 | Una pesata dalla bilancia arriva sempre senza cliente. | Automatico |
| R10 | Una pesata dal muletto è assegnata al cliente il cui numero in anagrafica è uguale al codice indicato sul muletto. Se nessun cliente ha quel numero, resta senza cliente. | Automatico |
| R11 | Dal muletto, una tara 0 nel registro significa «nessuna tara»: il netto è uguale al lordo e i cassoni non vengono calcolati. | Calcolo |
| R12 | Dalla bilancia, se il display della bilancia riporta una tara la si usa; altrimenti si calcolano i cassoni come in R2 e R3. | Calcolo |
| R13 | La bilancia cattura un carico al primo peso stabile da 2 kg in su, e ne cattura un altro solo dopo che la pedana è tornata sotto i 2 kg. Lo stesso carico lasciato sulla pedana non si registra due volte. | Automatico |
| R14 | Il prezzo di molitura al kg si prende dal listino in vigore nel giorno della pesata (se non c'è un listino, dai prezzi di molitura delle impostazioni): prezzo da socio se il cliente è socio, altrimenti da non socio. Si calcola appena la pesata viene registrata, in tutti e tre i modi, si ricalcola quando le si assegna il cliente e alla validazione; dopo la validazione resta fisso. | Calcolo · cambiata il 29/12/2026 |
| R15 | Il mulettista non può scrivere né cambiare il prezzo. | Permesso |
| R16 | Possono registrare pesate a mano l'ufficio, gli amministratori e il mulettista. Tablet della molitura e utenti in sola lettura no. | Permesso |
| R17 | Un singolo carico sopra le 100 tonnellate, o con una riga originale di oltre 16 KB, viene rifiutato come errore del dispositivo: finisce nell'elenco a parte di V2, senza bloccare gli altri. | Blocco · cambiata il 29/12/2026 |
| R18 | Lordo, tara e netto si registrano al grammo. | Calcolo |
| R19 | Una pesata appena registrata è sempre «Da validare»: non entra nei conteggi finché non viene validata. | Automatico |
| R20 | Una pesata arrivata senza cliente prende per ora il prezzo da non socio. Quando le si assegna un cliente socio, il prezzo diventa quello da socio; alla validazione si ricalcola ancora con il listino del giorno della pesata. | Calcolo · cambiata il 29/12/2026 |
| R21 | Chi cambia «Tara per cassone» o «Peso massimo per un cassone» resta scritto nel «Registro attività», con il valore prima e dopo. Il nuovo valore vale subito per le pesate successive. | Registro · cambiata il 29/12/2026 |
| R22 | Finché una pesata del muletto resta senza cliente, il codice letto che non corrisponde a nessun cliente compare sulla sua riga («Il muletto ha letto il codice N, che non è in anagrafica»), nella sua scheda («Codice letto dal muletto») e nella finestra «Associa cliente». | Automatico |
| R23 | Un prezzo scritto a mano dall'ufficio, alla creazione della pesata o con «Modifica prezzo», non si ricalcola mai: né quando si assegna il cliente, né alla validazione. La scheda della pesata dice da dove viene il prezzo: «Dal listino del cliente» oppure «Scritto a mano». | Calcolo · cambiata il 29/12/2026 |
| R24 | Se un prezzo scritto a mano è diverso da quello del listino del cliente, il prezzo scritto a mano resta e la pagina «Pesate» lo dice all'ufficio, dopo «Associa cliente» e dopo «Valida»: «Prezzo scritto a mano mantenuto», «La pesata 57 resta a 0,18 €/kg, il listino del cliente dice 0,15 €/kg.», e poi come tornare al listino: «Dal dettaglio puoi tornare al prezzo del listino.» a chi può cambiare il prezzo di quella pesata, «Per tornare al prezzo del listino chiedi a un amministratore.» all'ufficio su una pesata validata. Il mulettista non riceve l'avviso; una validazione inviata più tardi, al ritorno della rete, non lo dà. | Avviso · cambiata il 30/12/2026 |
| R25 | Con le funzioni della cooperativa accese, per il prezzo è socio chi è socio attivo nel libro soci nel giorno della pesata, non chi ha la spunta di socio nella scheda del cliente. | Calcolo · configurabile |
| R26 | Nella scheda della pesata, «Torna al prezzo del listino» mette subito al posto di un prezzo scritto a mano il prezzo del listino del cliente nel giorno della pesata, anche su una pesata validata con gli addebiti aperti, e il prezzo torna a seguire il listino (R14). Lo stesso fa «Salva prezzo» con il campo del prezzo svuotato. La pagina dice, per esempio, «Pesata 57: prezzo del listino 0,15 €/kg». | Calcolo · cambiata il 30/12/2026 |
| R27 | «Torna al prezzo del listino» compare solo a chi può cambiare il prezzo della pesata (vedi [UC-CON-02](UC-CON-02-validare-correggere-pesata.md) R26), solo su un prezzo scritto a mano e con la rete; mai sulle olive del frantoio e mai mentre si sta scrivendo un altro prezzo. | Permesso |
| R28 | Dopo il ritorno al listino di un prezzo scritto a mano, l'annulla in alto propone «Rimetti alla pesata 57 il prezzo scritto a mano 0,18 €/kg». Svuotare e salvare un prezzo che veniva già dal listino non lascia nessun annullamento. | Automatico |
| R29 | Dopo «Valida selezionate», le pesate che restano con un prezzo scritto a mano diverso dal listino compaiono in un solo avviso: «Le pesate 57, 58 restano con il prezzo scritto a mano, diverso dal listino del cliente.», seguito dalla frase di R24 su come tornare al listino. | Avviso |
| R30 | Dal muletto, una pesata il cui lordo, o la tara quando è scritta, non si legge come numero non viene registrata: finisce nell'elenco a parte di V2 e il muletto passa alle righe successive. I cassoni si calcolano solo quando nella riga la tara manca del tutto (R2, R3). | Blocco |
| R31 | Nella pesata manuale, se mancano dei campi, il modulo li segna tutti e porta al primo; il peso lordo ha al massimo 3 decimali («Il peso lordo ha troppi decimali: al massimo 3.»), e il campo non suggerisce più un lordo d'esempio. | Blocco · cambiata il 01/01/2027 |
| R32 | Nel campo «Cliente» della pesata manuale, e in «Associa cliente», l'elenco dei clienti si apre quando si clicca il campo, si scrive o si preme la freccia in giù, non quando il cursore ci arriva da solo: se il modulo porta al cliente mancante (R31), il messaggio sotto il campo resta leggibile. Finché la ricerca non risponde, l'elenco mostra che sta cercando e non dice «Nessun cliente trovato». | Automatico |

## Esempio
Valori iniziali: «Tara per cassone» 5,5 kg, «Peso massimo per un cassone» 150 kg.

| Lordo | Cassoni indicati | Cassoni usati | Tara | Netto |
|---|---|---|---|---|
| 140 kg | — | 1 (fino a 150 kg) | 5,5 kg | 134,5 kg |
| 412 kg | — | 3 (412 ÷ 150 = 2,75 circa → 3) | 16,5 kg | 395,5 kg |
| 412 kg | 4 | 4 | 22 kg | 390 kg |
| 412 kg (muletto, tara 0) | — | — | 0 kg | 412 kg |

## Che cosa resta registrato
- La pesata con data e ora, origine (bilancia, muletto, a mano, file), lordo, cassoni, tara, netto e prezzo.
- Per le pesate dai dispositivi, il riferimento del carico (numero della bilancia e ora di cattura, oppure l'evento del muletto) e la riga originale ricevuta.
- Un codice cliente del muletto che non corrisponde a nessun cliente, mostrato nella pagina «Pesate» finché la pesata non ha un cliente (R22).
- Nel «Registro attività»: i carichi arrivati due volte con pesi diversi (V4); i cambi di «Tara per cassone» e «Peso massimo per un cassone», con chi li ha fatti, il valore prima e quello dopo (R21).
- Sulla pesata: se il prezzo viene dal listino o è stato scritto a mano, come lo mostra la sua scheda (R23).
- Nel «Registro attività»: il ritorno al prezzo del listino, come ogni modifica del prezzo, con il prezzo prima e dopo e il motivo, se scritto (vedi [UC-CON-02](UC-CON-02-validare-correggere-pesata.md) R51).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Tara per cassone» (Impostazioni › Pesate e tara) | 5,5 kg | Tara di ogni cassone (R2) |
| «Peso massimo per un cassone» (Impostazioni › Pesate e tara) | 150 kg | Quanti cassoni si contano dal lordo (R3) |
| «Funzioni della cooperativa» (Regole amministrative › Cooperativa) | «Spente» | Accese, il prezzo da socio segue il libro soci (R25) |

«Tara per cassone» e «Peso massimo per un cassone» le cambiano solo gli amministratori; ufficio e mulettista le vedono.

## Casi d'uso collegati
- [UC-CON-02 · Validare, correggere o eliminare una pesata](UC-CON-02-validare-correggere-pesata.md): il passo successivo.
- [UC-CON-03 · Indicare la provenienza delle olive](UC-CON-03-provenienza.md): cultivar, raccolta, terreni.
- [UC-CON-04 · Stampare la ricevuta di conferimento](UC-CON-04-ricevuta-conferimento.md): ricevuta con QR e PIN per il cliente.
- [UC-MOL-01 · Formare la partita e metterla in coda](../molitura/UC-MOL-01-formare-partita.md): le pesate validate diventano una partita.
- [UC-PAG-01 · Gestire il listino](../pagamenti/UC-PAG-01-listino.md): da dove viene il prezzo.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quando il muletto registra tara 0, è giusto che il netto sia uguale al lordo? I cassoni pesati col muletto hanno una tara da togliere? | Mulettista, Titolare | Oggi, se il registro del muletto riporta tara 0, non si toglie la tara dei cassoni (R11); si calcolano i cassoni solo se nella riga manca del tutto la tara, e una tara scritta ma illeggibile scarta la riga (R30). Dalla bilancia e a mano, senza tara, si tolgono sempre i cassoni (R2, R12). |
| D2 | 5,5 kg per cassone e 150 kg come peso massimo sono i valori giusti? Usate cassoni o cassette di pesi diversi? | Pesatore, Ufficio | Oggi esiste un solo valore di tara per tutti i contenitori. |
| D3 | Chi assegna il cliente alle pesate della bilancia, e quando? | Ufficio | La bilancia non conosce il cliente (R9): finché nessuno lo assegna la pesata resta senza cliente e non si può validare. |
| D4 | Il codice che il mulettista indica sul muletto è sempre il numero del cliente in anagrafica? | Mulettista | È l'unico modo con cui il sistema riconosce il cliente (R10); un codice non riconosciuto si vede in pagina (R22). |
| D5 | Il mulettista deve poter scrivere pesate a mano? | Titolare | Oggi può (R16); non può mettere il prezzo (R15). |
| D6 | Per una tara scritta a mano basta la conferma, o volete che si scriva anche il motivo? | Titolare | Oggi basta la spunta (R4). |
| D7 | Importate ancora pesate da fogli Excel o file CSV? | Ufficio | Un file salvato di nuovo, anche con una sola correzione, viene importato come nuovo e crea pesate doppie (V6). |
| D8 | Il programma ora fa così: quando l'ufficio assegna un socio a una pesata della bilancia il prezzo diventa quello da socio, e alla validazione si ricalcola ancora con il listino del giorno della pesata; un prezzo scritto a mano non cambia mai (R14, R20, R23). Va bene? | Titolare, Ufficio | Prima restava il prezzo da non socio fissato dalla bilancia, anche dopo la validazione. |
| D9 | Il programma ora fa così: quando un prezzo scritto a mano resta diverso dal listino del cliente, dopo «Associa cliente», «Valida» e «Valida selezionate» la pagina avvisa l'ufficio con i due prezzi e dice come tornare al listino (R24, R29). Vi basta l'avviso, o volete scegliere lì quale prezzo tenere? | Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 33 del piano di ripresa): il titolare può cambiarla. Prima il prezzo scritto a mano restava senza avviso, poi l'avviso non diceva come tornare al listino. |
| D10 | Il programma ora fa così: con le funzioni della cooperativa accese, il prezzo da socio vale per chi è socio attivo nel libro soci il giorno della pesata (R25). Va bene? | Titolare, Amministrazione | Prima contava solo la spunta di socio nella scheda del cliente. |
| D11 | Il programma ora fa così: nella scheda della pesata «Torna al prezzo del listino» rimette il prezzo del listino al posto di uno scritto a mano, e lo stesso fa «Salva prezzo» con il campo svuotato; l'annulla in alto rimette il prezzo di prima (R26-R28). Va bene? | Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 33 del piano di ripresa): il titolare può cambiarla. Prima la pagina non lo permetteva: si riscriveva a mano il prezzo del listino, che poi non seguiva più un cambio di cliente (R23). |

<!-- tecnico -->
## Riferimenti tecnici
- Creazione a mano: `WeighingViewSet.manual_create` (`POST /weighings/manual/`) in `apps/backend/oilmill/views/weighings.py`; `POST /weighings/` risponde 405 da bff052e; validazione dei pesi in `WeighingManualCreateSerializer.validate` (`apps/backend/oilmill/serializers.py`). Prezzo: `views/weighings._price_of` (prezzo scritto → `price_source=manual`, altrimenti listino e `auto`) e `services/weighings.default_price` → `_priced_as` (con la cooperativa accesa `cooperative.member_of(...).active_on(day)`) → `services/pricing.default_milling_price`. Il mulettista: da 9a74fd41 la classe `ForkliftSetsNoPrices` di `permissions.py`, sul PATCH e su `manual_create` (403 `permission_denied`, prima `_forbid_forklift_pricing` nella vista).
- Tara a cassoni: `WeighingConfiguration.box_count_for` e `calculate_tare` (`models.py`), default `box_tare_kg=5.500`, `single_box_weight_limit_kg=150.000`; da f3b9d26b la pesata a mano (`WeighingManualCreateSerializer.validate`) e l'ingest la calcolano con la stessa `services/ingest.crate_tare`.
- Dispositivi: contratto `docs/ingest-contract.md`; `WeighingIngestView` (`POST /api/v1/weighings/ingest/`; da 9a74fd41 il permesso è `device_scope_or_roles(DeviceToken.SCOPE_INGEST, *INTAKE)` di `permissions.py`), `WeighingIngestItemSerializer`, `services/ingest.py` (esiti `created/duplicate/conflict/invalid`, audit `weighing.ingest_conflict`, `raw.unmatched_customer_code`). Limite 100 t: `max_value=Decimal("100000")`. Da 4727f2c1 `_ingest_too_large` (`views/weighings.py`) rifiuta prima di salvare un invio di oltre 500 record (400 `too_many_records`, `INGEST_MAX_RECORDS`) o con un `raw` di oltre 16 KB (400 `raw_too_large` con `index`, `INGEST_MAX_RAW_BYTES`); bilancia (`SEND_CHUNK` 50) e demone del muletto (`MAX_BATCH_SIZE` 500, `services/ingestion/ingestion/daemon.py`) dopo un 400 rimandano un record alla volta e mettono quello sbagliato nel file degli scarti. Da b5680022, a un SIGTERM o SIGINT la bilancia chiude le connessioni e lascia nello spool le pesate non consegnate, il demone del muletto finisce l'invio in corso e salva la posizione.
- Bilancia: `apps/backend/oilmill/socket_reader_service.py` (`WeightCapture`, `zero_band_kg=2.0`, spool `scale_spool`, invio ogni 30 s a blocchi di 50).
- Muletto: `services/ingestion/ingestion/sources/forklift.py` (riferimento `k54:` dall'evento); il campo `netto` del log è il lordo. Tara 0 → netto = lordo; campo tara assente (`parse_kg` → `None`) → tara dei cassoni calcolata da `services/ingest.tare_and_net` (righe 29-37, con `crate_tare`). Da 6b2c1094 (R30) `normalize.parse_decimal` lavora in `Decimal` e dà `None` per `nan` e infinito; una tara scritta ma illeggibile dà `invalid_tare_weight` (anche nel backup, `parse_extrim_backup`) e un lordo illeggibile `missing_gross_weight`; `daemon.ForkliftTailDaemon.poll_once` mette nel file degli scarti (`invalid_record`) una riga che ha la forma di una pesata (`forklift.has_weighing_form`, `RX` più 7 cifre e `lordo,tara`) ma nessun record, e va avanti; le altre righe restano solo nel log. Da 9a74fd41 una riga oltre `MAX_LINE` (64 KiB) va negli scarti con `line_too_long` senza essere letta intera.
- Codice non riconosciuto in pagina (R22, d6991397): `raw.unmatched_customer_code` letto da `CustomerCell` in `pages/WeighingsPage.jsx`, `WeighingDetailFlyout.jsx` e `AssignCustomerModal.jsx` (`weighings_lifecycle.unmatched_code`, `unmatched_code_title`).
- Import: `services/ingestion/ingestion/sources/excel.py` (`tare_kg=0`, riferimento con l'hash del file).
- Permessi: `INTAKE` (`permissions.py`), capability `weighings.manage` e `weighings.price` (`apps/web-ui/src/capabilities.js`).
- Test: `apps/backend/oilmill/tests/test_ingest_v2.py`, `test_weighing_lifecycle.py`, `test_weighing_price.py`, `test_idempotency.py`; `services/ingestion/tests/test_daemon.py`; `apps/web-ui/src/pages/__tests__/WeighingsPage.test.jsx`, `pages/weighings/__tests__/WeighingDetailFlyout.test.jsx`; E2E `tests/e2e/weighings-manual.spec.js`, `weighings-flow.spec.js`, `offline-weighings.spec.js`.
- Prezzo automatico (dd708f7): `Weighing.price_source` (`auto`|`manual`, `db_default` `auto`, migrazione 0143 nel rilascio; solo STAFF nel serializer). `services/ingest.py` usa `weighings.default_price(customer, giorno)`, anche con `customer=None` (prezzo non socio, provvisorio); `services/weighings._follow_the_list` lo riprezza in `assign_customer`, in `edit` quando cambia il cliente e in `validate`; un prezzo `manual` resta e, se diverso dal listino, `assign_customer` e da a0d4ae93 anche `validate` restituiscono `warnings: [{code: manual_price_kept, manual, list}]`, solo a STAFF (`views/weighings.py:154-155`, `:183-184`); le risposte ripetute con `Idempotency-Key` li conservano (`idempotency.WEIGHING_KEYS`). `edit` rende `manual` un prezzo scritto; da df2ec297 `null` lo riporta ad `auto` con il prezzo di `default_price` del giorno della pesata (`services/weighings.py:199-203`, non per il conto proprio), con i rifiuti di un cambio di prezzo (409 `charges_closed`). UI: `WeighingsPage.warnKeptPrices` (`weighingModel.keptPrices`, `weighings_lifecycle.manual_price_kept_title`/`manual_price_kept`) dopo `onAssigned` e `validate` (2fcbd80d); provenienza del prezzo `weighingModel.priceSourceOf` in `WeighingDetailFlyout.jsx` e `PriceEditor.jsx` (`weighings_lifecycle.price_source_auto`/`_manual`, 8c9e26c3). Ritorno al listino (81a04ade, 469d09a1): `PriceEditor.restoreList` manda `applied_price_per_kg: null` con `If-Match` e il motivo, offerto (`listed`) solo con `price_source` `manual`, campo non modificato e `account` diverso da `own` (`weighings_lifecycle.list_price`, `list_price_done`, `list_price_failed`); `save` con il campo svuotato (`clearing`) chiama lo stesso `restoreList`; l'annullamento `weighing_list_price` (`undo_list_price`, PATCH del prezzo di prima con `If-Match` sulla versione della risposta) solo se il prezzo era `manual`. `warnKeptPrices` aggiunge `manual_price_kept_fix` o `manual_price_kept_ask` secondo `canEditPrice` sulla pesata della risposta; `bulkValidate` riassume con `manual_price_kept_bulk` (469d09a1); le validazioni inviate dall'outbox non restituiscono gli avvisi. Da 0ca8c7d6 `ui/DecimalInput.jsx` mostra la virgola e manda il punto, anche per la tara calcolata della pesata a mano (`ManualWeighingFlyout.jsx`); da 593e4388 anche il segnaposto della tara scritta a mano (`kgPlaceholder` con `formatNumber`, prima «16.500»). Da 4debaa7c `get_current` crea la riga con `get_or_create(pk=1)`: due prime letture concorrenti non fanno due configurazioni; da 6001c2fd è il mixin `SingleRowConfiguration` di `models.py`, comune a `WeighingConfiguration`, `AppConfiguration` e `ScaleConfiguration`.
- Tara (f2c4669): `WeighingSettingsView.patch` (`views/settings_dashboard.py:320`) scrive `settings.weighing_changed` con i campi cambiati, prima e dopo; da d9d398c8 c'è l'etichetta `audit.types.settings_weighing_changed` («Impostazioni delle pesate modificate») e il tipo è in `AUDIT_EVENT_TYPES` di `pages/AuditPage.jsx`, ma `describeAuditEvent` non ha un suo caso (vale il `default`, l'etichetta).
- Specifiche: `docs/specs/fase-2-ux-offline.md` (WP5), decisione K54 in `docs/piano-ripresa.md` §4.
- Da a91c8e4a (#131) `ManualWeighingFlyout` segna ogni campo mancante e dà il focus al primo (R31; `weighings.gross_hint`, `gross_decimals`); in modalità touch sotto i 1440 px «Tara» e «Fonte» partono nascoste nell'elenco. Da 4c8d4c74 il focus lo dà `focusFirstInvalid(formRef.current)` (`ui/focusFirstInvalid.js`, il primo `[aria-invalid="true"]` nell'ordine del modulo, dopo `flushSync`) al posto dell'elenco `CHECKED_FIELDS` e dei `ref` dei campi; la casella «Confermo la tara manuale» ha `aria-invalid` (test `offline, puts the focus on the confirmation of a manual tare other than the crates' one` in `WeighingsPage.test.jsx`).
- Scelta del cliente (R32, f34be367): `ui/CustomerPicker.jsx`, usato da `ManualWeighingFlyout.jsx` e `AssignCustomerModal.jsx`, ha `openOnFocus={false}` (l'elenco si apre con un clic, scrivendo o con le frecce, e l'apertura cerca quello che è scritto, `onDropdownOpen`); mentre cerca (`loading`, dalla richiesta alla risposta) `nothingFoundMessage` è il `Loader` `customer-picker-searching` al posto di `customer_picker.none` («Nessun cliente trovato»), e una regione `VisuallyHidden role="status"` dice `ui.searching` («Ricerca in corso») ai lettori di schermo; `latest` scarta le risposte di una ricerca superata. Test `ui/__tests__/CustomerPicker.test.jsx`.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R20 | Il prezzo di una pesata da dispositivo è fissato senza cliente e non segue l'assegnazione di un socio. **Risolta in dd708f7 il 29/12/2026.** Scarto dalla Proposta: il prezzo automatico si ricalcola all'assegnazione e anche alla validazione (R14, R20), con la cooperativa accesa decide il libro soci (R25), e un prezzo scritto a mano non si ricalcola mai (R23). Da confermare con D8 e D10. | Riprezzare in `assign_customer` se gli addebiti della partita sono aperti e il prezzo non è stato scritto a mano; da decidere con D8. |
| X2 | R21 | `WeighingSettingsView.patch` (`views/settings_dashboard.py:286-291`) salva `WeighingConfiguration` senza `AuditEvent`, contro l'invariante «ogni mutazione scrive un AuditEvent». Segnalato anche dalla sessione del manuale (G3). **Risolta in f2c4669 il 29/12/2026.** | Scrivere `settings.weighing_changed` con prima/dopo e attore. |
| X3 | R24 | Problema nuovo del rilascio: dd708f7 manda all'ufficio l'avviso `manual_price_kept` (prezzo scritto a mano e prezzo di listino del nuovo cliente) nella risposta di `assign-customer` (`views/weighings.py:153-156`), ma `AssignCustomerModal.jsx` e `WeighingsPage.onAssigned` non lo leggono: l'ufficio non lo vede mai. **Risolta in 2fcbd80d il 29/12/2026**: la pagina mostra i due prezzi dopo «Associa cliente» e, con a0d4ae93, anche dopo «Valida» (R24); da confermare con D9. | Mostrarlo dopo «Associa cliente» con i due prezzi; D9. |
| X4 | R21 | Problema nuovo del rilascio: la voce `settings.weighing_changed` di f2c4669 non ha un'etichetta in `locales/it/audit.json` né un caso in `describeAuditEvent` (`pages/AuditPage.jsx:164`), e manca dai tipi del filtro: il «Registro attività» la mostra con il nome tecnico e senza i valori. **In parte risolta in d9d398c8 il 29/12/2026**: la voce si chiama «Impostazioni delle pesate modificate» ed è tra i tipi del filtro. Resta che non dice quali campi sono cambiati né i valori prima e dopo (`describeAuditEvent` non ha un suo caso). | Etichetta, descrizione con campi, prima e dopo, e tipo nel filtro. |
| X5 | R26 | Problema nuovo del rilascio: da df2ec297 il PATCH con `applied_price_per_kg: null` rimette subito il prezzo del listino (`services/weighings.py:199-203`), ma `PriceEditor.jsx` non lo manda mai: con il campo vuoto il salvataggio è spento (`:139`). Dalla pagina un prezzo scritto a mano non torna più al listino; riscrivere il prezzo del listino lo lascia `manual`, che non segue un cambio di cliente (R23). **Risolta in 81a04ade e 469d09a1 il 30/12/2026**: «Torna al prezzo del listino» e «Salva prezzo» con il campo vuoto mandano `null` (R26-R28); da confermare con D11. | Un'azione «Torna al prezzo del listino» in «Modifica prezzo» che manda `null`; D11. |
| X6 | R30, V2 | Trovata nell'aggiornamento del 31/12/2026. Fino a 6b2c1094 una riga del muletto con un peso `nan` fermava il demone su quella riga, che rileggeva per sempre senza passare alle successive (contro V2); una riga con un lordo illeggibile in un altro modo era solo saltata, senza finire negli scarti; e una tara scritta ma illeggibile valeva come tara mancante, così il server toglieva la tara dei cassoni (`tare_and_net`). **Risolta in 6b2c1094 il 31/12/2026** (R30): la riga che ha la forma di una pesata va negli scarti (`invalid_record`, con `invalid_tare_weight` o `missing_gross_weight`) e il demone va avanti. | Scartare la riga con il motivo e passare alla successiva. |

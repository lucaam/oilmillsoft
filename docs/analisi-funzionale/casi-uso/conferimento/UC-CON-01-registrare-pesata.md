---
id: UC-CON-01
titolo: Registrare la pesata delle olive
area: Conferimento e pesate
attori: [Pesatore, Mulettista, Ufficio]
revisori: [Pesatore, Mulettista, Ufficio, Titolare]
stato: da revisionare
versione: 3
aggiornato: 2026-12-29
codice: b5c45255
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
3. Sceglie come calcolare la tara: «Calcola la tara dai cassoni» (indicando il numero di cassoni, oppure lasciandolo calcolare) o «Inserisci la tara a mano».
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
| R17 | Un singolo carico sopra le 100 tonnellate viene rifiutato come errore del dispositivo. | Blocco |
| R18 | Lordo, tara e netto si registrano al grammo. | Calcolo |
| R19 | Una pesata appena registrata è sempre «Da validare»: non entra nei conteggi finché non viene validata. | Automatico |
| R20 | Una pesata arrivata senza cliente prende per ora il prezzo da non socio. Quando le si assegna un cliente socio, il prezzo diventa quello da socio; alla validazione si ricalcola ancora con il listino del giorno della pesata. | Calcolo · cambiata il 29/12/2026 |
| R21 | Chi cambia «Tara per cassone» o «Peso massimo per un cassone» resta scritto nel «Registro attività», con il valore prima e dopo. Il nuovo valore vale subito per le pesate successive. | Registro · cambiata il 29/12/2026 |
| R22 | Finché una pesata del muletto resta senza cliente, il codice letto che non corrisponde a nessun cliente compare sulla sua riga («Il muletto ha letto il codice N, che non è in anagrafica»), nella sua scheda («Codice letto dal muletto») e nella finestra «Associa cliente». | Automatico |
| R23 | Un prezzo scritto a mano dall'ufficio, alla creazione della pesata o con «Modifica prezzo», non si ricalcola mai: né quando si assegna il cliente, né alla validazione. | Calcolo |
| R24 | Se a una pesata con il prezzo scritto a mano si assegna un cliente che a listino ha un prezzo diverso, il prezzo scritto a mano resta e la pagina «Pesate» non lo segnala. | Avviso |
| R25 | Con le funzioni della cooperativa accese, per il prezzo è socio chi è socio attivo nel libro soci nel giorno della pesata, non chi ha la spunta di socio nella scheda del cliente. | Calcolo · configurabile |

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
- Sulla pesata: se il prezzo viene dal listino o è stato scritto a mano (R23).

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
| D1 | Quando il muletto registra tara 0, è giusto che il netto sia uguale al lordo? I cassoni pesati col muletto hanno una tara da togliere? | Mulettista, Titolare | Oggi, se il registro del muletto riporta tara 0, non si toglie la tara dei cassoni (R11); si calcolano i cassoni solo se nella riga manca del tutto la tara. Dalla bilancia e a mano, senza tara, si tolgono sempre i cassoni (R2, R12). |
| D2 | 5,5 kg per cassone e 150 kg come peso massimo sono i valori giusti? Usate cassoni o cassette di pesi diversi? | Pesatore, Ufficio | Oggi esiste un solo valore di tara per tutti i contenitori. |
| D3 | Chi assegna il cliente alle pesate della bilancia, e quando? | Ufficio | La bilancia non conosce il cliente (R9): finché nessuno lo assegna la pesata resta senza cliente e non si può validare. |
| D4 | Il codice che il mulettista indica sul muletto è sempre il numero del cliente in anagrafica? | Mulettista | È l'unico modo con cui il sistema riconosce il cliente (R10); un codice non riconosciuto si vede in pagina (R22). |
| D5 | Il mulettista deve poter scrivere pesate a mano? | Titolare | Oggi può (R16); non può mettere il prezzo (R15). |
| D6 | Per una tara scritta a mano basta la conferma, o volete che si scriva anche il motivo? | Titolare | Oggi basta la spunta (R4). |
| D7 | Importate ancora pesate da fogli Excel o file CSV? | Ufficio | Un file salvato di nuovo, anche con una sola correzione, viene importato come nuovo e crea pesate doppie (V6). |
| D8 | Il programma ora fa così: quando l'ufficio assegna un socio a una pesata della bilancia il prezzo diventa quello da socio, e alla validazione si ricalcola ancora con il listino del giorno della pesata; un prezzo scritto a mano non cambia mai (R14, R20, R23). Va bene? | Titolare, Ufficio | Prima restava il prezzo da non socio fissato dalla bilancia, anche dopo la validazione. |
| D9 | Quando assegnate il cliente a una pesata con il prezzo scritto a mano, volete un avviso se il listino di quel cliente ha un prezzo diverso? | Ufficio | Oggi il prezzo scritto a mano resta senza avviso (R24). |
| D10 | Il programma ora fa così: con le funzioni della cooperativa accese, il prezzo da socio vale per chi è socio attivo nel libro soci il giorno della pesata (R25). Va bene? | Titolare, Amministrazione | Prima contava solo la spunta di socio nella scheda del cliente. |

<!-- tecnico -->
## Riferimenti tecnici
- Creazione a mano: `WeighingViewSet.manual_create` (`POST /weighings/manual/`) in `apps/backend/oilmill/views/weighings.py`; `POST /weighings/` risponde 405 da bff052e; validazione dei pesi in `WeighingManualCreateSerializer.validate` (`apps/backend/oilmill/serializers.py`). Prezzo: `views/weighings._price_of` (prezzo scritto → `price_source=manual`, altrimenti listino e `auto`) e `services/weighings.default_price` → `_priced_as` (con la cooperativa accesa `cooperative.member_of(...).active_on(day)`) → `services/pricing.default_milling_price`. Il mulettista: `_forbid_forklift_pricing`.
- Tara a cassoni: `WeighingConfiguration.box_count_for` e `calculate_tare` (`models.py`), default `box_tare_kg=5.500`, `single_box_weight_limit_kg=150.000`.
- Dispositivi: contratto `docs/ingest-contract.md`; `IngestView` (`POST /api/v1/weighings/ingest/`), `WeighingIngestItemSerializer`, `services/ingest.py` (esiti `created/duplicate/conflict/invalid`, audit `weighing.ingest_conflict`, `raw.unmatched_customer_code`). Limite 100 t: `max_value=Decimal("100000")`.
- Bilancia: `apps/backend/oilmill/socket_reader_service.py` (`WeightCapture`, `zero_band_kg=2.0`, spool `scale_spool`, invio ogni 30 s a blocchi di 50).
- Muletto: `services/ingestion/ingestion/sources/forklift.py` (riferimento `k54:` dall'evento); il campo `netto` del log è il lordo. Tara 0 → netto = lordo; campo tara assente (`parse_kg` → `None`) → tara dei cassoni calcolata da `services/ingest.tare_and_net` (righe 25-35).
- Codice non riconosciuto in pagina (R22, d6991397): `raw.unmatched_customer_code` letto da `CustomerCell` in `pages/WeighingsPage.jsx`, `WeighingDetailFlyout.jsx` e `AssignCustomerModal.jsx` (`weighings_lifecycle.unmatched_code`, `unmatched_code_title`).
- Import: `services/ingestion/ingestion/sources/excel.py` (`tare_kg=0`, riferimento con l'hash del file).
- Permessi: `INTAKE` (`permissions.py`), capability `weighings.manage` e `weighings.price` (`apps/web-ui/src/capabilities.js`).
- Test: `apps/backend/oilmill/tests/test_ingest_v2.py`, `test_weighing_lifecycle.py`, `test_weighing_price.py`; E2E `tests/e2e/weighings-manual.spec.js`, `weighings-flow.spec.js`, `offline-weighings.spec.js`.
- Prezzo automatico (dd708f7): `Weighing.price_source` (`auto`|`manual`, `db_default` `auto`, migrazione 0143 nel rilascio; solo STAFF nel serializer). `services/ingest.py` usa `weighings.default_price(customer, giorno)`, anche con `customer=None` (prezzo non socio, provvisorio); `services/weighings._follow_the_list` lo riprezza in `assign_customer`, in `edit` quando cambia il cliente e in `validate`; un prezzo `manual` resta e, se diverso dal listino, `assign_customer` restituisce `warnings: [{code: manual_price_kept, manual, list}]`, solo a STAFF (`views/weighings.py:153-156`). `edit` rende `manual` un prezzo scritto, `null` lo riporta ad `auto`. Nessuna pagina legge quei `warnings` (`pages/weighings/AssignCustomerModal.jsx`, `WeighingsPage.onAssigned`).
- Tara (f2c4669): `WeighingSettingsView.patch` (`views/settings_dashboard.py:332`) scrive `settings.weighing_changed` con i campi cambiati, prima e dopo; nessuna etichetta in `locales/it/audit.json` né caso in `describeAuditEvent` (`pages/AuditPage.jsx:164`).
- Specifiche: `docs/specs/fase-2-ux-offline.md` (WP5), decisione K54 in `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R20 | Il prezzo di una pesata da dispositivo è fissato senza cliente e non segue l'assegnazione di un socio. **Risolta in dd708f7 il 29/12/2026.** Scarto dalla Proposta: il prezzo automatico si ricalcola all'assegnazione e anche alla validazione (R14, R20), con la cooperativa accesa decide il libro soci (R25), e un prezzo scritto a mano non si ricalcola mai (R23). Da confermare con D8 e D10. | Riprezzare in `assign_customer` se gli addebiti della partita sono aperti e il prezzo non è stato scritto a mano; da decidere con D8. |
| X2 | R21 | `WeighingSettingsView.patch` (`views/settings_dashboard.py:286-291`) salva `WeighingConfiguration` senza `AuditEvent`, contro l'invariante «ogni mutazione scrive un AuditEvent». Segnalato anche dalla sessione del manuale (G3). **Risolta in f2c4669 il 29/12/2026.** | Scrivere `settings.weighing_changed` con prima/dopo e attore. |
| X3 | R24 | Problema nuovo del rilascio: dd708f7 manda all'ufficio l'avviso `manual_price_kept` (prezzo scritto a mano e prezzo di listino del nuovo cliente) nella risposta di `assign-customer` (`views/weighings.py:153-156`), ma `AssignCustomerModal.jsx` e `WeighingsPage.onAssigned` non lo leggono: l'ufficio non lo vede mai. | Mostrarlo dopo «Associa cliente» con i due prezzi; D9. |
| X4 | R21 | Problema nuovo del rilascio: la voce `settings.weighing_changed` di f2c4669 non ha un'etichetta in `locales/it/audit.json` né un caso in `describeAuditEvent` (`pages/AuditPage.jsx:164`), e manca dai tipi del filtro: il «Registro attività» la mostra con il nome tecnico e senza i valori. | Etichetta, descrizione con campi, prima e dopo, e tipo nel filtro. |

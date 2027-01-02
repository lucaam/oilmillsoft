---
id: UC-CLI-02
titolo: Unire due clienti doppi
area: Clienti
attori: [Ufficio, Amministrazione]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CLI-02 · Unire due clienti doppi

## In breve
Capita che la stessa persona sia registrata due volte: per esempio una volta al volo dalla pesata, con il solo nome, e una volta dall'ufficio con tutti i dati.

Un amministratore **unisce** il doppione al cliente da tenere. Le pesate, le partite, i crediti, i dati di conformità e le prenotazioni del doppione passano al cliente tenuto, poi il doppione viene eliminato. L'unione non si fa se il doppione ha a suo nome documenti, registrazioni SIAN, incassi, olio in botte, l'iscrizione al libro soci o altre registrazioni. Il sistema non cerca i doppioni da solo: li trova l'ufficio.

## Chi lo fa e quando
- **Ufficio**: si accorge del doppione, di solito quando cerca un cliente o quando il cliente ritira l'olio o paga. Senza un amministratore può spostare a mano le pesate non ancora validate (V5).
- **Amministrazione** e **Titolare**: uniscono i due clienti, e decidono che cosa fare quando il doppione ha già documenti o crediti.

## Prima di iniziare
- Bisogna sapere quale dei due clienti tenere: di solito quello con il numero più vecchio o con i dati completi. Resta il numero del cliente tenuto.
- Serve la rete.

## Come si svolge
1. L'ufficio cerca il cliente nella pagina «Clienti» per nome, codice fiscale o telefono, e trova due schede della stessa persona.
2. Un amministratore apre la scheda del cliente da tenere e preme «Unisci un doppione…».
3. Nella finestra «Unisci un doppione a 123» sceglie il «Doppione da unire».
4. Il sistema mostra che cosa passa al cliente tenuto (per esempio «Da 456 passano a 123:» «2 pesate», «1 partita»), che cosa impedisce l'unione («Non si può unire») e i «Dati solo nel doppione», che vanno copiati prima.
5. Se ci sono dati solo nel doppione, l'amministratore chiude la finestra, li copia nella scheda del cliente tenuto e riapre l'unione.
6. Preme «Unisci ed elimina 456»: compare «456 unito a 123» e il doppione sparisce dall'anagrafica.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il doppione ha documenti fiscali, registrazioni SIAN, incassi, olio in botte, l'iscrizione al libro soci o altre registrazioni a suo nome | La finestra mostra «Non si può unire» con l'elenco, per esempio «Il doppione non si può unire, perché ha a suo nome: incassi, operazioni SIAN.»; il pulsante dell'unione resta spento e i due clienti restano entrambi (R20). |
| V2 | Tutti e due i clienti hanno i dati di conformità della stessa campagna | L'unione è bloccata, con «profili di conformità» nell'elenco (R21). |
| V3 | Mentre l'amministratore conferma, qualcuno registra un documento per il doppione | Il sistema rifiuta l'unione con lo stesso messaggio e non sposta niente (R20). |
| V4 | Come doppione si sceglie lo stesso cliente | Compare «Scegli un cliente diverso da questo.» |
| V5 | Non c'è un amministratore, e il doppione ha solo pesate «Da validare» fuori dalla coda | L'ufficio passa le pesate al cliente giusto con «Cambia cliente» dalla pagina «Pesate», poi elimina il doppione con «Elimina» (R6, R13). |
| V6 | I due clienti hanno lo stesso codice fiscale e restano separati | Per il limite dell'autoconsumo contano già come un solo produttore (R9). |
| V7 | Manca la rete | L'unione non è disponibile offline (R27). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Amministratori e titolare uniscono un doppione al cliente da tenere, dalla scheda di quest'ultimo con «Unisci un doppione…». L'ufficio non vede il pulsante. | Permesso · cambiata il 29/12/2026 |
| R2 | Il sistema accetta due clienti con lo stesso codice fiscale o la stessa partita IVA, senza avvisare (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) R15). | Avviso |
| R3 | Il sistema accetta due clienti con lo stesso nome e cognome, senza avvisare. La creazione al volo dalla pesata (solo nome e cognome) non cerca clienti simili. | Avviso |
| R4 | Il sistema non segnala i possibili doppioni: «Da correggere» non li comprende e non c'è un elenco dei clienti simili. | Avviso |
| R5 | Due clienti non possono avere lo stesso numero cliente. | Blocco |
| R6 | Una pesata «Da validare» e non in coda si può passare a un altro cliente. Resta nel «Registro attività» chi l'ha fatto. Se la ricevuta del doppione era già stampata, il suo QR e il suo PIN smettono di funzionare: al cliente giusto serve una nuova copia cliente (vedi [UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md) R33). | Permesso · cambiata il 29/12/2026 |
| R7 | Una pesata validata non cambia più cliente: «Non puoi modificare il cliente di una pesata validata.» | Blocco |
| R8 | Una pesata in una partita in coda non cambia cliente: «La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente.» | Blocco |
| R9 | Il limite dell'autoconsumo somma i clienti con lo stesso CUAA; senza CUAA, quelli con lo stesso codice fiscale o, senza codice fiscale, la stessa partita IVA. Un doppione creato al volo, senza questi dati, conta a parte. | Calcolo |
| R10 | Crediti, incassi ed estratto conto restano di ciascun cliente: il riepilogo di pagamento di uno non comprende i debiti dell'altro. | Calcolo |
| R11 | L'intervallo minimo tra due riepiloghi di pagamento vale per ciascun cliente: due doppioni possono ricevere due riepiloghi nello stesso giorno. | Calcolo |
| R12 | Consenso agli avvisi, opposizione ai riepiloghi, lingua, codice SIAN, dati per la fattura elettronica e iscrizione al libro soci restano di ciascun cliente, finché i due clienti sono separati. | Calcolo |
| R13 | Un cliente si può eliminare solo se non ha niente collegato: pesate, partite, olio in botte, crediti, incassi, documenti fiscali, DDT, registrazioni SIAN, vendite, campioni, terreni, prenotazioni, iscrizione al libro soci. Il rifiuto dice che cosa lo tiene, per esempio «Il cliente ha registrazioni collegate e non si può eliminare: crediti, pesate.». | Blocco · cambiata il 29/12/2026 |
| R14 | Eliminando un cliente si cancellano anche i suoi dati di conformità della campagna (fascicolo e destinazione dell'olio), senza un avviso. | Automatico |
| R15 | L'eliminazione chiede conferma («Eliminare il cliente …?»), si fa solo con la rete e non si annulla. | Conferma |
| R16 | Il numero del cliente eliminato, anche di un doppione unito, non viene più riassegnato. | Automatico |
| R17 | Dell'eliminazione resta nel «Registro attività» solo il numero cliente e chi l'ha fatta. | Registro |
| R18 | All'unione passano al cliente tenuto le pesate, le partite, **tutti** i crediti del doppione (anche quelli già pagati o chiusi), i dati di conformità delle campagne e le prenotazioni. | Calcolo · cambiata il 29/12/2026 |
| R19 | Dopo lo spostamento il doppione viene eliminato: non resta in anagrafica, neanche come «unito». | Automatico |
| R20 | Se il doppione ha a suo nome qualunque altra registrazione (registrazioni SIAN, documenti fiscali e fatture elettroniche, incassi, olio in botte, DDT, vendite, campioni, terreni, iscrizione al libro soci…), l'unione non si fa: «Il doppione non si può unire, perché ha a suo nome: …». Vale anche se la registrazione arriva mentre si conferma. | Blocco |
| R21 | Se tutti e due i clienti hanno i dati di conformità della stessa campagna, l'unione non si fa. | Blocco |
| R22 | Prima di unire il sistema mostra che cosa passa, che cosa blocca e quali dati ha solo il doppione; l'unione parte solo con «Unisci ed elimina …». | Conferma |
| R23 | I dati dell'anagrafica che ha solo il doppione (per esempio codice fiscale, cellulare, PEC, CUAA, codice soggetto SIAN) non passano da soli: la finestra li elenca in «Dati solo nel doppione» con «copiali in questo cliente prima di unire, perché il doppione viene eliminato.». | Avviso |
| R24 | Se il doppione si era opposto ai riepiloghi di pagamento, l'opposizione passa al cliente tenuto, con la sua data. | Automatico |
| R25 | Consenso agli avvisi, lingua dei messaggi, «Socio» e gli altri dati restano quelli del cliente tenuto: quelli del doppione si perdono con lui. | Calcolo |
| R26 | QR e PIN delle ricevute già stampate per il doppione continuano a funzionare: la scheda pubblica e l'area cliente mostrano il numero del cliente tenuto. | Automatico · decisa dall'integratore il 30/12/2026 |
| R27 | L'unione non si annulla, e senza rete non si fa. | Blocco |
| R28 | Nel «Registro attività» resta chi ha unito, con i numeri dei due clienti e quante pesate, partite e crediti sono passati; mai nomi o altri dati personali. | Registro |
| R29 | Come doppione si può scegliere qualunque cliente: il sistema non controlla che i due abbiano lo stesso nome o lo stesso codice fiscale. | Avviso |

## Esempio
Il cliente 456 è nato al volo dalla pesata, con il solo nome; il cliente 123 è la stessa persona, con la scheda completa.

| Che cosa ha il doppione 456 | Che cosa succede all'unione in 123 |
|---|---|
| 2 pesate e 1 partita in coda | Passano a 123; 456 viene eliminato (R18, R19). |
| In più, il cellulare, che 123 non ha | La finestra lo elenca in «Dati solo nel doppione»: va copiato in 123 prima di unire (R23). |
| In più, un incasso registrato | L'unione è bloccata: «Il doppione non si può unire, perché ha a suo nome: incassi.» (R20). |

## Che cosa resta registrato
- Nel «Registro attività»: ogni unione (R28), ogni cambio di cliente delle pesate (R6) e ogni eliminazione (R17). La riga dell'unione si chiama «Clienti doppi uniti» e non dice quali sono i due clienti.
- Le due schede, se l'unione è bloccata.

## Casi d'uso collegati
- [UC-CLI-01 · Registrare un cliente](UC-CLI-01-registrare-cliente.md): come nascono i clienti, anche al volo.
- [UC-CLI-03 · Importare i clienti dal gestionale precedente](UC-CLI-03-importare-clienti.md): i doppioni del vecchio archivio.
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): cambiare il cliente di una pesata.
- [UC-OLI-04 · Controllare l'autoconsumo e il fascicolo](../olio/UC-OLI-04-autoconsumo-fascicolo.md): il limite per produttore (R9).
- [UC-PAG-03 · Registrare incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md) e [UC-PAG-04 · Sollecitare i pagamenti](../pagamenti/UC-PAG-04-solleciti.md): crediti e riepiloghi per cliente.
- [UC-COM-01 · Il portale del cliente dal QR](../comunicazione/UC-COM-01-portale-cliente.md): QR e PIN delle ricevute (R26).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quante volte, in una campagna, vi capita di trovare lo stesso cliente registrato due volte? Come nasce di solito il doppione? | Ufficio | Serve per capire se il sistema deve anche cercare i doppioni da solo (R4). |
| D2 | Il programma ora fa così: resta il numero del cliente dalla cui scheda parte l'unione, scelto dall'amministratore (R1). Va bene? | Ufficio, Titolare | Decisa dall'integratore il 30/12/2026 (scelta 36 del piano di ripresa): il titolare può cambiarla. Il numero è quello che il cliente conosce e che il mulettista indica sul muletto. |
| D3 | Il programma ora fa così: dopo l'unione il doppione viene eliminato e non resta visibile come «unito al cliente n. …» (R19). Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 36 del piano di ripresa): il titolare può cambiarla. La proposta era di tenerlo segnato come unito. Documenti e registrazioni SIAN già emessi a suo nome bloccano l'unione (R20). |
| D4 | Il programma ora fa così: un doppione con documenti fiscali, registrazioni SIAN, incassi, olio in botte o iscrizione al libro soci non si unisce (R20). Va bene, o vi servono unioni anche in questi casi? | Titolare, Amministrazione | In questi casi i due clienti restano entrambi. |
| D5 | Il programma ora fa così: l'opposizione ai riepiloghi del doppione passa al cliente tenuto, mentre consenso agli avvisi e lingua restano quelli del cliente tenuto (R24, R25). Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 36 del piano di ripresa): il titolare può cambiarla. Unire non deve far ricevere messaggi a chi li aveva rifiutati. |
| D6 | Il programma ora fa così: uniscono solo amministratori e titolare, non l'ufficio (R1). Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 36 del piano di ripresa): il titolare può cambiarla. L'unione non si annulla (R27). |
| D7 | Preferite che il sistema impedisca i doppioni sul codice fiscale (blocco) o solo che avvisi? | Ufficio, Titolare | Ci sono casi veri di più schede con lo stesso codice (per esempio una ditta individuale e la persona). |
| D8 | I dati che ha solo il doppione devono passare da soli al cliente tenuto, invece di copiarli a mano? | Ufficio | Oggi la finestra li elenca e chiede di copiarli prima (R23). |
| D9 | Dopo l'unione, QR e PIN delle ricevute già stampate per il doppione continuano a funzionare e mostrano il cliente tenuto (R26), perché si tratta della stessa persona. Va bene, o volete che smettano di funzionare? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 36 del piano di ripresa): il titolare può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Unione (R1, R18-R29; commit 421c025, pagina 40228a14): `POST /api/v1/customers/{id}/merge/` `{duplicate_id, dry_run}` (`CustomerViewSet.merge`, `roles_required(*ADMINS)`); servizio `services/customers.merge`: `MERGE_MOVES` (Weighing, QueueTicket, PartitaCredit, CustomerCampaignProfile, Booking, spostati con `update`; `version` +1 sui `VersionedModel`), `_blockers` (ogni altra relazione di `Customer._meta.related_objects` con righe del doppione, default-deny, più un profilo della stessa campagna sui due clienti), `REGISTRY_FIELDS` → `fields_only_on_duplicate` (nomi, mai valori), `reminders_opt_out` conservato con la data, audit `customer.merged` (id, numeri, `weighing_ids`, `queue_ticket_ids`, `credit_ids`, `moved`), `realtime.publish_after_commit(("customers", "operations"), customer.merged)`. Lock: i due clienti per id con `credits.lock_customer` (FOR NO KEY UPDATE), poi pesate, partite, crediti; il ciclo in ordine di id è di `merge` (`services/customers.py:170`), che non usa `credits.lock_customers`, introdotto dal commit 3c85007b (#171) per crediti, banco, RT e cooperativa con lo stesso ordine. Errori: 400 `merge_same_customer`, 400 `invalid_parameter` senza `duplicate_id`, 404 `not_found`, 409 `merge_blocked {blockers}` (anche per una `ProtectedError` alla DELETE finale). Nessuna chiamata a `pins.customer_changed`: i `PublicLink` delle pesate spostate restano validi (R26).
- UI: `pages/customers/CustomerMergeModal.jsx` (dry run a ogni scelta del doppione, `CustomerPicker`, che dal commit f34be367 (#148) apre l'elenco al clic, alla freccia o scrivendo, mai al solo fuoco, così un errore sul campo resta leggibile, e fino alla prima risposta mostra un'attesa invece di «Nessun cliente trovato»; `OnlineOnly`, nessun undo), pulsante `customer-form-merge-open` in `CustomerForm.jsx` con la capability `customers.merge` (ADMINS, `capabilities.js`); testi `customers.merge.*`, `customers.errors.merge_*`, `customers.relations.*` (`customerErrors.customerErrorText`). Dal commit c24644d8 la finestra dice «tutti i crediti» (`customers.merge.help`), come il servizio, che sposta ogni `PartitaCredit` del doppione (test dei crediti chiusi in 3a5b204d).
- `Customer.tax_code` e `vat_number` non sono unici (`serializers.CustomerSerializer.Meta.extra_kwargs` toglie i validatori); `customer_number` è `unique=True`. Nessuna ricerca dei doppioni.
- Cambio cliente: `services/weighings.assign_customer` (409 `weighing_validated`, `weighing_in_partita`; dal commit 6e8c1216 li dà 409 anche `edit`, cioè il PATCH, che prima rispondeva 400, mentre una pesata validata modificata da chi non è ADMINS dà, da 26fd266a (#114), 403 `validated_weighing_admins_only`; `weighing_validated` resta solo 409; audit `weighing.customer_assigned` con before/after; dal commit 22cca4a `services/pins.customer_changed` rigenera il link pubblico e cancella il PIN quando il cliente precedente non è nullo); partita: `QueueTicketSerializer.validate` («La partita contiene pesate di questo cliente…»).
- Riferimenti al cliente: tutti `on_delete=PROTECT` in `models.py` (QueueTicket, Weighing, TankMovement, PartitaCredit, FiscalDocument, Payment, OliveIntake, SupplierPayment, PurchaseContract, OilSaleToMill, BulkOilSale, PurchaseDocument, Member, ReconciliationItem, BottlingOrder, BottlingRun, FinishedGoodsReturn, DeliveryNote, SianOperation, OilClassification, ByproductSale, RetailSale, OilSample, PomaceMovement, SpreadingParcel, EInvoice, Booking…), tranne `CustomerCampaignProfile` (`CASCADE`, R14).
- Eliminazione: `services/customers.delete` (400 `customer_in_use` con `related`, i nomi delle relazioni, commit c460baf; sullo status vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) X9; audit `customer.deleted {customer_number}` annullato con il rifiuto), `CustomerViewSet.destroy`; UI `CustomersPage.jsx` (solo online, nessun undo per decisione UX-4; testo `customers.errors.customer_in_use` con `customers.relations.*`, commit 6e25a69a).
- Registro: dal commit d9d398c8 `customer.merged` è nell'elenco dei tipi di `AuditPage.jsx` con l'etichetta `audit.types.customer_merged` («Clienti doppi uniti»); `describeAuditEvent` non ha un caso suo e mostra solo l'etichetta, senza i numeri del payload (X5).
- Autoconsumo per produttore: `services/compliance.py` (`effective_cuaa`, `_cuaa_groups`, `_effective_cuaa_expression`).
- Riepiloghi: `services/notices.request_reminders` (`reminder_min_interval_days` per cliente, `REMINDER_TOO_SOON`).
- Pesate doppie (non clienti): comando `management/commands/weighing_duplicates.py`.
- Test: `apps/backend/oilmill/tests/test_customer_merge.py` (spostamenti, dry run, crediti, blocchi, profili della stessa campagna, ruoli, ogni relazione classificata, due unioni opposte senza deadlock), `test_customer_delete.py`; `apps/web-ui/src/pages/customers/__tests__/customerMerge.test.jsx`; E2E in `tests/e2e/customers-edit.spec.js` (unione dalla scheda con il dry run, e 409 `merge_blocked` per un incasso registrato dopo il controllo; commit c24644d8).
- ROADMAP Fase 2 («Clienti: dedupe e merge; import legacy … con confidence e riconciliazione»); audit `docs/audit/2026-11-stato-progetto.md` («Stub o assenti: … dedupe e merge clienti»).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R1 | La ROADMAP (Fase 2) prevede «dedupe e merge» dei clienti e l'audit di novembre lo segnala come assente: al commit 3d385a0 non esiste ancora. **Risolta in 421c025 (pagina in 40228a14) il 29/12/2026.** Scarto: il doppione si elimina invece di restare segnato come unito, e ogni registrazione che non sia pesata, partita, credito, profilo di conformità o prenotazione blocca l'unione (R19, R20); da confermare con D3 e D4. | Un servizio `customers.merge(keep, duplicate, actor)` sotto `select_for_update` di entrambi, che sposta i riferimenti `PROTECT` ammessi, marca il doppione come unito e scrive l'audit; vincoli da decidere con D2-D6, previo parere `esperto-frantoio` per SIAN e documenti fiscali. |
| X2 | R2-R4 | Nessuna ricerca dei doppioni: né alla creazione (stesso CF/P.IVA, stesso nome), né come elenco da rivedere. | Un filtro «Possibili doppioni» su CF/P.IVA normalizzati e su nome e cognome, e un avviso alla creazione; vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) X2. |
| X3 | R14 | Il `CASCADE` di `CustomerCampaignProfile` cancella in silenzio i dati di conformità delle campagne (fascicolo, destinazione dell'olio, olio molito altrove, resa prudente) di un cliente eliminato. | Rifiutare l'eliminazione se esiste un profilo con dati, o chiedere conferma. |
| X4 | R11, R12 | Con i doppioni il limite dell'autoconsumo è già per produttore, ma intervallo dei riepiloghi, opposizione e consenso sono per scheda: un cliente che si è opposto può ricevere un riepilogo tramite il doppione. **In parte risolta in 421c025 il 29/12/2026**: all'unione l'opposizione del doppione passa al cliente tenuto (R24); finché i due restano separati vale ancora per scheda. | Da considerare nell'unione (D5); nel frattempo, l'opposizione potrebbe valere per tutti i clienti con lo stesso CF. |
| X5 | R28 | Trovata nell'aggiornamento del 29/12/2026. L'evento `customer.merged` non ha un'etichetta in `locales/it/audit.json` né un posto nell'elenco dei tipi di `AuditPage.jsx`: il «Registro attività» mostra «customer.merged» e il filtro per tipo non lo offre. **In parte risolta in d9d398c8 il 29/12/2026**: la riga si chiama «Clienti doppi uniti» e il filtro offre il tipo; resta la riga senza i due numeri cliente (`describeAuditEvent` non ha un caso per `customer.merged`). | Etichetta `audit.types.customer_merged` (con i due numeri cliente) e tipo nell'elenco del filtro. |
| X6 | R18 | La finestra dell'unione dice «…i crediti aperti…» (`locales/it/customers.json:282`, `customers.merge.help`), ma il servizio sposta tutti i crediti del doppione. Il 29/12/2026 l'integratore ha deciso che passano tutti, perché il doppione viene eliminato e i crediti sono della stessa persona: il servizio resta così e il testo della pagina diventa «tutti i crediti». **Risolta in c24644d8 il 29/12/2026**, come nella proposta: la finestra dice «Le pesate, le partite, tutti i crediti, i profili di conformità e le prenotazioni del doppione passano a …» (R18). | Correggere `customers.merge.help` (sessione UI). |

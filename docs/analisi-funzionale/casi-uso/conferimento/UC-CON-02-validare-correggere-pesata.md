---
id: UC-CON-02
titolo: Validare, correggere o eliminare una pesata
area: Conferimento e pesate
attori: [Ufficio, Mulettista, Amministrazione, Titolare]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 3
aggiornato: 2026-12-29
codice: 0e683540
---

# UC-CON-02 · Validare, correggere o eliminare una pesata

## In breve
La validazione conferma che la pesata è giusta e di quel cliente. Da quel momento la pesata entra nei conteggi, si mette in coda e si addebita. Prima della validazione si sistemano cliente, conto delle olive e documento di trasporto del cliente. Dopo, cambiare una pesata diventa sempre più difficile, per proteggere ciò che è già stato molito o addebitato.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): assegna i clienti, valida, corregge il prezzo, annulla le validazioni recenti, elimina le pesate non validate.
- **Mulettista**: assegna il cliente e valida; non annulla validazioni, non elimina, non vede i prezzi nella pagina.
- **Amministrazione e titolare**: correggono ed eliminano anche le pesate validate e annullano validazioni vecchie.
- Subito dopo la pesata, oppure a fine giornata per quelle rimaste «Da validare».

## Prima di iniziare
- La pesata è registrata ([UC-CON-01](UC-CON-01-registrare-pesata.md)) e compare nella pagina «Pesate».
- Il cliente è in anagrafica, oppure si crea al volo.

## Come si svolge
1. In «Pesate» l'ufficio filtra «Senza cliente» o «Da validare» (periodo «Oggi», «7 giorni» o «Tutte»).
2. Su una pesata senza cliente preme «Associa cliente»: sceglie un «Cliente in anagrafica» oppure «Nuovo cliente rapido» (nome e cognome; la scheda si completa più tardi).
3. Se serve, apre la scheda della pesata con «Apri la pesata» e sceglie il conto in «Conto della consegna», scrive il «DDT del cliente» e la «Provenienza» ([UC-CON-03](UC-CON-03-provenienza.md)); con «Correggi i pesi» corregge la tara.
4. Preme «Valida». Per più pesate: le seleziona e preme «Valida selezionate».
5. La pesata validata va in coda con «Inserisci in coda» ([UC-MOL-01](../molitura/UC-MOL-01-formare-partita.md)), oppure da sola se l'accodamento automatico è acceso.
6. Per un errore appena fatto si usa «Annulla validazione» o l'annulla in alto nella pagina.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Senza rete | Si possono ancora creare pesate, assegnare il cliente e validare: tutto parte al ritorno della rete. Eliminare, cambiare il prezzo, correggere i pesi, rigenerare il QR, annullare la validazione e togliere dalla coda richiedono la rete ([UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V2 | Olive comprate dal frantoio o raccolto proprio | Prima della validazione si sceglie «Conto proprio»: alla validazione nasce l'assunzione delle olive ([UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)). |
| V3 | Socio della cooperativa, con le funzioni della cooperativa accese | Alla validazione la pesata può diventare un conferimento alla cooperativa ([UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md)). |
| V4 | Pesata già in una partita in coda | Annullare la validazione o eliminare la pesata la toglie dalla partita. |
| V5 | Partita già in molitura | I pesi non cambiano più; restano correggibili solo prezzo (con gli addebiti aperti), provenienza e DDT del cliente, dagli amministratori. |
| V6 | Il cliente non riesce ad aprire il QR (tentativi bloccati da altri) | L'ufficio usa «Rigenera link pubblico». |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Il cliente si assegna o si cambia («Associa cliente», «Cambia cliente») solo prima della validazione: dopo compare «Non puoi modificare il cliente di una pesata validata.» | Blocco |
| R2 | Una pesata già in una partita non cambia cliente: «La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente.» | Blocco |
| R3 | Il mulettista che crea un «Nuovo cliente rapido» registra solo nome e cognome; socio, dati fiscali e recapiti li inserisce l'ufficio. | Permesso |
| R4 | Quando il codice cliente indicato sul muletto non corrisponde a nessun cliente, il sistema lo conserva e la pagina lo mostra a chi assegna il cliente: sulla riga («Il muletto ha letto il codice N, che non è in anagrafica»), nella scheda della pesata («Codice letto dal muletto») e nella finestra «Associa cliente». | Automatico · cambiata il 29/12/2026 |
| R5 | Assegnare o cambiare il cliente non ricalcola il prezzo (vedi [UC-CON-01](UC-CON-01-registrare-pesata.md) R20). | Calcolo |
| R6 | Senza cliente non si valida: «Impossibile validare: la pesata non ha un cliente associato.» Fa eccezione il raccolto proprio del frantoio (conto proprio senza fornitore). | Blocco |
| R7 | Validano l'ufficio, gli amministratori e il mulettista. Tablet della molitura e sola lettura no. | Permesso |
| R8 | Validare di nuovo una pesata già validata non cambia nulla: restano chi e quando l'ha validata la prima volta. | Automatico |
| R9 | Alla validazione il prezzo si fissa solo se la pesata non ne ha ancora uno (listino del giorno della pesata); di solito c'è già dalla registrazione. Le olive del frantoio non hanno prezzo di molitura. | Calcolo |
| R10 | «Valida selezionate» valida una pesata dopo l'altra solo quelle «Da validare»; se nessuna lo è: «Nessuna delle pesate selezionate è da validare.» | Automatico |
| R11 | Con «Accoda automaticamente le pesate validate» acceso, ogni pesata validata diventa subito una partita **nuova e da sola**: tre pesate dello stesso cliente fanno tre partite. | Automatico · configurabile |
| R12 | Anche «Inserisci in coda» dalla pagina «Pesate» crea una partita nuova con quella sola pesata: da qui una pesata non si aggiunge a una partita già in coda ([UC-MOL-01](../molitura/UC-MOL-01-formare-partita.md)). | Automatico |
| R13 | L'accodamento automatico non riguarda mai le olive del frantoio (conto proprio). | Automatico |
| R14 | Il conto («Conto terzi» o «Conto proprio») si sceglie prima della validazione e fuori da una partita: «La pesata è già validata: il conto si sceglie prima.» | Blocco |
| R15 | Il conto lo sceglie l'ufficio; il mulettista no. | Permesso |
| R16 | Con le funzioni della cooperativa accese, la pesata di un socio attivo senza una scelta esplicita segue la «Consegna del socio di default»: con «Conferimento» diventa conto proprio alla validazione. Le funzioni sono spente all'inizio. | Automatico · configurabile · scelta provvisoria |
| R17 | Il mulettista non annulla le validazioni: «Solo l'ufficio può annullare una validazione.» | Permesso |
| R18 | L'ufficio annulla una validazione solo entro 15 minuti; dopo serve un amministratore: «Annullare una validazione dopo 15 minuti spetta a un amministratore.» | Permesso |
| R19 | Annullare la validazione di una pesata in coda la toglie dalla partita, dopo la conferma «La pesata esce dalla partita #N; una partita senza pesate viene tolta dalla coda.» | Conferma |
| R20 | Una partita rimasta senza pesate esce dalla coda; il suo numero non si riusa e la prenotazione collegata torna «Arrivata». | Automatico |
| R21 | Non si toglie l'ultima pesata da una partita con addebiti registrati o con avvisi già inviati al cliente («Il cliente ha già ricevuto avvisi per questa partita: non si può togliere la sua ultima pesata.»). | Blocco |
| R22 | Per una pesata conto proprio, annullare la validazione annulla anche l'assunzione delle olive; non si può se l'assunzione è già pagata o fatturata. | Blocco |
| R23 | «Correggi i pesi», nella scheda della pesata («Apri la pesata»): si scrive la tara e il sistema calcola il netto = lordo − tara; il lordo non cambia. Per una pesata importata senza lordo si corregge il netto. Prezzo, cliente, conto, DDT del cliente e provenienza si correggono con le loro azioni. | Calcolo · cambiata il 29/12/2026 |
| R24 | I pesi li correggono ufficio, amministratori **e mulettista** su una pesata non validata; su una pesata validata solo un amministratore. La data della pesata la pagina non la fa cambiare, ma il sistema lo permette agli stessi ruoli. | Permesso · cambiata il 29/12/2026 |
| R25 | «Modifica prezzo»: si scrive il «Prezzo al kg» (al massimo 4 decimali) oppure il «Totale» (al massimo 2 decimali) e il sistema calcola l'altro. | Calcolo |
| R26 | Il prezzo lo cambia l'ufficio; su una pesata validata solo un amministratore («Pesata validata: il prezzo lo modifica un amministratore.»). | Permesso |
| R27 | La pagina non mostra i prezzi al mulettista, che non può nemmeno cambiarli. | Permesso |
| R28 | Con gli addebiti della partita chiusi, pesi, prezzo e cliente non cambiano: «Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.» | Blocco |
| R29 | Con la partita in molitura, completata o ritirata, la pesata non si annulla, non si elimina e i suoi pesi non cambiano: «La pesata è in una partita già in molitura: non si può più modificare.» | Blocco |
| R30 | Se un'altra persona ha cambiato la pesata nel frattempo, il salvataggio è rifiutato e la pagina mostra il valore aggiornato da ricontrollare. | Blocco |
| R31 | Il «DDT del cliente» ha numero (al massimo 40 caratteri) e data; una data senza numero non si salva. | Blocco |
| R32 | La data del DDT non può essere futura, più vecchia di 365 giorni, né successiva al giorno della pesata. | Blocco |
| R33 | Un DDT più vecchio di 3 giorni rispetto alla pesata è segnalato: «Il documento precede la pesata di N giorni: verificane la data.» | Avviso |
| R34 | Il DDT del cliente lo scrive anche il mulettista prima della validazione; dopo l'ufficio, finché la partita non entra in molitura; poi solo un amministratore. L'azione «DDT del cliente» compare sempre: il rifiuto arriva solo al salvataggio. | Permesso |
| R35 | Eliminano le pesate l'ufficio e gli amministratori; il mulettista no. | Permesso |
| R36 | Prima di eliminare il sistema chiede «Eliminare questa pesata?» (per più pesate: «Eliminare le pesate selezionate (N)?»). | Conferma |
| R37 | Una pesata validata la elimina solo un amministratore: «Solo gli amministratori possono eliminare una pesata validata.» | Permesso |
| R38 | Una pesata conto proprio con l'assunzione delle olive non si elimina: «si invalida, non si elimina». | Blocco |
| R39 | Eliminare una pesata in coda la toglie dalla partita con le regole R20 e R21; con la pesata se ne vanno ricevuta, provenienza e QR. | Automatico |
| R40 | Un'eliminazione non si annulla; nel registro resta una copia della pesata (pesi, prezzo, cliente, provenienza, numero della ricevuta). | Registro |
| R41 | «Rigenera link pubblico» (solo l'ufficio) crea un QR nuovo: il vecchio, anche quello stampato sulla ricevuta, smette di funzionare. Il QR della TV non cambia: è della partita, non della ricevuta. | Automatico · cambiata il 29/12/2026 |
| R42 | Rigenerare il link sblocca i tentativi e **cancella anche il PIN** della ricevuta: per entrare nel portale il cliente ha bisogno di una nuova copia cliente ([UC-CON-04](UC-CON-04-ricevuta-conferimento.md)). | Automatico |
| R43 | Dopo «Valida» l'annulla in alto propone «Annulla validazione pesata N»; dopo «Annulla validazione», «Valida di nuovo la pesata N». Il mulettista non ha l'annulla della validazione. | Automatico |
| R44 | Con «Correggi i pesi» la tara non può superare il lordo: «La tara non può superare il peso lordo.» Una tara uguale al lordo, cioè un netto di 0 kg, si salva. | Blocco · cambiata il 29/12/2026 |
| R45 | Cambiare il cliente di una pesata che ne aveva già uno crea un QR nuovo e cancella il PIN, come «Rigenera link pubblico»: la ricevuta già stampata non vale più e il nuovo cliente ha bisogno di una nuova copia cliente (vedi [UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md) R33). | Automatico · cambiata il 29/12/2026 |

## Esempio
Validazione alle 10:00 fatta dall'ufficio: fino alle 10:15 l'ufficio la annulla; alle 10:16 serve un amministratore.

Accodamento automatico acceso, cliente n. 123 con tre pesate validate alle 9:10, 9:40 e 10:05: nascono tre partite in coda, per esempio n. 41, 42 e 43, ognuna con una sola pesata.

## Che cosa resta registrato
- Sulla pesata: chi l'ha validata e quando («da …»), la partita, il numero della ricevuta.
- Nel «Registro attività»: assegnazione del cliente, validazione, annullamento della validazione, ogni modifica con i valori prima e dopo, il DDT del cliente, il conto scelto, il link rigenerato, l'eliminazione con la copia della pesata, la partita tolta dalla coda.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Accoda automaticamente le pesate validate» (Impostazioni › Coda, archivio e storico) | spenta | Una partita per ogni pesata validata (R11) |
| «Funzioni della cooperativa» (Regole amministrative › Cooperativa) | «Spente» | Accese, la pesata del socio può diventare conferimento (R16) |
| «Consegna del socio di default» (Regole amministrative › Cooperativa) | «Conferimento» | Che cosa diventa la pesata del socio (R16) |

## Casi d'uso collegati
- [UC-CON-01 · Registrare la pesata](UC-CON-01-registrare-pesata.md): il passo prima.
- [UC-CON-03 · Provenienza](UC-CON-03-provenienza.md) e [UC-CON-04 · Ricevuta](UC-CON-04-ricevuta-conferimento.md): si compilano dalla stessa pagina.
- [UC-MOL-01 · Formare la partita](../molitura/UC-MOL-01-formare-partita.md): il passo dopo.
- [UC-PAG-02 · Addebiti della partita](../pagamenti/UC-PAG-02-addebiti-partita.md): quando gli addebiti sono chiusi.
- [UC-PRP-01 · Comprare olive](../conto-proprio/UC-PRP-01-acquistare-olive.md) e [UC-COO-02 · Conferimenti dei soci](../cooperativa/UC-COO-02-conferimenti-soci.md): il conto della pesata.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Le pesate dello stesso cliente nello stesso giorno devono finire nella stessa partita, anche quando entrano in coda una alla volta? | Titolare, Ufficio | Oggi ogni pesata accodata dalla pagina o in automatico fa una partita a sé (R11, R12), mentre una partita dovrebbe raccogliere le pesate di un cliente. |
| D2 | Il programma ora fa così: dalla scheda della pesata («Apri la pesata») «Correggi i pesi» cambia la tara e ricalcola il netto (R23), lo può fare anche il mulettista (R24) e non chiede un motivo. Va bene? Chi deve poterlo fare, e serve un motivo? | Ufficio, Titolare | Prima i pesi si correggevano solo eliminando e rifacendo la pesata, perdendo numero di ricevuta, provenienza e QR. |
| D3 | 15 minuti bastano all'ufficio per accorgersi di una validazione sbagliata? | Titolare | Dopo serve un amministratore (R18). |
| D4 | Il mulettista deve poter validare le pesate? | Titolare | Oggi può, ma non può annullare la validazione (R7, R17). |
| D5 | Quando rigenerate il QR, il sistema deve avvisare che anche il PIN stampato smette di funzionare e proporre la ristampa? | Ufficio | Oggi il PIN si perde senza avviso (R42). |
| D6 | Confermate che le funzioni della cooperativa restano spente? Se accese, la consegna di default del socio è il conferimento? | Titolare | È una scelta provvisoria (R16). |
| D7 | I clienti vi portano un documento di trasporto delle olive? Chi lo registra, e 3 giorni di scarto sono giusti? | Ufficio, Pesatore | Regole R31-R34. |
| D8 | Il programma ora fa così: quando il codice del muletto non è riconosciuto, la pagina lo mostra sulla riga, nella scheda e mentre associate il cliente (R4). Vi è utile così? | Ufficio, Mulettista | Prima il codice era salvato ma non compariva in pagina. |

<!-- tecnico -->
## Riferimenti tecnici
- Ciclo di vita: `apps/backend/oilmill/services/weighings.py` (`assign_customer`, `validate`, `invalidate`, `delete`, `edit`, `_leave_partita`, `_open_ticket`, `_charges_open`; `VALIDATION_UNDO_WINDOW = 15 min`). Codici: `weighing_validated`, `weighing_in_partita`, `customer_required`, `validation_window_expired`, `not_editable`, `charges_closed`, `partita_has_charges`, `partita_has_notices`, `weighing_has_intake`; 412 con `If-Match`.
- Viste: `views/weighings.py` (`WeighingViewSet`: `assign-customer`, `validate`, `invalidate`, `reissue-public-link` STAFF, `enqueue`, `destroy`, `update` con il solo controllo `_forbid_forklift_pricing`); `auto_enqueue_validated_weighings` letto in `validate_weighing` (`AppConfiguration`, default `False`). Campi scrivibili del PATCH: `customer_id`, `occurred_at`, `net_kg`, `tare_kg`, `applied_price_per_kg`, `movement_type` (`WeighingSerializer`, `gross_kg` in sola lettura).
- Conto: `services/purchases.set_weighing_account` (`purchases.write` = STAFF), `on_weighing_validated`, `on_weighing_invalidated`; cooperativa `services/cooperative.on_weighing_validating` (`cooperative_mode` default `off`, `member_delivery_default` default `contribution`).
- DDT del cliente: `services/compliance.update_customer_document` (`DOCUMENT_EARLY_DAYS=3`, `DOCUMENT_MAX_AGE_DAYS=365`, `MAX_DOCUMENT_NUMBER=40`, `_document_role_check`), vista `views/compliance.WeighingCustomerDocumentView` (INTAKE).
- Link: `PublicLink.reissue()` in `models.py` (azzera `pin_hash`, `unlock_failures`, `unlock_locked_until`).
- UI: `apps/web-ui/src/pages/WeighingsPage.jsx` (enqueue con `weighingIds: [weighing.id]`), `pages/weighings/weighingModel.js` (`canValidate`, `canInvalidate`, `canDelete`, `canEditPrice`, `canEditWeights` = `perms.manage`, partita non in molitura, ADMINS se validata), `PriceEditor.jsx` (PATCH `applied_price_per_kg`), `WeightsEditor.jsx` (PATCH `tare_kg`, o `net_kg` senza lordo, con `If-Match`; 6c1aa3c7, 02b6822c), `AssignCustomerModal.jsx` (con `raw.unmatched_customer_code`, d6991397), `features/purchases/WeighingAccountPanel.jsx`, `features/compliance/useCustomerDocumentActions.jsx`; capability `weighings.manage` (INTAKE), `weighings.price` (STAFF), `weighings.edit_validated` (ADMINS), `weighings.invalidate` (STAFF), `customer_document.edit` (INTAKE).
- Test: `apps/backend/oilmill/tests/test_weighing_lifecycle.py`, `test_weighing_price.py`, `test_customer_document.py`; E2E `tests/e2e/weighings-flow.spec.js`, `weighings-price.spec.js`, `offline-weighings.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` §2.3, `docs/specs/parere-ondata-h.md` §1-§2; decisione 24 in `docs/piano-ripresa.md` §4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R11, R12 | `validate(auto_enqueue=True)` (`services/weighings.py:374-378`) e l'azione «Inserisci in coda» chiamano `enqueue_weighings(customer, [weighing])`, che crea sempre un `QueueTicket` nuovo; `partita.attach_weighings` non è esposto da nessuna vista. Contrasta con la decisione "partita = N pesate di un cliente"; il testo di aiuto («entrano in coda da sole, nell'ordine di validazione») non lo dice. | Agganciare la pesata alla partita in coda dello stesso cliente e gruppo di provenienza, oppure correggere il testo; da decidere con D1 (la parte sulla partita è in UC-MOL-01). |
| X2 | R23 | `services.weighings.edit` permette di cambiare `tare_kg`/`net_kg`/`occurred_at` via PATCH con audit, ma la UI espone solo il prezzo (`PriceEditor.jsx:78`). In pagina i pesi si correggono solo eliminando e rifacendo (buco nella ricevuta, provenienza persa). `edit` inoltre non controlla netto > 0 dopo una nuova tara. **In parte risolta in 6c1aa3c7 e 02b6822c il 29/12/2026**: «Correggi i pesi» (`WeightsEditor.jsx`) corregge la tara, o il netto delle righe senza lordo. Resta: nessun motivo, ruoli da decidere con D2, e un netto di 0 kg accettato (`edit`, `services/weighings.py:226`, rifiuta solo tara > lordo; la pagina lo stesso). | Un form di correzione dei pesi con motivo, per i ruoli decisi con D2, oppure confermare l'eliminazione. |
| X3 | R24 | `WeighingViewSet.update` (`views/weighings.py:132-146`) controlla solo `_forbid_forklift_pricing`: il forklift può cambiare via API pesi, data, tipo di movimento e cliente di una pesata non validata; `edit` chiede ADMINS solo se è validata. La matrice dei ruoli dice "forklift: crea pesate". Dal 29/12/2026 anche la pagina offre «Correggi i pesi» al mulettista (`canEditWeights`). | Limitare il PATCH dei pesi a STAFF (o alla regola decisa con D2), con test di permesso. |
| X4 | R42 | `PublicLink.reissue()` cancella il PIN; la descrizione dell'azione («il vecchio smette di funzionare e lo sblocco del nome si azzera») non lo dice. Dal 29/12/2026 (2085d5cb) la descrizione è «Nuovo QR: il vecchio smette di funzionare»: il PIN resta non detto. | Aggiungere l'avviso e proporre la ristampa della copia cliente; D5. |
| X5 | R34 | `purchases.INTAKE_WEIGHING_FIELDS` include `customer_document_number/date` (l'A1 del conto proprio li legge in `sian/sources._intake_line`), ma `compliance.update_customer_document` non chiama `lock_own_intake`/`check_own_intake`/`own_intake_edited`: su una pesata conto proprio con assunzione approvata, pagata o fatturata il DDT cambia senza rifiuto e le bozze A1 non si aggiornano. | Usare gli stessi agganci di `services.provenance.update`. |
| X6 | R34 | `customer_document_body` non restituisce un `can_edit` (la provenienza sì): `useCustomerDocumentActions.jsx:155-176` mostra l'azione su ogni pesata e il mulettista su una pesata validata, o l'ufficio a molitura iniziata, scoprono il rifiuto (403 `weighing_validated`, 409 `partita_milling`) solo al salvataggio. | Esporre `can_edit` come `provenance_body` e aprire il modale in sola lettura. |
| X7 | Passo 5 | `queue._eligible` e `partita._check(require_eligible)` accettano in coda anche pesate manuali **non validate**; la pagina offre «Inserisci in coda» solo per le validate. | Allineare il server alla pagina (solo validate) o documentarlo in UC-MOL-01. |
| X8 | R4 | `services/ingest.py:84` salva `raw.unmatched_customer_code` e il serializer espone `raw`, ma nessun componente della UI lo legge (`AssignCustomerModal`, `WeighingDetailFlyout`). UC-CON-01 dice che il codice è «conservato per l'ufficio». **Risolta in d6991397 il 29/12/2026**: riga, scheda e «Associa cliente» mostrano il codice (R4); da confermare con D8. | Mostrarlo nella scheda della pesata e nella finestra «Associa cliente»; D8. |
| X9 | R27 | `WeighingSerializer.applied_price_per_kg` non è in `STAFF_ONLY_FIELDS` (`serializers.py:342`): il prezzo arriva via API anche al forklift, lo nasconde solo la UI. | Aggiungerlo ai campi solo STAFF e verificare che l'offline del mulettista non ne dipenda. |
| X10 | R17 | `invalidate` (`services/weighings.py:388-389`) risponde 200 su una pesata non validata prima del controllo del ruolo, anche al forklift. Non scrive nulla, ma il permesso non è verificato. | Spostare il controllo del ruolo prima del ritorno anticipato. |

---
id: UC-CLI-01
titolo: Registrare un cliente
area: Clienti
attori: [Ufficio, Mulettista]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 13
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CLI-01 · Registrare un cliente

## In breve
Ogni pesata, partita, credito e documento è di un cliente. L'anagrafica raccoglie i suoi dati: nome o ragione sociale, codice fiscale e partita IVA, contatti, indirizzo, se è socio.

Il cliente si registra in due modi: dalla pagina «Clienti» con la scheda completa, oppure **al volo** mentre si assegna una pesata, con il solo nome e cognome. Un cliente con dati mancanti o sbagliati si salva lo stesso e finisce tra quelli «Da correggere»; se gli mancano solo email o cellulare, la scheda li elenca in «Da completare».

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): crea e corregge i clienti dalla pagina «Clienti», di solito al primo conferimento.
- **Mulettista** e **Ufficio**: creano un cliente al volo dalla pagina «Pesate», quando il cliente non è ancora in anagrafica.
- **Tablet della molitura** e **Mulettista**: cercano i clienti nella «Vista tablet» per numero, nome o comune, senza modificarli.
- **Amministrazione** e **Titolare**: uniscono un cliente registrato due volte (vedi [UC-CLI-02](UC-CLI-02-unire-clienti.md)).

## Prima di iniziare
- Per la ricerca dell'indirizzo serve il collegamento a Internet, e che l'installazione non l'abbia spenta (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md)).
- Per l'elenco dei comuni non serve Internet: è dentro il gestionale.

## Come si svolge

**Dalla pagina «Clienti»**
1. L'ufficio preme «Nuovo cliente».
2. Lascia vuoto il «Numero cliente» per farlo assegnare dal sistema (il campo mostra il prossimo numero), oppure ne scrive uno.
3. Scrive «Cognome / Ragione sociale», «Nome», il codice fiscale o la partita IVA, almeno un telefono o un cellulare, l'email.
4. Per l'indirizzo può scrivere in «Cerca indirizzo» (per esempio «Via Roma 1, Collegno») e scegliere un suggerimento, oppure compilare a mano tipo di via, nome della via e numero civico (o «Senza numero civico (SNC)»).
5. Sceglie il comune dall'elenco: provincia e codice del comune si compilano da soli. Scrive il CAP.
6. Se serve, accende «Socio» (con la cooperativa attiva, o senza rete, l'interruttore è spento: R25, R32), «Commerciante di olive» o «Operatore dell'olio» (R33), e preme «Salva cliente».
7. Riaprendo il cliente compaiono anche le schede «Contabilità», «Conformità», «Conto deposito», «Fattura elettronica» e il riquadro «Avvisi al cliente». Se un dato è sbagliato o manca, compare «Da correggere» con l'elenco, per esempio «codice fiscale non valido, indirizzo»; se mancano solo i contatti, compare «Da completare», per esempio «cellulare, email» (R23).

**Al volo dalla pesata**
1. Nella pagina «Pesate» si apre «Associa cliente» e si sceglie «Nuovo cliente rapido».
2. Si scrivono nome e cognome e si preme «Crea e associa».
3. Il cliente nasce con il solo nome e cognome; l'ufficio lo completa dopo, dalla pagina «Clienti».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Cliente straniero | Si sceglie il «Paese»: codice fiscale e partita IVA diventano liberi (solo lettere e cifre, al massimo 20), città e provincia si scrivono a mano. |
| V2 | Ditta o società con partita IVA | Il nome non è obbligatorio: in «Cognome / Ragione sociale» si scrive la ragione sociale. |
| V3 | Correzione veloce di un campo | Su un computer con il mouse si correggono direttamente nell'elenco cognome, nome, codice fiscale, partita IVA, via, civico, CAP, telefono, cellulare ed email. Per una ditta la colonna «Cognome / Ragione sociale» mostra la ragione sociale e la ordina con quella, ma non si corregge nell'elenco: si cambia nella scheda, che si apre con la ragione sociale già scritta anche per una ditta salvata solo con quella. Su tablet e telefono si apre sempre la scheda. |
| V4 | Ufficio senza rete | Il cliente si salva sul dispositivo e si invia al ritorno della rete; il numero arriva dopo (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V5 | Due persone modificano lo stesso cliente | Le modifiche a campi diversi si uniscono; sullo stesso campo si sceglie quale tenere (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V6 | Cliente inserito per errore | Si elimina con «Elimina», solo con la rete (senza rete l'azione è spenta e dice «Non disponibile offline») e solo se non ha niente collegato (vedi [UC-CLI-02](UC-CLI-02-unire-clienti.md)). |
| V7 | L'installazione ha spento la ricerca degli indirizzi | Alla prima ricerca «Cerca indirizzo» sparisce, senza messaggio: l'indirizzo si scrive nei suoi campi e il testo scritto non esce dal frantoio (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md) R22). |
| V8 | Il servizio degli indirizzi non risponde | Sotto «Cerca indirizzo» compare «Il servizio degli indirizzi non risponde: scrivi l'indirizzo a mano.» (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md) R22). |
| V9 | Lo stesso cliente è registrato due volte | Un amministratore unisce il doppione al cliente da tenere con «Unisci un doppione…» (vedi [UC-CLI-02](UC-CLI-02-unire-clienti.md)). |
| V10 | Sul server si è fermato il servizio interno che conta le ricerche degli indirizzi | «Cerca indirizzo» non manda nulla al servizio esterno: sotto il campo compare «Il servizio degli indirizzi non è disponibile ora: scrivi l'indirizzo a mano.», e alla modifica successiva dell'indirizzo la ricerca riprova (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md) R29). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Creano, modificano ed eliminano i clienti l'ufficio, gli amministratori e il titolare. | Permesso |
| R2 | Tablet della molitura e mulettista vedono dei clienti solo numero, nome, comune e provincia, e non li modificano (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md) R12). Il visualizzatore non li vede. | Permesso · cambiata il 29/12/2026 |
| R3 | Il mulettista può creare un cliente solo al volo dalla pesata, e solo con nome e cognome: quello che scrive in più viene ignorato. | Permesso |
| R4 | Anche l'ufficio, creando un cliente al volo dalla pesata, scrive solo nome e cognome, senza indirizzo. | Calcolo |
| R5 | Il «Numero cliente» è unico: un numero già usato viene rifiutato con «Numero cliente già usato da un altro cliente: scegline un altro.». Ammette lettere, cifre, «.», «-» e «_», al massimo 32 caratteri. | Blocco · cambiata il 01/01/2027 |
| R6 | Se il numero resta vuoto, il sistema assegna il numero più alto già presente più 1. Per «più alto» conta la prima sequenza di cifre di ogni numero cliente, anche dentro un numero scritto a mano. | Calcolo |
| R7 | Un numero non si riusa: dopo l'eliminazione di un cliente la numerazione non torna indietro. | Automatico |
| R8 | Per una persona servono nome e cognome: senza, il salvataggio è rifiutato. La scheda segna il campo («Obbligatorio per le persone fisiche (non necessario con P.IVA)»); una correzione veloce nell'elenco riceve «Per le persone fisiche servono nome e cognome.». | Blocco · cambiata il 29/12/2026 |
| R9 | Chi ha una partita IVA, o un codice fiscale di 11 cifre, è trattato come ditta: serve la ragione sociale («Ragione sociale richiesta per le società.») e il nome non è obbligatorio. | Blocco |
| R10 | Anche un agricoltore persona fisica con partita IVA viene registrato come ditta: il suo nome compare come «Ragione sociale». | Calcolo |
| R11 | Per un cliente italiano il codice fiscale deve avere 16 lettere o cifre (persona) oppure 11 cifre (ditta); la partita IVA 11 cifre. Spazi e minuscole si sistemano da soli. | Blocco |
| R12 | Un codice fiscale o una partita IVA con il carattere di controllo sbagliato **si salvano lo stesso**: il cliente finisce tra quelli «Da correggere». Lo stesso per un codice fiscale di 16 caratteri che non ha la forma di un codice fiscale: per esempio una cifra tra le lettere del cognome, o al posto del mese una lettera che non indica nessun mese. Il controllo è lo stesso dell'import dei clienti (vedi [UC-CLI-03](UC-CLI-03-importare-clienti.md) R10). | Avviso · cambiata il 29/12/2026 |
| R13 | Il codice fiscale con lettere al posto di alcuni numeri (omocodia) è accettato e controllato come gli altri. | Calcolo |
| R14 | Se nome, cognome o data di nascita non corrispondono al codice fiscale, il cliente finisce tra quelli «Da correggere». Il comune di nascita non si controlla. | Avviso |
| R15 | Il sistema non controlla se un altro cliente ha già lo stesso codice fiscale o la stessa partita IVA: non avvisa e non blocca. | Avviso |
| R16 | Nella scheda è obbligatorio almeno uno tra codice fiscale e partita IVA, e almeno uno tra telefono e cellulare. Il cliente creato al volo dalla pesata non ha né l'uno né l'altro. | Blocco |
| R17 | Un telefono deve avere da 8 a 15 cifre; l'email deve avere una forma valida; la data di nascita non può essere futura né prima del 1900; il CAP italiano ha 5 cifre. | Blocco |
| R18 | Nella scheda l'indirizzo è obbligatorio: nome della via e numero civico, oppure «Senza numero civico (SNC)». Il cliente creato al volo ne è senza. | Blocco |
| R19 | Scegliendo il comune dall'elenco ufficiale ISTAT (circa 7.900 comuni) si compilano da soli provincia e codice del comune. Il CAP non si compila da solo, tranne quando si sceglie un suggerimento di «Cerca indirizzo». | Calcolo |
| R20 | Il nome completo di una persona si forma da nome, secondo nome e cognome, per esempio «Mario Carlo Rossi». | Calcolo |
| R21 | Un cliente è «Da correggere» quando manca o è sbagliato almeno uno di questi: codice fiscale o partita IVA, indirizzo, nome, cognome, ragione sociale; quando cellulare, email o telefono fisso sono scritti sbagliati (se mancano, non contano qui); oppure il codice fiscale non corrisponde alla persona. | Calcolo · cambiata il 29/12/2026 |
| R22 | Un cliente a cui mancano solo l'email o il cellulare non è «Da correggere»: la sua scheda mostra «Da completare» con i contatti che mancano. Il filtro «Da correggere» non lo trova; lo trovano «Senza cellulare» e «Senza email». | Calcolo · cambiata il 29/12/2026 |
| R23 | L'elenco permette di filtrare «Senza CF/P.IVA», «Senza cellulare», «Senza email», «Da correggere». Che cosa c'è da fare nel singolo cliente lo dice la sua scheda: «Da correggere» con le voci di R21 (per esempio «codice fiscale non valido», «indirizzo») e «Da completare» con quelle di R22 («cellulare», «email»). L'elenco non lo dice. | Avviso · cambiata il 29/12/2026 |
| R24 | Con la cooperativa spenta, l'interruttore «Socio» lo accende o lo spegne l'ufficio nella scheda. Le pesate con il prezzo messo dal sistema prendono il prezzo da socio del listino quando si assegna loro il cliente e quando si validano; un prezzo scritto a mano resta (vedi [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md) R14). | Calcolo · cambiata il 29/12/2026 |
| R25 | Con la cooperativa attiva, «Socio» lo accendono e lo spengono solo l'ammissione e l'uscita nel libro soci. Nella scheda l'interruttore è spento con «Con la cooperativa attiva lo stato di socio si cambia dal libro soci.», e il sistema rifiuta con lo stesso messaggio un cambio che arriva da altre strade (per esempio un'operazione fatta senza rete). Il prezzo da socio segue il libro soci del giorno della pesata. | Blocco · cambiata il 29/12/2026 |
| R26 | «Commerciante di olive» lo vedono e lo cambiano solo ufficio, amministratori e titolare: per le sue consegne serve l'ora del primo acquisto (vedi [UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)). | Permesso |
| R27 | Il CUAA si scrive nella scheda «Conformità», da 11 a 16 lettere o cifre. Vuoto vuol dire: codice fiscale, oppure partita IVA (vedi [UC-OLI-04](../olio/UC-OLI-04-autoconsumo-fascicolo.md)). | Calcolo |
| R28 | Consenso agli avvisi, opposizione ai riepiloghi di pagamento e codice SIAN del cliente non si cambiano con «Salva cliente», ma con i loro pulsanti (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md)). | Permesso |
| R29 | Subito dopo il salvataggio si può annullare la creazione di un cliente (il cliente viene eliminato) o una modifica. L'eliminazione invece non si annulla. | Permesso |
| R30 | Un cliente con pesate, partite o documenti collegati non si può eliminare. Il rifiuto dice che cosa lo tiene, per esempio «Il cliente ha registrazioni collegate e non si può eliminare: partite, pesate.». | Blocco · cambiata il 29/12/2026 |
| R31 | Creazione, modifica ed eliminazione restano nel «Registro attività» con chi le ha fatte; della modifica restano i nomi dei campi cambiati, mai i valori. | Registro |
| R32 | Senza rete l'interruttore «Socio» è spento, con «Si cambia con la rete: con la cooperativa attiva lo decide il libro soci.», anche con la cooperativa spenta: il sistema sa se la cooperativa è attiva solo con la rete. | Blocco |
| R33 | «Operatore dell'olio» («Può comprare olio sfuso anche senza codice SIAN.») lo vedono e lo cambiano solo ufficio, amministratori e titolare, accanto a «Commerciante di olive»: a un acquirente segnato così, la vendita di olio sfuso non chiede la conferma per il codice SIAN mancante (vedi [UC-PRP-04](../conto-proprio/UC-PRP-04-vendere-olio-sfuso.md) R29). | Permesso |
| R34 | Mentre un cliente nuovo o una modifica si stanno salvando, «Annulla ultima azione» non offre più l'operazione di prima: l'annullamento del nuovo salvataggio («Elimina il cliente …» o «Ripristina il cliente …») compare con la risposta. Se il salvataggio non riesce, o resta in attesa senza rete, torna quello di prima. | Automatico |
| R35 | Un cliente già salvato non resta mai senza numero. Se nella scheda si svuota il «Numero cliente», il salvataggio tiene il numero di prima; un numero vuoto che arrivi per un'altra strada è rifiutato con «Il numero cliente non può restare vuoto.». | Blocco |

## Esempio
Numerazione automatica (R6). In anagrafica ci sono i clienti da 1 a 250, più uno a cui l'ufficio ha dato a mano il numero «C-2026-7».

| Numeri presenti | Numero «più alto» considerato | Prossimo numero automatico |
|---|---|---|
| 1 … 250 | 250 | 251 |
| 1 … 250 e «C-2026-7» | 2026 (la prima sequenza di cifre di «C-2026-7») | 2027 |

Da quel momento i numeri automatici ripartono da 2027 e non tornano più a 251.

## Che cosa resta registrato
- La scheda del cliente con la data di creazione («Creato il»).
- Nel «Registro attività»: chi ha creato, modificato (con i nomi dei campi) o eliminato il cliente; dell'eliminazione resta solo il numero cliente.

## Casi d'uso collegati
- [UC-CLI-02 · Unire due clienti doppi](UC-CLI-02-unire-clienti.md): l'unione dei doppioni e l'eliminazione.
- [UC-CLI-03 · Importare i clienti dal gestionale precedente](UC-CLI-03-importare-clienti.md): i clienti di partenza.
- [UC-CLI-04 · Consensi e dati personali del cliente](UC-CLI-04-consensi-privacy.md): consensi, chi vede che cosa.
- [UC-CON-01 · Registrare la pesata delle olive](../conferimento/UC-CON-01-registrare-pesata.md): il cliente della pesata e il prezzo da socio.
- [UC-COO-01 · Libro soci e quote](../cooperativa/UC-COO-01-libro-soci.md): i soci della cooperativa.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): codice destinatario, PEC e regime fiscale del cliente.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Volete che il sistema avvisi, o blocchi, quando si crea un cliente con un codice fiscale o una partita IVA già presenti? | Ufficio, Titolare | Oggi non controlla (R15): i doppioni nascono facilmente, soprattutto dalla creazione al volo (R4). |
| D2 | Il programma ora fa così: un cliente a cui mancano soltanto email o cellulare non è più «Da correggere», e la scheda lo mostra in «Da completare» (R22, R23). Va bene? Basta vedere i motivi nella scheda, o servono anche nell'elenco? | Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 37 del piano di ripresa): il titolare può cambiarla. Prima bastava l'email mancante per finire tra i «Da correggere», e l'elenco conteneva quasi tutti i clienti. |
| D3 | Il programma ora fa così: con la cooperativa attiva «Socio» si cambia solo dal libro soci e il sistema rifiuta il cambio dalla scheda (R25); con la cooperativa spenta lo cambia l'ufficio (R24). Va bene? | Titolare | «Socio» decide il prezzo. Prima, con la cooperativa attiva, scheda e libro soci potevano dire cose diverse. |
| D4 | Usate numeri cliente con lettere (per esempio «C0001»), o solo numeri? Il codice che il mulettista indica sul muletto è sempre il numero cliente? | Ufficio, Mulettista | Un numero scritto a mano con cifre alte fa saltare la numerazione automatica (R6); il muletto riconosce il cliente dal numero. |
| D5 | Un agricoltore con partita IVA va registrato come persona (nome e cognome) o come ditta? | Ufficio, Titolare | Oggi diventa sempre ditta (R10). |
| D6 | A cosa servono oggi «Conferitore» (S, N, Y) e «Badge»? | Ufficio | Sono campi del gestionale precedente: il sistema li conserva ma non li usa. |
| D7 | CAP, comune e provincia devono diventare obbligatori nella scheda? | Ufficio, Amministrazione | Oggi non lo sono (R17-R19), ma senza di loro la fattura elettronica del cliente non si emette. |

<!-- tecnico -->
## Riferimenti tecnici
- Modello: `Customer` in `apps/backend/oilmill/models.py` (`VersionedModel`; `customer_number` unico; `tax_code` e `vat_number` senza unicità né validatori; `conferitore`, `badge`, `customer_type`, `customer_flag` ereditati dal gestionale precedente; `extra` JSON con i dati legacy).
- Validazione: `CustomerSerializer` in `serializers.py` (`to_internal_value` normalizza; `validate_customer_number`; `_validate_fiscal_ids` solo formato, `PERSON_TAX_CODE_RE` (16 lettere o cifre), `NUMERIC_TAX_CODE_RE`, `VAT_NUMBER_RE`; `validate` con `quick_create`, `customer_type` automatico = 2 con P.IVA o CF numerico, `full_name` ricomposto per le persone; messaggi brevi senza il nome del campo, commit 73c01c30; `STAFF_ONLY` per codice SIAN, campi FatturaPA, `is_olive_trader`, `vat_regime`; `OPERATIONAL_FIELDS` per tablet e mulettista, commit d22339b). `read_only_fields` non contiene `is_member`: lo protegge il servizio (sotto).
- Servizio: `services/customers.py` (`create`, `update` con `select_for_update` e `check_version` 412 `version_mismatch`, `delete`, `merge`; audit `customer.created/updated/deleted/merged`; `_refuse_membership_change`: con `cooperative_mode=on` un `is_member` diverso dal valore attuale è 409 `member_book_managed` con `field: is_member`, lo stesso valore passa, commit c15f6fa). Vista: `CustomerViewSet` in `views/customers.py` (solo `roles_required(*STAFF, read=(TABLET, FORKLIFT))`, i controlli dentro i metodi tolti in b6e8b53; per tablet e mulettista `OPERATOR_FILTERS`, `OPERATOR_SEARCH`, `OPERATOR_ORDERING` e nessun risultato con filtri su dati personali o qualità; `GET /customers/next-number/`; filtri `quick_filter`, `needs_correction`, `correction_code`; niente PUT, commit 75dbf8b4). Eliminazione: 400 `customer_in_use` con `related` (nomi delle relazioni, `services/customers.references`, commit c460baf; X9); UI `customerErrors.customerErrorText` con `customers.relations.*` (6e25a69a), che sceglie il testo dal `code`, non dallo status. Numero già usato (R5): `customer_number` `unique=True` in `models.py`, quindi il `UniqueValidator` di DRF risponde 400 con il testo di Django sul campo, senza `code` (X7).
- Numerazione: `services/numbering.py` (`next_customer_number`, `peek_customer_number`, `_customer_floor` con la prima sequenza di cifre e `legacy_id`, `MAX_SEQUENCE_NUMBER=10**15`).
- Qualità: `customer_quality.py` (`is_valid_tax_code` con omocodia e, dal commit d3b24fab, la forma della persona `_PERSON_CODE`, con il mese in `ABCDEHLMPRST` e l'omocodia solo sulle cifre, uguale a `legacy_customers.PERSON_CODE_PATTERN` dell'import, con la stessa tabella di casi nei test dei due lati, `TAX_CODE_CASES`; `tax_code_matches_person` senza comune di nascita, `is_valid_vat_number`, `customer_quality_issues`: `missing_fiscal`, `missing_address`, `invalid_tax_code`, `invalid_vat_number`, `missing_mobile`, `invalid_mobile`, `missing_email`, `invalid_email`, `missing_company_name`, `missing_first_name`, `missing_last_name`, `name_surname_mismatch`, `invalid_phone`). Dal commit ebc525d `data_quality` = `{needs_correction, issues: [{code, severity}]}`, con `WARNINGS` = `missing_email`, `missing_mobile` (`severity: warning`, non contano per `needs_correction` né per `?needs_correction=true`; `?correction_code=` trova ogni codice); `FIELDS` carica i campi letti dai filtri (a454865). UI `pages/customers/customerQuality.qualityIssues` (codici o oggetti, f097efb0) e i riquadri `customer-form-quality-corrections` / `-warnings` (`customers.quality.corrections_title` «Da correggere», `warnings_title` «Da completare»).
- Creazione al volo: `WeighingViewSet.assign_customer` in `views/weighings.py` (`create_customer`, ridotto a nomi e `quick_create` per i non STAFF); UI `pages/weighings/AssignCustomerModal.jsx` (sempre solo nomi).
- Socio: `services/cooperative.py` scrive `is_member` all'ammissione e all'uscita; il form lo invia ancora (`customerValidation.buildPayload`), ma con la cooperativa attiva (`GET /cooperative/overview/`, `enabled`) l'interruttore è spento con `customers.form.is_member_book` e il 409 va sotto il campo (`FIELD_CODES`, commit f03cf065); nell'outbox `member_book_managed` è un rifiuto, non un conflitto (2f120f35); senza rete lo `Switch` è spento con `customers.form.is_member_offline` (R32, commit 53da6218). Operatore dell'olio (R33, commit 40c599ee): `Customer.is_oil_operator` (`STAFF_ONLY`), `Checkbox` in `CustomerForm.jsx` con `staffFlagShown('is_oil_operator')`, `buildPayload` lo invia; E2E in `customers-edit.spec.js`. Prezzo: `services/pricing.py` (`item.price_member`); dal commit dd708f7d un prezzo `price_source=auto` si ricalcola all'assegnazione del cliente e alla validazione, e con la cooperativa attiva conta il socio attivo nel libro soci il giorno della pesata.
- Indirizzi: `views/reference.py` (`address_suggestions` su Nominatim con timeout 3 s, dal commit 09a3817c solo `roles_required(*STAFF)`, come la scheda che lo usa (403 per visualizzatore, tablet e mulettista), una richiesta al secondo per l'installazione con 429 `address_lookup_busy`, 502 `address_lookup_failed` se il servizio non risponde, commit eecea753; il form aspetta 1 s dall'ultimo tasto e riprova una volta dopo `Retry-After`, a12cc3de; con `OILMILL_ADDRESS_LOOKUP_ENABLED` spento 404 `address_lookup_disabled`, commit 9c52ba98, e `CustomerForm.jsx` toglie il campo, d349d0b6; con Redis giù 503 `address_lookup_unavailable` senza chiamare Nominatim, commit 09a09b95 (V10), che dal commit 1aae02d5 il form tratta come `address_lookup_failed` (`ADDRESS_LOOKUP_DOWN` in `CustomerForm.jsx`, testo `customers.errors.address_lookup_unavailable` in italiano e in inglese); dal commit 20878074 un 502 o 503 in JSON non fa più segnare il server come irraggiungibile (`offline/network.reportResponse`); `ISTATCommuneListView` su `data/comuni_italiani.json`, 7.904 comuni); `address_lookup._city_fallback`. CUAA: `services/compliance.py` (`normalize_cuaa`, `effective_cuaa`, 11-16 caratteri).
- UI: `pages/CustomersPage.jsx` (filtri di qualità, modifica in cella solo desktop con mouse, eliminazione solo online e senza undo; dal commit f34be367, #148, senza rete l'azione «Elimina» ha `disabledReason` `offline.online_only.reason`, che `ui/DataTable/RowActions.jsx` mostra sotto il nome nel menu ⋯ e nel tooltip dell'icona, V6), `pages/customers/useCustomerSave.js` (creazione e modifica con `undoStore`, `customers.undo_create` e `customers.undo_edit`; dal commit 5591d049 dentro `withUndo`, R34), `pages/customers/CustomerForm.jsx` (anche «Unisci un doppione…», vedi UC-CLI-02), `customerValidation.js` (regole più severe del server: almeno un dato fiscale, almeno un telefono, via e civico, CAP, data di nascita), `pages/TabletCustomersViewPage.jsx` (senza colonne di contatti e dati fiscali, commit 8532b502). Dal commit 22f071c9 le due pagine segnano la riga del cliente di una notifica con `highlightId` della `DataTable`, anche quando sta in un'altra pagina dell'elenco. «Conferitore» Y si legge «Sì (Y)» (`customers.form.conferitore_y`, commit 40c741c5). Chiavi `customers.*`, `weighings.quick_customer*`.
- Numero vuoto in modifica (R35, commit 3b93862e, #139): `CustomerSerializer.validate_customer_number` rifiuta un valore vuoto quando c'è `self.instance`, 400 sul campo `customer_number` «Il numero cliente non può restare vuoto.» (`code` di validazione `customer_number_required`); test `test_an_edit_never_empties_the_number_of_a_customer`. La scheda non lo manda: `customerValidation.buildPayload` omette un numero vuoto e `customerConflictFields.customerChanges` considera solo i campi presenti (X10).
- Errori nella scheda (commit 4c8d4c74, #165): il fuoco va sul primo campo segnato con `ui/focusFirstInvalid` (`[aria-invalid]`, anche sui riquadri dei dati fiscali e dei telefoni e sull'interruttore «Socio»), al posto dell'elenco dei campi scritto a mano; il «Comune» mostra l'errore del server sul campo `city`.
- Pannello tecnico: `CustomerAdmin` in `admin.py` modifica ogni campo con audit dei nomi dei campi, senza le regole del serializer.
- Test: `apps/backend/oilmill/tests/test_customers_registry.py` (anche socio con la cooperativa, qualità, proiezione ridotta), `test_customer_delete.py`, `test_customer_inline_edit.py`, `test_address_lookup.py`; E2E `tests/e2e/customers.spec.js`, `customers-edit.spec.js`, `offline-customers.spec.js`, `tablet-customers.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` (WP7, WP8); audit `docs/audit/2026-11-stato-progetto.md` (riga «Clienti»).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R24, R25 | `Customer.is_member` è scrivibile dal form (non è in `read_only_fields`), mentre il modello `Member` dice che lo scrive solo `services.cooperative`. Con la cooperativa attiva anagrafica e libro soci possono divergere, e il prezzo da socio segue l'anagrafica. **Risolta in c15f6fa (scheda in f03cf065) il 29/12/2026.** Scarto: `is_member` non è in sola lettura; con la cooperativa attiva il sistema rifiuta un cambio di «Socio» (lo stesso valore passa) e la scheda spegne l'interruttore (R25). Da confermare con D3. | Con `cooperative_mode=on`, `is_member` in sola lettura nel serializer e nel form; da decidere con D3. |
| X2 | R15 | Nessun controllo dei doppioni su codice fiscale e partita IVA, né alla creazione né nella qualità dei dati. La ROADMAP (Fase 2, «dedupe e merge») lo prevedeva. | Avviso (o conferma) su CF/P.IVA già presenti in `services.customers.create` e nel form; vedi [UC-CLI-02](UC-CLI-02-unire-clienti.md). |
| X3 | R22, R23 | `data_quality.issues` arriva al browser ma non è mai mostrato: la UI usa solo `needs_correction`. `missing_email` e `missing_mobile` bastano a renderlo vero, e l'import non porta mai l'email ([UC-CLI-03](UC-CLI-03-importare-clienti.md) R12): tutti i clienti importati risultano «Da correggere». **In parte risolta in 8b0ddec7 il 29/12/2026**: la scheda mostra i motivi (`customers.quality.issues.*`, `CustomerForm.jsx`), e l'import porta l'email se c'è (51a497f). Restano l'elenco senza motivi e `missing_email`/`missing_mobile` dentro «Da correggere»: D2. **Risolta in ebc525d e a454865 (scheda in f097efb0) il 29/12/2026**, come nella proposta: email e cellulare mancanti sono «Da completare», non «Da correggere» (R22, R23). L'elenco resta senza motivi: D2. | Mostrare i motivi nella riga o nella scheda; separare «incompleto» (contatti) da «da correggere» (dati fiscali e nomi); da decidere con D2. |
| X4 | R6 | `_customer_floor` prende la prima sequenza di cifre di ogni numero, anche di numeri scritti a mano con anni o codici: la numerazione automatica può saltare in avanti per sempre. | Contare solo i numeri interamente numerici, o un avviso nel form quando il numero scritto supera il prossimo automatico; da decidere con D4. |
| X5 | R10 | `validate` imposta `customer_type=2` per ogni P.IVA, anche con nome e cognome: `einvoicing.parties.is_company` (che distingue P.IVA con nome e cognome) usa allora la «Denominazione», e la qualità non controlla più il codice fiscale contro il nome. | Un tipo «persona con partita IVA» o una scelta esplicita nel form; da decidere con D5. |
| X6 | R16-R18 | Il commento di `customerValidation.js` dice che applica «le stesse regole del backend», ma il server non richiede un dato fiscale, un telefono, il CAP di 5 cifre né il civico con l'indirizzo libero; import, pannello tecnico e creazione al volo salvano clienti che il form rifiuterebbe. | Allineare le regole o correggere il commento; le regole obbligatorie per tutti nel serializer. |
| X7 | R30 | Il messaggio di eliminazione rifiutata usa i nomi inglesi dei modelli («Queue Ticket», «Weighing») e invita a «dissociare» riferimenti che l'ufficio non può togliere (pesate validate). Anche il numero già usato (R5) arriva con il messaggio standard di Django con nomi inglesi. **In parte risolta in c460baf (pagina in 6e25a69a) il 29/12/2026**: il rifiuto dell'eliminazione elenca in italiano le registrazioni che tengono il cliente (R30). Resta il numero già usato: `customer_number` è `unique=True` senza un messaggio proprio. **Ancora aperta il 31/12/2026**: in più, dal commit 40d71018 un valore già usato è 409 con il suo `code` (`username_taken`, `code_taken`, `duplicate_code`), mentre il numero cliente doppio resta un 400 di validazione con il testo di Django e senza `code`. **Decisa il 31/12/2026**: il numero cliente doppio prende un codice e un 409, `customer_number_taken`; correzione in un pacchetto del backend. **Risolta in 37102c35 il 01/01/2027** (R5): il numero già usato dà 409 `customer_number_taken`, con il suo testo in `customers.errors` (`services/customers.py:43`). | Messaggi in italiano con i nomi delle cose del frantoio (pesate, partite, documenti). |
| X8 | R2 | `CustomerViewSet` e `views/weighings.py` dichiarano i ruoli e poi li ricontrollano dentro i metodi (`_require_customer_read`, `_require_customer_manage`), contro la regola di `CLAUDE.md`. **Risolta in b6e8b53 (clienti, con la caratterizzazione bb52a1e) e 497ed93 (pesate) il 29/12/2026**: restano solo `permission_classes`; in `views/weighings.py` restano i controlli sui campi (prezzo del mulettista, creazione al volo ridotta), non sull'accesso. Dal commit 9a74fd41 anche il rifiuto del prezzo del mulettista è una classe di `permissions.py` (`ForkliftSetsNoPrices`): in `views/weighings.py` resta la creazione al volo ridotta. | Solo `permission_classes`. |
| X9 | R30 | Trovata nell'aggiornamento del 31/12/2026. Il rifiuto dell'eliminazione è 400 `customer_in_use` (`services/customers.py:96`), mentre dal commit 40d71018 un conflitto con righe già salvate è 409, come per gli account (`user_in_use` e `user_has_regulatory_history`) e per l'unione dei clienti (`merge_blocked`). La pagina non ne risente, perché sceglie il testo dal `code`. **Decisa il 31/12/2026**: `customer_in_use` passa a 409; correzione in un pacchetto del backend. **Risolta in 37102c35 il 01/01/2027**: 409 `customer_in_use` (`services/customers.py:114`). | 409 `customer_in_use`, con un test sullo status. |
| X10 | R35 | Trovata nell'aggiornamento del 02/01/2027. In modifica il «Numero cliente» ha l'aiuto «Vuoto = assegnato automaticamente» (`customers.quality.auto_number_hint`, `CustomerForm.jsx`, che lo mostra anche in modifica), ma svuotandolo il numero resta quello di prima: la scheda non manda il campo vuoto (`buildPayload`) e il salvataggio riesce senza dirlo. Il rifiuto del server di 3b93862e quindi non arriva mai dalla scheda. | In modifica un aiuto che dica che il numero resta, oppure mandare il campo vuoto perché il rifiuto compaia sotto il campo. |

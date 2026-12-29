---
id: UC-CLI-01
titolo: Registrare un cliente
area: Clienti
attori: [Ufficio, Mulettista]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
---

# UC-CLI-01 · Registrare un cliente

## In breve
Ogni pesata, partita, credito e documento è di un cliente. L'anagrafica raccoglie i suoi dati: nome o ragione sociale, codice fiscale e partita IVA, contatti, indirizzo, se è socio.

Il cliente si registra in due modi: dalla pagina «Clienti» con la scheda completa, oppure **al volo** mentre si assegna una pesata, con il solo nome e cognome. Un cliente incompleto si salva lo stesso e finisce tra quelli «Da correggere».

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): crea e corregge i clienti dalla pagina «Clienti», di solito al primo conferimento.
- **Mulettista** e **Ufficio**: creano un cliente al volo dalla pagina «Pesate», quando il cliente non è ancora in anagrafica.
- **Tablet della molitura** e **Mulettista**: cercano i clienti nella «Vista tablet», senza modificarli.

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
6. Se serve, accende «Socio» o «Commerciante di olive», e preme «Salva cliente».
7. Riaprendo il cliente compaiono anche le schede «Contabilità», «Conformità», «Conto deposito», «Fattura elettronica» e il riquadro «Avvisi al cliente». Se alla scheda manca qualcosa, compare anche «Da completare o correggere» con l'elenco, per esempio «cellulare, email» (R23).

**Al volo dalla pesata**
1. Nella pagina «Pesate» si apre «Associa cliente» e si sceglie «Nuovo cliente rapido».
2. Si scrivono nome e cognome e si preme «Crea e associa».
3. Il cliente nasce con il solo nome e cognome; l'ufficio lo completa dopo, dalla pagina «Clienti».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Cliente straniero | Si sceglie il «Paese»: codice fiscale e partita IVA diventano liberi (solo lettere e cifre, al massimo 20), città e provincia si scrivono a mano. |
| V2 | Ditta o società con partita IVA | Il nome non è obbligatorio: in «Cognome / Ragione sociale» si scrive la ragione sociale. |
| V3 | Correzione veloce di un campo | Su un computer con il mouse si correggono direttamente nell'elenco cognome, nome, codice fiscale, partita IVA, via, civico, CAP, telefono, cellulare ed email. Su tablet e telefono si apre sempre la scheda. |
| V4 | Ufficio senza rete | Il cliente si salva sul dispositivo e si invia al ritorno della rete; il numero arriva dopo (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V5 | Due persone modificano lo stesso cliente | Le modifiche a campi diversi si uniscono; sullo stesso campo si sceglie quale tenere (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md)). |
| V6 | Cliente inserito per errore | Si elimina con «Elimina», solo con la rete e solo se non ha niente collegato (vedi [UC-CLI-02](UC-CLI-02-unire-clienti.md)). |
| V7 | L'installazione ha spento la ricerca degli indirizzi | Alla prima ricerca «Cerca indirizzo» sparisce, senza messaggio: l'indirizzo si scrive nei suoi campi e il testo scritto non esce dal frantoio (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md) R22). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Creano, modificano ed eliminano i clienti l'ufficio, gli amministratori e il titolare. | Permesso |
| R2 | Tablet della molitura e mulettista vedono i clienti ma non li modificano. Il visualizzatore non li vede. | Permesso |
| R3 | Il mulettista può creare un cliente solo al volo dalla pesata, e solo con nome e cognome: quello che scrive in più viene ignorato. | Permesso |
| R4 | Anche l'ufficio, creando un cliente al volo dalla pesata, scrive solo nome e cognome, senza indirizzo. | Calcolo |
| R5 | Il «Numero cliente» è unico: un numero già usato viene rifiutato. Ammette lettere, cifre, «.», «-» e «_», al massimo 32 caratteri. | Blocco |
| R6 | Se il numero resta vuoto, il sistema assegna il numero più alto già presente più 1. Per «più alto» conta la prima sequenza di cifre di ogni numero cliente, anche dentro un numero scritto a mano. | Calcolo |
| R7 | Un numero non si riusa: dopo l'eliminazione di un cliente la numerazione non torna indietro. | Automatico |
| R8 | Per una persona servono nome e cognome: senza, il salvataggio è rifiutato («Per le persone fisiche sono obbligatori…»). | Blocco |
| R9 | Chi ha una partita IVA, o un codice fiscale di 11 cifre, è trattato come ditta: serve la ragione sociale («Ragione sociale richiesta per le società.») e il nome non è obbligatorio. | Blocco |
| R10 | Anche un agricoltore persona fisica con partita IVA viene registrato come ditta: il suo nome compare come «Ragione sociale». | Calcolo |
| R11 | Per un cliente italiano il codice fiscale deve avere 16 lettere o cifre (persona) oppure 11 cifre (ditta); la partita IVA 11 cifre. Spazi e minuscole si sistemano da soli. | Blocco |
| R12 | Un codice fiscale o una partita IVA con il carattere di controllo sbagliato **si salvano lo stesso**: il cliente finisce tra quelli «Da correggere». | Avviso |
| R13 | Il codice fiscale con lettere al posto di alcuni numeri (omocodia) è accettato e controllato come gli altri. | Calcolo |
| R14 | Se nome, cognome o data di nascita non corrispondono al codice fiscale, il cliente finisce tra quelli «Da correggere». Il comune di nascita non si controlla. | Avviso |
| R15 | Il sistema non controlla se un altro cliente ha già lo stesso codice fiscale o la stessa partita IVA: non avvisa e non blocca. | Avviso |
| R16 | Nella scheda è obbligatorio almeno uno tra codice fiscale e partita IVA, e almeno uno tra telefono e cellulare. Il cliente creato al volo dalla pesata non ha né l'uno né l'altro. | Blocco |
| R17 | Un telefono deve avere da 8 a 15 cifre; l'email deve avere una forma valida; la data di nascita non può essere futura né prima del 1900; il CAP italiano ha 5 cifre. | Blocco |
| R18 | Nella scheda l'indirizzo è obbligatorio: nome della via e numero civico, oppure «Senza numero civico (SNC)». Il cliente creato al volo ne è senza. | Blocco |
| R19 | Scegliendo il comune dall'elenco ufficiale ISTAT (circa 7.900 comuni) si compilano da soli provincia e codice del comune. Il CAP non si compila da solo, tranne quando si sceglie un suggerimento di «Cerca indirizzo». | Calcolo |
| R20 | Il nome completo di una persona si forma da nome, secondo nome e cognome, per esempio «Mario Carlo Rossi». | Calcolo |
| R21 | Un cliente è «Da correggere» quando manca o è sbagliato almeno uno di questi: codice fiscale o partita IVA, indirizzo, cellulare, email, nome, cognome, ragione sociale; quando il telefono fisso è scritto sbagliato (se manca non conta); oppure il codice fiscale non corrisponde alla persona. | Calcolo |
| R22 | Basta che manchi l'email o il cellulare perché un cliente sia «Da correggere». | Calcolo |
| R23 | L'elenco permette di filtrare «Senza CF/P.IVA», «Senza cellulare», «Senza email», «Da correggere». Che cosa c'è da correggere nel singolo cliente lo dice la sua scheda: «Da completare o correggere», con le voci di R21 (per esempio «codice fiscale non valido», «indirizzo», «email»). L'elenco non lo dice. | Avviso · cambiata il 29/12/2026 |
| R24 | L'interruttore «Socio» lo accende o lo spegne l'ufficio nella scheda. Da quel momento le pesate nuove prendono il prezzo da socio del listino (vedi [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md) R14). | Calcolo |
| R25 | Con la cooperativa attiva, l'ammissione e l'uscita nel libro soci accendono e spengono «Socio» da sole; l'ufficio però può ancora cambiarlo a mano nella scheda. | Automatico |
| R26 | «Commerciante di olive» lo vedono e lo cambiano solo ufficio, amministratori e titolare: per le sue consegne serve l'ora del primo acquisto (vedi [UC-PRP-01](../conto-proprio/UC-PRP-01-acquistare-olive.md)). | Permesso |
| R27 | Il CUAA si scrive nella scheda «Conformità», da 11 a 16 lettere o cifre. Vuoto vuol dire: codice fiscale, oppure partita IVA (vedi [UC-OLI-04](../olio/UC-OLI-04-autoconsumo-fascicolo.md)). | Calcolo |
| R28 | Consenso agli avvisi, opposizione ai riepiloghi di pagamento e codice SIAN del cliente non si cambiano con «Salva cliente», ma con i loro pulsanti (vedi [UC-CLI-04](UC-CLI-04-consensi-privacy.md)). | Permesso |
| R29 | Subito dopo il salvataggio si può annullare la creazione di un cliente (il cliente viene eliminato) o una modifica. L'eliminazione invece non si annulla. | Permesso |
| R30 | Un cliente con pesate, partite o documenti collegati non si può eliminare. | Blocco |
| R31 | Creazione, modifica ed eliminazione restano nel «Registro attività» con chi le ha fatte; della modifica restano i nomi dei campi cambiati, mai i valori. | Registro |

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
- [UC-CLI-02 · Unire due clienti doppi](UC-CLI-02-unire-clienti.md): i doppioni e l'eliminazione.
- [UC-CLI-03 · Importare i clienti dal gestionale precedente](UC-CLI-03-importare-clienti.md): i clienti di partenza.
- [UC-CLI-04 · Consensi e dati personali del cliente](UC-CLI-04-consensi-privacy.md): consensi, chi vede che cosa.
- [UC-CON-01 · Registrare la pesata delle olive](../conferimento/UC-CON-01-registrare-pesata.md): il cliente della pesata e il prezzo da socio.
- [UC-COO-01 · Libro soci e quote](../cooperativa/UC-COO-01-libro-soci.md): i soci della cooperativa.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): codice destinatario, PEC e regime fiscale del cliente.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Volete che il sistema avvisi, o blocchi, quando si crea un cliente con un codice fiscale o una partita IVA già presenti? | Ufficio, Titolare | Oggi non controlla (R15): i doppioni nascono facilmente, soprattutto dalla creazione al volo (R4). |
| D2 | «Da correggere» deve comprendere anche chi non ha email o cellulare? Il programma ora mostra il motivo nella scheda del cliente, non nell'elenco (R23): basta così? | Ufficio | Oggi basta l'email mancante (R22): l'elenco rischia di contenere quasi tutti i clienti. |
| D3 | Chi può accendere «Socio»: l'ufficio nella scheda, o solo il libro soci? | Titolare | «Socio» decide il prezzo (R24); con la cooperativa attiva scheda e libro soci possono dire cose diverse (R25). |
| D4 | Usate numeri cliente con lettere (per esempio «C0001»), o solo numeri? Il codice che il mulettista indica sul muletto è sempre il numero cliente? | Ufficio, Mulettista | Un numero scritto a mano con cifre alte fa saltare la numerazione automatica (R6); il muletto riconosce il cliente dal numero. |
| D5 | Un agricoltore con partita IVA va registrato come persona (nome e cognome) o come ditta? | Ufficio, Titolare | Oggi diventa sempre ditta (R10). |
| D6 | A cosa servono oggi «Conferitore» (S, N, Y) e «Badge»? | Ufficio | Sono campi del gestionale precedente: il sistema li conserva ma non li usa. |
| D7 | CAP, comune e provincia devono diventare obbligatori nella scheda? | Ufficio, Amministrazione | Oggi non lo sono (R17-R19), ma senza di loro la fattura elettronica del cliente non si emette. |

<!-- tecnico -->
## Riferimenti tecnici
- Modello: `Customer` in `apps/backend/oilmill/models.py` (`VersionedModel`; `customer_number` unico; `tax_code` e `vat_number` senza unicità né validatori; `conferitore`, `badge`, `customer_type`, `customer_flag` ereditati dal gestionale precedente; `extra` JSON con i dati legacy).
- Validazione: `CustomerSerializer` in `serializers.py` (`to_internal_value` normalizza; `validate_customer_number`; `_validate_fiscal_ids` solo formato, `PERSON_TAX_CODE_RE`, `NUMERIC_TAX_CODE_RE`, `VAT_NUMBER_RE`; `validate` con `quick_create`, `customer_type` automatico = 2 con P.IVA o CF numerico, `full_name` ricomposto per le persone; `STAFF_ONLY` per codice SIAN, campi FatturaPA, `is_olive_trader`, `vat_regime`). `read_only_fields` non contiene `is_member`.
- Servizio: `services/customers.py` (`create`, `update` con `select_for_update` e `check_version` 412 `version_mismatch`, `delete`; audit `customer.created/updated/deleted`). Vista: `CustomerViewSet` in `views/customers.py` (`roles_required(*STAFF, read=(TABLET, FORKLIFT))` più controlli dentro i metodi; `GET /customers/next-number/`; filtri `quick_filter`, `needs_correction`, `correction_code`). Eliminazione: `ProtectedError` → 400 con i `verbose_name` dei modelli.
- Numerazione: `services/numbering.py` (`next_customer_number`, `peek_customer_number`, `_customer_floor` con la prima sequenza di cifre e `legacy_id`, `MAX_SEQUENCE_NUMBER=10**15`).
- Qualità: `customer_quality.py` (`is_valid_tax_code` con omocodia, `tax_code_matches_person` senza comune di nascita, `is_valid_vat_number`, `customer_quality_issues`: `missing_fiscal`, `missing_address`, `invalid_tax_code`, `invalid_vat_number`, `missing_mobile`, `invalid_mobile`, `missing_email`, `invalid_email`, `missing_company_name`, `missing_first_name`, `missing_last_name`, `name_surname_mismatch`, `invalid_phone`).
- Creazione al volo: `WeighingViewSet.assign_customer` in `views/weighings.py` (`create_customer`, ridotto a nomi e `quick_create` per i non STAFF); UI `pages/weighings/AssignCustomerModal.jsx` (sempre solo nomi).
- Socio: `services/cooperative.py` scrive `is_member` all'ammissione e all'uscita (`Member` dice «only services.cooperative writes it»), ma il form lo scrive anche (`CustomerForm.jsx`, `customerValidation.buildPayload`). Prezzo: `services/pricing.py` (`item.price_member`).
- Indirizzi: `views/reference.py` (`address_suggestions` su Nominatim con timeout 3 s; con `OILMILL_ADDRESS_LOOKUP_ENABLED` spento 404 `address_lookup_disabled`, commit 9c52ba98, e `CustomerForm.jsx` toglie il campo, d349d0b6; `ISTATCommuneListView` su `data/comuni_italiani.json`, 7.904 comuni); `address_lookup._city_fallback`. CUAA: `services/compliance.py` (`normalize_cuaa`, `effective_cuaa`, 11-16 caratteri).
- UI: `pages/CustomersPage.jsx` (filtri di qualità, modifica in cella solo desktop con mouse, eliminazione solo online e senza undo), `pages/customers/CustomerForm.jsx`, `customerValidation.js` (regole più severe del server: almeno un dato fiscale, almeno un telefono, via e civico, CAP, data di nascita), `pages/TabletCustomersViewPage.jsx`. Chiavi `customers.*`, `weighings.quick_customer*`.
- Pannello tecnico: `CustomerAdmin` in `admin.py` modifica ogni campo con audit dei nomi dei campi, senza le regole del serializer.
- Test: `apps/backend/oilmill/tests/test_customers_registry.py`, `test_customer_delete.py`, `test_customer_inline_edit.py`; E2E `tests/e2e/customers.spec.js`, `customers-edit.spec.js`, `offline-customers.spec.js`, `tablet-customers.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` (WP7, WP8); audit `docs/audit/2026-11-stato-progetto.md` (riga «Clienti»).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R24, R25 | `Customer.is_member` è scrivibile dal form (non è in `read_only_fields`), mentre il modello `Member` dice che lo scrive solo `services.cooperative`. Con la cooperativa attiva anagrafica e libro soci possono divergere, e il prezzo da socio segue l'anagrafica. | Con `cooperative_mode=on`, `is_member` in sola lettura nel serializer e nel form; da decidere con D3. |
| X2 | R15 | Nessun controllo dei doppioni su codice fiscale e partita IVA, né alla creazione né nella qualità dei dati. La ROADMAP (Fase 2, «dedupe e merge») lo prevedeva. | Avviso (o conferma) su CF/P.IVA già presenti in `services.customers.create` e nel form; vedi [UC-CLI-02](UC-CLI-02-unire-clienti.md). |
| X3 | R22, R23 | `data_quality.issues` arriva al browser ma non è mai mostrato: la UI usa solo `needs_correction`. `missing_email` e `missing_mobile` bastano a renderlo vero, e l'import non porta mai l'email ([UC-CLI-03](UC-CLI-03-importare-clienti.md) R12): tutti i clienti importati risultano «Da correggere». **In parte risolta in 8b0ddec7 il 29/12/2026**: la scheda mostra i motivi (`customers.quality.issues.*`, `CustomerForm.jsx`), e l'import porta l'email se c'è (51a497f). Restano l'elenco senza motivi e `missing_email`/`missing_mobile` dentro «Da correggere»: D2. | Mostrare i motivi nella riga o nella scheda; separare «incompleto» (contatti) da «da correggere» (dati fiscali e nomi); da decidere con D2. |
| X4 | R6 | `_customer_floor` prende la prima sequenza di cifre di ogni numero, anche di numeri scritti a mano con anni o codici: la numerazione automatica può saltare in avanti per sempre. | Contare solo i numeri interamente numerici, o un avviso nel form quando il numero scritto supera il prossimo automatico; da decidere con D4. |
| X5 | R10 | `validate` imposta `customer_type=2` per ogni P.IVA, anche con nome e cognome: `einvoicing.parties.is_company` (che distingue P.IVA con nome e cognome) usa allora la «Denominazione», e la qualità non controlla più il codice fiscale contro il nome. | Un tipo «persona con partita IVA» o una scelta esplicita nel form; da decidere con D5. |
| X6 | R16-R18 | Il commento di `customerValidation.js` dice che applica «le stesse regole del backend», ma il server non richiede un dato fiscale, un telefono, il CAP di 5 cifre né il civico con l'indirizzo libero; import, pannello tecnico e creazione al volo salvano clienti che il form rifiuterebbe. | Allineare le regole o correggere il commento; le regole obbligatorie per tutti nel serializer. |
| X7 | R30 | Il messaggio di eliminazione rifiutata usa i nomi inglesi dei modelli («Queue Ticket», «Weighing») e invita a «dissociare» riferimenti che l'ufficio non può togliere (pesate validate). Anche il numero già usato (R5) arriva con il messaggio standard di Django con nomi inglesi. | Messaggi in italiano con i nomi delle cose del frantoio (pesate, partite, documenti). |
| X8 | R2 | `CustomerViewSet` e `views/weighings.py` dichiarano i ruoli e poi li ricontrollano dentro i metodi (`_require_customer_read`, `_require_customer_manage`), contro la regola di `CLAUDE.md`. | Solo `permission_classes`. |

---
id: UC-CLI-04
titolo: Consensi e dati personali del cliente
area: Clienti
attori: [Ufficio, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CLI-04 · Consensi e dati personali del cliente

## In breve
Il frantoio conserva dati personali dei clienti: nome, codice fiscale, partita IVA, telefoni, email, indirizzo, data di nascita. Questo caso d'uso descrive i consensi che l'ufficio registra (avvisi via email e SMS, opposizione ai riepiloghi di pagamento), chi vede quali dati, che cosa non compare mai sugli schermi pubblici, e per quanto tempo i dati restano.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): registra il consenso e l'opposizione quando il cliente li dà o li ritira, di solito al primo conferimento.
- **Titolare** o **Amministrazione**: decide se i riepiloghi di pagamento richiedono il consenso.
- Tutti gli altri ruoli vedono i dati secondo le regole qui sotto.

## Prima di iniziare
- Il cliente deve essere già salvato in anagrafica (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md)): consenso e opposizione non si registrano su un cliente nuovo.

## Come si svolge
1. L'ufficio apre il cliente dalla pagina «Clienti».
2. Nel riquadro «Avvisi al cliente» accende o spegne «Avvisi via email» e «Avvisi via SMS», sceglie la «Lingua dei messaggi» (Italiano o Inglese) e preme «Salva consenso».
3. Sotto compare «Aggiornato il …» con la data e l'ora.
4. Se il cliente non vuole ricevere i riepiloghi degli importi dovuti, l'ufficio spunta «Il cliente si oppone ai riepiloghi di pagamento».
5. Se il cliente cambia idea, l'ufficio rifà gli stessi passi.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il cliente chiede quali dati il frantoio ha su di lui | Non c'è una stampa unica: l'ufficio li legge nella scheda del cliente e nelle sue schede (R25). |
| V2 | Il cliente chiede di cancellare i suoi dati | Si può eliminare il cliente solo se non ha niente collegato; altrimenti i dati restano (R23). |
| V3 | Qualcuno con il QR della pesata vuole vedere il nome completo | Deve scrivere la data di nascita completa del cliente (R17). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Consenso via email, consenso via SMS e lingua dei messaggi li registrano ufficio, amministratori e titolare. | Permesso |
| R2 | Il consenso parte spento per ogni cliente, nuovo o già presente, finché l'ufficio non lo registra («Mai registrato»). | Automatico |
| R3 | Senza il consenso su un canale, l'avviso «olio pronto» non parte su quel canale. | Blocco |
| R4 | L'SMS va solo al «Cellulare», mai al «Telefono»; l'email all'«Email» del cliente. | Calcolo |
| R5 | I riepiloghi di pagamento non chiedono il consenso finché «Richiedi il consenso del cliente per i riepiloghi di pagamento» è spento. All'inizio è spento. | Calcolo · configurabile |
| R6 | Con l'opposizione registrata, l'ufficio non può inviare al cliente nessun riepilogo di pagamento, su nessun canale: «Il cliente si è opposto all'invio dei riepiloghi di pagamento.» | Blocco |
| R7 | Un riepilogo chiesto prima dell'opposizione, ma non ancora partito, non parte più. | Automatico |
| R8 | Il riepilogo va solo al recapito del cliente, mai in copia ad altri, con un oggetto neutro: mai la parola «sollecito». | Automatico |
| R9 | Di ogni avviso o riepilogo restano esito, canale e lingua: il testo inviato e il recapito non si conservano. | Registro |
| R10 | Ogni cambio di consenso, lingua o opposizione resta nel «Registro attività» con chi l'ha fatto e quando. | Registro |
| R11 | Ufficio, amministratori e titolare vedono tutta l'anagrafica. | Permesso |
| R12 | Tablet della molitura e mulettista ricevono dei clienti solo numero, nome (con secondo nome e cognome), comune e provincia, anche quando il cliente compare in una pesata o in una partita. Non ricevono codice fiscale, partita IVA, telefoni, email, indirizzo, data di nascita, «Socio», consensi né lo stato «Da correggere». | Permesso · cambiata il 29/12/2026 |
| R13 | La «Vista tablet» non ha colonne di contatti né di dati fiscali, e cerca i clienti per codice, nome o comune («Codice, nome, comune»). Per tablet e mulettista una ricerca per codice fiscale, partita IVA, telefono o email non trova nessuno. | Permesso · cambiata il 29/12/2026 |
| R14 | Tablet e mulettista non ricevono codice SIAN, dati per la fattura elettronica, regime IVA, crediti e importi dovuti, avvisi di conformità. | Permesso |
| R15 | Il visualizzatore non vede nessun dato dei clienti (vedi [UC-ACC-02](../accesso/UC-ACC-02-utenti-ruoli.md) R30). | Permesso |
| R16 | Sul televisore della coda, sulla pagina del QR e nel portale del cliente il cliente compare solo con il numero e le iniziali, per esempio «M*** R***». Mai codice fiscale, partita IVA, telefono, email o indirizzo. | Automatico |
| R17 | Sulla pagina del QR, chi scrive la data di nascita completa del cliente vede il nome completo. Dopo 5 date sbagliate la pagina si blocca per 1 ora; dopo 15 resta bloccata finché l'ufficio non rigenera il link o ristampa la ricevuta. | Blocco |
| R18 | Un cliente senza data di nascita in anagrafica non può essere riconosciuto così: compare «Dati cliente non disponibili.». | Blocco · cambiata il 02/01/2027 |
| R19 | Ogni nome completo mostrato sulla pagina del QR resta nel «Registro attività». | Registro |
| R20 | Gli aggiornamenti in tempo reale tra le postazioni portano solo numero e codice del cliente, mai il nome o altri dati. | Automatico |
| R21 | Nel «Registro attività», di una modifica del cliente restano i nomi dei campi cambiati, mai i valori. | Registro |
| R22 | La ricerca «Cerca indirizzo» manda il testo scritto a un servizio esterno su Internet (OpenStreetMap), un secondo dopo l'ultimo tasto e al massimo una ricerca al secondo per tutto il frantoio; si presenta con il nome del programma, mai con quello del frantoio. Se il servizio non risponde, anche senza Internet, compare «Il servizio degli indirizzi non risponde: scrivi l'indirizzo a mano.». Chi installa può spegnerla: allora il testo non esce dal frantoio e il campo sparisce dalla scheda alla prima ricerca. | Automatico · configurabile · cambiata il 29/12/2026 |
| R23 | Un cliente con pesate, partite o documenti non si può eliminare, e non c'è un modo per cancellare o rendere anonimi i suoi dati personali. | Blocco |
| R24 | L'anagrafica non ha un termine di conservazione: i clienti restano finché qualcuno non li elimina. Le prenotazioni mai diventate partita invece si rendono anonime da sole (vedi [UC-CON-05](../conferimento/UC-CON-05-prenotare-molitura.md)). | Automatico |
| R25 | Non c'è un'esportazione di tutti i dati di un cliente. | Blocco |
| R26 | Del «Registro attività» si cancellano da sole, dopo la «Conservazione degli eventi tecnici» (400 giorni), solo le voci tecniche: tra queste i nomi completi mostrati sulla pagina del QR (R19), le aperture dell'area cliente e le richieste degli avvisi. I cambi di consenso, lingua e opposizione e le modifiche dei clienti non si cancellano mai da sole: solo chi gestisce il server, a mano, può cancellare quelle più vecchie di almeno 10 anni solari interi (vedi [UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md) R45). | Automatico · configurabile · cambiata il 29/12/2026 |
| R27 | Dal pannello tecnico il superuser può cambiare consenso e opposizione senza passare dai riquadri della scheda: la data «Aggiornato il …» non cambia. | Permesso |
| R28 | «Cerca indirizzo» lo usano solo ufficio, amministratori e titolare, che scrivono gli indirizzi nella scheda del cliente. Per tablet, mulettista e visualizzatore il sistema rifiuta la ricerca, e nulla di quello che scrivono va al servizio esterno. | Permesso |
| R29 | Se sul server si ferma il servizio interno che tiene il conto delle ricerche, «Cerca indirizzo» non manda nessuna ricerca al servizio esterno: sotto il campo compare, nella lingua della pagina, «Il servizio degli indirizzi non è disponibile ora: scrivi l'indirizzo a mano.», e alla modifica successiva dell'indirizzo la ricerca riprova. Così il limite di una ricerca al secondo (R22) vale sempre. | Blocco · cambiata il 30/12/2026 |
| R30 | Subito dopo «Salva consenso» o un cambio dell'opposizione si può annullare: «Ripristina il consenso del cliente 123» o «Ripristina l'opposizione ai riepiloghi del cliente 123» rimettono i valori di prima. | Permesso |
| R31 | Mentre il consenso o l'opposizione si stanno salvando, «Annulla ultima azione» non offre più l'operazione di prima: l'annullamento del nuovo salvataggio compare con la risposta. Se il salvataggio non riesce, torna quello di prima. | Automatico |

## Che cosa resta registrato
- Nella scheda: lo stato del consenso per canale, la lingua, la data dell'ultima modifica; l'opposizione con la sua data («Ultima modifica …»).
- Nel «Registro attività»: chi ha cambiato consenso, lingua o opposizione; i nomi completi mostrati sulla pagina del QR; gli avvisi e i riepiloghi chiesti, senza testo né recapito.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Richiedi il consenso del cliente per i riepiloghi di pagamento» (Regole amministrative › Notifiche) | spento | Acceso, i riepiloghi partono solo sui canali con il consenso (R5). |
| «Intervallo minimo tra due riepiloghi allo stesso cliente» (Regole amministrative › Notifiche) | 7 giorni | Vedi [UC-PAG-04](../pagamenti/UC-PAG-04-solleciti.md). |
| «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico) | 400 giorni | Dopo, le voci tecniche del «Registro attività» si cancellano (R26). |
| Ricerca degli indirizzi (impostazione dell'installazione, la cambia il tecnico) | accesa | Spenta, nulla di quanto scritto in «Cerca indirizzo» esce dal frantoio (R22). |

## Casi d'uso collegati
- [UC-CLI-01 · Registrare un cliente](UC-CLI-01-registrare-cliente.md): i dati raccolti.
- [UC-COM-01 · Il portale del cliente dal QR](../comunicazione/UC-COM-01-portale-cliente.md): pagina del QR, PIN e sblocco del nome.
- [UC-COM-02 · Avvisare il cliente](../comunicazione/UC-COM-02-avvisi-cliente.md): l'avviso «olio pronto».
- [UC-PAG-04 · Sollecitare i pagamenti](../pagamenti/UC-PAG-04-solleciti.md): i riepiloghi di pagamento.
- [UC-MOL-03 · Mostrare la coda ai clienti](../molitura/UC-MOL-03-coda-pubblica.md): il televisore della coda.
- [UC-ACC-03 · Lavorare senza rete](../accesso/UC-ACC-03-lavorare-senza-rete.md): i dati dei clienti sul dispositivo (al massimo 24 ore).
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): che cosa vi resta e per quanto.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Come raccogliete oggi il consenso agli avvisi (modulo firmato, a voce)? Chi lo registra? | Ufficio | Il gestionale registra solo lo stato e la data (R2, R10), non il documento. |
| D2 | Volete mandare i riepiloghi di pagamento anche a chi non ha dato il consenso agli avvisi? | Titolare | Oggi sì (R5): la scelta dipende anche dal parere del consulente privacy. |
| D3 | Il programma ora fa così: tablet della molitura e mulettista vedono dei clienti solo numero, nome, comune e provincia, e li cercano per codice, nome o comune (R12, R13). Va bene, o a chi usa il tablet o il muletto serve altro? | Titolare, Molitura, Mulettista | Decisa dall'integratore il 30/12/2026 (scelta 35 del piano di ripresa): il titolare può cambiarla. Prima ricevevano anche codice fiscale, telefoni, email e indirizzo, e li cercavano per codice fiscale e telefono. |
| D4 | Registrate la data di nascita dei clienti? Va bene che serva a mostrare il nome completo sulla pagina del QR? | Titolare, Ufficio | È l'unico uso della data di nascita oltre al controllo del codice fiscale (R17). |
| D5 | Per quanto tempo volete tenere i dati di un cliente che non viene più al frantoio? | Titolare | Oggi restano per sempre (R24). |
| D6 | Il computer del gestionale è collegato a Internet? Va bene che la ricerca dell'indirizzo usi un servizio esterno? Il programma ora fa così: la ricerca la spegne chi installa, non l'ufficio da «Impostazioni» (R22). Va bene? | Titolare, Ufficio | Senza Internet la ricerca non funziona, e con Internet il testo scritto esce dal frantoio. |
| D7 | Vi è mai capitato che un cliente chiedesse di vedere o cancellare i suoi dati? | Titolare | Oggi non c'è un'esportazione (R25) né una cancellazione (R23). |
| D8 | Il programma ora fa così: se sul server si ferma il servizio interno che conta le ricerche degli indirizzi, «Cerca indirizzo» non manda più niente al servizio esterno e chiede di scrivere l'indirizzo a mano (R29). Va bene? | Titolare | Il limite di una ricerca al secondo lo chiede il servizio esterno (OpenStreetMap), che può bloccare chi lo supera. Prima, in quel caso, le ricerche partivano tutte senza limite. |

<!-- tecnico -->
## Riferimenti tecnici
- Campi: `Customer.consent_email`, `consent_sms`, `consent_updated_at`, `preferred_language`, `reminders_opt_out`, `reminders_opt_out_at` (`models.py`, tutti `db_default`), in `read_only_fields` del `CustomerSerializer`.
- Consenso: `CustomerConsentView` (`PUT /api/v1/customers/{id}/notification-consent/`, STAFF) in `views/notices.py` → `services/notices.set_consent`. Opposizione: `PUT /api/v1/customers/{id}/reminders-opt-out/` (STAFF) in `views/reminders.py` → `notices.set_reminders_opt_out` (audit `customer.reminders_opt_out_changed`). Controlli: `notices.check` (`no_template`, `no_consent`, `no_contact`, `channel_disabled`), `has_consent`, `contact_of` (SMS su `mobile`); riepiloghi in `request_reminders` (`REMINDERS_OPT_OUT`, `AdminPolicy.reminder_requires_consent` `db_default=False`, `reminder_min_interval_days` 7).
- UI: `features/notifications/ConsentPanel.jsx`, `RemindersOptOutPanel.jsx`, `StaffAlertsPolicyPanel.jsx`; chiavi `notices.consent_*`, `notices.opt_out_*`, `staff_alerts.consent_*`. Annullamento (R30, R31): `undoStore.setLastAction` con `notices.consent_undo` e `notices.opt_out_undo`; dal commit 5591d049 i due salvataggi passano da `withUndo` (`lib/undoStore.js`: `suspend` nasconde l'annullamento di prima e lo rimette se il salvataggio non ne registra uno; dal commit 7db8baae mai uno già eseguito, né quello di un altro utente).
- Dati ai ruoli non STAFF (commit d22339b): `CustomerSerializer.to_representation` restituisce a chi non è STAFF (e a ogni payload costruito senza `STAFF_READER`, anche il cliente annidato in `WeighingSerializer` e `QueueTicketSerializer`) solo `OPERATIONAL_FIELDS` (`id`, `customer_number`, `first_name`, `middle_name`, `last_name`, `full_name`, `city`, `province`); `CustomerViewSet` per loro usa `OPERATOR_FILTERS`, `OPERATOR_SEARCH` (numero, nomi, città, `badge`), `OPERATOR_ORDERING` e restituisce `none()` con un filtro su dati personali o qualità. Test `test_every_field_of_a_customer_is_classified_for_the_operational_roles`. `TabletCustomersViewPage.jsx` senza colonne `contacts` e `tax` e senza ricerca per CF e telefono (commit 8532b502).
- Pubblico: `public_payloads.py` (`mask_customer_name`, allow-list), `views/profile_public.py` (`public_link_unlock`: data di nascita completa, `UNLOCK_MAX_FAILURES=5`, `UNLOCK_LOCKOUT` 1 h, `UNLOCK_MAX_TOTAL_FAILURES=15`, audit `public.unlock` con `services/audit.record` dal commit fac4e8ad, contatori condivisi col PIN di `services/portal`; dal commit 6e8c1216 ogni rifiuto ha il suo `code`: 400 `invalid_date` per una data malformata, 429 `too_many_attempts` (con `disabled: true` dopo i 15 errori, R17), 404 `unlock_unavailable` per un cliente senza data di nascita (R18), 403 `birth_date_mismatch`; dal commit 3c85007b (#171) i due testi finiscono con il punto, «Dati cliente non disponibili.» e «Data di nascita non corrisponde.», e `PublicUnlockPage.jsx` mostra il testo del server così com'è, e per il link 404 `not_found` e 410 `link_gone`). Websocket: `signals.broadcast_customer_created` (`id`, `customer_number`, `actor_id`).
- Audit: `services/customers` e `CustomerAdmin` (nomi dei campi); pulizia storica nella migrazione `0039_scrub_personal_data_from_audit`; cancellazione dopo `AppConfiguration.audit_history_days` (400, `tasks.purge_audit_events`) dei soli `TECHNICAL_EVENT_TYPES` di `audit_retention.py` (tra cui `public.unlock`, `public.portal_unlocked`, `customer.notification_requested`), commit ce8cc93; i regolatori solo a mano con `purge_regulatory_audit --older-than-years N`, N ≥ 10 (commit df7d0430); `customer.updated`, `customer.reminders_opt_out_changed` e i cambi di consenso sono regolatori.
- Indirizzi: `views/reference.address_suggestions` (Nominatim `nominatim.openstreetmap.org`, timeout 3 s), dal commit 09a3817c solo `roles_required(*STAFF)` (prima ogni utente autenticato; 403 `permission_denied` per visualizzatore, tablet e mulettista, R28; la chiamano solo `CustomerForm.jsx`). Dal commit eecea753: `NOMINATIM_USER_AGENT` = «OilMillSoft/1.0 (gestionale on-premise per frantoi oleari)», mai il nome del frantoio; `_nominatim_slot` una richiesta al secondo nella cache condivisa (attesa fino a 1,5 s, poi 429 `address_lookup_busy` con `Retry-After: 1`); con Redis giù, dal commit 09a09b95, `FailOpenRedisCache.add` restituisce `None`, `_nominatim_slot` lo passa e la vista risponde 503 `address_lookup_unavailable` senza chiamare Nominatim (R29; dal commit 4673bd38 restituiva `True` e ogni richiesta passava senza limite); fino al commit 1aae02d5 la pagina mostrava il `detail` italiano del server con `describeError`, da allora lo tratta come `address_lookup_failed` (`ADDRESS_LOOKUP_DOWN` in `CustomerForm.jsx`, testo `customers.errors.address_lookup_unavailable` in italiano e in inglese); errori di rete o JSON → 502 `address_lookup_failed`, niente più `except Exception`; dal commit 20878074 `offline/network.reportResponse` considera risposta del server ogni 502/503/504 in JSON, e solo la pagina non JSON di un proxy fa dire «Server non raggiungibile» (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md) R35). Form: `ADDRESS_DELAY_MS` 1 s, un nuovo tentativo silenzioso dopo `Retry-After`, `customers.errors.address_lookup_failed` sotto il campo (a12cc3de); `OILMILL_ADDRESS_LOOKUP_ENABLED` (default acceso) spento → 404 `address_lookup_disabled` senza chiamare Nominatim (commit 9c52ba98), e `CustomerForm.jsx` toglie il campo (`addressLookupOff`, d349d0b6).
- Anonimizzazione: solo per le prenotazioni (`AdminPolicy.booking_retention_days`, `services/booking.py`); nessuna per `Customer`.
- Domande per i consulenti: base giuridica dei riepiloghi senza consenso (consulente privacy, `docs/piano-ripresa.md` §7, P-6).
- Test: `apps/backend/oilmill/tests/test_notices.py`, `test_reminders.py`, `test_public_privacy.py`, `test_public_links.py`, `test_audit_scrub.py`, `test_audit_retention.py`, `test_customers_registry.py` (proiezione ridotta), `test_address_lookup.py`; E2E `tests/e2e/notices.spec.js`, `public-unlock.spec.js`, `public-access.spec.js`, `tablet-customers.spec.js`.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12, R13 | `GET /customers/` (e il cliente annidato in pesate e partite) manda a tablet e mulettista codice fiscale, partita IVA, telefoni, email, indirizzo e data di nascita; la «Vista tablet» li nasconde solo come colonne iniziali e li usa nella ricerca. Contrasta con la minimizzazione che `CLAUDE.md` chiede per i dati personali. **Risolta in d22339b (pagina in 8532b502) il 29/12/2026**: numero, nomi, comune e provincia, anche annidati (R12, R13). Scarto: tablet e mulettista non cercano più per codice fiscale, neanche con corrispondenza esatta; da confermare con D3. | Proiezione ridotta per i non STAFF (numero, nome, comune), ricerca per CF solo sul server con corrispondenza esatta; da decidere con D3. Vedi [UC-ACC-02](../accesso/UC-ACC-02-utenti-ruoli.md) X8. |
| X2 | R23, R24 | Nessuna cancellazione o anonimizzazione dei clienti con storico, né un termine di conservazione: esiste solo per le prenotazioni. | Un'anonimizzazione del cliente che conservi i dati richiesti da fisco e SIAN, con un termine configurabile; da decidere con D5 e il consulente privacy. |
| X3 | R25 | Nessuna esportazione dei dati di un cliente per una richiesta di accesso. | Un'esportazione (PDF o JSON) della scheda e dei movimenti del cliente, per gli ADMINS, con audit. |
| X4 | R27 | Il modello dice che consenso e opposizione si scrivono solo dai loro endpoint, che li registrano con data; `CustomerAdmin` li rende modificabili come ogni altro campo, senza aggiornare `consent_updated_at` né `reminders_opt_out_at`. | `readonly_fields` per consenso, opposizione, lingua e date in `CustomerAdmin`. |
| X5 | R22 | `address_suggestions` invia a Nominatim l'indirizzo digitato dall'ufficio (dato personale) dal server on-prem, e ogni errore diventa una lista vuota senza messaggio (`lookup_failed` della UI non scatta). **In parte risolta in 9c52ba98 e d349d0b6 il 29/12/2026**: la ricerca si spegne con `OILMILL_ADDRESS_LOOKUP_ENABLED`. Scarto: è un'impostazione dell'installazione, non di «Impostazioni». Resta che un errore di Nominatim diventa una lista vuota senza messaggio (`views/reference.py`, `except Exception: return Response([])`). **Risolta in eecea753 e a12cc3de il 29/12/2026** per la parte rimasta: un servizio che non risponde dà un errore riconoscibile e la scheda dice «Il servizio degli indirizzi non risponde: scrivi l'indirizzo a mano.»; in più una richiesta al secondo e un nome del programma generico, come chiede la politica d'uso di Nominatim (R22). Lo scarto sull'impostazione resta (D6). | Rendere la ricerca disattivabile in «Impostazioni» e restituire un errore riconoscibile quando il servizio non risponde; da decidere con D6. |
| X6 | R17 | `docs/public-queue-and-privacy.md` descrive ancora lo sblocco del nome con l'anno di nascita (`POST /public-queue/unlock/`) e cita `views.py`; il codice usa la data completa su `POST /public/links/{token}/unlock/`. **Risolta in bfb76946 il 29/12/2026**: il documento descrive la data completa, `POST /api/v1/public/links/<token>/unlock/` e i blocchi a 5 e 15 errori. | Aggiornare il documento. |
| X7 | R5 | I riepiloghi partono senza consenso per scelta in attesa del consulente privacy, ma la regola non è tra i «Default da confermare» di `docs/piano-ripresa.md` §4. | Aggiungerla alle scelte da confermare con il titolare (D2). |
| X8 | R29 | Trovata nell'aggiornamento del 29/12/2026. La docstring di `_nominatim_slot` (`apps/backend/oilmill/views/reference.py:27`) dice ancora «with Redis down, never», mentre dal commit 4673bd38 con Redis giù `cache.add` restituisce `True` e lo slot è sempre concesso (`oilmill/cache.py:49`). **Risolta in 09a09b95 il 30/12/2026.** Scarto: invece di descrivere il fail-open, il commit lo toglie, cioè la seconda strada di D8. Con Redis giù `cache.add` restituisce `None`, la docstring lo dice e la ricerca risponde 503 `address_lookup_unavailable` senza chiamare Nominatim (R29). Da confermare con D8. | Correggere la docstring («with Redis down, always: fail-open»), secondo la risposta a D8. |
| X9 | R29 | Trovata nell'aggiornamento del 30/12/2026. Il rifiuto 503 `address_lookup_unavailable` (09a09b95) non ha un testo nella pagina: `CustomerForm.jsx:184` lo passa a `describeError`, che mostra il `detail` italiano del server anche a chi usa l'inglese (nessuna chiave `customers.errors.address_lookup_unavailable` né `offline.codes.address_lookup_unavailable` in `locales/en`). **Risolta in 1aae02d5 il 30/12/2026**, come nella proposta: la scheda tratta il rifiuto come `address_lookup_failed`, con «Il servizio degli indirizzi non è disponibile ora: scrivi l'indirizzo a mano.» e il testo inglese, e riprova alla modifica successiva (R29). | Una chiave `customers.errors.address_lookup_unavailable` in italiano e in inglese, letta come `address_lookup_failed` (`CustomerForm.jsx:179`). |
| X10 | R22 | Trovata nell'aggiornamento del 30/12/2026. Quando Nominatim non risponde, il server risponde 502 `address_lookup_failed` (`views/reference.py:97`, commit eecea753), ma per il browser un 502 viene dal proxy: `offline/network.js:12` e `:78` (`reportResponse`) segnano il server come irraggiungibile, perché riconoscono come risposta del server solo un 503 in JSON. Finché un'altra richiesta non riceve risposta (la sonda parte dopo 10 secondi), in alto compare «Server non raggiungibile», i pulsanti che vogliono la rete si spengono e «Cerca indirizzo» sparisce con il suo messaggio, perché si mostra solo con la rete (`CustomerForm.jsx:460`). **Risolta in 20878074 il 30/12/2026**, con la seconda opzione della proposta: per il browser ogni 502, 503 o 504 in JSON è una risposta del server, e solo la pagina d'errore di un proxy fa dire «Server non raggiungibile»; il server continua a rispondere 502 `address_lookup_failed` (R22, [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md) R35). | Rispondere 503 (come `address_lookup_unavailable`), oppure far riconoscere a `reportResponse` ogni 5xx in JSON come risposta del server. |

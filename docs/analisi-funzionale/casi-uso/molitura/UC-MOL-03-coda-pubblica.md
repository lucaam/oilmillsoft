---
id: UC-MOL-03
titolo: Mostrare la coda ai clienti
area: Coda e molitura
attori: [Titolare, Molitura, Ufficio]
revisori: [Titolare, Molitura, Ufficio]
stato: da revisionare
versione: 9
aggiornato: 2027-01-01
codice: 8299aad4
---

# UC-MOL-03 · Mostrare la coda ai clienti

## In breve
Una TV nel piazzale o in sala d'attesa mostra a che punto sono le partite: quante sono in attesa, quali sono in molitura e quali sono pronte al ritiro. Ogni card di una partita conto terzi ha un QR: il cliente lo inquadra con il telefono e segue la sua partita. È il QR della partita, diverso da quello della ricevuta: non porta al PIN, al portale né al nome completo.

La TV si vede da tutti: il gestionale mostra solo le iniziali del cliente e mai i suoi dati personali.

## Chi lo fa e quando
- **Titolare**: decide dove mettere la TV e che cosa mostrare (impostazioni «Vista pubblica»).
- **Ufficio** o **Molitura**: aprono la «Vista pubblica» sulla TV a inizio giornata.
- **Clienti**: guardano la TV e inquadrano il QR.
- Durante tutta la campagna.

## Prima di iniziare
- Una TV o un computer con il browser, collegato alla rete del frantoio.
- Le partite sono in coda (vedi [UC-MOL-01](UC-MOL-01-formare-partita.md)).

## Come si svolge
1. Sulla TV si apre la «Vista pubblica»: non serve accedere al gestionale. La pagina tiene lo schermo acceso.
2. In alto ci sono i totali: «Partite», «In attesa», «In molitura», «Pronte per il ritiro», «Prossimo avvio».
3. Il riquadro «Molitura e ritiro» mostra una card per ogni partita in molitura o pronta: numero, stato, iniziali del cliente, «Codice cliente», kg di olive, «Fine prevista» per quelle in molitura, «Pronta alle» per le pronte, e il QR.
4. Se le card non stanno in uno schermo, la TV le fa girare a pagine.
5. Il riquadro «Stato della molitura» elenca le partite in molitura («Avviata alle …», «Fine prevista alle …») e quelle pronte (kg di olive, litri di olio, «pronta dalle …»).
6. Il cliente inquadra il QR e apre la pagina della sua partita («La tua partita in coda»).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il server non risponde | La TV mostra gli ultimi dati con «Dati non aggiornati da N min»; senza nessun dato, «Coda non disponibile» e un nuovo tentativo ogni 30 secondi. |
| V2 | Partita del frantoio (conto proprio) | Al posto del cliente c'è «Conto proprio», senza QR. |
| V3 | Il cliente vuole vedere il proprio nome | Non dalla TV: inquadra il QR della sua ricevuta, sceglie «Mostra il nome del cliente» e scrive la data di nascita (R16). |
| V4 | Il cliente vuole pesate, olio e addebiti della partita | Inquadra il QR della ricevuta, non quello della TV, e con il PIN apre il portale della sua partita (vedi [UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md)). |
| V5 | Si apre la «Vista pubblica» sul telefono | Le card scorrono invece di girare e i QR sono più piccoli. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La «Vista pubblica» si apre senza accedere al gestionale. | Permesso |
| R2 | La TV considera le partite «In coda», «In molitura» e «Pronte»; le ritirate spariscono. | Automatico |
| R3 | Le partite in coda sulla TV si contano soltanto: non hanno una card, né la posizione, né l'avvio stimato. | Automatico |
| R4 | Sulla card di una partita in molitura compare la «Fine prevista»: l'inizio della molitura più la durata stimata (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md) R19), mai prima di adesso. Lo stesso orario compare nel riquadro «Stato della molitura» («Fine prevista alle 10:30»). Quando l'ora è passata e la molitura non è finita, la card dice «A momenti» e il riquadro «Fine prevista a momenti». | Calcolo · cambiata il 29/12/2026 |
| R5 | Una partita pronta resta sulla TV finché non viene segnata ritirata o consegnata, senza limite di giorni. | Automatico |
| R6 | Il nome del cliente si mostra con le sole iniziali di nome e cognome: «Mario Rossi» diventa «M*** R***». | Calcolo |
| R7 | Accanto alle iniziali la TV mostra il codice cliente. | Automatico |
| R8 | La TV mostra i kg di olive di ogni partita e, per le pronte, i litri di olio. | Automatico |
| R9 | La TV non mostra mai nome completo, codice fiscale, partita IVA, telefono, email, indirizzo, importi, crediti o botti. | Blocco |
| R10 | La TV si aggiorna ogni 30 secondi; se per più di 60 secondi non arrivano dati nuovi mostra «Dati non aggiornati». | Automatico |
| R11 | Con «Rotazione automatica degli ordini pronti» accesa, la TV cambia pagina ogni «Intervallo di rotazione» e mostra al massimo «Massimo di clienti pronti per schermata» card, meno se lo schermo è piccolo. | Automatico · configurabile |
| R12 | Il QR di una partita sulla TV è della partita, non di una ricevuta: apre la pagina «La tua partita in coda». Le partite del frantoio (conto proprio) non hanno QR. | Automatico · cambiata il 29/12/2026 |
| R13 | La pagina del QR della TV mostra nome e logo del frantoio, numero e campagna della partita, stato («In coda», «In molitura», «Pronta»), kg di olive di tutta la partita, codice cliente e iniziali; «Attesa stimata», «Inizio molitura previsto» e «Fine molitura prevista» per una partita in coda; per una partita in molitura solo «Fine molitura prevista». Si aggiorna ogni 30 secondi. | Automatico · cambiata il 29/12/2026 |
| R14 | Il QR della TV funziona finché la partita è in coda, in molitura o pronta. Dopo il ritiro la pagina dice «La partita non è più in coda» («L'olio è stato ritirato o la partita è chiusa. Per i dettagli usa la ricevuta.»); un QR sbagliato dà «Link non valido». | Automatico · cambiata il 29/12/2026 |
| R15 | Solo l'ufficio rigenera il link di una ricevuta («Rigenera link pubblico» nella pagina «Pesate»): il QR della ricevuta cambia e lo sblocco del nome si azzera; il QR della TV resta lo stesso. | Permesso · cambiata il 29/12/2026 |
| R16 | «Mostra il nome del cliente» c'è solo sulla scheda del QR della ricevuta, non sulla pagina del QR della TV: chiede la data di nascita completa e, se è giusta, mostra il nome completo a chi ha il telefono in mano. | Permesso · cambiata il 29/12/2026 |
| R17 | Dopo 5 date sbagliate lo sblocco si ferma per un'ora; dopo 15 si ferma finché l'ufficio non rigenera il link o ristampa la ricevuta. Ogni blocco è segnalato all'ufficio. | Blocco |
| R18 | Dallo stesso collegamento a internet si accettano al massimo 10 tentativi di sblocco al minuto, qualunque sia il QR. | Blocco |
| R19 | Ogni sblocco riuscito resta nel «Registro attività», con il numero del cliente. | Registro |
| R20 | La bacheca della coda di ufficio e tablet si aggiorna in tempo reale; i messaggi in tempo reale portano solo numeri, stati e codice cliente. La TV non usa il tempo reale. | Automatico |
| R21 | La TV conserva sul suo dispositivo l'ultima copia dei dati, già mascherata, per ripartire anche senza rete. | Automatico |
| R22 | La «Vista tablet» non è per i clienti: è una pagina interna per ufficio, tablet della molitura e mulettista, che cerca i clienti per codice, nome o comune e li filtra per provincia. | Permesso · cambiata il 29/12/2026 |
| R23 | La «Vista tablet» mostra solo codice, nome e «Comune/Prov.»: niente contatti né dati fiscali. Al tablet e al mulettista il sistema non manda codice fiscale, partita IVA, telefoni, email, indirizzo e data di nascita dei clienti. | Automatico · cambiata il 29/12/2026 |
| R24 | Chi registra pesate trova nella «Vista tablet» «Nuova pesata» su ogni cliente, che apre la pesata a mano con il cliente già scelto. | Permesso |
| R25 | Chi inquadra il QR della TV non può consumare i tentativi del PIN o della data di nascita di nessuna ricevuta, e quindi non può bloccarla: la pagina della TV non li chiede. | Automatico |
| R26 | Se un aggiornamento della pagina del QR della TV non riesce, la pagina tiene i dati che ha e lo dice: «Dati non aggiornati: ultima lettura alle 10:12.» | Automatico |
| R27 | Dallo stesso collegamento a internet la TV, la pagina del QR della TV e la scheda del QR della ricevuta rispondono in tutto al massimo a 120 letture al minuto; contano anche le letture con un QR sbagliato o non più valido. Oltre, le letture di quel minuto sono rifiutate. | Blocco |

## Esempio
| Cliente in anagrafica | Sulla TV | Sulla pagina del QR della TV |
|---|---|---|
| Rossi Mario, codice 123, partita #57 pronta, due pesate, 675,75 kg, 98,40 L | «#57 - M*** R*** • 123» e sotto «675,75 kg • 98,40 L — pronta dalle 11:20» | Partita #57, «Pronta», 675,75 kg di olive (tutte e due le pesate), «123 · M*** R***», nessun orario |
| Bianchi Anna, codice 88, partita #58 in molitura dalle 9:40, durata stimata 50 minuti | Card «In molitura» con «A*** B***», codice 88, kg e «Fine prevista 10:30» | «In molitura», kg della partita e «Fine molitura prevista» alle 10:30 |
| Verdi Luca, codice 91, partita #59 in coda | Conta solo in «In attesa»: nessuna card e nessun QR | — |

## Che cosa resta registrato
- Nel «Registro attività»: gli sblocchi del nome riusciti, i blocchi dopo troppi tentativi, i link rigenerati. Si cancellano da soli dopo «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai).
- La TV e la pagina del suo QR non lasciano altro: non sanno chi le guarda.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Rotazione automatica degli ordini pronti» (Impostazioni › Vista pubblica) | acceso | Le pagine girano da sole (R11) |
| «Massimo di clienti pronti per schermata» (Impostazioni › Vista pubblica) | 12 | Card per pagina (R11) |
| «Intervallo di rotazione» (Impostazioni › Vista pubblica) | 15 s | Tempo per pagina (R11) |
| «Schermo intero automatico sulle viste tablet e pubblica» (Impostazioni › Preferenze personali) | acceso per tablet, mulettista e sola lettura | La pagina va a tutto schermo |
| «Durata di una molitura» (Impostazioni › Molitura e tempi attesi) | 50 min | Orari stimati, finché le moliture concluse sono meno di 3 (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md) R19) |

## Casi d'uso collegati
- [UC-MOL-02 · Gestire la coda di molitura](UC-MOL-02-gestire-coda.md): gli stati e le stime che la TV mostra.
- [UC-CON-04 · Stampare la ricevuta di conferimento](../conferimento/UC-CON-04-ricevuta-conferimento.md): la ricevuta con QR e PIN.
- [UC-COM-01 · Il portale del cliente dal QR](../comunicazione/UC-COM-01-portale-cliente.md): che cosa vede il cliente con il PIN.
- [UC-CLI-04 · Consensi e dati personali del cliente](../clienti/UC-CLI-04-consensi-privacy.md): la data di nascita usata per lo sblocco.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Va bene mostrare sulla TV il codice cliente accanto alle iniziali? | Titolare | Chi conosce il codice di un altro cliente lo riconosce (R7). |
| D2 | Va bene mostrare a tutti i litri di olio di una partita pronta? | Titolare | Con i kg di olive, chiunque calcola la resa di quel cliente (R8). |
| D3 | Il programma ora fa così: sulla TV la partita in molitura mostra la «Fine prevista» (R4), quelle in coda si contano soltanto (R3). Va bene? Volete vedere anche le partite in coda, con la posizione e l'avvio stimato? | Titolare, Molitura | Prima nessuna card della TV aveva un orario stimato. |
| D4 | Il programma ora fa così: dal QR della TV non si vede più il nome completo, solo dal QR della ricevuta (R16). Vi serve ancora «Mostra il nome del cliente» sulla ricevuta? | Titolare | Prima chi conosceva la data di nascita di un altro cliente ne vedeva il nome inquadrando il QR della TV. |
| D5 | Il programma ora fa così: una partita pronta resta sulla TV e sulla bacheca finché non viene ritirata (R5). Va bene? | Ufficio, Titolare | Prima la bacheca la archiviava dopo 2 giorni, la TV no. |
| D6 | Il programma ora fa così: la «Vista tablet» mostra solo codice, nome e comune, senza contatti né dati fiscali (R22, R23). Vi basta per trovare il cliente? | Ufficio, Molitura, Mulettista | Decisa dall'integratore il 30/12/2026 (scelta 35 del piano di ripresa): il titolare può cambiarla. Prima conteneva codici fiscali e telefoni, nascosti ma da mostrare con un clic. |
| D7 | Il programma ora fa così: il QR della TV apre una pagina della partita con numero, stato, kg di tutta la partita, codice cliente e iniziali, finché l'olio non è ritirato; niente PIN, niente nome (R12-R14, R25). Va bene? Volete che la pagina inviti a usare il QR della ricevuta per i dettagli? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 43 del piano di ripresa): il titolare può cambiarla. Prima il QR della TV apriva la scheda della prima pesata, con netto e tara di quella sola, e lo sblocco del nome. |

<!-- tecnico -->
## Riferimenti tecnici
- TV: `public_queue` in `apps/backend/oilmill/views/profile_public.py` (`GET /api/v1/public-queue/`, `AllowAny`; stati `queued`, `milling`, `completed`); allow-list e mascheramento in `apps/backend/oilmill/public_payloads.py` (`mask_customer_name`, `public_insights`, `PUBLIC_PREDICTION_FIELDS`).
- UI TV: `apps/web-ui/src/pages/PublicQueueViewPage.jsx` (`POLL_MS` 30 s, `STALE_AFTER_MS` 60 s, `spotlightNow = [...millingNow, ...readyNow]`, copia locale `publicSnapshotOf`; fine prevista nel riquadro «Stato della molitura» `public_queue.expected_end_at`/`expected_end_soon` e sulla card `public_queue.ending_soon` quando è passata, 66ef71a1 e 9c6e6e39; da a7df9405 la rotazione torna alla prima pagina già durante il disegno quando cambiano le card o le card per pagina, così un clic su «Pagina successiva» (`public_queue.next_page`) non va perso, e la sua barra usa `--app-progress-secondary`, a 3:1 anche sullo sfondo scuro); rotta senza login in `apps/web-ui/src/main.jsx` (`/public_queue`).
- QR della TV (R12-R14, R25; 908b05c, aefa2b68): `public_queue` dà `public_weighing_url = /public/partita?t=<token>` e `public_qr_url = /api/v1/public/partite/<token>/qr/` con il token di `services/portal.display_tokens` (id della partita firmato, salt `oilmill.partita-display`, mai salvato; solo conto terzi); da 58f88328 il token lo controlla la permission `DisplayTokenRequired` (`permissions.py`, con `portal.display_ticket`: 404 per un token non firmato qui, 410 `link_gone` fuori da `DISPLAY_STATUSES` = queued, milling, completed), poi `portal.display_data(ticket)` restituisce `portal_branding`, `portal_partita` (ETA per le partite di `WAITING_STATUSES`, che comprende `milling`, da `insights.predictions`) e `portal_customer`; viste `views/portal.PortalDisplayView`, `PortalDisplayQrView` (`permission_classes = [DisplayTokenRequired]`); UI `pages/PublicPartitaPage.jsx` (`REFRESH_MS` 30 s, stati `missing` e `gone`, testi `public_partita.*`; in molitura solo `estimated_end_at` e avviso `public_partita.stale` dopo un aggiornamento fallito, 1afa8aeb). `public_queue` non crea più righe `PublicLink`: le crea la stampa della ricevuta (`services/receipts.py`), l'invio di un avviso (`services/notices.py`) e «Rigenera link pubblico».
- Scheda del QR della ricevuta: `public_link_detail`, `public_link_qr`, `public_link_unlock` (`/api/v1/public/links/{token}/`, `…/qr/`, `…/unlock/`; `UNLOCK_MAX_FAILURES` 5, `UNLOCK_LOCKOUT` 1 h, `UNLOCK_MAX_TOTAL_FAILURES` 15; throttle `public_unlock` 10/min per IP; da 6e8c1216 ogni rifiuto ha un `code`: `not_found`, `link_gone`, `invalid_date`, `too_many_attempts`, `unlock_unavailable`, `birth_date_mismatch`, vedi [UC-CON-04](../conferimento/UC-CON-04-ricevuta-conferimento.md)); `PublicLink` in `models.py` (`VALID_AFTER_PICKUP_DAYS` 30, `VALID_WITHOUT_TICKET_DAYS` 60, `reissue`); UI `pages/PublicWeighingPage.jsx`, `PublicUnlockPage.jsx`.
- Stime: `services/insights.build_operations_insights`, previsioni per le partite `queued` e, da 5ae6bcc, `milling` (`estimated_end_at` = inizio + durata stimata, mai prima di adesso); `public_queue` le manda per ogni partita e `PublicQueueViewPage.jsx:73-74` e `:81` mostrano `expected_end` sulle card in molitura.
- Limite delle letture (R27): `PublicReadRateThrottle` (`public_read`, 120/min per IP, `OILMILL_THROTTLE_PUBLIC_READ`, `oilmill/throttling.py:65-75`), condiviso dalle letture anonime senza un limite proprio. Da a9fa1778 `PortalView` usa `ThrottleFirstMixin` (`oilmill/throttling.py:28-40`, prima nelle sole pagine della prenotazione): il limite si conta prima del permesso, quindi anche un token falso (404) o scaduto (410) di `/api/v1/public/partite/<token>/` e `…/qr/` conta; lo stesso per il PIN del portale (`PortalPinView`, `public_unlock`). Test `test_throttling.py`.
- Tempo reale: `apps/backend/oilmill/consumers.py` (nessun socket anonimo), segnale `broadcast_queue_event` in `signals.py`.
- Vista tablet: `pages/TabletCustomersViewPage.jsx` (rotta per STAFF, `tablet`, `forklift`; colonne codice, cliente e `place`, filtro `province`, ricerca `tablet_customers.search_placeholder` «Codice, nome, comune», 8532b502; ricarica ogni minuto e sugli eventi `customer.*`). Per tablet e forklift `CustomerSerializer` dà solo id, numero, nomi, comune e provincia e `CustomerViewSet` cerca e filtra solo su questi (d22339b3).
- Conservazione (ce8cc93b): `public.unlock`, `public.portal_locked`, `public_link.reissued` sono `TECHNICAL_EVENT_TYPES` (`oilmill/audit_retention.py`, `audit_history_days` default 400).
- Test: `apps/backend/oilmill/tests/test_public_privacy.py`, `test_public_links.py` (QR della TV), `test_public_decimals.py`, `apps/web-ui/src/pages/__tests__/PublicPartitaPage.test.jsx`; E2E `tests/e2e/public-access.spec.js`, `public-unlock.spec.js`, `tablet-customers.spec.js`.
- Documento: `docs/public-queue-and-privacy.md`. La base legale dello sblocco con la data di nascita è una domanda per il consulente privacy (`docs/piano-ripresa.md` §7).
- Da 59ddd094 (#130) sul telefono la vista della TV è a una colonna sola (E2E @phone); le pagine pubbliche offrono «Riprova» tranne per i link scaduti o revocati, e dicono «Netto di questa pesata» e «Tara di questa pesata».

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R3, R4 | Le previsioni (`insights.predictions`) esistono solo per le partite `queued`, ma la TV disegna le card solo per `milling` e `completed`: «Posizione in coda», «Inizio stimato» e «Fine prevista» del `TicketCard` pubblico non compaiono mai. L'unica stima sulla TV è «Prossimo avvio» in testata (`queue_snapshot.predicted_next_start_in_minutes`, `PublicQueueViewPage.jsx:260`). Dal 29/12/2026 anche la pagina del QR della TV (aefa2b68) ha «Attesa stimata», «Inizio molitura previsto» e «Fine molitura prevista», ma il QR compare solo sulle card in molitura e pronte: quei campi si vedono solo se la partita torna in coda. **In parte risolta in 5ae6bcc il 29/12/2026**: le partite in molitura hanno una previsione e la card della TV mostra la «Fine prevista» (R4), come la pagina del suo QR (1afa8aeb); resta che le partite in coda non hanno una card sulla TV. Da confermare con D3. | Card anche per le partite in coda e una fine stimata per quelle in molitura; da decidere con D3. |
| X2 | R13 | `PublicWeighingPage.jsx` mostra «Pesata #{id}» e «Fonte», ma `public_link_detail` non manda `id` né `source`: la scheda mostra «#» e «-». Dal 29/12/2026 (908b05c) la TV non apre più questa scheda, che resta del QR della ricevuta: la differenza è aperta in [UC-CON-04](../conferimento/UC-CON-04-ricevuta-conferimento.md) X1. **Risolta in 4827d380 e 25eeb220 il 30/12/2026**, con la prima opzione della Proposta: la scheda del QR della ricevuta non ha più i riquadri «Pesata» e «Fonte» (vedi [UC-CON-04](../conferimento/UC-CON-04-ricevuta-conferimento.md) R16). | Togliere i due campi (l'id è sequenziale e non va reso pubblico) oppure mandare la fonte. |
| X3 | R12, R13 | Il QR della TV apre la prima pesata: il cliente con tre carichi vede netto e tara di uno solo, non i kg della partita. **Risolta in 908b05c e aefa2b68 il 29/12/2026**: il QR della TV apre la pagina della partita con i kg di tutta la partita (`portal_partita`); da confermare con D7. | Mostrare i kg della partita (`portal_partita` li ha già). |
| X4 | R5 | La TV mostra le pronte senza limite, la bacheca le archivia dopo 2 giorni (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md) X1). **Risolta in a9aa12a il 29/12/2026**: la bacheca tiene le pronte finché non sono ritirate, come la TV; da confermare con D5. | Allineare le due regole; da decidere con D5. |
| X5 | R16-R18 | `docs/public-queue-and-privacy.md` descrive `POST /api/v1/public-queue/unlock/` con l'anno di nascita e `views.py`; il codice usa `POST /api/v1/public/links/{token}/unlock/` con la data completa, i blocchi 5/15 e contatori condivisi con il PIN del portale. **In parte risolta in bfb76946 il 29/12/2026**: il documento descrive ora lo sblocco con la data completa, i blocchi 5/15 e i contatori condivisi; resta che dice ancora che il token della ricevuta lo mostra la TV («the TV shows it to everybody») e non descrive il QR della partita (`/api/v1/public/partite/<token>/`, 908b05c). | Aggiornare il documento. |
| X6 | R12 | `public_queue`, una lettura anonima, crea le righe `PublicLink` mancanti (`PublicLink.for_weighing` fa `get_or_create`). **Risolta in 908b05c il 29/12/2026.** Scarto dalla Proposta: il link della ricevuta non nasce all'entrata in coda; la TV non usa più i link delle ricevute (token firmato della partita, `portal.display_tokens`) e il link nasce alla stampa della ricevuta, all'invio di un avviso o con «Rigenera link pubblico». Da confermare con D7. | Creare il link quando la pesata entra in coda. |

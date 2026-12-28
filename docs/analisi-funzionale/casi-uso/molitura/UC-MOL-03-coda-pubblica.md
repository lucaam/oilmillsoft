---
id: UC-MOL-03
titolo: Mostrare la coda ai clienti
area: Coda e molitura
attori: [Titolare, Molitura, Ufficio]
revisori: [Titolare, Molitura, Ufficio]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-MOL-03 · Mostrare la coda ai clienti

## In breve
Una TV nel piazzale o in sala d'attesa mostra a che punto sono le partite: quante sono in attesa, quali sono in molitura e quali sono pronte al ritiro. Ogni card ha un QR: il cliente lo inquadra con il telefono e segue la sua partita.

La TV si vede da tutti: il gestionale mostra solo le iniziali del cliente e mai i suoi dati personali.

## Chi lo fa e quando
- **Titolare**: decide dove mettere la TV e che cosa mostrare (impostazioni «Vista pubblica»).
- **Ufficio** o **Molitura**: aprono la «Vista Pubblica» sulla TV a inizio giornata.
- **Clienti**: guardano la TV e inquadrano il QR.
- Durante tutta la campagna.

## Prima di iniziare
- Una TV o un computer con il browser, collegato alla rete del frantoio.
- Le partite sono in coda (vedi [UC-MOL-01](UC-MOL-01-formare-partita.md)).

## Come si svolge
1. Sulla TV si apre la «Vista Pubblica»: non serve accedere al gestionale. La pagina tiene lo schermo acceso.
2. In alto ci sono i totali: «Ticket totali», «In attesa», «In molitura», «Pronti al ritiro», «Prossimo avvio».
3. Il riquadro «Molitura e ritiro» mostra una card per ogni partita in molitura o pronta: numero, stato, iniziali del cliente, «Codice cliente», kg di olive, «Terminato alle» per le pronte, e il QR.
4. Se le card non stanno in uno schermo, la TV le fa girare a pagine.
5. Il riquadro «Stato lavorazione» elenca le partite in molitura («Avviata alle …») e quelle pronte (kg di olive, litri di olio, «pronto dalle …»).
6. Il cliente inquadra il QR e apre la «Scheda pubblica della pesata».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il server non risponde | La TV mostra gli ultimi dati con «Dati non aggiornati da N min»; senza nessun dato, «Coda non disponibile» e un nuovo tentativo ogni 30 secondi. |
| V2 | Partita del frantoio (conto proprio) | Al posto del cliente c'è «Conto proprio», senza QR. |
| V3 | Il cliente vuole vedere il proprio nome | Dalla scheda sceglie «Mostra il nome del cliente» e scrive la sua data di nascita (R16). |
| V4 | Il cliente ha la ricevuta con il PIN | Dalla scheda apre il portale della sua partita (vedi [UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md)). |
| V5 | Si apre la «Vista Pubblica» sul telefono | Le card scorrono invece di girare e i QR sono più piccoli. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La «Vista Pubblica» si apre senza accedere al gestionale. | Permesso |
| R2 | La TV considera le partite «In coda», «In molitura» e «Pronte»; le ritirate spariscono. | Automatico |
| R3 | Le partite in coda sulla TV si contano soltanto: non hanno una card, né la posizione, né l'avvio stimato. | Automatico |
| R4 | Sulla card di una partita in molitura non compare la «Fine prevista», perché il sistema stima gli orari solo per le partite in coda. | Calcolo |
| R5 | Una partita pronta resta sulla TV finché non viene segnata ritirata o consegnata, senza limite di giorni. | Automatico |
| R6 | Il nome del cliente si mostra con le sole iniziali di nome e cognome: «Mario Rossi» diventa «M*** R***». | Calcolo |
| R7 | Accanto alle iniziali la TV mostra il codice cliente. | Automatico |
| R8 | La TV mostra i kg di olive di ogni partita e, per le pronte, i litri di olio. | Automatico |
| R9 | La TV non mostra mai nome completo, codice fiscale, partita IVA, telefono, email, indirizzo, importi, crediti o botti. | Blocco |
| R10 | La TV si aggiorna ogni 30 secondi; se per più di 60 secondi non arrivano dati nuovi mostra «Dati non aggiornati». | Automatico |
| R11 | Con «Rotazione automatica degli ordini pronti» accesa, la TV cambia pagina ogni «Intervallo di rotazione» e mostra al massimo «Massimo di clienti pronti per schermata» card, meno se lo schermo è piccolo. | Automatico · configurabile |
| R12 | Il QR di una partita apre la scheda della sua **prima** pesata. | Automatico |
| R13 | La scheda mostra data e ora della pesata, codice cliente, iniziali, stato della partita, numero in coda, netto e tara di quella sola pesata; avvio e fine stimati solo finché la partita è in coda. | Automatico |
| R14 | Il link del QR funziona finché la partita non è ritirata e per 30 giorni dopo; per una pesata mai messa in coda, 60 giorni dalla creazione del link. | Automatico |
| R15 | L'ufficio può rigenerare il link («Rigenera link pubblico» nella pagina «Pesate»): il vecchio QR smette di funzionare e lo sblocco del nome si azzera. | Permesso |
| R16 | «Mostra il nome del cliente» chiede la data di nascita completa: se è giusta, mostra il nome completo a chi ha il telefono in mano. | Permesso |
| R17 | Dopo 5 date sbagliate lo sblocco si ferma per un'ora; dopo 15 si ferma finché l'ufficio non rigenera il link o ristampa la ricevuta. Ogni blocco è segnalato all'ufficio. | Blocco |
| R18 | Dallo stesso collegamento a internet si accettano al massimo 10 tentativi di sblocco al minuto, qualunque sia il QR. | Blocco |
| R19 | Ogni sblocco riuscito resta nel registro attività (pagina «Movimenti»), con il numero del cliente. | Registro |
| R20 | La bacheca della coda di ufficio e tablet si aggiorna in tempo reale; i messaggi in tempo reale portano solo numeri, stati e codice cliente. La TV non usa il tempo reale. | Automatico |
| R21 | La TV conserva sul suo dispositivo l'ultima copia dei dati, già mascherata, per ripartire anche senza rete. | Automatico |
| R22 | La «Vista Tablet Clienti» non è per i clienti: è una pagina interna per ufficio, tablet della molitura e mulettista, che cerca i clienti per codice, nome, codice fiscale o partita IVA, telefono e comune. | Permesso |
| R23 | Nella «Vista Tablet Clienti» le colonne «Contatti» e «Fiscale» sono nascoste ma si possono mostrare; la ricerca trova i clienti anche con i dati nascosti. | Automatico |
| R24 | Chi registra pesate trova nella «Vista Tablet Clienti» «Nuova pesata» su ogni cliente, che apre la pesata a mano con il cliente già scelto. | Permesso |

## Esempio
| Cliente in anagrafica | Sulla TV | Sulla scheda del QR |
|---|---|---|
| Rossi Mario, codice 123, partita #57 pronta, 675,75 kg, 98,40 L | «#57 - M*** R*** • 123 — 675,75 kg • 98,40 L — pronto dalle 11:20» | «M*** R***», codice 123, stato «Pronto», netto e tara della sola prima pesata (395,500 kg) |
| Bianchi Anna, codice 88, partita #58 in molitura | Card «In molitura» con «A*** B***», codice 88 e kg; nessuna «Fine prevista» | «In molitura», nessun orario stimato |
| Verdi Luca, codice 91, partita #59 in coda | Conta solo in «In attesa» | «In attesa», avvio e fine stimati |

## Che cosa resta registrato
- Nel registro attività (pagina «Movimenti»): gli sblocchi del nome riusciti, i blocchi dopo troppi tentativi, i link rigenerati.
- La TV non lascia altro: non sa chi la guarda.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Rotazione automatica degli ordini pronti» (Impostazioni › Vista pubblica) | acceso | Le pagine girano da sole (R11) |
| «Massimo di clienti pronti per schermata» (Impostazioni › Vista pubblica) | 12 | Card per pagina (R11) |
| «Intervallo di rotazione» (Impostazioni › Vista pubblica) | 15 s | Tempo per pagina (R11) |
| «Schermo intero automatico sulle viste tablet e pubblica» (Impostazioni › Preferenze personali) | acceso per tablet, mulettista e sola lettura | La pagina va a tutto schermo |
| «Durata di una molitura» (Impostazioni › Molitura e tempi attesi) | 50 min | Orari stimati (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md)) |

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
| D3 | Volete vedere sulla TV anche le partite in coda, con la posizione e l'avvio stimato? E la fine prevista di quelle in molitura? | Titolare, Molitura | Oggi in coda si vede solo il totale (R3) e in molitura nessun orario di fine (R4). |
| D4 | Vi serve «Mostra il nome del cliente»? | Titolare | Chi conosce la data di nascita di un altro cliente ne vede il nome inquadrando il QR della TV (R16). |
| D5 | Le partite pronte non ritirate da giorni devono restare sulla TV? | Ufficio, Titolare | Oggi restano finché qualcuno non le segna ritirate (R5), mentre la bacheca le archivia dopo 2 giorni. |
| D6 | Il tablet con la «Vista Tablet Clienti» è mai girato verso i clienti? | Ufficio, Molitura | Contiene codici fiscali e telefoni, anche se nascosti (R22, R23). |

<!-- tecnico -->
## Riferimenti tecnici
- TV: `public_queue` in `apps/backend/oilmill/views/profile_public.py` (`GET /api/v1/public-queue/`, `AllowAny`; stati `queued`, `milling`, `completed`); allow-list e mascheramento in `apps/backend/oilmill/public_payloads.py` (`mask_customer_name`, `public_insights`, `PUBLIC_PREDICTION_FIELDS`).
- UI TV: `apps/web-ui/src/pages/PublicQueueViewPage.jsx` (`POLL_MS` 30 s, `STALE_AFTER_MS` 60 s, `spotlightNow = [...millingNow, ...readyNow]`, copia locale `publicSnapshotOf`); rotta senza login in `apps/web-ui/src/main.jsx` (`/public_queue`).
- Scheda del QR: `public_link_detail`, `public_link_qr`, `public_link_unlock` (`/api/v1/public/links/{token}/`, `…/qr/`, `…/unlock/`; `UNLOCK_MAX_FAILURES` 5, `UNLOCK_LOCKOUT` 1 h, `UNLOCK_MAX_TOTAL_FAILURES` 15; throttle `public_unlock` 10/min per IP); `PublicLink` in `models.py` (`VALID_AFTER_PICKUP_DAYS` 30, `VALID_WITHOUT_TICKET_DAYS` 60, `reissue`); UI `pages/PublicWeighingPage.jsx`, `PublicUnlockPage.jsx`.
- Stime: `services/insights.build_operations_insights`, previsioni solo per `queued_tickets`.
- Tempo reale: `apps/backend/oilmill/consumers.py` (nessun socket anonimo), segnale `broadcast_queue_event` in `signals.py`.
- Vista tablet: `pages/TabletCustomersViewPage.jsx` (rotta per STAFF, `tablet`, `forklift`; colonne `contact` e `tax` `defaultHidden`; ricarica ogni minuto e sugli eventi `customer.*`).
- Test: `apps/backend/oilmill/tests/test_public_privacy.py`, `test_public_links.py`, `test_public_decimals.py`; E2E `tests/e2e/public-access.spec.js`, `public-unlock.spec.js`, `tablet-customers.spec.js`.
- Documento: `docs/public-queue-and-privacy.md`. La base legale dello sblocco con la data di nascita è una domanda per il consulente privacy (`docs/piano-ripresa.md` §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R3, R4 | Le previsioni (`insights.predictions`) esistono solo per le partite `queued`, ma la TV disegna le card solo per `milling` e `completed`: «Posizione in coda», «Inizio stimato» e «Fine prevista» del `TicketCard` pubblico non compaiono mai. L'unica stima sulla TV è «Prossimo avvio» in testata (`queue_snapshot.predicted_next_start_in_minutes`, `PublicQueueViewPage.jsx:260`). | Card anche per le partite in coda e una fine stimata per quelle in molitura; da decidere con D3. |
| X2 | R13 | `PublicWeighingPage.jsx` mostra «Pesata #{id}» e «Fonte», ma `public_link_detail` non manda `id` né `source`: la scheda mostra «#» e «-». | Togliere i due campi (l'id è sequenziale e non va reso pubblico) oppure mandare la fonte. |
| X3 | R12, R13 | Il QR della TV apre la prima pesata: il cliente con tre carichi vede netto e tara di uno solo, non i kg della partita. | Mostrare i kg della partita (`portal_partita` li ha già). |
| X4 | R5 | La TV mostra le pronte senza limite, la bacheca le archivia dopo 2 giorni (vedi [UC-MOL-02](UC-MOL-02-gestire-coda.md) X1). | Allineare le due regole; da decidere con D5. |
| X5 | R16-R18 | `docs/public-queue-and-privacy.md` descrive `POST /api/v1/public-queue/unlock/` con l'anno di nascita e `views.py`; il codice usa `POST /api/v1/public/links/{token}/unlock/` con la data completa, i blocchi 5/15 e contatori condivisi con il PIN del portale. | Aggiornare il documento. |
| X6 | R12 | `public_queue`, una lettura anonima, crea le righe `PublicLink` mancanti (`PublicLink.for_weighing` fa `get_or_create`). | Creare il link quando la pesata entra in coda. |

---
id: UC-CON-06
titolo: Prenotare la molitura dalla pagina pubblica
area: Conferimento e pesate
attori: [Cliente, Ufficio, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 9
aggiornato: 2026-12-31
codice: a7df9405
---

# UC-CON-06 · Prenotare la molitura dalla pagina pubblica

## In breve
Se il titolare la accende, una pagina pubblica permette a chiunque di chiedere uno slot di molitura dal telefono, senza registrarsi. Chi prenota legge l'informativa sulla privacy, lascia nome e un recapito, e conferma con un codice ricevuto per SMS o email, oppure aspetta la conferma dell'ufficio. Con il link ricevuto vede e annulla la prenotazione. Dopo un periodo fissato i dati di contatto si cancellano.

Calendari, capienza, arrivo e collegamento alla partita sono in [UC-CON-05](UC-CON-05-prenotare-molitura.md).

## Chi lo fa e quando
- **Titolare e amministrazione**: accendono la prenotazione online e scelgono come si conferma (Regole amministrative › Prenotazioni).
- **Ufficio**: pubblica l'informativa, conferma le richieste che lo aspettano, risponde a chi è bloccato.
- **Cliente** (o chiunque): prenota dalla pagina pubblica, nei giorni prima della consegna.

## Prima di iniziare
- Almeno una linea ha un calendario attivo e la capacità indicata ([UC-CON-05](UC-CON-05-prenotare-molitura.md)).
- L'informativa sulla privacy è pubblicata (scheda «Informativa» della pagina «Prenotazioni»); il testo è del titolare, scritto con il consulente privacy.
- Per la conferma con il codice: un canale SMS o email è attivo nella configurazione degli avvisi ([UC-COM-02](../comunicazione/UC-COM-02-avvisi-cliente.md)).
- «Prenotazione online» è «Accesa».

## Come si svolge
1. La persona apre la pagina di prenotazione, sceglie la linea e il giorno e vede gli slot «Disponibile», «Pochi posti» o «Completo».
2. Sceglie uno slot, indica i kg stimati, BIO o DOP/IGP, la destinazione dell'olio («Autoconsumo», «Vendita»), il nome e un telefono o un'email, la lingua dei messaggi.
3. Legge l'informativa e spunta «Ho letto l'informativa sulla privacy (versione N)», poi preme «Prenota».
4. Riceve il codice della prenotazione (per esempio «PR-7K3Q», da dare all'arrivo) e il link per gestirla.
5. Con «Codice al contatto» riceve un codice di 6 cifre e lo scrive nella pagina entro 10 minuti; altrimenti la conferma arriva dal frantoio.
6. Dal link vede lo stato, può annullare fino a poche ore prima e, dopo l'arrivo, segue la sua partita.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Nessun canale SMS o email raggiunge il recapito | Nessun codice: conferma l'ufficio. |
| V2 | Il contatto ha già delle assenze in questa campagna | Conferma l'ufficio (R19, R22). |
| V3 | Prenotazione online spenta dopo che la persona ha prenotato | Il link funziona ancora per vedere e annullare, non per confermare con il codice. |
| V4 | Codice scaduto o perso | «Invia un nuovo codice». |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | All'inizio la prenotazione online è spenta: la pagina dice «La prenotazione online non è attiva: contatta il frantoio.» | Blocco · configurabile · decisa dall'integratore il 30/12/2026 |
| R2 | Si accende solo con un'informativa pubblicata: «Pubblica prima l'informativa sulla privacy della prenotazione.» | Blocco |
| R3 | L'informativa si pubblica per versioni (titolo, testo italiano obbligatorio, inglese facoltativo); una versione pubblicata non si modifica, se ne pubblica una nuova. Nessun testo è già scritto. | Blocco |
| R4 | Pubblicano l'informativa l'ufficio e gli amministratori. | Permesso |
| R5 | Chi prenota spunta di aver letto la versione in vigore; se nel frattempo ne esce una nuova la richiesta è rifiutata: «Conferma di aver letto l'informativa sulla privacy (la versione in vigore).» La prenotazione conserva la versione letta. | Blocco |
| R6 | La pagina mostra per slot solo «Disponibile», «Pochi posti» (resta meno di un quarto della capienza) o «Completo»: mai kg o numero delle prenotazioni altrui. | Calcolo |
| R7 | Si prenota con almeno 12 ore di preavviso e fino a 14 giorni avanti; gli slot chiusi o troppo vicini non compaiono. | Blocco · configurabile |
| R8 | Servono il nome e un telefono o un'email: «Servono il nome e un telefono o un'email.» Codice fiscale e partita IVA non si chiedono: li raccoglie l'ufficio all'arrivo. | Blocco |
| R9 | Un telefono senza prefisso è considerato italiano (+39); deve avere da 8 a 15 cifre. | Calcolo |
| R10 | Al massimo 3 prenotazioni attive con lo stesso recapito e 10 richieste all'ora dallo stesso indirizzo di rete (lo stesso telefono, o tutti i telefoni della stessa rete Wi-Fi); oltre: «Troppe richieste: riprova tra N minuti.», senza dire quale limite. | Blocco · cambiata il 29/12/2026 |
| R11 | La risposta alla richiesta è uguale per un recapito già noto e per uno nuovo. | Automatico |
| R12 | Sotto il modulo la pagina dice «Riceverai un codice per confermare la prenotazione.» se un canale SMS o email è attivo, altrimenti «La prenotazione sarà confermata dal frantoio.» | Avviso |
| R13 | «Conferma» su «Codice al contatto» (all'inizio): parte un codice di 6 cifre per SMS, se c'è il telefono e l'SMS è attivo, altrimenti per email. | Automatico · configurabile · decisa dall'integratore il 30/12/2026 |
| R14 | Il codice vale 10 minuti e ammette 5 tentativi; poi «Troppi tentativi: chiedi un nuovo codice o contatta il frantoio.» e l'ufficio è avvisato. | Blocco |
| R15 | «Invia un nuovo codice» annulla il precedente; al massimo 3 codici per prenotazione: «Hai già chiesto troppi codici: contatta il frantoio.» | Blocco |
| R16 | Oltre 300 codici al giorno in tutto, o 6 per lo stesso recapito, non parte nessun codice: conferma l'ufficio. | Automatico · decisa dall'integratore il 30/12/2026 |
| R17 | Una richiesta in attesa non occupa lo slot: se intanto lo slot si riempie, il codice giusto non basta e la conferma passa all'ufficio («Lo slot non ha più posto per questa quantità.»). | Blocco |
| R18 | Con il codice giusto la prenotazione è «Confermata». | Automatico |
| R19 | Se il recapito ha già 2 assenze nella campagna, anche col codice giusto la conferma passa all'ufficio e la pagina dice «La richiesta è arrivata al frantoio: riceverai la conferma.» | Automatico · configurabile |
| R20 | Con «Ufficio» ogni richiesta aspetta la conferma del frantoio. | Automatico · configurabile |
| R21 | Con «Automatica» la richiesta è confermata subito. | Automatico · configurabile |
| R22 | In «Automatica», un recapito con 2 o più assenze vede «Confermata» come gli altri, ma la prenotazione resta trattenuta per l'ufficio, che la conferma o la annulla; i suoi kg occupano lo slot. | Automatico · decisa dall'integratore il 30/12/2026 |
| R23 | Dal link si vedono stato, slot, linea, kg, nome e recapito mascherati («M*** R***», «+39 *** *** 12») e, dopo l'arrivo, numero e stato della partita. | Automatico |
| R24 | Dal link si annulla fino a 6 ore prima dello slot; dopo: «Troppo tardi per annullare dal link: contatta il frantoio.» Dopo l'arrivo o un'assenza non si annulla più. | Blocco · configurabile |
| R25 | Il link funziona anche con la prenotazione online spenta: si vede e si annulla, non si conferma con il codice. | Automatico |
| R26 | Messaggi al recapito: codice, conferma, promemoria del giorno prima (alle 17:00) e annullamento, quest'ultimo solo se la prenotazione era confermata. Una prenotazione trattenuta (R22) riceve gli stessi messaggi di una confermata. | Automatico · cambiata il 29/12/2026 |
| R27 | Sono messaggi di servizio: non si chiede il consenso; partono nella lingua scelta. | Automatico |
| R28 | 90 giorni dopo lo slot, le prenotazioni mai diventate partita perdono nome, recapito e link; restano stato e kg per le statistiche (controllo ogni notte). | Automatico · configurabile |
| R29 | Con la cancellazione del recapito si perdono anche le sue assenze: un'assenza più vecchia di 90 giorni non conta più, anche nella stessa campagna. | Calcolo |
| R30 | Nel registro e nelle notifiche dell'ufficio non compaiono mai nome o recapito di chi prenota: solo codice, stato e kg. | Registro |
| R31 | Per una prenotazione trattenuta il messaggio di conferma parte subito, con la risposta alla richiesta; quando poi l'ufficio la conferma non parte un secondo messaggio. | Automatico · cambiata il 29/12/2026 |
| R32 | Una prenotazione trattenuta senza arrivo diventa «Assente» come una confermata, 2 ore dopo la fine dello slot, e conta come assenza del recapito. | Automatico · cambiata il 29/12/2026 |
| R33 | Una prenotazione trattenuta offre all'ufficio «Conferma», «Registra arrivo» e «Annulla prenotazione»; il tablet della molitura vede «Registra arrivo». Se la persona arriva prima che l'ufficio l'abbia confermata, l'arrivo si registra come per una confermata. | Permesso · decisa dall'integratore il 30/12/2026 |
| R34 | Se la linea ha «Kg minimi» o «Kg massimi», sotto i kg stimati la pagina li dice con una frase per caso: «Da 100 a 5000 kg.» con tutti e due, «Fino a 5000 kg.» con il solo massimo, «Almeno 100 kg.» con il solo minimo; senza limiti non dice niente. Fuori dai limiti la richiesta è rifiutata, come in [UC-CON-05](UC-CON-05-prenotare-molitura.md) R8. | Automatico · cambiata il 30/12/2026 |

## Esempio
Oggi è lunedì 9/11 alle 18:00; preavviso 12 ore, finestra 14 giorni; il calendario apre alle 8:00. Gli slot prima delle 6:00 di martedì sono troppo vicini: il primo prenotabile è martedì 10/11 alle 8:00. L'ultimo giorno prenotabile è lunedì 23/11.
La persona prenota martedì 10/11 alle 15:00: può annullare dal link fino alle 9:00 di martedì (6 ore prima). Riceve il codice alle 18:02 e deve scriverlo entro le 18:12.

## Che cosa resta registrato
- La prenotazione con la versione dell'informativa letta e il momento della presa visione.
- I messaggi inviati (tipo, canale, esito), mai il testo o il recapito; i codici solo come impronta non leggibile.
- Nel «Registro attività»: richiesta, codici sbagliati, conferme, annullamenti, anonimizzazioni, con codice, stato e kg. Queste voci si cancellano da sole dopo «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Prenotazione online» (Regole amministrative › Prenotazioni) | «Spenta» | Pagina pubblica aperta o chiusa (R1) |
| «Conferma» (Regole amministrative › Prenotazioni) | «Codice al contatto» | Come si conferma (R13, R20, R21) |
| «Finestra prenotabile (giorni)» (Regole amministrative › Prenotazioni) | 14 (da 1 a 365) | R7 |
| «Preavviso minimo (ore)» (Regole amministrative › Prenotazioni) | 12 (da 0 a 720) | R7 |
| «Annullamento dal link fino a (ore prima)» (Regole amministrative › Prenotazioni) | 6 (da 0 a 720) | R24 |
| «Assenze dopo cui conferma l'ufficio» (Regole amministrative › Prenotazioni) | 2 (da 1 a 50) | R19, R22 |
| «Conservazione (giorni dopo lo slot)» (Regole amministrative › Prenotazioni) | 90 (da 1 a 3650) | R28, R29 |

## Casi d'uso collegati
- [UC-CON-05 · Prenotare la molitura](UC-CON-05-prenotare-molitura.md): calendari, capienza, arrivo.
- [UC-COM-02 · Avvisare il cliente](../comunicazione/UC-COM-02-avvisi-cliente.md): canali e modelli dei messaggi.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): le richieste da confermare.
- [UC-CLI-04 · Consensi e dati personali](../clienti/UC-CLI-04-consensi-privacy.md): dati personali e conservazione.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Volete aprire la prenotazione ai clienti dalla pagina pubblica? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 25 del piano di ripresa): il titolare può cambiarla. È spenta finché il titolare non la accende (R1). |
| D2 | Come preferite confermare: codice al recapito, ufficio o automatica? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 25 del piano di ripresa): il titolare può cambiarla. Oggi: codice, e l'ufficio senza canale (R13, R20, R21). Il fornitore SMS o email è la domanda D6 di UC-COM-02. |
| D3 | Dopo 2 assenze nella campagna deve confermare l'ufficio? Va bene che con il codice la persona veda che la sua richiesta aspetta il frantoio, mentre agli altri arriva subito la conferma? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 25 del piano di ripresa): il titolare può cambiarla. R19, R22. |
| D4 | 12 ore di preavviso, 14 giorni di finestra e annullamento fino a 6 ore prima vanno bene? | Titolare, Ufficio | R7, R24. |
| D5 | 300 codici al giorno in tutto e 6 per recapito sono limiti adatti al vostro numero di clienti? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 25 del piano di ripresa): il titolare può cambiarla. |
| D6 | L'informativa la pubblica solo il titolare, o anche l'ufficio? | Titolare | Oggi anche l'ufficio (R4). |
| D7 | Va bene che le assenze si dimentichino dopo 90 giorni? | Titolare | Con la conservazione a 90 giorni si perdono (R29). |
| D8 | Il programma ora fa così: una prenotazione trattenuta per le assenze si può registrare all'arrivo, anche dal tablet, senza che l'ufficio l'abbia confermata prima (R33). Va bene, o l'arrivo di chi ha già delle assenze lo deve registrare l'ufficio? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 72 del piano di ripresa): il titolare può cambiarla. Prima il tablet non vedeva «Registra arrivo» su queste prenotazioni, mentre alla persona erano state date come confermate (R22). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/booking.py` (`request_public`, `public_availability`, `availability_of` con `LIMITED_SHARE=0.25`, `check_time`, `_contact`, `normalize_phone` con `PHONE_RE`, `effective_mode`, `is_held`, `public_status`, `verify` con `VERIFICATION_TTL=10 min` e `VERIFICATION_ATTEMPTS=5`, `resend_code` con `VERIFICATION_CODES_PER_BOOKING=3`, `verification_cap`, `ACTIVE_PER_CONTACT=3`, `cancel_by_customer`, `publish_notice`, `purge_retention`, `send_reminders`, `_history`).
- Messaggi: `services/booking_notices.py` (`EVENT_VERIFICATION`, `EVENT_CONFIRMED`, `EVENT_REMINDER`, `EVENT_CANCELLED`, `channel_for`; `_still_wanted` accetta una trattenuta per conferma e promemoria). Conferma da `_confirm_locked` e, per una trattenuta, da `request_public`; `confirm` di una trattenuta chiama `_confirm_locked(notify=False)`. `send_reminders` e `mark_no_shows` filtrano `Q(status=confirmed) | HELD` e ricontrollano con `_answered_confirmed`.
- Viste e payload: `views/booking.py` (`PublicBookingView`, `PublicAvailabilityView`, `PublicBookingDetailView`, `PublicBookingVerifyView`, `PublicBookingResendView`, `PublicBookingCancelView`, tutte su `PublicBookingApiView` con `ThrottleFirstMixin` e, da a12780c5, il `NoStoreMixin` di `views/archive.py`; `BookingEnabled`, `BookingTokenRequired`); `public_payloads.booking_info`, `booking_created`, `booking_public`, `booking_awaiting`.
- Azioni di una trattenuta (R33, b54eb399): `services/booking.allowed_actions` restituisce `confirm`, `check_in`, `cancel` quando `is_held`; `check_in` accetta una trattenuta (`services/booking.py:1465`); i pulsanti in `features/booking/BookingDayTab.jsx` e `BookingFlyout.jsx` seguono `allowed_actions` e, per l'arrivo, `booking.checkin` (QUEUE_OPERATORS). Test `test_booking.py`.
- Limiti: `config/settings.py` (`public_booking` 10/hour per IP del client, `PublicBookingRateThrottle(ClientIPRateThrottle)` in `oilmill/throttling.py:51-55`; il limite per recapito risponde con lo stesso `Throttled` e `Retry-After` di un'ora, `views/booking.py:410-417`; la pagina dice l'attesa con `lib/api.throttledMessage`, `offline.throttled.*`, 94efb140, e `booking.errors.throttled` solo senza `Retry-After`; `public_booking_read` 120/min, `public_unlock` 10/min, `BOOKING_VERIFICATIONS_PER_DAY=300`, `BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY=6`); controllo dell'informativa in `services/policy_sections._booking_checks`.
- Politica: sezione `booking` di `AdminPolicy` (default in `models.py`), vincolo `admin_policy_booking_limits`.
- Conservazione del registro (ce8cc93b): gli eventi `booking.*` sono tra i `TECHNICAL_EVENT_TYPES` di `oilmill/audit_retention.py` (`audit_history_days`, default 400); `booking_calendar.*`, `booking_closure.*` e `privacy_notice.published` sono regolatori, mai cancellati.
- UI: `apps/web-ui/src/features/booking/PublicBookingPage.jsx` (limiti di kg della linea: da 2a4e97d4 senza i decimali dell'API «100.000»; da a110b7fa `kgLimits` con `formatNumber(…, { maximumFractionDigits: 3 })` sceglie `booking.public.kg_limits_range`, `kg_limits_max` o `kg_limits_min`, e niente senza limiti, al posto di `kg_limits` con «—» per il limite mancante; test in `features/booking/__tests__/booking.test.jsx`, E2E `tests/e2e/bookings.spec.js` PR-3 con il solo massimo, ddfc34d8; rifiuto `services/booking.check_kg`, 400 `kg_out_of_range`), `PublicBookingManagePage.jsx`, `PrivacyNoticesTab.jsx`, `BookingPolicyPanel.jsx`.
- Test: `apps/backend/oilmill/tests/test_booking.py` (`test_a_held_booking_gets_the_confirmation_and_the_reminder_of_any_other_contact_once`, `test_a_held_booking_nobody_arrives_for_becomes_absent`), `test_booking.py`; E2E `tests/e2e/bookings.spec.js`.
- Specifica: `docs/specs/parere-ondata-h.md` §3; decisione 25 in `docs/piano-ripresa.md` §4. Domande per il consulente privacy (base giuridica dei messaggi, testo dell'informativa, 90 giorni, conteggio delle assenze via HMAC) in `parere-ondata-h.md` §3.6 e `piano-ripresa.md` §7.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R22, R26 | Una prenotazione trattenuta (`is_held`) è mostrata «Confermata», ma non riceve né il messaggio di conferma (inviato solo da `_confirm_locked`) né il promemoria (`send_reminders` filtra `status=confirmed`), e non diventa mai «Assente» (`mark_no_shows` guarda solo `confirmed`). La persona si accorge della differenza, contro la decisione 25 («riceve la stessa risposta degli altri»). **Risolta in 6a0e8de il 29/12/2026**: la trattenuta riceve la conferma con la risposta e il promemoria, diventa «Assente» come le altre, e la conferma successiva dell'ufficio non manda un secondo messaggio (R26, R31, R32). | Inviare conferma e promemoria anche alle trattenute, e segnarle assenti; D3. |
| X2 | R19 | In «Codice al contatto», dopo il codice giusto un recapito con assenze resta `pending_verification` con `awaiting = office`, mentre gli altri diventano `confirmed`: la risposta rivela lo storico. La decisione 25 copre solo la modalità automatica; B-04 parla della sola richiesta. | Decidere con D3: trattenere come in automatica, oppure accettare la differenza. |
| X3 | R19, R22 | La specifica §3.2 punto 4 dice «oltre `booking_no_show_limit` (2) assenze»; il codice usa `>=` (bastano 2). L'etichetta «Assenze dopo cui conferma l'ufficio» va con il codice. | Allineare specifica o codice; D3. |
| X4 | R12 | `booking_info` non manda la modalità di conferma: la pagina promette il codice ogni volta che un canale è attivo, anche con «Ufficio» o «Automatica», o con un recapito che quel canale non raggiunge (solo email con il solo SMS attivo). | Mandare la modalità effettiva e scegliere il testo da quella. |
| X5 | R29 | `purge_retention` svuota anche gli HMAC delle prenotazioni `no_show`: `_history` non le conta più, anche se la campagna non è finita. La specifica §3.2 punto 9 non lo dice. | Conservare gli HMAC delle assenze fino a fine campagna, o accettarlo; D7 e consulente privacy. |
| X6 | R4 | `PrivacyNoticeListView` usa `booking.manage` (STAFF): l'ufficio pubblica nuove versioni dell'informativa, che la specifica attribuisce al titolare con il consulente. | Spostare la pubblicazione su ADMINS (`booking.policy`); D6. |
| X7 | R34 | Con un solo limite di kg sulla linea la frase sotto i kg stimati dice «Da — a 5000 kg.» o «Da 100 kg a —.» (`booking.public.kg_limits` con `kgLimit` che dà «—», `features/booking/PublicBookingPage.jsx:22` e `:190`): si legge male. **Risolta in a110b7fa il 30/12/2026**, come dice la Proposta: «Fino a 5000 kg.», «Almeno 100 kg.» e, con i due limiti, «Da 100 a 5000 kg.» (con «kg» una volta sola); senza limiti nessuna frase (R34). | Una frase per caso: «Fino a 5000 kg.», «Almeno 100 kg.», «Da 100 kg a 5000 kg.». |

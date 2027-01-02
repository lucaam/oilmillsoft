---
id: UC-COM-01
titolo: Il portale del cliente dal QR
area: Comunicazione con clienti e ufficio
attori: [Cliente, Ufficio]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-COM-01 · Il portale del cliente dal QR

## In breve
Ogni ricevuta di conferimento ha un QR. Chi lo inquadra con il telefono apre la **scheda pubblica della pesata**: dati essenziali e nome mascherato, visibili a chiunque abbia il QR. La TV della coda mostra un QR diverso, della partita, che non porta all'area cliente.

Con il **PIN di 6 cifre** stampato sulla copia cliente della ricevuta, il cliente apre l'**«Area cliente»**: lo stato della partita, le pesate, l'olio, gli addebiti e la consegna. Serve a seguire la lavorazione senza telefonare in ufficio.

## Chi lo fa e quando
- **Cliente**: dal proprio telefono, senza account, da quando riceve la ricevuta fino a qualche settimana dopo il ritiro.
- **Ufficio** (anche amministratori e titolare): stampa la ricevuta con il PIN, e sblocca l'accesso quando il cliente sbaglia troppe volte.
- **Chiunque guardi la TV della coda**: vede il QR di ogni partita, che apre solo la pagina della partita (R35), mai la scheda della ricevuta né l'area cliente.

## Prima di iniziare
- La pesata ha un cliente ed è del conto terzi.
- L'ufficio ha stampato la «Copia cliente (con PIN)» della ricevuta (vedi [UC-CON-04](../conferimento/UC-CON-04-ricevuta-conferimento.md)).

## Come si svolge
1. Il cliente inquadra il QR della ricevuta. Si apre la «Scheda pubblica della pesata»: data e ora, stato, numero in coda, netto, tara, codice cliente e nome mascherato (per esempio «M*** R***»), inizio e fine previsti.
2. Sotto, nel riquadro «Area cliente», scrive il «PIN della ricevuta» e preme «Apri l'area cliente».
3. Vede il titolo «Partita n. 12 – campagna 2026/27», il codice cliente con il nome mascherato e il numero della ricevuta.
4. Vede a che punto è la partita: «Conferito», «In coda», «In molitura», «Pronto», «Ritirato».
5. Vede l'«Olio» (kg, litri, resa, data di fine molitura), le «Pesate» (data e ora, lordo, cassoni, tara, netto, provenienza, «Validata» o «Da validare»), gli «Addebiti» e la «Consegna».
6. Con «Scarica la ricevuta» ottiene il PDF della ricevuta.
7. Con «Esci» chiude l'area cliente.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La pesata non è ancora in una partita | L'area mostra solo quella pesata e la scritta «La pesata non è ancora in una partita.» |
| V2 | Il cliente sbaglia il PIN | Il messaggio dice quanti tentativi restano; dopo troppi errori l'accesso si blocca (R8-R10). |
| V3 | L'ufficio ristampa la copia cliente | Nasce un PIN nuovo: il vecchio non vale più e chi era dentro deve rimettere il PIN. |
| V4 | L'ufficio usa «Rigenera link pubblico» dalla pagina «Pesate» | Il sistema chiede prima conferma (R39). Poi il vecchio QR non funziona più e il PIN viene cancellato: serve una nuova copia cliente (R32). |
| V5 | Il link è scaduto | La pagina dice «Link scaduto o revocato: chiedi una nuova ricevuta all'ufficio.» |
| V6 | Pesata o partita del conto proprio | L'area cliente non si apre e la copia cliente non si stampa (R29). |
| V7 | Dalla scheda pubblica si preme «Mostra il nome del cliente» | Si apre «Sblocco nome pubblico»: con la data di nascita completa del cliente si vede il suo nome intero (R30). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Chiunque abbia il QR vede la scheda pubblica senza PIN: data e ora, stato, numero in coda, netto, tara, codice cliente, nome mascherato, inizio e fine previsti. Niente altro: né il numero interno della pesata né la fonte. | Permesso · cambiata il 30/12/2026 |
| R2 | La scheda pubblica non mostra mai nome completo, codice fiscale, partita IVA, telefono o indirizzo. | Permesso |
| R3 | L'area cliente si apre solo con il PIN di 6 cifre stampato sulla copia cliente della ricevuta. | Permesso |
| R4 | Il PIN vale solo sul QR della sua ricevuta: il PIN della ricevuta di una pesata non apre il QR di un'altra pesata, anche della stessa partita. | Blocco |
| R5 | Ogni stampa della «Copia cliente (con PIN)» crea un PIN nuovo; il PIN stampato prima smette di funzionare. | Automatico |
| R6 | La «Copia frantoio (senza PIN)» non cambia il PIN del cliente. | Automatico |
| R7 | Un PIN che non è di 6 cifre si rifiuta con «Il PIN è di 6 cifre.» e non conta come tentativo. | Blocco |
| R8 | Ogni PIN sbagliato è un tentativo; il messaggio dice quanti ne restano prima del blocco: «PIN non corretto. Ancora 3 tentativi prima del blocco.» | Blocco |
| R9 | Al 5° e al 10° tentativo sbagliato l'accesso si blocca per 1 ora, anche con il PIN giusto. | Blocco |
| R10 | Al 15° tentativo sbagliato l'accesso è disattivato finché l'ufficio non ristampa la copia cliente o rigenera il link: «Accesso bloccato per questa ricevuta: rivolgiti all'ufficio per una nuova ricevuta.» | Blocco |
| R11 | I tentativi sbagliati si sommano per tutta la vita del link: entrare con il PIN giusto non li azzera. Li azzerano solo un PIN nuovo (ristampa della copia cliente) o un link nuovo. | Calcolo |
| R12 | I tentativi sbagliati del PIN e quelli della data di nascita (R30) si sommano insieme. | Calcolo |
| R13 | Dallo stesso dispositivo si fanno al massimo 10 tentativi al minuto, tra PIN e data di nascita, anche su un QR falso o scaduto; oltre compare quanto aspettare, per esempio «Troppe richieste: riprova tra 42 secondi.» (senza l'attesa: «Troppe richieste da questo dispositivo: riprova tra un minuto.»). Il blocco di un'ora per i PIN sbagliati (R9) ha il suo messaggio. | Blocco · cambiata il 30/12/2026 |
| R14 | Quando un link si blocca o si disattiva, l'ufficio riceve la notifica «Link di una ricevuta bloccato» e il conteggio «Link bloccati» cresce (vedi [UC-COM-03](UC-COM-03-notifiche-ufficio.md)). | Automatico |
| R15 | Dopo il PIN giusto l'area resta aperta 30 minuti, solo in quella scheda del browser; poi chiede di nuovo il PIN: «Sessione terminata: inserisci il PIN dell'ultima ricevuta.» | Automatico |
| R16 | Una ristampa della copia cliente o un link nuovo chiudono subito ogni area cliente aperta con il PIN precedente. | Automatico |
| R17 | L'area cliente mostra tutta la partita della pesata: tutte le sue pesate, l'olio, gli addebiti e la consegna. | Permesso |
| R18 | L'area cliente non mostra mai: nome completo, codice fiscale, partita IVA, telefono, email, indirizzo, terreni, crediti, saldo, pagamenti, documenti fiscali, fascicolo, correzioni dell'olio, botti. | Permesso |
| R19 | Gli addebiti si mostrano IVA inclusa, con «di cui IVA» e la scritta «Provvisori» o «Definitivi». | Calcolo |
| R20 | La consegna mostra l'importo in denaro dovuto alla consegna, IVA inclusa; non dice se poi è stato pagato. | Calcolo |
| R21 | Con l'olio lasciato in deposito la consegna mostra «In deposito» e i kg rimasti nel frantoio; altrimenti «Restituito». | Calcolo |
| R22 | Olio, litri e resa sono quelli in vigore sulla molitura, già corretti se c'è stata una correzione; lo storico delle correzioni non si vede. | Calcolo |
| R23 | Inizio e fine previsti si mostrano per le partite «In coda». Per una partita «In molitura» la scheda pubblica e l'area cliente mostrano invece da quando mola («In molitura» «dalle 10:15») e la «Fine prevista», che è l'inizio più la durata media di una molitura, mai prima di adesso; se la pagina resta aperta e quell'ora passa, la fine diventa «A momenti». Per una partita non ancora in coda non c'è previsione. | Calcolo · cambiata il 29/12/2026 |
| R24 | Finché la partita è registrata, in coda o in molitura, l'area si aggiorna da sola ogni 60 secondi. | Automatico |
| R25 | La ricevuta scaricata dall'area cliente è in A4, con il nome mascherato e senza PIN, nella lingua in cui è mostrata la pagina (italiano o inglese). | Automatico |
| R26 | Il link del QR vale finché la partita non è ritirata, e poi per altri 30 giorni; per una pesata che non entra mai in una partita vale 60 giorni da quando il link è nato. | Blocco |
| R27 | I 30 giorni dopo il ritiro si contano dall'ultima modifica della partita, non dal giorno del ritiro. | Calcolo |
| R28 | Ristampare la ricevuta di un link scaduto crea un QR nuovo: quello sulla carta precedente non funziona più. | Automatico |
| R29 | Per le pesate e le partite del conto proprio non esistono area cliente, PIN né copia cliente: il sistema risponde «Partita conto proprio: … esistono solo per le partite conto terzi.» | Blocco |
| R30 | Chi conosce la data di nascita completa del cliente vede il suo nome intero dalla scheda pubblica, con «Mostra il nome del cliente». | Permesso |
| R31 | «Rigenera link pubblico» lo usano ufficio, amministratori e titolare, dalla pagina «Pesate». | Permesso |
| R32 | Rigenerare il link cancella anche il PIN: finché non si ristampa la copia cliente, l'area dice «Questa pesata non ha ancora un PIN: chiedi la ricevuta all'ufficio.» | Automatico |
| R33 | Se si cambia il cliente di una pesata che ne aveva già uno, il sistema crea un link nuovo per quella pesata e cancella il PIN: il QR e il PIN stampati per il cliente precedente non aprono più né la scheda né l'area cliente. Per il nuovo cliente serve una nuova copia cliente. Assegnare il primo cliente non cambia il link. | Automatico · cambiata il 29/12/2026 |
| R34 | Restano nel «Registro attività» ogni apertura riuscita dell'area cliente, ogni sblocco del nome e ogni blocco, con il numero della pesata e il codice cliente; mai il PIN. Sono voci tecniche: si cancellano dopo 400 giorni, come i link rigenerati (vedi [UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md) R45). | Registro · cambiata il 29/12/2026 |
| R35 | Il QR della TV apre la pagina «La tua partita in coda»: numero della partita e campagna, stato («In coda», «In molitura», «Pronta»), kg di olive, codice cliente e nome mascherato, attesa e orari previsti; per una partita in molitura solo la «Fine molitura prevista». Si aggiorna da sola ogni 30 secondi; se un aggiornamento non riesce compare «Dati non aggiornati: ultima lettura alle …». Non ha PIN, area cliente, ricevuta né sblocco del nome. | Permesso · cambiata il 29/12/2026 |
| R36 | Quando la partita esce dalla TV (ritirata o chiusa), il QR della TV mostra «La partita non è più in coda» e rimanda alla ricevuta. | Automatico · cambiata il 29/12/2026 |
| R37 | Il link degli avvisi al cliente (per esempio «olio pronto») è quello della ricevuta della partita stampata per ultima come copia cliente, cioè quella con il PIN che il cliente ha in mano. Se nessuna copia cliente è stata stampata, è il link della prima pesata della partita. | Automatico · cambiata il 29/12/2026 |
| R38 | Dallo stesso indirizzo di rete le pagine pubbliche (scheda della pesata e suo QR, area cliente, ricevuta, pagina della partita della TV) si possono aprire o aggiornare al massimo 120 volte al minuto, contando anche le aperture con un QR falso o scaduto; oltre, la pagina non si carica finché non passa il minuto. Gli aggiornamenti automatici (R24, R35) restano molto sotto il limite. | Blocco · configurabile · cambiata il 30/12/2026 |
| R39 | «Rigenera link pubblico» chiede conferma: «Nuovo QR: il vecchio smette di funzionare e il PIN viene cancellato. Ristampa la copia per il cliente per darne uno nuovo.». | Conferma |

## Esempio
Tentativi su una ricevuta, con un PIN nuovo appena stampato:

| Momento | Che cosa succede | Errori contati |
|---|---|---|
| Lunedì | Il cliente sbaglia 4 volte («Ancora 1 tentativo prima del blocco»), poi entra con il PIN giusto | 4 |
| Martedì | Sbaglia una volta: è il 5° errore, l'accesso si blocca per un'ora | 5 |
| Martedì, un'ora dopo | Sbaglia altre 5 volte: nuovo blocco di un'ora | 10 |
| Mercoledì | Altri 5 errori: l'accesso è disattivato, l'ufficio riceve la notifica | 15 |
| Mercoledì | L'ufficio ristampa la copia cliente: nuovo PIN, errori azzerati | 0 |

## Che cosa resta registrato
- Nel «Registro attività»: le aperture dell'area cliente e gli sblocchi del nome (fatti da un «anonimo»), i blocchi con il numero di errori, i link rigenerati con chi li ha rigenerati, per 400 giorni; le ricevute stampate, senza scadenza.
- Il PIN non si conserva mai in chiaro: neanche l'ufficio può rileggerlo, solo ristamparne uno nuovo.

## Casi d'uso collegati
- [UC-CON-04 · Stampare la ricevuta di conferimento](../conferimento/UC-CON-04-ricevuta-conferimento.md): dove nascono il QR e il PIN.
- [UC-MOL-03 · Mostrare la coda ai clienti](../molitura/UC-MOL-03-coda-pubblica.md): la TV mostra il QR della partita (R35).
- [UC-COM-02 · Avvisare il cliente](UC-COM-02-avvisi-cliente.md): il messaggio «olio pronto» contiene il link a questa pagina.
- [UC-COM-03 · Notifiche per l'ufficio](UC-COM-03-notifiche-ufficio.md): la notifica dei link bloccati.
- [UC-PAG-02 · Calcolare gli addebiti della partita](../pagamenti/UC-PAG-02-addebiti-partita.md) e [UC-OLI-01 · Consegnare l'olio al cliente](../olio/UC-OLI-01-consegnare-olio.md): da dove vengono addebiti e consegna.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il programma ora fa così: la TV ha un QR della partita che non apre l'area cliente (R35), e il messaggio «olio pronto» porta alla ricevuta stampata per ultima come copia cliente (R37); il PIN vale sempre solo sul QR della sua ricevuta (R4). Va bene? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 43 del piano di ripresa): il titolare può cambiarla. Prima TV e messaggio usavano il QR della prima pesata, dove il PIN di un'altra ricevuta della partita non entrava. |
| D2 | Volete che il cliente veda nell'area anche quanto ha già pagato e quanto gli resta da pagare? | Titolare | Oggi vede gli addebiti e l'importo della consegna, ma non i pagamenti né il saldo (R18, R20). |
| D3 | È giusto che gli errori sul PIN si sommino per sempre, anche dopo un accesso riuscito? | Titolare | Un cliente che sbaglia spesso finisce disattivato anche se ogni volta poi entra (R11). |
| D4 | Quando un cliente è bloccato, preferite ristampare la copia cliente o rigenerare il link? | Ufficio | Tutte e due lo sbloccano, ma rigenerare cambia anche il QR e richiede comunque una nuova copia cliente (R10, R32). |
| D5 | Serve ancora lo sblocco del nome con la data di nascita, ora che c'è il PIN? | Titolare | Chi conosce la data di nascita vede il nome completo (R30), e i suoi errori consumano i tentativi del PIN (R12). |
| D6 | Il programma ora fa così: cambiando il cliente di una pesata, QR e PIN già stampati smettono di funzionare e serve una nuova copia cliente (R33). Va bene? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 43 del piano di ripresa): il titolare può cambiarla. Prima il vecchio PIN apriva l'area, che mostrava la partita del nuovo cliente. |
| D7 | 30 giorni dopo il ritiro e 60 giorni per una pesata mai entrata in partita sono tempi giusti? | Titolare | Dopo, il QR della ricevuta non si apre più (R26). |

<!-- tecnico -->
## Riferimenti tecnici
- Scheda pubblica: `public_link_detail`, `public_link_qr`, `public_link_unlock` in `apps/backend/oilmill/views/profile_public.py` (`GET /api/v1/public/links/<token>/`, `.../qr/`, `POST .../unlock/` con `birth_date`); payload a lista chiusa, `mask_customer_name` in `public_payloads.py`. Dal commit 6e8c1216 i rifiuti hanno un `code`: 404 `not_found` e 410 `link_gone` (`_valid_link_or_error`), e per lo sblocco del nome 400 `invalid_date`, 429 `too_many_attempts` (con `disabled: true` al 15° errore), 404 `unlock_unavailable`, 403 `birth_date_mismatch`.
- Area cliente: `services/portal.py` (`unlock`, `portal_data`, `receipt_pdf`, `record_lockout`, `locked_links_count`; costanti `UNLOCK_MAX_FAILURES=5`, `UNLOCK_LOCKOUT=1h`, `UNLOCK_MAX_TOTAL_FAILURES=15`, `ETA_CACHE_SECONDS=15`); `views/portal.py` (`POST .../pin/`, `GET .../portal/`, `GET .../portal/receipt/?fmt=&lang=`, sempre `Cache-Control: no-store`, dal commit a12780c5 con `NoStoreMixin` di `views/archive.py`, lo stesso delle altre viste); `permissions.PortalKeyRequired` (header `X-Portal-Key`).
- PIN e chiave: `services/pins.py` (`issue_pin` con `make_password`, `PORTAL_KEY_MAX_AGE=30*60`, firma `TimestampSigner` su id, token, `pin_issued_at` e hash). Validità del link: `PublicLink.is_valid` (`VALID_AFTER_PICKUP_DAYS=30` su `ticket.updated_at`, `VALID_WITHOUT_TICKET_DAYS=60` su `created_at`), `PublicLink.reissue`.
- Conto proprio: `services/partita.require_third_party_weighing` (409 `own_partita_not_supported`) in `unlock`, `portal_data`, `receipt_pdf` e nella copia cliente di `services/receipts.print_receipt`.
- Throttle: `PublicUnlockRateThrottle`, scope `public_unlock`, `OILMILL_THROTTLE_PUBLIC_UNLOCK` (default `10/min`), condiviso tra PIN e data di nascita. Letture anonime (R38, commit a6082624): `PublicReadRateThrottle` in `DEFAULT_THROTTLE_CLASSES`, scope `public_read`, `OILMILL_THROTTLE_PUBLIC_READ` (default `120/min`) per IP del client, solo GET anonimi (le viste del portale non autenticano mai: contano anche gli utenti collegati; le altre non contano le sessioni) delle viste senza throttle proprio (`public_link_detail`, `public_link_qr`, `PortalDetailView`, `PortalReceiptView`, `PortalDisplayView`, `PortalDisplayQrView`, `public_queue`); 429 con il testo di `errors._throttled_detail`. Dal commit a9fa1778 le viste di `views/portal.py` (`PortalView`) usano `throttling.ThrottleFirstMixin`, lo stesso `initial` delle pagine pubbliche della prenotazione: i throttle vengono prima dei permessi (`PortalLinkValid`, `PortalKeyRequired`, `DisplayTokenRequired`), quindi anche un token falso (404), scaduto (410) o una chiave mancante (401) contano nel limite (R13, R38); prima no. Test `test_the_tv_pages_count_a_forged_or_gone_token_in_the_public_reads` in `test_throttling.py`.
- QR della TV (R35, R36): `services/portal.display_tokens` e `display_data` (id della partita firmato, salt `oilmill.partita-display`, mai un `PublicLink`; `DISPLAY_STATUSES` = registrata, accettata, in coda, in molitura, completata; fuori 410 `link_gone`, firma errata 404 `not_found`), viste `views/portal.PortalDisplayView` e `PortalDisplayQrView` (`GET /api/v1/public/partite/<token>/`, `.../qr/`; dal commit 58f88328 il token si verifica nel permesso `permissions.DisplayTokenRequired`, con `services/portal.display_ticket`, e la partita resta in `request.display_ticket`; stesse risposte 404 `not_found` e 410 `link_gone`); `views/profile_public.public_queue`; UI `pages/PublicPartitaPage.jsx` (`REFRESH_MS = 30000`), testi `locales/it/public_partita.json`.
- Link degli avvisi (R37): `services/notices.portal_url` (link valido con il `pin_issued_at` più recente tra le pesate della partita, altrimenti `first_weighing`).
- Cambio di cliente (R33): `services/pins.customer_changed` (restituisce `True` se ha rigenerato), chiamato da `services/weighings.assign_customer` ed `edit` quando `previous_customer_id` non è nullo e diverso; `PublicLink.reissue`, audit `public_link.reissued` con `cause: customer_changed`; le risposte di `assign-customer` e del PATCH portano `public_link_reissued` (introdotto nel merge d9929502 di integ/batch3, test `test_pins.py`), che `weighingModel.linkReissued` usa per offrire la ristampa.
- Rigenerazione: `WeighingViewSet.reissue_public_link` (`roles_required(*STAFF)`), UI `pages/WeighingsPage.jsx` (`canReissue` = `perms.price`; dal commit 21c16ee3 `confirm` con `weighings_reissue.description` e il fuoco su «Annulla»). Revoca (`revoked_at`) solo dall'admin di Django.
- UI: `pages/PublicWeighingPage.jsx` (da 4827d380 senza il riquadro «Pesata #id», da 25eeb220 senza la «Fonte», X4), `pages/PublicUnlockPage.jsx`, `features/portal/` (`usePortal.js`: refresh 60 s per `registered|accepted|queued|milling`; chiave in `sessionStorage` `oilmill-portal:<token>`; dal commit 13bb2d4d il rifiuto di «Scarica la ricevuta» è separato dall'errore di lettura e legato al token, così il refresh non lo cancella; dal commit c757ad46 la fine della sessione lo toglie, e dopo il refresh si vede «link scaduto o revocato» invece del rifiuto vecchio).
- Da f64fee8f (#102) `<Portal key={token}>`: aprendo un altro link il portale riparte da zero, e il rifiuto torna uno stato semplice (`usePortal.js`, `PortalDetails.jsx`, `PublicPartitaPage.jsx`, `PublicWeighingPage.jsx`).
- Previsioni: `services/insights.build_operations_insights` produce previsioni per `STATUS_QUEUED` e, dal commit 5ae6bcc0, per `STATUS_MILLING` (`estimated_start_at` = inizio reale, `estimated_end_at` = inizio + durata media, mai prima di adesso, `estimated_wait_minutes` 0, `status`); `services/portal._prediction` le passa per `WAITING_STATUSES` (registrata, accettata, in coda, in molitura). `PublicWeighingPage.jsx` e `features/portal/PortalDetails.jsx` mostrano inizio e fine per una partita in coda; in molitura, dal commit 66ef71a1, «In molitura» con `milling_since` («dalle HH:MM») al posto dell'inizio, e dal commit bc33fccd una fine già passata come `public_queue.ending_soon` («A momenti»); `PublicPartitaPage.jsx` in molitura solo la fine e l'avviso `public_partita.stale` (commit 1afa8aeb).
- Attese e blocchi: `lib/api.throttledMessage` (commit 94efb140) dà «Troppe richieste: riprova tra N secondi» per un 429 `throttled` con `Retry-After`, usato da `features/portal/usePortal.js` prima di `portal.errors.throttled`; un 429 `pin_locked` tiene il suo testo (900a9b22).
- Test: `apps/backend/oilmill/tests/test_portal.py`, `test_public_links.py`, `test_public_privacy.py`, `test_public_decimals.py`; E2E `tests/e2e/portal.spec.js`, `public-access.spec.js`, `public-unlock.spec.js`.
- Specifiche: `docs/specs/fase-2-funzioni-competitor.md` F4 e F5 (rischio noto D4: token del QR visibile in TV). Il documento `docs/public-queue-and-privacy.md` era superato a 3d385a0 (anno di nascita, `/public-queue/unlock/`, `views.py`); dal commit bfb76946 descrive la data completa e `POST /api/v1/public/links/<token>/unlock/`.
- Log di accesso (commit 629e8b80, `docs/go-live.md` §5): nginx scrive il percorso senza query string e con il token dei percorsi pubblici mascherato (`/api/v1/public/links/***/qr/`), il referer senza query string; daphne non scrive un log di accesso (`--access-log /dev/null`). Dal commit ec209cf5 anche il proxy pubblico d'esempio (`infra/reverse-proxy/nginx.public-queue.conf.example`) maschera così il suo log. Log del backend (commit 0ff1f1b3, 15a19056): il filtro `oilmill.log_redaction.RedactPublicTokens` sull'handler `console` (anche per `django.request` e `django.server`) sostituisce con `***` il token dei percorsi `/public/links/`, `/public/partite/` e `/public/booking/` e i parametri `t` e `token`, nel messaggio già composto e nel traceback; test `test_log_redaction.py`.
- La base giuridica dello sblocco con data di nascita è una questione per il consulente privacy (piano-ripresa §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R4, D1 | PIN e contatori sono per pesata (`PublicLink` uno a uno con `Weighing`), ma TV (`profile_public.public_queue`) e messaggio «olio pronto» (`notices.portal_url`) usano il link della prima pesata. Il cliente con la ricevuta di una pesata successiva non entra da quel link, e i suoi errori bruciano i tentativi della prima pesata. **Risolta in 908b05c e 3b6760c il 29/12/2026.** Il messaggio usa il link dell'ultima copia cliente stampata (seconda opzione, 3b6760c). Scarto per la TV (908b05c): non usa più nessun link di ricevuta, ma un token firmato della partita con la sua pagina `/public/partita` (aefa2b68), senza PIN. Da confermare con D1. | Accettare sul link di una pesata il PIN di ogni pesata della stessa partita, oppure usare nel messaggio il link dell'ultima copia cliente stampata; da decidere con D1. |
| X2 | R27 | `PublicLink.is_valid` conta i 30 giorni da `ticket.updated_at` (`auto_now`): ogni salvataggio successivo della partita ritirata allunga la validità. | Contare dalla consegna (`OilSettlement.delivered_at`) o dal passaggio a `collected`. |
| X3 | R33, D6 | `services/weighings.assign_customer` ed `edit` (e il percorso invalida, cambia cliente, rivalida) non toccano `PublicLink`: il PIN stampato per un cliente apre la partita di un altro. **Risolta in 22cca4a il 29/12/2026** con `reissue` (seconda opzione): anche il QR stampato smette di mostrare i dati mascherati del nuovo cliente. Resta X7. | Al cambio di cliente cancellare il PIN (`pin_hash`) o chiamare `reissue`, con audit. |
| X4 | R1 | `PublicWeighingPage.jsx` mostra i riquadri «Pesata #id» e «Fonte», ma `public_link_detail` non manda né `id` né `source` (gli id sono sequenziali e nascosti di proposito): in produzione si vedono «#» e «-». Il test `PublicWeighingPage.test.jsx` li simula. **Risolta in 4827d380 e 25eeb220 il 30/12/2026**, con la prima opzione della Proposta: i due riquadri non ci sono più, e il test usa il payload pubblico e verifica che «#», «Pesata» e «Fonte» manchino (R1). | Togliere i due riquadri dalla pagina e dal test, o mandare solo la fonte. |
| X5 | R14, R32 | I testi della notifica e della push «portal.locked» dicono di rigenerare il link dalle Pesate, e `weighings_reissue.description` parla solo dello sblocco del nome; ma rigenerare cancella il PIN e richiede comunque una nuova copia cliente. La ristampa della copia cliente basta da sola. **Ancora aperta il 29/12/2026**: `weighings_reissue.description` ora dice «Nuovo QR: il vecchio smette di funzionare», senza dire che il PIN si cancella; notifica e push dicono ancora di rigenerare il link (`notification_events.json:45-46`, `push_notifications.py:72`). **In parte risolta in 21c16ee3 il 29/12/2026**: la conferma di «Rigenera link pubblico» dice che il PIN si cancella e che serve la ristampa (R39). Restano notifica e push, che suggeriscono di rigenerare il link invece della ristampa (`notification_events.json:45-46`, `push_notifications.py:72`, dal commit c6a6025a `push_notifications.py:54`). **Ancora aperta il 02/01/2027**: notifica e push dicono ancora di rigenerare il link (`notification_events.json:45-46`; dal commit 63fa9b4a `push_notifications.py:55`). | Allineare i testi (suggerire la ristampa) secondo la risposta a D4. |
| X6 | R29, R30 | `public_link_detail` e `public_link_unlock` non chiamano `require_third_party_weighing`: il QR della copia frantoio di un acquisto del conto proprio apre la scheda pubblica del venditore, con lo sblocco del nome per data di nascita. | Rifiutare anche lì le pesate `own`, come il portale. |
| X7 | R33 | Trovata nell'aggiornamento del 29/12/2026. Dopo un cambio di cliente la pagina «Pesate» offre di ristampare la copia cliente solo se la risposta del server contiene `public_link_reissued` (`pages/weighings/weighingModel.js:95`, `pages/WeighingsPage.jsx:442`), ma il server non manda quel campo (`services/pins.customer_changed` scrive solo l'audit; nessun serializer lo espone): l'offerta non compare mai e l'ufficio non sa che la ricevuta stampata non vale più. **Risolta in d9929502 il 29/12/2026** (merge di integ/batch3), come nella proposta: le due risposte portano `public_link_reissued`, con un test in `test_pins.py`. | Restituire `public_link_reissued` nella risposta di `assign-customer` e del PATCH, con un test. |
| X8 | R23 | Trovata nell'aggiornamento del 29/12/2026. Dal commit 5ae6bcc0 una partita in molitura ha una previsione con `estimated_start_at` uguale all'inizio vero, già passato. La pagina del QR della TV mostra in molitura solo la fine (1afa8aeb), ma la scheda pubblica (`PublicWeighingPage.jsx:73`, «Inizio stimato») e l'area cliente (`PortalDetails.jsx:222`, «Inizio previsto») mostrano quell'ora come prevista. **Risolta in 66ef71a1 il 29/12/2026**, con la seconda opzione della proposta: in molitura le due pagine dicono «In molitura» «dalle HH:MM» e la «Fine prevista»; da bc33fccd una fine già passata è «A momenti» (R23). | Come `PublicPartitaPage.jsx`: in molitura solo la «Fine prevista», o l'inizio con un'etichetta «Iniziata alle». |

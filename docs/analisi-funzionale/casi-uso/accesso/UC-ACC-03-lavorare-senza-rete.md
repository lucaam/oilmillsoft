---
id: UC-ACC-03
titolo: Lavorare senza rete
area: Accesso, ruoli e funzionamento senza rete
attori: [Ufficio, Pesatore, Mulettista, Molitura]
revisori: [Ufficio, Pesatore, Molitura]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-ACC-03 · Lavorare senza rete

## In breve
In frantoio la rete può cadere, oppure il computer del gestionale può non rispondere. Alcune operazioni di tutti i giorni (pesate a mano, coda, olio, clienti) si possono fare lo stesso: restano **in attesa su quel dispositivo** e partono da sole quando il gestionale torna a rispondere.

Le operazioni che toccano soldi, prezzi, cancellazioni, impostazioni e avvisi ai clienti invece **non si fanno senza rete**: il pulsante è spento e sotto compare «Non disponibile offline».

## Chi lo fa e quando
- **Molitura** (tablet della coda) e **Ufficio**: muovono le partite in coda e registrano l'olio.
- **Pesatore, Mulettista e Ufficio**: scrivono pesate a mano, assegnano il cliente, validano.
- **Ufficio** (e amministratori): crea o modifica clienti.
- In qualsiasi momento della campagna in cui la rete o il server sono giù.

## Prima di iniziare
- Con il collegamento sicuro (HTTPS, la scelta iniziale dell'installazione) la pagina del gestionale si apre e si ricarica anche senza rete, se il dispositivo l'ha già aperta una volta con la rete (R30). Senza HTTPS la pagina deve essere **già aperta**: senza rete non si può aprirla né ricaricarla.
- Bisogna aver fatto l'accesso prima che la rete cadesse. Senza rete non si entra e non si esce.

## Come si svolge
1. Quando la rete cade, in alto compare «Offline» oppure «Server non raggiungibile» (sul telefono, al posto del testo, un'icona diversa per ogni stato), e sotto il titolo «Connessione assente» con il testo: «Le operazioni consentite vengono salvate su questo dispositivo e inviate appena torna la rete. Cancellazioni, prezzi, impostazioni e avvisi ai clienti non sono disponibili.»
2. L'operatore lavora come sempre. Ogni operazione consentita viene salvata sul dispositivo e la riga o la scheda mostra «In attesa di invio».
3. In alto si vede quante operazioni aspettano («3 in attesa»). «Operazioni in attesa» apre l'elenco.
4. Quando il gestionale risponde di nuovo, le operazioni partono da sole, una alla volta e nell'ordine in cui sono state fatte. In alto compare «Invio 2/5».
5. Se nel frattempo qualcun altro ha cambiato gli stessi dati, l'operazione diventa «Da risolvere» e si sceglie che cosa tenere (vedi Varianti).
6. Le operazioni inviate restano nell'elenco per 10 minuti, poi spariscono.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La rete c'è ma il server non risponde | Il comportamento è lo stesso: in alto compare «Server non raggiungibile». Il sistema riprova da solo ogni 10 secondi. |
| V2 | Due tablet hanno avviato la stessa partita senza rete | Il secondo invio risulta «Già applicata»: nessun conflitto. |
| V3 | Un altro dispositivo ha cambiato lo stato della partita | L'operazione è «Da risolvere». Si sceglie tra «Tieni la versione del server» (proposta per prima) e «Applica la mia», con la conseguenza scritta, per esempio «porta la partita da Pronta a In molitura». |
| V4 | Due persone hanno modificato lo stesso cliente | Se hanno cambiato campi diversi, le modifiche si uniscono da sole. Se hanno cambiato lo stesso campo, si sceglie campo per campo tra «Mio» e «Server». |
| V5 | Il sistema rifiuta l'operazione per una regola (dati non validi, fascicolo mancante, botte piena, olio già bloccato, saldo aperto per il tablet, «Socio» cambiato con la cooperativa attiva, una partita scelta per le pesate che non le accetta più perché ha gli addebiti chiusi, righe SIAN, nessuna pesata o un'altra campagna) | L'operazione diventa «Non riuscita». Si può «Modifica» (riapre il modulo già compilato, con il motivo sotto il campo) oppure «Scarta». |
| V6 | La sessione è scaduta mentre si era senza rete | Le operazioni vanno «In pausa: accedi di nuovo». Dopo il nuovo accesso della stessa persona ripartono. |
| V7 | Si vuole uscire con operazioni ancora in attesa | Il sistema chiede: «Resta», «Elimina ed esci» oppure «Esci e conserva». Con «Esci e conserva» le operazioni partono al prossimo accesso della stessa persona. |
| V8 | Un'altra persona entra sullo stesso dispositivo | Vede solo «n operazioni di un altro utente su questo dispositivo», senza dettagli. Non può inviarle. |
| V9 | Si vuole annullare un'operazione fatta senza rete | «Annulla ultima azione» non funziona senza rete: l'operazione ancora in attesa si «Scarta» dall'elenco. |
| V10 | Si accoda una pesata senza rete, dalla pagina «Pesate» | Il dispositivo non conosce le partite del cliente: la finestra «In quale partita va la pesata …?» dice «Senza rete la partita la decide il server secondo le Impostazioni.» e offre «Secondo le Impostazioni» (già scelta) o «Crea una partita nuova» (R32). |
| V11 | Una pagina non si carica, per esempio perché era aperta da prima di un aggiornamento del gestionale | La pagina si ricarica da sola (R33). Se non basta, compare «L'interfaccia non è riuscita ad avviarsi» con «Ricarica la pagina», «Ripristina le impostazioni locali e ricarica» e, quando si può, «Ripara l'app» (R34). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Senza rete si possono fare solo queste operazioni: cambiare lo stato di una partita in coda (avviare, completare anche con l'olio, segnare ritirata, rimettere in coda, riaprire); registrare o cambiare l'olio di una molitura; mettere in coda le pesate di un cliente o un cliente a mano; scrivere una pesata a mano; assegnare il cliente a una pesata; validare una pesata; creare o modificare un cliente. | Blocco |
| R2 | Tutte le altre operazioni (cancellazioni, prezzi, incassi, avvisi ai clienti, ristampa del link QR, impostazioni, utenti, «Annulla validazione», avanzamento di più partite) hanno il pulsante spento con «Non disponibile offline». | Blocco |
| R3 | Senza rete non si può entrare nel gestionale e non si può uscire: chi prova a uscire vede «Uscita non disponibile offline». | Blocco |
| R4 | Le operazioni in attesa partono solo **con la pagina aperta**: se si chiude la pagina, partono al prossimo caricamento con la rete, da parte della stessa persona. | Automatico |
| R5 | Le operazioni partono una alla volta, nell'ordine in cui sono state fatte. Un'operazione «Da risolvere» blocca solo quelle successive sullo stesso oggetto (la stessa partita, pesata o cliente). | Automatico |
| R6 | Ogni operazione si applica una sola volta, anche se il sistema la invia più volte perché la risposta si è persa. | Automatico |
| R7 | Una pesata creata senza rete si può già validare: la validazione parte dopo la creazione. Non si può invece metterla in coda finché non è arrivata al server. | Blocco |
| R8 | Una pesata scritta a mano senza rete non ha prezzo: il prezzo lo mette il server quando la riceve, dal listino del giorno della pesata. | Calcolo |
| R9 | L'ora di una pesata o di un passaggio di stato in coda è quella in cui è stata fatta sul dispositivo, corretta con l'orologio del server, non quella dell'invio. | Calcolo |
| R10 | Un passaggio di stato in coda con un'ora più vecchia di 48 ore, o più avanti di 2 minuti, viene rifiutato. | Blocco |
| R11 | Un'operazione in attesa scade dopo 48 ore. Se porta l'ora del fatto (passaggi in coda, pesate a mano), scade 47 ore e 50 minuti dopo l'ora del fatto, anche se è stata scritta più tardi. | Automatico |
| R12 | Un'operazione scaduta che porta l'ora del fatto, o dati dei clienti, si può solo «Scarta». Le altre si possono «Reinvia» dopo la conferma «È stata creata più di due giorni fa: controlla che sia ancora valida prima di inviarla.» | Blocco |
| R13 | Se la rete c'è ma il server non risponde, il sistema riprova a intervalli crescenti, da 2 secondi fino a 1 minuto. Dopo 20 tentativi (circa un quarto d'ora) l'operazione diventa «Non riuscita» con «Riprova». | Automatico |
| R14 | Su un dispositivo possono aspettare al massimo 500 operazioni: oltre, il sistema rifiuta le nuove con «troppe operazioni in attesa su questo dispositivo». | Blocco |
| R15 | Creare o modificare clienti senza rete è permesso solo all'ufficio e agli amministratori. Il mulettista può, senza rete, creare al volo un cliente (solo nome e cognome) mentre gli assegna una pesata. | Permesso |
| R16 | I dati dei clienti scritti senza rete restano sul dispositivo al massimo 24 ore, poi vengono cancellati. Restano solo numero e codice dell'operazione. | Automatico |
| R17 | All'uscita le operazioni con dati dei clienti vengono sempre cancellate, anche scegliendo «Esci e conserva». | Automatico |
| R18 | Modificando senza rete un cliente si invia solo ciò che è cambiato. Due modifiche dello stesso cliente ancora in attesa diventano una sola. | Calcolo |
| R19 | Nell'elenco delle operazioni in attesa compaiono solo numeri e codici (partita n. 12, pesata P-182, cliente C0012), mai nomi. | Automatico |
| R20 | Senza rete si vedono gli ultimi dati letti dal dispositivo, con l'avviso «Dati delle 10:42, non aggiornati.». I dati salvati sul dispositivo valgono al massimo 24 ore. | Automatico · cambiata il 31/12/2026 |
| R21 | Senza rete i nomi dei clienti si vedono per intero solo se erano già comparsi nella stessa sessione senza ricaricare la pagina; altrimenti compaiono abbreviati (per esempio «M*** R***») e il cliente si cerca per numero. | Automatico |
| R22 | Delle pesate, senza rete si vedono solo le ultime 50 lette, senza prezzo. | Automatico |
| R23 | Le operazioni di una persona le invia solo quella persona: se sullo stesso dispositivo entra un altro utente, l'invio si ferma con «Su questo dispositivo è entrato un altro utente: invio sospeso finché la sessione non è verificata.» | Blocco |
| R24 | In un conflitto la scelta proposta è sempre «Tieni la versione del server», che scarta l'operazione. | Conferma |
| R25 | «Applica la mia» su un passaggio di stato è possibile solo se dallo stato attuale della partita quel passaggio è ancora consentito. | Blocco |
| R26 | «Scarta» elimina l'operazione e quelle che dipendono da lei (per esempio la validazione di una pesata mai creata). | Conferma |
| R27 | Nell'elenco, «Annulla» compare solo per le operazioni sulla coda, solo dopo che il server le ha accettate e solo per i 10 minuti in cui restano nell'elenco. Le altre operazioni non hanno «Annulla» nell'elenco. | Automatico |
| R28 | Nel «Registro attività» le operazioni arrivate dopo un periodo senza rete hanno l'autore vero e l'ora in cui erano state fatte sul dispositivo. | Registro |
| R29 | Quando c'è una versione nuova del gestionale compare «Nuova versione disponibile» con «Aggiorna», con o senza il collegamento sicuro (HTTPS). La pagina si ricarica con la versione nuova solo quando si preme; mentre un'operazione è in invio il pulsante è spento e dice «Invio in corso…». Le operazioni ancora in attesa restano sul dispositivo e ripartono dopo. Dopo l'aggiornamento il gestionale mostra le novità della versione (vedi [UC-ACC-01](UC-ACC-01-accedere.md) R36). | Avviso · cambiata il 02/01/2027 |
| R30 | Con HTTPS, se manca la rete o il server non risponde entro 3 secondi, la pagina si apre dalla copia salvata sul dispositivo; i dati sono quelli di R20-R22 e l'accesso quello dell'ultima persona entrata nelle ultime 24 ore (vedi [UC-ACC-01](UC-ACC-01-accedere.md) V5). Senza HTTPS non c'è copia della pagina. | Automatico |
| R31 | Senza rete l'interruttore «Socio» della scheda del cliente è spento, con «Si cambia con la rete: con la cooperativa attiva lo decide il libro soci.». Gli altri campi della scheda si modificano come sempre (R1). | Blocco |
| R32 | Accodando senza rete una pesata, la partita la sceglie il server quando l'operazione arriva: con «Secondo le Impostazioni» segue «Pesate successive dello stesso cliente» (vedi [UC-ACC-04](UC-ACC-04-dati-frantoio.md) R43), con «Crea una partita nuova» la pesata va sempre in una partita nuova. Le partite già in coda del cliente non si possono scegliere senza rete. | Calcolo |
| R33 | Se una parte del gestionale non si carica, per esempio in una pagina rimasta aperta da prima di un aggiornamento, la pagina si ricarica da sola, una sola volta per versione del gestionale in quella scheda del browser. Se la stessa versione non si carica di nuovo, anche dopo un ricaricamento lento, la pagina non si ricarica più: compare la pagina d'errore (V11). Dopo un aggiornamento la versione nuova ha di nuovo un solo ricaricamento automatico. | Automatico · cambiata il 30/12/2026 |
| R34 | «Ripara l'app» compare nella pagina d'errore solo se il dispositivo ha la copia salvata del gestionale (R30) e il computer del gestionale può mandarla di nuovo: serve la rete, non che tutto il gestionale risponda. Senza rete il pulsante non c'è, perché la copia salvata è l'unico modo di aprire la pagina. Il pulsante cancella la copia salvata e ricarica la pagina, che scarica il gestionale di nuovo («Scarica di nuovo l'app sul dispositivo. Le operazioni in attesa restano.»): le operazioni in attesa e i dati letti restano sul dispositivo, mentre le notifiche push di quel dispositivo vanno riattivate con «Attiva» (vedi [UC-COM-03](../comunicazione/UC-COM-03-notifiche-ufficio.md)). | Automatico |
| R35 | «Server non raggiungibile» compare quando il computer del gestionale non risponde, o quando al suo posto risponde con una pagina d'errore il programma che gli sta davanti. Un errore che manda il gestionale stesso, per esempio quando il servizio esterno degli indirizzi non risponde, non lo fa comparire: i pulsanti che vogliono la rete restano accesi (vedi [UC-CLI-04](../clienti/UC-CLI-04-consensi-privacy.md) R22). Nemmeno i controlli che la pagina fa sui file del gestionale, per «Ripara l'app» (R34) e per la versione nuova (R36), fanno comparire o sparire «Server non raggiungibile». | Automatico · cambiata il 02/01/2027 |
| R36 | Il dispositivo cerca la versione nuova subito quando legge che il server è passato a un'altra versione, per esempio all'apertura della pagina, dopo un accesso o al ritorno della rete. Con HTTPS la cerca anche ogni ora e quando la pagina torna in primo piano, e se non la trova ancora riprova dopo 2 e dopo 10 minuti. Senza HTTPS «Nuova versione disponibile» compare solo quando il gestionale manda davvero una pagina nuova: altrimenti riprova ogni 10 minuti, e una versione che il ricaricamento non ha portato si ripropone solo 10 minuti dopo. | Automatico |
| R37 | Se il gestionale risponde che un'altra operazione ha appena cambiato gli stessi dati, l'operazione non è stata registrata e si può ripetere subito: chi lavora con la rete vede «Un'altra operazione ha appena cambiato gli stessi dati: riprova.», un'operazione in attesa riparte da sola dopo un secondo. «Server non raggiungibile» non compare. | Automatico |

## Esempio
Il tablet della molitura perde la rete alle 10:00. Alle 10:05 l'operatore completa la partita n. 11 con 52,4 litri. Alle 10:06 l'ufficio, che ha la rete, completa la stessa partita con 50,0 litri. Alle 10:20 la rete torna:
- l'operazione del tablet diventa «Da risolvere»: «Ora sul server: Pronta»;
- «Tieni la versione del server» lascia 50,0 litri;
- «Applica la mia» propone «52,4 L al posto di 50,0 L», ma con l'impostazione iniziale (olio bloccato al completamento) il server la rifiuta: l'olio si cambia solo con la correzione formale ([UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)). Vedi D4.

## Che cosa resta registrato
- Sul dispositivo: l'elenco «Operazioni in attesa» con stato («In attesa di invio», «In invio», «Bloccata da un'operazione precedente», «In pausa: accedi di nuovo», «Da risolvere», «Non riuscita», «Scaduta», «Inviata», «Già applicata»).
- Nel «Registro attività»: ogni operazione accettata, con l'autore e l'ora in cui era stata fatta sul dispositivo.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Blocco della modifica libera» (Regole amministrative › Conformità) | «Al completamento della molitura» | Dopo il completamento con l'olio, l'olio non si cambia più senza correzione formale, anche da un'operazione fatta senza rete (Esempio, D4). |
| Ora più vecchia accettata per i passaggi in coda (impostazione di installazione, non dalle pagine) | 48 ore | Finestra di R10. La scadenza sul dispositivo (R11) resta comunque 48 ore: non segue questa impostazione. |

## Casi d'uso collegati
- [UC-CON-01 · Registrare la pesata delle olive](../conferimento/UC-CON-01-registrare-pesata.md): la pesata a mano senza rete (V7).
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): validazione e assegnazione del cliente.
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md): i passaggi di stato.
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](../molitura/UC-MOL-04-registrare-molitura.md): l'olio.
- [UC-CLI-01 · Registrare un cliente](../clienti/UC-CLI-01-registrare-cliente.md): i clienti creati senza rete.
- [UC-ACC-01 · Accedere al gestionale](UC-ACC-01-accedere.md): accesso e scadenza della sessione.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): le notifiche push da riattivare dopo «Ripara l'app» (R34).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Vi capita di scrivere a mano, senza rete, pesate di uno o più giorni prima (per esempio da un foglio)? | Ufficio, Pesatore | Una pesata con data più vecchia di circa due giorni, scritta senza rete, scade subito e non parte più (R11, R12), mentre con la rete viene accettata. |
| D2 | Va bene che i dati dei clienti scritti senza rete restino sul tablet o sul PC al massimo 24 ore? Oppure i clienti si creano solo con la rete? | Titolare | È la scelta fatta in attesa della vostra conferma (R15, R16). |
| D3 | Quanto dura di solito un guasto della rete o del server? Più di un quarto d'ora? | Ufficio, Molitura | Dopo circa un quarto d'ora di server che non risponde, le operazioni diventano «Non riuscita» e vanno riprovate a mano una per una (R13). |
| D4 | Quando due dispositivi registrano un olio diverso per la stessa partita, chi deve decidere quale vale? | Titolare, Molitura | Oggi il tablet offre «Applica la mia», ma con l'impostazione iniziale il server la rifiuta (Esempio). |
| D5 | I tablet restano sempre con la pagina del gestionale aperta? | Molitura | Le operazioni partono solo a pagina aperta (R4); senza HTTPS, senza rete la pagina non si può ricaricare (R30). |

<!-- tecnico -->
## Riferimenti tecnici
- Catalogo delle operazioni offline: `apps/web-ui/src/offline/operations.js` (`OPERATIONS`: `queue.set_status`, `queue.enqueue_weighings`, `queue.enqueue_manual`, `batch.record_oil`, `weighing.create_manual`, `weighing.assign_customer`, `weighing.validate`, `customer.create`, `customer.update`); `persistCapability` `offline.customer_ops` (STAFF) e `weighings.manage` (INTAKE) in `src/capabilities.js`.
- Outbox: `apps/web-ui/src/offline/outbox.js` (`OUTBOX_LIMIT=500`, `MAX_ATTEMPTS=20`, `backoffMs` 2-60 s, `TTL_MS=48 h`, `PERSONAL_TTL_MS=24 h`, `OCCURRED_AT_MARGIN_MS=10 min`, `DONE_RETENTION_MS=10 min`, `classify`, `REFUSAL_CODES` (dal commit 2f120f35 anche `member_book_managed`, che prima apriva il `ConflictModal`; dal commit bc33fccd anche `charges_closed`, `sian_line_sent`, `partita_without_weighings`, `partita_other_campaign` di un accodamento in una partita scelta), `expiryFor`, `retry`, `replace`, `discard`). Il contatore dei tentativi si azzera solo per gli elementi `pending` (`resync`); un `failed` resta tale.
- Accodamento senza rete (V10, R32; commit 6d42907a, ffa40160): `queue.enqueue_weighings` porta `target` (`enqueueTarget`: `{target: 'new'}` o `{target_ticket_id}`, niente per la regola del server); `pages/weighings/EnqueueTargetModal.jsx` con `offline` (righe da `data.savedAt`, solo `perms.queue`) offre la regola (`weighings_lifecycle.enqueue_rule`) o `new`. «Socio» senza rete (R31, commit 53da6218): `CustomerForm.jsx` spegne lo `Switch` con `!online` e `customers.form.is_member_offline`, perché `GET /cooperative/overview/` si legge solo con la rete.
- Rifiuto locale delle scritture non `offlineCapable`: `refuseOffline` in `apps/web-ui/src/lib/api.js`; pulsanti: `offline/OnlineOnly.jsx`. Connettività e sonda ogni 10 s su `/auth/state/`: `offline/ConnectivityProvider.jsx`, `offline/network.js` (`isBrowserOffline`; `reportResponse` segna `unreachable` per 502/503/504 solo se la risposta non è JSON: dal commit 20878074 ogni 5xx in JSON, non più solo il 503 `idempotency_in_progress`, è il backend che risponde, R35). Avviso dei dati vecchi (R20): `offline.banner.stale`, «Dati delle …» dal commit fde74027 (prima «Dati del …»). Stato in alto: `offline/SyncIndicator.jsx`, sul telefono un'icona per stato (`IconWifi`, `IconWifiOff`, `IconServerOff`, `sync-indicator-icon`) al posto del solo pallino colorato dal commit e32892aa.
- Conflitti: `offline/ConflictModal.jsx`, `applyMine`, `mergeFields`, `autoResolve` (412 sui clienti, fusione a tre vie con le impronte di `offline/fingerprint.js`).
- Uscita: `offline/logoutGuard.js`, `offline/LogoutDialog.jsx` (`clearUser(..., { personalOnly: true })`). Cache: `offline/readCache.js` (`SNAPSHOT_TTL_MS=24 h`), `offline/projections.js`, `offline/sessionCache.js`; avvio con sessione da verificare in `hooks/useCurrentUser.js`.
- Backend: `apps/backend/oilmill/idempotency.py` (`@idempotent`, `STORED`, `X-Outbox-User` → 409 `outbox_user_mismatch`, 422 `idempotency_key_reused`, 503 `idempotency_in_progress`, con il testo `offline.codes.idempotency_in_progress` per chi non usa l'italiano, 68c6ac0d), `preconditions.py` (412 `version_mismatch`, 400 `invalid_precondition`), finestra `occurred_at` in `views/queue.py:_occurred_at` (`OFFLINE_MAX_AGE_HOURS=48`, `OCCURRED_AT_MAX_AHEAD=2 min`), chiavi conservate `IDEMPOTENCY_TTL_HOURS=72` (`config/settings.py`). Audit `payload.client = {queued_at, op}`: `services/audit.py`.
- Ripristino (V11, R33, R34; commit e66b1c99, c485446e, 15069822, 47dd0b71): `apps/web-ui/src/pwa/repair.js`. `reloadOnStaleChunk` (chiamato in `main.jsx` prima del montaggio) ascolta `vite:preloadError` e ricarica la pagina se la build in `sessionStorage` `oilmill-pwa-chunk-reload` non è quella della pagina (`currentBuild`: l'URL del modulo d'ingresso, `/assets/index-<hash>.js`, `dev` senza), e la scrive prima di ricaricare; con la stessa build, o senza `sessionStorage`, segna l'errore. Fino a e6775296 la chiave teneva solo l'ora e `CHUNK_RELOAD_GUARD_MS` = 10 s permetteva un altro ricaricamento dopo 10 s: un tablet che impiegava di più a ricaricare, su un chunk che mancava per sempre, ricaricava all'infinito senza arrivare a «Ripara l'app» (47dd0b71, che aggiorna anche `docs/specs/pwa-notifiche.md` §10). Segnato l'errore, il boundary della pagina (`components/ErrorBoundary.jsx`, `isChunkLoadFailure`) lo passa a `components/RootErrorBoundary.jsx`. `canRepair`: un service worker o una cache `workbox-precache`, `navigator.onLine` non falso e `HEAD /sw.js` con `Content-Type` JavaScript entro 3 s (dal commit 15069822; prima `/healthz`, che nginx passa al backend). `repairApp` cancella solo le cache `workbox-precache`, toglie le registrazioni del service worker e ricarica; IndexedDB (outbox e cache di lettura) resta; la sottoscrizione push se ne va con la registrazione. Testi `pwa.repair.action`, `pwa.repair.hint`, `error_boundary.*`; test `pwa/__tests__/repair.test.js`, `repairBoundaries.test.jsx`, E2E `tests/e2e/pwa/sw.spec.js`. Specifica `docs/specs/pwa-notifiche.md` §4.3 e §10.
- Da cc00141b (#33) la prova di R34 chiede `/sw.js?repair-probe=<ora>`: con un parametro diverso ogni volta arriva sempre al server, mai alla cache HTTP del browser, che dietro un proxy che allunga la durata della cache poteva rispondere a server spento e far cancellare l'unica copia dell'app.
- Versione nuova (R29, R36; 92519530 #135, 385e4f09 #138): `pwa/register.offerUpdateFor(app)` dopo ogni lettura di `/auth/state/` (`hooks/useCurrentUser.js`), una volta per release del server (`releaseKey`, `sameVersion` in `lib/appVersion.js`). Con il service worker `lookWithWorker` chiama `registration.update()` e, se non trova un worker `installing` o `waiting`, riprova dopo `UPDATE_RETRY_AFTER_MS` (2 e 10 minuti); restano il controllo orario (`UPDATE_CHECK_INTERVAL_MS`) e quello al ritorno sulla scheda. Senza service worker `offerReloadOnProof` legge `/index.html?build-probe=<ora>` (`servedBuild`) e offre il ricaricamento (`reloadInstead`, `reloadPage`) solo se il modulo d'ingresso servito è diverso da `repair.currentBuild()`, altrimenti riprova ogni `REOFFER_AFTER_MS` (10 minuti); `RELOADED_FOR_KEY` (`sessionStorage` `oilmill:pwa-reloaded-for`) non ripropone prima di 10 minuti una release che il ricaricamento non ha portato. `applyUpdate` aspetta sempre `waitForIdleOutbox`. `ConnectivityProvider` rilegge l'utente quando una sonda trova un'altra release, una volta per release (`releaseReRead`). Test `pwa/__tests__/register.test.js`, `offline/__tests__/connectivity.test.jsx`.
- Dal commit 52b3f753 (#145) `send()` di `lib/api.js` accetta `report: false`, che salta `reportResponse`, `reportNetworkFailure` e `requestProbe`: lo usano la prova della build (`servedBuild`) e quella di «Ripara l'app» (`canRepair`, `HEAD /sw.js?repair-probe=`), che prima passavano `probe: true` e spostavano lo stato della rete, per esempio con un 502 del contenitore web durante un aggiornamento (R35).
- Dal commit 43116200 (#143) un deadlock (`40P01`) o un errore di serializzazione (`40001`) è 503 `database_conflict` «Un'altra operazione ha appena cambiato gli stessi dati: riprova.» con `Retry-After: 1` (`errors.exception_handler`, `RETRY_SQLSTATES`), con un warning e il traceback nel log; prima era un 500. Testo `offline.codes.database_conflict`. L'outbox lo ritenta come ogni 5xx, con il suo `Retry-After` (`outbox.classify`), e `idempotency.STORED` non contiene il 503: il nuovo tentativo con la stessa chiave lavora davvero (R37). Test `apps/backend/oilmill/tests/test_domain_errors.py`.
- Service worker (al commit 0e683540; commit cd447986, 79a30bcb): `apps/web-ui/src/sw/sw.js` (precache della app, navigazioni `NetworkFirst` con `networkTimeoutSeconds: 3` e `index.html` di riserva, pagine mai salvate; `NAVIGATION_DENYLIST` in `sw/navigation.js`; branding `StaleWhileRevalidate`), registrato da `pwa/register.js` (nessun `skipWaiting` automatico; `applyUpdate` aspetta `waitForIdleOutbox`; controllo degli aggiornamenti al ritorno sulla scheda e ogni ora). UI `features/pwa/UpdateBanner.jsx` (chiavi `pwa.update.*`). Il browser registra il service worker solo con HTTPS: decisione del titolare del 28/12/2026 (`docs/go-live.md` §2, «Offline con HTTPS»), che supera «niente HTTPS sulla LAN» di `docs/specs/fase-2-ux-offline.md`. Non c'è Background Sync: l'outbox parte solo a pagina aperta (R4).
- Test: `apps/web-ui/src/offline/__tests__/` (`outbox*.test.js`, `operations.test.js`, `connectivity.test.jsx`, `projections.test.js`), `apps/backend/oilmill/tests/test_idempotency.py`, `test_preconditions.py`; E2E `tests/e2e/offline-core.spec.js`, `offline-queue.spec.js`, `offline-weighings.spec.js`, `offline-customers.spec.js`.
- Specifica: `docs/specs/fase-2-ux-offline.md` §3.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R11, R12 | `expiryFor` fa scadere ogni operazione con `occurred_at` 47 h 50 min dopo l'ora del fatto, perché «il server rifiuta un occurred_at più vecchio di 48 h». Ma quella finestra esiste solo per i passaggi di stato in coda: `POST /weighings/manual/` accetta qualsiasi data. Una pesata a mano retrodatata di oltre ~2 giorni, scritta offline, scade al primo controllo e si può solo scartare. | Per `weighing.create_manual` contare la scadenza dalla creazione e permettere «Reinvia»; da decidere con D1. |
| X2 | R13 | Con server irraggiungibile ma rete presente, dopo 20 tentativi (~15 min) l'elemento in testa passa a `failed`; il ritorno della rete (`resync`) azzera i tentativi solo dei `pending`, quindi i `failed` restano fermi e bloccano le successive sulla stessa risorsa finché qualcuno non preme «Riprova». | Rimettere in `pending` i `failed` per rete (`code: network`) al `resync`; da valutare con D3. |
| X3 | Esempio, R25 | `applyMine` offre «Applica la mia» per un completamento con olio su una partita già pronta con altro olio (`has_oil`), ma con `oil_edit_lock=completion` (default) la PATCH della molitura risponde 409 `oil_locked`: la scelta proposta non può riuscire. | Con l'olio bloccato, disattivare «Applica la mia» e rimandare alla correzione dell'olio; D4. |
| X4 | V7, R17 | La specifica (§3.7) dice che all'uscita le operazioni in sospeso «vengono eliminate»; il codice offre anche «Esci e conserva» (le non personali restano per il prossimo accesso). Il testo «entro 48 ore» non tiene conto della scadenza anticipata di R11. | Allineare la specifica al codice; rendere il testo coerente con R11. |
| X5 | R10 | Il messaggio di rifiuto lato server cita la finestra (`occurred_at_out_of_range`), ma il client fa già scadere le operazioni 10 minuti prima: in pratica il rifiuto non si vede mai, l'elemento è «Scaduta». | Nessuna, salvo decisione su X1. |

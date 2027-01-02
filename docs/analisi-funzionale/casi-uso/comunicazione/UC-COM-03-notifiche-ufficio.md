---
id: UC-COM-03
titolo: Notifiche per l'ufficio
area: Comunicazione con clienti e ufficio
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio]
stato: da revisionare
versione: 11
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-COM-03 · Notifiche per l'ufficio

## In breve
Il gestionale avvisa chi lavora quando succede qualcosa che richiede attenzione: un credito scaduto, una correzione dell'olio da confermare, un link di una ricevuta bloccato, una prenotazione da confermare. Le notifiche compaiono nel gestionale aperto e, se l'utente lo sceglie, anche sul computer o sul telefono a gestionale chiuso (notifiche del sistema o push).

Ogni mattina alle 7:30 il sistema manda un **riepilogo** con i conteggi delle cose rimaste aperte. In ogni momento il **«Centro notifiche»** mostra quanto c'è da guardare in ufficio.

## Chi lo fa e quando
- **Ufficio, Amministrazione, Titolare**: ricevono le notifiche dell'ufficio e scelgono quali.
- **Tablet della molitura, Mulettista**: ricevono solo le notifiche delle attività (clienti, pesate, coda).
- **Amministrazione e Titolare**: decidono le regole della sezione «Notifiche».
- Tutto il giorno; il riepilogo alle 7:30.

## Prima di iniziare
- Per le notifiche sul computer o sul telefono a gestionale chiuso: chi installa le deve aver configurate sul server, e «Notifiche push» deve essere acceso nelle «Regole amministrative» (R29); poi, su ogni dispositivo, si preme «Attiva» nel riquadro «Notifiche su questo dispositivo» («Centro notifiche» › «Preferenze notifiche») o nell'invito che compare una volta dopo l'accesso, e il browser deve permetterle.

## Come si svolge
1. Succede un fatto, per esempio l'ufficio registra un incasso.
2. Agli altri utenti dell'ufficio con il gestionale aperto compare una notifica: «Incasso registrato. Un nuovo incasso è stato registrato».
3. Chi la tocca va alla pagina giusta (vedi la tabella).
4. La notifica resta nel «Centro notifiche», dove si può segnare come letta o eliminare.
5. In cima al «Centro notifiche», il riquadro «Da guardare in ufficio» mostra i conteggi aggiornati.

| Notifica | Quando arriva | Dove porta |
|---|---|---|
| «Crediti scaduti» | nel riepilogo del mattino | «Crediti aperti», «Solo scaduti» |
| «Incassi registrati» | a ogni incasso | «Crediti aperti» |
| «Ritiri con saldo aperto» | a un ritiro con saldo da regolare | la partita in «Coda» |
| «Correzioni da confermare», «Correzioni decise», «Correzioni sulla soglia del fascicolo» | a ogni richiesta o decisione di correzione dell'olio | la partita in «Coda» |
| «Correzioni in attesa da più di un giorno» | nel riepilogo del mattino | «Coda» |
| «Deroghe sul fascicolo (molitura o molenda)» | a una molitura o molenda confermata senza fascicolo | la partita in «Coda» |
| «Punti da riconciliare» | nel riepilogo del mattino | «Riconciliazione», punti aperti |
| «Scadenze SIAN» | nel riepilogo del mattino | «Registro SIAN» |
| «Link delle ricevute bloccati» | quando un link si blocca per troppi errori | la pesata in «Pesate» |
| «Documenti HACCP scaduti», «Documenti HACCP in scadenza» | nel riepilogo del mattino | «HACCP», documenti |
| «Prenotazioni da confermare» | a una prenotazione che aspetta l'ufficio | «Prenotazioni», da confermare |

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il gestionale è chiuso e l'utente ha attivato le notifiche su quel dispositivo | Con «Notifiche push» acceso, le notifiche dell'ufficio arrivano sul computer o sul telefono, con un testo generico, se è acceso anche «Notifiche push degli eventi dell'ufficio» (R14); quelle delle attività arrivano comunque (R15, R20). |
| V2 | L'utente apre il gestionale dopo le 7:30 | Non riceve la notifica del riepilogo; vede gli stessi numeri in «Da guardare in ufficio» (R13). |
| V3 | Tablet, mulettista o sola lettura | Non ricevono mai le notifiche dell'ufficio, neanche se le scelgono. |
| V4 | Su quel dispositivo le notifiche erano attive per un'altra persona | «Attiva» non riesce e il riquadro dice «Questo dispositivo è registrato da un altro utente: attiva di nuovo le notifiche.» |
| V5 | Un amministratore spegne «Notifiche push» | Nessun dispositivo riceve più notifiche push; il riquadro dice «Le notifiche push non sono attive sul server.». Le notifiche continuano nel gestionale aperto. Riaccendendolo, i dispositivi già attivati le ricevono di nuovo senza premere «Attiva» (R29). |
| V6 | Sul dispositivo si è usato «Ripara l'app» | Il dispositivo non riceve più le notifiche push finché non si preme di nuovo «Attiva» (vedi [UC-ACC-03](../accesso/UC-ACC-03-lavorare-senza-rete.md) R34). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Le notifiche dell'ufficio (tabella sopra) arrivano solo a titolare, amministratori e ufficio; mai a tablet, mulettista o sola lettura. | Permesso |
| R2 | Ogni utente sceglie quali notifiche ricevere, in «Impostazioni › Preferenze personali › Notifiche» o in «Preferenze notifiche» del «Centro notifiche». | Permesso |
| R3 | Un utente nuovo parte con tutte le notifiche (titolare, amministratori, ufficio); «Nuovo cliente», «Nuova pesata», «Pesata aggiornata», «Nuova partita in coda», «Aggiornamento coda» (tablet); «Nuova pesata», «Pesata aggiornata», «Nuova partita in coda», «Aggiornamento coda» (mulettista); nessuna (sola lettura). Chi ha già un account tiene le sue scelte; solo gli account di tablet e mulettista che avevano ancora le notifiche iniziali di prima ricevono in più «Nuova partita in coda» e «Aggiornamento coda». | Automatico · cambiata il 29/12/2026 |
| R4 | Chi ha fatto l'operazione non riceve la propria notifica. | Automatico |
| R5 | Le notifiche hanno solo testi generici e conteggi («Nuovi crediti scaduti: 3»): mai nomi, importi o recapiti. | Permesso |
| R6 | Nel gestionale si vedono al massimo 4 notifiche insieme, ognuna per 10 secondi. | Automatico |
| R7 | Il «Centro notifiche» conserva le ultime 100 notifiche su quel browser, finché non si eliminano: su un altro computer non si vedono. | Registro |
| R8 | «Da guardare in ufficio» si calcola ogni volta che si apre il «Centro notifiche»: link bloccati, crediti scaduti, correzioni da confermare, punti aperti, scadenze SIAN, documenti HACCP scaduti o in scadenza. Un conteggio sopra zero apre la sua pagina. | Calcolo |
| R9 | Il riepilogo del mattino parte alle 7:30, una sola volta al giorno, se «Riepilogo del mattino (7:30)» è acceso; manda solo i conteggi sopra zero. | Automatico · configurabile |
| R10 | Nel riepilogo, «Crediti scaduti» conta solo i crediti diventati scaduti dall'ultimo riepilogo: ogni credito si segnala una volta sola. | Calcolo |
| R11 | Nel riepilogo, le correzioni dell'olio contano se aspettano la seconda conferma da più di 24 ore; i punti da riconciliare se sono aperti da più dei giorni di «Promemoria dei punti aperti (giorni)» (3). | Calcolo · configurabile |
| R12 | Nel riepilogo, le scadenze SIAN sono le registrazioni in scadenza più quelle scadute; i documenti HACCP si segnalano ogni mattina finché restano scaduti o in scadenza («Promemoria prima della scadenza (giorni)», 30). | Calcolo · configurabile |
| R13 | Il riepilogo arriva solo a chi ha il gestionale aperto alle 7:30, o le notifiche push accese: chi entra dopo non lo riceve. I crediti di quel giorno restano comunque segnalati come già notificati (R10). | Automatico |
| R14 | Le notifiche push dell'ufficio partono solo con «Notifiche push» e «Notifiche push degli eventi dell'ufficio» accesi, e solo agli utenti dell'ufficio attivi che hanno scelto quella notifica. Il secondo all'inizio è spento, e con «Notifiche push» spento non si può cambiare. | Automatico · configurabile · cambiata il 30/12/2026 |
| R15 | Delle attività partono come notifica push solo «Nuova pesata» (con il numero del cliente) e, per le partite, «Partita N in coda», «Partita N in molitura» e «Partita N pronta», quando la partita entra davvero in quello stato o nasce già in coda. «Nuovo cliente», «Cliente aggiornato», «Pesata aggiornata» e gli altri salvataggi di una partita si vedono solo nel gestionale aperto. | Automatico · cambiata il 29/12/2026 |
| R16 | Una notifica push più vecchia di un'ora non viene più consegnata. | Automatico |
| R17 | Il clic su «Crediti scaduti», nella notifica o nel conteggio di «Da guardare in ufficio», apre «Crediti aperti» con il filtro «Solo scaduti». | Calcolo · cambiata il 29/12/2026 |
| R18 | Le regole della sezione «Notifiche» le vedono ufficio, amministratori e titolare; le cambiano solo amministratori e titolare. | Permesso |
| R19 | Ogni cambio delle regole resta nel registro attività con chi l'ha fatto; la sezione mostra «Ultima modifica: … (…)». Ogni riepilogo inviato resta nel registro con i suoi conteggi. | Registro |
| R20 | Una notifica push delle attività arriva solo agli utenti attivi di titolare, amministratori, ufficio, tablet e mulettista che l'hanno scelta nelle preferenze: «Nuova pesata»; «Nuova partita in coda» per una partita nata in coda; «Aggiornamento coda» per i cambi di stato. Mai alla sola lettura né a chi ha fatto l'operazione; non dipende da «Notifiche push degli eventi dell'ufficio», ma non parte con «Notifiche push» spento (R29). | Automatico · cambiata il 30/12/2026 |
| R21 | Il riquadro «Notifiche su questo dispositivo» lo vedono tutti i ruoli tranne la sola lettura. «Attiva» e «Disattiva» valgono solo per quel dispositivo; «Invia prova» manda a quel dispositivo la «Notifica di prova» («Le notifiche di OilMill funzionano su questo dispositivo.»). Con «Esci» il dispositivo smette di ricevere le notifiche di quella persona; le riceve chi entra dopo, se lì sono attive. | Permesso · cambiata il 29/12/2026 |
| R22 | Le notifiche push di una stessa partita si sostituiscono: sul dispositivo resta solo l'ultima, per esempio «Partita 12 pronta» al posto di «Partita 12 in molitura». | Automatico · cambiata il 29/12/2026 |
| R23 | Senza la configurazione del server, con i messaggi in uscita spenti dall'installazione o con «Notifiche push» spento (R29), non parte nessuna notifica push e il riquadro dice «Le notifiche push non sono attive sul server.», senza i pulsanti «Attiva», «Invia prova» e «Disattiva». | Automatico · configurabile · cambiata il 30/12/2026 |
| R24 | Ogni utente riceve le notifiche push su al massimo 10 dispositivi: attivandone un altro, quello usato meno di recente smette di riceverle. | Automatico · cambiata il 29/12/2026 |
| R25 | Toccando una notifica delle attività, nel gestionale o sul dispositivo, si apre la prima pagina che il ruolo può aprire: per una pesata «Pesate» con la pesata evidenziata, per una partita «Coda» con la partita evidenziata; se il ruolo non le apre, la «Vista tablet». Così al tablet una pesata apre la «Vista tablet», e al mulettista una partita. | Automatico |
| R26 | Toccando una notifica push, il gestionale si apre in una sua finestra, mai al posto della «Vista pubblica» della coda, dell'area cliente o della prenotazione aperte sullo stesso dispositivo. Se il dispositivo chiede l'accesso, la pagina della notifica si apre subito dopo l'accesso. | Automatico |
| R27 | Una notifica che arriva con il gestionale aperto compare anche come notifica del dispositivo, se il browser lo permette; se quel dispositivo la riceve già come notifica push, non compare due volte. Il gestionale aperto controlla di nuovo se le notifiche push sono attive ogni 5 minuti e ogni volta che la pagina torna in primo piano: dopo che un amministratore ha spento «Notifiche push», la notifica torna a comparire come notifica del dispositivo. | Automatico · cambiata il 30/12/2026 |
| R28 | Le notifiche scelte restano come l'utente le ha salvate. Chi le spegne tutte resta senza: ricaricando la pagina o rientrando, il gestionale non riaccende da solo quelle del suo ruolo (R3). | Automatico |
| R29 | «Notifiche push» (Regole amministrative › Notifiche, all'inizio acceso) è l'interruttore generale: spento, nessun dispositivo riceve notifiche push, né dell'ufficio né delle attività, e il riquadro di ogni dispositivo lo dice (R23). Finché è spento il riquadro non offre «Attiva» (R23); i dispositivi già attivati restano registrati e, quando un amministratore lo riaccende, ricevono di nuovo senza fare nulla. Lo cambiano amministratori e titolare, come le altre regole della sezione (R18, R19). | Automatico · configurabile |
| R30 | Se la pesata di una notifica non è tra quelle che «Pesate» sta mostrando, per esempio perché è di un altro giorno, la pagina la cerca: passa al periodo «Tutte», la cerca per il suo riferimento o per il numero del cliente ed evidenzia la sua riga, anche se sta in un'altra pagina dell'elenco. Se la pesata non c'è più compare «Pesata #… non trovata: forse è stata eliminata.»; se non si riesce a leggerla, «Impossibile leggere la pesata #…: riprova dalla notifica.». | Automatico |
| R31 | Nel gestionale aperto le notifiche delle attività dicono numeri e stati, mai nomi: per esempio «Cliente C0012 aggiunto», «Nuova pesata per il cliente C0012: 412,5 kg», «Pesata n. 77 aggiornata per il cliente C0012: 412,5 kg», «Partita n. 12 creata per il cliente C0012», «Partita n. 12 creata, conto proprio» per una partita del frantoio e «Partita n. 12 aggiornata: In molitura». | Automatico |

## Esempio
Alle 7:30 di martedì: 2 crediti sono scaduti lunedì, 1 correzione dell'olio aspetta da mercoledì scorso, 4 punti della riconciliazione sono aperti da 5 giorni, nessuna scadenza SIAN.

Arrivano tre notifiche: «Nuovi crediti scaduti: 2», «Correzioni da confermare da più di 24 ore: 1», «Punti aperti da più giorni: 4». Mercoledì gli stessi 2 crediti non si segnalano più; la correzione e i punti, se ancora aperti, sì.

## Che cosa resta registrato
- Nel «Registro attività»: ogni cambio delle regole, senza scadenza; ogni riepilogo inviato con i conteggi, per 400 giorni ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R17, R18).
- Nel «Centro notifiche» di ogni browser: le ultime 100 notifiche ricevute lì.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Riepilogo del mattino (7:30)» (Regole amministrative › Notifiche) | acceso | Il riepilogo del mattino (R9). |
| «Notifiche push» (Regole amministrative › Notifiche) | acceso | Spento, nessuna notifica push su nessun dispositivo (R29). |
| «Notifiche push degli eventi dell'ufficio» (Regole amministrative › Notifiche) | spento | Le push dell'ufficio, solo con «Notifiche push» acceso (R14). |
| «Promemoria dei punti aperti (giorni)» (Regole amministrative › Crediti e incassi) | 3 | Quando un punto da riconciliare entra nel riepilogo (R11). |
| «Promemoria prima della scadenza (giorni)» (Regole amministrative › HACCP) | 30 | Quando un documento HACCP è «in scadenza» (R12). |
| Notifiche scelte (Impostazioni › Preferenze personali › Notifiche) | vedi R3 | Quali notifiche riceve l'utente (R2, R20). |
| Notifiche push del server (impostazione dell'installazione, la configura il tecnico) | non configurate | R23 |
| Messaggi in uscita (impostazione dell'installazione) | accesi | R23 |

La stessa sezione «Notifiche» contiene anche «Intervallo minimo tra due riepiloghi allo stesso cliente» e «Richiedi il consenso del cliente per i riepiloghi di pagamento»: sono spiegati in [UC-PAG-04](../pagamenti/UC-PAG-04-solleciti.md).

## Casi d'uso collegati
- [UC-COM-01 · Il portale del cliente dal QR](UC-COM-01-portale-cliente.md): da dove nasce «Link delle ricevute bloccati».
- [UC-PAG-03 · Registrare incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md) e [UC-PAG-06 · Riconciliare](../pagamenti/UC-PAG-06-riconciliazione.md): crediti, incassi, punti aperti.
- [UC-MOL-05 · Correggere l'olio dopo la molitura](../molitura/UC-MOL-05-correggere-olio.md): le correzioni da confermare.
- [UC-SIA-05 · Tenere sotto controllo le scadenze SIAN](../sian/UC-SIA-05-scadenze.md) e [UC-QUA-04 · Tenere i registri HACCP](../qualita/UC-QUA-04-haccp.md).
- [UC-CTR-01 · La dashboard](../controllo/UC-CTR-01-dashboard.md): l'altro posto dove l'ufficio vede cosa c'è da fare.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | A che ora apre l'ufficio? Il riepilogo alle 7:30 arriva a qualcuno? | Ufficio | Chi entra dopo le 7:30 non lo riceve (R13). |
| D2 | Volete ricevere le notifiche dell'ufficio sul telefono, anche a gestionale chiuso? | Ufficio, Titolare | Oggi sono spente (R14). |
| D3 | Il programma ora manda sul telefono solo «Nuova pesata» e le partite che entrano in coda, in molitura o pronte, e solo a chi le ha scelte nelle preferenze (R15, R20): va bene? Servono anche «Nuovo cliente» o «Pesata aggiornata», che ora restano solo nel gestionale aperto? | Ufficio, Molitura, Mulettista | Prima arrivavano a ogni modifica a tutti i dispositivi iscritti, anche a chi le aveva tolte dalle preferenze. La correzione manda anche i cambi di stato della coda, mentre la proposta parlava solo delle cose nuove. |
| D4 | Manca qualche avviso importante? Per esempio una bilancia o un muletto che smettono di comunicare. | Ufficio, Pesatore | Oggi un dispositivo silenzioso si vede solo nella «Dashboard» (vedi [UC-CTR-01](../controllo/UC-CTR-01-dashboard.md)). |
| D5 | Il programma ora fa così: in «Regole amministrative» › «Notifiche» un amministratore spegne con «Notifiche push» tutte le notifiche push, su ogni dispositivo, e all'inizio è acceso (R29). Va bene che parta acceso? | Titolare | Decisa dal titolare il 29/12/2026, che ha affidato la scelta alla sessione della PWA (piano di ripresa §4.1): può sempre cambiarla. Prima le notifiche push si spegnevano tutte insieme solo dalle impostazioni dell'installazione, cioè chiamando il tecnico. |

<!-- tecnico -->
## Riferimenti tecnici
- Eventi dell'ufficio: `apps/backend/oilmill/services/staff_alerts.py` (`publish`, `summary`, `run_digest`, task `daily_digest`; `CORRECTION_REMINDER_AGE=24h`; audit `staff.digest_sent` con `actor=None`), gruppo websocket `staff` (`consumers.StaffEventsConsumer`, `allowed_roles = STAFF`), payload ridotto da `realtime.slim_event` e inviato da `realtime.send` (dal commit c6a6025a una sola funzione per i segnali e per `publish_after_commit`). Le scadenze SIAN del riepilogo (R12) si contano con `sian.review.due_counts` (`_sian_due`, commit fac4e8ad, prima tramite `sian_hooks`).
- Tipi e preferenze: `notification_prefs.py` (`OPERATIONS_TYPES`, `STAFF_TYPES`, `DEFAULT_PREFERENCES`, `types_for`), specchio `apps/web-ui/src/notifications/notificationTypes.js`; salvataggio con `PATCH /api/v1/me/` (`views/profile_public.current_user`; dal commit 6e8c1216 400 `invalid_value` per preferenze che non sono un elenco, con il testo «Le preferenze di notifica sono un elenco.» dal commit 40d71018). Dal commit d182e028 `GET /me/` non scrive più: prima riempiva una lista vuota con i default del ruolo e la salvava, così «tutte spente» tornava «tutte accese» al caricamento successivo (R28); i default si mettono solo alla creazione del profilo (`signals.create_user_profile`, `_get_or_create_profile`, primo avvio), e la migrazione `0146` lascia stare le liste vuote (test in `test_reminders.py`).
- Push (al commit 0e683540; commit 891cda59, bad943a8, 6536a724, 44e53834, 496ce230, 3c052ffc, 071ed762): `push_notifications.py`. Destinatari `recipients` per `send_push_event` e `send_staff_push`: utente e profilo attivi, ruolo in `CAPABILITIES["notifications.push"]` (STAFF, tablet, forklift; `permissions.py:123`), evento in `types_for(role)` e nelle `notification_preferences`, attore escluso. `operations_message`: solo `weighing.created`, `queue.created` nato `queued`, `queue.updated` con `status` in `queued`/`milling`/`completed` diverso da `previous_status` (letto in `pre_save`, `signals.remember_the_stored_status`); testi `QUEUE_PUSH_TITLES`, tag `queue.updated.<id>`. Consegna: `Urgency` (`high` per `URGENT_EVENTS`), `Topic` RFC 8030, nessun redirect, `check_subscription` (https 443, host in `OILMILL_PUSH_ALLOWED_HOSTS`, niente IP) a ogni invio; `PUSH_TTL_SECONDS=3600`, `PUSH_TIMEOUT_SECONDS=5`, task con `soft_time_limit` 60 s. Sottoscrizioni: `normalize_endpoint`, `SUBSCRIPTIONS_PER_USER=10` (`_trim`), 409 `push_subscription_conflict` per la riga di un altro utente con chiavi diverse; throttle `push_subscribe` 30/ora e `push_test` 6/min. `push_configured()` vuole le due chiavi `OILMILL_VAPID_*` e `OUTBOUND_MESSAGES_ENABLED` (`OILMILL_OUTBOUND_MESSAGES_ENABLED`, default true). Interruttore generale (R29, commit b2954aa7): `AdminPolicy.push_enabled` (`default` e `db_default` True; migrazione `0157_admin_policy_push_enabled` nel rilascio, `0152` nel commit), letto solo da `push_notifications.push_policy_enabled()` in un savepoint e senza creare la riga (riga assente o lettura fallita: acceso); `push_active()` = `push_configured()` e l'interruttore, usato da `push_state`, `send_push_event`, `send_staff_push` e `send_test_push`. Spento: `GET /notifications/push/` risponde `{public_key: "", enabled: false, push_events: []}` a tutti (la scheda mostra `pwa.push.status.server_disabled`), la prova è 409 `push_not_configured`, le sottoscrizioni si accettano e restano; `push_staff_events` conta solo con il generale acceso. UI: casella `policy-notify-push-enabled` (`staff_alerts.push_enabled_label`, `push_enabled_help`) prima di `policy-notify-push`, spenta finché il generale è spento (`requires` in `StaffAlertsPolicyPanel.jsx`). Test `test_push_switch.py`, `migrations/test_accounts_settings_audit.py`; E2E `tests/e2e/pwa/push.spec.js`. Viste `views/push.py` (`POST notifications/push/test/`: 409 `push_not_configured`, 404 `push_no_subscription`); dal commit 63fa9b4a (#170) `PushError` è un `DomainError` di `errors.py` e la vista non ha più un suo `handle_exception`: stessi stati e stessi corpi, fissati dai test di caratterizzazione. Default delle preferenze in `notification_prefs.DEFAULT_PREFERENCES` (tablet e forklift con `queue.created` e `queue.updated`); la migrazione dati `0146_push_prefs_existing_accounts` (commit 1c65f4bc) completa solo le liste uguali al vecchio default, le altre restano. UI: `features/pwa/PushDeviceCard.jsx` (in `components/NotificationPanel.jsx`, capability `notifications.push`; al primo accesso aspetta il service worker in installazione invece di dire «non supportato», ec370855; testi di `push_subscription_conflict` e del throttle del POST, 7d702332; attesa del 429 da `Retry-After`, 94efb140), `features/pwa/PushPrompt.jsx` (una volta per dispositivo), `pwa/push.js` (`resyncPush` all'avvio, `unsubscribePush` all'uscita, `push_events` da `GET /notifications/push/`: letto una volta per sessione dal commit c183707b, dal commit bf887410 riletto da `NotificationProvider` ogni `PUSH_CONFIG_REFRESH_MS` = 5 minuti e a ogni `visibilitychange` verso visibile, e una lettura fallita tiene l'ultima configurazione, R27); chiavi `pwa.push.*`.
- Da 5582673d (#48) senza `OILMILL_VAPID_SUBJECT` il contatto che i servizi push vedono è l'origine https del sito (`push_notifications.vapid_subject`, `site_origin`: `OILMILL_PUBLIC_BASE_URL` o la prima origine https di `OILMILL_CSRF_TRUSTED_ORIGINS`); l'indirizzo d'esempio resta solo senza nessuna delle due, con un avviso di `checks`.
- Beat: `CELERY_BEAT_SCHEDULE["staff-daily-digest"]` alle 07:30 (`CELERY_TIMEZONE=Europe/Rome`).
- Politica: sezione `notifications` di `AdminPolicy.SECTIONS` (`push_enabled` default True dal commit b2954aa7, `push_staff_events` default False, `staff_digest_enabled` default True); `reconciliation_reminder_days=3` (sezione `credits`), `haccp_expiry_warning_days=30` (sezione `haccp`). `GET /admin-policy/notifications/` STAFF, PATCH ADMINS. UI `features/notifications/StaffAlertsPolicyPanel.jsx`.
- Collegamenti delle notifiche delle attività (R25, commit c354c497 e 66e60515): `features/pwa/notificationLinks.js` (`OPERATIONAL_LINKS`: `weighing.*` → `weighings` con evidenza, poi `tablet_customers`; `queue.*` → `queue` con evidenza, poi `tablet_customers`; il primo che `canAccess` permette), usato dai toast di `NotificationProvider.jsx` e dal clic sulle push (`features/pwa/useNotificationClicks.js`, `sw/push.js`). Dal commit 4aecc258 (R26) il service worker passa il clic solo a una finestra dell'app (non a `/public_queue`, `/public/...` né al sito del manuale) e altrimenti ne apre una; un clic arrivato sulla pagina di accesso resta in `pwa/launch.js` e si apre dopo l'accesso. R27: `NotificationProvider` salta la notifica di sistema del socket solo con sottoscrizione attiva, push accese e l'evento in `push_events` (c183707b). Crediti scaduti (R17): `CreditsPage.jsx` legge `status` e gli altri filtri dall'indirizzo (commit 9306e3fb). Pesata non caricata (R30, commit ddb4f1aa): `WeighingsPage.jsx` legge `GET /weighings/<id>/`, imposta il periodo `all` e la ricerca su `source_ref` o sul numero del cliente, poi evidenzia la riga; un 404 dà `notify.warning` con `weighings_lifecycle.focus_not_found`, un altro errore `focus_failed`; `useWeighingsData` restituisce `params` per sapere per quale ricerca sono le righe. Dal commit 22f071c9 `WeighingsPage.jsx`, `CustomersPage.jsx` e `TabletCustomersViewPage.jsx` segnano la riga con `highlightId` e `onHighlightEnd` della `DataTable` (`ui/DataTable/DataTable.jsx`, `HIGHLIGHT_MS` 6 s), che va da sola alla pagina dell'elenco dove sta la riga, al posto dei tre `HIGHLIGHT` scritti a mano.
- UI: `notifications/NotificationProvider.jsx` (`MAX_VISIBLE_TOASTS=4`, `TOAST_LIFETIME_MS=10000`, `MAX_STORED_NOTIFICATIONS=100`, chiave `oilmill_notifications:v2` in localStorage), `components/NotificationPanel.jsx`, `features/notifications/StaffAlertSummary.jsx` (`GET /staff-alerts/summary/`), `staffEvents.js` (collegamenti); le notifiche push le mostra il service worker (`src/sw/sw.js`, `src/sw/push.js`). Testi delle attività (R31, commit abe50c8a, #142): `notification_events.messages.*` in `NotificationProvider.jsx`, con `queue_created_with_number` o, quando `customer_number` è null (partita del frantoio), `queue_created_generic`, e lo stato di `queue_updated` tradotto con `queue.status.*` (un codice che la build non conosce resta com'è); i payload portano solo numeri e codici.
- Dopo «Ripara l'app» (V6; `pwa/repair.repairApp`, commit e66b1c99) la registrazione del service worker se ne va con la sottoscrizione: il server ne cancella la riga al primo 404/410 del servizio push, e `resyncPush` non ne crea una nuova senza «Attiva».
- Test: `apps/backend/oilmill/tests/test_staff_alerts.py`, `test_push_filter.py`, `test_push_events.py`, `test_push_api.py`, `test_push_limits.py`, `test_push_switch.py`; E2E `tests/e2e/staff-notifications.spec.js`, `notifications.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §7 (WP-NOT), `docs/specs/fase-2-pagamenti-e-limiti.md` (AC-42, AC-43).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R15, D3 | `send_push_event` invia gli eventi operativi a tutte le sottoscrizioni (anche tablet, mulettista, sola lettura e utenti disattivati) a ogni salvataggio, senza preferenze e senza la politica `push_staff_events`. La specifica WP-NOT lo lascia «come oggi» e filtra solo gli eventi dell'ufficio. **Risolta in 891cda59 il 29/12/2026**, con bad943a8 (ruoli dalla capability `notifications.push`) e 6536a724 (la partita nata in coda): destinatari attivi, del ruolo e della preferenza (R20), e solo `weighing.created` e i veri cambi di stato della coda (R15). Scarto: oltre ai `*.created` partono anche i cambi di stato verso «in coda», «in molitura» e «pronta», mentre `customer.created` non parte più; da confermare con D3. | Filtrare per utente attivo e preferenza come `send_staff_push`, e limitare ai soli `*.created`; da decidere con D3. |
| X2 | R13, R10 | Il riepilogo è solo un evento websocket (e push, se accese): chi non è collegato alle 7:30 lo perde, e `overdue_notified_at` marca comunque i crediti come notificati. | Conservare l'ultimo riepilogo e mostrarlo alla prima apertura del giorno, o spostare l'orario secondo D1. |
| X3 | R17 | `staffEvents.js` porta a `/credits?status=overdue` (toast e conteggio), ma `CreditsPage.jsx` parte sempre con `status: 'with_residual'` e non legge l'URL. **Risolta in 9306e3fb il 29/12/2026**, come nella proposta: la pagina legge dall'indirizzo `status` e gli altri filtri (`filtersFromParams`), e li tiene lì mentre cambiano. | Leggere `status` dall'URL in `CreditsTab`. |
| X4 | R8 | Il conteggio «Link bloccati» apre `/weighings` senza evidenziare nulla, e il toast `portal.locked` evidenzia la pesata solo se è tra le righe caricate (piano-ripresa §6). **In parte risolta in ddb4f1aa e 22f071c9 il 31/12/2026** (R30): la notifica porta alla pesata anche se non è tra le righe caricate o sta in un'altra pagina dell'elenco. Resta il conteggio «Link bloccati», che apre «Pesate» senza dire quali pesate hanno il link bloccato (`features/notifications/staffEvents.js`, `locked_links` → `{ path: '/weighings' }`). | Un filtro «link bloccati» nella pagina Pesate. |

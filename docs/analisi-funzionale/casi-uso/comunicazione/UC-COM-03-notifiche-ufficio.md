---
id: UC-COM-03
titolo: Notifiche per l'ufficio
area: Comunicazione con clienti e ufficio
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-COM-03 · Notifiche per l'ufficio

## In breve
Il gestionale avvisa chi lavora quando succede qualcosa che richiede attenzione: un credito scaduto, una correzione dell'olio da confermare, un link di una ricevuta bloccato, una prenotazione da confermare. Le notifiche compaiono nel gestionale aperto e, se l'utente lo sceglie, anche sul computer o sul telefono a gestionale chiuso (notifiche «desktop» o push).

Ogni mattina alle 7:30 il sistema manda un **riepilogo** con i conteggi delle cose rimaste aperte. In ogni momento il **«Centro notifiche»** mostra quanto c'è da guardare in ufficio.

## Chi lo fa e quando
- **Ufficio, Amministrazione, Titolare**: ricevono le notifiche dell'ufficio e scelgono quali.
- **Tablet della molitura, Mulettista**: ricevono solo le notifiche delle attività (clienti, pesate, coda).
- **Amministrazione e Titolare**: decidono le regole della sezione «Notifiche».
- Tutto il giorno; il riepilogo alle 7:30.

## Prima di iniziare
- Per le notifiche sul computer o sul telefono: il browser deve permetterle (pulsante «Abilita notifiche desktop» nel «Centro notifiche»).

## Come si svolge
1. Succede un fatto, per esempio l'ufficio registra un incasso.
2. Agli altri utenti dell'ufficio con il gestionale aperto compare una notifica: «Incasso registrato. Un nuovo incasso è stato registrato».
3. Chi la tocca va alla pagina giusta (vedi la tabella).
4. La notifica resta nel «Centro notifiche», dove si può segnare come letta o eliminare.
5. In cima al «Centro notifiche», il riquadro «Da guardare in ufficio» mostra i conteggi aggiornati.

| Notifica | Quando arriva | Dove porta |
|---|---|---|
| «Crediti scaduti» | nel riepilogo del mattino | «Crediti aperti» |
| «Incassi registrati» | a ogni incasso | «Crediti aperti» |
| «Ritiri con saldo aperto» | a un ritiro con saldo da regolare | la partita in «Coda Attiva» |
| «Correzioni da confermare», «Correzioni decise», «Correzioni sulla soglia del fascicolo» | a ogni richiesta o decisione di correzione dell'olio | la partita in «Coda Attiva» |
| «Correzioni in attesa da più di un giorno» | nel riepilogo del mattino | «Coda Attiva» |
| «Deroghe sul fascicolo (molitura o molenda)» | a una molitura o molenda confermata senza fascicolo | la partita in «Coda Attiva» |
| «Punti da riconciliare» | nel riepilogo del mattino | «Riconciliazione», punti aperti |
| «Scadenze SIAN» | nel riepilogo del mattino | «Registro SIAN» |
| «Link delle ricevute bloccati» | quando un link si blocca per troppi errori | la pesata in «Pesate» |
| «Documenti HACCP scaduti», «Documenti HACCP in scadenza» | nel riepilogo del mattino | «HACCP», documenti |
| «Prenotazioni da confermare» | a una prenotazione che aspetta l'ufficio | «Prenotazioni», da confermare |

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il gestionale è chiuso e l'utente ha abilitato le notifiche desktop | Con «Notifiche push degli eventi dell'ufficio» acceso, la notifica arriva sul computer o sul telefono con un testo generico. |
| V2 | L'utente apre il gestionale dopo le 7:30 | Non riceve la notifica del riepilogo; vede gli stessi numeri in «Da guardare in ufficio» (R13). |
| V3 | Tablet, mulettista o sola lettura | Non ricevono mai le notifiche dell'ufficio, neanche se le scelgono. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Le notifiche dell'ufficio (tabella sopra) arrivano solo a titolare, amministratori e ufficio; mai a tablet, mulettista o sola lettura. | Permesso |
| R2 | Ogni utente sceglie quali notifiche ricevere, in «Impostazioni › Preferenze personali › Notifiche» o in «Preferenze notifiche» del «Centro notifiche». | Permesso |
| R3 | Un utente nuovo parte con tutte le notifiche (titolare, amministratori, ufficio); «Nuovo cliente», «Nuova pesata», «Pesata aggiornata» (tablet); «Nuova pesata», «Pesata aggiornata» (mulettista); nessuna (sola lettura). | Automatico |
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
| R14 | Le notifiche push dell'ufficio partono solo con «Notifiche push degli eventi dell'ufficio» acceso (all'inizio spento), e solo agli utenti dell'ufficio attivi che hanno scelto quella notifica. | Automatico · configurabile |
| R15 | Le notifiche push delle attività («Nuovo cliente», «Nuova pesata», aggiornamenti di pesate e coda) partono verso tutti i dispositivi iscritti, di ogni ruolo, a ogni modifica, senza guardare le preferenze e anche con le push dell'ufficio spente. | Automatico |
| R16 | Una notifica push più vecchia di un'ora non viene più consegnata. | Automatico |
| R17 | Il clic su «Crediti scaduti» apre «Crediti aperti» con il filtro di sempre (crediti con residuo), non con i soli scaduti. | Calcolo |
| R18 | Le regole della sezione «Notifiche» le vedono ufficio, amministratori e titolare; le cambiano solo amministratori e titolare. | Permesso |
| R19 | Ogni cambio delle regole resta nel registro attività con chi l'ha fatto; la sezione mostra «Ultima modifica: … (…)». Ogni riepilogo inviato resta nel registro con i suoi conteggi. | Registro |

## Esempio
Alle 7:30 di martedì: 2 crediti sono scaduti lunedì, 1 correzione dell'olio aspetta da mercoledì scorso, 4 punti della riconciliazione sono aperti da 5 giorni, nessuna scadenza SIAN.

Arrivano tre notifiche: «Nuovi crediti scaduti: 2», «Correzioni da confermare da più di 24 ore: 1», «Punti aperti da più giorni: 4». Mercoledì gli stessi 2 crediti non si segnalano più; la correzione e i punti, se ancora aperti, sì.

## Che cosa resta registrato
- Nel registro attività («Movimenti»): ogni riepilogo inviato con i conteggi, ogni cambio delle regole.
- Nel «Centro notifiche» di ogni browser: le ultime 100 notifiche ricevute lì.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Riepilogo del mattino (7:30)» (Regole amministrative › Notifiche) | acceso | Il riepilogo del mattino (R9). |
| «Notifiche push degli eventi dell'ufficio» (Regole amministrative › Notifiche) | spento | Le push dell'ufficio (R14). |
| «Promemoria dei punti aperti (giorni)» (Regole amministrative › Crediti e incassi) | 3 | Quando un punto da riconciliare entra nel riepilogo (R11). |
| «Promemoria prima della scadenza (giorni)» (Regole amministrative › HACCP) | 30 | Quando un documento HACCP è «in scadenza» (R12). |
| Notifiche scelte (Impostazioni › Preferenze personali › Notifiche) | vedi R3 | Quali notifiche riceve l'utente (R2). |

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
| D3 | Le notifiche «Nuova pesata» e «Aggiornamento coda» sul telefono servono, o sono troppe? | Ufficio, Molitura, Mulettista | Oggi arrivano a ogni modifica a tutti i dispositivi iscritti, anche a chi le ha tolte dalle preferenze (R15). |
| D4 | Manca qualche avviso importante? Per esempio una bilancia o un muletto che smettono di comunicare. | Ufficio, Pesatore | Oggi un dispositivo silenzioso si vede solo nella «Dashboard» (vedi [UC-CTR-01](../controllo/UC-CTR-01-dashboard.md)). |

<!-- tecnico -->
## Riferimenti tecnici
- Eventi dell'ufficio: `apps/backend/oilmill/services/staff_alerts.py` (`publish`, `summary`, `run_digest`, task `daily_digest`; `CORRECTION_REMINDER_AGE=24h`; audit `staff.digest_sent` con `actor=None`), gruppo websocket `staff` (`consumers.StaffEventsConsumer`, `allowed_roles = STAFF`), payload ridotto da `realtime.slim_event`.
- Tipi e preferenze: `notification_prefs.py` (`OPERATIONS_TYPES`, `STAFF_TYPES`, `DEFAULT_PREFERENCES`, `types_for`), specchio `apps/web-ui/src/notifications/notificationTypes.js`; salvataggio con `PATCH /api/v1/me/` (`views/profile_public.current_user`).
- Push: `push_notifications.py` (`send_staff_push` filtra ruolo STAFF, utente e profilo attivi, preferenza; `send_push_event` per gli eventi operativi invia a `PushSubscription.objects.all()` meno l'attore, senza filtro; `PUSH_TTL_SECONDS=3600`, `PUSH_TIMEOUT_SECONDS=5`); gli eventi operativi partono da `signals._broadcast_after_commit` a ogni `post_save` di `Customer`, `Weighing`, `QueueTicket`. Serve `OILMILL_VAPID_PRIVATE_KEY`.
- Beat: `CELERY_BEAT_SCHEDULE["staff-daily-digest"]` alle 07:30 (`CELERY_TIMEZONE=Europe/Rome`).
- Politica: sezione `notifications` di `AdminPolicy.SECTIONS` (`push_staff_events` default False, `staff_digest_enabled` default True); `reconciliation_reminder_days=3` (sezione `credits`), `haccp_expiry_warning_days=30` (sezione `haccp`). `GET /admin-policy/notifications/` STAFF, PATCH ADMINS. UI `features/notifications/StaffAlertsPolicyPanel.jsx`.
- UI: `notifications/NotificationProvider.jsx` (`MAX_VISIBLE_TOASTS=4`, `TOAST_LIFETIME_MS=10000`, `MAX_STORED_NOTIFICATIONS=100`, chiave `oilmill_notifications:v2` in localStorage), `components/NotificationPanel.jsx`, `features/notifications/StaffAlertSummary.jsx` (`GET /staff-alerts/summary/`), `staffEvents.js` (collegamenti), `public/service-worker.js`.
- Test: `apps/backend/oilmill/tests/test_staff_alerts.py`, `test_push_filter.py`; E2E `tests/e2e/staff-notifications.spec.js`, `notifications.spec.js`.
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §7 (WP-NOT), `docs/specs/fase-2-pagamenti-e-limiti.md` (AC-42, AC-43).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R15, D3 | `send_push_event` invia gli eventi operativi a tutte le sottoscrizioni (anche tablet, mulettista, sola lettura e utenti disattivati) a ogni salvataggio, senza preferenze e senza la politica `push_staff_events`. La specifica WP-NOT lo lascia «come oggi» e filtra solo gli eventi dell'ufficio. | Filtrare per utente attivo e preferenza come `send_staff_push`, e limitare ai soli `*.created`; da decidere con D3. |
| X2 | R13, R10 | Il riepilogo è solo un evento websocket (e push, se accese): chi non è collegato alle 7:30 lo perde, e `overdue_notified_at` marca comunque i crediti come notificati. | Conservare l'ultimo riepilogo e mostrarlo alla prima apertura del giorno, o spostare l'orario secondo D1. |
| X3 | R17 | `staffEvents.js` porta a `/credits?status=overdue` (toast e conteggio), ma `CreditsPage.jsx` parte sempre con `status: 'with_residual'` e non legge l'URL. | Leggere `status` dall'URL in `CreditsTab`. |
| X4 | R8 | Il conteggio «Link bloccati» apre `/weighings` senza evidenziare nulla, e il toast `portal.locked` evidenzia la pesata solo se è tra le righe caricate (piano-ripresa §6). | Un filtro «link bloccati» nella pagina Pesate. |

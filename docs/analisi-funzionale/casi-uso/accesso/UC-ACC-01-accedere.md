---
id: UC-ACC-01
titolo: Accedere al gestionale
area: Accesso, ruoli e funzionamento senza rete
attori: [Titolare, Amministrazione, Ufficio, Mulettista, Molitura]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 8
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-ACC-01 · Accedere al gestionale

## In breve
Ogni persona entra nel gestionale con il proprio nome utente e la propria password. Il sistema limita i tentativi sbagliati, per impedire a qualcuno di indovinare le password. Una volta entrati si resta dentro su quel dispositivo per 30 giorni dall'ultimo uso, finché non si preme «Esci».

Si può anche entrare con un account aziendale esterno (accesso «SSO»): è **spento** finché il Titolare non decide di usarlo.

Nel menu dell'utente si legge la versione del gestionale in uso. Dopo un aggiornamento il gestionale mostra a ogni persona, una volta, le novità delle versioni che non ha ancora visto.

## Chi lo fa e quando
- **Tutte le persone con un account**: ufficio, amministrazione, titolare, operatore del tablet della molitura, mulettista.
- All'inizio del turno, oppure quando il gestionale chiede di nuovo l'accesso (sessione scaduta, account disattivato, password cambiata).
- I tablet e i computer condivisi di solito restano collegati per tutta la campagna.

## Prima di iniziare
- La persona deve avere un account, creato da un amministratore (vedi [UC-ACC-02](UC-ACC-02-utenti-ruoli.md)).
- Alla prima installazione non esiste nessun account: il primo si crea con il codice di configurazione (V4 e [UC-ACC-04](UC-ACC-04-dati-frantoio.md)).

## Come si svolge
1. Si apre l'indirizzo del gestionale nel browser, o l'app installata sul dispositivo (V13): compare la pagina «Accedi» («Accedi con le tue credenziali»), con il nome e il logo del frantoio.
2. Si scrivono «Username» e «Password» e si preme «Accedi».
3. Se sono giusti, si apre la pagina iniziale del proprio ruolo: «Dashboard» per ufficio e amministratori, «Coda» per il tablet, «Vista tablet» per il mulettista, «Impostazioni» per il visualizzatore.
4. Si resta collegati su quel dispositivo anche chiudendo il browser.
5. Per uscire si preme «Esci»: si esce solo da quel dispositivo.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Nome utente o password sbagliati | Compare «Credenziali non valide.» e si riprova. |
| V2 | Troppi tentativi sbagliati | Compare «Troppi tentativi di accesso: riprova tra qualche minuto.» (R4, R5). |
| V3 | L'account è stato disattivato | Anche con la password giusta compare «Credenziali non valide.» (R3). |
| V4 | Primo avvio, nessuna persona ha un account | La pagina dice «Primo avvio: crea il primo utente, che sarà il superuser.» e chiede «Codice di configurazione», «Nome», «Cognome», «Username» e «Password (almeno 8 caratteri)»; si preme «Crea il primo utente». |
| V5 | Il dispositivo si accende senza rete | Con il collegamento sicuro (HTTPS, la scelta iniziale dell'installazione) la pagina si apre anche senza rete. Se l'ultima persona collegata era entrata nelle ultime 24 ore, il gestionale si apre con lei in attesa di verifica (vedi [UC-ACC-03](UC-ACC-03-lavorare-senza-rete.md)). Senza HTTPS la pagina senza rete non si apre. |
| V6 | Si preme «Esci» senza rete | Compare «Uscita non disponibile offline»: per uscire serve il collegamento (R13). |
| V7 | Si preme «Esci» con operazioni non ancora inviate | Si sceglie tra «Resta», «Esci e conserva» (partono al prossimo accesso della stessa persona, entro 48 ore) ed «Elimina ed esci» (vedi [UC-ACC-03](UC-ACC-03-lavorare-senza-rete.md)). |
| V8 | Un amministratore disattiva l'account o ne cambia la password mentre la persona lavora | La persona viene fatta uscire subito, su tutti i dispositivi, e rivede la pagina di accesso (R14). |
| V9 | Accesso SSO acceso | Compare il pulsante «Accedi con SSO». Si entra con l'account aziendale esterno, senza la password del gestionale (R20-R29). |
| V10 | Accesso SSO, prima volta, esiste già un account del gestionale con la stessa email | Si apre «Collega l'account SSO»: si scrive la password dell'account esistente e si preme «Collega e accedi». Da quel momento l'accesso SSO usa quell'account (R25). |
| V11 | Accesso SSO acceso e accesso con password spento | Si vede solo «Accedi con SSO». Il collegamento «Accedi con credenziali locali» resta per i superuser (R26). |
| V12 | Pagina di amministrazione tecnica | I superuser possono entrare anche nella pagina tecnica usata dall'installatore: valgono gli stessi limiti di tentativi e la stessa regola dell'accesso SSO (R31). |
| V13 | Si vuole il gestionale come app sul dispositivo | Con il collegamento sicuro (HTTPS) il menu dell'utente offre «Installa app»; nelle viste a schermo intero («Vista tablet», «Vista pubblica») lo offre il «Menu». Su iPhone e iPad si apre invece «Installa OilMill», con i due passi «Tocca Condividi nella barra di Safari.» e «Scegli Aggiungi alla schermata Home.». Dopo, il gestionale si apre dall'icona, con lo stesso accesso (R32). |
| V14 | Il gestionale è stato aggiornato a una versione con novità | In alto, nelle pagine con il menu, compare per esempio «Novità della versione 0.8.0» con «Vedi» e «Chiudi»; «Novità» nel menu dell'utente le riapre quando si vuole (R36-R39). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Nome utente e password sono obbligatori: senza, compare «Username e password sono obbligatori.» | Blocco |
| R2 | Con nome utente o password sbagliati compare «Credenziali non valide.»: il sistema non dice quale dei due è sbagliato. | Blocco |
| R3 | Un account disattivato non entra nemmeno con la password giusta, e riceve lo stesso messaggio di una password sbagliata. | Blocco |
| R4 | Dopo 10 password sbagliate per lo stesso nome utente dallo stesso dispositivo, quel dispositivo non può più provare quel nome utente per 15 minuti. Gli altri dispositivi possono. | Blocco · configurabile |
| R5 | Dopo 50 password sbagliate per lo stesso nome utente da qualunque dispositivo, nessuno può entrare con quel nome utente per 15 minuti, **nemmeno la persona giusta con la password giusta**. Prima dei 15 minuti lo sblocca solo il tecnico. | Blocco · configurabile |
| R6 | I 15 minuti partono dal primo errore e non si allungano con i tentativi rifiutati durante il blocco. | Calcolo |
| R7 | Un accesso riuscito azzera gli errori contati per quel nome utente su quel dispositivo e quelli totali; gli errori degli altri dispositivi scadono da soli. | Automatico |
| R8 | Il nome utente si scrive esattamente come è stato creato, maiuscole comprese: «Mario.Rossi» non entra nell'account «mario.rossi». | Blocco |
| R9 | Da uno stesso dispositivo si possono fare al massimo 10 tentativi di accesso al minuto, per qualunque nome utente. Oltre compare «Troppe richieste: riprova tra N secondi.», con i secondi da aspettare (per esempio «riprova tra 42 secondi»). | Blocco · configurabile · cambiata il 29/12/2026 |
| R10 | Una volta entrati si resta collegati per 30 giorni; ogni uso del gestionale fa ripartire i 30 giorni. Non c'è uscita automatica per inattività. | Automatico · configurabile |
| R11 | Chiudere il browser o spegnere il dispositivo non fa uscire. | Automatico |
| R12 | «Esci» chiude solo la sessione di quel dispositivo: la stessa persona resta collegata sugli altri. | Automatico |
| R13 | Senza rete non si può uscire. | Blocco |
| R14 | Quando un account viene disattivato o la sua password viene cambiata, tutte le sue sessioni si chiudono subito, su tutti i dispositivi. | Automatico |
| R15 | Un cambio di ruolo vale subito, senza dover rientrare. | Automatico |
| R16 | Nessuno può cambiare da solo la propria password e non esiste «Password dimenticata»: la password la cambia un amministratore da «Utenti» (vedi [UC-ACC-02](UC-ACC-02-utenti-ruoli.md)). | Permesso |
| R17 | Una password nuova deve avere almeno 8 caratteri, non può essere fatta solo di numeri, non può essere una password troppo comune né troppo simile al nome utente, al nome o all'email. | Blocco |
| R18 | Il primo account si crea solo con il codice di configurazione che il server stampa all'avvio, e solo finché nessuna persona ha un account. Diventa «Superuser». | Blocco |
| R19 | Con un codice sbagliato compare «Codice di configurazione non valido»; maiuscole, spazi e trattini nel codice non contano. | Blocco |
| R20 | L'accesso SSO compare solo se è acceso sia dal tecnico per l'installazione sia dal superuser in «Configurazione». All'inizio è spento. | Automatico · configurabile |
| R21 | Una sessione aperta con l'SSO dura 12 ore dall'accesso, anche se si sta lavorando; poi bisogna rientrare. | Automatico · configurabile |
| R22 | Con l'SSO il ruolo viene dai gruppi dell'account aziendale e si ricalcola a ogni accesso; con più gruppi vale il ruolo più alto. Un ruolo cambiato a mano in «Utenti» viene sovrascritto al successivo accesso SSO. | Automatico · configurabile |
| R23 | Chi non è in nessun gruppo collegato a un ruolo viene rifiutato con «Il tuo account SSO non ha un ruolo in OilMill…», salvo che sia indicato un «Ruolo di chi non è in nessun gruppo mappato» (mai amministratore né superuser). | Blocco · configurabile |
| R24 | Alla prima entrata SSO di una persona nuova il sistema crea da solo il suo account, con il ruolo dei suoi gruppi e senza password. Se la creazione automatica è spenta compare «Il tuo account SSO non è abilitato in OilMill…». | Automatico · configurabile |
| R25 | Un account del gestionale con la stessa email si collega all'SSO solo dopo aver scritto la sua password, e solo se l'email è verificata dal fornitore dell'account aziendale. Dopo 5 password sbagliate il collegamento si annulla; la richiesta scade dopo 10 minuti. | Blocco |
| R26 | Con «Consenti l'accesso locale (utente e password) quando l'SSO è attivo» spento, solo i superuser possono entrare con la password (accesso di emergenza). Gli altri ricevono «Accesso consentito solo tramite SSO (salvo gli account di emergenza).» | Blocco · configurabile |
| R27 | I gruppi dell'SSO non tolgono mai il ruolo di superuser all'ultimo superuser attivo. | Automatico |
| R28 | Un account disattivato non entra con l'SSO e non viene riattivato: compare «Il tuo account è disattivato: chiedi all'amministratore.» | Blocco |
| R29 | «Esci» non chiude la sessione presso il fornitore dell'account aziendale: premendo di nuovo «Accedi con SSO» sullo stesso dispositivo si può rientrare senza scrivere la password. | Automatico |
| R30 | Gli accessi con l'SSO, i collegamenti e i rifiuti restano nel «Registro attività». Gli accessi con password, le uscite e i tentativi sbagliati **non** restano registrati. | Registro |
| R31 | La pagina di amministrazione tecnica conta gli errori insieme alla pagina di accesso e segue le stesse regole R4, R5, R9 e R26. | Blocco |
| R32 | «Installa app» compare nel menu dell'utente e nel «Menu» delle viste a schermo intero, così anche il mulettista, che lavora nella «Vista tablet», può installare il gestionale. Compare solo dove il browser può installarlo (collegamento sicuro, app non ancora installata). L'app installata usa lo stesso accesso, la stessa sessione e le stesse regole della pagina nel browser. | Automatico · cambiata il 29/12/2026 |
| R33 | In «Issuer del provider (URL)» il superuser scrive l'indirizzo del fornitore dell'account aziendale: un indirizzo semplice, con solo l'indirizzo del sito e il percorso, senza parametri, frammento, credenziali o spazi. Altrimenti il salvataggio è rifiutato: «Indica l'issuer del provider: un URL http(s) senza parametri, frammento o spazi.». Il gestionale legge la configurazione del fornitore solo a quell'indirizzo: se il fornitore la manda altrove, «Accedi con SSO» dice «L'SSO non è configurato: chiedi all'amministratore.»; se non risponde, «Il provider SSO non risponde: riprova tra poco.»; se risponde con qualcosa che non è la sua configurazione, «Il provider SSO non ha completato l'accesso: riprova.». | Blocco · cambiata il 30/12/2026 |
| R34 | In «Configurazione», finché le impostazioni SSO non si leggono la scheda non mostra il modulo, e se la lettura non riesce mostra l'errore con «Riprova»: un salvataggio non spegne mai l'SSO per errore. | Blocco · cambiata il 01/01/2027 |
| R35 | In fondo al menu dell'utente c'è la versione del gestionale, per esempio «Versione 0.8.1 (c45d1fd)»: quella del server quando la pagina l'ha già letta, altrimenti quella della pagina (per esempio all'avvio senza rete). È solo da leggere. | Automatico |
| R36 | Dopo un aggiornamento, in cima alle pagine con il menu compare «Novità della versione …» con «Vedi» e «Chiudi», finché la persona non chiude le novità delle versioni uscite dopo l'ultima che ha visto, fino a quella in uso. Il titolo nomina la più recente di queste versioni. Chi non ha ancora visto nessuna novità (una persona nuova, o tutti al primo aggiornamento con questa funzione) vede quelle delle ultime versioni che ne hanno, anche se la versione in uso non ne ha. | Automatico · scelta provvisoria |
| R37 | «Vedi» apre la finestra «Novità»: al massimo le 5 versioni più recenti, ognuna con «Versione …», «Pubblicata il …» e l'elenco delle novità, e in fondo «Tutte le novità», che apre la pagina del manuale. «Chiudi», sull'avviso o nella finestra, segna come viste le novità fino alla versione in uso, per quella persona su tutti i suoi dispositivi: l'avviso non torna, neanche ricaricando. Se il server non riesce a registrarlo, l'avviso sparisce lo stesso e ricompare quando la pagina si ricarica. | Automatico · scelta provvisoria |
| R38 | «Novità», nel menu dell'utente accanto alla versione, riapre in ogni momento le novità delle ultime 5 versioni, viste o no. Se non ci sono novità, la voce non c'è. | Automatico · scelta provvisoria |
| R39 | L'avviso delle novità non compare nella «Vista pubblica» e nelle viste a schermo intero: con «Schermo intero automatico sulle viste tablet e pubblica» acceso (all'inizio per molitura, mulettista e sola lettura) la «Vista tablet» non lo mostra, e il mulettista lo vede nelle altre sue pagine, per esempio «Pesate». Non compare neanche in una copia del gestionale senza un numero di versione, come quelle di prova. | Automatico · scelta provvisoria |

## Esempio
Limiti iniziali: 10 errori per dispositivo, 50 errori in tutto, finestra di 15 minuti.

| Ora | Che cosa succede | Errori dal tablet | Errori totali | Esito |
|---|---|---|---|---|
| 8:00 | Primo errore dal tablet per «mario.rossi» | 1 | 1 | Si può riprovare |
| 8:04 | Decimo errore dal tablet | 10 | 10 | Il tablet è bloccato per «mario.rossi» fino alle 8:15 |
| 8:05 | Mario entra dal computer dell'ufficio con la password giusta | 10 | 0 | Entra; il tablet resta bloccato fino alle 8:15 |
| 8:15 | Scadono i 15 minuti del tablet | 0 | 0 | Il tablet può riprovare |

## Che cosa resta registrato
- Nel «Registro attività»: «Utente creato» per il primo utente, «Accesso SSO» (con il ruolo assegnato e quello di prima), «Account collegato all'SSO», «Accesso SSO rifiutato» con il motivo, «Collegamento SSO rimosso» (fatto dalla pagina tecnica).
- Gli accessi con password non compaiono da nessuna parte nel gestionale (R30).
- Per ogni persona, l'ultima versione di cui ha chiuso le novità (R37). Non va nel «Registro attività».

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| Errori per nome utente e dispositivo (impostazione dell'installazione, la cambia il tecnico) | 10 in 15 minuti | R4 |
| Errori totali per nome utente (impostazione dell'installazione) | 50 in 15 minuti | R5 |
| Tentativi di accesso al minuto per dispositivo (impostazione dell'installazione) | 10 | R9 |
| Durata della sessione (impostazione dell'installazione) | 30 giorni dall'ultimo uso | R10 |
| Durata della sessione SSO (impostazione dell'installazione) | 12 ore dall'accesso | R21 |
| Accesso SSO per l'installazione (impostazione dell'installazione) | spento | R20 |
| «Abilita l'accesso SSO / OAuth» (Configurazione › Impostazioni SSO, solo superuser) | spento | R20 |
| «Issuer del provider (URL)» (Configurazione › Impostazioni SSO) | vuoto | R33 |
| «Mappa gruppi → ruoli» (Configurazione › Impostazioni SSO) | vuota | R22 |
| «Ruolo di chi non è in nessun gruppo mappato» (Configurazione › Impostazioni SSO) | «Nessuno: accesso negato» | R23 |
| «Crea automaticamente i nuovi utenti SSO (con il ruolo dei loro gruppi)» (Configurazione › Impostazioni SSO) | acceso | R24 |
| «Consenti l'accesso locale (utente e password) quando l'SSO è attivo» (Configurazione › Impostazioni SSO) | acceso | R26 |

## Casi d'uso collegati
- [UC-ACC-02 · Gestire utenti e ruoli](UC-ACC-02-utenti-ruoli.md): chi crea gli account, cambia le password e decide i ruoli.
- [UC-ACC-03 · Lavorare senza rete](UC-ACC-03-lavorare-senza-rete.md): avvio senza rete, uscita con operazioni non inviate e «Nuova versione disponibile», che porta l'aggiornamento di cui qui si leggono le novità.
- [UC-ACC-04 · Impostare i dati del frantoio](UC-ACC-04-dati-frantoio.md): il primo avvio e la pagina «Configurazione».
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): dove si leggono gli accessi registrati.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Va bene che un computer dell'ufficio resti collegato per 30 giorni senza mai chiedere la password? Volete un'uscita automatica, per esempio a fine giornata o dopo un'ora senza uso? | Titolare, Ufficio | Oggi non c'è uscita per inattività (R10): chi passa davanti a un computer lasciato aperto lavora con l'account di un altro. |
| D2 | Ogni persona deve poter cambiare da sola la propria password? Serve un modo per recuperarla se la si dimentica? | Titolare | Oggi la cambia solo un amministratore (R16). |
| D3 | Se un account resta bloccato dai tentativi sbagliati (R5), deve poterlo sbloccare un amministratore dal gestionale, invece di aspettare 15 minuti o chiamare il tecnico? | Titolare | Durante la campagna 15 minuti senza accesso possono fermare la pesa o la coda. |
| D4 | Volete vedere nel registro attività chi è entrato, quando e da quale dispositivo, e i tentativi sbagliati? | Titolare | Oggi restano registrati solo gli accessi SSO (R30). |
| D5 | Il frantoio usa account aziendali esterni (per esempio di posta) con cui vorrebbe entrare anche nel gestionale? | Titolare | L'accesso SSO è pronto ma spento (R20); se non serve resta spento. |
| D6 | I tablet della molitura usano un account per ogni tablet, uno condiviso, o uno per persona? | Titolare, Molitura | Con un account condiviso il registro attività non dice quale persona ha fatto un'operazione, e «Esci» su un tablet non fa uscire gli altri (R12). |
| D7 | Il mulettista vede l'avviso delle novità solo nelle pagine con il menu, per esempio «Pesate», e non nella «Vista tablet» a schermo intero dove lavora (R39). Va bene, o deve vederlo anche lì? | Titolare, Mulettista | È una scelta provvisoria (scelta 90 del piano di ripresa): la conferma il titolare. |
| D8 | Il programma ora fa così (R36-R38): le novità delle versioni compaiono in un avviso nell'app, non in una notifica, con al massimo le 5 versioni non ancora viste; «Chiudi» lo toglie per sempre e «Novità» nel menu le riapre. Va bene? | Titolare | È una scelta provvisoria (scelta 89 del piano di ripresa): la conferma il titolare. Per chi non ha ancora visto nessuna versione vedi X9. |

<!-- tecnico -->
## Riferimenti tecnici
- Accesso con password: `auth_login` in `apps/backend/oilmill/views/auth.py` (`POST /api/v1/auth/login/`, solo corpo JSON dal commit 1a0330d5: un corpo urlencoded o multipart è 415 `unsupported_media_type`, contro il login CSRF da un form di un altro sito; la pagina manda già JSON con `apiFetch`; 400 senza credenziali, 401 «Credenziali non valide.», 403 solo SSO, 429 blocco per nome utente «Troppi tentativi di accesso: riprova tra qualche minuto.»; il 429 di `LoginRateThrottle` ha il testo italiano di `errors._throttled_detail`, «Troppe richieste: riprova tra N secondi.» o «… più tardi.» senza attesa, commit 6c92f79, per ogni throttle dell'API); stato: `auth_state` (`GET /api/v1/auth/state/`); uscita: `auth_logout` (chiude solo i socket della sessione, `signals.close_the_sockets_of_the_session`).
- Limiti: `apps/backend/oilmill/throttling.py` (`LoginRateThrottle` per IP, `reserve_login_attempt`, `clear_login_failures`, `LOGIN_FAILURE_WINDOW_SECONDS=900`, chiavi su username NFKC+casefold), impostazioni `OILMILL_LOGIN_MAX_FAILURES=10`, `OILMILL_LOGIN_MAX_FAILURES_TOTAL=50`, `OILMILL_THROTTLE_LOGIN=10/min`, `OILMILL_NUM_PROXIES` (1 in `docker-compose.prod.yml`). Sblocco: `manage.py unlock_login <username>` (azzera solo il contatore totale). Redis giù: fail-open.
- Sessione: `SESSION_COOKIE_AGE` da `OILMILL_SESSION_DAYS=30`, `SESSION_SAVE_EVERY_REQUEST=True` (scorrevole), `SESSION_EXPIRE_AT_BROWSER_CLOSE=False` in `apps/backend/config/settings.py`; pulizia giornaliera `tasks.clear_expired_sessions` alle 3:45. Password: `AUTH_PASSWORD_VALIDATORS` (similarità, min 8, comuni, numeriche).
- Primo avvio: `bootstrap_first_user` (`POST /api/v1/auth/bootstrap-first-user/`, solo JSON come il login, 1a0330d5; lock su `AppConfiguration`), codice `services/accounts.first_run_setup_code` (HMAC di `SECRET_KEY`), comando `first_run_setup`; `people()` esclude gli utenti di servizio dei dispositivi.
- Login dell'admin Django: `apps/backend/oilmill/admin_login.py` (`throttled_admin_login`, `PolicyAwareAdminAuthenticationForm`), montato su `/admin/login/` in `config/urls.py`. Politica solo SSO: `login_policy.py` (`sso_only_active`, `is_break_glass_account`, `spend_password_check_time`).
- SSO: `services/sso.py` (PKCE, `STATE_TTL_SECONDS=600`, `PENDING_LINK_TTL_SECONDS=600`, `MAX_LINK_ATTEMPTS=5`, `ROLE_PRIORITY`, `role_for_groups`, `_apply_role`, `_finish_login` con `set_expiry` assoluto da `OILMILL_SSO_SESSION_HOURS=12`); viste `views/oidc_views.py` (404 con `OILMILL_OIDC_ENABLED=false`); campi `oidc_*` di `AppConfiguration` (`models.py`: `oidc_enabled=False`, `oidc_allow_local_login=True`, `oidc_auto_create_users=True`, `oidc_default_role=""`, `oidc_role_map={}`); PATCH dei campi `oidc_*` solo superuser in `views/settings_dashboard.AppSettingsView`; `manage.py configure_sso` dalle variabili `OILMILL_OIDC_*`. Audit `sso.login`, `sso.link`, `sso.refused`, `sso.unlinked` (`admin.SSOIdentityAdmin`).
- Issuer e discovery (R33): `sso.plain_issuer` (57e7def1), controllato anche dal serializer delle impostazioni e da `manage.py configure_sso`; la richiesta della discovery non segue i redirect (`not_configured`, destinazione nel log); i valori che vengono dall'esterno vanno nel log con `%r`. Da e95aa83e una discovery che non è JSON è `provider_error`, non più `provider_unreachable`.
- UI: `apps/web-ui/src/pages/LoginPage.jsx` (nome e logo con `components/BrandMark.jsx`, commit 523f52c7), `SSOLinkConfirmPage.jsx`, `hooks/useCurrentUser.js` (snapshot di sessione offline, 24 h), `offline/logoutGuard.js`, `main.jsx` (`landingPathFor`, evento `oilmill:auth-lost`); chiavi `login.*`, `sso_link.*`, `offline.logout.*`.
- App installabile (V13, R32; commit 79a30bcb, a19e609e): `features/pwa/InstallMenuItem.jsx` nel menu dell'utente di `components/AppShell.jsx` e, dal commit f8ca98a2, `useInstallAction` nella tastiera del «Menu» di `components/FullscreenLayout.jsx` (`fullscreen-install`, con `InstallHelpModal` per iOS), `pwa/install.js` (`beforeinstallprompt`, iOS senza modalità standalone); chiavi `pwa.install.*`. L'apertura senza rete (V5) richiede il service worker di `src/sw/sw.js` (cd447986), che il browser registra solo con HTTPS (`docs/go-live.md` §2, «Offline con HTTPS»).
- Test: `apps/backend/oilmill/tests/test_login_protection.py`, `test_first_run.py`, `test_sso.py`, `test_sso_kill_switch.py`, `test_permissions.py` (disattivazione con sessione aperta); E2E `tests/e2e/first-run.spec.js`, `first-run-real.spec.js`, `sso-login.spec.js`, `sso-link.spec.js`, `roles-and-shell.spec.js`.
- Stato precedente: `docs/audit/2026-11-stato-progetto.md` §2 («sessioni scorrevoli di 30 giorni»), §5 (S5-S7, S14, corretti).
- Da a7c7fd67 (#108) la scheda SSO di `AdminPage` non mostra il modulo mentre la lettura è in corso o dopo che è fallita (R34; `admin-load-error` con «Riprova»).
- Da f5646c6e (#127) `GET /api/v1/auth/state/`, solo da autenticati, ha `app: {version, commit}` (le immagini ricevono `OILMILL_VERSION` e `OILMILL_COMMIT`), dal commit 4e5526b9 (#163) anche `seen_version`; non c'è nella risposta anonima, in `/healthz` né negli header. Dal commit 92519530 (#135) la riga della versione (R35) è l'ultima del menu utente: `AppVersion` in `components/AppShell.jsx` (`shell-app-version`, chiavi `common.app_version` e `common.app_version_no_commit`), con l'`app` del server da `hooks/useCurrentUser.js` (solo da una risposta autenticata, mai nello snapshot della sessione offline), altrimenti `appVersion` del bundle (`lib/appVersion.js`). Lo stesso `app` fa cercare l'aggiornamento (`pwa/register.offerUpdateFor`, vedi [UC-ACC-03](UC-ACC-03-lavorare-senza-rete.md) R29).
- Novità (R36-R39; 4e5526b9 #163, a13b072b #174, d673e8a2 #180; specifica `docs/specs/novita-versioni.md`): `UserProfile.seen_version` (`CharField(32)`, `db_default=""`, migrazione `0160_user_seen_version`); `POST /api/v1/auth/seen-version/` `{version}` (`views/auth.auth_seen_version`, `roles_required(*ALL_ROLES)`: 204 anche per una versione uguale o più vecchia, che non riporta indietro quella salvata; 400 `invalid_version` «Versione non valida: usa il formato X.Y.Z.»; 403 `not_authenticated` da anonimo) → `services/profiles.record_seen_version` (in `transaction.atomic` con `lock_profile`, `select_for_update` sul profilo; nessun `AuditEvent`, come le altre preferenze). UI `features/novita/`: `news.js` (`readNews` legge `/novita.json` una volta per caricamento con `report: false`, e un 404 vuol dire nessuna novità; `unseenNews` dà le versioni con `seen_version` < v ≤ `app.version`, al massimo `NEWS_MAX_VERSIONS` = 5, e con `seen_version` vuota o non valida, dal commit d673e8a2, le ultime fino ad `app.version` anche quando questa non ne ha; `latestNews` per «Novità» del menu; `releaseVersion` rifiuta le versioni che non sono `X.Y.Z`, come quelle di sviluppo e del dry run); `useNovita.js` (`dismiss`: `markVersionSeen` e il POST con `app.version`; un POST fallito lascia la versione del server, quindi il banner torna alla sessione dopo); `NovitaBanner.jsx` (`novita-banner`, `novita-banner-open`, `novita-banner-dismiss`, `novita-dialog`, `novita-dialog-all` verso `manualUrl('novita/')`), voce `shell-novita` in `AppShell.jsx`; chiavi `novita.*`. Il banner sta sotto `SyncBanner` e `UpdateBanner` di `AppShell.jsx`, mai sulle pagine di `PAGES_WITHOUT_NEWS` (`public_queue`); `components/FullscreenLayout.jsx` non lo monta (R39). `/novita.json` lo scrive la release (`scripts/release/version.py novita`, commit 3afcf05b, #161) e nginx lo serve con `Cache-Control: no-cache` (`apps/web-ui/nginx/default.conf`). Test `apps/backend/oilmill/tests/test_auth_seen_version.py`, `test_app_version.py`, `features/novita/__tests__/novita.test.jsx`; E2E `tests/e2e/novita.spec.js`, `shell.spec.js`.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R30 | L'accesso con password non scrive nessun evento di audit (né riuscito né fallito); Django aggiorna `User.last_login`, ma nessuna pagina lo mostra. L'SSO invece registra `sso.login` e `sso.refused`: le due strade sono incoerenti. | Registrare `auth.login`, `auth.login_failed` e `auth.logout` (id utente, esito, senza dati personali), da decidere con D4. |
| X2 | R5, R7 | Il blocco totale tiene fuori anche la persona giusta, e lo sblocco esiste solo da riga di comando (`unlock_login`). Inoltre un accesso riuscito azzera il contatore totale: chi indovina da più dispositivi riparte da zero ogni volta che la persona vera entra. | Un'azione «Sblocca l'accesso» in «Utenti» per gli ADMINS, con audit (D3); valutare se `clear_login_failures` debba azzerare solo il contatore dell'IP. |
| X3 | R16 | Non esiste il cambio della propria password né il recupero: `views/users.py` permette il reset solo a superuser e admin, `PATCH /api/v1/me/` accetta solo le preferenze. | Aggiungere «Cambia password» in «Impostazioni» › «Preferenze personali», con la vecchia password e i validatori; da decidere con D2. |
| X4 | R8 | Il login distingue le maiuscole (`ModelBackend`, `username` esatto), mentre il conteggio degli errori le ignora e l'SSO cerca i nomi liberi senza maiuscole. Vedi anche [UC-ACC-02](UC-ACC-02-utenti-ruoli.md) X3. | Login e unicità del nome utente senza distinzione di maiuscole. |
| X5 | R22 | Un ruolo cambiato a mano in «Utenti» su un account collegato all'SSO viene sovrascritto al login successivo, senza che `UsersPage` lo dica. | Mostrare in «Utenti» che l'account è gestito dall'SSO e avvisare al cambio di ruolo. |
| X6 | R10 | La sessione scorrevole di 30 giorni era già segnalata come «PARZIALE» nell'audit di novembre e non è cambiata. | Decidere con D1 un tempo massimo o un'uscita per inattività (per esempio per ruolo). |
| X7 | — | Il commento di `docker-compose.prod.yml` sul servizio `beat` cita una «SSO group sync» che in `tasks.py` non esiste. **Risolta in 79206f22 il 29/12/2026**: il commento elenca i compiti che `beat` lancia davvero, senza la sincronizzazione dei gruppi SSO. | Correggere il commento. |
| X8 | R25 | Scollegare un account dall'SSO (per esempio quando una persona cambia email aziendale) si può fare solo dal pannello tecnico: `SSOIdentityAdmin.delete_model` in `apps/backend/oilmill/admin.py`, con audit `sso.unlinked`. Nessuna pagina del gestionale lo offre, come lo sblocco dopo troppi tentativi (X2). | Un'azione «Scollega SSO» nella pagina «Utenti» per gli ADMINS, con lo stesso audit. |
| X9 | R36 | Trovata nell'aggiornamento del 02/01/2027. La specifica `docs/specs/novita-versioni.md` (§5 e criterio 7) dice che chi non ha ancora visto nessuna novità vede solo quelle della versione in uso. Dal commit d673e8a2 (#180) il codice mostra le ultime versioni con novità, fino a 5, anche quando la versione in uso non ne ha (`features/novita/news.js`, `unseenNews`). Il messaggio del commit rimanda l'aggiornamento della specifica alla #179, che al commit 8299aad4 non è in `main`. La specifica cita anche la migrazione `0165`; nel codice è la `0160_user_seen_version`. | Allineare la specifica al codice (la #179). |
| X10 | R39, D7 | Trovata nell'aggiornamento del 02/01/2027. La specifica (§5) vuole le novità «per tutti i ruoli, compresi tablet e mulettista»; il codice non le mostra nelle viste a schermo intero (`components/FullscreenLayout.jsx` non monta `NovitaBanner`), e la «Vista tablet» da cui lavora il mulettista lo è di default (`auto_close_fullscreen_views`). Il commit a13b072b (#174) lo dichiara una scelta provvisoria per il titolare. | Decidere con D7; se serve, un avviso compatto anche nel «Menu» di `FullscreenLayout.jsx`. |

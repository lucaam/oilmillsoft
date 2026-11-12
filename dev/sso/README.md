# SSO: Dex per lo sviluppo e provider reali in produzione

OilMillSoft accede con OpenID Connect: authorization code con PKCE S256, `state` e `nonce` usati una volta sola, ID token verificato (firma con le chiavi JWKS del provider, `iss`, `aud`, scadenza, `nonce`). Il codice è in `apps/backend/oilmill/services/sso.py`.

Questa cartella contiene **Dex**, un identity provider leggero per lo stack di sviluppo e per quello E2E. Le password qui sotto sono pubbliche: **mai in produzione**.

## Avvio in sviluppo

```bash
docker compose -f docker-compose.yml -f dev/sso/compose.yml up --build
```

Oppure una volta sola, nel `.env` della root del repository:

```bash
COMPOSE_FILE=docker-compose.yml:dev/sso/compose.yml
```

e poi il solito `docker compose up --build`.

Su Linux con la VPN (variante host network) servono quattro file, in quest'ordine:

```bash
docker compose -f docker-compose.yml -f docker-compose.linux.yml \
  -f dev/sso/compose.yml -f dev/sso/compose.linux.yml up --build
# oppure: COMPOSE_FILE=docker-compose.yml:docker-compose.linux.yml:dev/sso/compose.yml:dev/sso/compose.linux.yml
```

Apri <http://localhost:5176>, premi **Accedi con SSO** e inserisci email e password nel modulo di Dex. Usa `localhost` o `127.0.0.1` sullo stesso computer: l'issuer è `http://localhost:5556/dex`, quindi da un altro dispositivo della LAN l'SSO di sviluppo non funziona.

Senza l'override, `docker compose up` resta com'era: SSO spento. Le impostazioni già scritte nel database restano, ma il kill switch `OILMILL_OIDC_ENABLED` (non impostato) le nasconde e tutti gli endpoint OIDC rispondono 404.

## Utenti di Dex

Tutti hanno la password **`oilmill-sso-dev`**. I gruppi diventano ruoli con `OILMILL_OIDC_ROLE_MAP` (`dev/sso/compose.yml`, `docker-compose.e2e.yml`).

| Email | Gruppi | Cosa succede |
|---|---|---|
| `superuser@oilmill.test` | `oilmill-superuser` | superuser (`sso.superuser`) |
| `admin@oilmill.test` | `oilmill-admin` | amministratore |
| `office@oilmill.test` | `oilmill-office` | ufficio, entra sulla dashboard |
| `tablet@oilmill.test` | `oilmill-tablet` | tablet, entra sulla coda |
| `forklift@oilmill.test` | `oilmill-forklift` | mulettista, entra sulla vista tablet |
| `viewer@oilmill.test` | `oilmill-viewer` | visualizzatore |
| `nogroup@oilmill.test` | `oilmill-guests` (non mappato) | respinto: nessun ruolo |
| `link@oilmill.test` | `oilmill-office` | email verificata uguale a quella dell'utente locale `e2e.link`: si collega solo con la password locale |
| `unverified@oilmill.test` | `oilmill-admin`, email **non verificata** | email uguale a quella dell'utente locale `e2e.unverified`: l'email viene ignorata e nasce un account separato `sso.unverified` senza email; `e2e.unverified` non viene mai toccato |

Al primo accesso nasce un account con lo username di `preferred_username` (per esempio `sso.office`) e senza password locale. Il ruolo si riallinea ai gruppi a ogni accesso.

Gli utenti locali `e2e.link` ed `e2e.unverified` esistono solo nello stack E2E (`seed_e2e`). Per provare quei due casi nello stack di sviluppo, crea prima dalla pagina Utenti un utente con la stessa email.

## Come è collegato

1. Il browser apre `/api/v1/auth/oidc/login/`. Il backend mette in sessione `state`, `nonce` e il verificatore PKCE, poi rimanda a Dex.
2. Dopo il login, Dex rimanda alla callback `/api/v1/auth/oidc/callback/` con `code` e `state`.
3. Il backend accetta solo uno `state` emesso per quella sessione, e lo consuma. Scambia il codice con il verificatore PKCE e verifica l'ID token.
4. L'identità (issuer, `sub`) porta all'account, i gruppi danno il ruolo, il browser torna su `/`.

I dettagli per ambiente:

- **Issuer.** È l'indirizzo del browser, ed è anche l'`iss` dei token: `http://localhost:5556/dex`. Dex è pubblicato solo su `127.0.0.1:5556`.
- **Back-channel.** Dal container del backend `localhost:5556` non è Dex. `OILMILL_OIDC_BACKCHANNEL_URL=http://sso:5556/dex` porta sul nome del servizio le chiamate del backend: discovery, token, chiavi JWKS e userinfo. L'`iss` resta verificato contro l'issuer pubblico. Serve solo in sviluppo: con `OILMILL_DEBUG` spento viene ignorato e il log lo segnala.
- **Callback.** In sviluppo non è impostata: vale `/api/v1/auth/oidc/callback/` sull'indirizzo in uso tramite il proxy di Vite (`localhost:5176` o `127.0.0.1:5176`, entrambe registrate in `dex.yaml`). Così il cookie di sessione resta lo stesso dall'inizio alla fine del login.
- **Variante Linux.** Tutti i servizi sono sulla rete dell'host, quindi il backend raggiunge Dex su `localhost:5556`. Non serve il back-channel: `compose.linux.yml` lo azzera e fa ascoltare Dex solo su `127.0.0.1`.
- **Stack E2E.** L'issuer è `http://sso:5556/dex`, che il container di Playwright e il backend risolvono entrambi: niente back-channel. La callback è `http://web-ui:5176/api/v1/auth/oidc/callback/`.
- **Configurazione automatica.** `manage.py configure_sso`, nel comando di avvio del backend, scrive le variabili `OILMILL_OIDC_*` nelle impostazioni. Senza `OILMILL_OIDC_ISSUER` non fa nulla. La pagina Configurazione → SSO avvisa che le modifiche fatte lì durano fino al prossimo riavvio.
- **Variabile sbagliata.** Se una variabile è sbagliata (per esempio un JSON malformato in `OILMILL_OIDC_ROLE_MAP`), `configure_sso` scrive `!!! SSO CONFIGURATION ERROR` nel log del backend, lascia le impostazioni salvate com'erano ed esce senza errore: il backend parte lo stesso, anche in piena campagna. Controlla `docker compose logs backend` dopo ogni modifica. Con `--strict` invece fallisce, ed è utile per provare una configurazione prima di metterla in produzione.
- **Dex.** La configurazione è dentro l'immagine (`Dockerfile`, Dex fissato per digest). Dopo una modifica a `dex.yaml` serve `--build`.

## Regole di sicurezza

- **Identità.** Si riconosce una persona per (issuer, `sub`), mai per email.
- **Account esistenti.** Un account con la stessa email non si collega mai da solo. Serve che il provider dichiari l'email verificata (`email_verified`) e che la persona inserisca la password di quell'account. La pagina di collegamento non mostra né lo username né l'email dell'account. Dopo 5 password sbagliate si ricomincia: i tentativi sono contati nella cache con un incremento atomico, quindi richieste in parallelo non ne guadagnano altri, e valgono gli stessi limiti antiforzatura del login. I due passi del collegamento (conferma e annullamento) richiedono il token CSRF, anche se nessuno ha ancora fatto l'accesso.
- **Email non verificate.** Un'email non verificata viene ignorata, chiunque la usi: non serve a trovare, collegare o creare account, e non viene salvata. La persona entra (se i suoi gruppi le danno un ruolo) con un account nuovo e senza email, esattamente come se nessun account avesse quell'indirizzo: così l'accesso SSO non rivela quali email esistono in OilMill.
- **Account disattivati.** Non vengono mai riattivati né fatti entrare. Che un account sia disattivato si dice solo dopo la sua password, o a chi è già collegato a quell'account tramite l'SSO.
- **Durata della sessione.** Una sessione aperta con l'SSO finisce `OILMILL_SSO_SESSION_HOURS` ore dopo l'accesso (12 per default), anche se il tablet resta in uso. A quel punto si ripassa dal provider: chi è stato disattivato lì non entra più. Le sessioni aperte con la password restano di 30 giorni.
- **State.** Una richiesta di accesso vale 10 minuti e una volta sola. Uno `state` scaduto, sconosciuto o già usato viene respinto prima di chiedere i token.
- **Ruoli.** Si aggiornano dai gruppi a ogni accesso, e con più gruppi vale il ruolo più alto. Chi non è in un gruppo mappato riceve `OILMILL_OIDC_DEFAULT_ROLE` (mai admin o superuser), oppure viene respinto se è vuoto. Si diventa superuser solo da un gruppo mappato a superuser, e l'ultimo superuser attivo non viene mai declassato.
- **Solo SSO.** Con `OILMILL_OIDC_ALLOW_LOCAL_LOGIN=false` la password resta solo ai superuser, per emergenza, anche nell'admin di Django.
- **Logout.** È solo locale: la sessione del provider non viene chiusa (niente logout RP-initiated). Il Dex di sviluppo non tiene sessioni. Con un provider reale, su un tablet condiviso il login successivo potrebbe rientrare senza password: configura il provider con sessioni brevi o con la richiesta delle credenziali a ogni accesso, oppure esci anche dal provider.
- **Errori.** Al browser arriva solo un codice, che la UI traduce. I dettagli vanno solo nel log del backend: `docker compose logs backend | grep -i sso`.
- **Audit.** Gli eventi sono `sso.login`, `sso.link`, `sso.refused`, `sso.configured` e `sso.unlinked`, con issuer, id ed esito e senza dati personali.
- **Scollegare un'identità.** Admin di Django → SSO identities → elimina. Al prossimo accesso la persona rifà il collegamento.

## Produzione: un provider reale

Valgono per tutti i provider:

- **Client.** Un client *confidential* con il flusso authorization code. PKCE S256 è supportato da tutti i provider elencati sotto.
- **Redirect URI.** `https://<indirizzo del frantoio>/api/v1/auth/oidc/callback/`, con la barra finale, identica a `OILMILL_OIDC_CALLBACK_URL`.
- **Variabili.** Nel `.env` di produzione (modello in `.env.example`): `OILMILL_OIDC_ENABLED=true`, `OILMILL_OIDC_ISSUER`, `OILMILL_OIDC_CLIENT_ID`, `OILMILL_OIDC_CLIENT_SECRET`, `OILMILL_OIDC_CALLBACK_URL`, `OILMILL_OIDC_ROLE_MAP` e, se serve, scope, claim dei gruppi e ruolo predefinito. Mai `OILMILL_OIDC_BACKCHANNEL_URL`. Poi riavvia il backend. In alternativa, lascia vuoto `OILMILL_OIDC_ISSUER` e configura tutto da Configurazione → SSO: la discovery propone i valori.
- **Issuer.** Deve coincidere con l'`iss` dei token e con quello della discovery (`<issuer>/.well-known/openid-configuration`).
- **HTTPS verso il provider.** Con `OILMILL_DEBUG` spento l'issuer e gli endpoint che pubblica (autorizzazione, token, chiavi, userinfo) devono essere `https://`; fanno eccezione solo gli indirizzi di loopback (`localhost`, `127.0.0.1`). Il motivo: in chiaro, chiunque sulla stessa rete può sostituire le chiavi JWKS o la risposta del token e quindi **entrare in OilMill come chiunque, superuser compresi**. Il resto dell'applicazione può restare in HTTP sulla LAN: la regola vale solo per il traffico verso il provider.
  - Se il provider è sulla LAN senza TLS e accetti quel rischio (rete fidata, nessun dispositivo estraneo), imposta `OILMILL_OIDC_ALLOW_INSECURE_ISSUER=true`. È spento per default.
  - Senza l'opt-in, un issuer `http://` viene rifiutato in Configurazione → SSO (errore di validazione), da `configure_sso` (errore nel log, impostazioni invariate) e al login (codice `insecure_provider`).
- **Durata della sessione.** `OILMILL_SSO_SESSION_HOURS` (12 per default): ogni quante ore si ripassa dal provider. Più è breve, prima chi viene disattivato nel provider perde l'accesso.
- **Firma.** Il provider deve firmare gli ID token con una chiave asimmetrica (RS256, ES256, …). Le firme HMAC (HS256) vengono rifiutate.
- **Rete.** Il backend deve raggiungere il provider: per quelli in cloud serve l'HTTPS in uscita dalla LAN del frantoio.
- **Collaudo.** Prova un utente per ruolo e uno senza gruppi (deve essere respinto), poi controlla gli eventi `sso.*` nell'audit.

La mappa dei ruoli è un oggetto JSON da ruolo a gruppi del provider:

```json
{"admin": ["oilmill-admin"], "office": ["oilmill-office"], "tablet": ["oilmill-tablet"], "forklift": ["oilmill-forklift"], "viewer": ["oilmill-viewer"]}
```

### Keycloak

- **Client.** Client OpenID Connect `oilmill` con Client authentication ON e solo Standard flow. In Valid redirect URIs metti la callback; in Advanced imposta PKCE Code Challenge Method `S256`.
- **Issuer.** `https://<keycloak>/realms/<realm>`.
- **Gruppi.** In Client scopes → `oilmill-dedicated` aggiungi il mapper *Group Membership*, con Token claim name `groups`, *Full group path* OFF (altrimenti i nomi arrivano come `/oilmill-office`) e Add to ID token ON. Gli scope sono `openid email profile` (`OILMILL_OIDC_SCOPES`): il mapper non chiede uno scope `groups`.
- **Email verificata.** Keycloak invia `email_verified`. Attiva *Verify email* nel realm se gli utenti possono cambiare la propria email.

### Microsoft Entra ID

- **App registration.** Piattaforma Web con la callback come redirect URI. In Certificates & secrets crea il client secret, e annota quando scade.
- **Issuer.** `https://login.microsoftonline.com/<tenant-id>/v2.0`, del tuo tenant e non `common`: l'`iss` contiene il tenant id.
- **Scope.** `openid email profile`.
- **Gruppi.** In Token configuration → Add groups claim → Security groups, nell'ID token. Il claim `groups` contiene gli Object ID (GUID), quindi la mappa dei ruoli usa i GUID. Con più di 200 gruppi Entra non manda il claim (*overage*): limita ai gruppi assegnati all'applicazione. In alternativa usa gli *App roles*: crea ruoli con Value `oilmill-office` ecc., assegnali a utenti o gruppi e imposta `OILMILL_OIDC_GROUPS_CLAIM=roles`, con i Value nella mappa.
- **Email non verificata.** Entra **non invia `email_verified`**, e il suo claim `email` è modificabile e non verificato. OilMill quindi ignora quell'email: non collega mai un account locale esistente, e al primo accesso crea un account nuovo e senza email, anche se un account locale ha lo stesso indirizzo. Cosa fare:
  - non creare account locali per chi entrerà con l'SSO: lasciali nascere al primo accesso (`OILMILL_OIDC_AUTO_CREATE_USERS=true`), con il ruolo dai gruppi, e tieni locali solo gli account di emergenza superuser;
  - se un account locale esiste già, la persona entrerà con un account nuovo. Lo storico dell'audit resta sul vecchio account: disattivalo (pagina Utenti) dopo il primo accesso SSO, così non restano due modi di entrare.

### Authentik

- **Provider.** Provider *OAuth2/OpenID*, client type Confidential, redirect URI (strict) la callback.
- **Signing Key.** Scegli un certificato. Senza certificato authentik firma in HS256 e OilMill rifiuta i token.
- **Issuer.** `https://<authentik>/application/o/<slug>/`: va bene anche con la barra finale.
- **Scope e gruppi.** Scope `openid email profile`: in authentik lo scope `profile` porta già il claim `groups`, con i nomi dei gruppi.
- **Email verificata.** Controlla cosa restituisce la mapping dello scope `email` per `email_verified`. Se vale sempre `true`, chi può cambiare la propria email in authentik potrebbe farsi offrire il collegamento a un account altrui: la password locale resta comunque necessaria, ma è meglio impedire agli utenti di cambiare l'email.

### Google

- **Client.** Google Cloud Console → OAuth client ID di tipo Web application, con la callback in Authorized redirect URIs.
- **Chi può entrare.** Con Google Workspace imposta la schermata di consenso come *Internal*: altrimenti qualsiasi account Google può accedere, con il ruolo predefinito.
- **Issuer e scope.** `https://accounts.google.com`, con scope `openid email profile`.
- **Gruppi.** Google non mette gruppi nell'ID token: tutti ricevono `OILMILL_OIDC_DEFAULT_ROLE`, e il ruolo viene riapplicato a ogni accesso, quindi un cambio manuale dalla pagina Utenti non dura. Va bene solo se tutti gli utenti SSO hanno lo stesso ruolo. Altrimenti metti davanti a Google un provider con i gruppi (Keycloak o authentik come identity broker).
- **Email verificata.** Google invia `email_verified`.

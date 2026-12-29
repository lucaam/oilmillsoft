---
title: SSO
description: Accesso con un provider OpenID Connect (Keycloak, Entra ID, Authentik, Google), ruoli dai gruppi e collegamento degli account esistenti.
sidebar:
  order: 8
---

OilMillSoft può far entrare le persone con un provider OpenID Connect: authorization code con
PKCE S256, `state` e `nonce` usati una volta sola, ID token verificato. L'SSO è spento per
impostazione predefinita, per scelta del titolare: si accende solo se il frantoio ha già un provider.

Due interruttori:

- `OILMILL_OIDC_ENABLED` nel `.env` è l'interruttore dell'installazione. Con `false` ogni endpoint
  OIDC risponde 404 e la pagina di accesso non mostra **Accedi con SSO**, qualunque cosa dicano le
  impostazioni salvate.
- Le impostazioni del provider stanno nel database. Si scrivono dalle variabili `OILMILL_OIDC_*`
  (a ogni avvio del backend, con `manage.py configure_sso`) oppure dalla scheda **Impostazioni SSO**.

## Prima di iniziare

- **Provider in HTTPS.** Con debug spento l'issuer e i suoi endpoint devono essere `https://`
  (fanno eccezione solo `localhost` e `127.0.0.1`). In chiaro, chiunque sulla rete può sostituire
  le chiavi o i token ed entrare come chiunque, superuser compresi. Il resto del programma può
  restare in HTTP sulla LAN.
- **Rete.** Il backend deve raggiungere il provider; per un provider in cloud serve HTTPS in
  uscita dalla LAN.
- **Client.** Un client *confidential* con il flusso authorization code.
- **Redirect URI.** `http(s)://<indirizzo del frantoio>/api/v1/auth/oidc/callback/`, con la barra
  finale, identico a `OILMILL_OIDC_CALLBACK_URL`.
- **Firma.** ID token firmati con una chiave asimmetrica (RS256, ES256, ...). Le firme HMAC
  (HS256) vengono rifiutate.

Se il provider è sulla LAN senza TLS e il titolare accetta il rischio (rete fidata, nessun
dispositivo estraneo), `OILMILL_OIDC_ALLOW_INSECURE_ISSUER=true` lo ammette. È spento per impostazione predefinita.

:::caution
Con l'installazione in HTTP la callback è un indirizzo `http://`. Google ed Entra ID lo rifiutano:
accettano `http://` solo per `localhost`. Con questi due provider serve l'[HTTPS](/manuale/installazione/https/).
:::

Le regole dei due provider, dalla loro documentazione:

- Google (`developers.google.com/identity/protocols/oauth2/web-server`, "Redirect URI
  validation rules"): la callback deve essere `https://`, non può essere un indirizzo IP e il
  dominio deve finire con un suffisso pubblico (`.it`, `.com`, ...). `frantoio.lan` o
  `192.168.1.10` non vanno bene: usa un nome di un dominio del frantoio, per esempio
  `frantoio.example.it`. Google non contatta la callback: il nome può risolversi anche solo nella
  rete del frantoio.
- Microsoft Entra ID (`learn.microsoft.com/entra/identity-platform/reply-url`, "Supported
  schemes"): la callback deve essere `https://`; `http://` vale solo per `localhost`.

## Configurare con le variabili d'ambiente

1. Registra il client presso il provider (sezione [Provider](#provider)).
2. Nel `.env`:
   ```sh
   OILMILL_OIDC_ENABLED=true
   OILMILL_OIDC_ISSUER=https://sso.example.it/realms/frantoio
   OILMILL_OIDC_CLIENT_ID=oilmill
   OILMILL_OIDC_CLIENT_SECRET=<segreto del client>
   OILMILL_OIDC_CALLBACK_URL=https://frantoio.example.it/api/v1/auth/oidc/callback/
   OILMILL_OIDC_ROLE_MAP={"admin": ["oilmill-admin"], "office": ["oilmill-office"], "tablet": ["oilmill-tablet"], "forklift": ["oilmill-forklift"], "viewer": ["oilmill-viewer"]}
   ```
   Le altre variabili (scope, claim dei gruppi, ruolo predefinito, solo SSO) sono in
   [Variabili d'ambiente](/manuale/riferimento/variabili/#sso); quelle non impostate prendono il
   valore predefinito.
3. Prova la configurazione prima di riavviare:
   ```sh
   docker compose run --rm --no-deps backend python manage.py configure_sso --strict
   ```
   Con `--strict` una variabile sbagliata fa fallire il comando. Il comando scrive le impostazioni
   nel database se sono corrette.
4. Applica:
   ```sh
   docker compose up -d
   ```
5. Controlla il log:
   ```sh
   docker compose logs backend | grep -i sso
   ```
   Atteso: `SSO configured for <issuer>: ...` oppure `SSO settings for <issuer> unchanged`.

Con `OILMILL_OIDC_ISSUER` impostato le variabili descrivono tutta la configurazione: a ogni avvio
riscrivono le impostazioni, e le modifiche fatte nella scheda **Impostazioni SSO** durano solo
fino al riavvio successivo. La scheda lo dice con **Impostazioni gestite dall'ambiente**.

<!-- screenshot: admin-sso | /administration | superuser | La scheda Impostazioni SSO con le impostazioni gestite dall'ambiente -->

![La scheda Impostazioni SSO con le impostazioni gestite dall'ambiente](../../../assets/screenshot/admin-sso.png)

:::caution
Una variabile sbagliata (per esempio un JSON malformato in `OILMILL_OIDC_ROLE_MAP`) non ferma il
backend, anche in piena campagna: il log mostra `!!! SSO CONFIGURATION ERROR` e le impostazioni
salvate restano quelle di prima. Controlla il log dopo ogni modifica.
:::

## Configurare dalla scheda Impostazioni SSO

1. Nel `.env` metti `OILMILL_OIDC_ENABLED=true` e lascia vuoto `OILMILL_OIDC_ISSUER`, poi applica con `up -d`.
2. Entra come Superuser. Dal menu, in **Sistema**, apri **Configurazione** e scegli la scheda **Impostazioni SSO**.
3. Attiva **Abilita l'accesso SSO / OAuth**.
4. Scrivi l'**Issuer del provider (URL)** e premi **Discovery**: il programma propone endpoint, claim dei gruppi e scope.
5. Compila **Client ID**, **Client secret**, **URL di callback**, **Mappa gruppi → ruoli (JSON)** e **Ruolo di chi non è in nessun gruppo mappato**.
6. Scegli le regole: **Consenti l'accesso locale (utente e password) quando l'SSO è attivo** e **Crea automaticamente i nuovi utenti SSO (con il ruolo dei loro gruppi)**.
7. Premi **Salva impostazioni SSO**.

Con `OILMILL_OIDC_ENABLED=false` la scheda mostra **SSO disattivato per questa installazione**:
la configurazione resta salvata ma non viene usata.

## Ruoli dai gruppi

- La mappa è un oggetto JSON da ruolo a gruppi del provider. Ruoli ammessi: `superuser`, `admin`,
  `office`, `tablet`, `forklift`, `viewer`.
- Il ruolo si riallinea ai gruppi a ogni accesso; con più gruppi vale il ruolo più alto. Un
  cambio di ruolo fatto a mano dalla pagina **Utenti** dura fino al prossimo accesso SSO.
- Chi non è in un gruppo mappato riceve `OILMILL_OIDC_DEFAULT_ROLE` (`viewer`, `forklift`,
  `tablet` o `office`, mai `admin` o `superuser`). Vuoto: l'accesso è negato.
- Si diventa superuser solo da un gruppo mappato a `superuser`, e l'ultimo superuser attivo non
  viene mai declassato.

## Collegare gli account esistenti

- Una persona è riconosciuta dalla coppia issuer e `sub` del provider, mai dall'email.
- Con `OILMILL_OIDC_AUTO_CREATE_USERS=true` (valore predefinito), al primo accesso SSO nasce un account
  nuovo, senza password locale, con lo username del claim `preferred_username`. Con `false` chi
  non ha già un account collegato viene respinto con
  **Il tuo account SSO non è abilitato in OilMill: chiedi all'amministratore.**
- Se esiste già un account locale con la stessa email, il collegamento avviene solo se il
  provider dichiara l'email verificata (`email_verified`). La persona vede la pagina
  **Collega l'account SSO**, inserisce la password dell'account esistente e preme
  **Collega e accedi**. Dopo 5 password sbagliate deve ricominciare.
- Un'email non verificata viene ignorata: la persona entra con un account nuovo e senza email.
- Gli account disattivati non vengono mai riattivati né fatti entrare.

Per scollegare un'identità: admin di Django (`/admin/`), "SSO identities", elimina la riga.
L'audit registra `sso.unlinked`; al prossimo accesso la persona rifà il collegamento.

## Solo SSO

Con `OILMILL_OIDC_ALLOW_LOCAL_LOGIN=false` la password resta solo ai superuser, per emergenza,
anche nell'admin di Django. Tieni almeno un superuser locale con una password conservata in un
posto sicuro.

## Sessioni e uscita

- Una sessione aperta con l'SSO dura `OILMILL_SSO_SESSION_HOURS` ore dall'accesso (valore predefinito 12),
  anche se il dispositivo resta in uso. Poi si ripassa dal provider: chi è stato disattivato lì
  non rientra. Le sessioni aperte con la password scadono dopo 30 giorni senza uso
  (`OILMILL_SESSION_DAYS`).
- L'uscita è solo locale: la sessione del provider resta aperta. Su un tablet condiviso il login
  successivo può rientrare senza password. Configura il provider con sessioni brevi, o con la
  richiesta delle credenziali a ogni accesso.

## Provider

Valgono le regole di [Prima di iniziare](#prima-di-iniziare). L'issuer deve coincidere con il
valore `iss` dei token e con quello della discovery (`<issuer>/.well-known/openid-configuration`).

### Keycloak

- Client OpenID Connect `oilmill`, con Client authentication attivo e solo Standard flow; la
  callback in Valid redirect URIs; in Advanced, PKCE Code Challenge Method `S256`.
- Issuer: `https://<keycloak>/realms/<realm>`.
- Gruppi: in Client scopes, `oilmill-dedicated`, aggiungi il mapper *Group Membership* con Token
  claim name `groups`, *Full group path* spento (altrimenti i nomi arrivano come `/oilmill-office`)
  e Add to ID token acceso. Scope: `OILMILL_OIDC_SCOPES=openid email profile`.

### Microsoft Entra ID

- App registration con piattaforma Web e la callback come redirect URI; il client secret si crea
  in Certificates & secrets (annota la scadenza).
- Issuer: `https://login.microsoftonline.com/<tenant-id>/v2.0`, del tuo tenant e non `common`.
- Scope: `openid email profile`.
- Gruppi: Token configuration, Add groups claim, Security groups nell'ID token. Il claim contiene
  gli Object ID, quindi la mappa dei ruoli usa i GUID. In alternativa usa gli App roles con
  `OILMILL_OIDC_GROUPS_CLAIM=roles`.
- Entra **non invia `email_verified`**: non collega mai un account locale esistente. Non creare
  account locali per chi entrerà con l'SSO, lasciali nascere al primo accesso
  (`OILMILL_OIDC_AUTO_CREATE_USERS=true`); se un account locale esiste già, disattivalo dalla
  pagina **Utenti** dopo il primo accesso SSO della persona.

### Authentik

- Provider *OAuth2/OpenID*, client type Confidential, redirect URI (strict) la callback.
- Scegli un certificato in Signing Key: senza, authentik firma in HS256 e i token vengono rifiutati.
- Issuer: `https://<authentik>/application/o/<slug>/`.
- Scope `openid email profile`: lo scope `profile` di authentik porta già il claim `groups`.
- Controlla cosa restituisce la mappatura dello scope `email` per `email_verified`, e impedisci
  agli utenti di cambiare la propria email.

### Google

- Google Cloud Console, OAuth client ID di tipo Web application, con la callback in Authorized
  redirect URIs.
- Con Google Workspace imposta la schermata di consenso come *Internal*: altrimenti entra
  qualsiasi account Google, con il ruolo predefinito.
- Issuer: `https://accounts.google.com`, scope `openid email profile`.
- Google non mette gruppi nell'ID token: tutti ricevono `OILMILL_OIDC_DEFAULT_ROLE`. Va bene solo
  se tutti gli utenti SSO hanno lo stesso ruolo; altrimenti metti davanti un provider con i
  gruppi (Keycloak o authentik).

## Verificare

1. Entra con un utente per ogni ruolo mappato: ognuno arriva sulla sua pagina iniziale.
2. Prova un utente senza gruppi mappati: con `OILMILL_OIDC_DEFAULT_ROLE` vuoto deve essere respinto.
3. Dal menu, in **Sistema**, apri **Registro attività** e controlla gli eventi `sso.login`, `sso.link`, `sso.refused`.

Gli errori arrivano al browser come codice tradotto (per esempio **Il provider SSO deve usare https: chiedi all'amministratore.**);
i dettagli sono solo nel log del backend (`logs backend | grep -i sso`).

## Tornare indietro

1. Nel `.env` metti `OILMILL_OIDC_ENABLED=false` e applica con `up -d`. Gli endpoint OIDC
   rispondono 404 e la pagina di accesso torna al solo utente e password.
2. Gli account nati dall'SSO non hanno una password locale. Per farli entrare dagli una password:
   ```sh
   docker compose exec backend python manage.py changepassword <username>
   ```

Le identità collegate restano salvate: riaccendendo l'SSO le persone rientrano con gli stessi
account.

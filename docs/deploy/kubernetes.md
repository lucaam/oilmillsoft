# Installazione su Kubernetes (Flux)

Questa guida serve a chi installa OilMillSoft nel cluster con Flux: la UAT su `oilmillsoft.${DOMAIN}`. Il chart è `oci://ghcr.io/lucaam/charts/oilmillsoft` (sorgente in `charts/oilmillsoft`); come si rilascia e come si torna indietro è in [RELEASE.md](../../RELEASE.md). L'installazione con docker compose su un server del frantoio resta quella di [go-live.md](../go-live.md).

I manifest qui sotto seguono le convenzioni del repository Flux del cluster (`OCIRepository` in `flux-system`, `HelmRelease`, `HTTPRoute` su `traefik-gateway`/`websecure`, Postgres su CNPG, segreti SOPS, OIDC con Authentik). Il chart non crea l'HTTPRoute, il Cluster CNPG né i Secret: li crea il repository Flux, insieme al PVC dell'archivio (il chart ne crea uno solo se `persistence.media.existingClaim` è vuoto).

## Cosa installa il chart

Con la release `oilmillsoft` nel namespace `oilmillsoft`:

| Risorsa | Nome | Note |
|---|---|---|
| Deployment + Service `ClusterIP` | `oilmillsoft-web`, **porta 80** → `targetPort` `http` (8080) | nginx con la SPA, i manuali su `/manuale/`, `/static/` e `/media/`; inoltra `/api/`, `/ws/`, `/admin/` e `/healthz` al backend. **L'unico punto d'ingresso.** |
| Deployment + Service `ClusterIP` | `oilmillsoft-backend`, porta 8010 | Django su daphne (HTTP e websocket). Sonde su `/healthz`, che risponde 503 se Postgres non risponde. Mai esposto direttamente. |
| Deployment | `oilmillsoft-worker` | Celery, pool prefork, `--concurrency=2` |
| Deployment | `oilmillsoft-beat` | Celery beat, sempre una replica (`Recreate`) |
| Job (hook Helm) | `oilmillsoft-migrate` | `manage.py migrate` prima di ogni installazione e aggiornamento |
| Deployment + Service | `oilmillsoft-redis` | Valkey 9.2 interno (broker di Celery, channel layer, cache), con la password `OILMILL_REDIS_PASSWORD` del Secret dell'app |
| ServiceAccount | `oilmillsoft` | nessun token montato |
| facoltativi, spenti | `oilmillsoft-socket-reader`, `oilmillsoft-ingestion` | lettore della bilancia e daemon del muletto: servono la rete e le cartelle dell'impianto. Sonda di liveness `exec`: ognuno si segna vivo in un file di `/tmp` (ogni 30 secondi il lettore, a ogni giro il daemon, anche con il backend giù), e la sonda fallisce se il segno ha più di 5 minuti (`socketReader.livenessProbe`, `ingestion.livenessProbe`) |

Tutti i pod rispettano il Pod Security Standard **restricted**: utente non root (1000 per backend e ingestion, 101 per nginx, 999 per Valkey), `fsGroup` 1000, `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`, `seccompProfile: RuntimeDefault`, root filesystem in sola lettura (le cartelle scrivibili sono `emptyDir` e il PVC), nessun token del ServiceAccount. nginx ascolta sulla 8080. Ogni container ha `resources.requests` e solo il limite di memoria, nessun limite di CPU. Il chart è provato con `helm lint`, `helm unittest`, kubeconform e un'installazione su kind con il namespace in `enforce: restricted`.

### Migrazioni: perché un Job hook

Con docker compose il backend esegue `migrate` a ogni avvio. Nel cluster le migrazioni sono un **Job hook di Helm** (`pre-install,pre-upgrade`), non un initContainer:

- girano **una volta per rilascio**, prima che parta qualunque pod nuovo: con più repliche del backend un initContainer le lancerebbe in parallelo, e Django non le serializza;
- worker e beat non partono mai sul codice nuovo con lo schema vecchio;
- se una migrazione fallisce, l'aggiornamento si ferma e i pod vecchi restano su: le migrazioni di OilMillSoft sono compatibili all'indietro (colonne nuove nullable o con `db_default`, data migration separate), quindi il codice vecchio gira anche sullo schema nuovo;
- un avvio o un riavvio del backend non tocca lo schema.

Il backend all'avvio esegue ancora `ensure_device_tokens`, `configure_sso` e `first_run_setup` (il codice per il primo superuser), poi daphne. Una prima installazione applica tutte le migrazioni, qualche minuto (2 minuti e mezzo su kind). Il Job ritenta fino a 6 volte se il database non risponde ancora e si ferma comunque dopo 30 minuti (`migrations.activeDeadlineSeconds`): il `timeout` dell'`HelmRelease` va alzato a **35 minuti**, più di quel limite. Se Helm rinunciasse prima, un nuovo tentativo di Flux cancellerebbe il Job a metà di una migrazione. Il Job usa il ServiceAccount `default` del namespace, perché durante l'hook `pre-install` quello del chart non esiste ancora.

## Requisiti del cluster

- **Traefik, pagine di errore.** Il cluster applica il middleware `errors` di Traefik per route (k8s-iannamo #558), non sull'entrypoint: la route di oilmillsoft non lo deve avere, perché le risposte 404, 500 e 503 dell'API sono JSON con un `code` che la UI traduce (per esempio `address_lookup_disabled`, `/healthz` in 503, gli oggetti non trovati). Un'installazione in un altro cluster con un middleware di errori globale deve escludere questa route.
- **HTTPS fino al browser.** TLS termina su Traefik (e Cloudflare davanti): il chart imposta i cookie sicuri e si fida dell'`X-Forwarded-Proto` del proxy. Il redirect da HTTP a HTTPS lo fa già l'entrypoint `web`. Caddy (`infra/https`) nel cluster non serve.
- **Tutto il traffico passa da nginx.** L'HTTPRoute manda tutti i percorsi dell'host al Service `oilmillsoft-web`: `/`, `/api/`, `/ws/`, `/admin/`, `/static/`, `/media/`, `/manuale/`, `/sw.js`, `/manifest.webmanifest`. Mai `/api/` o `/ws/` direttamente al backend: CSP, cache e header di sicurezza li mette nginx, e Traefik non deve cambiarli (HSTS su Traefik invece va bene).
- **Proxy: `numProxies`** (`OILMILL_NUM_PROXIES` di web, backend, worker e beat) conta i proxy davanti al backend che aggiungono un indirizzo a `X-Forwarded-For`, nginx del chart compreso: il default 2 è Traefik più nginx. Un proxy in più per ogni CDN fidata davanti: Cloudflare → Traefik → nginx → backend = **3**, come nella UAT. Con 2 dietro Cloudflare l'app leggerebbe l'IP del nodo edge di Cloudflare, uno solo per molti client, nel throttling e nell'audit. Mai più dei proxy davvero presenti: un client sceglierebbe il proprio IP scrivendolo nell'header.
- **Uscita sulla 443** da backend e worker verso Authentik (`auth.${DOMAIN}`, con certificato valido: con il debug spento il provider deve essere HTTPS), verso i servizi push (`fcm.googleapis.com`, `*.push.services.mozilla.com`, `web.push.apple.com`, `*.push.apple.com`, `*.notify.windows.com`), verso `nominatim.openstreetmap.org` (i suggerimenti degli indirizzi, `OILMILL_ADDRESS_LOOKUP_ENABLED`) e verso il DNS. Oggi flannel non applica le NetworkPolicy; se un giorno ce ne sarà una di egress, va aperta per queste destinazioni.
- **Immagini come `tag@digest`**: il conftest del cluster rifiuta le immagini senza digest. Un chart pubblicato fissa già le sue immagini: il rilascio scrive in `images.*.releaseDigest` il digest degli indici firmati, e senza altri valori il chart installa `repository:X.Y.Z@digest`. `releaseDigest` vale solo finché `images.*.tag` e `images.*.digest` sono vuoti (non va impostato a mano): chi imposta il proprio tag ottiene quel tag, mai il digest di un'altra versione. Valkey è già fissato per digest nel chart. Nei values dell'installazione le immagini si possono fissare in due modi, tutti e due validi:
    - `tag: "X.Y.Z"` più `digest: sha256:...`, reso come `repository:X.Y.Z@sha256:...`;
    - `tag: "X.Y.Z@sha256:..."`, preso così com'è. È la forma della UAT, quella che legge il regex manager di Renovate del repository Flux. Con un digest nel tag, `digest` resta vuoto: con tutti e due il chart si rifiuta di rendere.

    Con il chart che fissa i digest da solo, le chiavi `images.*` dell'`HelmRelease` sono facoltative. Nel repository Flux vanno tenute: il regex manager di Renovate le aggiorna insieme al chart, nella stessa pull request, e restano il riferimento esplicito `tag@digest` delle immagini installate, quello che serve per un rollback.
- **Storage**: il PVC dell'archivio lo crea il cluster (`nfs-flash`, `ReadWriteMany`): backend, worker e web lo montano insieme. Tutti i pod chiedono l'`fsGroup` 1000; se lo storage non lo applica, la cartella del volume deve essere scrivibile dall'utente 1000 (il backend scrive il logo, nginx lo legge).

## Secret

### `oilmillsoft-db-app` (lo crea CNPG)

Il Secret `<cluster>-app` che CNPG genera per il Cluster `oilmillsoft-db`: le credenziali non passano da SOPS. Il chart legge la chiave `uri` (`postgresql://oilmillsoft:<password>@oilmillsoft-db-rw.oilmillsoft:5432/oilmillsoft`) e la passa al backend come `OILMILL_DATABASE_URL`, l'unica variabile del database che legge `config/settings.py` (`dj_database_url`). In alternativa, con `database.uriKey: ""`, il chart costruisce l'URL dalle chiavi `host`, `port`, `dbname`, `username` e `password` (nomi configurabili in `database.*Key`). `database.options` aggiunge una query string, per esempio `sslmode=require`.

### `oilmillsoft-secrets` (SOPS)

Il chart lo carica tutto (`envFrom`) in backend, worker, beat e nel Job delle migrazioni: le chiavi sono i nomi delle variabili.

| Chiave | Obbligatoria | Come si genera |
|---|---|---|
| `OILMILL_SECRET_KEY` | sì | `python3 -c "import secrets; print(secrets.token_urlsafe(50))"`. Firma sessioni, link pubblici, chiavi del portale e il codice di primo avvio: non cambiarla dopo aver caricato i dati (per ruotarla, la vecchia in `OILMILL_SECRET_KEY_FALLBACKS`) |
| `OILMILL_REDIS_PASSWORD` | sì, con il Valkey interno (il default: `redis.auth`) | `python3 -c "import secrets; print(secrets.token_hex(32))"` (solo caratteri sicuri in un URL: finisce in `redis://`). Senza, i pod restano in `CreateContainerConfigError` |
| `OILMILL_OIDC_CLIENT_SECRET` | con l'SSO | il Client Secret del provider di Authentik |
| `OILMILL_VAPID_PUBLIC_KEY`, `OILMILL_VAPID_PRIVATE_KEY` | per le notifiche push, **tutte e due** | `manage.py generate_vapid_keys` (vedi sotto) |
| `OILMILL_VAPID_SUBJECT` | no | vuoto: l'indirizzo https del sito; altrimenti `mailto:` con un indirizzo reale (vedi sotto) |
| `OILMILL_SECRET_KEY_FALLBACKS` | no | le chiavi precedenti, separate da virgole, durante una rotazione |
| `OILMILL_SCALE_DEVICE_TOKEN`, `OILMILL_FORKLIFT_DEVICE_TOKEN`, `OILMILL_TEMPERATURE_DEVICE_TOKEN` | no | `python3 -c "import secrets; print(secrets.token_urlsafe(32))"` (almeno 24 caratteri). Senza la chiave il dispositivo è spento |

Le chiavi VAPID: `manage.py generate_vapid_keys` stampa due righe, `OILMILL_VAPID_PUBLIC_KEY=<punto P-256 non compresso, 65 byte in base64url senza padding: 87 caratteri>` e `OILMILL_VAPID_PRIVATE_KEY=<chiave privata grezza, 32 byte in base64url senza padding: 43 caratteri>`. Si generano con l'immagine, senza database:

```bash
docker run --rm -e OILMILL_SECRET_KEY=only-to-load-the-settings \
  ghcr.io/lucaam/oilmillsoft-backend:0.1.0 python manage.py generate_vapid_keys
```

Mai le chiavi di prova del repository (`dev/e2e/pwa.compose.yml`). Chiavi nuove annullano tutte le iscrizioni push: i dispositivi si iscrivono di nuovo. Il soggetto VAPID è il contatto che i servizi push usano per chi invia (RFC 8292): un `mailto:` oppure un URL `https`. Di solito non serve darlo:

- **vuoto** (`push.vapidSubject: ""` e nessun `OILMILL_VAPID_SUBJECT` nel Secret): l'app usa l'indirizzo https pubblico del sito, cioè `OILMILL_PUBLIC_BASE_URL`, o la prima origine https di `OILMILL_CSRF_TRUSTED_ORIGINS`. Nessun indirizzo email da scrivere, né nei values né nel Secret. È la variante dei manifest qui sotto;
- nel Secret, come `OILMILL_VAPID_SUBJECT=mailto:…`, se si vuole un contatto email: il repository del cluster è pubblico, il Secret è cifrato con SOPS. Il chart non vede il valore e non lo controlla;
- nei values, come `push.vapidSubject: "mailto:…"` o `"https://…"`, solo se il valore può essere pubblico. Il chart rifiuta un valore senza `mailto:` o `https://`.

Il controllo dell'app all'avvio, nel log del backend, segnala con `oilmill.W002` un soggetto di un dominio d'esempio. Succede quando manca sia il soggetto sia un indirizzo https del sito, e il soggetto diventa `mailto:admin@example.com`, che Apple rifiuta. Con `oilmill.W003` segnala un soggetto che non è né `mailto:` né `https:`, che tutti i servizi push rifiutano.

Dopo una modifica del Secret: `kubectl -n oilmillsoft rollout restart deploy`.

## Manifest per il repository Flux

### Cluster CNPG (Postgres 16)

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: oilmillsoft-db
  namespace: oilmillsoft
  annotations:
    kustomize.toolkit.fluxcd.io/prune: disabled
spec:
  instances: 2
  # Postgres 16, the version the application is tested with (docker-compose.yml, CI)
  imageName: ghcr.io/cloudnative-pg/postgresql:16
  storage:
    size: 5Gi
    storageClass: nfs-flash
  bootstrap:
    initdb:
      database: oilmillsoft
      owner: oilmillsoft
      # no secret: CNPG generates oilmillsoft-db-app (keys uri, host, port, dbname, user,
      # username, password) and the chart reads it
```

Fissa l'immagine come vuole il conftest (`ghcr.io/cloudnative-pg/postgresql:16.x@sha256:...`). Se il cluster ha i backup CNPG (barman su object storage), aggiungili qui: sono la strada per ripristinare i dati.

### PVC dell'archivio

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: oilmillsoft-media
  namespace: oilmillsoft
  annotations:
    kustomize.toolkit.fluxcd.io/prune: disabled
spec:
  accessModes: [ReadWriteMany]
  storageClassName: nfs-flash
  resources:
    requests:
      storage: 1Gi
```

Contiene solo `MEDIA_ROOT` (`/app/media`: il logo del frantoio). L'archivio protetto (certificati, fatture XML e ricevute SdI, FIR, documenti HACCP) è nel database, non qui.

### OCIRepository

```yaml
apiVersion: source.toolkit.fluxcd.io/v1
kind: OCIRepository
metadata:
  name: oilmillsoft
  namespace: flux-system
spec:
  interval: 1h
  # The chart published by every release, with the same version as its images (the chart in
  # the Git repository has the placeholder 0.0.0).
  url: oci://ghcr.io/lucaam/charts/oilmillsoft
  ref:
    # Keep it in step with images.*.tag in the HelmRelease (the "Artifacts" of the release).
    tag: 0.1.0
    digest: sha256:<digest of the chart>
  layerSelector:
    mediaType: application/vnd.cncf.helm.chart.content.v1.tar+gzip
    operation: copy
  # Accept only charts signed (cosign keyless) by the release workflow on main (Flux 2.8+).
  verify:
    provider: cosign
    matchOIDCIdentity:
      - issuer: ^https://token\.actions\.githubusercontent\.com$
        subject: ^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$
```

### HelmRelease

```yaml
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: oilmillsoft
  namespace: oilmillsoft
spec:
  interval: 10m
  # Longer than the migrations Job's limit (migrations.activeDeadlineSeconds, 30 minutes): the
  # pre-install hook applies every migration of a new database.
  timeout: 35m
  chartRef:
    kind: OCIRepository
    name: oilmillsoft
    namespace: flux-system
  install:
    remediation:
      retries: 2
  upgrade:
    remediation:
      retries: 2
  # The release name contains the chart name: the resources are oilmillsoft-web,
  # oilmillsoft-backend, oilmillsoft-worker, oilmillsoft-beat, oilmillsoft-redis.
  values:
    host: "oilmillsoft.${DOMAIN}"
    # Cloudflare, Traefik and nginx append to X-Forwarded-For: one proxy more than the default 2
    numProxies: 3
    # tag@digest, from the "Artifacts" of the GitHub release (the same release as the chart).
    # Optional (the chart pins its own images); "0.1.0@sha256:<digest>" in tag works too.
    images:
      backend:
        tag: "0.1.0"
        digest: sha256:<digest of oilmillsoft-backend>
      web:
        tag: "0.1.0"
        digest: sha256:<digest of oilmillsoft-web>
      ingestion:
        tag: "0.1.0"
        digest: sha256:<digest of oilmillsoft-ingestion>
    # also the password of the internal Valkey (OILMILL_REDIS_PASSWORD)
    existingSecret: oilmillsoft-secrets
    database:
      existingSecret: oilmillsoft-db-app
    persistence:
      media:
        existingClaim: oilmillsoft-media
    priorityClassName: homelab-low
    oidc:
      enabled: true
      issuer: "https://auth.${DOMAIN}/application/o/oilmillsoft/"
      clientId: <Client ID of the Authentik provider>
      # callbackUrl: default https://oilmillsoft.${DOMAIN}/api/v1/auth/oidc/callback/
      roleMap:
        superuser: [oilmill-superuser]
        admin: [oilmill-admin]
        office: [oilmill-office]
        tablet: [oilmill-tablet]
        forklift: [oilmill-forklift]
        viewer: [oilmill-viewer]
      # empty: a person in no oilmill-* group is refused
      defaultRole: ""
    # The VAPID subject: empty, the app uses the site's https address (see "Secret").
    push:
      vapidSubject: ""
    # true until real customers' data is loaded (see "Data")
    outboundMessages: true
    env:
      OILMILL_LOG_LEVEL: INFO
```

Altri valori utili (`charts/oilmillsoft/values.yaml` li descrive tutti): `env` per le altre variabili `OILMILL_*` di [ENV_CONFIG.md](../../ENV_CONFIG.md) (throttling, `OILMILL_HSTS_SECONDS`, `OILMILL_ADDRESS_LOOKUP_ENABLED`, `OILMILL_SESSION_DAYS`), `backend.replicas`, `worker.concurrency`, le `resources` di ogni componente, `redis.persistence` (l'AOF di Valkey su un PVC), `redis.url` per un Redis esterno. Il chart rifiuta in `env` le variabili che imposta lui e i segreti.

### HTTPRoute

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: oilmillsoft
  namespace: oilmillsoft
spec:
  parentRefs:
    - name: traefik-gateway
      namespace: traefik
      sectionName: websecure
  hostnames:
    - "oilmillsoft.${DOMAIN}"
  rules:
    # Every path to nginx, the websockets of /ws/ included (nginx passes the Upgrade to
    # daphne): never /api/ or /ws/ straight to the backend.
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: oilmillsoft-web
          port: 80
```

I websocket `/ws/` passano da Traefik e nginx (che li tiene aperti fino a un'ora) fino a daphne, che manda un ping ogni 20 secondi: restano sotto i limiti di Traefik (`readTimeout`, `writeTimeout` e `idleTimeout` di `websecure` a 600 s) e di Cloudflare (100 s senza traffico). Se Traefik chiudesse un websocket allo scadere del `readTimeout` anche con il traffico dei ping, la UI si riconnette da sola; si vede nella console del browser come una chiusura ogni 10 minuti esatti. Da verificare in UAT lasciando aperta la pagina della coda più di 10 minuti.

### Kustomization dell'app

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - namespace.yaml
  - postgresql-cluster.yaml
  - pvc-media.yaml
  - secret-oilmillsoft.sops.yaml
  - oci-repository.yaml
  - helm-release.yaml
  - httproute.yaml
```

Il namespace può avere `pod-security.kubernetes.io/enforce: restricted`. Il Job delle migrazioni ritenta finché il Cluster CNPG non risponde (fino a 6 tentativi, una decina di minuti), quindi Cluster e `HelmRelease` possono stare nella stessa Kustomization.

## Authentik

1. **Gruppi.** *Directory → Groups*: crea `oilmill-superuser`, `oilmill-admin`, `oilmill-office`, `oilmill-tablet`, `oilmill-forklift`, `oilmill-viewer` e aggiungi le persone.
2. **Provider.** *Applications → Providers → Create → OAuth2/OpenID Provider*:
   - nome `oilmillsoft`, flusso di autorizzazione quello predefinito;
   - *Client type* **Confidential**; copia il *Client ID* (va in `oidc.clientId`) e il *Client Secret* (va nel Secret come `OILMILL_OIDC_CLIENT_SECRET`);
   - *Redirect URIs*: `strict`, `https://oilmillsoft.${DOMAIN}/api/v1/auth/oidc/callback/`, con la barra finale;
   - *Signing Key*: un certificato (per esempio *authentik Self-signed Certificate*). Senza, authentik firma in HS256 e OilMillSoft rifiuta i token;
   - *Scopes*: `openid`, `email`, `profile` (le mapping predefinite). In authentik lo scope `profile` porta il claim `groups`, con i nomi dei gruppi: il chart chiede `openid email profile` e legge `groups`;
   - *Subject mode*: quello predefinito. OilMillSoft riconosce una persona da issuer e `sub`, mai dall'email.
3. **Applicazione.** *Applications → Create*: nome `OilMillSoft`, **slug `oilmillsoft`** (l'issuer è `https://auth.${DOMAIN}/application/o/oilmillsoft/`), provider `oilmillsoft`, launch URL `https://oilmillsoft.${DOMAIN}/`. In *Policy / Group / User Bindings* collega i sei gruppi: chi non è in nessuno non arriva neanche al consenso (OilMillSoft lo rifiuterebbe comunque, con `defaultRole` vuoto).
4. **Email verificata.** Controlla cosa manda la mapping dello scope `email` per `email_verified`. Se vale sempre `true`, impedisci agli utenti di cambiare la propria email in authentik: altrimenti qualcuno potrebbe farsi proporre il collegamento a un account locale altrui (serve comunque la password di quell'account).

La mappa dei ruoli (`oidc.roleMap`) accetta tutti i ruoli, `superuser` e `admin` compresi (`configure_sso` e `services.sso.clean_role_map`). A ogni accesso vale il ruolo più alto tra i gruppi della persona. Si diventa superuser solo da un gruppo mappato a `superuser`, e l'ultimo superuser attivo non viene mai declassato. `defaultRole` non può essere `admin` né `superuser`. Quindi chi entra in `oilmill-superuser` in authentik diventa superuser di OilMillSoft: tieni quel gruppo ristretto. Un errore nelle variabili OIDC non ferma il backend: compare nel suo log come `SSO CONFIGURATION ERROR` (`kubectl -n oilmillsoft logs deploy/oilmillsoft-backend | grep -i sso`). Le sessioni SSO durano 12 ore (`OILMILL_SSO_SESSION_HOURS`); il logout è solo locale.

## Primo superuser

Finché non esiste nessun account, il backend stampa nel log un codice di configurazione:

```bash
kubectl -n oilmillsoft logs deploy/oilmillsoft-backend | grep -A3 "setup code"
```

Apri `https://oilmillsoft.${DOMAIN}/`: la pagina di accesso propone di creare il primo superuser e chiede quel codice. In alternativa:

```bash
kubectl -n oilmillsoft exec -it deploy/oilmillsoft-backend -- python manage.py createsuperuser
```

Tieni un superuser locale per le emergenze anche con l'SSO (`oidc.allowLocalLogin: true`, il default); poi gli accessi di tutti i giorni passano da Authentik.

## Dati

L'installazione parte con il database vuoto. I dati del frantoio si caricano dopo, con gli strumenti di [go-live.md](../go-live.md) (import dei clienti legacy, ingestion). Prima di caricare dati reali:

- **Messaggi in uscita.** `outboundMessages: false` (cioè `OILMILL_OUTBOUND_MESSAGES_ENABLED=false`) non manda email, SMS **né notifiche push**: una UAT con i contatti veri dei clienti e le impostazioni SMTP e SMS vere non deve scrivere a nessuno. Con `false` però le notifiche push non si possono provare: lascialo a `true` finché i dati sono di prova, oppure finché SMTP e SMS puntano a servizi di test.
- **Dati personali.** Il cluster e i suoi backup conterranno codici fiscali, partite IVA, telefoni e indirizzi dei clienti: valuta chi ha accesso al namespace e ai backup di CNPG.

## Verifica dopo il deploy

```bash
flux get sources oci -n flux-system oilmillsoft      # chart verificato (cosign)
flux get helmreleases -n oilmillsoft
kubectl -n oilmillsoft get pods,jobs
kubectl -n oilmillsoft logs job/oilmillsoft-migrate | tail -n 3
curl -s https://oilmillsoft.${DOMAIN}/healthz        # {"status": "ok", "database": "ok", ...}
.claude/skills/pwa/scripts/pwa-audit.sh "https://oilmillsoft.${DOMAIN}"   # 23 PASS
```

Lo script della PWA controlla HTTPS e redirect, la cache di `index.html`, degli asset, di `sw.js` e del manifest, manifest e icone, il service worker con la sua denylist (`/api`, `/ws`, `/admin`, `/static`, `/media`, `/healthz`, `/manuale`): deve dare **23 PASS**. Il chart è già passato da qui su kind, via port-forward su `localhost` (senza i due controlli di HTTPS). Poi, da superuser, carica il logo del frantoio nelle impostazioni e controlla che compaia: il backend scrive sul volume dell'archivio e nginx lo serve da `/media/`. Infine la prova sui dispositivi del titolare: installazione della PWA, una notifica di prova dal pannello delle notifiche (con `outboundMessages: true`), un accesso con Authentik per ruolo e uno senza gruppi, che deve essere rifiutato, e gli eventi `sso.*` nell'audit.

## Limiti noti della UAT

- **IP dei client.** Il Service di Traefik ha `externalTrafficPolicy: Local` e Traefik si fida degli intervalli IP di Cloudflare (k8s-iannamo #559): `X-Forwarded-For` arriva al backend come `client, edge di Cloudflare, pod di Traefik` e con `numProxies: 3` l'app legge il client, per il throttling e l'audit. In un cluster dove Traefik vede l'IP di un nodo (`externalTrafficPolicy: Cluster`), throttling e audit per IP vedrebbero un solo IP per tutti: lì va alzato `OILMILL_THROTTLE_LOGIN` (10 al minuto per IP). Non introdurre la fiducia in `CF-Connecting-IP`: dalla LAN si può falsificare.
- **Upload**: Cloudflare accetta richieste fino a 100 MB e risposte entro 100 s; OilMillSoft resta sotto, con file fino a 10 MiB (`client_max_body_size 11m` di nginx, `OILMILL_PROTECTED_FILE_MAX_BYTES`). Un export molto lungo oltre i 100 s verrebbe interrotto da Cloudflare (errore 524).
- **Nessuna metrica**: l'applicazione non espone `/metrics`, quindi il chart non ha un ServiceMonitor. Lo stato si vede da sonde, log e dashboard dell'app.

## Dispositivi dell'impianto (facoltativi)

Spenti di default: in UAT non servono.

- **Bilancia** (`socketReader.enabled`): solo TCP. In modalità `tcp_listen` l'indicatore si collega al Service `oilmillsoft-socket-reader` sulla 9001: per raggiungerlo dalla LAN dell'impianto serve `socketReader.service.type: LoadBalancer` con `externalTrafficPolicy: Local`, così `socketReader.allowedIps` vede l'IP vero dell'indicatore. In `tcp_connect` il lettore si collega lui alla bilancia (indirizzo nelle impostazioni). La bilancia seriale richiede un device sul nodo: non è supportata dal chart. Il token è `OILMILL_SCALE_DEVICE_TOKEN` del Secret. `socketReader.maxConnections` (predefinito `4`) è il numero di connessioni aperte insieme in `tcp_listen`: una in più viene chiusa subito; `socketReader.idleTimeoutSeconds` (predefinito `300`) chiude una connessione che non manda dati per quei secondi; con `0` non la chiude mai, per un indicatore che trasmette solo su richiesta.
- **Muletto** (`ingestion.enabled`): `ingestion.logVolume` è il volume con la cartella del log Extrim K54, montato in sola lettura; `ingestion.logFile` il nome del file (`extrim.log`). Il Pod Security restricted ammette solo alcuni tipi di volume (`persistentVolumeClaim`, `csi`, `emptyDir`, ...), non `nfs` né `hostPath`: crea un PersistentVolume NFS della cartella, un claim legato a lui, e usa `persistentVolumeClaim: {claimName: ...}`. Il token è `OILMILL_FORKLIFT_DEVICE_TOKEN`.

## Aggiornamenti

Ogni rilascio pubblica chart e immagini con la stessa versione. Per aggiornare, nel repository Flux porta a quella versione `spec.ref` dell'`OCIRepository` (tag e digest del chart) e `images.*.tag`/`images.*.digest` dell'`HelmRelease` (o il solo `tag` nella forma `X.Y.Z@sha256:...`), con i valori della sezione *Artifacts* della release GitHub. Il Job delle migrazioni gira prima dei pod nuovi. La versione in esecuzione è nell'ambiente delle immagini (`OILMILL_VERSION`, `OILMILL_COMMIT`: non vanno impostati nei values) e, per un utente autenticato, nel campo `app` di `/api/v1/auth/state/`. Rollback: [RELEASE.md](../../RELEASE.md#rollback).

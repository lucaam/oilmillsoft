# Messa in produzione

Lo stack di produzione è `docker-compose.prod.yml`, con l'override HTTPS `infra/https/compose.yml` (Caddy davanti a nginx). Gli strumenti di esercizio sono in `scripts/` (backup, restore, import dei clienti) e gli esempi di nginx in `infra/`. Niente di `dev/` serve qui: è solo per lo sviluppo. All'esterno pubblica solo il fronte web (Caddy, oppure nginx in HTTP semplice), che serve l'interfaccia e i manuali, inoltra `/api`, `/ws` e `/admin` al backend e serve i file statici e i caricamenti. Postgres, Redis e il backend restano sulla rete interna.

**Tutti i comandi si lanciano dalla radice del repository.** Il `.env` contiene `COMPOSE_FILE` (i file di compose) e `COMPOSE_PROFILES` (i dispositivi): così `docker compose …`, un aggiornamento, `scripts/backup.sh` e `scripts/restore.sh` usano sempre gli stessi file e gli stessi servizi. Senza `COMPOSE_FILE`, `docker compose` userebbe `docker-compose.yml`, lo stack di sviluppo; e un comando senza l'override HTTPS ricreerebbe `web` con la porta 80, già occupata da Caddy, e `web` non ripartirebbe.

## 1. Prima installazione
1. Prerequisiti:
   - un server Linux con Docker e il plugin compose (2.24 o successivo);
   - `gpg` per i backup;
   - un nome DNS o un IP fisso nella LAN.
2. Prepara le impostazioni: `cp .env.example .env`, poi compila tutti i valori marcati REQUIRED:
   - `OILMILL_SECRET_KEY`, `POSTGRES_PASSWORD` (URL safe: finisce nell'indirizzo del database);
   - `COMPOSE_FILE`: con HTTPS (il default) `docker-compose.prod.yml:infra/https/compose.yml`, in HTTP semplice solo `docker-compose.prod.yml`;
   - `COMPOSE_PROFILES`: `scale` per la bilancia, `forklift` per il muletto (`scale,forklift` per tutti e due, vuoto per nessuno);
   - gli host, le origini e l'indirizzo pubblico (§2);
   - i token dei dispositivi. Una variabile vuota spegne il dispositivo: all'avvio successivo il suo token viene revocato, e una chiave impostata di nuovo lo riattiva;
   - con la bilancia in modalità `tcp_listen`, `OILMILL_SCALE_ALLOWED_IPS` con l'IP dell'indicatore. Con la lista vuota il lettore rifiuta tutte le connessioni.

   Il significato delle variabili è descritto in [ENV_CONFIG.md](../ENV_CONFIG.md). Il file `.env` non va mai versionato; una copia cifrata entra in ogni backup (§3).
3. Avvia lo stack:
   ```sh
   docker compose up -d --build
   docker compose ps    # tutti i servizi "healthy" (bilancia e muletto: "running")
   ```
   All'avvio il backend applica le migrazioni, raccoglie i file statici e registra i token dei dispositivi. Con debug spento rifiuta le chiavi di sviluppo. Worker, beat e dispositivi partono quando il backend è sano, cioè a migrazioni applicate.
4. Crea il primo superuser. Hai due strade:
   - dalla pagina di login, che al primo avvio propone di crearlo. Chiede il codice di configurazione che il backend stampa all'avvio finché non esiste nessun account:
     ```sh
     docker compose logs backend | grep -A 3 "setup code"
     ```
   - dal server:
     ```sh
     docker compose exec backend python manage.py createsuperuser
     ```
5. Configurazione iniziale (§1.1).
6. Prova di accettazione:
   - login con ogni ruolo;
   - una pesata manuale;
   - un frame della bilancia (un carico stabile deve produrre una sola pesata);
   - una partita con due pesate, molitura con i litri, ritiro;
   - sulla TV, il QR deve puntare all'host pubblico (`OILMILL_PUBLIC_BASE_URL`);
   - nella dashboard i dispositivi devono risultare "visto N min fa".
7. **Clienti dal gestionale precedente** (una volta sola, prima di aprire la campagna). Due passi, da un computer che raggiunge l'API:
   1. `services/ingestion` esporta la tabella clienti di Access in JSONL (serve `mdb-tools`, oppure il driver ODBC MDBTools con `pyodbc`):
      ```sh
      cd services/ingestion && pip install .
      python -m ingestion.main once --accdb /percorso/Oleificio.accdb --out-dir ./data/ingestion
      ```
   2. `scripts/migrate_customers.py` (richiede `requests`) legge `customers.jsonl`, scompone nomi e indirizzi, controlla CF, P.IVA e telefoni, scarta i doppioni e crea i clienti con l'API, entrando con un account di ruolo ufficio o superiore. Prima una prova a vuoto, poi l'import. `--backend-url` va sempre indicato: il default `http://localhost:8010/api/v1` è quello dello sviluppo.
      ```sh
      python scripts/migrate_customers.py data/ingestion/customers.jsonl --dry-run
      # la password viene chiesta al prompt e non resta nella cronologia della shell
      python scripts/migrate_customers.py data/ingestion/customers.jsonl \
        --backend-url https://<host>/api/v1 --username <utente>
      # dopo aver corretto i dati: solo i clienti rifiutati
      python scripts/migrate_customers.py data/ingestion/customers.jsonl \
        --backend-url https://<host>/api/v1 --username <utente> --retry-errors data/ingestion/errors.json
      ```
      I rifiuti finiscono in `data/ingestion/errors.json`, gli avvisi in `data/ingestion/warnings.json` (la cartella `data/` è esclusa da git). Per ogni cliente restano in chiaro solo il codice del vecchio gestionale, con cui ritrovarlo, e il nome; gli altri dati sono mascherati, compresi indirizzo e data di nascita. Cancellali a import finito. La prova a vuoto stampa i clienti con CF, P.IVA e telefoni mascherati (restano solo gli ultimi due caratteri). Inserisci la password al prompt: non scriverla nella riga di comando (`OILMILL_MIGRATE_PASSWORD='…' python …`), perché finirebbe nella cronologia della shell. `OILMILL_MIGRATE_PASSWORD` serve solo per esecuzioni non presidiate, impostata da un file d'ambiente non leggibile da altri.

### 1.1 Configurazione iniziale
Da fare dopo l'installazione, prima di aprire la campagna:
1. **Dati legali del frantoio** (Impostazioni): ragione sociale, partita IVA e codice fiscale, sede, regime fiscale. Senza, l'emissione delle fatture si ferma (`mill_fiscal_data_missing`). Per il SIAN (Regole amministrative): codice di stabilimento, CUAA del frantoio, data d'inizio del registro; poi le giacenze iniziali delle botti.
2. **Utenti**: uno per persona, con il ruolo giusto (superuser, admin, ufficio, tablet, muletto, sola lettura). Il superuser creato al primo avvio non va usato per il lavoro di tutti i giorni.
3. **Dispositivi**:
   - bilancia: modalità, porta e indirizzo nella pagina delle impostazioni della bilancia (§5);
   - muletto: la cartella del log in `OILMILL_FORKLIFT_LOG_DIR`;
   - token nel `.env`;
   - in dashboard ognuno deve risultare "visto N min fa".
4. **Listino**: prezzi di molitura e dei servizi, modalità IVA (prezzi IVA inclusa di default) e aliquote, da confermare col commercialista.
5. **Regole amministrative**: le scelte provvisorie del §4.2 di [piano-ripresa.md](piano-ripresa.md) (blocchi, conferme, cooperativa e prenotazione spente) vanno confermate o cambiate dal titolare, con le domande del §8.
6. **Notifiche ai clienti** (facoltative): SMTP e webhook SMS si configurano nell'interfaccia. La password SMTP sta nel database (il backup è cifrato).
7. **Numerazione**: senza indicazioni, fatture, DDT e file SdI ripartono da 1. Un frantoio che ha già trasmesso allo SdI con la stessa partita IVA rischierebbe nomi di file duplicati (scarto 00002). Prima della prima fattura un amministratore apre nelle **Impostazioni** il riquadro **Numerazione da un altro programma** e inserisce l'ultimo documento di ogni serie dell'anno e l'ultimo progressivo dei file inviati allo SdI.
8. **Backup pianificato** e una **prova di restore** su una copia isolata (§3), prima di caricare i dati veri.
9. **Fattura elettronica e XSD ufficiali**: gli XSD dell'Agenzia delle Entrate non si possono ridistribuire, quindi la suite salta la loro prova. Prima della prima fattura, da un checkout del sorgente:
   - scarica da fatturapa.gov.it `Schema_VFPR12_v1.2.3.xsd` e `Schema_VFPR12_v1.2.4.xsd` in una cartella, con `xmldsig-core-schema.xsd` del W3C, e fai puntare lo `schemaLocation` dell'import di xmldsig alla copia locale;
   - esegui `docker compose -p oilmill-xsd-test --profile test run --rm -v <cartella>:/xsd:ro -e OILMILL_FATTURAPA_XSD_DIR=/xsd backend-test sh -c "pip install -q xmlschema && pytest -q oilmill/tests/test_einvoice_migrations.py -k official_xsd"`;
   - il test deve passare, non risultare saltato; poi `docker compose -p oilmill-xsd-test down -v`.

### 1.2 Dati verso servizi esterni
L'installazione è on-prem, ma alcune funzioni mandano dati fuori dal server. Chi installa deve saperlo e dirlo al titolare:
- **Suggerimento degli indirizzi** nella scheda cliente: quello che l'ufficio digita va a Nominatim (`nominatim.openstreetmap.org`, OpenStreetMap Foundation). Con `OILMILL_ADDRESS_LOOKUP_ENABLED=false` non esce niente: l'endpoint risponde 404 con il codice `address_lookup_disabled` e la scheda non propone suggerimenti. Il default è acceso.
- **Notifiche push** (§2): titolo e testo generici, senza dati dei clienti, verso i servizi push di Google, Mozilla, Apple e Microsoft.
- **Email e SMS ai clienti**: verso il server SMTP e il fornitore SMS configurati nell'interfaccia, solo con il consenso del cliente. `OILMILL_OUTBOUND_MESSAGES_ENABLED=false` li spegne tutti, push compresi.
- **Certificato HTTPS** in modalità `acme_dns`: il nome del dominio verso Let's Encrypt e il provider DNS.

## 2. HTTPS
HTTPS serve per installare l'app sui dispositivi, per ricevere le notifiche push e per ricaricare la pagina senza rete. Decisione del titolare del 2026-12-28 (docs/specs/pwa-notifiche.md), che supera "offline senza HTTPS" del 2026-11-12.

Caddy si mette davanti a nginx, con `COMPOSE_FILE=docker-compose.prod.yml:infra/https/compose.yml` nel `.env`:
```sh
docker compose up -d --build
```
Si sceglie una modalità con `OILMILL_TLS_MODE` (i dettagli sono in infra/https/README.md):
- `acme_dns`: dominio con certificato Let's Encrypt ottenuto via DNS. Sui dispositivi non si installa nulla. Servono un dominio, il token API del provider DNS e un record A verso l'IP LAN.
- `internal`: CA locale di Caddy, senza dominio. Su ogni dispositivo va installato e reso attendibile il certificato radice, da `http://<dominio>/oilmill-ca.crt`. Il volume `caddy_data` contiene la CA: `scripts/backup.sh` lo include (§3).

L'override imposta per il backend `OILMILL_SECURE_PROXY_SSL_HEADER=true`, `OILMILL_SECURE_COOKIES=true` e `OILMILL_NUM_PROXIES=2`. In `.env` aggiorna:
- `OILMILL_ALLOWED_HOSTS`;
- `OILMILL_CSRF_TRUSTED_ORIGINS=https://<dominio>`;
- `OILMILL_PUBLIC_BASE_URL=https://<dominio>`;
- `OILMILL_HSTS_SECONDS`: `.env.example` parte da un giorno (`86400`), che protegge già dal declassamento a HTTP sulla LAN; portalo a un anno (`31536000`) dopo qualche settimana in cui il certificato si è rinnovato senza problemi. Con HSTS attivo un certificato scaduto, o la CA locale non installata su un dispositivo che ha già visitato il sito, blocca il browser senza la possibilità di ignorare l'avviso. In modalità `internal` un dispositivo nuovo scarica la radice in HTTP prima della sua prima visita in HTTPS, quando non ha ancora lo stato HSTS.

Caddy rimanda l'HTTP su HTTPS da sé. HSTS preload e HSTS sui sottodomini restano gli avvisi attesi di `manage.py check --deploy`.

**Proxy e `X-Forwarded-*`.** `OILMILL_NUM_PROXIES` conta i proxy davanti al backend, nginx compreso, e vale sia per il backend sia per nginx:
- `1` (default, nginx esposto direttamente): il backend prende l'IP del client dall'ultimo indirizzo di `X-Forwarded-For`, e nginx manda come `X-Forwarded-Proto` il proprio schema, ignorando quello eventualmente inviato dal browser;
- `2` (Caddy o un altro proxy TLS davanti a nginx): l'IP del client è il penultimo indirizzo, e nginx inoltra al backend il `X-Forwarded-Proto` ricevuto dal proxy. Vale solo se i browser non raggiungono nginx direttamente: con l'override `web` non pubblica porte. Va impostato in `.env` (o nell'override) in modo che arrivi a tutti e due i servizi: un `2` con nginx esposto permetterebbe a un client di scegliersi IP e schema.

**L'IP dei dispositivi con Caddy.** I limiti per IP (accessi, pagine pubbliche) e i contatori degli accessi sbagliati usano l'IP del dispositivo, e nessun client può sceglierselo: Caddy scarta sempre l'`X-Forwarded-For` che arriva dal client e manda l'indirizzo da cui vede arrivare la richiesta (`trusted_proxies` in `infra/https/Caddyfile`). Lo prova l'E2E `tests/e2e/pwa/client-ip.spec.js`, con un header falsificato. I casi:
- **dispositivo → Caddy → nginx → backend**, il normale: tre passaggi, due proxy contati, e l'override li imposta da sé. Non serve nulla;
- **un port forwarding del router** (NAT di destinazione, la porta 443 inoltrata al server): conserva l'IP del dispositivo. Non serve nulla;
- **un NAT che riscrive l'origine**: il router in loopback, quando i dispositivi della LAN aprono l'indirizzo pubblico, oppure una VPN. Tutti arrivano con lo stesso IP, e i limiti per IP valgono per tutti insieme. Con `acme_dns` lo evita un record DNS che sulla LAN risolve direttamente all'IP del server. Lo stesso vale per Docker: con le sue regole iptables predefinite conserva l'IP IPv4 del dispositivo, ma via IPv6, o con il proxy in spazio utente al posto di iptables, il backend vedrebbe il gateway della rete Docker;
- **un altro proxy davanti a Caddy** (il reverse proxy del router, un tunnel): in `.env` `OILMILL_TRUSTED_PROXIES=<indirizzo o rete del proxy>`, così Caddy crede al suo `X-Forwarded-For`, e `OILMILL_HTTPS_NUM_PROXIES=3`, così backend e nginx contano un proxy in più. Senza `OILMILL_TRUSTED_PROXIES` Caddy manda l'IP del proxy: nessuno può scegliersi l'IP, ma tutti i dispositivi contano come uno solo.

Con un proxy TLS già presente (router, reverse proxy aziendale) al posto di Caddy: stesse variabili, `COMPOSE_FILE=docker-compose.prod.yml`, il proxy inoltra `X-Forwarded-Proto` e reindirizza l'HTTP, `OILMILL_NUM_PROXIES` conta i proxy davanti al backend, e la porta di nginx (`OILMILL_HTTP_PORT`) deve essere raggiungibile solo dal proxy.

**HTTP semplice** (nginx esposto direttamente, `COMPOSE_FILE=docker-compose.prod.yml`): resta possibile, ma non è il default. Indirizzi in `http://` in `OILMILL_CSRF_TRUSTED_ORIGINS` e `OILMILL_PUBLIC_BASE_URL`, `OILMILL_SECURE_*=false`; password e cookie di sessione viaggiano in chiaro sul Wi-Fi.

### Notifiche push
1. Genera le chiavi una volta, con `docker compose run --rm backend python manage.py generate_vapid_keys`. Copia `OILMILL_VAPID_PUBLIC_KEY` e `OILMILL_VAPID_PRIVATE_KEY` nel `.env`. Servono tutte e due le chiavi: con una sola il push resta spento. `OILMILL_VAPID_SUBJECT` si può lasciare vuoto: il contatto dichiarato ai servizi push diventa l'indirizzo https del sito (`OILMILL_PUBLIC_BASE_URL`). In alternativa scrivi `mailto:<indirizzo reale>`. Riavvia backend e worker. `manage.py check` avvisa con `oilmill.W001` se c'è una sola chiave, con `oilmill.W002` se il contatto è un dominio d'esempio (manca anche l'indirizzo https del sito: Apple lo rifiuta) e con `oilmill.W003` se non è né `mailto:` né `https:`.
2. Il worker deve raggiungere internet in uscita verso i servizi push: `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com` e `*.notify.windows.com`. Il server consegna solo a questi host (`OILMILL_PUSH_ALLOWED_HOSTS`).
3. Ricevono le notifiche superuser, admin, ufficio, tablet e muletto, mai la sola lettura. Ognuno le attiva per dispositivo dal pannello delle notifiche, dove "Invia prova" manda una notifica di prova ai suoi 5 dispositivi più recenti (al massimo 6 al minuto per utente, `OILMILL_THROTTLE_PUSH_TEST`). Ogni utente ha al massimo 10 dispositivi: l'undicesimo sostituisce il meno recente. Le attivazioni sono al massimo 30 all'ora per utente (`OILMILL_THROTTLE_PUSH_SUBSCRIBE`). iPhone e iPad le ricevono solo con l'app aggiunta alla schermata Home (iOS 16.4 o successivo).
4. Generano un push "Nuova pesata" e "Partita N in coda / in molitura / pronta". Gli avvisi dell'ufficio (correzioni olio, crediti scaduti, deroghe, link bloccati e gli altri) partono solo con l'interruttore **"Notifiche push degli eventi dell'ufficio"** acceso, in Regole amministrative › Notifiche. Di default è spento: finché resta spento, gli avvisi dell'ufficio arrivano solo nell'app aperta.
5. Se rigeneri le chiavi VAPID, le sottoscrizioni fatte con la chiave vecchia non ricevono più nulla e restano nel database: il servizio push le rifiuta, ma non come dispositivo sparito, quindi il server non le cancella. Cambia le chiavi nel `.env`, cancella tutte le sottoscrizioni con `docker compose run --rm backend python manage.py shell -c "from oilmill.models import PushSubscription; PushSubscription.objects.all().delete()"` (non sono nel Django admin), riavvia backend e worker, poi riapri l'app su ogni dispositivo: si iscrive di nuovo con la chiave nuova.

### Offline con HTTPS
- Il service worker tiene in cache solo l'app shell (HTML, JS, CSS, icone), mai `/api/`. Senza rete il reload mostra l'app in stato offline, con la cache di lettura e le operazioni in attesa in IndexedDB.
- Le impronte per la fusione automatica dei clienti modificati offline funzionano anche senza HTTPS: senza `crypto.subtle` lo SHA-256 si calcola in JavaScript (`apps/web-ui/src/offline/fingerprint.js`). Con HTTPS c'è in più Web Locks al posto del lease in IndexedDB, che fa inviare una sola scheda alla volta.
- Senza HTTPS (installazione diretta su nginx) l'app funziona come prima, ma senza installazione, senza push e senza reload offline: l'offline vale solo a pagina aperta, e con la rete assente non si ricarica la pagina né si chiude la scheda.
- Dopo un aggiornamento, l'app mostra "Nuova versione disponibile". La nuova versione parte con "Aggiorna", quando non ci sono invii in corso.

## 3. Backup
### Cosa contiene
`scripts/backup.sh` scrive un archivio cifrato (gpg simmetrico, AES256) con:
- il database (`pg_dump`, formato custom), archivio protetto compreso;
- i caricamenti (logo del frantoio);
- il `.env`. La sua `OILMILL_SECRET_KEY` firma l'HMAC dei contatti delle prenotazioni, le chiavi del portale, le sessioni e il codice di primo avvio: dati ripristinati con un'altra chiave li perdono;
- con l'override HTTPS, il volume `caddy_data`: certificati e, in modalità `internal`, la CA locale. Persa la CA, la nuova radice va reinstallata su ogni dispositivo;
- data, commit e progetto compose del backup.

Non contiene lo spool della bilancia (`scale_spool`) né lo stato del muletto (`forklift_state`): le pesate in attesa vengono reinviate dai dispositivi, e uno spool vecchio rimanderebbe pesate già registrate.

Prima di cifrare, il dump viene riletto con `pg_restore --list`; dopo la scrittura l'archivio viene decifrato e se ne controlla il contenuto. Con `OILMILL_BACKUP_VERIFY_RESTORE=1` il dump viene anche caricato in un database temporaneo dello stesso Postgres (`<db>_backup_verify_<pid>`), che deve contenere le migrazioni applicate e poi viene cancellato: serve lo spazio per una seconda copia del database. Un backup che non passa la verifica non viene tenuto e lo script esce con errore. I backup più vecchi di `OILMILL_BACKUP_KEEP_DAYS` giorni (default 30, `0` = tutti) vengono cancellati dalla cartella di destinazione.

### Backup notturno
```sh
# /etc/cron.d/oilmill
30 2 * * * root OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass /opt/oilmillsoft/scripts/backup.sh /srv/backups >> /var/log/oilmill-backup.log 2>&1
```
- Lo script si sposta da sé nella radice del repository e usa `.env`; un altro file d'ambiente con `OILMILL_ENV_FILE=/percorso/.env`.
- Conserva la passphrase **fuori dal server**, insieme a una copia del `.env` (per esempio in un gestore di password): senza la passphrase il backup è inutilizzabile.
- Copia `/srv/backups` su un secondo supporto, ad esempio un NAS o un disco esterno a rotazione.
- Controlla ogni tanto il log: un errore di verifica non lascia un backup a metà, ma va visto.

### Restore
`scripts/restore.sh` ripristina un backup nello stack del file d'ambiente (default `.env`). È **distruttivo** per database e caricamenti di quello stack:
```sh
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
```
- Stampa progetto, file di compose e se gli invii in uscita (email, SMS, push) sono accesi.
- Il dump si carica in un database nuovo, che prende il posto di quello corrente solo a caricamento completo: un restore fallito lascia i dati com'erano. Il database sostituito resta come `<db>_before_restore` fino al restore successivo.
- Ferma tutto tranne Postgres e Redis e alla fine riavvia i servizi che erano attivi, dispositivi compresi, più quelli di `COMPOSE_PROFILES`.
- Il `.env` non viene mai sovrascritto. Se la `OILMILL_SECRET_KEY` è diversa da quella del backup, lo script lo segnala.
- Se il backup viene da un altro commit, lo segnala: all'avvio il backend migra i dati ripristinati. Per tornare a una versione precedente, prima `git checkout` del commit del backup, poi il restore.

**Server nuovo** (disaster recovery): clona il repository, poi estrai dal backup il `.env` ed eventualmente torna al commit del backup:
```sh
gpg --decrypt --passphrase-file /root/.oilmill-backup-pass --pinentry-mode loopback oilmill-….tar.gpg | tar -xOf - env > .env
chmod 600 .env
gpg --decrypt --passphrase-file /root/.oilmill-backup-pass --pinentry-mode loopback oilmill-….tar.gpg | tar -xOf - meta.txt
docker compose up -d --build
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh oilmill-….tar.gpg --yes
```

### Prova di restore (ogni mese, senza toccare la produzione)
La prova gira sullo stesso server in un progetto compose separato, con volumi propri, un'altra porta e **gli invii spenti**: il database ripristinato contiene i contatti veri dei clienti e la configurazione SMTP e SMS vera, e con worker e beat attivi partirebbero email e SMS veri.
1. Un file d'ambiente per la copia, fuori dal repository:
   ```sh
   install -d -m 700 /srv/oilmill-restore-test
   cp .env /srv/oilmill-restore-test/.env && chmod 600 /srv/oilmill-restore-test/.env
   ```
   e in quel file cambia, o aggiungi in fondo:
   ```sh
   COMPOSE_PROJECT_NAME=oilmill-restoretest
   COMPOSE_FILE=docker-compose.prod.yml
   COMPOSE_PROFILES=
   OILMILL_HTTP_PORT=8081
   OILMILL_OUTBOUND_MESSAGES_ENABLED=false
   OILMILL_ENV_FILE=/srv/oilmill-restore-test/.env
   ```
   `COMPOSE_FILE` senza l'override HTTPS (Caddy della copia occuperebbe le porte 80 e 443), nessun dispositivo, un'altra porta. `OILMILL_ENV_FILE` fa caricare ai container della copia questo file e non il `.env` della produzione, anche nei comandi lanciati a mano. La stessa `OILMILL_SECRET_KEY` della produzione, così i dati ripristinati sono leggibili come in produzione.
2. Il restore nella copia:
   ```sh
   OILMILL_ENV_FILE=/srv/oilmill-restore-test/.env OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass \
     scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
   ```
   Lo script deve dire `project 'oilmill-restoretest'` e `outgoing e-mails, SMS and pushes of this stack: off`. Da un terminale poi chiede di scrivere il nome del progetto prima di toccare i dati: se ha detto altro, non scriverlo e lo script si ferma senza cambiare nulla.
3. Controlla da un browser `http://<server>:8081`: login, clienti, partite e documenti dell'ultimo giorno del backup. Aggiungi l'origine `http://<server>:8081` a `OILMILL_CSRF_TRUSTED_ORIGINS` del file della copia, se vuoi provare anche le scritture.
4. Smonta la copia, con i suoi volumi. **Prima** controlla che i container elencati siano quelli `oilmill-restoretest-…`: `down -v` sul progetto sbagliato cancella la produzione.
   ```sh
   docker compose --env-file /srv/oilmill-restore-test/.env ps
   docker compose --env-file /srv/oilmill-restore-test/.env down -v
   ```

## 4. Aggiornamenti
```sh
OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups   # sempre prima di aggiornare, con il codice ancora vecchio
git pull
docker compose up -d --build
docker compose ps
```
Il backup va fatto **prima** del `git pull`: `meta.txt` registra il commit, e deve essere quello dello schema salvato.
- Con `COMPOSE_FILE` e `COMPOSE_PROFILES` nel `.env` si ricreano tutti i servizi, l'override HTTPS e i dispositivi compresi. Senza, vanno ripetuti a ogni comando tutti i `-f` e i `--profile`: lettore della bilancia e daemon del muletto, altrimenti, restano sul codice vecchio.
- Le migrazioni si applicano all'avvio del backend; worker, beat e dispositivi ripartono solo dopo, a backend sano.
- Per tenere le immagini della versione precedente, imposta prima un tag nuovo, per esempio `OILMILL_IMAGE_TAG=2027-01` nel `.env`: quelle col tag vecchio restano disponibili.

### Da un'installazione con nginx e Caddy come root
Fino a dicembre 2026 `web` (nginx) e `caddy` partivano come root. Ora nginx gira come il suo utente (uid 101) e ascolta sulla porta **8080** del container; Caddy gira come uid 1000, con la sola capability `NET_BIND_SERVICE` per le porte 80 e 443.
- Le porte sull'host non cambiano: `OILMILL_HTTP_PORT` e la 443 restano quelle di prima. Cambia solo chi parla con `web` dentro la rete di Docker: un `compose.override.yml`, un proxy aggiunto (l'esempio `infra/reverse-proxy/nginx.public-queue.conf.example`) o un Caddyfile modificato a mano che puntano a `web:80` vanno portati a `web:8080`.
- I volumi `static` e `media` non cambiano: nginx li legge in sola lettura, come prima i suoi processi di lavoro.
- Il volume `caddy_data` creato dal Caddy di root non è leggibile dal nuovo utente: Caddy si riavvia di continuo e nel suo log compare `permission denied` (in modalità `internal`, su `root.crt`). Dopo il primo `docker compose up -d --build` con la versione nuova, una volta sola:
  ```sh
  docker compose stop caddy
  docker compose run --rm --no-deps --user 0:0 --cap-add CHOWN caddy chown -R 1000:1000 /data /config
  docker compose up -d
  docker compose ps caddy        # healthy
  ```
  Certificati e CA locale restano gli stessi: i dispositivi non reinstallano nulla. `scripts/restore.sh` dà da sé il volume all'utente di Caddy, anche da un backup fatto prima.

Per tornare indietro:
1. torna al commit precedente (`git checkout <commit di meta.txt>`);
2. se hai tenuto le immagini col tag vecchio, rimetti quel `OILMILL_IMAGE_TAG` nel `.env` e riavvia **senza** ricostruire (`docker compose up -d`); altrimenti ricostruisci dal commit vecchio (`docker compose up -d --build`);
3. se una migrazione ha toccato i dati, ripristina il backup fatto prima dell'aggiornamento.

## 5. Esercizio
- **Stato dei servizi.** `docker compose ps` mostra lo stato di salute:
  - backend: `/healthz` risponde 200, cioè migrazioni applicate, server attivo e Postgres raggiungibile (con il database giù risponde 503);
  - worker: risponde sul broker (`celery inspect ping`);
  - beat: ha aggiornato il file della pianificazione negli ultimi 15 minuti;
  - web: nginx serve la pagina;
  - caddy: risponde la sua API di amministrazione, raggiungibile solo dall'interno del container;
  - socket-reader: il lettore della bilancia si è segnato vivo negli ultimi 5 minuti (lo fa ogni 30 secondi, anche con il backend giù);
  - forklift-daemon: il daemon del muletto si è segnato vivo negli ultimi 5 minuti (a ogni giro, al più un minuto l'uno dall'altro).

  Il controllo di bilancia e muletto dice solo che il loro ciclo non è bloccato. Se le pesate arrivano davvero lo dice il "visto N min fa" della dashboard.
- **Dispositivi.** La dashboard mostra quando ciascuno è stato visto l'ultima volta; i dispositivi inviano un segnale ogni 5 minuti. Un dispositivo in rosso è muto da più di 12 minuti, uno grigio è spento. Per spegnerne uno: svuota la sua variabile nel `.env` e lancia `docker compose up -d`: il backend riparte e revoca il token. Una chiave impostata di nuovo lo riattiva; un dispositivo spento dall'admin di Django resta spento.
- **Bilancia** (profilo `scale`):
  - La modalità (`tcp_listen`, `tcp_connect`, `serial`) e i parametri stanno nella pagina delle impostazioni della bilancia.
  - In `tcp_listen` l'indicatore si collega alla porta `OILMILL_SCALE_PORT` del server, qualunque sia la porta della pagina delle impostazioni: nel container il lettore ascolta sempre sulla 9001, pubblicata su `OILMILL_SCALE_PORT`.
  - In `tcp_connect` indirizzo e porta della bilancia sono quelli della pagina delle impostazioni.
  - Seriale: il container gira come utente 1000 e deve vedere il dispositivo. In un `compose.override.yml`, oppure nel servizio `socket-reader`, aggiungi `devices: ["/dev/ttyUSB0:/dev/ttyUSB0"]` e `group_add: ["<gid>"]`, con il gid del gruppo del dispositivo (`stat -c %g /dev/ttyUSB0`, di solito 20, `dialout`), poi includi l'override in `COMPOSE_FILE`.
  - Se il log del lettore dice "SCALE_ALLOWED_IPS not set" o "Rejected connection", l'IP dell'indicatore non è in `OILMILL_SCALE_ALLOWED_IPS`.
  - "Unrecognized frame" (al massimo una volta al minuto, con il conteggio): l'indicatore manda un formato diverso da RALL, READ o PID e nessuna pesata viene registrata.
  - Le letture sotto `OILMILL_SCALE_ZERO_BAND_KG` (default 2 kg) valgono "pedana vuota" e riarmano la cattura.
  - Le pesate non ancora confermate restano nello spool (volume `scale_spool`) e vengono reinviate da sole. Quelle rifiutate dal backend finiscono in `scale-rejected.jsonl` nello stesso volume: `docker compose exec socket-reader cat /var/lib/oilmill/scale-rejected.jsonl`.
- **Muletto** (profilo `forklift`): legge `extrim.log` dalla cartella `OILMILL_FORKLIFT_LOG_DIR`, in sola lettura. Posizione di lettura, righe rifiutate dal backend, pesate che il daemon non sa leggere (un peso che non è un numero, `invalid_record`) e righe oltre i 64 KiB (un log corrotto, `line_too_long`) stanno nel volume `forklift_state`: `docker compose exec forklift-daemon cat /data/state/forklift_offset.deadletter.jsonl`.
- **Limiti dei container.** Backend, worker, beat, lettore della bilancia e daemon del muletto girano senza capability e senza escalation dei privilegi, con i limiti di memoria del chart: 768 MB backend e worker, 256 MB beat, 192 MB il lettore, 128 MB il daemon. Un processo che li supera viene ucciso dal kernel, e `journalctl -k | grep -i 'out of memory'` (oppure `dmesg`) lo mostra. Se era il processo principale, il container riparte e il suo `docker inspect -f '{{.RestartCount}}' <container>` cresce; nel worker muore di solito un processo figlio, e il log del worker scrive `WorkerLostError`.
- **Duplicati.** `docker compose exec backend python manage.py weighing_duplicates` mostra i duplicati; con `--resolve` elimina solo le copie sicure.
- **Account bloccato da tentativi errati.** `docker compose exec backend python manage.py unlock_login <utente>`.
- **Log.** Si leggono con `docker compose logs -f backend worker beat`. Il livello si regola con `OILMILL_LOG_LEVEL`. Docker ruota i log di ogni container (`OILMILL_LOG_MAX_SIZE`, default 10 MB, per `OILMILL_LOG_MAX_FILES` file, default 5).
- **Log di accesso e token.** I link delle ricevute, delle partite e delle prenotazioni portano il token nell'indirizzo, e chi lo conosce apre la pagina o annulla la prenotazione. Per questo:
  - il log di accesso di nginx (`docker compose logs web`) non scrive le query string (`?t=…`, il `code` del rientro dall'SSO) e maschera il token dei percorsi pubblici: `/api/v1/public/links/***/qr/`; anche il referer è scritto senza query string;
  - daphne, il server del backend, non scrive un suo log di accesso (`--access-log /dev/null`);
  - un proxy aggiunto davanti a nginx non deve scrivere query string e percorsi pubblici in chiaro. Il Caddy di `infra/https` non tiene un log di accesso.
- **Redis o broker giù.** Le richieste non danno errori: gli eventi in tempo reale e le notifiche push si perdono (con una riga di log), un avviso al cliente risulta fallito con `broker_unavailable`. Con Redis fermo l'errore è immediato, con l'host irraggiungibile costa pochi secondi per richiesta (circa uno per un avviso, due per ogni gruppo di eventi). Anche un Redis che accetta la connessione ma non risponde costa al più un paio di secondi per gruppo di eventi: la pubblicazione usa un channel layer con un timeout breve, separato da quello dei websocket. I websocket aperti restano appesi finché Redis non torna: si risolve riavviando Redis.
- **Attività periodiche** (servizio `beat`, ora di Roma):
  - ogni 30 minuti: le assenze delle prenotazioni (due ore dopo la fascia);
  - 03:15: pulizia dello storico azioni (audit), secondo la conservazione impostata;
  - 03:30: conservazione delle prenotazioni mai convertite;
  - 03:45: sessioni scadute;
  - 04:00: chiavi di idempotenza scadute;
  - 06:30: scadenze SIAN;
  - 06:45: riconciliazione notturna;
  - 07:30: riepilogo dell'ufficio;
  - 17:00: promemoria delle prenotazioni del giorno dopo.
- **Conservazione dello storico azioni (audit).** Gli eventi sono di due classi:
  - **tecnici** (riordini e avanzamenti della coda, link pubblici, prenotazioni, invio degli avvisi): ogni notte alle 03:15 si cancellano quelli più vecchi della conservazione, di default **400 giorni**. Si cambia in Impostazioni, "Conservazione degli eventi tecnici" (`0` = conserva tutto). La stessa pulizia, a mano: `docker compose exec backend python manage.py purge_audit_events`;
  - **normativi** (tutti gli altri: SIAN, olio, fatture, incassi, consensi, utenti...): non si cancellano mai da soli, perché documentano obblighi con un termine (10 anni, art. 2220 c.c.). Solo a mano, oltre almeno 10 anni solari interi: `docker compose exec backend python manage.py purge_regulatory_audit --older-than-years 10` mostra quanti eventi si cancellerebbero; con `--yes` li cancella. Con 10 nel 2026 si cancellano gli eventi fino al 31/12/2015. La pulizia resta nello storico (`audit.regulatory_purged`, con il numero di eventi e la soglia).

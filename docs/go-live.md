# Messa in produzione

Lo stack di produzione è `docker-compose.prod.yml`; gli strumenti di esercizio sono in `scripts/` (backup, restore, import dei clienti) e gli esempi di nginx in `infra/`. Niente di `dev/` serve qui: è solo per lo sviluppo. All'esterno pubblica solo nginx (servizio `web`), che serve l'interfaccia, inoltra `/api`, `/ws` e `/admin` al backend e serve i file statici e i caricamenti. Postgres, Redis e il backend restano sulla rete interna.

## 1. Prima installazione
1. Prerequisiti:
   - un server Linux con Docker e il plugin compose;
   - `gpg` per i backup;
   - un nome DNS o un IP fisso nella LAN.
2. Prepara le impostazioni: `cp .env.example .env`, poi compila tutti i valori marcati REQUIRED:
   - `OILMILL_SECRET_KEY`, `POSTGRES_PASSWORD`;
   - gli host;
   - i token dei dispositivi;
   - con la bilancia in modalità `tcp_listen`, `OILMILL_SCALE_ALLOWED_IPS` con l'IP dell'indicatore. Con la lista vuota il lettore rifiuta tutte le connessioni.

   Il significato delle variabili è descritto in [ENV_CONFIG.md](../ENV_CONFIG.md). Il file `.env` non va mai versionato.
3. Avvia lo stack:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env up -d --build
   # con la bilancia e/o il muletto:
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale --profile forklift up -d
   ```
   All'avvio il backend applica le migrazioni, raccoglie i file statici e registra i token dei dispositivi. Con debug spento rifiuta le chiavi di sviluppo.
4. Crea il primo superuser. Hai due strade:
   - dalla pagina di login, che al primo avvio propone di crearlo. Chiede il codice di configurazione che il backend stampa all'avvio finché non esiste nessun account:
     ```sh
     docker compose -f docker-compose.prod.yml --env-file .env logs backend | grep -A 3 "setup code"
     ```
   - dal server:
     ```sh
     docker compose -f docker-compose.prod.yml --env-file .env exec backend python manage.py createsuperuser
     ```
5. Prova di accettazione:
   - login con ogni ruolo;
   - una pesata manuale;
   - un frame della bilancia (un carico stabile deve produrre una sola pesata);
   - una partita con due pesate, molitura con i litri, ritiro;
   - sulla TV, il QR deve puntare all'host pubblico (`OILMILL_PUBLIC_BASE_URL`);
   - nella dashboard i dispositivi devono risultare "visto N min fa".

6. **Clienti dal gestionale precedente** (una volta sola, prima di aprire la campagna). Due passi, da un computer che raggiunge l'API:
   1. `services/ingestion` esporta la tabella clienti di Access in JSONL (serve `mdb-tools` o un driver ODBC):
      ```sh
      cd services/ingestion && pip install .
      python -m ingestion.main once --accdb /percorso/Oleificio.accdb --out-dir ./data/ingestion
      ```
   2. `scripts/migrate_customers.py` (richiede `requests`) legge `customers.jsonl`, scompone nomi e indirizzi, controlla CF, P.IVA e telefoni, scarta i doppioni e crea i clienti con l'API, entrando con un account di ruolo ufficio o superiore. Prima una prova a vuoto, poi l'import:
      ```sh
      python scripts/migrate_customers.py data/ingestion/customers.jsonl --dry-run
      # la password viene chiesta al prompt e non resta nella cronologia della shell
      python scripts/migrate_customers.py data/ingestion/customers.jsonl \
        --backend-url http://<host>/api/v1 --username <utente>
      # dopo aver corretto i dati: solo i clienti rifiutati
      python scripts/migrate_customers.py data/ingestion/customers.jsonl --username <utente> --retry-errors errors.json
      ```
      I rifiuti finiscono in `errors.json`, gli avvisi in `warnings.json`. Contengono i dati dei clienti: cancellali a import finito. La prova a vuoto stampa i clienti con CF, P.IVA e telefoni mascherati (restano solo gli ultimi due caratteri). Inserisci la password al prompt: non scriverla nella riga di comando (`OILMILL_MIGRATE_PASSWORD='…' python …`), perché finirebbe nella cronologia della shell. `OILMILL_MIGRATE_PASSWORD` serve solo per esecuzioni non presidiate, impostata da un file d'ambiente non leggibile da altri.

## 2. HTTPS
Se un router o un reverse proxy termina TLS davanti a nginx, imposta:
- `OILMILL_SECURE_PROXY_SSL_HEADER=true`;
- `OILMILL_SECURE_COOKIES=true`;
- `OILMILL_HSTS_SECONDS`, solo quando HTTPS funziona stabilmente;
- `OILMILL_CSRF_TRUSTED_ORIGINS` con `https://`.

Il proxy esterno deve:
- inoltrare l'header `X-Forwarded-Proto`;
- reindirizzare HTTP su HTTPS. Il backend non lo fa da sé, ed è uno dei tre avvisi attesi di `manage.py check --deploy`, insieme a HSTS preload e HSTS sui sottodomini; il test `test_deploy_check.py` ammette solo questi.

### Offline senza HTTPS (scelta del titolare, 2026-11-12)
L'installazione sulla LAN resta in HTTP. Il browser la considera un contesto non sicuro, quindi mancano service worker, `crypto.randomUUID`, Web Locks e `crypto.subtle`. L'offline funziona lo stesso (`docs/specs/fase-2-ux-offline.md` §3), con questi limiti:
- **Solo a pagina aperta.** La cache di lettura (IndexedDB, dati minimizzati) e le operazioni in attesa restano sul dispositivo. L'invio parte appena il server risponde, finché la pagina è aperta, oppure al primo caricamento con la rete.
- **Niente ricaricamento senza rete.** Senza service worker un reload offline mostra la pagina d'errore del browser. Va detto agli operatori: con la rete assente non si ricarica la pagina e non si chiude la scheda.
- **Avvio con il server giù.** Se nginx risponde ma il backend no (502), l'app parte con la sessione salvata sul dispositivo ("sessione da verificare") e la rilegge appena il server torna.
- **Conflitti sui clienti.** Senza `crypto.subtle` non si salvano le impronte dei valori di partenza. Una modifica fatta offline su un cliente cambiato nel frattempo va sempre alla finestra di scelta per campo, senza fusione automatica.
- **Più schede.** Al posto di Web Locks un lease in IndexedDB fa inviare una sola scheda alla volta.
- **Uscita.** Offline il logout è disabilitato. Al logout le operazioni con dati dei clienti vengono eliminate. Le altre restano, a scelta dell'utente, e le invia solo lui al rientro.

**Opzione futura: HTTPS sulla LAN.** Serve un nome DNS interno con un certificato riconosciuto dai tablet, ad esempio da una CA locale installata sui dispositivi. Con HTTPS si aggiungono:
- l'app shell nel service worker, cioè il ricaricamento offline;
- le notifiche push;
- le impronte per la fusione automatica dei clienti;
- Web Locks.

Il lavoro relativo (service worker, precache, flusso "aggiornamento disponibile") è descritto nella specifica §3.2 e non è implementato.

## 3. Backup
- Il backup notturno è cifrato e contiene database e caricamenti:
  ```sh
  # /etc/cron.d/oilmill
  30 2 * * * root cd /opt/oilmillsoft && OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/backup.sh /srv/backups
  ```
- Conserva la passphrase fuori dal server: senza di essa il backup è inutilizzabile.
- Copia `/srv/backups` su un secondo supporto, ad esempio un NAS o un disco esterno a rotazione.
- **Il restore va provato ogni mese** su una copia dello stack:
  ```sh
  OILMILL_BACKUP_PASSPHRASE_FILE=/root/.oilmill-backup-pass scripts/restore.sh /srv/backups/oilmill-AAAAMMGG-HHMMSS.tar.gpg --yes
  ```
  Il restore sostituisce i dati correnti.

## 4. Aggiornamenti
```sh
git pull
scripts/backup.sh /srv/backups            # sempre prima di aggiornare
docker compose -f docker-compose.prod.yml --env-file .env up -d --build
```
Le migrazioni si applicano all'avvio del backend. Per tornare indietro:
1. torna al commit precedente (`git checkout <tag>`);
2. ricostruisci;
3. se una migrazione ha toccato i dati, ripristina il backup fatto prima dell'aggiornamento.

## 5. Esercizio
- **Dispositivi.** La dashboard mostra quando ciascuno è stato visto l'ultima volta; i dispositivi inviano un segnale ogni 5 minuti. Un dispositivo in rosso è muto da più di 12 minuti.
- **Bilancia.** Se il log del lettore dice "SCALE_ALLOWED_IPS not set" o "Rejected connection", l'IP dell'indicatore non è in `OILMILL_SCALE_ALLOWED_IPS`. Le pesate non ancora confermate restano nello spool (volume `scale_spool`) e vengono reinviate da sole. Quelle rifiutate dal backend finiscono in `scale-rejected.jsonl` nello stesso volume.
- **Duplicati.** `docker compose ... exec backend python manage.py weighing_duplicates` mostra i duplicati; con `--resolve` elimina solo le copie sicure.
- **Account bloccato da tentativi errati.** `docker compose ... exec backend python manage.py unlock_login <utente>`.
- **Log.** Si leggono con `docker compose ... logs -f backend worker beat`. Il livello si regola con `OILMILL_LOG_LEVEL`.
- **Attività periodiche** (servizio `beat`):
  - pulizia dell'audit secondo la conservazione impostata;
  - sessioni scadute ogni notte.

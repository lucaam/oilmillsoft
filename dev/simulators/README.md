# Simulatori di sviluppo

Attività di sottofondo realistica per lo stack di sviluppo, per vedere e provare l'aggiornamento automatico delle viste tablet, TV e ufficio. **Solo sviluppo**: niente di questa cartella finisce in produzione.

| Simulatore | Cosa fa | Percorso reale che attraversa |
|---|---|---|
| `forklift` | Muletto Extrim K54: ogni tanto una pesata | riga nel log `extrim.log` → daemon di ingestion → `POST /api/v1/weighings/ingest/` con la chiave del muletto |
| `scale` | Bilancia a piattaforma EGT | frame RALL in TCP → socket reader (`tcp_listen`, porta 9001) → spool → ingest con la chiave della bilancia |
| `customers` | Nuovi clienti allo sportello | `POST /api/v1/customers/` come utente di ruolo ufficio |
| `office` | Ufficio e tablet: validano, accodano, moliscono, consegnano | API di pesate, coda e moliture (spento di default) |

Ogni simulatore accetta un intervallo casuale tra un minimo e un massimo di secondi, un numero massimo di eventi, un seme per ripetere la stessa sequenza e `--dry-run`. Riprova con backoff mentre il backend si riavvia e si ferma pulito con SIGTERM (`docker compose stop`). Nei log compaiono solo id, numeri di partita, codici cliente e pesi: mai nomi, codici fiscali, partite IVA, telefoni, email o indirizzi.

## Avvio

Dalla radice del repository. L'override si aggiunge con `-f`: senza, `docker compose up` resta esattamente com'è.

```bash
# stack di sviluppo + muletto, bilancia e clienti
docker compose -f docker-compose.yml -f dev/simulators/compose.yml up -d --build

# anche l'ufficio
docker compose -f docker-compose.yml -f dev/simulators/compose.yml --profile office up -d --build

# solo alcuni (con le loro dipendenze), per esempio con lo stack di sviluppo già avviato
docker compose -f docker-compose.yml -f dev/simulators/compose.yml up -d --build sim-forklift sim-customers

# tutti tranne la bilancia
docker compose -f docker-compose.yml -f dev/simulators/compose.yml up -d --build --scale sim-scale=0

# log
docker compose -f docker-compose.yml -f dev/simulators/compose.yml logs -f sim-forklift sim-scale sim-customers sim-office

# fermare solo i simulatori (lo stack di sviluppo resta su)
docker compose -f docker-compose.yml -f dev/simulators/compose.yml --profile office stop sim-forklift sim-scale sim-customers sim-office
```

- Per comodità: `export COMPOSE_FILE=docker-compose.yml:dev/simulators/compose.yml` e poi i soliti `docker compose up -d`, `logs`, `stop`. `COMPOSE_PROFILES=office` accende l'ufficio.
- Con l'override, `down` ferma anche lo stack di sviluppo. Non usare mai `down -v` sul progetto di sviluppo: cancella i suoi dati.
- I percorsi nei file sono relativi alla radice del repository (la cartella del primo `-f`), non a `dev/simulators/`.
- Dopo un `docker compose up` senza override, compose segnala i container `sim-*` come "orphan": restano accesi finché non li fermi.

### Linux con VPN (`dev/compose.linux.yml`)

Con la rete dell'host aggiungi anche `dev/simulators/compose.linux.yml`, dopo l'override. Mette i simulatori sulla rete dell'host e li fa parlare con `127.0.0.1`:

```bash
docker compose -f docker-compose.yml -f dev/compose.linux.yml \
  -f dev/simulators/compose.yml -f dev/simulators/compose.linux.yml up -d --build
```

## L'utente dei simulatori

`customers`, `office` e la lettura dei codici cliente del muletto entrano come un utente di ruolo **ufficio** (`office`: clienti, pesate, coda e moliture, niente amministrazione). Lo crea, a ogni avvio, il servizio una tantum `sim-account`: gira nell'immagine del backend quando il backend è pronto e usa `oilmill.services.accounts.ensure_user`, come `manage.py ensure_superuser`. Il backend non cambia.

- Nome: `SIM_USERNAME` (default `simulatore`).
- Password: `SIM_PASSWORD`, se la imposti. Altrimenti `sim-account` ne genera una casuale al primo avvio e la conserva nel volume `sim_account`, montato in sola lettura nei simulatori. Non c'è una password di default: il backend di sviluppo è pubblicato sulla rete locale e il suo database può contenere clienti veri. Per entrare tu con quell'utente: `docker compose -f docker-compose.yml -f dev/simulators/compose.yml exec sim-customers cat /run/oilmill-sim/password`.
- `sim-account` si rifiuta di girare con `OILMILL_DEBUG` spento, e non tocca mai un account esistente che non sia il suo: con `SIM_USERNAME=admin` esce con un errore invece di declassare l'amministratore.
- Con una password sbagliata (per esempio `SIM_PASSWORD` cambiata a mano) i simulatori riprovano il login con attese crescenti, ma sommano i tentativi falliti: dopo la correzione l'utente può restare bloccato fino a 15 minuti. `docker compose exec backend python manage.py unlock_login simulatore` azzera il contatore generale.
- **Prima installazione**: finché nessuna persona ha un account, la pagina di login propone di creare il primo superuser con il codice di configurazione stampato dal backend. Creare l'utente dei simulatori **salta questo passaggio**: dopo, la pagina non lo propone più. Se parti da un database vuoto, crea prima il tuo superuser dalla pagina di login (codice in `docker compose logs backend`), oppure dopo con `docker compose exec backend python manage.py createsuperuser`.

Il muletto e la bilancia non usano l'utente: il daemon e il socket reader inviano le pesate con le chiavi dispositivo di sviluppo già presenti in `docker-compose.yml`.

## Ritmo e opzioni

Le variabili si impostano nella shell o in `.env` alla radice. Valori di default:

| Variabile | Default | Significato |
|---|---|---|
| `SIM_FORKLIFT_MIN` / `_MAX` | 60 / 240 | secondi tra due pesate del muletto |
| `SIM_FORKLIFT_UNKNOWN_SHARE` | 0.15 | quota di codici cliente sconosciuti (pesate da assegnare) |
| `SIM_FORKLIFT_CODES_REFRESH` | 300 | ogni quanti secondi rilegge i codici dei clienti |
| `SIM_SCALE_MIN` / `_MAX` | 120 / 360 | secondi di piattaforma vuota tra due carichi |
| `SIM_SCALE_FRAME_HZ` | 2 | frame al secondo dell'indicatore |
| `SIM_SCALE_HOST` / `SIM_SCALE_PORT` | `socket-reader` / 9001 | dove ascolta il socket reader |
| `SIM_CUSTOMERS_MIN` / `_MAX` | 120 / 300 | secondi tra due nuovi clienti |
| `SIM_CUSTOMERS_COMPANY_SHARE` | 0.2 | quota di aziende |
| `SIM_CUSTOMERS_MEMBER_SHARE` | 0.4 | quota di soci |
| `SIM_CUSTOMERS_INCOMPLETE_SHARE` | 0.25 | quota di clienti con dati incompleti |
| `SIM_OFFICE_MIN` / `_MAX` | 60 / 180 | secondi tra due azioni dell'ufficio |
| `SIM_OFFICE_MIN_MILLING` | 300 | durata minima di una molitura prima di completarla |
| `SIM_OFFICE_COLLECT_AFTER` | 600 | secondi tra partita pronta e ritiro |
| `SIM_OFFICE_ASSIGN_AFTER` | 900 | secondi prima di assegnare un cliente a una pesata da assegnare |
| `SIM_<NOME>_COUNT` | 0 | eventi da generare (0 = senza limite); poi il simulatore esce |
| `SIM_SEED` | casuale | seme comune; ogni simulatore ne ricava una sequenza propria. Il seme usato è nel log di avvio |
| `SIM_DRY_RUN` | false | mostra cosa farebbe, senza scrivere, inviare o modificare nulla |
| `SIM_VERBOSE` | false | log di debug |

`<NOME>` è `FORKLIFT`, `SCALE`, `CUSTOMERS` o `OFFICE`.

## I simulatori

### Muletto Extrim K54 (`forklift`)

Aggiunge righe al file che il daemon di ingestion segue (`./data/forklift/extrim.log`, la stessa cartella montata nel servizio `ingestion`), una riga completa per scrittura:

```
12/11/2026 09:15:02 01 RX0000001412.5,22.0 12345
data       ora      canale, "RX" + trasmettitore (7 cifre), lordo,tara, codice cliente
```

- Il campo che il parser chiamava "netto" è il **lordo**. La tara è quella misurata dal muletto: `0.0` vuol dire nessuna tara (circa il 60% delle pesate), altrimenti un bin o un pallet. Lordo tra 150 e 720 kg, a passi di mezzo kg. Ora locale (Europe/Rome).
- Il formato è quello che legge `parse_extrim_log_line` (`services/ingestion/ingestion/sources/forklift.py`) ed è uguale alle righe dei test di ingestion. Nel repository non c'è un log vero del dispositivo: se ne hai uno, confrontalo con `oilmill_sim/k54.py`.
- I codici sono i numeri dei clienti esistenti, letti dall'API: prima i più recenti, così i clienti appena creati dal simulatore portano olive. Servono numeri di sole cifre e non di 6 cifre: il parser non legge i token di 6 cifre come codice cliente. Una quota di codici è sconosciuta (da 90000 a 99999): quelle pesate arrivano senza cliente, "da assegnare".
- `--codes 12,345` usa una lista fissa e non chiama il backend.

### Bilancia EGT (`scale`)

Si collega al socket reader come fa l'indicatore vero (il reader è in `tcp_listen` sulla porta 9001) e trasmette sempre: frame a zero a piattaforma vuota, poi per ogni carico frame instabili in salita, alcuni secondi stabili, di nuovo instabili mentre si toglie il carico e infine stabili a zero. Il reader prende il primo frame stabile sopra la banda di zero e si riarma solo dopo uno stabile sotto la banda: **una pesata per carico**.

```
ST,1,     412.5kg,         0.0kg,1,  298.0kg,  298.0kg,000,000,000,007,000000004711
```

- Frame RALL di 83 caratteri: stabilità, numero bilancia, lordo, tara, piattaforma, ultimi totali, contatori e alibi (l'ultimo record della memoria alibi, uguale per carichi consecutivi). Carichi tra 30 e 950 kg; il 20% con una tara impostata sull'indicatore, gli altri senza: allora il backend calcola la tara delle cassette.
- Le pesate della bilancia non hanno un codice cliente: arrivano tutte da assegnare.
- Serve il reader in `tcp_listen` sulla porta 9001, come da default. Se in Amministrazione → Bilancia è configurato altro (per esempio `tcp_connect` verso una bilancia vera), il simulatore riprova a collegarsi senza riuscirci. Con `SCALE_ALLOWED_IPS` impostato serve anche l'IP del container (in sviluppo è `*`).
- Se il collegamento cade prima della fase stabile, il carico ricomincia dalla piattaforma vuota; se cade dopo, il carico conta come pesato.

### Clienti (`customers`)

Clienti verosimili di un frantoio pugliese, creati con `POST /api/v1/customers/`; il numero cliente lo assegna il server.

- Persone con codice fiscale calcolato da nome, cognome, data e comune di nascita: passa sia il controllo del carattere finale sia quello su nome e data di `customer_quality.py`. Aziende (azienda agricola, società agricola, oleificio, cooperativa) con partita IVA valida e spesso lo stesso numero come codice fiscale. Mai un checksum sbagliato.
- Soci e non soci, comuni veri con CAP e codice ISTAT, indirizzi in paese o in contrada (SNC), cellulare, telefono fisso per le aziende, email su `example.com`.
- Una quota di clienti è incompleta come la cercano i filtri "da correggere": senza codice fiscale (solo persone: un'azienda si riconosce dalla partita IVA), senza cellulare, senza email, oppure creata con `quick_create` senza indirizzo.
- I numeri di telefono sembrano veri. Il simulatore non registra mai il consenso alle comunicazioni, quindi nessun messaggio parte verso quei numeri o indirizzi.

### Ufficio (`office`, spento di default)

A ogni passo legge lo stato e fa una sola azione tra quelle possibili, scelta a caso con dei pesi:

- valida la pesata più vecchia che ha un cliente;
- assegna un cliente a una pesata rimasta da assegnare per `SIM_OFFICE_ASSIGN_AFTER` secondi;
- accoda il primo suggerimento, con il suo gruppo di provenienza;
- avvia la prossima partita se la capacità di molitura lo permette;
- completa una molitura in corso da almeno `SIM_OFFICE_MIN_MILLING` secondi, con l'olio in kg (resa tra 11% e 19%): con `set-status` o con l'avanzamento coda del tablet (`advance-queue`, con `expected_completed_id`);
- registra prima l'olio sulla molitura (`PATCH /api/v1/milling-batches/<id>/`);
- segna come ritirata una partita pronta da `SIM_OFFICE_COLLECT_AFTER` secondi.

Con le regole dell'ondata E:

- **fascicolo all'avvio** (`409 fascicolo_required`): con la politica "conferma motivata" ripete l'avvio una volta con un motivo fisso di sviluppo (finisce nell'audit `compliance.override`); con "blocco" lascia la partita in coda, non la riprova per 10 minuti e avvia la successiva. Le partite lasciate in coda da `advance-queue` (`skipped`) compaiono nel log con id e codice;
- **destinazione dell'olio**: se la politica manda l'olio in deposito e manca la botte (`400 tank_required`), completa con la restituzione immediata (`t0a`);
- non registra consegne: il ritiro è il cambio di stato, quindi le conferme della consegna non lo riguardano.

**Attenzione**: agisce su tutti i dati della base di sviluppo, anche su quelli inseriti a mano. Per questo è spento finché non usi `--profile office`.

## Senza Docker

Il pacchetto usa solo la libreria standard e `requests` (Python 3.12):

```bash
cd dev/simulators
pip install -e .            # oppure: pip install requests
python -m oilmill_sim --help
python -m oilmill_sim forklift --dry-run --codes 12,345 --count 5 --min-interval 0 --max-interval 0 --seed 1
python -m oilmill_sim scale --host localhost --port 9001 --min-interval 20 --max-interval 60
python -m oilmill_sim customers --backend-url http://localhost:8010 --password '…' --count 3
```

## Test

```bash
# generatori contro i parser veri: righe K54 nel parser e nel daemon di ingestion, frame nel parser
# del socket reader e in WeightCapture, CF e P.IVA nei controlli di customer_quality.py
docker compose -f docker-compose.yml -f dev/simulators/compose.yml --profile test run --rm simulators-test

# smoke su uno stack isolato (progetto oilmill-sim-smoke, nessuna porta pubblicata, poi down -v)
dev/simulators/smoke.sh
```

Lo smoke fa girare i simulatori a ritmo veloce per 90 secondi (`SIM_SMOKE_SECONDS`) e riavvia il backend a metà. Poi li ferma con SIGTERM e verifica tramite l'API:

- ogni riga K54 è diventata una pesata attraverso il daemon, sia con codici noti sia da assegnare;
- ogni carico della bilancia è diventato esattamente una pesata;
- i clienti sono stati creati, sia completi sia da correggere;
- l'ufficio ha validato pesate e mosso la coda (`SIM_SMOKE_OFFICE=0` per escluderlo);
- dopo il riavvio i simulatori sono ripartiti da soli;
- nei log dei simulatori non compare nessun dato personale dei clienti creati.

## Cosa si aggiorna da solo

Con i simulatori accesi (verifica del 12/11/2026):

| Vista | Si aggiorna senza ricaricare? | Perché |
|---|---|---|
| Clienti tablet (`/tablet_customers`) | Sì, per i nuovi clienti | Ascolta `customer.*` sul websocket, più un ricaricamento ogni 60 s |
| Coda (`/queue`), anche in modalità tablet | Sì: validazioni, partite nuove, cambi di stato | Ascolta `queue.*` e `weighing.*`, più un ricaricamento ogni 30 s. L'olio registrato su una molitura in corso compare solo col ricaricamento (nessun evento) |
| TV / coda pubblica (`/public_queue`) | Con ritardo fino a 30 s | Nessun websocket: interroga `/public-queue/` ogni 30 s (la pagina è anonima, il websocket accetta solo utenti autenticati) |
| Pesate (`/weighings`) | Sì: nuove pesate e validazioni | Ascolta `weighing.*` e `queue.*`, più un ricaricamento ogni 30 s; con una ricerca attiva le nuove pesate non compaiono se non corrispondono |
| Notifiche | Sì, secondo il ruolo | Toast e lista per gli eventi altrui (l'ufficio li riceve tutti, il tablet clienti e pesate, il muletto le pesate). Le azioni dei simulatori sono di un altro utente, quindi le vedi |
| Clienti (`/customers`) | Sì, per i nuovi clienti | Ascolta `customer.*`, senza ricaricamento periodico |
| Dashboard | No | Carica i dati solo all'apertura e al cambio di periodo |

Non mandano nessun evento websocket: l'olio registrato su una molitura (`PATCH /milling-batches/`) e la rimozione di una partita.

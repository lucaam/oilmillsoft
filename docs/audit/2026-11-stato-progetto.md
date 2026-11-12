# Audit OilMillSoft — novembre 2026

- **Data**: 2026-11-11. **Branch analizzato**: `redesign/eui-migration` @ `cb66076` (74 commit avanti a `main`).
- **Metodo**: analisi statica del codice (backend, ingestion, infra, frontend, E2E) più revisione critica del piano di stabilizzazione. Nessun test è stato eseguito durante l'audit.
- **Legenda**: ✔ = verificato manualmente sul codice; gli altri punti vengono dall'analisi e vanno confermati quando si interviene.
- **Percorsi abbreviati**: `BE/` = `apps/backend/oilmill/`, `CFG/` = `apps/backend/config/`, `WEB/` = `apps/web-ui/src/`, `ING/` = `services/ingestion/ingestion/`.

Il piano operativo che risolve questi punti è la Fase 1 descritta in [ROADMAP.md](../ROADMAP.md).

---

## 1. Sintesi

Cinque problemi bloccano tutto il resto:
1. ✔ **La web-ui non compila da un clone pulito.** `WEB/lib/undoStore.js` e `WEB/lib/useChartBaseTheme.js` sono importati da 9 file ma non sono mai stati committati: la regola `lib/` in `.gitignore:18`, che viene dal template Python, li esclude.
2. ✔ **La privacy della vista pubblica è violata.** `public_queue`, `public_weighing` (ID sequenziali, senza autenticazione) e `dashboard_summary` restituiscono i nomi completi dei clienti tramite `insights.predictions[].customer_name`.
3. ✔ **Superfici non autenticate**: ingest delle pesate (`AllowAny`, crea clienti fantasma), websocket (nessuna auth né controllo origine, payload con CF/P.IVA/telefono/indirizzo), endpoint `debug/reset-*` sempre attivi.
4. ✔ **Errori che toccano la fatturazione**: la bilancia duplica le pesate ogni 3 s; nella pesata manuale `box_count` vale 1 di default (tara sottostimata); il checksum P.IVA è invertito; le liste sono troncate a 25 righe perché la paginazione DRF è configurata male.
5. **La coda non è transazionale**: numerazione "max+1" senza lock, transizioni aggirabili dai serializer generici, undo inaffidabile, `advance-queue` che non salva mai i litri.

**Stato delle feature**
- Complete: impostazioni pesata.
- Parziali: tutto il resto.
- Stub o assenti: SIAN, dedupe e merge clienti, job di import legacy, UI per le notifiche ai clienti.

---

## 2. Modello dati (`BE/models.py`)

| Modello | Note |
|---|---|
| `Customer` (32-69) | `customer_number` unico; `legacy_id` unico nullable. `tax_code` e `vat_number` senza indice né unicità; i validator a 11-19 non sono usati. Significato non documentato di `customer_type`/`customer_flag`. Nessun `updated_at`, soft-delete o campo di consenso GDPR. |
| `QueueTicket` (72-102) | `customer` PROTECT. `weighing` è un **OneToOne SET_NULL**, quindi un ticket ha una sola pesata. 6 stati, ma `registered` e `accepted` non vengono mai prodotti. `queue_number` ha un vincolo unico **globale** e non si azzera mai. `olives_kg` ha 2 decimali, le pesate 3. Nessun `closed_at`: l'archivio usa `updated_at`. |
| `MillingBatch` (105-127) | OneToOne PROTECT su ticket. Olio solo in **litri**: il SIAN usa i kg. |
| `StorageTank` / `TankMovement` (130-199) | `current_liters` ricalcolato in Python a ogni accesso (N+1). Il segno dei litri non viene validato. `TankMovement.storage_tank` è **CASCADE**, quindi cancellare un serbatoio cancella lo storico. |
| `UserProfile` (202-269) | `is_active` **mai applicato**. `oidc_subject` non unico. I metodi `can_*` sono codice morto e incoerente: l'admin non vede le statistiche, il superuser non gestisce i settings. |
| `AuditEvent` (272-278) | Né attore né target, nessun indice, modificabile dall'admin Django. |
| `Weighing` (281-304) | `customer` SET_NULL: si possono orfanizzare pesate fatturate. Nessun `gross_kg` né `box_count`. `movement_type` ha significato indefinito. Il vincolo parziale `(source, source_ref)` è stato eliminato dalla migrazione `0016`. |
| Singleton di configurazione | `.first()`-or-create senza vincolo di singleton. Segreti OIDC, SMTP e SMS in chiaro (354, 361, 411, 416). `ScaleConfiguration.scale_command` mai usato. |

**Lacune di dominio**:
- campagna olearia;
- partita con N pesate;
- provenienza: cultivar, comune/foglio/particella, BIO/DOP;
- lordo e numero cassette;
- olio in kg, densità, resa %;
- sottoprodotti;
- lotti con categoria e analisi;
- proprietà dei serbatoi;
- travasi;
- DDT e contenitori;
- pagamenti, listini, fatture;
- registro SIAN;
- dedupe dei clienti;
- retention GDPR.

---

## 3. Inventario feature

| Feature | Stato | Mancante / errato |
|---|---|---|
| Clienti | PARZIALE | Manca dedupe/merge. CF/P.IVA: il checksum non blocca e la P.IVA è invertita; CF a 11 cifre delle aziende rifiutato. `extra` perso a ogni update; PATCH parziale rotto. |
| Pesate | PARZIALE | Ingest anonimo e semantica dei pesi ambigua. Lordo e cassette non salvati, nessun blocco dopo la validazione. Modifiche non registrate in audit. Invalidare lascia il ticket in coda. |
| Coda / molitura | PARZIALE | Numerazione e capienza non atomiche, batch incoerente. Start e advance senza audit per ticket; advance non registra l'olio. |
| Serbatoi | PARZIALE | Nessun controllo di capienza o di stock negativo; nessun lotto o proprietario; delete in cascata. |
| Dashboard / insights | PARZIALE | Aggregati discordanti, ETA sbagliata, endpoint anonimo. |
| Ricavi | PARZIALE | Solo "oggi", data in UTC, importi float, riprezzamento non registrato. |
| Impostazioni app | Completa ma insicura | Nessuna validazione; segreti restituiti all'admin. |
| Impostazioni pesata | COMPLETA | Nessuna validazione > 0: limite cassetta a 0 provoca una divisione per zero. |
| Bilancia (socket reader) | PARZIALE | Configurazione letta una volta sola; `scale_command`, unità e tipo lordo/netto ignorati; dedupe rotta; nessun buffer locale; porta 9001 non pubblicata. |
| Utenti / ruoli | PARZIALE | Disattivazione non applicata, nessuna password policy, ruoli incoerenti. |
| Login locale / sessione | PARZIALE | Nessun throttling, BasicAuth attiva, policy "solo SSO" applicata solo lato UI, sessioni scorrevoli di 30 giorni. |
| OIDC / SSO | PARZIALE, insicuro | Vedi §5. **Non usato**: verrà spento con un interruttore. |
| Websocket | PARZIALE | Nessuna auth, nessun filtro per ruolo. |
| Web push | PARZIALE | Invio sincrono senza timeout; ignora ruoli e preferenze. |
| Email/SMS ai clienti | PARZIALE | Sincrono, nessun template né consenso; nessuna UI. |
| Vista pubblica / QR / unlock | PARZIALE, privacy rotta | I nomi escono tramite le predictions; unlock forzabile per brute-force; nessun token a scadenza. |
| Audit | PARZIALE | Copertura a macchia; nessun attore; purge eseguita da una GET. |
| Undo | PARZIALE, buggato | Solo la coda è lato server; clienti e utenti sono lato client e perdono dati. |
| Debug | Completo, pericoloso | Wipe senza alcun gate di ambiente. |
| ISTAT / indirizzi | PARZIALE | Province errate; paesi limitati a UE+CH; uso di Nominatim fuori policy. |
| Ingestion | PARZIALE / STUB | Il daemon del muletto è fragile. Excel/CSV/ACCDB scrivono solo JSONL. |
| SIAN | STUB | `process_sian_outbox` (`BE/tasks.py:6-11`) non fa nulla e non viene mai chiamato. |

---

## 4. Bug backend

### Alta
- ✔ **Contratto dei pesi ambiguo** (`BE/views/weighings.py:349-363`). Il backend tratta `net_kg` come **lordo** e sottrae la tara.
  - Il socket reader invia il lordo (`BE/socket_reader_service.py:340-343`) e il muletto K54 invia il lordo, che il parser chiama `netto`: per loro il calcolo è corretto.
  - Il simulatore invia netto + tara (`scripts/muletta_weighing_simulator.py:30-41`). Script rimosso: lo sostituisce `dev/simulators/`, che scrive righe K54 nel log seguito dal daemon.
  - Excel/CSV inviano il netto senza tara (`ING/sources/excel.py:55-62`), quindi doppia sottrazione. Oggi il bug è latente: nessun codice invia davvero Excel al backend.
  - "Tara 0" ha significati diversi per sorgente: dal muletto arriva come `0.0` e non si sottrae nulla, dal socket arriva come None e si applica la tara cassette.
- ✔ **Socket reader duplica le pesate** (`BE/socket_reader_service.py:312-328`). `_last_at` non si aggiorna sui frame scartati e `source_ref` contiene il timestamp, così un carico stabile produce una pesata ogni 3 s.
- **`Customer.extra` azzerato** (`BE/serializers.py:129-137, 209-216`). Viene ricostruito dalla sola richiesta, ma la UI non invia `extra`, quindi i dati legacy si perdono.
- ✔ **`?page_size=` ignorato** (`CFG/settings.py:170-173`). `PAGE_SIZE_QUERY_PARAM` e `MAX_PAGE_SIZE` non sono impostazioni DRF.
- ✔ **IntegrityError rimettendo in coda** (`BE/views/queue.py:447-449`). Il calcolo prende il massimo solo tra i ticket `queued`, ma il vincolo è globale.
- **Undo della coda inaffidabile** (`BE/views/queue.py:256-365`):
  - sceglie l'ultimo evento `queue.*`, che può essere il `queue.undo` stesso;
  - advance e start non scrivono eventi per ticket, quindi l'undo ripristina stati non validi;
  - non ricontrolla capienza e transizioni;
  - annullare una rimozione perde batch e pesata.
- **Gli endpoint generici aggirano la macchina a stati**:
  - `QueueTicketSerializer` permette di scrivere `status`, `queue_number`, `olives_kg` e `weighing_id` (`BE/serializers.py:275-310`);
  - `WeighingSerializer` permette di scrivere `is_validated`, `validated_at`, `source`, `source_ref` e `raw` (500-520);
  - un DELETE su un ticket con batch restituisce 500 (`queue.py:140-144`).
- **Nessun lock su contatori e capienza**:
  - "max+1" in `queue.py:200-208, 347` e `weighings.py:231-238, 285-292`;
  - capienza in `queue.py:155-162, 451-459, 530-563`;
  - `next_customer_number_value` (`BE/views/common.py:444-452`).
- **Dedupe con `get_or_create` senza vincolo** (`weighings.py:384-393`). Con duplicati presenti scatta `MultipleObjectsReturned`, il server risponde 500 e il daemon muore.
- **Redis giù = 500 dopo il commit.** I signal fanno `group_send` e push senza protezione (`BE/signals.py:15-20, 43-45, 63-64, 82-83`); i client ritentano e creano duplicati.
- **Daemon di ingestion fragile.** Termina al primo errore HTTP (`ING/daemon.py:81,86`; `ING/api_client.py:37`) e compose non ha `restart:`. Le righe parziali vengono consumate (`daemon.py:53-60`) e la rotazione dei log è riconosciuta solo se il file diventa più piccolo.
- **Il socket reader scarta le letture** se il backend non è raggiungibile (`BE/socket_reader_service.py:355-367`).

### Media
- **"Oggi" dei ricavi in UTC** (`BE/views/settings_dashboard.py:240, 291`). Tra 00:00 e 02:00 la pagina mostra il giorno precedente e il PATCH del prezzo riprezza le pesate di ieri.
- ✔ **Checksum P.IVA invertito** (`BE/customer_quality.py:41`). Raddoppia gli indici pari: 12345678903, che è valida, risulta non valida. La versione corretta è in `scripts/migrate_customers.py:92-105`.
- **Regole CF errate.** Il CF italiano deve avere 16 caratteri (`BE/serializers.py:73-74`), quindi il CF numerico a 11 cifre delle aziende viene rifiutato. `customer_type` vale sempre 2.
- **PATCH parziale impossibile.** `validate()` controlla nomi e indirizzo solo sul payload (`BE/serializers.py:163-191`).
- **Nominatim sincrono a ogni validazione** (`BE/address_lookup.py:84-132`). Sovrascrive `address` e `city` (con possibile DataError) e la derivazione della provincia è sbagliata.
- **ETA in ritardo di un ciclo** (`BE/views/common.py:703-710`). Ignora anche i kg del ticket.
- ✔ **`advance-queue` non salva mai i litri.** `completed_at` viene impostato a `queue.py:543-545` prima del ramo a 565-573; inoltre le chiavi della risposta sono diverse da quelle che legge la UI.
- **Transizioni all'indietro** (completed→milling, milling→accepted) non resettano il batch. Ricompletare ignora i litri corretti (`queue.py:480-484`).
- **Aprire lo storico cancella l'audit** più vecchio di `audit_history_days` (`queue.py:175-181, 237`); con 0 lo cancella tutto.
- **Validazioni mancanti che portano a 500**: limite cassetta 0; `olives_kg`, `oil_liters` e `limit` non numerici; `net_kg: null`; payload push non-dict; ticket completato senza batch; POST su MillingBatch (il serializer non ha `ticket`).
- **Aggregati discordanti** tra dashboard (`settings_dashboard.py:93-120`) e insights (`common.py:642-646`). I batch a durata zero vengono scartati; la stima dei ricavi viene calcolata e poi buttata; il denaro è in float.
- **Suggerimenti**: aggregano tutte le pesate ma restituiscono `Min("id")` (`queue.py:378-388`), così una consegna diventa N ticket. `enqueue_customer` non collega le pesate.
- **Invalidare o cancellare una pesata** non tocca il ticket collegato (`weighings.py:171-175, 252-262`). Rivalidare sovrascrive `validated_by`.
- **Task di sync OIDC** (`BE/tasks.py:36-65`): ricava il `sub` dallo username, itera stringhe carattere per carattere, riattiva utenti disabilitati e imposta `is_superuser`. Oggi non gira solo perché manca beat.
- ✔ **Province ISTAT errate** (`BE/istat_data.py:12-122`):
  - mancano FM, GO, MB, PZ, RN, SU;
  - sono presenti codici inesistenti: CI, OG, OT, PS, RZ, TL, UG, VS;
  - i paesi sono solo UE+CH.
- **Parser di ingestion**:
  - i `source_ref` `row:N`/`line:N` collidono tra file diversi;
  - datetime naive;
  - codice cliente "indovinato" che crea clienti fantasma;
  - ACCDB mette in `full_name` il solo cognome;
  - la modalità `once` non importa nulla.
- **Parsing del socket reader**: frame riconosciuti in base alla lunghezza, unità ignorata, configurazione mai ricaricata, stato condiviso tra thread senza lock.

### Bassa
- `_record_audit_event` ingoia ogni eccezione (`common.py:71-75`), lasciando la transazione atomica abortita.
- `extra_kwargs` è definito due volte (`serializers.py:229`, `268`).
- La lambda di mascheramento va in IndexError con uno spazio in coda (`BE/views/profile_public.py:142-150`), facendo cadere l'intera vista pubblica.
- `bool("false")` vale True (`BE/views/debug_admin.py:405`).
- L'archivio usa `updated_at`, quindi qualsiasi modifica "disarchivia" il ticket.
- In `scripts/migrate_customers.py`:
  - nessuna credenziale (risposta 403);
  - `comune_code` troncato a 3 caratteri;
  - omocodia rifiutata;
  - anni di nascita a 2 cifre interpretati come 19xx;
  - email persa.

---

## 5. Sicurezza e privacy

**Endpoint anonimi**:
- `dashboard/summary`, `public-queue`, `public-queue/unlock`, `public-weighings/<id>` e `/qr`, `weighings/ingest`, GET di `scale-config`, ISTAT, `auth/*`, `oidc/*`, `/media/*`, `/admin/`, entrambi i websocket.
- Molti viewset sono `AllowAny` con controlli fatti dentro i metodi: fragile, perché ogni nuova action nasce pubblica.

Critiche:
- ✔ **S1. Nomi completi pubblici**: `profile_public.py:166` (insights), `:308-345` (`public_weighing.prediction`), `settings_dashboard.py:151,171`.
- ✔ **S2. Ingest anonimo** (`weighings.py:329-330`). Insieme a CORS aperto, qualsiasi pagina web aperta in LAN può creare pesate.
- ✔ **S3. Websocket anonimi** (`BE/consumers.py:9-11`, `CFG/asgi.py:20`), con dati personali nei payload (`BE/signals.py:25-35`).

Alte:
- ✔ **S4.** `profile.is_active` non viene mai verificato.
- **S5. Takeover dell'account via SSO.** Il collegamento per email avviene senza `email_verified` né password locale (`common.py:352-376`, `oidc_views.py:170-197`); `pending-link` espone username ed email.
- **S6. Login CSRF su OIDC.** Lo state passa se è None da entrambe le parti e non viene mai consumato (`oidc_views.py:105-107`); nessun nonce né PKCE; id_token ignorato.
- **S7. SSO e sync riattivano gli utenti disabilitati** (`common.py:425-439`, `tasks.py:61-64`).
- **S8. Unlock forzabile per brute-force**: circa 100 anni di nascita possibili, ID sequenziali, nessun throttling. Il rate limit nell'esempio nginx punta a un path inesistente.
- **S9. Default insicuri**:
  - `SECRET_KEY` di default, `ALLOWED_HOSTS=*`, CORS aperto (`CFG/settings.py:9-11,116`);
  - compose con `DEBUG=true` e segreti hardcoded;
  - l'override Linux espone Postgres e Redis in LAN;
  - container eseguiti come root.
- **S10. Wipe dei dati sempre attivo** (`urls.py:86-88`). Gli E2E girano sullo stesso volume dello sviluppo.
- **S11. Audit manomettibile.** `audit_history_days=0` più una GET cancellano tutto; l'admin Django può eliminare eventi; il riprezzamento massivo non viene registrato.

Medie:
- **S12.** Segreti restituiti al ruolo admin (`settings_dashboard.py:348-349`).
- **S13.** Logo senza controllo del tipo: un HTML/SVG servito dall'origine del backend permette XSS ed escalation.
- **S14.** Policy "solo SSO" applicata solo nella UI; BasicAuth attiva; nessun password validator.
- **S15.** Il forklift può creare clienti, validare pesate e cambiare `net_kg` e i prezzi; qualsiasi utente loggato può lanciare il role sync.
- **S16.** Push: endpoint arbitrari (SSRF cieco), invio sincrono senza timeout, payload completo a tutti.
- **S17.** Indirizzi inviati a Nominatim a ogni salvataggio, fuori dalla usage policy.

Basse:
- Host-header poisoning dei QR, con cache `immutable` di un giorno.
- Messaggi di eccezione restituiti nelle risposte OIDC.
- Mapping dei ruoli di default troppo permissivo.
- Race nel bootstrap del primo utente.

---

## 6. Frontend

### Bloccanti
- ✔ **Moduli `WEB/lib` mancanti.** È la catena `main.jsx` → `AppShell` → `UndoButton`, quindi l'intera SPA non carica.
- ✔ **QR, logo e link di unlock puntano a `http://backend:8010`.** Cause: `changeOrigin: true` (`apps/web-ui/vite.config.js:10-27`), nessun `USE_X_FORWARDED_HOST`, `/media` non passa dal proxy.
- ✔ **Tema brand perso**: `cb66076` ha rimosso `modify={oilmillEuiThemeOverrides}` e il logo di riserva è `logoElastic` (`main.jsx:60,96,241`, `AppShell.jsx:76`).
- ✔ **Immagine "prod" con `vite dev`** (`apps/web-ui/Dockerfile:12`). `apps/web-ui/package-lock.json` è obsoleto (luglio) e viene usato con `npm install`.

### Critici e alti
- **C2. CustomersPage carica circa metà dei clienti** (`CustomersPage.jsx:271-283`): calcola le pagine su 50 righe ma ne riceve 25.
- **C3. Selettori clienti limitati a 25** (`QueuePage.jsx:80`, `WeighingsPage.jsx:228`, `TabletCustomersViewPage.jsx:63`).
- **C4. Pesate**: si vedono solo le 25 più recenti e i conteggi e i totali sono calcolati su quelle.
- **H1. WebSocket "zombie"**: riconnessione anche dopo il cleanup (`NotificationProvider.jsx:298-320`), con toast duplicati.
- **H2. Crash sui browser dei tablet più vecchi**: WebSocket con URL relativo (`NotificationProvider.jsx:279`) e nessun ErrorBoundary.
- **H3. Preferenze di notifica azzerate**: il PATCH parte prima dell'idratazione (`NotificationProvider.jsx:131-154`).
- **H4. Toast di "avanza coda"** legge chiavi sbagliate (`QueuePage.jsx:473-478`).
- **H5. Tablet e admin ricevono 403** su `/operations/insights/` (`settings_dashboard.py:185-190`), quindi niente ETA.
- **H6. La coda non si aggiorna mai** da sola.
- **H7. Bottoni per transizioni illegali** (`QueuePage.jsx:582-591`).
- **H8. Undo registrato prima dell'esito**: `QueuePage.jsx:253-261, 331-338, 373-381`; `WeighingsPage.jsx:326-340`; `CustomersPage.jsx:448-454`; `UsersPage.jsx:132-164`.
- **H9. Undo che falliscono sempre**: pesata cancellata (`gross_kg` non esposto), utente cancellato (manca la password); il cliente perde email e data di nascita.
- **H10. `box_count` sempre 1** (`WeighingsPage.jsx:164,272`): su 400 kg lordi si scalano 5,5 kg invece di 16,5.
- **H11. Il muletto resta intrappolato in fullscreen**, senza navigazione né logout (`main.jsx:85-117`).
- **H12. Push e notifiche desktop non funzionano in Docker**: il service worker non viene mai registrato.
- **H13. Office vede le impostazioni operative ma il salvataggio dà 403** (`SettingsPage.jsx:81,200-209`).

### Medi
- **Le tabelle tornano a pagina 1** a ogni polling (`EuiInMemoryTable` con l'identità di `items` che cambia).
- **Doppi submit**: enqueue rapido, suggerimenti, salvataggio serbatoi.
- **Validazione massiva** con `Promise.all` contro il "max+1" non atomico (`WeighingsPage.jsx:470`).
- **"Inserisci in coda"** mostrato su pesate già in coda; delete offerto su pesate validate (`WeighingsPage.jsx:516-519`).
- **Errori silenziosi** (fetch senza controllo di `ok`) in molte pagine: WeighingsPage, QueuePage, TanksPage, UsersPage, StatsPage, Dashboard, SSOLinkConfirmPage.
- **La creazione rapida del cliente salva un indirizzo finto** "Via Da completare SNC, Roma" (`WeighingsPage.jsx:410-416`).
- **Tara manuale: vicolo cieco.** `tare_confirmed=false` con checkbox disabilitata; il forklift riceve 403 su `/weighing-settings/` e il valore viene hardcoded a 5,5/150.
- **Modificare il prezzo nei ricavi** riprezza tutte le pesate del giorno di quel cliente.
- **Buchi di ruolo**: il forklift modifica prezzi e cancella pesate; il superuser può retrocedersi da solo.
- **Altri difetti**: numeri cliente ordinati come testo; litri di default "0" e `autoFocus` che apre la tastiera sul tablet; filtro dell'AuditPage che collassa; lingua non persistita; timeout di 5 s su `auth-state`.
- **Formati**: `toFixed`/"€ x.xx" invece di it-IT; CSV senza BOM e con la virgola come separatore.

### Funzioni perse nella migrazione EUI
- tema e palette del frantoio e logo;
- filtri rapidi di qualità anagrafica e precompilazione del numero cliente (`a969935` CustomersPage 601-612);
- filtro e ricerca nella coda e vista tablet a pulsanti grandi (`a969935` QueuePage);
- layout kiosk 100vh della TV, con la lista "Pronto" che ora trabocca;
- header fisso delle tabelle (TableShell);
- accesso alla vista pubblica e alle impostazioni per tutti i ruoli;
- etichette tradotte nella shell.

### i18n
- Chiavi it ed en allineate (314); 80 chiavi mai usate.
- Chiavi usate ma inesistenti: `audit.event`, `audit.date`, `customers.form.postal_code`, `customers.load_error`, `customers.validation.server_generic`, `customers.validation.customer_number`, `customers.validation.comune_code`, `dashboard.table.tank`, `navigation.title`.
- Senza `useTranslation`: AppShell, DataTable, AdminPage, LoginPage, PublicQueueViewPage, PublicUnlockPage, PublicWeighingPage, SSOLinkConfirmPage, useDialog.
- Locale `'it-IT'` fisso in molte pagine.

### Debito tecnico
- 11 file `.bak` (~3,9k righe) non referenziati.
- Circa 90 `fetch` scritti a mano, senza client condiviso.
- Paginazione gestita in 4 modi diversi.
- Logica duplicata: enqueue, tre percorsi di undo, tipi di notifica in due file.
- `moment-timezone` non usato.
- Pagine da dividere: CustomersPage, QueuePage, WeighingsPage, AdminPage.

---

## 7. Test, CI, infrastruttura

**Backend**
- 13 test Django `APITestCase` in `BE/tests/` più 1 test pytest (`apps/backend/tests/`) non raccolto.
- pytest-django non è configurato: manca `DJANGO_SETTINGS_MODULE`.
- I test richiedono Postgres **e Redis attivo**, perché ogni save pubblica sul channel layer.

**E2E**
- 13 spec non possono passare su un ambiente pulito: l'app non compila; nessuno crea `admin/admin123`; `seed_demo` non crea pesate.
- Assert vacui: `queues.spec.js:13`, `tanks.spec.js:11`, `suggestions.spec.js:10-27`, `shell-admin.spec.js:93`, `revenue-today.spec.js:17`.
- Il test branding/QR passa solo perché `backend` risolve dentro la rete compose.

**Unit test frontend**: StatsPage.test.jsx non può girare. Mancano il blocco `test` in Vite, jsdom e il setup; vitest 0.34 non è compatibile con Vite 7.

**CI e lint**: nessuna CI (`.github/` contiene solo artefatti Copilot). Ruff senza configurazione; nessun ESLint; dipendenze backend non pinnate (il Dockerfile ignora `uv.lock`).

**Infrastruttura**
- `container_name` fissi, che impediscono stack paralleli.
- Redis con `allkeys-lru` pur essendo il broker Celery: la politica corretta è `noeviction`.
- Nessuna restart policy.
- Celery beat assente, con lo schedule OIDC che è dannoso.
- Il compose di sviluppo è usato come produzione.
- Il CMD del Dockerfile usa la porta 8000, compose la 8010.

---

## 8. Debito tecnico backend
- **`BE/views/common.py` (776 righe)** mescola client OIDC, ruoli, numerazione, macchina a stati della coda e analytics.
- **Header di import da 64 righe** copiato in 8 moduli.
- **Duplicazioni**: mapping dei ruoli OIDC (3 versioni), selezione del prezzo di default (×4), numerazione (×5), avvio e completamento del batch (×3), mascheramento (×2), validazione CF/P.IVA (×4).
- **Codice morto**:
  - `BE/oidc.py`;
  - `UserProfile.can_*`;
  - settings `OIDC_*` da variabili d'ambiente;
  - `process_sian_outbox`;
  - `scale_command`;
  - `repair_customer_table`, che altera lo schema fuori dalle migrazioni.
- **Prestazioni**: `build_operations_insights` carica tutti i ticket a ogni chiamata pubblica; la dashboard esegue 24-30 query; tank movements in N+1.
- **Artefatti committati**: 15 loghi in `apps/backend/media/branding/`.
- **Documentazione obsoleta**: ADVANCED_FEATURES (formato socket ed esempi), ENV_CONFIG (OIDC da variabili d'ambiente, limite Redis), esempio nginx (path e porte), README di ingestion.

---

## 9. Rischi delle migrazioni previste
- **OneToOne → FK `Weighing.queue_ticket`.** Conflitto di `related_name="queue_ticket"`: nella stessa migrazione il vecchio campo va portato a `related_name="+"`. Non ricalcolare `olives_kg` dei ticket completati (cambierebbe la resa storica).
- **Vincolo unico `(source, source_ref)`.** Prima un report e un comando di risoluzione (mai cancellare pesate validate o in coda), poi una migrazione che verifica l'assenza di duplicati. I duplicati della bilancia hanno ref con timestamp e richiedono una pulizia per contenuto.
- **`Weighing.customer` → PROTECT.** Nessun SQL (è gestito da Django); `null=True` resta; i clienti segnaposto diventano non cancellabili, quindi serve un'azione di riassegnazione.
- **`AuditEvent` con attore e target.** Colonne nullable o `db_default`; l'attore va passato esplicitamente dai servizi (il thread-local è anonimo con i token); eliminare i dati personali dai payload prima di allungare la retention.
- **Contatori.** Inizializzazione da `MAX` esistente; allocatore `max(contatore, MAX)+1` con lock; numerazione per campagna (`queue:<campagna>`); allocazione dentro la transazione di business.
- **Test solo su Postgres**: `select_for_update`, Decimal, DST e vincoli parziali si comportano diversamente su SQLite.

---

## 10. Review di sicurezza del blocco C (2026-11-12)
Review indipendente dei commit `c9b27d0..a84896c` (permessi, settings di produzione, SSO, token dispositivo, websocket, link pubblici): nessun CRITICO, 3 ALTO, 3 MEDIO, 16 BASSO.

**Risolti**
- `6275515`: brute force sul login. Throttle per IP anche con sessione aperta; `NUM_PROXIES` a 0 di default, così `X-Forwarded-For` non sceglie il bucket; contatore di errori per username; policy "solo SSO" decisa prima della password; login dell'admin Django protetto allo stesso modo; cache su Redis fail-open; chiavi dispositivo di sviluppo rifiutate con debug spento.
- `40c2a58`: mulettista senza prezzi in creazione e senza modifiche alle pesate validate; `is_validated` in sola lettura; sorgenti dei dispositivi riservate ai token; `raw` non oggetto → 400; utenti di servizio esclusi dalla gestione utenti; revoca dei token persistente; cancellazione utente con audit solo a esito positivo; impostazioni dell'app con permesso dichiarativo.
- `8b73132`: blocco dello sblocco pubblico salvato su `PublicLink` con lock; socket chiusi per sessione al logout; riconnessione su 4401 se la sessione è valida; websocket compatibili con `SECRET_KEY_FALLBACKS`; doppia base API in `fetchAll`; pulizia dei dati personali dai vecchi eventi di audit e dal localStorage.
- Commit successivo: `quick_create` solo in creazione, ricontrollo dei codici fiscali quando cambia il paese, ragione sociale preservata, guardia sull'ultimo superuser nella migrazione 0032.

**Rinviati**
- Invalidare e poi cancellare una pesata validata, senza audit (MEDIO): step D19, regole di ciclo di vita delle pesate.
- Loghi SVG caricati prima del controllo raster e ancora serviti da `/media/`: step F23, header `Content-Security-Policy` e `nosniff` su `/media/` in nginx.
- Stringhe senza `t()` in UsersPage, AdminPage e nelle pagine pubbliche: step F22.
- Sblocco del nome: la seconda review ha mostrato che il token è pubblico, perché compare nel QR sulla TV. Da `4bab4d5` serve la data di nascita completa, e l'ufficio può rigenerare il link dalla pagina Pesate. Il PIN stampato sulla ricevuta resta l'obiettivo della Fase 3.

---

## 11. Debito tecnico a fine Fase 1 (2026-11-12)
Rispetto al §8. Il riepilogo delle modifiche è in [docs/release-notes/2026-11-12-fase-1.md](../release-notes/2026-11-12-fase-1.md).

**Risolto**
- **Logica di dominio in `oilmill/services/`.** `views/common.py` è sceso da 776 a ~470 righe.
  - Moduli: `audit`, `numbering`, `partita`, `weighings`, `ingest`, `queue`, `analytics`, `insights`.
  - Ognuno ha un'unica definizione di numerazione, prezzo di default, avvio e completamento della molitura, mascheramento e scadenza della molitura.
- **Codice morto rimosso:**
  - `oilmill/oidc.py`;
  - `UserProfile.can_*`;
  - settings `OIDC_*` da variabili d'ambiente;
  - `repair_customer_table`;
  - `scale_command` e `duplicate_window_seconds`, con la migrazione 0046 e il lettore della bilancia;
  - la stima dei ricavi in float mai restituita dagli insights;
  - il `perform_create` dei ticket, che non veniva mai chiamato.
- **Loghi.** I 15 loghi non sono più versionati: `apps/backend/media/` è in `.gitignore`.
- **Lettore della bilancia.** In produzione, con `SCALE_ALLOWED_IPS` vuota, il lettore rifiuta ogni connessione; `*` accetta esplicitamente qualsiasi host. Prima chiunque in rete poteva inviare pesate sulla porta pubblicata.
- **Documentazione aggiornata:**
  - README, ENV_CONFIG (con le variabili dello stack di produzione), ADVANCED_FEATURES;
  - README dell'ingestion (sottocomando `once`, porta 8010, chiave del dispositivo);
  - esempio nginx della coda pubblica: IP reale del cliente per i limiti, admin e websocket bloccati.

**Aperto**
- **Client OIDC.** È ancora in `views/common.py` e verrà riscritto con authlib nella Fase 2.
- **`process_sian_outbox`.** È ancora vuoto e servirà per il registro SIAN (Fase 4).
- **Insights.** `services/insights.py` carica ancora tutti i ticket e tutte le moliture a ogni chiamata, compresa la coda pubblica. Va limitato alla campagna corrente e alle ultime moliture prima che lo storico cresca.
- **Frontend.**
  - Le `fetch` dirette non ancora passate da `src/lib/api.js`.
  - Stringhe senza `t()` in AdminPage, LoginPage, UsersPage e nelle pagine pubbliche.

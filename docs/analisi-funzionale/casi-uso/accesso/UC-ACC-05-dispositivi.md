---
id: UC-ACC-05
titolo: Collegare e controllare i dispositivi
area: Accesso, ruoli e funzionamento senza rete
attori: [Titolare, Pesatore, Mulettista, Ufficio]
revisori: [Titolare, Pesatore, Mulettista]
stato: da revisionare
versione: 8
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-ACC-05 · Collegare e controllare i dispositivi

## In breve
Alcuni dati entrano nel gestionale da soli, da apparecchi del frantoio: la **bilancia**, il **muletto** Extrim K54 e le **sonde di temperatura** della linea. Ogni apparecchio ha una propria **chiave** che il gestionale riconosce, e può inviare solo il tipo di dato per cui è abilitato.

Nella «Dashboard» l'ufficio vede quando ogni apparecchio si è fatto sentire l'ultima volta. Come si registrano le pesate che arrivano è descritto in [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md).

## Chi lo fa e quando
- **Chi installa il gestionale** (tecnico, con il titolare): crea le chiavi e collega gli apparecchi, prima della campagna.
- **Superuser**: sceglie come è collegata la bilancia e, in caso di furto o guasto, disattiva la chiave di un apparecchio.
- **Ufficio** (e amministratori): controlla ogni giorno nella «Dashboard» che bilancia e muletto siano vivi.
- **Pesatore e Mulettista**: avvisano l'ufficio se un carico non compare tra le pesate.

## Prima di iniziare
- Il computer del gestionale e gli apparecchi sono sulla stessa rete.
- Per la bilancia collegata in rete: l'indirizzo dell'indicatore della bilancia è nell'elenco degli indirizzi ammessi.
- Per il muletto: la cartella dove il K54 scrive il suo registro è raggiungibile dal computer del gestionale.

## Come si svolge
1. Chi installa sceglie una chiave segreta per ogni apparecchio e la scrive sia nelle impostazioni di installazione del gestionale sia in quelle dell'apparecchio.
2. All'avvio il gestionale prepara le chiavi. Ogni apparecchio le usa a ogni invio.
3. Il superuser apre «Configurazione» › «Configurazione bilancia», sceglie la «Modalità di collegamento» e i «Parametri di collegamento», e salva.
4. Si riavvia il lettore della bilancia: la configurazione vale da quel momento.
5. Da quel momento bilancia e muletto inviano le pesate da soli, e ogni 5 minuti mandano un segnale di vita.
6. L'ufficio guarda il riquadro «Dispositivi» della «Dashboard»: ogni apparecchio («Bilancia», «Muletto», «Sonde di temperatura», «Impianto») è verde, rosso o grigio, con «ultimo contatto N min fa», «nessun contatto» o «Revocato» (chiave disattivata).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il gestionale non risponde | Bilancia e muletto conservano i dati e li reinviano quando risponde (bilancia ogni 30 secondi, muletto con attese crescenti fino a 1 minuto). Nella «Dashboard», dopo, l'apparecchio torna verde. |
| V2 | Un apparecchio invia un dato sbagliato | Quel dato viene messo da parte in un file sul computer del gestionale; gli altri proseguono. |
| V3 | Una chiave è stata rubata o l'apparecchio è guasto | Il superuser disattiva la chiave dal pannello tecnico di amministrazione. Da quel momento l'apparecchio è rifiutato e nella «Dashboard» compare «Revocato». |
| V4 | Si vuole cambiare la chiave di un apparecchio | Si cambia nelle impostazioni di installazione e nell'apparecchio, poi si riavviano entrambi. |
| V7 | Un apparecchio non si usa più | Chi installa toglie la sua chiave dalle impostazioni di installazione: al riavvio l'apparecchio è disattivato e nella «Dashboard» compare «Revocato» (R2). |
| V5 | Il registro del K54 viene ricominciato da capo (nuovo file) | Il sistema lo riconosce e lo rilegge dall'inizio; i carichi già ricevuti non si duplicano. |
| V6 | La sonda misura mentre nessuna molitura è in corso sulla linea | La lettura si registra lo stesso, ma senza molitura collegata. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Ogni apparecchio ha una sola chiave, lunga almeno 24 caratteri. Il gestionale ne conserva solo un'impronta, non la chiave. | Blocco |
| R2 | Le chiavi si creano o si aggiornano a ogni avvio del gestionale. Se nelle impostazioni di installazione la chiave di un apparecchio è vuota, all'avvio la sua chiave viene cancellata e l'apparecchio disattivato, con una riga nel «Registro attività»; rimettendo una chiave, al riavvio torna attivo. | Automatico · cambiata il 29/12/2026 |
| R3 | In un'installazione vera le chiavi di prova del programma vengono rifiutate e il gestionale non parte. | Blocco |
| R4 | La bilancia può inviare solo pesate «da bilancia» e leggere la propria configurazione. | Permesso |
| R5 | Il muletto può inviare solo pesate «da muletto». | Permesso |
| R6 | Le sonde possono inviare solo letture di temperatura. Nessun apparecchio può inviare dati di un altro. | Permesso |
| R7 | Un utente dell'ufficio non può inviare pesate facendole passare per la bilancia o il muletto. | Blocco |
| R8 | La chiave di un apparecchio non serve per entrare nelle pagine del gestionale. | Blocco |
| R9 | Ogni apparecchio compare nel «Registro attività» come autore dei dati che invia (per esempio «device-scale» per la bilancia). Questi autori non compaiono in «Utenti». | Registro |
| R10 | Dal pannello tecnico una chiave non si cancella: si disattiva, e si riattiva dallo stesso pannello. Una chiave disattivata dal pannello resta disattivata anche dopo un riavvio, anche se la chiave è ancora nelle impostazioni di installazione. | Blocco · cambiata il 29/12/2026 |
| R11 | Dal pannello tecnico solo il superuser può disattivare o riattivare una chiave, e il «Registro attività» riporta chi l'ha fatto. Chi installa lo fa togliendo o rimettendo la chiave nelle impostazioni di installazione (R2). | Permesso · cambiata il 29/12/2026 |
| R12 | Solo il superuser vede e modifica la «Configurazione bilancia». | Permesso |
| R13 | La «Configurazione bilancia» vale dal successivo avvio del lettore della bilancia, non subito. | Automatico |
| R14 | All'avvio il lettore della bilancia chiede la configurazione al gestionale per circa un minuto (15 tentativi ogni 4 secondi). Se non la ottiene, usa le impostazioni di installazione fino al riavvio successivo. | Automatico |
| R15 | Valori iniziali: «Server TCP (push)» sulla porta 9001; per la seriale 9600 baud, parità N, 8 bit di dati, 1 bit di stop; «Solo frame stabili» attivo. | Calcolo · configurabile |
| R16 | Con «Server TCP (push)», in un'installazione vera, se l'elenco degli indirizzi ammessi è vuoto **ogni** collegamento della bilancia viene rifiutato. | Blocco |
| R17 | Con «Client TCP (pull)» o «Porta seriale», se la bilancia non risponde il lettore riprova ogni 5 secondi, senza fine. | Automatico |
| R18 | Il muletto legge il proprio registro ogni 2 secondi e invia al massimo 100 carichi alla volta. Legge solo righe complete. | Automatico |
| R19 | Una riga del registro del K54 che non si riesce a leggere viene saltata, e il muletto va avanti con le righe dopo. Se ha la forma di un carico ma la data, il peso o la tara non si leggono, oppure se è lunga più di 64 KB, viene messa da parte con i dati rifiutati (V2). Le altre righe illeggibili, per esempio troppo corte, restano scritte solo nel registro tecnico del programma. Una tara scritta ma illeggibile non viene presa per una pesata senza tara: la riga viene messa da parte. | Automatico · cambiata il 31/12/2026 |
| R20 | Bilancia e muletto mandano un segnale di vita ogni 5 minuti. Nella «Dashboard» un apparecchio attivo diventa rosso se non si fa sentire da più di 12 minuti. | Avviso |
| R21 | Il segnale di vita viene dal programma che legge la bilancia o il registro del K54, non dalla bilancia o dal muletto: una bilancia spenta o staccata, o un registro del K54 che non si trova, risultano comunque verdi. | Avviso |
| R22 | Le sonde di temperatura non mandano un segnale di vita: si fanno sentire solo quando inviano letture. | Avviso |
| R23 | Il riquadro «Dispositivi» si aggiorna da solo ogni minuto. Lo vedono solo ufficio, amministratori e titolare. | Permesso |
| R24 | Quando un apparecchio tace non parte nessun avviso: lo si vede solo nella «Dashboard». | Avviso |
| R25 | I dati che il gestionale rifiuta come sbagliati (V2) restano in un file sul computer del gestionale: non si vedono in nessuna pagina. | Registro |
| R26 | Una lettura della sonda ha la linea, il punto di misura («pasta in gramola», «ingresso decanter», «pressa», «acqua di processo»), l'ora e la temperatura con un decimale, da −5,0 a 60,0 °C. Fuori da questi limiti è rifiutata. | Blocco |
| R27 | Una lettura con l'ora nel futuro (oltre 2 minuti) o più vecchia di un anno è rifiutata. Una sonda invia al massimo 500 letture alla volta. | Blocco |
| R28 | Una lettura senza molitura indicata va all'unica molitura in corso su quella linea in quel momento. Se non ce n'è nessuna, o ce n'è più di una, resta senza molitura. | Automatico |
| R29 | La stessa lettura inviata due volte si registra una volta sola. Se arriva con lo stesso riferimento ma valori diversi, resta quella già registrata. | Automatico |
| R30 | Una lettura non si modifica mai: l'ufficio la storna con un motivo, e il giudizio «a freddo» della molitura si ricalcola (vedi [UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md)). | Blocco |
| R31 | Con «Server TCP (push)», in un'installazione vera, la porta su cui il gestionale aspetta la bilancia è quella dell'installazione (all'inizio 9001), non la «Porta TCP» della pagina: la «Porta TCP» conta solo con «Client TCP (pull)», dove è la porta della bilancia. Se le due sono diverse, lo segnala solo il registro tecnico. | Calcolo · configurabile |
| R32 | Il collegamento dell'impianto (gateway della linea) non ha ancora una funzione nel gestionale: non riceve una chiave, e una chiave creata prima viene disattivata all'avvio. | Automatico |
| R33 | Ogni salvataggio della «Configurazione bilancia» che cambia qualcosa resta nel «Registro attività» con chi l'ha fatto e quali campi ha cambiato, mai i valori. Un salvataggio che non cambia niente non scrive nulla. | Registro |
| R34 | Ogni invio di pesate porta al massimo 500 pesate, e i dati originali di ciascuna (quello che l'apparecchio ha letto) non superano 16 KB. Un invio oltre questi limiti è rifiutato per intero, prima di salvare qualcosa. Il muletto non manda mai più di 500 pesate insieme; se un suo invio è rifiutato, le rimanda una alla volta e mette da parte solo quella sbagliata (V2). | Blocco |
| R35 | Quando il lettore della bilancia o il programma del muletto vengono fermati, per un riavvio o un aggiornamento, si fermano senza perdere pesate: quelle della bilancia non ancora inviate restano conservate e partono al riavvio; il muletto finisce prima l'invio in corso e al riavvio riprende il registro da dove era arrivato. | Automatico |
| R36 | In «Configurazione», finché la configurazione della bilancia non si legge la scheda non mostra il modulo, e se la lettura non riesce mostra «Impossibile caricare la configurazione bilancia.» con «Riprova»: un salvataggio non sovrascrive mai la configurazione con i valori iniziali. | Blocco · cambiata il 01/01/2027 |
| R37 | Il lettore della bilancia scarta una riga più lunga di 4096 caratteri fino al suo a capo, accetta al massimo 4 collegamenti insieme e chiude un collegamento che non manda nulla per 5 minuti. I due ultimi valori si cambiano nell'installazione; gli avvisi nel registro del server non contengono i dati. | Automatico · cambiata il 01/01/2027 |

## Che cosa resta registrato
- Per ogni apparecchio: nome, stato (attivo o disattivato), ultima volta che si è fatto sentire.
- Nel «Registro attività»: le pesate e le letture inviate, con l'apparecchio come autore; le disattivazioni e riattivazioni delle chiavi, con chi le ha fatte; i carichi della bilancia o del muletto arrivati due volte con pesi diversi; le modifiche della «Configurazione bilancia», con i nomi dei campi (R33), nella riga «Configurazione della bilancia modificata».
- Nel «Registro attività» anche le chiavi disattivate o riattivate all'avvio per la chiave vuota o rimessa (R2, R32), senza una persona come autore.
- Sul computer del gestionale (non nelle pagine): i dati rifiutati, comprese le righe del K54 messe da parte (R19), le altre righe del K54 saltate, i collegamenti della bilancia rifiutati, le letture della bilancia in un formato che il lettore non riconosce (un avviso al minuto al massimo).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Modalità di collegamento» (Configurazione › Configurazione bilancia) | «Server TCP (push)» | Chi apre il collegamento tra bilancia e gestionale (R15). |
| «Porta TCP», «Indirizzo IP della bilancia», «Interfaccia di ascolto» (Configurazione › Configurazione bilancia) | 9001, vuoto, 0.0.0.0 | Dove si collega la bilancia. In un'installazione vera con «Server TCP (push)» la porta non conta (R31). |
| Porta della bilancia (impostazione di installazione) | 9001 | Dove la bilancia si collega con «Server TCP (push)» (R31). |
| «Porta seriale», «Baud rate», «Parità», «Bit di dati», «Bit di stop» (Configurazione › Configurazione bilancia) | vuoto, 9600, N, 8, 1 | Collegamento con cavo seriale. |
| «Solo frame stabili (stability = ST)» (Configurazione › Configurazione bilancia) | attivo | Scarta le letture instabili o in sovraccarico. |
| Indirizzi ammessi della bilancia (impostazione di installazione) | vuoto | Vuoto = nessuna bilancia accettata in un'installazione vera (R16). |
| Chiavi di bilancia, muletto, sonde (impostazione di installazione) | vuote | Senza chiave l'apparecchio non può inviare nulla; una chiave tolta disattiva l'apparecchio al riavvio (R2). |
| Soglia di «carico tolto» della bilancia (impostazione di installazione) | 2 kg | Vedi [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md), R13. |

## Casi d'uso collegati
- [UC-CON-01 · Registrare la pesata delle olive](../conferimento/UC-CON-01-registrare-pesata.md): che cosa diventano i carichi di bilancia e muletto.
- [UC-QUA-02 · Dichiarare l'olio «estratto a freddo»](../qualita/UC-QUA-02-estratto-a-freddo.md): a che cosa servono le letture delle sonde.
- [UC-CTR-01 · La dashboard](../controllo/UC-CTR-01-dashboard.md): il riquadro «Dispositivi».
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): dove si vedono gli invii e le disattivazioni.
- [UC-ACC-03 · Lavorare senza rete](UC-ACC-03-lavorare-senza-rete.md): quando è il PC dell'ufficio a non avere rete.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Come è collegata la vostra bilancia: in rete (la bilancia chiama il gestionale, o il contrario) o con il cavo seriale? Che indirizzo ha l'indicatore? | Titolare, Pesatore | Serve per la «Configurazione bilancia» e per l'elenco degli indirizzi ammessi (R15, R16). |
| D2 | Dove scrive il K54 il suo registro, e il computer del gestionale può leggerlo? | Mulettista, Titolare | Se il registro non si trova, il muletto risulta comunque verde nella «Dashboard» (R21). |
| D3 | Vi basta vedere lo stato dei dispositivi nella «Dashboard», o volete un avviso quando la bilancia o il muletto tacciono? | Ufficio, Titolare | Oggi non parte nessun avviso (R24), e il verde non garantisce che la bilancia sia accesa (R21). |
| D4 | Avete le sonde di temperatura sulla linea? Quante linee avete? | Titolare, Molitura | Le sonde si fanno sentire solo quando misurano (R22) e una lettura va alla molitura giusta solo se sulla linea ne gira una sola (R28). |
| D5 | Chi deve poter cambiare la configurazione della bilancia e disattivare la chiave di un apparecchio: solo il superuser o anche il titolare? | Titolare | Oggi solo il superuser (R11, R12). |
| D6 | Chi controlla i dati rifiutati e le righe del K54 saltate? | Titolare, Ufficio | Oggi restano solo in file sul computer del gestionale (R19, R25): nessuno li vede dalle pagine. |

<!-- tecnico -->
## Riferimenti tecnici
- Autenticazione: `apps/backend/oilmill/device_auth.py` (`DeviceTokenAuthentication`, header `Authorization: Device <chiave>`, `issue_device_token` con minimo 24 caratteri, `key_prefix` di 8 caratteri + SHA-256 confrontato a tempo costante, `last_used_at` aggiornato al massimo una volta al minuto: `HEARTBEAT_EVERY`; `device_scope`, `device_sources`, `device_has_scope`). `permissions.device_required` per sonde e impianto, che dal commit fac4e8ad legge lo scope con `device_auth.device_has_scope`.
- Chiavi: comando `management/commands/ensure_device_tokens.py` (`DEVICES`: `scale` → sorgente `scale_device`, scope `ingest` e `scale_config`; `forklift` → `forklift.log`, `ingest`; `temperature` → scope `temperature`; `DEFERRED_DEVICES`: `plant`, mai emesso e revocato se esiste; `DEVELOPMENT_KEYS` rifiutate con `OILMILL_DEBUG` spento). Dal commit 06427de1 una variabile vuota revoca il token (`_revoke`: `is_active=False`, `key_prefix` e `key_hash` vuoti, audit `device.deactivated` con `reason: variable_empty` e attore di sistema); `_issue` riattiva solo un token revocato così (audit `device.activated`, `reason: variable_set`), non uno spento dall'admin. Variabili `OILMILL_*_DEVICE_TOKEN` in `.env.example`, `ENV_CONFIG.md`. Ogni token ha un utente di servizio `device-<nome>` con ruolo `forklift` e password inutilizzabile; escluso da `services/accounts.people()` e da `views/users._manageable_profiles`.
- Disattivazione: `DeviceTokenAdmin` in `apps/backend/oilmill/admin.py` (niente aggiunta né cancellazione; audit `device.activated` / `device.deactivated`).
- Pesate: `WeighingIngestView` (`views/weighings.py`; dal commit 9a74fd41 `permission_classes = [device_scope_or_roles(DeviceToken.SCOPE_INGEST, *INTAKE)]` in `permissions.py`, al posto di `IsAuthenticated`, `device_scope` e del controllo del ruolo nel metodo, stesso 403 «Permessi insufficienti per acquisire pesate.»; 403 per sorgenti non proprie o riservate, 400 senza `source_ref`; dal commit 4727f2c1 `_ingest_too_large` prima della validazione: 400 `too_many_records` `{field: records, max: 500}` oltre `INGEST_MAX_RECORDS=500`, 400 `raw_too_large` `{field: raw, index, max_bytes: 16384}` oltre `INGEST_MAX_RAW_BYTES`); contratto `docs/ingest-contract.md`.
- Bilancia: `apps/backend/oilmill/socket_reader_service.py` (`_fetch_remote_config` 15×4 s, `_build_config`, `SCALE_ALLOWED_IPS` e `allow_any_peer`, riconnessione ogni 5 s, `HEARTBEAT_SECONDS=300`, spool e `scale-rejected.jsonl`). Dal commit d8bd3b91: `listen_port` da `SCALE_LISTEN_PORT` (9001 in `docker-compose.prod.yml`, pubblicata su `OILMILL_SCALE_PORT`) prevale su `scale_port` in `tcp_listen`, con un warning se diversi (R31); frame non riconosciuti in `_warn_unrecognized` (`WARNING_SECONDS=60`); `BACKEND_URL` di default sulla porta 8010. Arresto (R35, commit b5680022): `STOP_SIGNALS` (SIGTERM, SIGINT) chiamano `ScaleReader.stop`, che alza solo una `StopFlag`; le connessioni si rileggono ogni `READ_TIMEOUT_SECONDS=2`, le attese guardano lo stop ogni 0,5 s, il thread di invio ha `SENDER_STOP_SECONDS=12` per finire la consegna in corso e le pesate non consegnate restano nello spool per l'avvio successivo. Configurazione: `ScaleConfigurationView` (`views/settings_dashboard.py`, GET superuser o dispositivo con `scale_config`, PATCH superuser; dal commit b6e8b53 `roles_or_device(SUPERUSER)` al posto del controllo nel metodo; dal commit 00ee933f audit `scale_config.changed` con i soli nomi dei campi cambiati, in `transaction.atomic`), modello `ScaleConfiguration`; UI `apps/web-ui/src/pages/AdminPage.jsx` (scheda `scale`, chiavi `admin.scale.*`).
- Muletto: `services/ingestion/ingestion/daemon.py` (`ForkliftTailDaemon`: `poll_seconds=2`, `batch_size=100`, al massimo `MAX_BATCH_SIZE=500` dal commit 4727f2c1; un 400 sul gruppo lo rimanda record per record in `_push`, backoff fino a 60 s, rotazione per inode o troncamento, dead letter `*.deadletter.jsonl` per i 400/422 del backend e, dal commit 9a74fd41, per una riga oltre `MAX_LINE` = 64 KiB (`line_too_long`, letta a pezzi e superata con l'offset); dal commit 6b2c1094 anche per una riga con la forma di una pesata (`sources/forklift.has_weighing_form`: `RX`, 7 cifre, `lordo,tara`) che il parser non trasforma in record (`invalid_record`, con `invalid_date_or_time`, `missing_gross_weight` o `invalid_tare_weight`; `normalize.parse_decimal` lavora in `Decimal` e rifiuta `nan` e `inf`, che prima bloccavano il demone sulla stessa riga); le altre righe illeggibili solo a log; `_read_new_lines` restituisce `[]` se il file manca; arresto (R35, commit b5680022) con `stop` e `_handle_stop_signals` su `STOP_SIGNALS`: finisce l'invio in corso e salva l'offset), `ingestion/api_client.py` (`heartbeat`).
- Stato: `DeviceHeartbeatView` (`POST /api/v1/devices/heartbeat/`), `device_status` con `DEVICE_STALE_AFTER=12 min` in `views/settings_dashboard.py`; UI `apps/web-ui/src/pages/Dashboard.jsx` (`dashboard-devices`, aggiornamento ogni 60 s, chiavi `dashboard.devices.*`; dal commit 8e6f2e0f un token con `is_active` falso ha lo `StatusBadge` `dashboard.devices.revoked`, «Revocato», `dashboard-device-revoked`; dal commit 4194b81b il nome viene da `dashboard.devices.kinds.<nome>`, e un nome che non conosce resta com'è). Etichette del registro `audit.types.scale_config_changed` e tipo nel filtro di `AuditPage.jsx` dal commit d9d398c8.
- Sonde: `ReadingIngestView` (`views/quality.py`, `POST /api/v1/quality/temperature-readings/ingest/`), `services/quality_cold.py` (`ingest`, `INGEST_MAX=500`, `parse_reading`, `batch_at`, `MIN_CELSIUS`/`MAX_CELSIUS` in `models.py`), `services/quality_common.parse_moment` (2 minuti avanti, un anno indietro; dal commit 6e8c1216 una lettura nel futuro è 400 `date_in_future`, prima `invalid_date`, che resta per le ore malformate o più vecchie di un anno). Nel repository non c'è un programma client delle sonde: solo l'endpoint.
- Impianto (WH-I): `views/plant.py` è un segnaposto con la sola sezione di policy; la chiave `plant` si crea ma nessun endpoint la usa.
- Test: `apps/backend/oilmill/tests/test_device_tokens.py` (anche `test_a_change_of_the_scale_configuration_is_audited_by_field_name`), `test_roles_devices.py`, `test_socket_reader.py`, `test_ingest_v2.py`, `test_quality_cold.py`; `services/ingestion/tests/test_daemon.py`, `test_contract_v2.py`.
- Da a7c7fd67 (#108) la scheda bilancia di `AdminPage` mostra `admin.scale.load_failed` con «Riprova» (`admin-scale-error`) e non il modulo (R36).
- Limiti del lettore (R37; c8750247, #115): `MAX_FRAME=4096` (`socket_reader_service.py:343`, la riga oltre il limite si scarta fino all'a capo e lo split lavora solo sul pezzo nuovo), `SCALE_MAX_CONNECTIONS` (4, `:331`, `:494`) e `SCALE_IDLE_TIMEOUT_SECONDS` (300 s, 0 = mai, `:334`, `:566`; righe al commit 8299aad4, dopo il commento di 3c85007b su `is_alive`), nel compose di produzione, in `.env.example` e nel chart; gli avvisi sono limitati nel tempo (`WARNING_SECONDS`).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R21 | Il segnale di vita è inviato dal thread di invio del lettore e dal ciclo del demone, indipendentemente dal collegamento con la bilancia o dall'esistenza del file del K54 (`_read_new_lines` restituisce `[]` se manca). La «Dashboard» mostra verde con bilancia staccata o registro non montato. | Inviare nel segnale lo stato del collegamento (bilancia collegata, file letto) e mostrarlo; da decidere con D2 e D3. |
| X2 | R22 | Le sonde (`temperature`) e il gateway (`plant`) non hanno segnale di vita, ma `device_status` applica a tutti la soglia di 12 minuti: una sonda è rossa tra una molitura e l'altra, il gateway (non ancora realizzato) resta «mai visto» in rosso se la sua chiave è impostata. **In parte risolta in 06427de1 il 29/12/2026**: il gateway non riceve più una chiave e una già emessa è revocata, quindi compare «disattivato» invece che rosso (R32); resta la sonda rossa tra una molitura e l'altra. | Soglia per tipo di dispositivo, o escluderli dal rosso; D4. |
| X3 | R29 | Per le pesate un riferimento ripetuto con dati diversi scrive l'evento `weighing.ingest_conflict` per l'ufficio; per le letture di temperatura il `conflict` è solo nella risposta alla sonda, senza alcuna traccia nel gestionale. | Scrivere un evento di audit anche per i conflitti delle letture. |
| X4 | R14 | Se all'avvio il backend non risponde entro ~1 minuto, il lettore usa per sempre (fino al riavvio) le variabili d'ambiente al posto della «Configurazione bilancia», senza segnalarlo nella UI. | Ritentare la lettura della configurazione in seguito, o mostrarne l'origine nella «Dashboard». |
| X5 | R20 | Il riquadro «Dispositivi» mostra il nome tecnico del token (`scale`, `forklift`, `temperature`, `plant`), non tradotto. **Risolta in 4194b81b il 30/12/2026**, come nella proposta: «Bilancia», «Muletto», «Sonde di temperatura» e «Impianto», anche in inglese; un token con un altro nome tiene il suo. | Etichette tradotte per i nomi noti. |
| X6 | R19, R25 | Righe K54 saltate, dati in dead letter e collegamenti rifiutati restano solo in file e log del server; `docs/ingest-contract.md` li dà per «stored server-side», ma nessuna pagina li mostra. **Ancora aperta il 31/12/2026**: dai commit 9a74fd41 e 6b2c1094 il dead letter del muletto contiene anche le righe troppo lunghe e quelle con la forma di una pesata ma illeggibili (R19), sempre fuori dalle pagine. | Contare e mostrare gli scarti nella «Dashboard»; D6. |
| X7 | R12 | Il salvataggio della «Configurazione bilancia» (`ScaleConfigurationView.patch` in `views/settings_dashboard.py`) non scrive nessun audit, anche se cambia da dove arrivano i pesi (modalità, porta, indirizzo della bilancia, parametri della seriale, «Solo frame stabili»). Gli indirizzi ammessi non sono in questa configurazione: sono un'impostazione di installazione (`SCALE_ALLOWED_IPS`, `socket_reader_service.py:296` al commit 8299aad4). **Risolta in 00ee933f il 29/12/2026**, come nella proposta: `scale_config.changed` con i nomi dei campi (R33). | Audit `scale_config.changed` con i nomi dei campi, come `settings.changed`. |
| X8 | — | `plant.read` e `plant.devices` sono dichiarate in `permissions.py` e `capabilities.js`, ma `views/plant.py` monta solo `admin-policy/plant/`: nessun endpoint di dispositivi, tag o campioni dell'impianto. La chiave `plant` si crea (R2) senza che nulla la usi. **Risolta in 06427de1 il 29/12/2026**, come nella proposta: `plant` è tra i `DEFERRED_DEVICES`, la chiave non si crea e una creata prima è revocata (R32). Un token `plant` revocato resta nell'elenco della «Dashboard» come «disattivato»; su un'installazione nuova non compare. Dal commit 8e6f2e0f la «Dashboard» scrive «Revocato». | Lasciare il segnaposto finché non parte WH-I, ma non creare la chiave `plant` e non mostrarla nella «Dashboard» (X2). |
| X9 | R10, R11 | Attivare o disattivare una chiave si fa solo dal pannello tecnico (`DeviceTokenAdmin` in `admin.py`, con audit `device.activated`/`device.deactivated`): nessuna pagina del gestionale lo offre, e il pannello tecnico è pensato per l'installatore. | Un'azione «Disattiva/Riattiva» nel riquadro «Dispositivi» per il superuser, con lo stesso audit. |
| X10 | R33 | Trovata nell'aggiornamento del 29/12/2026. L'evento `scale_config.changed` (00ee933f) non ha un'etichetta in `locales/it/audit.json` né un posto nell'elenco dei tipi di `AuditPage.jsx`: il «Registro attività» mostra «scale_config.changed» (`eventTypeLabel`, `AuditPage.jsx:118`) e il filtro per tipo non lo offre. Lo stesso per `settings.weighing_changed` ([UC-ACC-04](UC-ACC-04-dati-frantoio.md) X2) e `customer.merged` ([UC-CLI-02](../clienti/UC-CLI-02-unire-clienti.md) X5). **Risolta in d9d398c8 il 29/12/2026**, come nella proposta: «Configurazione della bilancia modificata», «Impostazioni delle pesate modificate» e «Clienti doppi uniti», e i tre tipi nel filtro (R33). | Etichette `audit.types.*` per i tre eventi e tipi nell'elenco del filtro. |

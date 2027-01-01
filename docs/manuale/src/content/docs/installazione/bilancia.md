---
title: Bilancia
description: Collegare l'indicatore della bilancia al lettore socket-reader via TCP o seriale, verificare le pesate e gestire lo spool.
sidebar:
  order: 6
---
<!-- uc: UC-ACC-05 -->


Il servizio `socket-reader` (profilo `scale`) legge i frame dell'indicatore della bilancia
(famiglia EGT/Extrim) e trasforma ogni carico in una [pesata](/manuale/riferimento/glossario/).
Gira con l'immagine del backend e invia le pesate all'API con la chiave della bilancia
(`Authorization: Device <chiave>`). Il contratto è in `docs/ingest-contract.md`.

## Prerequisiti

- Nel `.env`, `OILMILL_SCALE_DEVICE_TOKEN` con una chiave di almeno 24 caratteri
  ([Configurazione](/manuale/installazione/configurazione/#dispositivi)).
- L'indicatore con un IP fisso (modalità TCP) o il cavo seriale collegato al server.
- Un account **Superuser** per la pagina **Configurazione bilancia**.

## Scegliere la modalità di collegamento

| Modalità (in **Modalità di collegamento**) | Chi si collega | Cosa configurare sull'indicatore | Campi da compilare |
|---|---|---|---|
| **Server TCP (push)** | L'indicatore apre la connessione verso il server. È la modalità più comune. | IP del server e porta `OILMILL_SCALE_PORT` (valore predefinito 9001) | **Interfaccia di ascolto**: lascia `0.0.0.0` (tutte) |
| **Client TCP (pull)** | Il server si collega all'indicatore. | Che accetti connessioni in entrata sulla sua porta | **Indirizzo IP della bilancia**, **Porta TCP** (quella dell'indicatore) |
| **Porta seriale (RS-232)** | Cavo seriale o adattatore USB-seriale sul server. | Velocità e formato della linea | **Porta seriale**, **Baud rate**, **Parità**, **Bit di dati**, **Bit di stop** |

Il lettore riconosce il formato dalla lunghezza della riga: RALL (83 caratteri: lordo, tara,
stabilità, alibi), PID (48: lordo e tara), READ (17: peso e stabilità).

## Configurare il lettore

1. Nel `.env` imposta:
   ```sh
   COMPOSE_PROFILES=scale                 # scale,forklift se c'è anche il muletto
   OILMILL_SCALE_DEVICE_TOKEN=<chiave generata>
   # solo in modalità server TCP: la porta del server e l'IP dell'indicatore
   OILMILL_SCALE_PORT=9001
   OILMILL_SCALE_ALLOWED_IPS=192.168.1.50
   ```
2. Avvia il lettore:
   ```sh
   docker compose up -d
   ```
   Il backend registra la chiave e il lettore parte quando il backend è sano.
3. Entra come Superuser. Dal menu, in **Sistema**, apri **Configurazione** e scegli la scheda **Configurazione bilancia**.
4. Scegli la **Modalità di collegamento** e compila i campi della tabella sopra.
5. Lascia attivo **Solo frame stabili (stability = ST)**: scarta le letture instabili o in sovraccarico.
6. Premi **Salva configurazione bilancia**.
7. Riavvia il lettore, che legge la configurazione solo all'avvio:
   ```sh
   docker compose restart socket-reader
   ```

<!-- screenshot: admin-bilancia | /administration | superuser | Scheda Configurazione bilancia con la modalità server TCP -->

![Scheda Configurazione bilancia con la modalità server TCP](../../../assets/screenshot/admin-bilancia.png)

:::caution
In modalità server TCP l'indicatore si collega alla porta `OILMILL_SCALE_PORT` del server,
qualunque sia la **Porta TCP** della pagina: nel container il lettore ascolta sempre sulla 9001,
che il compose pubblica su `OILMILL_SCALE_PORT`. Se la **Porta TCP** della pagina è diversa da
9001, all'avvio il log lo segnala con `Listening on port 9001 (SCALE_LISTEN_PORT), not on the
settings page's ...`. In modalità client TCP vale invece la **Porta TCP** della pagina, che è la
porta dell'indicatore.
:::

`OILMILL_SCALE_ALLOWED_IPS` accetta più IP separati da virgole, oppure `*` per qualsiasi host.
Vuota, il lettore rifiuta ogni connessione: la porta è pubblicata e chiunque sulla rete potrebbe
inviare pesi come se fosse la bilancia.

In modalità client TCP compila sempre **Indirizzo IP della bilancia**: se resta vuoto il lettore
scrive `scale_host not configured for tcp_connect mode` e si ferma, e Docker lo riavvia in
continuazione.

## Collegamento seriale

Il container deve vedere il dispositivo seriale dell'host, e il suo utente (uid 1000) deve
poterlo aprire. Il compose ha solo un commento con le due righe che servono, `devices` e
`group_add`. Mettile in un file di override tuo, così `git pull` non entra in conflitto con
`docker-compose.prod.yml`:

1. Leggi sull'host il numero del gruppo del dispositivo:
   ```sh
   stat -c %g /dev/ttyUSB0      # di solito 20, il gruppo dialout
   ```
2. Crea `compose.override.yml` nella radice del repository, con il numero letto:
   ```yaml
   services:
     socket-reader:
       devices: ["/dev/ttyUSB0:/dev/ttyUSB0"]
       group_add: ["20"]
   ```
3. Aggiungi il file in fondo a `COMPOSE_FILE` nel `.env`: compose non lo legge da solo quando
   `COMPOSE_FILE` è impostata.
   ```sh
   COMPOSE_FILE=docker-compose.prod.yml:infra/https/compose.yml:compose.override.yml
   ```
4. Nella pagina **Configurazione bilancia** scegli **Porta seriale (RS-232)**, scrivi in
   **Porta seriale** il percorso visto dal container (`/dev/ttyUSB0`) e premi
   **Salva configurazione bilancia**.
5. Applica con `docker compose up -d`: il lettore viene ricreato con il dispositivo e legge la
   configurazione nuova all'avvio.

## Verificare

1. Segui il log del lettore:
   ```sh
   docker compose logs -f socket-reader
   ```
   All'avvio, in modalità server TCP, compaiono `[config] Fetched scale config from backend`,
   `Mode: listen on 0.0.0.0:9001` e `Listening on 0.0.0.0:9001`.
2. Accendi o collega l'indicatore: compare `Scale connected from ('192.168.1.50', ...)`.
3. Metti un carico sulla piattaforma e aspetta che sia fermo: compare
   `Ingest OK — created=1 duplicates=0 conflicts=0`.
4. Dal menu, in **Lavorazione**, apri **Pesate**: la pesata è nell'elenco, da assegnare a un cliente.
5. Lascia il carico sulla piattaforma: non devono nascere altre pesate. Toglilo, rimettilo: nasce
   una seconda pesata.
6. Nella **Dashboard**, riquadro **Dispositivi**, la riga **Bilancia** dice "ultimo contatto N min fa", con
   pochi minuti.

## Come funziona la cattura

- **Una pesata per carico.** Il lettore prende il primo peso stabile sopra la banda di zero
  (2 kg) e si riarma solo dopo un peso sotto la banda, cioè con la piattaforma vuota. La banda si
  cambia con `OILMILL_SCALE_ZERO_BAND_KG` nel `.env` (in kg, valore predefinito `2.0`); all'avvio il log la
  mostra in `zero_band=...kg`.
- **Frame non riconosciuti.** Se l'indicatore manda un formato diverso da RALL, READ o PID, nessuna
  pesata viene registrata e il log scrive `Unrecognized frame`, al massimo una volta al minuto, con
  il numero di frame scartati da allora.
- **Riferimento.** Ogni pesata riceve `scale:<numero bilancia>:<ora della cattura>`, fissato alla
  cattura: un reinvio della stessa pesata viene riconosciuto come doppione.
- **Tara.** Se il frame porta una tara maggiore di zero, il backend la usa; altrimenti calcola la
  tara delle cassette secondo le impostazioni delle pesate.
- **Battito.** Ogni 5 minuti il lettore avvisa il backend che è vivo, anche senza pesate. Senza
  segnali per più di 12 minuti la **Dashboard** mostra la bilancia ferma ("ultimo contatto N min fa" oltre i 12 minuti).

## Limiti delle connessioni

Il lettore limita le connessioni e quello che tiene in memoria, così un altro host della rete non
può bloccarlo:

- **Righe troppo lunghe.** Una riga di più di 4096 caratteri non è un frame della bilancia: il
  lettore la scarta fino alla fine riga e scrive `Line over 4096 characters dropped`, senza il
  contenuto, al massimo una volta al minuto. In seriale di solito vuol dire velocità o formato
  della linea sbagliati.
- **Connessioni aperte insieme.** In modalità server TCP sono al massimo
  `OILMILL_SCALE_MAX_CONNECTIONS` (valore predefinito `4`). Le altre vengono chiuse subito e il log
  scrive `Connection from <ip> closed: 4 already open`, al massimo una volta al minuto. L'indicatore
  ne tiene aperta una sola.
- **Connessioni mute.** Una connessione che non manda dati per `OILMILL_SCALE_IDLE_TIMEOUT_SECONDS`
  secondi (valore predefinito `300`) viene chiusa, con `No data for 300 s` nel log. In modalità
  client TCP il lettore si ricollega dopo 5 secondi. Un indicatore acceso trasmette di continuo e
  non arriva mai al limite. Se il tuo trasmette solo su richiesta, per esempio alla pressione di un
  tasto, o non si ricollega da solo, metti `0` nel `.env`: la connessione resta aperta.

Dopo una modifica applica con `docker compose up -d`.

## Spool e pesate rifiutate

Ogni peso catturato viene scritto prima su disco, nel volume `scale_spool` (`/var/lib/oilmill` nel
container), poi inviato. Così un riavvio del backend, un'interruzione della rete o una chiave
sbagliata non fanno perdere pesate.

| File | Contenuto |
|---|---|
| `scale-spool.jsonl` | Pesate catturate e non ancora confermate dal backend. Si svuota da solo. |
| `scale-spool.jsonl.corrupt` | Righe illeggibili (per esempio dopo un'interruzione di corrente), messe da parte per non bloccare le altre. |
| `scale-rejected.jsonl` | Pesate rifiutate dal backend come errate (risposta 400 o 422), con il motivo. |

L'invio riparte dopo ogni nuova pesata e ogni 30 secondi, in ordine, a blocchi di 50. Le risposte
401, 403, 404, 5xx e i timeout lasciano le pesate nello spool: sono problemi di configurazione o
di disponibilità, non di dati.

Per controllare:

```sh
# pesate in attesa
docker compose exec socket-reader wc -l /var/lib/oilmill/scale-spool.jsonl
# pesate rifiutate
docker compose exec socket-reader cat /var/lib/oilmill/scale-rejected.jsonl
```

Le pesate rifiutate non vengono reinviate. Passa il file all'ufficio, che le registra come pesate
manuali se servono.

## Tornare indietro

- **Fermare il lettore:**
  ```sh
  docker compose stop socket-reader
  ```
  Le pesate nello spool restano nel volume e partono al prossimo avvio.
- **Togliere la bilancia:**
  1. Ferma ed elimina il container, finché il profilo è ancora attivo:
     ```sh
     docker compose rm -sf socket-reader
     ```
  2. Nel `.env` togli `scale` da `COMPOSE_PROFILES` e svuota `OILMILL_SCALE_DEVICE_TOKEN`.
  3. Applica con `docker compose up -d`: il backend riparte e revoca la chiave, e nel riquadro
     **Dispositivi** della **Dashboard** la **Bilancia** risulta **Revocato**
     ([Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo)).
- **Tornare alla configurazione precedente:** rimetti i valori nella scheda **Configurazione bilancia** e riavvia `socket-reader`.

Se la bilancia non pesa, segui [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#la-bilancia-non-pesa).
Come l'ufficio usa le pesate è in [Pesate](/manuale/funzioni/conferimento/pesate/).

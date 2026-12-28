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
| **Server TCP (push)** | L'indicatore apre la connessione verso il server. È la modalità più comune. | IP del server e porta (default 9001) | **Interfaccia di ascolto** (`0.0.0.0` = tutte), **Porta TCP** |
| **Client TCP (pull)** | Il server si collega all'indicatore. | Che accetti connessioni in entrata sulla sua porta | **Indirizzo IP della bilancia**, **Porta TCP** (quella dell'indicatore) |
| **Porta seriale (RS-232)** | Cavo seriale o adattatore USB-seriale sul server. | Velocità e formato della linea | **Porta seriale**, **Baud rate**, **Parità**, **Bit di dati**, **Bit di stop** |

Il lettore riconosce il formato dalla lunghezza della riga: RALL (83 caratteri: lordo, tara,
stabilità, alibi), PID (48: lordo e tara), READ (17: peso e stabilità).

## Configurare il lettore

1. Nel `.env` imposta:
   ```sh
   OILMILL_SCALE_DEVICE_TOKEN=<chiave generata>
   OILMILL_SCALE_PORT=9001
   # solo in modalità server TCP: l'IP dell'indicatore
   OILMILL_SCALE_ALLOWED_IPS=192.168.1.50
   ```
2. Avvia il lettore:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale up -d
   ```
3. Entra come Superuser. Dal menu, in **Sistema**, apri **Configurazione** e scegli la scheda **Configurazione bilancia**.
4. Scegli la **Modalità di collegamento** e compila i campi della tabella sopra.
5. Lascia attivo **Solo frame stabili (stability = ST)**: scarta le letture instabili o in sovraccarico.
6. Premi **Salva configurazione bilancia**.
7. Riavvia il lettore, che legge la configurazione solo all'avvio:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale restart socket-reader
   ```

<!-- screenshot: admin-bilancia | /administration | superuser | Scheda Configurazione bilancia con la modalità server TCP -->

:::caution
In modalità server TCP il lettore ascolta sulla **Porta TCP** della pagina, mentre il compose
pubblica `OILMILL_SCALE_PORT` sull'host e nel container. I due valori devono coincidere: se li
cambi, cambiali entrambi.
:::

`OILMILL_SCALE_ALLOWED_IPS` accetta più IP separati da virgole, oppure `*` per qualsiasi host.
Vuota, il lettore rifiuta ogni connessione: la porta è pubblicata e chiunque sulla rete potrebbe
inviare pesi come se fosse la bilancia.

In modalità client TCP compila sempre **Indirizzo IP della bilancia**: se resta vuoto il lettore
prova a collegarsi a `0.0.0.0`, il valore di `SCALE_HOST` nel compose, e il log mostra
"Connection failed".

## Collegamento seriale

Il container deve vedere il dispositivo seriale dell'host, e il suo utente (`app`, uid 1000) deve
poterlo aprire. Il compose ha solo un commento per questo: aggiungi al servizio `socket-reader` di
`docker-compose.prod.yml` le righe

```yaml
    devices: ["/dev/ttyUSB0:/dev/ttyUSB0"]
    group_add: ["<GID del dispositivo>"]
```

Il GID si legge sull'host con `stat -c %g /dev/ttyUSB0`. Nella pagina **Configurazione bilancia**
scrivi in **Porta seriale** il percorso visto dal container (`/dev/ttyUSB0`).

<!-- DA VERIFICARE: la riga group_add (permessi del dispositivo per l'utente non root dell'immagine) non è nel compose e non è stata provata con una bilancia seriale vera. -->

È una modifica locale di un file del repository: tienine conto negli
[aggiornamenti](/manuale/installazione/aggiornamenti/), perché `git pull` può entrare in conflitto
con essa.

## Verificare

1. Segui il log del lettore:
   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env --profile scale logs -f socket-reader
   ```
   All'avvio, in modalità server TCP, compaiono `[config] Fetched scale config from backend`,
   `Mode: listen on 0.0.0.0:9001` e `Listening on 0.0.0.0:9001`.
2. Accendi o collega l'indicatore: compare `Scale connected from ('192.168.1.50', ...)`.
3. Metti un carico sulla piattaforma e aspetta che sia fermo: compare
   `Ingest OK — created=1 duplicates=0 conflicts=0`.
4. Dal menu, in **Lavorazione**, apri **Pesate**: la pesata è nell'elenco, da assegnare a un cliente.
5. Lascia il carico sulla piattaforma: non devono nascere altre pesate. Toglilo, rimettilo: nasce
   una seconda pesata.
6. Nella **Dashboard**, riquadro **Dispositivi**, la bilancia risulta vista da pochi minuti.

## Come funziona la cattura

- **Una pesata per carico.** Il lettore prende il primo peso stabile sopra la banda di zero
  (2 kg) e si riarma solo dopo un peso sotto la banda, cioè con la piattaforma vuota. La banda si
  cambia solo con la variabile `SCALE_ZERO_BAND_KG`, che il compose non espone.
- **Riferimento.** Ogni pesata riceve `scale:<numero bilancia>:<ora della cattura>`, fissato alla
  cattura: un reinvio della stessa pesata viene riconosciuto come doppione.
- **Tara.** Se il frame porta una tara maggiore di zero, il backend la usa; altrimenti calcola la
  tara delle cassette secondo le impostazioni delle pesate.
- **Battito.** Ogni 5 minuti il lettore avvisa il backend che è vivo, anche senza pesate. Senza
  segnali per più di 12 minuti la **Dashboard** mostra la bilancia ferma ("visto N min fa" oltre i 12 minuti).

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
docker compose -f docker-compose.prod.yml --env-file .env --profile scale exec socket-reader wc -l /var/lib/oilmill/scale-spool.jsonl
# pesate rifiutate
docker compose -f docker-compose.prod.yml --env-file .env --profile scale exec socket-reader cat /var/lib/oilmill/scale-rejected.jsonl
```

Le pesate rifiutate non vengono reinviate. Passa il file all'ufficio, che le registra come pesate
manuali se servono.

## Tornare indietro

- **Fermare il lettore:**
  ```sh
  docker compose -f docker-compose.prod.yml --env-file .env --profile scale stop socket-reader
  ```
  Le pesate nello spool restano nel volume e partono al prossimo avvio.
- **Togliere la bilancia:** ferma il lettore, smetti di usare `--profile scale` e revoca la chiave
  dall'admin di Django ([Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo)).
- **Tornare alla configurazione precedente:** rimetti i valori nella scheda **Configurazione bilancia** e riavvia `socket-reader`.

Se la bilancia non pesa, segui [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#la-bilancia-non-pesa).
Come l'ufficio usa le pesate è in [Pesate](/manuale/funzioni/conferimento/pesate/).

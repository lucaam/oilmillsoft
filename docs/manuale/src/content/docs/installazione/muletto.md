---
title: Muletto
description: Il daemon che segue il log del muletto Extrim K54 e ne invia le pesate al backend.
sidebar:
  order: 7
---
<!-- uc: UC-ACC-05 -->


Il servizio `forklift-daemon` (profilo `forklift`, immagine `oilmill-ingestion:prod`, codice in
`services/ingestion`) segue il file di log del muletto Extrim K54 e invia ogni evento come
[pesata](/manuale/riferimento/glossario/), con la chiave del muletto
(`Authorization: Device <chiave>`).

:::caution
Il campo che il log del K54 chiama "netto" è il **lordo**. Il daemon lo invia come lordo, insieme
alla tara misurata dal muletto (0 = nessuna tara); il netto lo calcola il backend.
:::

## Prerequisiti

- Nel `.env`, `OILMILL_FORKLIFT_DEVICE_TOKEN` con una chiave di almeno 24 caratteri.
- Il file di log del K54, con il nome `extrim.log`, in una cartella del server.

## Portare il log sul server

Il repository non dice come il software del ricevitore del K54 scrive il log. Il daemon legge solo
un file locale del server, quindi scegli una di queste due strade.

- **Cartella condivisa sul server (consigliata).** Condividi in SMB (Samba) la cartella di
  `OILMILL_FORKLIFT_LOG_DIR` e fai scrivere `extrim.log` dal software del ricevitore direttamente
  lì. Il file resta sul disco del server e cresce in coda: il daemon controlla il file ogni 2 secondi e
  legge le righe nuove. Nella condivisione imposta i permessi dei file nuovi a `644` (in Samba
  `create mask = 0644`), così l'utente del daemon li legge.
- **Copia pianificata.** Se il software scrive solo sul PC del ricevitore, copia `extrim.log` nella
  cartella del server a intervalli regolari, per esempio ogni minuto. Le pesate arrivano con il
  ritardo della copia. Una copia che crea un file nuovo, o che svuota il file e lo riscrive, è
  vista dal daemon come una rotazione: rilegge il file dall'inizio e reinvia tutte le righe, e il
  backend scarta come doppioni quelle già ricevute. Non crea pesate doppie, ma a ogni copia il
  daemon rimanda l'intero file.

Se invece monti sul server una cartella del PC del ricevitore (CIFS), usa l'opzione di mount
`serverino`: con `noserverino`, o con un PC che non fornisce i numeri di inode, il numero del file
può cambiare da solo e il daemon rileggerebbe il log dall'inizio.

<!-- PROVVISORIO: da verificare con un log reale prima della campagna. Il repository non contiene un log vero del K54 (il formato è verificato solo con le righe dei test) e non descrive il software del ricevitore: confermare quale delle due strade permette e che le righe abbiano il formato sotto. -->

## Configurare il daemon

1. Nel `.env`:
   ```sh
   COMPOSE_PROFILES=forklift              # scale,forklift se c'è anche la bilancia
   OILMILL_FORKLIFT_DEVICE_TOKEN=<chiave generata>
   OILMILL_FORKLIFT_LOG_DIR=/srv/k54
   ```
   `OILMILL_FORKLIFT_LOG_DIR` è la cartella dell'host che contiene `extrim.log`. Un percorso
   relativo (il valore predefinito è `./data/forklift`) parte dalla radice del repository: usa un percorso
   assoluto.
2. Avvia il daemon:
   ```sh
   docker compose up -d
   ```
   Il daemon parte quando il backend è sano.

La cartella è montata in sola lettura in `/data/forklift`: il daemon non modifica mai il log. Il
daemon gira come utente con uid 1000: `extrim.log` deve essere leggibile da quell'utente, e la
cartella attraversabile (per esempio permessi `644` sul file e `755` sulla cartella).

### Volume di stato di una versione precedente

Fino al commit `31f2f29` il daemon girava come root. Un volume `forklift_state` creato allora
contiene la cartella `/data/state` e `forklift_offset.json` di root, e Docker non cambia i
permessi di un volume che esiste già: il daemon nuovo (uid 1000) non riesce a salvare la posizione.
Nel log compare `delivery failed (PermissionError: ...)`, e il daemon rimanda le stesse righe a ogni
tentativo (il backend le scarta come doppioni).

Dopo il primo aggiornamento di un'installazione che aveva già il muletto, cerca i file che non
sono dell'utente del daemon:

```sh
docker compose run --rm --no-deps forklift-daemon find /data/state ! -user 1000
```

Se il comando stampa qualche percorso, correggi il proprietario una volta:

```sh
docker compose stop forklift-daemon
docker compose run --rm --no-deps --user root --cap-add CHOWN forklift-daemon chown -R 1000:1000 /data/state
docker compose up -d
```

Ripeti il controllo: ora non stampa nulla, e nel log del daemon non compare più
`PermissionError`. La correzione non tocca la posizione salvata: il daemon riparte da lì.

## Formato delle righe

Il daemon considera solo le righe che contengono `RX` e che terminano con un a capo: una riga
ancora in scrittura viene letta al giro successivo. Esempio, preso dai test:

```text
11/11/2026 09:15:02 01 RX0000001412.5,22.0 12345
```

| Parte | Significato |
|---|---|
| `11/11/2026 09:15:02` | data (gg/mm/aaaa) e ora della pesata |
| `RX0000001412.5,22.0` | dopo i primi 9 caratteri, lordo (`412.5`, il campo "netto" del K54) e tara (`22.0`) in kg |
| `12345` | codice del cliente, se presente |

- Un codice cliente sconosciuto, o mancante, non crea clienti: la pesata arriva da assegnare e
  l'ufficio la assegna dalla pagina **Pesate**.
- Una riga illeggibile viene saltata e il log del daemon lo scrive (`skip line at ...`).

## Verificare

1. Segui il log:
   ```sh
   docker compose logs -f forklift-daemon
   ```
   All'avvio compare `[ingestion-daemon] start log=/data/forklift/extrim.log offset=0`.
2. Fai una pesata con il muletto: compare `[ingestion-daemon] pushed batch created=1 ignored=0`.
3. Dal menu, in **Lavorazione**, apri **Pesate**: la pesata è nell'elenco, con il cliente se il codice è noto.
4. Nella **Dashboard**, riquadro **Dispositivi**, la riga **Muletto** dice "ultimo contatto N min fa", con pochi minuti. Il
   daemon invia un segnale ogni 5 minuti; dopo 12 minuti senza segnali la **Dashboard** mostra il muletto fermo.

## Posizione nel log, rotazione e interruzioni

- **Posizione.** Il daemon salva la posizione raggiunta in `/data/state/forklift_offset.json`
  (volume `forklift_state`) solo dopo che il backend ha confermato le righe. Dopo un arresto
  riparte da lì.
- **Rotazione.** Se il file viene sostituito (nuovo inode) o accorciato, il daemon riparte
  dall'inizio del file.
- **Doppioni.** Il riferimento di ogni pesata (`k54:` più un hash di ora, lordo, tara e codice
  cliente) dipende solo dal contenuto: rileggere le stesse righe non crea pesate doppie, il
  backend le riconosce come doppioni.
- **Backend irraggiungibile.** Il daemon non si ferma: riprova con attese crescenti fino a 60
  secondi.
- **Righe rifiutate.** Se il backend rifiuta un blocco come errato (400 o 422), il daemon reinvia
  le righe una per una e mette quelle rifiutate in `/data/state/forklift_offset.deadletter.jsonl`,
  senza bloccare le altre. Ogni riga del file ha il motivo, per esempio `HTTP 400: …` con il
  messaggio del backend.
- **Limiti di un blocco.** Il backend accetta al massimo 500 pesate per richiesta
  (`too_many_records`) e 16 KB di dati grezzi per pesata (`raw_too_large`, «I dati grezzi di una
  pesata superano 16 KB.»). Il daemon manda blocchi di 100 righe (`INGEST_BATCH_SIZE`), mai più di
  500 anche con un valore più alto. Una riga del log oltre i 16 KB finisce tra le righe rifiutate.
  Una riga oltre i 64 KB, segno di un log rovinato, il daemon non la manda nemmeno: la mette tra
  le righe rifiutate con il motivo `line_too_long` e prosegue con la successiva.

Per controllare:

```sh
docker compose exec forklift-daemon cat /data/state/forklift_offset.json
docker compose exec forklift-daemon cat /data/state/forklift_offset.deadletter.jsonl
```

## Rileggere il log dall'inizio

Serve dopo un [ripristino](/manuale/installazione/backup-e-ripristino/), per recuperare le pesate
che il backend aveva ricevuto dopo il backup. I doppioni vengono riconosciuti. Si recupera solo
quello che è ancora nel file `extrim.log` attuale: le righe di un file già ruotato non tornano.

```sh
docker compose stop forklift-daemon
docker compose run --rm --no-deps forklift-daemon rm -f /data/state/forklift_offset.json
docker compose up -d
```

## Tornare indietro

- **Fermare il daemon:** `docker compose stop forklift-daemon`. Le righe nuove del log restano lì
  e vengono inviate al riavvio.
- **Togliere il muletto:**
  1. Ferma ed elimina il container, finché il profilo è ancora attivo:
     `docker compose rm -sf forklift-daemon`.
  2. Nel `.env` togli `forklift` da `COMPOSE_PROFILES` e svuota `OILMILL_FORKLIFT_DEVICE_TOKEN`.
  3. Applica con `docker compose up -d`: il backend riparte e revoca la chiave, e nel riquadro
     **Dispositivi** della **Dashboard** il **Muletto** risulta **Revocato**
     ([Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo)).

Le pesate con lo stesso evento registrate due volte (per esempio dopo l'import di un backup del
K54 sopra uno storico vecchio) si trovano con `weighing_duplicates`
([Esercizio](/manuale/installazione/esercizio/#pesate-doppie)).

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

<!-- DA VERIFICARE: come il log del K54 arriva sul server (condivisione di rete, copia, software del ricevitore). Il repository non lo descrive, e non contiene un log vero del dispositivo: il formato è verificato solo con le righe dei test. Confrontarlo con un log reale prima della campagna. -->

## Configurare il daemon

1. Nel `.env`:
   ```sh
   COMPOSE_PROFILES=forklift              # scale,forklift se c'è anche la bilancia
   OILMILL_FORKLIFT_DEVICE_TOKEN=<chiave generata>
   OILMILL_FORKLIFT_LOG_DIR=/srv/k54
   ```
   `OILMILL_FORKLIFT_LOG_DIR` è la cartella dell'host che contiene `extrim.log`. Un percorso
   relativo (il default è `./data/forklift`) parte dalla radice del repository: usa un percorso
   assoluto.
2. Avvia il daemon:
   ```sh
   docker compose up -d
   ```
   Il daemon parte quando il backend è sano.

La cartella è montata in sola lettura in `/data/forklift`: il daemon non modifica mai il log. Il
daemon gira come utente con uid 1000: `extrim.log` deve essere leggibile da quell'utente, e la
cartella attraversabile (per esempio permessi `644` sul file e `755` sulla cartella).

<!-- DA VERIFICARE: un volume forklift_state creato da una versione in cui il daemon girava come root (prima del commit 31f2f29) contiene forklift_offset.json di root; l'immagine nuova (uid 1000, services/ingestion/Dockerfile) potrebbe non riuscire a riscriverlo. Non provato. -->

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
4. Nella **Dashboard**, riquadro **Dispositivi**, il muletto risulta visto da pochi minuti. Il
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
  senza bloccare le altre.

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
     **Dispositivi** della **Dashboard** il dispositivo `forklift` risulta **disattivato**
     ([Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo)).

Le pesate con lo stesso evento registrate due volte (per esempio dopo l'import di un backup del
K54 sopra uno storico vecchio) si trovano con `weighing_duplicates`
([Esercizio](/manuale/installazione/esercizio/#pesate-doppie)).

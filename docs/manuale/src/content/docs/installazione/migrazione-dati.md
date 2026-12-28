---
title: Migrazione dei dati
description: Importare i clienti dal gestionale Access precedente con services/ingestion e scripts/migrate_customers.py.
sidebar:
  order: 10
---
<!-- uc: UC-CLI-03 -->


I clienti del gestionale precedente (un database Access `.accdb`) si importano una volta sola,
prima di aprire la campagna, in due passi:

1. `services/ingestion` legge la tabella clienti del file `.accdb` e la scrive in `customers.jsonl`;
2. `scripts/migrate_customers.py` legge `customers.jsonl`, pulisce e controlla i dati e crea i
   clienti con l'API, entrando con un account del personale d'ufficio.

Si importano solo i clienti. Lo storico delle pesate del vecchio gestionale non ha uno strumento
di import: `services/ingestion` sa leggere anche i file Excel, CSV e i backup del K54, ma scrive
solo file JSONL, che nessuno script invia al backend.

## Prerequisiti

- Un computer con Python 3.11 o successivo, anche il server stesso.
- `mdb-tools`, che fornisce il comando `mdb-export` (su Debian e Ubuntu il pacchetto si chiama
  `mdbtools`). Senza `mdb-export` il programma usa il driver ODBC `MDBTools` con il pacchetto
  Python `pyodbc`, da installare a parte (`pip install pyodbc`): anche questa strada legge tutte
  le colonne della tabella.
- Una copia del file `.accdb`.
- Un account con ruolo **Ufficio**, **Amministratore** o **Superuser** e una password locale (un
  account solo SSO non va bene).
- Dal computer, l'accesso a `https://<server>/api/v1` (in HTTP semplice `http://<server>/api/v1`),
  attraverso il fronte web: la porta 8010 non è pubblicata.
- Un backup appena fatto ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)): è
  il modo per tornare indietro.

:::caution
`customers.jsonl`, `errors.json`, `warnings.json` e `issues.jsonl` contengono nomi, codici
fiscali, partite IVA, telefoni e indirizzi dei clienti. Lavora su un computer protetto e
cancellali a import finito.
:::

## 1. Esportare la tabella clienti da Access

```sh
cd /opt/oilmillsoft/services/ingestion
python3 -m venv .venv
. .venv/bin/activate
pip install .
python -m ingestion.main once --accdb /percorso/Oleificio.accdb --out-dir ./data/ingestion
```

- La tabella letta per default è `TB1`; se nel tuo file ha un altro nome aggiungi `--accdb-table <nome>`.
- All'avvio il comando stampa `[ingestion-once] accdb support: ready: mdb-export available`. Con
  `partial: mdb-export missing, fallback pyodbc required` manca `mdb-export` e il programma usa
  `pyodbc`. Se in `issues.jsonl` compare `pyodbc_not_installed`, installa `mdb-export` oppure
  `pyodbc` e ripeti. Con `pyodbc` il nome passato a `--accdb-table` può contenere solo lettere,
  cifre e `_` (altrimenti `invalid_table_name`).
- Alla fine stampa `done: customers=<n> ...`. Il risultato è in `./data/ingestion/customers.jsonl`;
  i problemi di lettura (per esempio `mdb_export_failed` o `missing_customer_code`) sono in
  `issues.jsonl`.

Della tabella `TB1` contano le colonne `CODICE` (diventa il numero cliente), `COGNOME` (il nome
completo), `RESIDENZA`, `CITTA`, `SIGLA`, `CODFISCALE`, `PARTITAIVA`, `TELEFONO`, `CELLULARE`,
`DATANASCITA`, `COMUNE`, `STATO`, `SOCIO`, `CONFERITORE`, `BADGE`, `TIPOLOGIA` e `FLAG`.

## 2. Prova a vuoto

```sh
pip install requests
cd /opt/oilmillsoft
python3 scripts/migrate_customers.py services/ingestion/data/ingestion/customers.jsonl --dry-run
```

La prova non si collega al server. Stampa i clienti come verrebbero creati, con codice fiscale,
partita IVA e telefoni mascherati (restano gli ultimi due caratteri), e scrive `errors.json` e
`warnings.json` nella cartella corrente. Leggi i due file prima di proseguire.

## 3. Import

```sh
python3 scripts/migrate_customers.py services/ingestion/data/ingestion/customers.jsonl \
  --backend-url https://frantoio.example.it/api/v1 --username <utente>
```

Con HTTPS in modalità `internal`, il computer che lancia lo script deve fidarsi della CA locale:
aggiungi davanti al comando `REQUESTS_CA_BUNDLE=/percorso/oilmill-ca.crt`, il certificato radice
scaricato come in [HTTPS](/manuale/installazione/https/#modalità-internal-ca-locale).

La password viene chiesta al prompt. Non scriverla nella riga di comando: resterebbe nella
cronologia della shell. `OILMILL_MIGRATE_PASSWORD` serve solo per un'esecuzione non presidiata,
impostata da un file d'ambiente leggibile solo dall'utente che lancia lo script.

Lo script stampa `[OK] <numero cliente>` per ogni cliente creato e alla fine
`Migrazione completata. Creati: <n>, Errori: <n>, Warnings: <n>`.

## Cosa controlla lo script

- **Nome.** Il campo `COGNOME` («Cognome Nome») viene girato in «Nome Cognome» e poi diviso
  dall'ultima parola: l'ultima parola diventa il cognome, la prima il nome, quelle in mezzo il
  secondo nome. Cognomi doppi e cognomi con particelle staccate (De, Di, La) possono finire nei
  campi sbagliati, e così le ditte senza una forma societaria in fondo. Se l'ultima parola è in
  maiuscolo e ha al massimo 4 lettere (SRL, SNC, ma anche ANNA o LUCA in un nome tutto maiuscolo)
  il nome intero va nel cognome, come per una ditta. Controlla i nomi nella prova a vuoto e
  correggi dopo i clienti sbagliati in **Clienti**.
- **Indirizzo.** La residenza viene scomposta in tipo di via, nome e numero civico.
- **Codice fiscale e partita IVA.** Controllati con il carattere di controllo. Un valore non
  valido manda il cliente in `errors.json`; con `--force-invalid-fiscal` il valore viene omesso e
  il cliente creato, con un avviso in `warnings.json`. Il controllo dello script è più stretto di
  quello del programma: rifiuta i codici fiscali con omocodia (lettere al posto di alcune cifre) e
  quelli di 11 cifre delle società, che il programma accetta. Con `--force-invalid-fiscal` anche
  questi codici validi vengono omessi: leggi `errors.json` prima di usarlo e reinserisci a mano i
  codici giusti.
- **Telefoni.** Un numero non valido manda il cliente in `errors.json`; con
  `--force-invalid-phone` viene omesso, con un avviso.
- **Provincia e paese.** Una provincia non valida viene omessa; un codice paese non valido
  diventa `IT`. Entrambi con un avviso.
- **Doppioni nel file.** Due clienti con lo stesso nome e gli stessi dati fiscali, o con lo
  stesso nome ed entrambi senza dati fiscali: il secondo va in `errors.json`. Se solo uno dei due
  ha i dati fiscali il secondo viene creato, con un avviso.
- **Doppioni sul server.** Il numero cliente è unico: un cliente già importato viene rifiutato
  dall'API e finisce in `errors.json`. Rilanciare l'import non crea doppioni.
- **Email.** Non viene importata. Per questo ogni cliente importato risulta **Da correggere**
  finché l'ufficio non aggiunge email e cellulare.

## 4. Correggere e riprovare i rifiutati

1. Leggi `errors.json`: per ogni cliente c'è il motivo (`error`) e la fase (`validation`,
   `duplicate`, `api`).
2. Correggi i dati nel file Access e ripeti l'esportazione, oppure decidi di omettere i valori non
   validi con `--force-invalid-phone` e `--force-invalid-fiscal`.
3. Riprova solo i rifiutati:
   ```sh
   python3 scripts/migrate_customers.py services/ingestion/data/ingestion/customers.jsonl \
     --backend-url https://frantoio.example.it/api/v1 --username <utente> --retry-errors errors.json
   ```
   Indica sempre `--backend-url`: il default (`http://localhost:8010/api/v1`) è l'indirizzo dello
   stack di sviluppo e in produzione non risponde. Il nuovo `errors.json` sostituisce il precedente.

## Verificare

- Dal menu, in **Clienti e vendite**, apri **Clienti**: il numero dei clienti deve corrispondere ai creati.
- Controlla qualche cliente a campione contro il vecchio gestionale: nome, indirizzo, codice fiscale.
- I problemi anagrafici rimasti sono segnalati nella pagina dei clienti senza bloccare il
  lavoro ([Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)).

Poi cancella i file con i dati dei clienti:

```sh
rm -f errors.json warnings.json
rm -rf /opt/oilmillsoft/services/ingestion/data/ingestion /opt/oilmillsoft/services/ingestion/.venv
```

## Tornare indietro

Lo script non cancella clienti. Per annullare un import sbagliato ripristina il backup fatto
prima ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)): si perde anche tutto
quello che è stato registrato dopo, quindi importa prima di iniziare a lavorare.

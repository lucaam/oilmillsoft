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
`customers.jsonl` e `issues.jsonl` contengono nomi, codici fiscali, partite IVA, telefoni e
indirizzi dei clienti. I report dell'import, `data/ingestion/errors.json` e
`data/ingestion/warnings.json`, hanno in chiaro solo il codice del vecchio gestionale e il nome.
Gli altri dati sono mascherati, compresi indirizzo e data di nascita. Lavora su un computer
protetto e cancellali a import finito.
:::

## 1. Esportare la tabella clienti da Access

```sh
cd /opt/oilmillsoft/services/ingestion
python3 -m venv .venv
. .venv/bin/activate
pip install .
python -m ingestion.main once --accdb /percorso/Oleificio.accdb --out-dir ./data/ingestion
```

- Se non indichi altro, il comando legge la tabella `TB1`; se nel tuo file ha un altro nome aggiungi `--accdb-table <nome>`.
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
`DATANASCITA`, `COMUNE`, `STATO`, `SOCIO`, `CONFERITORE`, `BADGE`, `TIPOLOGIA` e `FLAG`, più
l'email se c'è una colonna `EMAIL`, `E_MAIL`, `E-MAIL` o `MAIL`.

## 2. Prova a vuoto

```sh
pip install requests
cd /opt/oilmillsoft
python3 scripts/migrate_customers.py services/ingestion/data/ingestion/customers.jsonl --dry-run
```

La prova non si collega al server. Stampa i clienti come verrebbero creati, con in chiaro solo
il codice e il nome: gli altri campi sono mascherati (restano gli ultimi due caratteri). Scrive
`data/ingestion/errors.json` e `data/ingestion/warnings.json` sotto la cartella corrente: la
cartella `data/` è esclusa da git. Leggi i due file prima di proseguire.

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

- **Nome.** Il campo `COGNOME` è scritto «Cognome Nome». Il cognome è la prima parola, con le
  particelle che la precedono attaccate (De Luca, Lo Russo, D'Angelo); il resto è il nome, e dalla
  seconda parola in poi il secondo nome. Il nome completo diventa «Nome Cognome». Quando un nome di
  tre o più parole può avere un secondo cognome o un secondo nome, sceglie il codice fiscale: le
  sue lettere del cognome e del nome indicano la divisione giusta. Senza un codice fiscale che
  decida, il cognome resta la sola prima parola, con le sue particelle, e il cliente ha un avviso in
  `warnings.json`: `Nome da verificare: cognome '…', nome '…'`.
- **Ditte.** Un nome con una forma societaria tra le sue parole (SRL, SRLS, SNC, SAS, SPA, SAPA, SS,
  SCARL, SCRL, SCA, COOP, SOC), un codice fiscale numerico di 11 cifre, o una partita IVA con un
  codice fiscale che non è di una persona fanno una ditta: il nome resta com'è scritto, tutto nel
  cognome. Una ditta individuale (partita IVA e codice fiscale della persona) tiene il nome com'è
  scritto e ha anche nome e cognome divisi.
- Controlla nella prova a vuoto i nomi con l'avviso e correggi dopo i clienti sbagliati in
  **Clienti**.
- **Indirizzo.** La residenza viene scomposta in tipo di via, nome e numero civico.
- **Codice fiscale e partita IVA.** Controllati con il carattere di controllo. Il codice fiscale
  può essere quello di una persona, anche con omocodia (lettere al posto di alcune cifre), o quello
  di 11 cifre di una società. Un valore non valido manda il cliente in `errors.json`; con
  `--force-invalid-fiscal` il valore viene omesso e il cliente creato, con un avviso in
  `warnings.json`. Il codice di una persona deve avere lettere e cifre al loro posto, con la lettera
  del mese tra A B C D E H L M P R S T: è la stessa regola con cui il programma segna «codice fiscale
  non valido».
- **Telefoni.** Un numero non valido manda il cliente in `errors.json`; con
  `--force-invalid-phone` viene omesso, con un avviso.
- **Provincia e paese.** Una provincia non valida viene omessa; un codice paese non valido
  diventa `IT`. Entrambi con un avviso.
- **Doppioni nel file.** Due clienti con lo stesso nome e gli stessi dati fiscali, o con lo
  stesso nome ed entrambi senza dati fiscali: il secondo va in `errors.json`. Se solo uno dei due
  ha i dati fiscali il secondo viene creato, con un avviso.
- **Doppioni sul server.** Il numero cliente è unico: un cliente già importato viene rifiutato
  dall'API e finisce in `errors.json`. Rilanciare l'import non crea doppioni.
- **Soci.** Un cliente con `SOCIO` a `1` diventa socio solo con la cooperativa spenta nelle
  [regole amministrative](/manuale/amministrazione/regole-amministrative/). Con la cooperativa
  accesa è il libro soci a decidere chi è socio: il backend rifiuta lo stato di socio
  (`member_book_managed`) e lo script crea il cliente senza, con l'avviso
  `Socio nel vecchio gestionale (SOCIO=1): da registrare nel libro soci.` in `warnings.json`.
  Questo avviso compare solo nell'import vero, non nella prova a vuoto. Un amministratore
  ammette poi quei clienti come soci
  ([Soci](/manuale/funzioni/conto-proprio/cooperativa-soci/#ammettere-un-socio)).
- **Email.** Viene dalla colonna `EMAIL`, `E_MAIL`, `E-MAIL` o `MAIL`, se la tabella ne ha una. Un
  indirizzo non valido, o più lungo di 254 caratteri, viene omesso con un avviso. Un cliente senza
  email o senza cellulare compare nei filtri **Senza email** e **Senza cellulare**, con il
  riquadro **Da completare** nella scheda, finché l'ufficio non li aggiunge.

## 4. Correggere e riprovare i rifiutati

1. Leggi `data/ingestion/errors.json`: per ogni cliente c'è il codice del vecchio gestionale, con
   cui ritrovarlo, il motivo (`error`) e la fase (`validation`, `duplicate`, `api`).
2. Correggi i dati nel file Access e ripeti l'esportazione, oppure decidi di omettere i valori non
   validi con `--force-invalid-phone` e `--force-invalid-fiscal`.
3. Riprova solo i rifiutati:
   ```sh
   python3 scripts/migrate_customers.py services/ingestion/data/ingestion/customers.jsonl \
     --backend-url https://frantoio.example.it/api/v1 --username <utente> --retry-errors data/ingestion/errors.json
   ```
   Indica sempre `--backend-url`: il valore predefinito (`http://localhost:8010/api/v1`) è l'indirizzo dello
   stack di sviluppo e in produzione non risponde. Il nuovo `data/ingestion/errors.json` sostituisce il precedente.

## Verificare

- Dal menu, in **Clienti e vendite**, apri **Clienti**: il numero dei clienti deve corrispondere ai creati.
- Controlla qualche cliente a campione contro il vecchio gestionale: nome, indirizzo, codice fiscale.
- I problemi anagrafici rimasti sono segnalati nella pagina dei clienti senza bloccare il
  lavoro ([Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)).

Poi cancella i file con i dati dei clienti:

```sh
rm -f /opt/oilmillsoft/data/ingestion/errors.json /opt/oilmillsoft/data/ingestion/warnings.json
rm -rf /opt/oilmillsoft/services/ingestion/data/ingestion /opt/oilmillsoft/services/ingestion/.venv
```

## Tornare indietro

Lo script non cancella clienti. Per annullare un import sbagliato ripristina il backup fatto
prima ([Backup e ripristino](/manuale/installazione/backup-e-ripristino/)): si perde anche tutto
quello che è stato registrato dopo, quindi importa prima di iniziare a lavorare.

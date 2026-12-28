---
id: UC-CLI-03
titolo: Importare i clienti dal gestionale precedente
area: Clienti
attori: [Titolare, Ufficio, Installatore]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-CLI-03 · Importare i clienti dal gestionale precedente

## In breve
All'avvio del nuovo gestionale i clienti del programma precedente (un archivio Access) vengono copiati nell'anagrafica, così l'ufficio non li deve riscrivere. Si fa **una volta sola, prima di aprire la campagna**.

Il trasferimento passa da due programmi che l'installatore lancia da un computer collegato al gestionale: il primo legge la tabella dei clienti dal vecchio archivio, il secondo sistema nomi, indirizzi e telefoni, controlla i dati e crea i clienti. I clienti che non superano i controlli finiscono in un elenco a parte da correggere.

## Chi lo fa e quando
- **Installatore**: lancia i due programmi, con un account del gestionale di ruolo Ufficio, Amministrazione o Titolare.
- **Ufficio** e **Titolare**: controllano la prova a vuoto e l'elenco degli scartati, e decidono che cosa correggere.
- Una volta, prima della campagna. Si può rilanciare solo per i clienti scartati.

## Prima di iniziare
- Una copia dell'archivio del vecchio gestionale.
- Un account del gestionale di ruolo Ufficio, Amministrazione o Titolare.
- È meglio che in anagrafica non ci siano ancora clienti creati a mano: i loro numeri potrebbero coincidere con quelli del vecchio gestionale (R23).

## Come si svolge
1. L'installatore esporta i clienti dalla tabella «TB1» del vecchio archivio in un file.
2. Lancia la **prova a vuoto**: il programma mostra, cliente per cliente, i dati come verrebbero importati, senza scrivere niente.
3. Ufficio e titolare guardano la prova a vuoto e segnalano le cose sbagliate.
4. L'installatore lancia l'import vero: per ogni cliente che supera i controlli il gestionale crea la scheda.
5. Alla fine restano due file: gli **scartati** (con il motivo) e gli **avvisi**.
6. Dopo aver corretto i dati, l'installatore rilancia l'import solo per gli scartati.
7. A import finito si cancellano i due file, perché contengono i dati dei clienti.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Si sceglie di forzare i telefoni non validi | Il cliente viene importato senza quel numero; resta un avviso. |
| V2 | Si sceglie di forzare codici fiscali o partite IVA non validi | Il cliente viene importato **senza** quel codice; resta un avviso. |
| V3 | Si rilancia l'import completo per sbaglio | I clienti già importati vengono rifiutati perché il loro numero esiste già: non si creano doppioni (R23). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Dal vecchio archivio si importano solo i clienti della tabella «TB1». Le pesate vecchie si importano a parte, da Excel o CSV (vedi [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md) V6). | Calcolo |
| R2 | Il numero cliente nel nuovo gestionale è il «CODICE» del vecchio. Una riga senza codice viene scartata. | Calcolo |
| R3 | Dopo l'import la numerazione automatica riparte dal codice più alto importato, più 1 (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) R6). | Calcolo |
| R4 | Il vecchio campo del nome contiene «Cognome Nome»: il programma sposta la prima parola in fondo. «Rossi Mario» diventa nome «Mario», cognome «Rossi». | Calcolo |
| R5 | Un cognome con la particella staccata viene diviso male: «De Luca Mario» diventa nome «De», secondo nome «Luca», cognome «Mario». Con l'apostrofo attaccato («D'Angelo Maria») è giusto. | Calcolo |
| R6 | Con due cognomi il primo finisce nel nome: «Rossi Bianchi Anna» diventa nome «Bianchi», secondo nome «Anna», cognome «Rossi». | Calcolo |
| R7 | Se l'ultima parola è tutta maiuscola e lunga al massimo 4 lettere (per esempio «SRL», «SNC», «SAS»), il cliente è considerato una ditta e il nome resta com'è. | Calcolo |
| R8 | Se i nomi sono scritti tutti in maiuscolo, una persona con un nome di battesimo corto («ROSSI UGO», «BIANCHI ANNA») è presa per una ditta. Senza partita IVA viene poi rifiutata, perché a una persona servono nome e cognome. | Blocco |
| R9 | Una ditta senza sigla finale viene rigirata come una persona: «Azienda Agricola Bianchi» diventa «Agricola Bianchi Azienda». | Calcolo |
| R10 | Il codice fiscale si controlla con il carattere di controllo. Un codice fiscale con lettere al posto di alcuni numeri (omocodia) o di 11 cifre (società) è considerato non valido. | Blocco |
| R11 | La partita IVA si controlla con la cifra di controllo. | Blocco |
| R12 | L'email non viene mai importata, anche se il vecchio archivio la contiene. | Automatico |
| R13 | Un numero che inizia con 3 va nel cellulare, uno che inizia con 0 nel telefono. | Calcolo |
| R14 | Un telefono è valido solo se è 0 seguito da 8-10 cifre; un cellulare solo se è 3 seguito da 9 cifre. Un numero con il prefisso internazionale («+39 …») o straniero non è valido. | Blocco |
| R15 | Un cliente con codice fiscale, partita IVA o telefono non validi viene scartato, salvo che si scelga di forzare (V1, V2). | Blocco |
| R16 | Nell'indirizzo «C/DA» diventa «Contrada»; il primo numero trovato diventa il civico; senza numero si mette «SNC». | Calcolo |
| R17 | Comune, CAP e provincia si leggono dal campo città scritto come «CAP Comune (PR)», oppure dalla sigla della provincia. | Calcolo |
| R18 | Il codice del comune del vecchio gestionale si importa al massimo di 3 caratteri: non è il codice ISTAT di 6 cifre che il gestionale usa quando si sceglie il comune dall'elenco. | Calcolo |
| R19 | Nella «Residenza anagrafica» finisce il nome del comune. | Calcolo |
| R20 | Una data di nascita con l'anno di 2 cifre diventa del 1900 («01/03/05» → 1905); un giorno o un mese 0 diventano 1. | Calcolo |
| R21 | «Socio» si accende quando il vecchio campo «SOCIO» vale 1: da subito quel cliente avrà il prezzo da socio. | Calcolo |
| R22 | «Conferitore» resta «S» se era «S»; ogni altro valore diventa «N». | Calcolo |
| R23 | Un cliente il cui numero esiste già nel gestionale viene rifiutato. | Blocco |
| R24 | Due righe con lo stesso nome e dati fiscali compatibili: la seconda è scartata come doppione. | Blocco |
| R25 | Due righe con lo stesso nome ed entrambe senza codice fiscale e partita IVA: la seconda è scartata («impossibile distinguere»), anche se sono due persone diverse. | Blocco |
| R26 | Stesso nome, una riga con e una senza dati fiscali: si importano entrambe, con un avviso. | Avviso |
| R27 | Due righe con lo stesso codice fiscale ma il nome scritto in modo diverso si importano entrambe, senza avviso. | Avviso |
| R28 | Valgono poi i controlli del gestionale (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md)): per esempio un cliente senza indirizzo, o una persona senza nome, viene rifiutato e finisce tra gli scartati. | Blocco |
| R29 | Nella prova a vuoto codice fiscale, partita IVA e telefoni compaiono nascosti, con visibili solo gli ultimi 2 caratteri. | Automatico |
| R30 | Ogni cliente importato resta nel registro attività (pagina «Movimenti») («Movimenti») come creato dall'account usato per l'import. | Registro |
| R31 | I clienti importati risultano tutti «Da correggere», perché manca l'email (R12). | Calcolo |

## Esempio
| Nel vecchio gestionale | Nome | Secondo nome | Cognome | Esito |
|---|---|---|---|---|
| Rossi Mario | Mario | — | Rossi | giusto |
| De Luca Mario | De | Luca | Mario | sbagliato (R5) |
| D'Angelo Maria | Maria | — | D'Angelo | giusto |
| Oleificio Verdi SRL | — | — | Oleificio Verdi SRL | giusto (ditta, R7) |
| ROSSI UGO (senza partita IVA) | — | — | ROSSI UGO | scartato (R8) |

## Che cosa resta registrato
- Le schede dei clienti importati, con i dati del vecchio gestionale (tipo e indicatori) conservati a parte.
- Nel registro attività (pagina «Movimenti»): un «cliente creato» per ogni cliente, con l'account dell'import.
- Sul computer dell'installatore: i file degli scartati e degli avvisi, da cancellare.

## Casi d'uso collegati
- [UC-CLI-01 · Registrare un cliente](UC-CLI-01-registrare-cliente.md): i controlli applicati a ogni cliente.
- [UC-CLI-02 · Unire due clienti doppi](UC-CLI-02-unire-clienti.md): i doppioni che l'import non riconosce (R27).
- [UC-CON-01 · Registrare la pesata delle olive](../conferimento/UC-CON-01-registrare-pesata.md): le pesate vecchie da Excel o CSV (V6).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Nel vecchio gestionale i nomi sono scritti «Cognome Nome»? Tutti in maiuscolo o con le iniziali maiuscole? | Ufficio | Da questo dipende se nomi e cognomi vengono divisi bene (R4-R8). |
| D2 | Avete molti clienti con cognomi come «De Luca», «Di Pietro», «Lo Russo», o con due cognomi? | Ufficio | Oggi vengono divisi male (R5, R6). |
| D3 | Nel vecchio gestionale c'è l'email dei clienti? Volete importarla? | Ufficio | Oggi non si importa mai (R12). |
| D4 | Ci sono clienti con telefoni stranieri o scritti con «+39»? | Ufficio | Oggi vengono scartati o importati senza numero (R14). |
| D5 | Il campo «SOCIO» del vecchio gestionale è aggiornato? Tutti quelli segnati sono soci oggi? | Titolare | Da subito decide il prezzo da socio (R21). |
| D6 | Che cosa vuol dire il campo «Conferitore» del vecchio gestionale, e che valori ha? | Ufficio | Oggi ogni valore diverso da «S» diventa «N» (R22). |
| D7 | Preferite che un codice fiscale con il controllo sbagliato venga importato lo stesso (e poi corretto), invece di scartare il cliente o togliere il codice? | Ufficio, Titolare | Nella scheda il gestionale lo accetta e lo segnala (UC-CLI-01 R12); l'import invece lo scarta (R15). |
| D8 | Ci sono omonimi veri, senza codice fiscale, che sono persone diverse? | Ufficio | Oggi il secondo viene scartato (R25). |

<!-- tecnico -->
## Riferimenti tecnici
- Esportazione: `services/ingestion/ingestion/sources/accdb.py` (`load_customers_from_accdb`, tabella `TB1`, colonna `CODICE`; con `mdb-export` mette tutte le colonne in `raw`, con `pyodbc` legge solo `CODICE, COGNOME, RESIDENZA, CODFISCALE, PARTITAIVA` e lascia `raw` vuoto); `python -m ingestion.main once --accdb … --out-dir …` scrive `customers.jsonl` (`ingestion/io.py`, `serialize_records`).
- Import: `scripts/migrate_customers.py` (`clean_full_name`, `parse_name_parts`, `PREFIXES`, `parse_address`, `parse_city`, `normalize_phone_mobile`, `PHONE_PATTERN`, `MOBILE_PATTERN`, `is_valid_codice_fiscale` con la regex senza omocodia, `validate_payload` con `MAX_LENGTHS["comune_code"]=3`, `cleaned["email"]=""`, `--force-invalid-phone`, `--force-invalid-fiscal`, `--retry-errors`, `--dry-run` con `mask_value`; doppioni per nome in `process_single_record` con `seen_names`); login di sessione su `/auth/login/` e `POST /api/v1/customers/`.
- Runbook: `docs/go-live.md` §1 punto 6. Il gestionale applica `CustomerSerializer.validate` (persone con nome e cognome, indirizzo obbligatorio senza `quick_create`); `customer_type` e `customer_flag` finiscono in `extra`.
- Test: nessun test di `scripts/migrate_customers.py`; `services/ingestion/tests/` copre il contratto v2 e il demone, non i clienti.
- Audit di novembre (`docs/audit/2026-11-stato-progetto.md`, «In `scripts/migrate_customers.py`»): `comune_code` a 3 caratteri, omocodia rifiutata, anni a 2 cifre come 19xx, email persa. Al commit 3d385a0 sono tutti ancora presenti.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R10, R15 | `is_valid_codice_fiscale` usa `^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$`: rifiuta l'omocodia e i CF numerici delle società, che il gestionale accetta (`customer_quality.is_valid_tax_code`). Con `--force-invalid-fiscal` il codice valido viene tolto. Già nell'audit di novembre. | Usare `oilmill.customer_quality` (o una copia identica con test) e importare comunque i codici con il controllo sbagliato, che la qualità segnala; da decidere con D7. |
| X2 | R5, R6, R9 | `clean_full_name` gira i nomi in «Nome Cognome» e `parse_name_parts` li ridivide dall'ultima parola: le particelle staccate, i doppi cognomi e le ditte senza sigla finiscono nei campi sbagliati. Il nome giusto si perde (il vecchio valore resta solo nel file sorgente). | Dividere direttamente «Cognome Nome» (prima parola, o particella + parola, come cognome) senza inversione; ditte riconosciute dalla partita IVA; mostrare nella prova a vuoto i casi dubbi. |
| X3 | R8 | Il riconoscimento delle ditte («ultima parola maiuscola e di 4 lettere al massimo») scambia per ditta ogni persona scritta in maiuscolo con un nome corto. | Riconoscere le ditte da partita IVA, CF numerico o da un elenco di forme societarie; da decidere con D1. |
| X4 | R12 | `cleaned["email"] = ""` sempre: l'email del vecchio archivio non arriva mai, e per X3 di [UC-CLI-01](UC-CLI-01-registrare-cliente.md) ogni cliente importato è «Da correggere». Già nell'audit di novembre. | Importare la colonna email, se esiste (D3). |
| X5 | R18, R19 | `comune_code` tagliato a 3 caratteri (`MAX_LENGTHS`, mentre il modello ne ammette 6) e `residence` riempito con il comune. Già nell'audit di novembre. | Ricavare `comune_code` ISTAT da comune e provincia con `address_lookup._city_fallback`; lasciare vuota la residenza. |
| X6 | R20 | `parse_birth_date` porta gli anni a 2 cifre nel 1900 e inventa giorno e mese 1 quando sono 0: date sbagliate che poi fanno risultare il codice fiscale «non corrispondente». | Anni a 2 cifre con il secolo dedotto dal codice fiscale; giorno o mese 0 → data vuota con un avviso. |
| X7 | R27 | La docstring dice «Duplicate detection based on tax code/VAT», ma il controllo è sul nome pulito: lo stesso codice fiscale con due grafie crea due clienti. | Controllare i doppioni anche su CF e P.IVA normalizzati, nel file e contro i clienti già presenti. |
| X8 | — | Con il driver ODBC al posto di `mdb-tools` (`_load_with_pyodbc`) il campo `raw` resta vuoto e `migrate_customers.py` scarta ogni riga («Missing 'raw' object»), mentre `go-live.md` presenta le due vie come equivalenti. | Riempire `raw` anche con `pyodbc` (tutte le colonne) o togliere l'alternativa dal runbook. |
| X9 | — | La ROADMAP (Fase 2) prevede l'import legacy «con confidence e riconciliazione»: oggi è uno script senza test, senza punteggio di affidabilità e senza confronto con i clienti già presenti. | Test di `migrate_customers.py` sui casi di R4-R27 prima del go-live. |

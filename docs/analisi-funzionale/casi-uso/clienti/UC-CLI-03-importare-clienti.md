---
id: UC-CLI-03
titolo: Importare i clienti dal gestionale precedente
area: Clienti
attori: [Titolare, Ufficio, Installatore]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 8
aggiornato: 2027-01-01
codice: 26fd266a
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
3. Ufficio e titolare guardano la prova a vuoto e il file degli avvisi, dove ci sono anche i nomi da verificare, e segnalano le cose sbagliate.
4. L'installatore lancia l'import vero: per ogni cliente che supera i controlli il gestionale crea la scheda.
5. Alla fine restano due file, nella cartella dei dati dell'import: gli **scartati** (con il motivo) e gli **avvisi**. In chiaro hanno solo il numero cliente e il nome (R36).
6. Dopo aver corretto i dati, l'installatore rilancia l'import solo per gli scartati.
7. A import finito si cancellano i due file, perché contengono i nomi dei clienti.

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
| R4 | Il vecchio campo del nome contiene «Cognome Nome»: il programma lo divide così com'è, senza girarlo. Il cognome è la prima parola: «Rossi Mario» diventa nome «Mario», cognome «Rossi». | Calcolo · cambiata il 29/12/2026 |
| R5 | Le particelle davanti al cognome («De», «Di», «Del», «Della», «Lo», «La», «San», «D'»…) restano con il cognome: «De Luca Mario» diventa nome «Mario», cognome «De Luca»; «D'Angelo Maria» diventa nome «Maria», cognome «D'Angelo». | Calcolo · cambiata il 29/12/2026 |
| R6 | Quando il nome si può dividere in più modi (due cognomi, oppure un secondo nome) decide il codice fiscale: si usa la divisione che corrisponde alle sue lettere di cognome e nome. «Rossi Bianchi Anna» con il codice fiscale di Anna Rossi Bianchi diventa nome «Anna», cognome «Rossi Bianchi». | Calcolo · cambiata il 29/12/2026 |
| R7 | Il cliente è una ditta, e il nome resta com'è, se tra le parole del nome c'è una forma societaria («SRL», «SRLS», «SNC», «SAS», «SPA», «SAPA», «SS», «SCARL», «SCRL», «SCA», «COOP», «SOC», anche scritte con i punti come «S.r.l.»), se il codice fiscale è di 11 cifre o se c'è la partita IVA senza un codice fiscale di persona. | Calcolo · cambiata il 29/12/2026 |
| R8 | Un nome scritto tutto in maiuscolo si divide come gli altri: «ROSSI UGO» diventa nome «UGO», cognome «ROSSI», anche senza partita IVA. | Calcolo · cambiata il 29/12/2026 |
| R9 | Una ditta senza forma societaria, senza partita IVA e senza codice fiscale di 11 cifre si divide come una persona: «Azienda Agricola Bianchi» diventa cognome «Azienda», nome «Agricola», secondo nome «Bianchi», con l'avviso «Nome da verificare» (R34). | Calcolo · cambiata il 29/12/2026 |
| R10 | Il codice fiscale si controlla con il carattere di controllo e con la sua forma: lettere e cifre al loro posto, e al posto del mese una delle lettere dei mesi. Sono validi anche quello con lettere al posto di alcuni numeri (omocodia) e quello di 11 cifre delle società, controllato come una partita IVA. È lo stesso controllo della scheda del cliente (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) R12). | Blocco · cambiata il 29/12/2026 |
| R11 | La partita IVA si controlla con la cifra di controllo. | Blocco |
| R12 | L'email si importa dalla colonna «EMAIL» del vecchio archivio (o «E_MAIL», «E-MAIL», «MAIL»), se c'è. | Automatico · cambiata il 29/12/2026 |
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
| R29 | Nella prova a vuoto codice fiscale, partita IVA, telefoni ed email compaiono nascosti, con visibili solo gli ultimi 2 caratteri. | Automatico · cambiata il 29/12/2026 |
| R30 | Ogni cliente importato resta nel «Registro attività» come creato dall'account usato per l'import. | Registro |
| R31 | Un cliente importato senza email o senza cellulare, perché il vecchio archivio non li aveva o non erano validi, non finisce per questo tra i «Da correggere»: la sua scheda mostra «Da completare» (R12, R32; vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) R22). | Calcolo · cambiata il 29/12/2026 |
| R32 | Un'email scritta male non si importa: il cliente entra senza email e nel file degli avvisi resta «Email non valida omessa». | Avviso · cambiata il 29/12/2026 |
| R33 | Una ditta individuale (partita IVA e codice fiscale di persona) tiene il nome com'è scritto e in più ha nome e cognome divisi come una persona. | Calcolo · cambiata il 29/12/2026 |
| R34 | Senza codice fiscale, o se le sue lettere non corrispondono, il cognome è la prima parola con le sue particelle e il resto è nome e secondo nome; se le divisioni possibili sono più d'una, nel file degli avvisi resta «Nome da verificare: cognome '…', nome '…'». | Avviso · cambiata il 29/12/2026 |
| R35 | Con la cooperativa già attiva nel gestionale, un cliente con «SOCIO» a 1 entra in anagrafica come non socio, e nel file degli avvisi resta «Socio nel vecchio gestionale (SOCIO=1): da registrare nel libro soci.»: socio lo diventa solo con l'ammissione nel libro soci (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) R25). La prova a vuoto non lo dice: l'avviso nasce solo con l'import vero. | Avviso · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R36 | Nei file degli scartati e degli avvisi compaiono in chiaro solo il numero cliente e il nome. Codice fiscale, partita IVA, telefoni, email, indirizzo, data di nascita e gli altri dati sono nascosti, con visibili solo gli ultimi 2 caratteri (tutti nascosti se sono 4 caratteri o meno), anche dentro i messaggi come «Codice fiscale non valido» o «Email non valida omessa». La riga originale del vecchio archivio non c'è più. Anche la prova a vuoto mostra in chiaro solo il numero cliente e il nome. | Automatico · cambiata il 01/01/2027 |

## Esempio
| Nel vecchio gestionale | Nome | Secondo nome | Cognome | Esito |
|---|---|---|---|---|
| Rossi Mario | Mario | — | Rossi | giusto |
| De Luca Mario | Mario | — | De Luca | giusto (R5) |
| D'Angelo Maria | Maria | — | D'Angelo | giusto |
| Rossi Bianchi Anna, con il suo codice fiscale | Anna | — | Rossi Bianchi | giusto (R6) |
| Rossi Bianchi Anna, senza codice fiscale | Bianchi | Anna | Rossi | da verificare (R34) |
| Oleificio Verdi SRL | — | — | Oleificio Verdi SRL | giusto (ditta, R7) |
| ROSSI UGO (senza partita IVA) | UGO | — | ROSSI | giusto (R8) |

## Che cosa resta registrato
- Le schede dei clienti importati, con i dati del vecchio gestionale (tipo e indicatori) conservati a parte.
- Nel «Registro attività»: un «cliente creato» per ogni cliente, con l'account dell'import.
- Sul computer dell'installatore: i file degli scartati e degli avvisi, con in chiaro solo numero cliente e nome (R36), da cancellare.

## Casi d'uso collegati
- [UC-CLI-01 · Registrare un cliente](UC-CLI-01-registrare-cliente.md): i controlli applicati a ogni cliente.
- [UC-CLI-02 · Unire due clienti doppi](UC-CLI-02-unire-clienti.md): i doppioni che l'import non riconosce (R27).
- [UC-CON-01 · Registrare la pesata delle olive](../conferimento/UC-CON-01-registrare-pesata.md): le pesate vecchie da Excel o CSV (V6).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il programma ora divide il nome come «Cognome Nome», senza girarlo e senza guardare le maiuscole (R4, R8): nel vostro vecchio gestionale i nomi sono scritti tutti così? | Ufficio | Come si dividono i nomi è deciso dall'integratore il 30/12/2026 (piano di ripresa §4.3, n. 29): la prova a vuoto li mostra prima dell'import. Un nome scritto «Nome Cognome» verrebbe diviso al contrario. |
| D2 | Il programma ora tiene le particelle con il cognome e, con due cognomi o un secondo nome, sceglie con il codice fiscale; senza codice fiscale lascia l'avviso «Nome da verificare» (R5, R6, R34). Va bene? | Ufficio | Per i clienti senza codice fiscale l'ufficio controlla i nomi dal file degli avvisi. |
| D3 | Il programma ora importa l'email del vecchio archivio, se c'è, e tralascia quelle scritte male (R12, R32): va bene? | Ufficio | Senza email il cliente resta «Da completare» (R31). |
| D4 | Ci sono clienti con telefoni stranieri o scritti con «+39»? | Ufficio | Oggi vengono scartati o importati senza numero (R14). |
| D5 | Il campo «SOCIO» del vecchio gestionale è aggiornato? Tutti quelli segnati sono soci oggi? Userete la cooperativa del gestionale (libro soci)? | Titolare | Da subito decide il prezzo da socio (R21); con la cooperativa già attiva quei clienti entrano come non soci, da ammettere nel libro soci (R35). |
| D6 | Che cosa vuol dire il campo «Conferitore» del vecchio gestionale, e che valori ha? | Ufficio | Oggi ogni valore diverso da «S» diventa «N» (R22). |
| D7 | Preferite che un codice fiscale con il controllo sbagliato venga importato lo stesso (e poi corretto), invece di scartare il cliente o togliere il codice? | Ufficio, Titolare | Decisa dall'integratore il 30/12/2026 (piano di ripresa §4.3, n. 29): il titolare può cambiarla. Nella scheda il gestionale lo accetta e lo segnala (UC-CLI-01 R12); l'import invece lo scarta (R15). |
| D8 | Ci sono omonimi veri, senza codice fiscale, che sono persone diverse? | Ufficio | Oggi il secondo viene scartato (R25). |
| D9 | Il programma ora riconosce una ditta dalla forma societaria, dal codice fiscale di 11 cifre o dalla partita IVA senza codice fiscale di persona; una ditta individuale tiene il nome com'è scritto e ha anche nome e cognome divisi (R7, R33). Va bene? | Ufficio, Titolare | Una ditta senza forma societaria e senza partita IVA viene divisa come una persona (R9). |
| D10 | Il programma ora fa così: se la cooperativa è già attiva quando si importano i clienti, chi era socio nel vecchio gestionale entra come non socio, con l'avviso «da registrare nel libro soci», e l'ufficio lo ammette poi nel libro soci (R35). Va bene, o preferite importare i clienti prima di accendere la cooperativa? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 73 del piano di ripresa): il titolare può cambiarla. Prima quei clienti venivano scartati tutti, anche rilanciando gli scartati. Fino all'ammissione non hanno il prezzo da socio. |

<!-- tecnico -->
## Riferimenti tecnici
- Esportazione: `services/ingestion/ingestion/sources/accdb.py` (`load_customers_from_accdb`, tabella `TB1`, colonna `CODICE`; con `mdb-export` mette tutte le colonne in `raw`, con `pyodbc` legge solo `CODICE, COGNOME, RESIDENZA, CODFISCALE, PARTITAIVA` a 3d385a0; dal commit 8b1f6b7a anche `pyodbc` legge tutte le colonne (`SELECT *`) e le mette in `raw` come testo); `python -m ingestion.main once --accdb … --out-dir …` scrive `customers.jsonl` (`ingestion/io.py`, `serialize_records`).
- Import: `scripts/migrate_customers.py` lancia `services/ingestion/ingestion/legacy_customers.py` (`split_legacy_name` con `LEGAL_FORMS` e la ditta per P.IVA senza CF di persona o CF di 11 cifre, `split_person_name` con `PREFIXES`, `_surname_code`, `_name_code` e l'avviso «Nome da verificare» se `ambiguous`; `parse_address`, `parse_city`, `normalize_phone_mobile`, `PHONE_PATTERN`, `MOBILE_PATTERN`, `is_valid_codice_fiscale` con `PERSON_CODE_PATTERN` (omocodia; dal commit d3b24fab il mese in `ABCDEHLMPRST`, la stessa regola di `oilmill.customer_quality`, con la stessa tabella di casi nei test dei due lati) e il CF numerico controllato da `is_valid_partita_iva`, `validate_payload` con `MAX_LENGTHS["comune_code"]=3` e `EMAIL_PATTERN` (avviso «Email non valida omessa»), email da `EMAIL_COLUMNS`, `--force-invalid-phone`, `--force-invalid-fiscal`, `--retry-errors`, `--dry-run` con `mask_value` anche sull'email; doppioni per nome in `process_single_record` con `seen_names`); login di sessione su `/auth/login/` e `POST /api/v1/customers/`. Report (R36): dal commit 9a74fd41 `DEFAULT_ERROR_FILE` e `DEFAULT_WARNING_FILE` sono `data/ingestion/errors.json` e `warnings.json` (`write_report` crea la cartella; `.gitignore` esclude `data/` e, come seconda difesa, `/errors.json` e `/warnings.json`), le voci non hanno più `raw` e i messaggi passano i valori da `mask_value`; dal commit 6b2c1094 il `payload` delle voci è `report_payload`, con in chiaro solo `REPORT_CLEAR_FIELDS` (`customer_number`, `full_name`, `first_name`, `middle_name`, `last_name`) e ogni altro campo mascherato, e anche provincia, nazione e data di nascita sono mascherate nei messaggi. `--retry-errors` legge da `errors.json` solo i `customer_code` e rilegge le righe dal file di ingresso.
- Runbook: `docs/go-live.md` §1 punto 6. Il gestionale applica `CustomerSerializer.validate` (persone con nome e cognome, indirizzo obbligatorio senza `quick_create`) e, dal commit c15f6fa, `services/customers._refuse_membership_change` (409 `member_book_managed` per `is_member: true` con `cooperative_mode=on`; `legacy_customers.py:473` manda sempre `is_member`). Dal commit 459a6611 `create_customer` (`legacy_customers.py:527`), su quel 409, rimanda il cliente senza `is_member` e restituisce `MEMBER_BOOK_WARNING`, che va negli avvisi con `stage: member_book` (il `payload` dell'avviso è quello pulito, che dal commit 6b2c1094 passa da `report_payload`: anche `is_member` vi compare mascherato); il test di caratterizzazione del lato backend è `test_with_the_cooperative_on_the_import_creates_a_customer_without_its_membership`; `customer_type` e `customer_flag` finiscono in `extra`. Qualità dopo l'import: `missing_email` e `missing_mobile` sono `warning` (commit ebc525d).
- Test: `services/ingestion/tests/test_legacy_customers.py` (particelle, codice fiscale che sceglie tra secondo cognome e secondo nome, «Nome da verificare», maiuscole, ditta individuale, email importata, rinominata e non valida, omocodia, CF numerico); gli altri test di `services/ingestion/tests/` coprono il contratto v2, l'ACCDB e il demone.
- Audit di novembre (`docs/audit/2026-11-stato-progetto.md`, «In `scripts/migrate_customers.py`»): `comune_code` a 3 caratteri, omocodia rifiutata, anni a 2 cifre come 19xx, email persa. Al commit 3d385a0 sono tutti ancora presenti; a 0e683540 omocodia ed email sono corrette (6153af3, 51a497f), `comune_code` a 3 caratteri e anni a 2 cifre restano.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R10, R15 | `is_valid_codice_fiscale` usa `^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$`: rifiuta l'omocodia e i CF numerici delle società, che il gestionale accetta (`customer_quality.is_valid_tax_code`). Con `--force-invalid-fiscal` il codice valido viene tolto. Già nell'audit di novembre. **In parte risolta in 6153af3 il 29/12/2026**: omocodia e CF di 11 cifre (con il controllo della partita IVA) ora sono validi (R10), con un controllo copiato, non condiviso, un po' più severo sulla forma di quello del gestionale; resta che un codice con il carattere di controllo sbagliato è ancora scartato, o tolto con `--force-invalid-fiscal` (R15): D7 aperta. **In parte risolta in d3b24fab il 29/12/2026**: la regola di forma è la stessa nei due lati, ancora copiata ma con la stessa tabella di casi nei due test (R10); resta lo scarto del carattere di controllo sbagliato (D7). | Usare `oilmill.customer_quality` (o una copia identica con test) e importare comunque i codici con il controllo sbagliato, che la qualità segnala; da decidere con D7. |
| X2 | R5, R6, R9 | `clean_full_name` gira i nomi in «Nome Cognome» e `parse_name_parts` li ridivide dall'ultima parola: le particelle staccate, i doppi cognomi e le ditte senza sigla finiscono nei campi sbagliati. Il nome giusto si perde (il vecchio valore resta solo nel file sorgente). **Risolta in 51a497f il 29/12/2026.** Scarto: il nome si divide com'è scritto, con le particelle nel cognome, ma tra secondo cognome e secondo nome scelgono le lettere del codice fiscale, e senza conferma resta l'avviso «Nome da verificare» (R4-R6, R34); la ditta si riconosce dalla forma societaria, dal CF di 11 cifre o dalla P.IVA senza CF di persona, mentre la ditta individuale si divide come una persona e tiene il nome scritto (R7, R33). Una ditta senza forma, P.IVA o CF numerico resta divisa come una persona, con l'avviso (R9). Da confermare con D2 e D9. | Dividere direttamente «Cognome Nome» (prima parola, o particella + parola, come cognome) senza inversione; ditte riconosciute dalla partita IVA; mostrare nella prova a vuoto i casi dubbi. |
| X3 | R8 | Il riconoscimento delle ditte («ultima parola maiuscola e di 4 lettere al massimo») scambia per ditta ogni persona scritta in maiuscolo con un nome corto. **Risolta in 51a497f il 29/12/2026**: la regola dell'ultima parola maiuscola è tolta; una persona in maiuscolo si divide come le altre (R8) e la ditta si riconosce come in R7 (con la P.IVA solo se manca un CF di persona: D9). | Riconoscere le ditte da partita IVA, CF numerico o da un elenco di forme societarie; da decidere con D1. |
| X4 | R12 | `cleaned["email"] = ""` sempre: l'email del vecchio archivio non arriva mai, e per X3 di [UC-CLI-01](UC-CLI-01-registrare-cliente.md) ogni cliente importato è «Da correggere». Già nell'audit di novembre. **Risolta in 51a497f il 29/12/2026**: l'email arriva da `EMAIL`, `E_MAIL`, `E-MAIL` o `MAIL`; una scritta male si toglie con un avviso (R12, R31, R32). | Importare la colonna email, se esiste (D3). |
| X5 | R18, R19 | `comune_code` tagliato a 3 caratteri (`MAX_LENGTHS`, mentre il modello ne ammette 6) e `residence` riempito con il comune. Già nell'audit di novembre. | Ricavare `comune_code` ISTAT da comune e provincia con `address_lookup._city_fallback`; lasciare vuota la residenza. |
| X6 | R20 | `parse_birth_date` porta gli anni a 2 cifre nel 1900 e inventa giorno e mese 1 quando sono 0: date sbagliate che poi fanno risultare il codice fiscale «non corrispondente». | Anni a 2 cifre con il secolo dedotto dal codice fiscale; giorno o mese 0 → data vuota con un avviso. |
| X7 | R27 | La docstring dice «Duplicate detection based on tax code/VAT», ma il controllo è sul nome pulito: lo stesso codice fiscale con due grafie crea due clienti. | Controllare i doppioni anche su CF e P.IVA normalizzati, nel file e contro i clienti già presenti. |
| X8 | — | Con il driver ODBC al posto di `mdb-tools` (`_load_with_pyodbc`) il campo `raw` resta vuoto e `migrate_customers.py` scarta ogni riga («Missing 'raw' object»), mentre `go-live.md` presenta le due vie come equivalenti. **Risolta in 8b1f6b7a il 29/12/2026**: anche con `pyodbc` tutte le colonne vanno in `raw` (`sources/accdb.py:95` al commit a7df9405, test in `services/ingestion/tests/test_accdb.py`). | Riempire `raw` anche con `pyodbc` (tutte le colonne) o togliere l'alternativa dal runbook. |
| X9 | — | La ROADMAP (Fase 2) prevede l'import legacy «con confidence e riconciliazione»: oggi è uno script senza test, senza punteggio di affidabilità e senza confronto con i clienti già presenti. **In parte risolta in 09b3f6a5 e f0aed03b il 29/12/2026**: l'import è nel pacchetto `services/ingestion` (`ingestion/legacy_customers.py`, `scripts/migrate_customers.py` lo lancia) con i suoi test (`tests/test_legacy_customers.py`, ampliati da 51a497f e 6153af3). Restano il punteggio di affidabilità e il confronto con i clienti già presenti (R23, X7). | Test di `migrate_customers.py` sui casi di R4-R27 prima del go-live. |
| X10 | R35 | Trovata nell'aggiornamento del 29/12/2026. Con `cooperative_mode=on` il server rifiuta ogni cliente creato con `is_member: true` (c15f6fa), e l'import lo manda per ogni riga con «SOCIO» a 1 (`services/ingestion/ingestion/legacy_customers.py:471`): tutti i soci del vecchio archivio finiscono tra gli scartati, e `--retry-errors` li riscarta. `docs/go-live.md` non lo dice. **Risolta in 459a6611 il 29/12/2026**, con la prima opzione della proposta: il cliente entra senza «Socio» e con l'avviso «Socio nel vecchio gestionale (SOCIO=1): da registrare nel libro soci.» (R35); il gestionale tiene la sua regola. Da confermare con D10. | Con la cooperativa attiva importare `is_member: false` con un avviso «da ammettere nel libro soci», oppure dire nel runbook di importare prima di accendere la cooperativa. |

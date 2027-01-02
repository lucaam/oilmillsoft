---
id: UC-CTR-04
titolo: Regole amministrative e soglie di legge
area: Controllo e regole
attori: [Titolare, Amministrazione]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CTR-04 · Regole amministrative e soglie di legge

## In breve
Molti comportamenti del gestionale si scelgono dal frantoio: chi può fare una cosa, quando il sistema avvisa, chiede conferma o blocca, termini e valori di partenza. Sono le **Regole amministrative**, divise in schede; l'elenco completo con i valori iniziali è in [Regole configurabili](../../regole-configurabili.md).

Accanto ci sono le **soglie di legge** (350 kg dell'autoconsumo, 5.000 € dei contanti, 6 giorni del SIAN…): non sono scelte del frantoio, hanno una fonte e una data da cui valgono. Quando la legge cambia si aggiunge una nuova versione datata, così le operazioni passate restano giudicate con il valore del loro giorno. Una regola del frantoio può essere più severa della legge, mai più larga.

## Chi lo fa e quando
- **Titolare e Amministrazione**: cambiano le regole e aggiungono le versioni delle soglie.
- **Titolare con l'account principale** (superuser): corregge il valore di una versione non ancora in vigore, e la fonte o le note di ogni versione; spegne i quattro occhi del registro SIAN (R30).
- Prima della campagna e quando cambia una legge o un'abitudine del frantoio.

## Prima di iniziare
- Per una soglia nuova: il testo della legge, la data da cui vale e, se possibile, l'indirizzo della fonte.

## Come si svolge

**Cambiare una regola**
1. Dal menu si apre «Regole amministrative». Le schede sono: «Conformità», «Giacenze», «Crediti e incassi», «Notifiche», «Confezionamento», «Registro SIAN», «Sottoprodotti», «Qualità», «Spandimento», «Fatturazione elettronica», «HACCP», «Conto proprio», «Cooperativa», «Prenotazioni», «Etichette», «Banco».
2. Si cambia il valore e si preme il pulsante di salvataggio della scheda (per esempio «Salva le regole»).
3. Il sistema controlla i valori e mostra l'errore accanto al campo sbagliato, oppure «Regole salvate.».

**Aggiungere una versione di una soglia**
1. Nella scheda «Conformità», sotto le regole, la tabella «Soglie di legge» mostra per ogni soglia valore, «Validità», «Stato» («In vigore», «Futura», «Superata») e «Fonte».
2. «Nuova versione»: si sceglie la «Soglia», si scrivono «Valore», «In vigore dal», «Titolo della fonte», «Indirizzo della fonte», «Note».
3. Con una data già passata si scrive anche il «Motivo della data passata».
4. «Salva»: «Nuova versione salvata.».

**Inserire una percentuale di compensazione** (la prima volta)
1. Nella tabella «Soglie di legge» le due percentuali di compensazione compaiono per prime, con «Da impostare» e senza valore.
2. «Imposta il valore» apre «Nuova versione» con quella soglia: «Valore», «In vigore dal», «Titolo della fonte» e «Indirizzo della fonte» (obbligatori), «Note».
3. «Salva»: la percentuale diventa una soglia come le altre, con le sue versioni.

**Correggere una versione** (solo con l'account principale)
1. Nella tabella «Soglie di legge» si preme «Correggi» sulla versione.
2. Si cambiano «Valore» (solo se la versione non è ancora in vigore), «Titolo della fonte», «Indirizzo della fonte» o «Note».
3. «Salva»: «Soglia corretta».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Legge già in vigore registrata in ritardo | Versione con data passata e motivo (R26). |
| V2 | Legge annunciata per una data futura | Versione «Futura»: vale da quel giorno; fino ad allora il valore si può ancora correggere (R18). |
| V3 | Una regola «chi può» cambiata | I permessi delle persone cambiano subito, anche per chi è già collegato. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Aprono e cambiano le «Regole amministrative» solo il Titolare e l'Amministrazione. L'ufficio non vede la pagina, anche se alcune regole valgono per lui. | Permesso |
| R2 | Ogni scheda salva solo le proprie regole: un valore di un'altra scheda è rifiutato con «Campo della sezione «…»: si modifica nella sua scheda.» | Blocco |
| R3 | Ogni valore è controllato prima di salvare (scelte ammesse, minimi e massimi, numero di decimali); un errore blocca tutto il salvataggio della scheda. | Blocco |
| R4 | Il «Tetto del frantoio» non può superare la soglia di legge: «Il tetto non può superare la soglia di legge (350.00 kg).» | Blocco |
| R5 | Ogni salvataggio che cambia qualcosa scrive nel «Registro attività» la scheda, le regole cambiate, i valori prima e dopo e chi li ha cambiati. Un salvataggio senza cambiamenti non scrive nulla. | Registro |
| R6 | La storia delle regole e delle soglie cambiate non si cancella mai da sola dal «Registro attività», anche le versioni con la data passata e il loro motivo: la cancellazione notturna tocca solo le voci tecniche ([UC-CTR-03](UC-CTR-03-registro-attivita.md) R17, R18). Solo l'installatore la può cancellare a mano, dopo almeno 10 anni solari interi ([UC-CTR-03](UC-CTR-03-registro-attivita.md) R28). | Registro · cambiata il 29/12/2026 |
| R7 | «Ultima modifica … di …» mostrato in ogni scheda è l'ultimo salvataggio di qualunque scheda (per molte schede anche senza cambiamenti), non di quella che si guarda. | Calcolo |
| R8 | Sei regole dicono chi può fare un'operazione: «Chi corregge» (olio), «Possono rettificare» (giacenze), «Chi chiude i punti» (riconciliazione), «Chi conferma» (SIAN), «Chi storna un pagamento a un fornitore», «Chi annulla e registra i resi» (banco). Ognuna sceglie solo tra gli amministratori e gli amministratori più l'ufficio. | Permesso · configurabile |
| R9 | Una regola cambiata vale dal salvataggio per le operazioni nuove. Quello che è già registrato non cambia: addebiti chiusi con la loro IVA, consegne con la loro molenda, pesate con il loro prezzo. | Automatico |
| R10 | I segnali calcolati al momento, come gli stati dell'autoconsumo, seguono subito la regola nuova, anche per le campagne passate. | Calcolo |
| R11 | Cambiare «Prezzi del listino» (IVA inclusa o esclusa) non ricalcola i crediti provvisori già aperti: vale dal successivo cambio degli addebiti della partita. | Automatico |
| R12 | Le registrazioni SIAN già preparate tengono la scadenza calcolata quando sono nate; il nuovo termine vale per quelle che nascono o si aggiornano dopo. | Automatico |
| R13 | Le regole dell'integrazione con gli impianti esistono ma non hanno una scheda. | Avviso |
| R14 | Le soglie di legge le vedono solo il Titolare e l'Amministrazione. | Permesso |
| R15 | Il valore di una soglia in un giorno è quello della versione con la data di inizio più recente non successiva a quel giorno (e non ancora scaduta). | Calcolo |
| R16 | Una nuova versione di una soglia la aggiungono il Titolare e l'Amministrazione. | Permesso · decisa dall'integratore il 30/12/2026 |
| R17 | Una versione con data passata cambia i controlli da quel giorno in poi: per esempio lo stato dell'autoconsumo della campagna in corso. Le operazioni già registrate non si rifanno. | Calcolo |
| R18 | Il valore di una versione si corregge solo finché non è in vigore, e solo con l'account principale, con «Correggi» nella tabella «Soglie di legge». Per una versione già in vigore il «Valore» non si cambia: «Già in vigore: per un valore nuovo crea una nuova versione.» Fonte e note si correggono sempre. | Permesso · cambiata il 29/12/2026 |
| R19 | Non esistono due versioni della stessa soglia con la stessa data: «Esiste già una versione di questa soglia con la stessa data.» Una versione non si elimina. | Blocco |
| R20 | Si aggiungono versioni solo alle soglie che ne hanno già una: unità e periodo si copiano da quella. Fanno eccezione le due percentuali di compensazione, che ricevono la prima versione da «Imposta il valore» (R24, R27). | Blocco · cambiata il 29/12/2026 |
| R21 | Valore da 0 in su, al massimo 4 decimali. | Blocco |
| R22 | Senza una soglia in vigore il sistema non usa mai uno zero: avvisa e, dove serve, applica la regola del frantoio (per esempio all'avvio della molitura, vedi [UC-OLI-04](../olio/UC-OLI-04-autoconsumo-fascicolo.md) R17). Per il termine SIAN usa 6 giorni. | Automatico |
| R23 | Tutte le 27 soglie hanno un nome in italiano, nella tabella e nella scelta di «Nuova versione» (per esempio «Termine di registrazione SIAN senza banda larga»). | Avviso · cambiata il 29/12/2026 |
| R24 | La «Percentuale di compensazione dell'olio d'oliva» e la «Percentuale di compensazione delle olive» (autofatture dei produttori agricoli) all'installazione non hanno nessuna versione. La tabella le mostra per prime con «Da impostare», e chi aggiunge le versioni (R16) ha «Imposta il valore»; sono anche tra le soglie di «Nuova versione». Finché non se ne inserisce una, le autofatture che le usano restano bloccate con «Percentuale di compensazione da impostare: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge).» | Blocco · cambiata il 29/12/2026 |
| R25 | Due soglie non sono usate da nessun controllo: il volume d'affari dei produttori esonerati (7.000 €) e i termini di pagamento tra imprese (30 giorni). | Avviso |
| R26 | Una versione con la data di inizio già passata chiede il «Motivo della data passata», da 10 a 300 caratteri; il registro la segna come retroattiva. | Conferma |
| R27 | Il sistema accetta la prima versione di una percentuale di compensazione solo dal Titolare e dall'Amministrazione, con «Titolo della fonte» e «Indirizzo della fonte» obbligatori e un valore maggiore di 0 e al massimo 100 («Una percentuale maggiore di 0 e al massimo 100.»); unità (percentuale) e periodo (per operazione) li mette lui. Nella pagina i due campi della fonte sono segnati come obbligatori. | Permesso · cambiata il 29/12/2026 |
| R28 | Le note delle soglie di legge presenti all'installazione dicono la norma, la data in cui la fonte è stata letta (per esempio «Fonte letta il 26/11/2026.») e che cosa resta da verificare, senza rimandi ai documenti interni di chi ha sviluppato il programma. Lo stesso vale per le note dei riferimenti fiscali, delle nature IVA, delle regole di spandimento e della linea di molitura predefinita. Una nota già corretta a mano cambia solo nelle frasi di quei rimandi. | Automatico · cambiata il 29/12/2026 |
| R29 | Una nuova versione chiude da sola quella che la precede, in vigore o futura: la precedente finisce il giorno prima dell'inizio della nuova, e nella «Validità» mostra le due date, per esempio «01/01/2014 – 28/02/2027». Una versione con una data che precede quella di una versione già registrata finisce il giorno prima di quella. Anche la chiusura resta nel «Registro attività» come «Soglia normativa modificata». | Automatico · cambiata il 31/12/2026 |
| R30 | Nella scheda «Registro SIAN» «Quattro occhi su ogni riga: un secondo utente conferma» e «Quattro occhi sulle rettifiche di righe già inviate» li accendono il Titolare e l'Amministrazione, ma li spegne solo il Titolare con l'account principale: per gli altri l'interruttore acceso non si sposta e dice «Acceso: lo spegne solo un superuser.» Se il salvataggio prova a spegnerlo, non si salva nulla e sotto l'interruttore compare «Solo un superuser spegne i quattro occhi.» (vedi [UC-SIA-02](../sian/UC-SIA-02-rivedere-confermare.md)). | Permesso |

## Soglie di legge presenti all'installazione
| Soglia (come appare) | Valore | Dal | Usata per |
|---|---|---|---|
| «Limite del contante» | 5.000 € | 1/1/2023 | blocco degli incassi in contanti ([UC-PAG-03](../pagamenti/UC-PAG-03-incassi-crediti.md)) |
| «Autoconsumo senza fascicolo» | 350 kg per campagna | 25/8/2016 | [UC-OLI-04](../olio/UC-OLI-04-autoconsumo-fascicolo.md) |
| «Registrazioni mensili» | 700 kg per campagna | 1/1/2014 | avviso «Registrazioni mensili» |
| «Volume d'affari dei produttori esonerati» | 7.000 € l'anno | 1/1/2014 | nessun controllo (R25) |
| «Termine di registrazione SIAN» | 6 giorni | 1/1/2014 | scadenze SIAN, registrazioni tardive |
| «Termine di registrazione SIAN senza banda larga» | 7 giorni | 1/1/2014 | come sopra, per le zone senza banda larga |
| «Termini di pagamento tra imprese» | 30 giorni | 1/1/2013 | nessun controllo (R25) |
| «Termini di pagamento concordati» | 60 giorni | 1/1/2013 | termini oltre i quali serve l'accordo scritto |
| «Aliquota IVA predefinita» | 4 % | 1/1/1973 | aliquota delle voci di listino senza aliquota (scelta provvisoria n. 1) |
| «Temperatura massima dell'estrazione a freddo» | 27,0 °C | 24/11/2022 | «estratto a freddo» ([UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md)) |
| «Spandimento delle acque di vegetazione, ciclo tradizionale» / «Spandimento delle acque di vegetazione, ciclo continuo» | 50 / 80 m³ per ettaro l'anno | 27/11/1996 | spandimento delle acque |
| «Preavviso della comunicazione di spandimento» / «Stoccaggio massimo delle acque di vegetazione» | 30 / 30 giorni | 27/11/1996 | comunicazione dello spandimento, stoccaggio delle acque |
| «Termine di emissione della fattura» / «Giorno della fattura differita» | 12 giorni / giorno 15 | 2019 | emissione delle fatture |
| «Soglia dell'imposta di bollo» / «Imposta di bollo» | 77,47 € / 2,00 € | 1/1/2019 | imposta di bollo |
| «Ore per il conferimento dei commercianti di olive» | 6 ore | 1/7/2025 | commercianti di olive |
| «Termine di pagamento dei prodotti agricoli deperibili» / «Termine di pagamento dei prodotti agricoli non deperibili» | 30 / 60 giorni | 11/8/2023 | pagamenti ai fornitori di olive |
| «Maggiorazione degli interessi di mora agricoli» / «Durata minima dei contratti agricoli» | 4 punti / 12 mesi | 2023, 2024 | interessi di mora, durata dei contratti |
| «Altezza minima della dicitura d'origine in etichetta» | 1,20 mm | 23/7/2016 | etichette |
| «Ritenuta sui ristorni dei soci» | 12,50 % | 1/1/2021 e 1/1/2027 | ritenuta sui ristorni |

## Esempio
La legge porta il termine SIAN da 6 a 3 giorni dal 1/3/2027. Il 10/2/2027 l'amministrazione aggiunge «Termine di registrazione SIAN» = 3, «In vigore dal» 1/3/2027: nessun motivo, la data è futura. La versione di 6 giorni finisce da sola il 28/2/2027: la sua «Validità» diventa «01/01/2014 – 28/02/2027» (R29). Fino al 28/2 la nuova versione è «Futura» e vale 6; un ritiro del 27/2 registrato il 5/3 ha ancora il termine di 6 giorni del suo giorno (R15). Se la versione si scrive il 10/3 con data 1/3, serve il motivo (R26).

## Che cosa resta registrato
- Nel «Registro attività»: «Regole amministrative modificate» (scheda, campi, prima e dopo) e «Soglia normativa modificata» (codice, valore, data, retroattiva con il motivo; anche la correzione dell'account principale, con i campi cambiati, e la chiusura della versione precedente con la sua data di fine, R29), senza scadenza (R6).
- Le versioni delle soglie, tutte, con fonte e validità.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico) | 400 giorni | Non vale per regole e soglie (R6) |
| Tutte le regole (Regole amministrative) | vedi [Regole configurabili](../../regole-configurabili.md) | — |

## Casi d'uso collegati
- [Regole configurabili](../../regole-configurabili.md): ogni regola con il valore iniziale.
- [UC-CTR-03 · Il registro attività](UC-CTR-03-registro-attivita.md): dove si leggono le modifiche.
- [UC-ACC-02 · Gestire utenti e ruoli](../accesso/UC-ACC-02-utenti-ruoli.md): i ruoli a cui si riferiscono le regole «chi può».
- [UC-OLI-04 · Controllare l'autoconsumo](../olio/UC-OLI-04-autoconsumo-fascicolo.md): la soglia più usata.
- [UC-SIA-05 · Tenere sotto controllo le scadenze SIAN](../sian/UC-SIA-05-scadenze.md): il termine di registrazione.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Chi deve poter aggiungere una versione di una soglia di legge: l'Amministrazione o solo il Titolare? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 5 del piano di ripresa): il titolare può cambiarla. Oggi anche l'Amministrazione (R16). |
| D2 | L'ufficio deve poter leggere le regole che applica (senza cambiarle)? | Titolare, Ufficio | Oggi non vede la pagina (R1). |
| D3 | Il programma ora conserva per sempre la storia di chi ha cambiato regole e soglie (R6): va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 38 del piano di ripresa): il titolare può cambiarla. Prima si cancellava dopo 30 giorni. |
| D4 | Chi controlla le soglie di legge quando cambia una norma (voi, il commercialista, un consulente)? | Titolare, Amministrazione | Le soglie si aggiornano solo a mano (R16, R26). |
| D5 | Fate autofatture per olio o olive di produttori agricoli esonerati? Chi vi dà le percentuali di compensazione da inserire, e con quale fonte? | Amministrazione | Finché un amministratore non le inserisce con «Imposta il valore», le autofatture restano bloccate (R24, R27). |

<!-- tecnico -->
## Riferimenti tecnici
- Regole: `AdminPolicy` in `models.py` (`SECTIONS`, `ROLE_FIELDS`, `RETIRED_FIELDS`; una riga sola, `updated_at` con `auto_now` e `updated_by` condivisi da tutte le sezioni). Sezioni servite da `services/policy_sections.py` + `views/policy_sections.section_view` (GET STAFF, PATCH ADMINS: byproducts, spreading, quality, einvoicing, haccp, own_account, cooperative, booking, labels, retail, plant) e da viste proprie (`views/compliance.py`, `views/stock.py`, `views/credits.py`, `views/reminders.py`, `services/bottling.py`, `services/sian/review.py`; da 111e9e94 `review.update_policy` rifiuta con 403 `superuser_required {field}` chi non è superuser e spegne `sian_four_eyes` o `sian_rettifica_four_eyes` accesi, `services/sian/review.py:1240-1243`, R30); tutte scrivono `policy.changed` solo se `before != after`, ma `policy_sections.update` salva sempre (aggiorna `updated_at`).
- UI: `pages/AdminPoliciesPage.jsx` (route `admin_policies` con `roles: ADMINS` in `routes.jsx`; la sezione `plant` non è montata), pannelli `features/*/…PolicyPanel.jsx` (da 01c71bd9 senza `updated_by` i pannelli di qualità, fatturazione elettronica, confezionamento, SIAN e giacenze dicono solo «Ultima modifica …», chiavi `*.updated_no_author`); permessi configurabili: `permissions.policy_roles`, `capabilities.js` `POLICY_GROUPS`, `POLICY_DEFAULTS`. Da 111e9e94 `SianPolicyPanel.jsx` blocca i due interruttori accesi (`lockedOn`, `sian.policy.four_eyes_superuser`) senza la capability `sian.four_eyes_off` (solo `superuser`), e mostra il 403 `superuser_required` sotto l'interruttore con `field` (R30).
- Soglie: `RegulatoryThreshold` (`models.py`), `services/thresholds.py` (`in_force`, `value`, `ThresholdMissing`, `CODES`; `AGRI_COMPENSATION_OLIVE_OIL` e `AGRI_COMPENSATION_OLIVES` non in `CODES` e non seminate), `services/compliance.create_threshold` (ADMINS; `threshold_exists`, motivo per `valid_from` passato, audit `threshold.changed` con `retroactive`; da c757ad46 una creazione alla volta, sotto `pg_advisory_xact_lock` (`_lock_versions`, `THRESHOLD_VERSIONS_LOCK = 72_021`): `_neighbours` legge sotto lock le versioni dello stesso codice prima e dopo `valid_from`, la nuova prende `valid_to` il giorno prima della successiva, e la precedente ancora aperta o più lunga prende `valid_to` il giorno prima della nuova, con un secondo audit `threshold.changed` `{action: closed, next_threshold_id}`, R29; il POST può quindi restituire `valid_to`) e `update_threshold` (superuser; `threshold_in_force`); viste `views/compliance.py` `RegulatoryThresholdListView` (GET/POST ADMINS) e `RegulatoryThresholdDetailView` (PATCH `SUPERUSER`, GET `ADMIN`). `RegulatoryThreshold` non è nell'admin Django (`admin.py`). Semina: migrazioni `0061`, `0072`, `0077`, `0089`, `0091`, `0093`, `0112`, `0122`, `0124`.
- UI soglie: `features/compliance/ThresholdsPanel.jsx` (il modulo offre i codici con righe e, da 0669142, quelli di `to_set`; capability `thresholds.create` ADMINS; da 5d484e1 `thresholds.write` (superuser) dà l'azione «Correggi», `EditVersionFlyout`, che invia con `PATCH /regulatory-thresholds/{id}/` solo i campi cambiati e blocca il valore quando `editable_value` è falso); nomi `compliance.thresholds.codes.*` per tutti i 27 codici da a84b53a (da e7979156 `DEFAULT_VAT_RATE` è «Aliquota IVA predefinita», e in «Crediti e incassi» `credits.policy.default_vat_rate` dice «Aliquota predefinita {{rate}} % …», con il valore formattato da d0fb2a35: «4 %», non «4.00 %»); da b62d6e31 il valore si legge con l'unità in parole, al singolare o al plurale e con la virgola decimale (`compliance.thresholds.units.*`, `complianceModel.js:113`; da a7c7fd67 (#108) «%» attaccato al numero), e il campo di «Correggi» ha il simbolo dell'unità (`unit_symbols`).
- Conservazione dell'audit: `audit_retention.py` (`policy.changed` e `threshold.changed` non sono in `TECHNICAL_EVENT_TYPES`: `regulatory`, mai cancellati), task `purge_audit_events` (beat in `config/settings.py`), `AppConfiguration.audit_history_days = 400` (solo gli eventi tecnici). Commit ce8cc93.
- Percentuali di compensazione (commit ac19302): `thresholds.UNSEEDED` (`AGRI_COMPENSATION_OLIVES`, `AGRI_COMPENSATION_OLIVE_OIL`: `PERCENT`, `operation`; `services/thresholds.py:93`), `create_threshold` (`services/compliance.py:1477-1503`: codice ammesso senza righe, valore in (0, 100], `source_title` e `source_url` obbligatori), `thresholds_to_set` (`services/compliance.py:1425`) e `to_set` nel GET di `RegulatoryThresholdListView`; 409 `compensation_rate_missing` in `services/einvoicing/drafts.py:606`. Da 0669142 `ThresholdsPanel.jsx` legge `to_set` (`:172`): righe `to-set-<code>` in testa (`:185`), stato `compliance.thresholds.to_set`, azione `compliance.thresholds.set` (`thresholds-set-<code>`, solo `thresholds.create`) che apre `NewVersionFlyout` con `code` e `sourced` (titolo e indirizzo della fonte `required`, `:80-81`). Da 763ba61 `einvoicing.codes.compensation_rate_missing` e `cooperative.errors.compensation_rate_missing` rimandano a «Soglie di legge».
- Scadenze SIAN memorizzate: `services/sian/register.due_for` (al sync); `review.deadline_refresh` ricalcola solo il controllo, non `due_date`.
- Test: `apps/backend/oilmill/tests/test_thresholds.py`, `test_policy_roles.py`, `test_compliance.py`; E2E `tests/e2e/admin-panel.spec.js`, `compliance.spec.js`.
- Note seminate: da 7a16c76a la migrazione dei dati `0151_seeded_notes_user_language` (reversibile) sostituisce, dovunque compaiano ancora, i frammenti con pareri e revisioni dello sviluppo, paragrafi, numeri dei requisiti (R1-R11), numeri di migrazione e nomi di campi in `RegulatoryThreshold.notes`, `TaxLegalReference.notes`, `VatNatureCode.source`, `SpreadingRuleSet.notes` e `ProcessingLine.notes` (per esempio «Letto il 26/11/2026 (parere ondata H).» → «Fonte letta il 26/11/2026.», «DL 63/2002 (riga dal 2021, migrazione 0124).» → «DL 63/2002 (versione della soglia dal 2021).»); i «da verificare» e «da riscontrare» restano; test `test_migration_0151.py`. Nella pagina le note delle soglie si leggono in «Correggi» (`EditVersionFlyout`, superuser), non nella tabella.
- Conservazione: da df7d0430 `manage.py purge_regulatory_audit` può cancellare anche `policy.changed` e `threshold.changed` più vecchi di almeno 10 anni solari ([UC-CTR-03](UC-CTR-03-registro-attivita.md)).
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §1.3 e §3.4; revisione A12 in `docs/specs/amministrazione-revisione-ondata-e.md`; scelta provvisoria 5 in `docs/piano-ripresa.md` §4. Le aliquote di compensazione sono una domanda al commercialista (§7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16, R26 | La specifica §3.4 riserva le soglie al superuser; il codice dà il POST agli ADMINS (revisione A12, scelta provvisoria 5) e lascia al superuser solo il PATCH. | Confermare con D1 e aggiornare la specifica. |
| X2 | R1 | Le sezioni si leggono da STAFF lato server, ma la pagina è solo ADMINS: l'ufficio non vede le regole (anche `own_account` e `retail`, che lo riguardano). | Pagina in sola lettura per STAFF (i pannelli hanno già il testo `read_only`), secondo D2. |
| X3 | R24 | `create_threshold` rifiuta un codice fuori da `CODES` senza righe, e le due aliquote di compensazione non sono in `CODES` né seminate: nessuna via (né UI né admin Django) per inserirle; le autofatture art. 34 c. 6 restano su `compensation_rate_missing`. **In parte risolta in ac19302**: il server accetta la prima versione delle due percentuali dagli ADMINS, con fonte obbligatoria e valore in (0, 100], e il GET le elenca in `to_set`; resta che la pagina non le offre (`ThresholdsPanel.jsx:176` costruisce la tendina dalle righe e non legge `to_set`). Il nuovo testo del server per `compensation_rate_missing` («… inseriscila in Soglie di legge.») non si vede: le pagine delle fatture e della cooperativa mostrano le proprie traduzioni del codice («… si chiede al commercialista.», `einvoicing.codes`, `cooperative.json:448`). **Risolta in 0669142 e 763ba61 il 29/12/2026**: la tabella elenca le due percentuali «Da impostare» con «Imposta il valore» e la fonte obbligatoria (R24, R27), e il rifiuto dell'autofattura rimanda a «Soglie di legge». | Aggiungerle a `CODES` con unità e periodo di default, o seminarle dopo la risposta del commercialista. |
| X4 | R18 | Il PATCH del superuser non ha una pagina. **Risolta in 5d484e1 il 29/12/2026**: ogni versione della tabella ha «Correggi» per `thresholds.write` (superuser); il valore si cambia solo per le versioni non ancora in vigore, fonte e note sempre (R18). | Azione «Correggi» per le versioni future nel pannello, visibile solo al superuser. |
| X5 | R23 | Solo 7 codici su 25 hanno `compliance.thresholds.codes.*`. **Risolta in a84b53a il 29/12/2026**: tutti i 27 codici hanno il nome italiano e inglese (R23). | Aggiungere i nomi italiani e inglesi mancanti. |
| X6 | R25 | `AGRI_EXEMPT_TURNOVER` e `B2B_TERMS_DAYS` non sono letti da nessun servizio. | Toglierli dall'elenco o collegarli a un controllo. |
| X7 | R7 | `updated_at`/`updated_by` sono della riga intera e cambiano anche con un salvataggio senza modifiche: «Ultima modifica» in una scheda non dice chi l'ha cambiata. | Mostrare l'ultimo `policy.changed` della sezione. |
| X8 | R6 | Con 30 giorni di conservazione la storia delle regole e delle soglie (anche le versioni retroattive con il motivo) si perde dopo un mese. **Risolta in ce8cc93 il 29/12/2026**: `policy.changed` e `threshold.changed` sono eventi da conservare, la pulizia non li tocca. | Escludere `policy.changed` e `threshold.changed` dalla pulizia, o alzare il default; vedi [UC-CTR-03](UC-CTR-03-registro-attivita.md). |

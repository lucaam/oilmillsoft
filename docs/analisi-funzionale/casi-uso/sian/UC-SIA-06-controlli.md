---
id: UC-SIA-06
titolo: Controlli delle registrazioni SIAN prima della conferma e dell'invio
area: Registro SIAN
attori: [Amministrazione, Titolare, Ufficio]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 7
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-SIA-06 · Controlli delle registrazioni SIAN prima della conferma e dell'invio

## In breve
Prima di confermare una registrazione ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md)) e di nuovo prima di metterla nel file per il SIAN ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)), il gestionale fa una serie di controlli. Un **blocco** impedisce la conferma; un **avviso** si accetta e la riga si conferma. Alcuni controlli sono fissi; gli altri si impostano come blocco o avviso. Nessun controllo guarda incassi, scontrini o fatture: SIAN e fisco restano separati.

## Chi lo fa e quando
- **Il sistema**, a ogni «Verifica», a ogni «Conferma» e alla generazione del file.
- **Amministratori e titolare** decidono quali controlli non fissi sono blocchi e quali avvisi.

## Prima di iniziare
- Le bozze nel «Registro SIAN».
- I dati che i controlli cercano: codice SIAN delle botti, CUAA (o codice fiscale o partita IVA) dei clienti, codice soggetto SIAN delle controparti, codice dello stabilimento.

## Come si svolge
1. Si selezionano le righe e si preme «Verifica», oppure «Conferma».
2. Per ogni riga il sistema riprende i dati dal fatto e fa i controlli che la riguardano, considerando insieme le righe selezionate.
3. Ogni riga mostra «Controlli superati», «Avvisi: N» o «Blocchi: N»; aprendola si legge ogni controllo con la spiegazione e, dove c'è, l'azione per sistemarlo («Imposta il codice soggetto», «Usa il codice …», «Apri le botti», «Apri la coda» per una correzione dell'olio in attesa).
4. Alla conferma le righe con un blocco restano fuori; gli avvisi si spuntano.

## Regole
Controlli fissi (non si configurano):

| ID | Regola | Tipo |
|---|---|---|
| R1 | «Codice dell'operazione valido»: il codice esiste ed è valido alla data; una riga «Codice da scegliere» ha il suo codice; un olio DOP/IGP non usa i codici vietati dalla guida (T16, M2, TL1, TL2, SS, L1, L2 e altri). | Blocco |
| R2 | «Campagna della data»: la campagna della riga è quella della data dell'operazione (dal 1/7 al 30/6). | Blocco |
| R3 | «Data non futura»: la data dell'operazione non è dopo oggi; la S0 settimanale si conferma dalla sua domenica. | Blocco |
| R4 | «Unità coerenti»: lo sfuso in kg senza litri, il T9 in litri, il TL in kg e litri, la T0A senza botte, la sansa in kg con un codice G o TG, le olive in kg. | Blocco |
| R5 | «Quantità maggiori di zero», salvo un annullamento, che porta le quantità dell'originale. | Blocco |
| R6 | «Lotto e DDT collegati»: TL con il suo lotto non stornato; T9 con il lotto e un DDT emesso. | Blocco |
| R7 | «Da rivedere dopo una modifica»: la riga è cambiata dopo una conferma. | Avviso |
| R8 | All'invio, «Sorgente invariata»: il fatto è ancora come al momento della conferma, e così i dati che il file riporta del soggetto (CUAA, codice soggetto SIAN) e i codici delle botti; altrimenti va confermata di nuovo e il file non nasce («Alcune righe non superano i controlli dell'esportazione.»). | Blocco · cambiata il 02/01/2027 |
| R9 | All'invio, «Riga originale acquisita»: una rettifica o un annullamento parte solo dopo che la riga che corregge è «Acquisita» con il numero SIAN. | Blocco |

Controlli configurabili (Regole amministrative › Registro SIAN › «Controlli»), con il valore iniziale:

| ID | Regola | Tipo |
|---|---|---|
| R10 | «Giacenza del registro non negativa»: per botte, proprietario e categoria, applicando le righe in ordine di data, il registro non va mai sotto zero. Contano le righe inviate, quelle confermate e quelle selezionate. | Blocco · configurabile |
| R11 | «Giacenza di olive non negativa»: le olive del frantoio (conto proprio) non vanno sotto zero; un B3 si conferma dopo, o insieme, al suo A1. | Blocco · configurabile |
| R12 | «Categoria coerente»: ogni riga ha una categoria; un'uscita ha la categoria che c'è in botte; un cambio di categoria passa da T10, T11, O0, O1 o da un travaso; una classificazione parte da «in attesa». | Blocco · configurabile |
| R13 | «Origine indicata»: la macro-area per extra vergine, vergine e «in attesa», mai per il lampante; 12, 13 o 14 con la denominazione per il DOP/IGP; l'origine specifica per le macro-aree 2, 4, 6, 8 e da 10 a 14. | Blocco · configurabile |
| R14 | «Quadratura TL/T9»: i litri restituiti con i T9 di un lotto non superano i litri confezionati. | Blocco · configurabile |
| R15 | «CUAA del soggetto»: un cliente conto terzi ha CUAA, codice fiscale o partita IVA. | Blocco · configurabile |
| R16 | Per le controparti del conto proprio (fornitore di A1, A2, A3, C0, C1, C2; acquirente di S1, S2, S3; deposito di S5) e per la ditta che riceve la sansa (G3, G4) serve anche il «Codice soggetto» SIAN della scheda cliente; per le italiane anche il CUAA. | Blocco · configurabile |
| R17 | «Codice SIAN della botte»: la botte, e quella di arrivo di un travaso, hanno il codice SIAN dove il codice dell'operazione lo richiede. | Blocco · configurabile |
| R18 | «Correzioni dell'olio della partita»: nessuna correzione dell'olio della partita aspetta la seconda conferma. | Blocco · configurabile |
| R19 | «Documento giustificativo»: un documento con il numero, oppure «Vedasi note» con le note. È un blocco per T9 e C9, un avviso per T6, C4, T0A, T0B, acquisti, vendite e uscite di sansa con documento. | Blocco · Avviso · configurabile |
| R20 | Il T6 della molenda non supera «Documento giustificativo» finché nelle note c'è ancora «riferimento alla fattura d'acquisto: da indicare». Essendo un avviso, si può accettare. | Avviso · configurabile |
| R21 | «Campi DOP/IGP»: una riga DOP/IGP ha i suoi campi (raccolta, molitura, annata; per il confezionato capacità e contrassegni; il certificato dopo la certificazione). | Avviso · configurabile · scelta provvisoria |
| R22 | «Bozze più vecchie non inviate»: per la stessa botte e lo stesso proprietario ci sono bozze di giorni precedenti. | Avviso · configurabile |
| R23 | «Ordine cronologico»: per la stessa botte e lo stesso proprietario ci sono righe già inviate di giorni successivi. | Avviso · configurabile |
| R24 | «Termine di registrazione»: la scadenza è passata; si conferma con il motivo del ritardo ([UC-SIA-05](UC-SIA-05-scadenze.md)). | Avviso · configurabile |
| R25 | «Densità nell'intervallo»: per l'olio misurato in litri, e per i lotti, la densità sta tra 0,9000 e 0,9300. | Avviso · configurabile |
| R26 | «Codice non verificato»: il codice non è ancora verificato sulla specifica SIAN in vigore. Oggi vale per tutti i codici. | Avviso · configurabile |
| R27 | «Fascicolo aziendale»: il produttore di una T0A o T0B non ha il fascicolo per la campagna. La registrazione resta dovuta, ma il frantoio rischia una sanzione ([UC-OLI-04](../olio/UC-OLI-04-autoconsumo-fascicolo.md)). | Avviso · configurabile |
| R28 | «Codice dello stabilimento»: manca nelle regole SIAN. Diventa sempre un blocco con un tracciato ufficiale. | Avviso · configurabile |

Come si applicano:

| ID | Regola | Tipo |
|---|---|---|
| R29 | Un controllo impostato come blocco non si può accettare: la riga si conferma solo dopo aver sistemato il dato. | Blocco |
| R30 | Se «Termine di registrazione» è impostato come blocco, una registrazione tardiva non si può più confermare, nemmeno con il motivo. Non vale per una registrazione fatta a mano: lì la scadenza è sempre un avviso con il motivo del ritardo ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md) R32). | Blocco · configurabile · cambiata il 02/01/2027 |
| R31 | Al momento del file la giacenza si ricontrolla solo se «Giacenza del registro non negativa» è un blocco. | Calcolo · configurabile |
| R32 | Modificano i controlli solo amministratori e titolare; l'ufficio li legge. Ogni modifica resta nel registro attività. | Permesso |
| R33 | Al momento del file si ripete anche «Correzioni dell'olio della partita»: se è un blocco, come all'inizio, nessuna riga della partita va nel file finché una correzione del suo olio aspetta la seconda conferma ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md) R35). | Blocco · configurabile |
| R34 | Prima ancora dei controlli: la vendita di olio sfuso a un privato o a un cliente senza partita IVA, anche come destinatario di una triangolazione, è rifiutata alla registrazione con «È un consumatore finale: l'olio sfuso non gli si vende.», e non nasce nessuna riga S1, S2 o S3 ([UC-PRP-04](../conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)). | Blocco |
| R35 | «Categoria coerente» non passa per una vendita, un omaggio o un'uscita al punto vendita di olio «in attesa di classificazione»: «L'olio in attesa di classificazione non si vende, non si regala e non va al punto vendita.». | Blocco · obbligo di legge · cambiata il 02/01/2027 |
| R36 | La classificazione di un lotto confezionato, in litri (la riga O0 o T10 del lotto, [UC-SIA-03](UC-SIA-03-classificare-olio.md) R29), porta l'avviso «Classificazione del lotto da verificare»: «La classificazione di un lotto confezionato, in litri, è ancora da verificare con l'ICQRF: accettala solo se sei sicuro della registrazione.». | Avviso · cambiata il 02/01/2027 |

## Esempio
Botte B2, cliente n. 123: la T0B di 500,00 kg del 3/11/2026 è ancora in bozza; il 5/11 il cliente ritira 200,00 kg (T6).
- Confermando solo il T6: «Giacenza del registro non negativa» fallisce, «Disponibili 0,00, richiesti 200,00»: il T6 resta fuori (R10).
- Confermando T0B e T6 insieme: la T0B porta 500,00 kg, il T6 ne toglie 200,00, restano 300,00: entrambe si confermano.
- Se a dicembre l'ufficio confeziona extra vergine dalla stessa botte senza una classificazione, il TL fallisce «Categoria coerente»: in botte c'è solo olio «in attesa» (R12, [UC-SIA-03](UC-SIA-03-classificare-olio.md)).

## Che cosa resta registrato
- Sulla riga gli ultimi risultati dei controlli; alla conferma, nel registro attività, gli avvisi accettati con il nome, senza scadenza automatica (vedi [UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R38).
- Ogni cambio dei controlli nel registro attività, con chi l'ha fatto.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Controlli», un valore per controllo: «Blocco» o «Avviso» (Regole amministrative › Registro SIAN) | come nelle tabelle | R10-R28, R30, R31, R33 |
| «Codice dello stabilimento» (stessa sezione) | vuoto | R28 |
| «Formato del file» (stessa sezione) | provvisorio | R28 (blocco solo con un tracciato ufficiale) |

## Casi d'uso collegati
- [UC-SIA-02 · Rivedere, correggere e confermare](UC-SIA-02-rivedere-confermare.md): dove si vedono i controlli.
- [UC-SIA-04 · Inviare, registrare l'esito, rettificare e annullare](UC-SIA-04-invio-esiti-rettifiche.md): i controlli all'invio.
- [UC-CLI-01 · Registrare un cliente](../clienti/UC-CLI-01-registrare-cliente.md): CUAA e codice soggetto SIAN.
- [UC-OLI-03 · Gestire botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md): il codice SIAN delle botti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il riferimento alla fattura d'acquisto della molenda nel T6 deve essere obbligatorio prima dell'invio? | Amministrazione | Oggi è un avviso (R20): il testo «da indicare» può finire al SIAN. |
| D2 | Una registrazione tardiva deve poter partire sempre, con il motivo? | Titolare, Amministrazione | Se il controllo del termine diventa un blocco, la riga non parte più (R30). |
| D3 | Vendete o confezionate olio DOP/IGP? | Titolare | I campi DOP/IGP sono un avviso finché non lo sappiamo (R21). È un dato del frantoio (piano di ripresa §8.2, n. 12). |
| D4 | Le botti hanno già il codice SIAN del vostro registro, e i clienti il CUAA? | Ufficio, Amministrazione | Senza, le righe si bloccano (R15, R17). |

<!-- tecnico -->
## Riferimenti tecnici
- `apps/backend/oilmill/services/sian/checks.py`: tabella `CHECKS` (default e fissi), `CONFIGURABLE`, `FIXED`, `severity` (con `establishment_code` blocco se `adapter.official`), `run` (conferma e verifica), `export_checks` (`source_unchanged`, `original_registered`, `pending_correction` con la sua severità dal commit 79f4f14, giacenza solo se `severity(...) == BLOCK`). `_correction_check` (commit c3ab18ec) aggiunge al risultato `pending_correction` il `correction_id` della correzione in attesa (la prima per id); la UI non lo usa: «Apri la coda» (`SianChecks.jsx:178`) apre la coda, non la correzione. Giacenza: `services/sian/ledger.py` (`Simulation`, `base_stock`, `order_key`). `DOCUMENT_BLOCK_CODES={T9,C9}`, `DOCUMENT_WARN_CODES`, `INVOICE_PLACEHOLDER` in `sources.py`. Densità fissa `DENSITY_MIN/MAX` 0,9000-0,9300.
- Politica: `AdminPolicy.sian_check_policies` (JSON `{codice: block|warn}`, `db_default={}`), validata in `review._policy_errors` (400 `invalid_policy`, i fissi rifiutati). Pannello `apps/web-ui/src/features/sian/SianPolicyPanel.jsx`; spiegazioni `sian.check_help.*`, `sian.check_details.*`.
- Test: `apps/backend/oilmill/tests/test_sian_checks.py`, `test_sian_confirm.py`, `test_sian_export.py`, `test_sian_qualifications.py`.
- Specifiche: `docs/specs/amministrazione-parere-ondata-f.md` §2 «Controlli prima della conferma» (prevale), `docs/specs/parere-ondata-h.md` §1.4 (conto proprio).
- Da 111e9e94 (#167): la conferma tiene `subject_digest` (sha256 di CUAA, codice soggetto SIAN e codici delle botti, mai il codice fiscale; `register.subject_digest`) nella fotografia, e «Sorgente invariata» all'esportazione la confronta (R8; 409 `export_check_failed`); `pending_sold` in «Categoria coerente» per i `SOLD_CODES` (R35); `lot_form_unverified` (avviso, R36; `checks.lot_change_form`).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R20 | Il parere dell'ondata F (§5) dice che il segnaposto della fattura «non supera il controllo del documento»; ma per il T6 `document_required` è `warn` (`default_severity` `BY_CODE`), quindi il segnaposto si accetta e finisce nel file. | Da decidere con D1: far fallire come blocco il caso `invoice_reference_missing` anche per il T6. |
| X2 | R30 | `deadline` è configurabile a `block`: in `confirm` un blocco esclude la riga prima di guardare `deadline_reason`, quindi una tardiva non si conferma più (resta solo la registrazione a mano). | Da decidere con D2: togliere `deadline` dai configurabili o mantenerlo sempre accettabile con motivo. |
| X3 | R16 | `record_bulk_sale` (`services/bulk_oil.py:510`) non verifica che l'acquirente non sia un consumatore finale (scelta provvisoria 23, Reg. UE 2022/2104 art. 4): l'unica barriera è `subject_code` sulla S1 (codice soggetto SIAN e CUAA), che si può impostare anche come avviso. **Risolta in e7e6ac5 il 29/12/2026**: per la destinazione vendita `bulk_oil._trade_warnings` (`services/bulk_oil.py:429`) rifiuta con 409 `bulk_to_consumer_forbidden` un acquirente o un destinatario con `vat_regime` privato o senza partita IVA, prima di toccare la botte (R34); con partita IVA ma senza `sian_subject_code` né `Customer.is_oil_operator` (migrazione 0141) chiede la conferma `bulk_buyer_not_oil_operator` con motivo. S4 e S5 non sono controllati. `is_oil_operator` si imposta dalla scheda cliente, casella «Operatore dell'olio» (commit 40c599ee, già a 57dd78b2). | Controllo alla vendita in UC-PRP-04; qui segnalarlo. |
| X4 | R25 | La densità del controllo è fissa (0,9000-0,9300), mentre il confezionamento usa `bottling_density_min/max` configurabili con gli stessi valori iniziali: cambiando quelle, i due controlli divergono. | Leggere l'intervallo dalla politica. |

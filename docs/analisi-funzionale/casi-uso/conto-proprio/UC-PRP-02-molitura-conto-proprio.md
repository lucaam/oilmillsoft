---
id: UC-PRP-02
titolo: Molire le olive del frantoio
area: Conto proprio
attori: [Ufficio, Molitura, Titolare]
revisori: [Titolare, Molitura]
stato: da revisionare
versione: 9
aggiornato: 2027-01-01
codice: 8299aad4
---

# UC-PRP-02 · Molire le olive del frantoio

## In breve
Le olive comprate (e quelle degli oliveti del frantoio) si moliscono in **partite del frantoio**, senza cliente. La partita entra nella stessa coda delle partite dei clienti; alla fine della molitura l'olio va in una botte del frantoio e il sistema prepara la riga SIAN B3 (olive e olio insieme).

Una partita del frantoio non ha addebiti di molitura, consegna, molenda, crediti, portale né avvisi al cliente: esistono solo per il conto terzi.

## Chi lo fa e quando
- **Ufficio**: forma le partite del frantoio dalle assunzioni libere.
- **Molitura** (tablet della coda): molisce e completa la partita indicando la botte, come per le altre partite.
- **Titolare**: decide se molire per fornitore o in modo cumulativo.

## Prima di iniziare
- Le pesate conto proprio sono validate e hanno un'assunzione attiva ([UC-PRP-01](UC-PRP-01-acquistare-olive.md)).
- C'è una botte del frantoio libera per l'olio ([UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)).

## Come si svolge
1. L'ufficio apre «Acquisti» › «Partite conto proprio». In basso c'è l'elenco «Assunzioni non in partita».
2. Seleziona le assunzioni da molire insieme e preme «Crea partita conto proprio». Oppure sceglie una «Partita in coda» del frantoio e preme «Aggiungi alla partita».
3. La partita entra subito in coda, senza cliente («Partita n. 14 creata (…)»). Subito dopo la creazione si annulla con «Annulla l'inserimento della partita n. 14», più tardi dal «Registro attività» ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md)). Mentre la creazione è in corso, «Annulla ultima azione» dell'operazione precedente non c'è; se il sistema rifiuta la partita, torna.
4. La molitura procede come per le altre partite ([UC-MOL-02](../molitura/UC-MOL-02-gestire-coda.md), [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md)).
5. Al completamento l'operatore sceglie la «Botte del frantoio» e scrive l'olio prodotto.
6. Il sistema carica l'olio nella botte come olio del frantoio e prepara la bozza B3.
7. L'olio è «in attesa di classificazione» finché non si classifica ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md)); poi si vende sfuso ([UC-PRP-04](UC-PRP-04-vendere-olio-sfuso.md)) o si confeziona.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Regola «Cumulative» | Una partita accoglie le olive di più fornitori: la resa del singolo fornitore non esiste più. |
| V2 | Regola «B0 poi B1 o B2» | Al posto del B3 il sistema prepara B0 (olive avviate alla molitura) e B2 (olio in attesa di classificazione). |
| V3 | Olive DOP/IGP | Si usa sempre il B3, anche con la regola B0. |
| V4 | Botte riservata all'olio dei clienti | La molitura si completa lo stesso, con un avviso. |
| V5 | Molitura riaperta | Il carico dell'olio nella botte si annulla; botte e codici restano pronti per il nuovo completamento. |
| V6 | Annullata la creazione della partita | Le pesate tornano libere. Se nel frattempo un'assunzione è stata stornata, quella pesata non torna nella partita. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Entrano in una partita del frantoio solo pesate conto proprio validate con un'assunzione attiva: «Una pesata non ha un'assunzione di olive attiva.» | Blocco |
| R2 | Una pesata conto terzi non entra in una partita del frantoio, né il contrario. | Blocco |
| R3 | Una partita del frantoio raccoglie le olive di **un solo fornitore**: «Una partita conto proprio raccoglie le olive di un solo fornitore.» | Blocco · configurabile · decisa dall'integratore il 30/12/2026 |
| R4 | Con la regola per fornitore, le olive proprie (senza fornitore) contano come un fornitore a parte: non si mescolano con quelle comprate. | Blocco |
| R5 | Una partita non mescola olive biologiche e convenzionali, né DOP/IGP con altre. | Blocco |
| R6 | La partita creata entra subito «In coda»; le sue olive sono la somma dei netti. | Automatico |
| R7 | Le pesate conto proprio non entrano mai da sole in coda alla validazione, a differenza del conto terzi. | Automatico |
| R8 | Si aggiungono olive solo a una partita del frantoio ancora in coda: «Si aggiungono olive solo a una partita in coda.» | Blocco |
| R9 | Alle partite del frantoio si aggiungono pesate solo da «Partite conto proprio», non dalle funzioni della coda dei clienti. | Blocco |
| R10 | Una pesata conto proprio non riceve il prezzo di molitura alla validazione e la partita non ha addebiti. | Calcolo |
| R11 | Al completamento serve una botte del frantoio: «Scegli la botte del frantoio.» | Blocco |
| R12 | L'olio non può andare in una destinazione diversa dalla botte del frantoio (né restituzione immediata né deposito di un cliente). | Blocco |
| R13 | Una botte riservata all'olio dei clienti dà solo l'avviso «La botte è riservata all'olio dei clienti». | Avviso |
| R14 | L'olio si carica nella botte come olio del frantoio, senza proprietario cliente. | Automatico |
| R15 | Riga SIAN di default: un B3 con olive, olio, botte e categoria «in attesa di classificazione». | Automatico · configurabile · decisa dall'integratore il 30/12/2026 |
| R16 | Con la regola «B0 poi B1 o B2» il sistema prepara sempre B0 e B2, mai B1: la categoria arriva con la classificazione. | Automatico · configurabile |
| R17 | Con olive DOP/IGP si usa sempre il B3 («Olio DOP/IGP: la molitura usa comunque il B3.») e nelle note vanno data e ora di presa in carico. | Automatico |
| R18 | Per una partita del frantoio non nascono mai righe T0A o T0B. | Automatico |
| R19 | Consegna, ritiro e molenda sono rifiutati: «Operazione non prevista per una partita conto proprio.» | Blocco |
| R20 | Addebiti, crediti e incassi della partita sono rifiutati. | Blocco |
| R21 | Il portale del cliente e la copia della ricevuta con il PIN sono rifiutati; si stampa solo la copia del frantoio. | Blocco |
| R22 | Gli avvisi al cliente sono rifiutati e la partita non compare negli invii a più clienti. | Blocco |
| R23 | All'inizio della molitura non si controlla il fascicolo del cliente né il limite dell'autoconsumo. | Automatico |
| R24 | I ricavi di molitura di dashboard, ricavi del giorno e statistiche contano solo le pesate conto terzi. | Calcolo |
| R25 | Resa della partita = olio ÷ olive, 2 decimali. Con un solo fornitore, l'olio di ogni assunzione è in proporzione ai suoi kg. | Calcolo |
| R26 | La riapertura di una molitura completata annulla il carico nella botte. | Automatico |
| R27 | L'annullamento della creazione rimette in coda solo pesate con un'assunzione attiva e, con la regola per fornitore, di un solo fornitore. | Blocco |
| R28 | Una denominazione DOP/IGP scritta con maiuscole o spazi diversi, per esempio «Terra di Bari» e «terra di  BARI», è la stessa denominazione: le pesate stanno nella stessa partita del frantoio, come nelle partite dei clienti (R5). | Automatico · cambiata il 29/12/2026 |
| R29 | Per classificare l'olio del frantoio di una botte valgono anche le analisi dei campioni delle sue partite molite in quella botte, come per l'olio di un cliente valgono quelle delle sue partite ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md)). | Calcolo · cambiata il 29/12/2026 |
| R30 | In «Partite conto proprio» le olive si mostrano al grammo, con tre decimali, sia nelle partite sia nelle «Assunzioni non in partita»: per esempio «1250,000 kg». Così anche nella scelta della «Partita in coda» e nei messaggi «Partita n. 14 creata (1250,000 kg)» e «Olive aggiunte alla partita n. 14 (…)». | Calcolo · cambiata il 30/12/2026 |

## Esempio
Tre assunzioni dello stesso fornitore: 400 kg, 350 kg e 500 kg. Partita del frantoio di 1.250 kg, molita con 225 kg di olio nella botte P1.
- Resa della partita: 225 ÷ 1.250 = 18,00 %.
- Olio di ciascuna assunzione per il prezzo: 72 kg, 63 kg, 90 kg.
- Riga SIAN: un B3 con 1.250 kg di olive e 225 kg di olio in P1, categoria «in attesa di classificazione».
- Nessun T0A o T0B, nessun addebito, nessuna consegna.

## Che cosa resta registrato
- La partita senza cliente, con le sue pesate, la botte e i codici scelti (B3, oppure B0 e B2).
- Il movimento di carico dell'olio del frantoio nella botte e la bozza SIAN.
- Nel «Registro attività»: creazione e annullamento della partita, aggiunta di pesate, completamento con la botte e gli avvisi.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Partite conto proprio» (Regole amministrative › Conto proprio) | «Un solo fornitore per partita» | R3, R4, V1 |
| «Codici della molitura conto proprio» (Regole amministrative › Conto proprio) | «B3 (olive e olio insieme)» | R15-R17 |

## Casi d'uso collegati
- [UC-PRP-01 · Comprare olive (contratti e assunzioni)](UC-PRP-01-acquistare-olive.md): da dove vengono le assunzioni; il prezzo a resa usa questa molitura.
- [UC-MOL-04 · Registrare la molitura e l'olio prodotto](../molitura/UC-MOL-04-registrare-molitura.md): il completamento.
- [UC-SIA-03 · Classificare l'olio per il SIAN](../sian/UC-SIA-03-classificare-olio.md): l'olio esce «in attesa».
- [UC-COO-03 · Liquidare i soci](../cooperativa/UC-COO-03-liquidazione.md): i conferimenti dei soci si moliscono allo stesso modo.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Molite le olive comprate per fornitore o tutte insieme? | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 21 del piano di ripresa): il titolare può cambiarla. Oggi una partita ha un solo fornitore (R3); molire insieme fa perdere i prezzi a resa del singolo. |
| D2 | Come registravate finora le moliture del frantoio: B3, oppure B0 e poi l'olio? | Amministrazione | Oggi B3 (R15): la scelta del programma è decisa dall'integratore il 30/12/2026 (scelta 21 del piano di ripresa). |
| D3 | Avete botti riservate all'olio dei clienti? Se sì, l'olio del frantoio deve poterci andare? | Molitura, Titolare | Oggi è solo un avviso alla molitura (R13), mentre per l'olio comprato serve una conferma ([UC-PRP-03](UC-PRP-03-acquistare-olio-sfuso.md)). |
| D4 | Al fornitore che vende le olive consegnate una copia della ricevuta di pesata? | Ufficio | La copia per il cliente è rifiutata (R21); resta la copia del frantoio. |
| D5 | Le olive dei vostri oliveti si moliscono mai insieme a quelle comprate? | Titolare | Con la regola di oggi non si può (R4). |

<!-- tecnico -->
## Riferimenti tecnici
- Partite: `services/purchases.py` `create_own_partita`, `attach_to_own_partita`, `_own_weighings`, `pooling_check`, `_check_groups` (da 55b71553 `partita.group_identity`, la chiave della coda: denominazione senza maiuscole e a spazi compattati; `partita_group_key` resta in `bulk_oil.py:305` e `stock.py:299`, che leggono la provenienza dell'olio e non confrontano gruppi); ripristino `services/queue.py` `_restore_removed` / `_own_restorable`. Endpoint `POST purchases/partite/`, `POST purchases/partite/{id}/weighings/` (`purchases.write`).
- Completamento: `services/stock.py` `on_milling_completed` → `purchases.on_own_milling_completed` (400 `invalid_destination`, `tank_required`, `invalid_tank`; avviso `tank_reserved_mismatch`; info `dop_requires_b3`), `load_milling` (`KIND_OWN_MILLING_LOAD`); riapertura `on_own_milling_reopened`.
- Guardie conto terzi: `services/partita.py` `is_third_party`, `require_third_party`, `require_third_party_weighing`, `OwnPartitaNotSupported` (409 `own_partita_not_supported`); usate da `molenda.py`, `credits.py`, `views/pricing.py`, `portal.py`, `receipts.py`, `notices.py`, `compliance.py`.
- Prezzo: `services/weighings.validate` non fissa `applied_price_per_kg` per `own`; ricavi `services/analytics.py` filtrano `ACCOUNT_THIRD_PARTY`.
- SIAN: `services/sian/sources.py` `own_batch_spec` (B3, B0+B2; `batch:<id>:B1` mai), `own_ticket_origin`, `taking_over_note`; controllo `olive_stock_non_negative` (B3 senza A1, P-04).
- Analisi dell'olio del frantoio: da 2bfabc12 `services/quality.analyses` con `owner=mill` comprende i campioni delle partite `account=own`, e `_subject_matches` li accetta per la classificazione dell'olio del frantoio nella botte della molitura (prima `analysis_subject_mismatch`).
- UI: `features/purchases/OwnPartiteTab.jsx` (da 9f29a0ae le olive delle partite, della scelta `own-partita-target` e dei messaggi `purchases.partite.created` e `attached` passano da `intakeKgText`, tre decimali come le assunzioni libere, prima `kgText` con due, R30; l'annullamento è quello della coda, `queue.enqueued` con `event_id`, descrizione `purchases.partite.undo`, da 01c71bd9 «Annulla l'inserimento della partita n. …»; da 5882bcf7 la creazione passa da `withUndo` di `lib/undoStore.js`, che toglie l'annullamento precedente mentre la richiesta è in corso e lo rimette se è rifiutata), `OwnDestinationField.jsx` (montato da `features/stock/MillingDestinationField.jsx`, capability `milling.destination`).
- Test: `test_own_partita.py`, `test_purchases.py` (P-03, P-04, P-05, `test_the_milling_of_an_own_partita_needs_a_tank_of_the_mill`), `test_own_account_edits_bulk_sales.py`; E2E `tests/e2e/purchases.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` H0-1, H0-4, §1.2 punto 5; deviazioni accettate in `revisione-dominio-ondata-h.md` («B2 più O0 al posto di B1», `tank_reserved_mismatch` solo avviso). Scelta provvisoria 21. Domanda esterna Q-H-ICQRF-3 (B3 per partita o B0 giornaliero).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16 | La scelta si chiama «B0 poi B1 o B2», ma il codice non registra mai B1 (deviazione accettata: B2 più O0). Chi legge la regola si aspetta B1. | Rinominare la scelta, per esempio «B0 poi B2 (classificazione con O0)». |
| X2 | R13 | Botte riservata ai clienti: alla molitura è un avviso, all'acquisto di olio (`bulk_oil._reserved_warning`) una conferma con motivo. | Un solo comportamento; da decidere con D3. |
| X3 | R21 | Le olive proprie hanno il numero di ricevuta (documento dell'AP), ma la copia del frantoio non si stampa: `print_receipt` chiede un cliente (`customer_required`). | Permettere la copia del frantoio senza cliente. |
| X4 | R5, R28 | Da 0ed5aac le partite dei clienti confrontano la denominazione senza maiuscole (`partita.group_identity`, `services/partita.py:91-95`), ma `purchases._check_groups` (`services/purchases.py:1288-1290`) usa ancora `partita_group_key`, che le distingue: la stessa DOP scritta in due modi è rifiutata con `invalid_partita` solo nelle partite del frantoio. Lo stesso in `bulk_oil.py:313` e `stock.py:301`. **Risolta in 55b71553 il 29/12/2026**: `_check_groups` usa `group_identity` (R28); gli altri due punti leggono solo la provenienza e non confrontano gruppi. | Usare `group_identity` anche in `_check_groups`. |

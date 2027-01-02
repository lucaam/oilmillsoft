---
id: UC-FIS-03
titolo: Seguire la fattura allo SdI - ricevute, scarti e note di credito
area: Fatture elettroniche e registratore telematico
attori: [Ufficio, Amministrazione]
revisori: [Amministrazione]
stato: da revisionare
versione: 7
aggiornato: 2026-12-31
codice: 8299aad4
---

# UC-FIS-03 · Seguire la fattura allo SdI: ricevute, scarti e note di credito

## In breve
Dopo che l'ufficio ha caricato la fattura sul portale ([UC-FIS-01](UC-FIS-01-fattura-elettronica.md)), lo SdI risponde con una ricevuta: consegnata, non consegnata oppure scartata. L'ufficio scarica le ricevute dal portale e le importa nel gestionale, che aggiorna lo stato della fattura.

Una fattura scartata si corregge e si rigenera con lo stesso numero, oppure si annulla e se ne fa una nuova. Una fattura emessa si annulla solo con una nota di credito. Qui ci sono anche la copia di cortesia per il cliente e la conservazione dei file.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): importa le ricevute, rigenera le fatture scartate, stampa e consegna la copia di cortesia.
- **Amministratori**: preparano le note di credito e annullano le fatture scartate.
- Ogni giorno in cui si caricano fatture sul portale, e quando arriva uno scarto.

## Prima di iniziare
- La fattura è generata e il suo file è stato caricato sul portale ([UC-FIS-01](UC-FIS-01-fattura-elettronica.md)).
- Le ricevute sono scaricate dal portale come file XML, oppure firmati (.p7m).

## Come si svolge
**Importare le ricevute**
1. In «Fatture elettroniche» l'ufficio sceglie «Importa ricevute SdI» (o «Importa ricevuta» dentro una fattura).
2. Sceglie o trascina i file, al massimo 50 per volta, e conferma.
3. Il sistema trova la fattura di ogni ricevuta e ne mostra il nuovo stato: «Consegnata», «Non consegnata (emessa)» o «Scartata dallo SdI».

**Fattura scartata**
1. Nella scheda «Esiti e scarti» l'ufficio apre la fattura e legge gli errori dello scarto.
2. Corregge i dati sbagliati nell'anagrafica del cliente o nei dati del frantoio.
3. Sceglie «Rigenera e reinvia»: nasce un nuovo file con lo stesso numero e la stessa data, da caricare di nuovo sul portale.
4. Se la fattura non va reinviata, un amministratore sceglie «Annulla dopo lo scarto» con un motivo; poi, dalla fattura annullata, l'ufficio sceglie «Emetti la fattura sostitutiva»: si apre la nuova fattura dello stesso cliente e della stessa origine, già collegata a quella scartata (R19, R36). Una nuova fattura preparata da «Nuova fattura» la cita da sola, se è una sola (R35).

**Nota di credito**
1. Su una fattura consegnata o non consegnata, un amministratore sceglie «Nota di credito», scrive il motivo e, se vuole, la data.
2. Nasce una bozza con tutte le righe della fattura precedute da «Storno:».
3. La nota si genera, si scarica e si invia come una fattura; quando lo SdI la consegna, la fattura originale risulta «Stornata da nota di credito».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | L'ufficio ha firmato il file prima di caricarlo (.p7m) | La ricevuta si abbina lo stesso; l'impronta non si può confrontare e il sistema lo dice con un avviso. |
| V2 | Arriva la ricevuta di un file vecchio, dopo una rigenerazione | Si conserva, ma lo stato della fattura non cambia. |
| V3 | Mancata consegna: il cliente non ha codice né PEC validi | La fattura è emessa e messa a disposizione nell'area riservata del cliente; va consegnata la copia di cortesia. |
| V4 | La ricevuta arriva prima che l'ufficio abbia segnato la fattura come inviata | Lo stato cambia lo stesso; la data di invio diventa quella della ricevuta. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Le ricevute si importano solo a mano, file XML o .p7m: al massimo 50 per volta e 10 MB per file. | Blocco |
| R2 | Ogni ricevuta si abbina alla fattura dal nome del file inviato. Un file firmato dall'ufficio (.p7m) vale come il file stesso. | Calcolo |
| R3 | Una ricevuta senza l'impronta del file inviato viene rifiutata: «… senza l'impronta (Hash) del file inviato: non si abbina a una fattura.» | Blocco |
| R4 | Una ricevuta con un'impronta diversa da quella del file viene rifiutata; per un file firmato dall'ufficio è accettata con un avviso. | Blocco |
| R5 | La stessa ricevuta non si importa due volte: «Ricevuta già importata.» | Blocco |
| R6 | Ricevuta di consegna: la fattura diventa «Consegnata». | Automatico |
| R7 | Mancata consegna: la fattura diventa «Non consegnata (emessa)» ed è da consegnare la copia di cortesia. | Automatico |
| R8 | Notifica di scarto: la fattura diventa «Scartata dallo SdI», con l'elenco degli errori e la data della notifica. | Automatico |
| R9 | Solo una fattura «Consegnata» o «Non consegnata (emessa)» certifica le sue partite, le vendite e gli incassi. Una scartata no. | Automatico |
| R10 | Le ricevute che riguardano la pubblica amministrazione o le fatture ricevute (esito, decorrenza termini, attestazione e simili) vengono rifiutate. | Blocco |
| R11 | Una ricevuta di un file precedente si conserva con l'avviso «La ricevuta riguarda un file precedente (…): lo stato non cambia.» | Avviso |
| R12 | Una ricevuta che contraddice lo stato della fattura (per esempio una consegna di una fattura già scartata) viene rifiutata. | Blocco |
| R13 | «Rigenera e reinvia» vale solo per una fattura scartata: nuovo file con lo stesso numero e la stessa data. | Blocco |
| R14 | Rigenerando si correggono solo i dati del cliente e del frantoio letti in quel momento: righe, importi, data e serie restano quelli della fattura. | Calcolo |
| R15 | Se si rigenera più di 5 giorni dopo la notifica dello scarto compare «Reinvio dopo … giorni dallo scarto…: oltre 5 giorni verifica con il commercialista.» | Avviso |
| R16 | «Annulla dopo lo scarto» vale solo per una fattura scartata e lo fanno solo gli amministratori, con un motivo da 10 a 200 caratteri. | Permesso |
| R17 | Annullata dopo lo scarto, la fattura diventa «Annullata dopo lo scarto», il suo documento fiscale si annulla e le partite e le vendite si possono fatturare di nuovo. | Automatico |
| R18 | Il numero della fattura annullata dopo lo scarto non si riusa: la nuova fattura prende il numero successivo della serie. | Calcolo |
| R19 | La nuova fattura cita la fattura scartata che sostituisce. Nel file la causale dice «Emessa in sostituzione della fattura n. … del … scartata dallo SdI». Nella scheda la nuova mostra «Sostituisce:» e la scartata «Sostituita da:», con il collegamento. | Registro · cambiata il 29/12/2026 |
| R20 | Una fattura emessa si annulla solo con una nota di credito: dai documenti fiscali non si annulla. | Blocco |
| R21 | La nota di credito la preparano solo gli amministratori, con un motivo da 10 a 200 caratteri che diventa la causale. | Permesso |
| R22 | La nota di credito si fa solo su una fattura «Consegnata» o «Non consegnata (emessa)». | Blocco |
| R23 | La nota di credito riporta tutte le righe e tutti gli importi della fattura: non se ne possono togliere né cambiare gli importi. | Calcolo |
| R24 | Una fattura ha una sola nota di credito, salvo che quella precedente sia stata annullata dopo uno scarto. | Blocco |
| R25 | Le autofatture non hanno la nota di credito: «La rettifica di un'autofattura non è ancora gestita.» | Blocco |
| R26 | La nota di credito non può avere una data precedente a quella della fattura. | Blocco |
| R27 | La nota di credito va nella serie della fattura se quella serie numera le note di credito, altrimenti nella serie A: la nota di una fattura differita (serie D) va in A. | Calcolo |
| R28 | Quando la nota di credito è consegnata o messa a disposizione, la fattura originale si annulla con il numero e la data della nota: partite e vendite si possono fatturare di nuovo. | Automatico |
| R29 | Una nota di credito in bozza, generata, inviata o scartata non storna ancora nulla. | Automatico |
| R30 | La «Copia di cortesia PDF» si stampa per ogni fattura generata; dice di essere priva di valore fiscale; non si salva e si ristampa sempre uguale. | Automatico |
| R31 | La copia va consegnata quando il cliente non ha codice destinatario né PEC, per ogni autofattura (al produttore) e dopo una mancata consegna. | Automatico |
| R32 | «Copia consegnata» registra la consegna una sola volta; il filtro «Copie di cortesia da consegnare» elenca quelle mancanti. | Registro |
| R33 | La fattura mostra fino a quando vanno conservati i suoi file: la data della fattura più gli «Anni di conservazione dei file». Il gestionale non cancella mai i file. | Registro · configurabile |
| R34 | La conservazione a norma non la fa il gestionale: la fa l'intermediario o l'Agenzia delle Entrate. | Registro |
| R35 | La nuova bozza si collega da sola alla fattura scartata quando il cliente ne ha una sola «Annullata dopo lo scarto», non ancora sostituita, dello stesso genere (una fattura per una fattura, un'autofattura per un'autofattura, mai una nota di credito), con le stesse partite, vendite o acquisti. Con due o più, o per una fattura «Libera», la bozza nasce senza collegamento. Per chi non vede le liquidazioni dei soci una fattura per conto di un socio non conta. | Automatico · cambiata il 29/12/2026 |
| R36 | In «Nuova fattura» il campo facoltativo «Sostituisce la fattura annullata» propone le fatture del cliente in stato «Annullata dopo lo scarto» e non ancora sostituite, dello stesso genere (una fattura per una fattura, un'autofattura per un'autofattura), mai una nota di credito né una fattura per conto dei soci. Il campo compare solo se il cliente ne ha. Su una fattura «Annullata dopo lo scarto» non ancora sostituita c'è «Emetti la fattura sostitutiva». Si sostituisce solo una fattura «Annullata dopo lo scarto»: una «Scartata dallo SdI» va prima annullata («Si sostituisce solo una fattura annullata dopo lo scarto dello SdI.»). Il programma rifiuta anche una fattura di un altro genere («Una fattura si sostituisce con un documento dello stesso tipo, mai con una nota di credito.»), una fattura per conto dei soci per chi non vede le liquidazioni (come se non esistesse) e una fattura già sostituita, anche da una bozza nata nello stesso momento: «La fattura scartata è già sostituita da un'altra.» | Blocco · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R37 | Una bozza che sostituisce una fattura resta del cliente di quella fattura: nella bozza il cliente non si cambia, e sotto il campo si legge «Sostituisce la fattura …: il cliente resta il suo.». Il programma rifiuta comunque un cambio di cliente («La fattura da sostituire è di un altro cliente.»). Per un altro cliente si fa un'altra bozza. | Blocco · cambiata il 30/12/2026 |

## Esempio
La fattura A/12 del 3/12 è scartata il 4/12 perché il CAP del cliente è sbagliato. L'ufficio corregge il CAP nella scheda del cliente e il 6/12 sceglie «Rigenera e reinvia»: il nuovo file è sempre A/12 del 3/12. Se lo facesse il 10/12 vedrebbe l'avviso dei 6 giorni dopo lo scarto.

Se invece l'importo era sbagliato, un amministratore sceglie «Annulla dopo lo scarto»: la A/12 resta «Annullata dopo lo scarto» e la nuova fattura sarà, per esempio, la A/15. Se la nuova bozza fattura la stessa partita, nasce collegata (R35): la A/15 mostra «Sostituisce:» con il collegamento alla A/12 del 3/12, e il suo file dice «Emessa in sostituzione della fattura n. A/12 del 03/12/2026 scartata dallo SdI».

## Che cosa resta registrato
- Ogni ricevuta, con il tipo, la data, l'identificativo SdI, gli errori dello scarto e il file originale.
- Ogni file generato della fattura, con quale è quello attuale.
- La consegna della copia di cortesia, con chi e quando.
- Nel «Registro attività»: ricevute importate, rigenerazioni, annullamenti dopo lo scarto con il motivo, note di credito, copie stampate e consegnate.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Anni di conservazione dei file» (Regole amministrative › Fatturazione elettronica) | 10 (da 1 a 30) | La data mostrata in R33 |
| «Adattatore della fattura elettronica» (Regole amministrative › Fatturazione elettronica) | manual_xml_v1 | Le ricevute si importano a mano (R1) |

## Casi d'uso collegati
- [UC-FIS-01 · Emettere una fattura elettronica](UC-FIS-01-fattura-elettronica.md): come nasce la fattura.
- [UC-PAG-05 · Registrare i documenti fiscali](../pagamenti/UC-PAG-05-documenti-fiscali.md): il documento fiscale che la fattura certifica.
- [UC-PAG-06 · Riconciliare](../pagamenti/UC-PAG-06-riconciliazione.md): le partite che tornano non certificate dopo uno scarto o una nota di credito.
- [UC-PRO-05 · Vendere al banco](../prodotto/UC-PRO-05-vendita-banco.md): una vendita al banco fatturata si annulla solo dopo la nota di credito.
- [UC-CTR-05 · Archivio dei documenti](../controllo/UC-CTR-05-archivio-documenti.md): dove stanno file e ricevute.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Vi capita di dover stornare solo una parte di una fattura (uno sconto, una voce sbagliata)? | Amministrazione | Oggi la nota di credito storna sempre tutta la fattura (R23, R24). |
| D2 | Il programma ora fa così (R19, R35, R36): la nuova fattura cita da sola quella scartata quando ne fattura le stesse partite o vendite, e la si può anche scegliere a mano, per esempio per una fattura «Libera», o partire da «Emetti la fattura sostitutiva». Va bene? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 48 del piano di ripresa): il titolare può cambiarla. La nuova prende un altro numero (R18). Prima la scelta a mano non era in nessuna pagina. |
| D3 | Le ricevute le scaricate dal portale come XML o come file firmati .p7m? Firmate le fatture prima di caricarle? | Amministrazione | Con i file firmati l'impronta non si controlla (R4). |
| D4 | Ai privati senza PEC come consegnate la copia di cortesia: stampata o per email? | Ufficio | Il sistema registra solo che è stata consegnata (R32). |
| D5 | Vi è capitato di dover correggere un'autofattura della molenda o di un acquisto? | Amministrazione | Oggi non si può (R25). |
| D6 | Avete già un servizio di conservazione a norma delle fatture (intermediario o Agenzia delle Entrate)? | Titolare | Il gestionale tiene i file ma non li conserva a norma (R34). |
| D7 | Il programma ora fa così (R36): si sostituisce solo una fattura «Annullata dopo lo scarto»; una «Scartata dallo SdI» la annulla prima un amministratore. Va bene? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 48 del piano di ripresa): il titolare può cambiarla. Finché non è annullata, la fattura scartata si può ancora correggere e reinviare con lo stesso numero (R13). |

<!-- tecnico -->
## Riferimenti tecnici
- Ricevute: `services/einvoicing/issue.py` `import_receipt` (abbinamento per `NomeFile` tramite `EInvoiceTransmission.file_name`, `receipts.signed_file_name`, esiti `RECEIPT_STATUS` RC/MC/NS, `receipt_hash_missing`, `receipt_hash_mismatch`, `receipt_hash_signed_file`, `receipt_duplicate` per sha256, `receipt_for_previous_file`, `receipt_state_conflict`, `rejected_at` dalla `DataOraRicezione`; da b5680022 una ricevuta che cambia lo stato blocca, dopo la fattura, i clienti, gli incassi, le partite, i crediti e il documento fiscale, e solo dopo aggiorna le voci di riconciliazione, `_refresh_after`, come `credits.void_document`); parser `services/einvoicing/receipts.py` e `xmlsafe.py` (NE, DT, AT, EC, SE, MT: `receipt_kind_not_supported`); limiti `ReceiptsUploadView` (50 file) e `archive.max_bytes` (`OILMILL_PROTECTED_FILE_MAX_BYTES`, 10 MiB).
- Scarti: `issue.regenerate` (`checks(regenerate=True)`, `RESEND_DAYS = 5`), `issue.discard` (`credits.void_document(..., allow_sdi=True)`, `void_kind=entry_error`).
- Sostituzione (c7dddec): `drafts._replaced` (`services/einvoicing/drafts.py:1076`, `BILLED_FIELDS` riga 1055: partite, righe di sfuso, olive e olio acquistati, assegnazioni dei soci, più `byproduct_sale_id` e `retail_sale_id`; `_not_replaced` ignora le sostitute a loro volta `discarded`), chiamato da `drafts.create`; codici 400 `invalid_id`, `replaces_customer_mismatch`, 409 `replaces_not_discarded`, `already_replaced`. Da 632e9683 `_replaced` legge l'originale sotto lock (`_locked_original`), risponde 400 `invalid_id` prima di ogni altro controllo per una fattura che l'utente non vede (`_hidden`, riga 1067, con `sees_member_invoices` da cc065eeb), 400 `replaces_kind_mismatch` per una TD04 o un `self_invoice` diverso (riga 1090), e il collegamento automatico esclude TD04, l'altro genere e, senza `cooperative.settlement`, le fatture `member_settlement`; vincolo `uq_einvoice_live_replacement` (migrazione 0149). `update` rifiuta il cambio di cliente di una bozza che sostituisce con 400 `replaces_customer_mismatch {field: customer_id}` (ac21482a). Righe di `/einvoices/` con `replaced_by_id` e `replaceable`, azione `replace` nel dettaglio (`views/einvoicing.py:135-155`, `_replaceable`, 3b0c0245): da 800b1373 la UI li legge (`loadReplaceable`, `einvoicingApi.js:141-144`, `replaceable` delle righe senza leggere ogni fattura; «Emetti la fattura sostitutiva» con l'azione `replace`, `EInvoiceFlyout.jsx:170`), e `isReplaceable` non c'è più; `replaces_kind_mismatch` si legge in `einvoicing.codes.replaces_kind_mismatch`; il cliente di una bozza con `replaces` è bloccato con `einvoicing.detail.customer_of_replaced` (`EInvoiceFlyout.jsx:431-433`); `replaces_id` nell'audit `einvoice.draft_created`; causale in `issue._causale` (`issue.py:319-322`); payload `replaces` e `replaced_by` (`views/einvoicing.py:227-228`). UI (c07bd7f0, 1b899d34): `NewEInvoiceFlyout.jsx` invia `replaces_id` scelto tra `loadReplaceable` (`status=discarded` del cliente, senza TD04, `replaceable`) dello stesso `self_invoice` e senza `MEMBER_SOURCES` (righe 151-158, 197), con il rifiuto sotto il campo; `EInvoiceFlyout.jsx` offre «Emetti la fattura sostitutiva» (riga 595) per una fattura con l'azione `replace` delle `SOURCES`, solo con `einvoice.issue`; mostra i collegamenti in `EInvoiceSections.jsx:279-281`.
- Note di credito: `drafts.credit_note` (`credit_note_requires_original`, `credit_note_customer_mismatch`, `credit_note_self_invoice_not_supported`, `original_not_issued`, `already_credited`), `issue._void_corrected` (`fiscal_cancellation`), `drafts.live_invoices`/`credited`; azioni in `views/einvoicing._actions`.
- Copia di cortesia: `services/einvoicing/courtesy.py`, `issue.courtesy_copy_required`, `courtesy_copy_done`; conservazione `issue.retention_until`, policy `einvoice_retention_years`.
- Permessi: `einvoice.issue` (STAFF) per ricevute, rigenerazione, copia; `einvoice.void` (ADMINS) per `credit-note/` e `discard/`; `credits.void_document` rifiuta i documenti SdI con `einvoice_credit_note_required`.
- UI: `features/einvoicing/EInvoiceFlyout.jsx`, `ReceiptsUploadModal.jsx`, `EInvoiceSections.jsx`; etichette `einvoicing.detail.*`, `einvoicing.receipts_upload.*`, `einvoicing.links.*`.
- Test: `apps/backend/oilmill/tests/test_einvoice_receipts.py`, `test_einvoicing.py` (F-05, F-10, F-11), `test_einvoicing_invariants.py`; E2E `tests/e2e/einvoices.spec.js` (nota di credito, rigenera e annulla, .p7m).
- Specifiche: `docs/specs/parere-ondata-g.md` §3.4, §3.5 (circ. 13/E/2018 sui 5 giorni da riscontrare); punti aperti `piano-ripresa.md` §6 (ricevute .p7m F-7; ondata H: manca la nota di credito dell'autofattura dei soci). Domande per il commercialista: reinvio oltre i 5 giorni, conservazione.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R19 | `EInvoice.replaces` non viene mai valorizzato fuori dai test (`tests/test_einvoicing.py`): la causale «Emessa in sostituzione della fattura … scartata dallo SdI» (`issue._causale`) e le voci «Sostituisce» / «Sostituita da» della UI non compaiono mai. **In parte risolta in c7dddec il 29/12/2026**: R19, R35, R36. Va oltre la proposta: oltre a `replaces_id` esplicito, il collegamento automatico quando la scartata è una sola; da confermare con D2. Resta che la pagina «Nuova fattura» non permette di indicarla a mano (`NewEInvoiceFlyout.jsx` non invia `replaces_id`). **Risolta in c07bd7f0 il 29/12/2026** (con 1b899d34): R36, da confermare con D2. | Permettere di indicare la fattura scartata quando si crea la nuova bozza; da decidere con D2. |
| X2 | R23, R24 | `credit_note` copia tutte le righe, `update` le rifiuta (`lines_not_editable`) e `already_credited` impedisce una seconda nota: uno storno parziale non è possibile. | Righe e importi modificabili nella bozza TD04 e più note fino al totale; da decidere con D1. |
| X3 | R25 | Nessuna rettifica per le autofatture (AF, AS): `credit_note_self_invoice_not_supported`. Già noto in `piano-ripresa` §6 per i soci. | Da valutare con D5 e il commercialista. |

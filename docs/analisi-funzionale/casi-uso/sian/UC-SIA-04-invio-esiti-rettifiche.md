---
id: UC-SIA-04
titolo: Inviare, registrare l'esito, rettificare e annullare
area: Registro SIAN
attori: [Amministrazione, Titolare]
revisori: [Amministrazione]
stato: da revisionare
versione: 13
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-SIA-04 · Inviare, registrare l'esito, rettificare e annullare

## In breve
Le registrazioni confermate partono verso il SIAN in un file. Oggi il gestionale **non** parla direttamente con il SIAN e non ha ancora il tracciato ufficiale: genera un file provvisorio che l'amministrazione usa per inserire le operazioni a mano sul portale SIAN. Poi segna il file come caricato e registra l'esito di ogni riga, con il numero dell'operazione SIAN. Una riga inviata non si modifica più: si corregge con una **rettifica** o si cancella con un **annullamento**, collegati alla riga originale.

## Chi lo fa e quando
- **Amministratori e titolare** (i ruoli di «Chi conferma»): generano il file, lo scaricano, lo segnano caricato, importano l'esito, creano le rettifiche, registrano le operazioni fatte a mano sul portale.
- **Ufficio**: vede gli invii e gli esiti, non li gestisce.
- Ogni giorno o ogni pochi giorni, entro il termine di 6 giorni ([UC-SIA-05](UC-SIA-05-scadenze.md)).

## Prima di iniziare
- Righe «Confermata» nella scheda «Confermate» ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md)).
- L'accesso al portale SIAN del frantoio.

## Come si svolge
1. In «Confermate» si selezionano le righe e si preme «Genera file»; il sistema chiede conferma («Generare il file con le righe selezionate (N)? Dopo l'esportazione si correggono solo con una rettifica.»). Se una riga non supera i controlli dell'invio, il file non nasce e il messaggio dice quali righe e perché (R37).
2. In «Invii ed esiti» compare l'invio, «Generato»: si preme «Scarica» e si ottiene il file.
3. Si inseriscono le operazioni sul portale SIAN, poi si preme «Caricato sul portale».
4. Quando il SIAN risponde, «Importa esito»: riga per riga («Acquisita», «Acquisita con errori», «Respinta», «In lavorazione», con il «Numero SIAN» e il messaggio) oppure caricando il file degli esiti.
5. Le righe acquisite mostrano il numero SIAN nella scheda «Inviate».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il SIAN respinge una riga | Nasce da sola una nuova revisione in bozza con il motivo «Respinta dal SIAN: …», da correggere e confermare di nuovo. |
| V2 | Dopo l'invio cambia il fatto (per esempio l'olio viene corretto) | Nasce da sola una rettifica in bozza, con il motivo della correzione. |
| V3 | Dopo l'invio il fatto sparisce (movimento stornato, consegna annullata, destinazione cambiata) | Nasce da solo l'annullamento in bozza, con le quantità dell'originale. |
| V4 | Va corretto un documento o una nota di una riga inviata | «Rettifica» a mano dalla riga, poi si correggono documento e note nella nuova bozza. |
| V5 | Un'operazione è stata scritta direttamente sul portale (per esempio durante un guasto) | «Registrata a mano» dalla riga, o «Registra a mano» dalla pagina, con il numero SIAN. |
| V6 | Sul portale è stata fatta una classificazione o un'operazione generica che nel gestionale non c'è | «Registra a mano» › «Senza un fatto del gestionale» (T10, O0, T11, O1 o Z). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Nel file vanno solo righe «Confermata», fino a 500 per volta: «Si esportano solo righe confermate». | Blocco |
| R2 | Al momento del file i controlli dell'invio si ripetono ([UC-SIA-06](UC-SIA-06-controlli.md) R8, R9, R31, R33): se una riga non supera uno di quelli che sono un blocco, non nasce nessun file. | Blocco · cambiata il 29/12/2026 |
| R3 | Le righe del file passano a «Esportata» e non si modificano più. | Automatico |
| R4 | Il file è nel «Formato provvisorio, non ufficiale»: uno ZIP con un file di istruzioni, le operazioni, i soggetti e i recipienti. Non è il tracciato ufficiale del SIAN. | Automatico · configurabile |
| R5 | Il nome del file contiene il codice dello stabilimento, data, ora e numero dell'invio, mai dati dei clienti. | Automatico |
| R6 | Le righe del file sono in ordine di data e di numero di registrazione interno. | Calcolo |
| R7 | Il file contiene nome, CUAA o codice fiscale, comune e provincia di ogni soggetto che nomina: clienti conto terzi, fornitori e acquirenti del conto proprio, ditte delle uscite di sansa, committenti (R8, R36). | Registro · cambiata il 29/12/2026 |
| R8 | Nel file il soggetto c'è anche per le righe che non sono di un cliente conto terzi: il fornitore di A1-A3 e C0-C2, l'acquirente di S1-S3, il deposito di S5 (conto proprio) e la ditta delle uscite di sansa del frantoio (G3, G4). Questi soggetti sono anche nell'elenco dei soggetti del file. | Calcolo · cambiata il 29/12/2026 |
| R9 | «Scarica» lo possono fare solo i ruoli di «Chi conferma»; ogni scaricamento resta nel registro attività. | Permesso |
| R10 | Un file generato non si può ritirare: le sue righe restano «Esportata». | Blocco |
| R11 | «Caricato sul portale» si segna una volta sola; da quel momento il ritardo si misura su quel giorno. | Blocco |
| R12 | L'esito si importa solo dopo «Caricato sul portale»: «Segna prima l'invio come caricato sul portale». | Blocco |
| R13 | Una riga «Acquisita» o «Acquisita con errori» ha sempre il numero dell'operazione SIAN. | Blocco |
| R14 | «In lavorazione» non cambia nulla; l'esito si può importare di nuovo più tardi. | Automatico |
| R15 | Il file degli esiti è al massimo di 2 MB e deve avere l'intestazione prevista. | Blocco |
| R16 | L'importazione è tutta o niente: se una riga non è dell'invio, nulla cambia. | Blocco |
| R17 | Una riga che ha già un esito non ne riceve uno diverso: «La riga ha già un esito diverso». | Blocco |
| R18 | L'invio prende lo stato del file: «Acquisito», «Acquisito con errori», «Respinto» o «In lavorazione», dalle righe o come indicato. | Calcolo |
| R19 | Una riga inviata non si modifica: «La riga è inviata: non si modifica, si corregge con una rettifica». | Blocco |
| R20 | La «Rettifica» a mano si fa solo se il fatto c'è ancora: nasce una nuova revisione in bozza con i valori attuali del fatto. | Permesso |
| R21 | La rettifica chiede un motivo da 10 a 300 caratteri. | Conferma |
| R22 | C'è una sola revisione aperta per volta: «La riga ha già una revisione successiva». | Blocco |
| R23 | Un annullamento non si chiede a mano finché il fatto esiste: si storna il fatto e l'annullamento nasce da solo. | Blocco |
| R24 | L'annullamento porta le quantità della riga originale, mai 0 kg. | Calcolo |
| R25 | Se il fatto torna come era già registrato, la rettifica ancora aperta si annulla da sola. | Automatico |
| R26 | Se il fatto torna dopo un annullamento già inviato, nasce un nuovo inserimento. | Automatico |
| R27 | Una rettifica fatta a mano si può confermare e inviare anche se nessun valore è cambiato. | Calcolo |
| R28 | Rettifiche e annullamenti chiedono la conferma di due utenti diversi ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R28). | Conferma · configurabile |
| R29 | Rettifiche e annullamenti vanno nel file solo dopo che la riga originale è «Acquisita» con il numero SIAN; il file riporta quel numero. | Blocco |
| R30 | «Registrata a mano» su un fatto: la riga aperta diventa «Acquisita» (con i quattro occhi, prima «Attende la seconda conferma», R32) con il numero SIAN (al massimo 40 caratteri), la data (non futura, al massimo un anno fa) e il motivo. | Permesso · cambiata il 02/01/2027 |
| R31 | Non si registra a mano una registrazione già inviata: «La registrazione è già inviata». | Blocco |
| R32 | La registrazione a mano passa dai controlli bloccanti: se uno non passa è rifiutata con «La riga non supera i controlli bloccanti: correggi quelli indicati e riprova.», e ogni avviso va accettato con «Accetta gli avvisi e registra». Con i quattro occhi accesi resta «Attende la seconda conferma», con «Registrazione a mano da accettare», finché un altro utente non la conferma: la finestra dice «Registrazione a mano in attesa: la accetta la conferma di un altro utente (quattro occhi).», il dettaglio della riga «Registrata a mano da … (…): la accetta la conferma di un altro utente.»; chi l'ha scritta la può riscrivere, mai accettare. Se il termine è scaduto, la scadenza è sempre un avviso, anche quando le regole bloccano le scadenze: chiede il motivo del ritardo, senza un motivo già scelto. | Blocco · scelta provvisoria · cambiata il 02/01/2027 |
| R33 | «Senza un fatto del gestionale» si registrano solo T10, O0 (classificazione), T11, O1 (cambio di categoria) e Z (operazione generica): T10 e T11 con il cliente, O0 e O1 senza; la Z con le note. Una classificazione o un cambio di categoria senza un fatto (T10, O0, T11, O1) vuole la sua analisi, come la bozza di una molitura. | Blocco · cambiata il 02/01/2027 |
| R34 | Queste righe contano nella giacenza del registro come le altre, e si annullano con una «Rettifica» di annullamento. La riga di annullamento che ne nasce non offre «Registrata a mano»: non ha un fatto del gestionale a cui legarsi. | Calcolo · cambiata il 30/12/2026 |
| R35 | Una registrazione confermata non va nel file se, nel frattempo, la correzione dell'olio della sua partita aspetta ancora la seconda conferma: con «Correzioni dell'olio della partita» a «Blocco», come all'inizio, il file non nasce («Alcune righe non superano i controlli dell'esportazione.») finché la correzione aspetta. Con «Avviso» la riga parte con il valore vecchio. | Blocco · configurabile · cambiata il 29/12/2026 |
| R36 | In una vendita di olio sfuso consegnata a un destinatario diverso dall'acquirente (triangolazione), il soggetto è il destinatario e la colonna del committente riporta l'acquirente, con il suo codice soggetto SIAN o, se manca, con il suo CUAA; anche il committente è nell'elenco dei soggetti del file. Nelle altre righe il committente resta vuoto. | Calcolo · cambiata il 29/12/2026 |
| R37 | Quando il file non nasce, il messaggio «Alcune righe non superano i controlli dell'esportazione.» elenca ogni riga esclusa (codice, soggetto, data e partita) con «Apri», e sotto ciascuna i controlli non superati con la loro spiegazione. | Blocco |
| R38 | Per «Correzioni dell'olio della partita» la spiegazione è «Si conferma o si annulla dalla partita nella coda.», con «Apri la coda»; lo stesso nei controlli della riga ([UC-SIA-06](UC-SIA-06-controlli.md)). | Avviso |
| R39 | In «Invii ed esiti» ogni invio nomina il suo formato come le regole del Registro SIAN, per esempio «CSV per la revisione e l'inserimento a mano», con sotto la versione («Versione 0») e il segno «Provvisorio» se non è il tracciato ufficiale. Un formato che il programma non conosce si legge «Formato non riconosciuto». | Registro |
| R40 | «Registrata a mano sul portale» su un fatto si lega a un fatto del gestionale. Aperta dal dettaglio della riga, dalla «Riconciliazione» o dai «Fatti senza riga» (R41), il fatto è già indicato a parole, per esempio «Molitura #12 · T0A», e non si cambia. Da «Registra a mano» › «Su un fatto del gestionale» si sceglie in «Fatto del gestionale», cercandolo tra i fatti senza riga per codice, cliente, fornitore, botte, lotto o partita («Altri fatti (N di M)» quando sono di più, «Nessun fatto senza riga trovato» quando non ce n'è): nessuna chiave si scrive più. La ricerca guarda la campagna in corso; per un fatto più vecchio si parte dalla scheda «Fatti senza riga» con il filtro «Dal». Senza, la registrazione non parte: «Indica sorgente, numero SIAN, una data non futura e un motivo da 10 a 300 caratteri.» | Blocco · scelta provvisoria · cambiata il 02/01/2027 |
| R41 | La scheda «Fatti senza riga» del «Registro SIAN» elenca i fatti del gestionale senza una riga da registrare, per chi legge il registro: il fatto a parole, la quantità, il soggetto (il numero cliente, o «Frantoio (conto proprio)», mai il nome) e il motivo, «Nessuna riga», «Riga scartata», «Riga respinta» o «Annullata al SIAN». Si filtra per «Tipo di fatto», «Motivo», «Dal» (vuoto: dall'inizio della campagna), «Al» e «Cerca». Su ogni fatto «Registrata a mano» (per chi conferma le registrazioni, R32) e «Crea la bozza» (per gli amministratori), che dice «Bozza creata per … : la trovi in «Da rivedere».», «… ha già una riga: nessuna bozza creata.» o «… non c'è più o non registra nulla: nessuna bozza creata.». | Permesso · cambiata il 02/01/2027 |

## Esempio
Il 20/11/2026 l'amministratore genera l'invio n. 7 con 3 righe e lo segna caricato il 21/11. Il SIAN acquisisce la T0A del cliente n. 123 (numero 2026/555) e respinge un T6 per la data. Il T6 torna come revisione 1 in bozza, «Respinta dal SIAN: data non valida».

Il 25/11 l'olio della T0A viene corretto da 37,79 a 36,46 kg. Nasce la revisione 1 della T0A: «Rettifica», 36,46 kg, con il motivo della correzione. Serve un secondo amministratore (R28); nel file uscirà con il numero 2026/555 dell'originale (R29).

## Che cosa resta registrato
- **Nelle tabelle del registro, per sempre**: ogni invio con chi l'ha generato, caricato e chi ne ha importato l'esito, l'impronta del file e il file stesso; ogni riga con lo stato, il numero SIAN e il messaggio dell'esito; ogni revisione con il suo motivo e la riga che corregge; per le righe a mano il motivo nel messaggio dell'esito.
- **Nel registro attività, senza scadenza automatica**: chi ha scaricato il file e quando, gli avvisi accettati e il motivo del ritardo alla conferma delle rettifiche, lo «Storico» della riga. Solo un tecnico, a mano, può cancellare le voci di più di 10 anni ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R38, [UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md)).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Formato del file» (Regole amministrative › Registro SIAN) | «CSV per la revisione e l'inserimento a mano · Provvisorio» | R4 |
| «Codice dello stabilimento» (stessa sezione) | vuoto: nel nome del file «stabilimento» | R5 |
| «Chi conferma» (stessa sezione) | Amministratori | R9, R20, R30 |
| «Quattro occhi sulle rettifiche di righe già inviate» (stessa sezione) | acceso | R28 |
| «Correzioni dell'olio della partita» (stessa sezione › Controlli) | «Blocco» | R35 |

## Casi d'uso collegati
- [UC-SIA-02 · Rivedere, correggere e confermare](UC-SIA-02-rivedere-confermare.md): il passo precedente.
- [UC-SIA-05 · Scadenze](UC-SIA-05-scadenze.md): quando una riga è in ritardo.
- [UC-PAG-06 · Riconciliazione](../pagamenti/UC-PAG-06-riconciliazione.md): «Registrata a mano» dai punti aperti della partita.
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il file provvisorio vi basta per inserire le operazioni sul portale? Mancano colonne? | Amministrazione | Il tracciato ufficiale non c'è ancora (R4). |
| D2 | Se generate un file per errore, che cosa volete poter fare? | Amministrazione | Oggi non si ritira (R10): l'unica via è segnarlo caricato e importare un esito. |
| D3 | Stessa scelta di D6 (la registrazione a mano passa dai controlli e, con i quattro occhi, aspetta un altro utente; qui R32): rispondete lì. | Titolare | Una sola domanda per scelta, per non avere risposte diverse sulla stessa cosa. |
| D4 | Per una rettifica fatta a mano, il sistema deve impedire l'invio se nulla è cambiato? | Amministrazione | Oggi parte lo stesso (R27). |
| D5 | Il programma ora fa così (R40): da «Registra a mano» › «Su un fatto del gestionale» il fatto si sceglie cercandolo tra i fatti senza riga, e nessuna chiave si scrive più. Va bene? | Amministrazione | È una scelta provvisoria della specifica dei fatti senza riga (R-d): la conferma il titolare. Prima bisognava scrivere la chiave interna del fatto. |
| D6 | Il programma ora fa così (R32): con i quattro occhi accesi, una registrazione fatta a mano aspetta la conferma di un altro utente, e chi l'ha scritta la può riscrivere ma non accettare. Va bene? | Titolare, Amministrazione | È una scelta provvisoria (scelta 92 del piano di ripresa): la conferma il titolare. |
| D7 | Il programma ora fa così (R32): per una registrazione a mano oltre il termine, la scadenza è sempre un avviso con il motivo del ritardo, anche quando le regole bloccano le scadenze, e nessun motivo è già scelto. Va bene? | Titolare, Amministrazione | È una scelta provvisoria (scelte 93 e 95 del piano di ripresa): la conferma il titolare. L'operazione è già sul portale, e il gestionale deve poterla registrare. |

<!-- tecnico -->
## Riferimenti tecnici
- Invio ed esito: `apps/backend/oilmill/services/sian/submissions.py` (`export`, `download`, `mark_uploaded`, `import_outcome`, `_file_status`, `_original_numbers`, `subjects_of`: i clienti con `sian.names_subject` più i `principal_customer`, commit 8bcde96 e 06c17ae). `services/sian/__init__.names_subject`: `is_third_party`, o codice in `COUNTERPARTY_CODES` (A1-A3, C0-C2, S1-S3, S5) o `POMACE_COUNTERPARTY_CODES` (G3, G4). Controlli dell'esportazione: `checks.export_checks` chiama `_correction_check` (`pending_correction`, con la severità della politica: blocco solo con `block`; commit 79f4f14). Adattatore: `services/sian/adapters/provisional_csv_v0.py` (`OPERATION_COLUMNS`, `operation_row` con soggetto per `names_subject` e `committente` = `principal.sian_subject_code` o `effective_cuaa(principal)`, `file_name`, `parse_outcome`; `adapters/base.py`, registro `adapters/__init__.py`).
- Rettifiche e manuali: `services/sian/review.py` (`rettifica`, `record_manual`, `record_manual_without_fact`, `MANUAL_CODES`), `services/sian/register.py` (`_revision`, `_gone`, `_present`).
- Viste: `GET /api/v1/sian/submissions/` (STAFF), `POST` (policy); `GET …/{id}/file/` (policy, `Cache-Control: no-store`), `POST …/{id}/uploaded/`, `POST …/{id}/outcome/` (policy, multipart o JSON, 2 MB); `POST /api/v1/sian/operations/{id}/rettifica/` `{reason, action}` → 201; `POST /api/v1/sian/operations/manual/`. Errori: `not_confirmed`, `export_check_failed`, `adapter_unavailable`, `already_uploaded`, `not_uploaded`, `invalid_outcome_file`, `outcome_line_unknown`, `outcome_number_required`, `outcome_conflict`, `rettifica_requires_sent`, `rettifica_exists`, `source_missing`, `source_present`, `already_cancelled`, `already_sent`, `sian_number_required`, `concurrent_change`; per la data della registrazione a mano (`review._manual_day`) 400 `date_in_future` se è futura (dal commit 40d71018, prima `invalid_date`) e `invalid_date` se è malformata o più vecchia di un anno. Nessun endpoint per annullare un `SianSubmission`.
- UI: `apps/web-ui/src/features/sian/SianSubmissionsTab.jsx`, `SianOutcomeModal.jsx`, `SianManualModal.jsx`, `SianOperationFlyout.jsx`. Formato del file (commit 24ac8cce): `SianPolicyPanel.adapterLabel` nomina l'adattatore con `sian.adapters.<codice>` («CSV per la revisione e l'inserimento a mano» per `provisional_csv_v0`, «Formato non riconosciuto» per un codice ignoto) e `sian.provisional.badge` se non è ufficiale, al posto di codice e versione. Dal commit 5a253903 il nome viene da `sianApi.adapterName` (`sianApi.js:27`), che usa anche la colonna «Formato» di `SianSubmissionsTab.jsx:104-105` (`sian-submission-format-<id>`, sotto `sian.submissions.adapter_version` «Versione {{version}}»; resta `sian-submission-provisional`). Rifiuto dell'invio (commit 2ea5bdb): `SianOperationsTab.ExportFailure` (`sian-export-failure-<id>`, `sian-export-open-line`, `sian-export-check-<code>` con il `message` del server in italiano e `checkDetail`), `sianApi.lineName`; `OpenQueueButton` (`sian-open-queue`, `QUEUE_PATH = '/queue'`) in `SianChecks.jsx` per `pending_correction`, anche in `ChecksList`; etichetta `sian.checks.pending_correction` «Correzioni dell'olio della partita».
- Test: `apps/backend/oilmill/tests/test_sian_export.py` (P07), `test_sian_outcome.py` (P08), `test_sian_confirm.py` (rettifiche, manuali), `test_sian_drafts.py` (P03, P09); E2E `tests/e2e/sian.spec.js` ADM4-3, ADM4-3b (correzione in attesa all'invio), ADM4-4, ADM4-4b, ADM4-6.
- Esterno: il tracciato S-AGE-ABAA-C3-11002 e le credenziali (piano-ripresa §5 e §7, ICQRF/AGEA).
- Da 111e9e94 (#167): `review.record_manual` passa dai controlli bloccanti (409 `check_failed`) e, con i quattro occhi, lascia la riga `awaiting_second` con `manual_pending` (`register.manual_pending`; accettata dalla conferma di un altro utente, 409 `four_eyes_same_user` allo stesso); la scadenza è un avviso con `deadline_reason` (`_late_reason`, `review.py:547-558`); T10, O0, T11 e O1 senza fatto vogliono l'analisi (R41 e R32, R33). `POST /sian/operations/rebuild/` accetta `{source_key}` (ADMINS, audit `sian.rebuilt`). Da 8299aad4 (#181) la scheda `?tab=facts` e `SianFactPicker.jsx`.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | Registro | **Grave.** Restano in tabelle proprie invii, esiti, revisioni con `correction_reason` e `outcome_message` delle righe a mano; ma il motivo del ritardo e gli avvisi accettati alla conferma di una rettifica, i download del file (che contiene dati personali) e lo «Storico» della riga sono solo in `AuditEvent`, cancellati dopo 30 giorni (`audit_history_days=30`, task `purge-audit-events`). **Risolta in ce8cc93 il 29/12/2026**: gli eventi `sian.*`, compreso `sian.file_downloaded`, sono da conservare e la pulizia notturna non li tocca. Dal commit df7d0430 si cancellano solo a mano, oltre almeno 10 anni solari (`purge_regulatory_audit`, UC-SIA-02 R38). | Vedi [UC-SIA-02](UC-SIA-02-rivedere-confermare.md) X1 e UC-CTR-03: conservare gli eventi `sian.*` o portarli su tabelle proprie. |
| X2 | R8 | `operation_row` (`adapters/provisional_csv_v0.py:175-178`) compila `cuaa_soggetto`, `codice_soggetto_sian` e `denominazione_soggetto` solo con `is_third_party`, e `export` (`submissions.py:79`) mette in `soggetti.csv` solo i clienti delle righe conto terzi. Ma A1-A3, C0-C2, S1-S5 (`sources.py:806`, `974`) e le G3/G4 del frantoio (`pomace_spec`, `sources.py:1384`: `customer_id` è la ditta, `is_third_party=False`) hanno la controparte in `customer` con `is_third_party=False`. `committente` è la costante `""` anche quando `principal_customer_id` c'è (triangolazione). Il controllo `subject_code` (`checks.py:407-430`) intanto pretende quei dati. **Risolta in 8bcde96 e 06c17ae il 29/12/2026**: `operation_row` e `soggetti.csv` nominano la controparte dei `COUNTERPARTY_CODES` e dei `POMACE_COUNTERPARTY_CODES` (`names_subject`), e `committente` è il codice del `principal_customer` (R8, R36). | Esportare soggetto e committente per i `COUNTERPARTY_CODES` e i `POMACE_COUNTERPARTY_CODES`. |
| X3 | R10 | Nessuna azione per ritirare un invio `generated` mai caricato (nessun endpoint, `views/sian.py:268-350` a a7df9405): le righe restano `exported` e, passata la loro scadenza, contano come scadute (`review.due_state`, `review.py:1176`). | Da decidere con D2: un «ritira l'invio» con motivo che riporti le righe a `confirmed`. |
| X4 | V1, R29 | Confermata dalla lettura del codice il 28/12/2026; manca il test. Se una rettifica `update` nasce mentre l'originale è `exported` e poi l'originale è respinto, `import_outcome` (`submissions.py:243-245` a a7df9405) chiama `sync`: la testa è la rettifica aperta, `last_sent` è None perché `rejected` non è tra i `SENT_STATUSES`, e `_present` (`register.py:495-520`) la lascia `update` (solo un `cancel` cambia azione). La revisione «Respinta dal SIAN» non nasce. All'invio `original_registered` (`checks.py:736-747`, `771-777`) non trova una riga registrata e la blocca sempre, con un messaggio che chiede di importare un esito già importato. Le uniche uscite sono «Registrata a mano», oppure «Scarta», che però lascia il fatto senza registrazione finché non cambia di nuovo. | In `_present`, con `registered` falso e testa `update`, trasformarla in `insert`. |
| X5 | R32 | `record_manual` porta una bozza (anche `awaiting_second`) ad `accepted` senza `checks.run` e senza `needs_two`: aggira i quattro occhi. **Risolta in 111e9e94 il 02/01/2027** (R32): `record_manual` esegue i controlli bloccanti (409 `check_failed`) e, con `needs_two`, lascia la riga `awaiting_second` fino alla conferma di un altro utente. | Da decidere con D3. |
| X6 | R27 | `review.rettifica` crea la revisione senza confrontare il payload con l'ultima inviata; l'annullamento automatico (R25) scatta solo quando il fatto cambia. | Rifiutare all'export una `update` con payload uguale all'originale, da decidere con D4. |
| X7 | R24 | La specifica pacchetti §9.3 diceva annullamento con `oil_kg` 0; il codice segue il parere dell'ondata F (decisione 5): le quantità dell'originale. | Nessuna sul codice; correggere la specifica pacchetti. |
| X8 | R35 | `export_checks` (`services/sian/checks.py:793`) controlla solo `source_unchanged`, `original_registered`, `stock_non_negative` ed `establishment_code`: `pending_correction` (riga 703) vale solo per la conferma. Una riga confermata prima della correzione esce con l'olio non corretto. Trovata dal verificatore indipendente il 28/12/2026. **Risolta in 79f4f14 il 29/12/2026**: `export_checks` esegue anche `pending_correction`, che blocca il file con la severità iniziale «Blocco» (R35). | Aggiungere `pending_correction` ai controlli dell'esportazione. |
| X9 | R40 | Trovata rileggendo f971ec16 il 30/12/2026, che toglie la chiave interna del fatto (`source_key`) dal dettaglio della riga ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R50): la finestra «Registrata a mano sul portale» la mostra ancora nel campo «Sorgente» (`SianManualModal.jsx:149-150`; `sian.manual.source_key` e `source_key_help`, «La chiave del fatto (per esempio batch:12:T0A).», `locales/it/sian.json:467-468`), in sola lettura quando la apre il dettaglio della riga (`SianOperationFlyout.jsx:664`) o la «Riconciliazione» (`reconciliationSian.jsx:105-106`, `details.source_key` di `services/reconciliation_sian.py:78`, `:92`). Da «Registra a mano» della pagina (`SianRegistryPage.jsx:208-211`, `editableKey`), in «Su un fatto del gestionale», chi registra deve scriverla a mano, senza un elenco da cui sceglierla. **In parte risolta in a6df55d4 il 30/12/2026** (R40): dalla riga e dalla «Riconciliazione» la «Sorgente» si legge a parole (`sourceLabel` da `sourceText`, altrimenti `sourceKeyText`, «Molitura #12 · T0A»; `SianManualModal.jsx:149-150`, `sianApi.js:338`, `sian.source_kinds`). Dalla pagina la chiave si scrive ancora a mano, con l'aiuto «Di solito si registra dalla riga del registro, che la indica già. Qui la chiave del fatto, per esempio batch:12:T0A.» (`sian.json:468`). **In parte risolta in 6e3ca051 il 30/12/2026** (R40): il dettaglio della riga mostra la «Chiave della sorgente» con «Copia» (`sian-op-source-key-copy`, `SianOperationFlyout.jsx`), da incollare in «Registra a mano» della pagina. Resta che per un fatto senza riga la chiave si trova solo per le moliture, che la «Riconciliazione» segnala con la chiave (`MILLING_WITHOUT_SIAN`, `services/reconciliation_sian.py`); per gli altri fatti (movimenti, DDT, confezionamenti…) nessuna pagina la mostra. Un elenco dei fatti senza riga è un miglioramento per dopo il rilascio (D5). **Risolta in 111e9e94 e 8299aad4 il 02/01/2027** (R40, R41): la scheda «Fatti senza riga» (`GET /api/v1/sian/facts-without-line/`, `services/sian/facts.py`) e il `SianFactPicker` in «Registra a mano»; nessuna chiave si scrive più. | Mostrare la sorgente a parole, come `sourceText` del dettaglio della riga, e tenere la chiave solo nella richiesta; dalla pagina far scegliere il fatto da un elenco, o lasciare la registrazione su un fatto solo alla riga. Da decidere con D5. Specifica da implementare: [sian-fatti-senza-riga](../../../specs/sian-fatti-senza-riga.md). |
| X10 | R34 | Trovata dalla revisione della sessione dell'interfaccia il 30/12/2026: annullata con la «Rettifica» `cancel` una riga acquisita senza fatto (chiave `manual:…`), la bozza di annullamento con la stessa chiave offriva «Registrata a mano» (`bodies.actions_of`), e il salvataggio dava «Chiave della sorgente non valida.». **Risolta in bb33f288 il 30/12/2026**: `actions_of` toglie `manual` per le chiavi `manual:` (`sources.is_manual_key`); il dettaglio segue `actions`. Da e95aa83e una chiave che finisce con un a capo non è più valida (`parse_key` con `fullmatch`), quindi la registrazione non salta più il blocco della riga. | — |

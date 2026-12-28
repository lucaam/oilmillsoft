---
id: UC-SIA-02
titolo: Rivedere, correggere e confermare le registrazioni
area: Registro SIAN
attori: [Amministrazione, Titolare, Ufficio]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-SIA-02 · Rivedere, correggere e confermare le registrazioni

## In breve
Ogni registrazione SIAN nasce come bozza ([UC-SIA-01](UC-SIA-01-bozze-dagli-eventi.md)). Prima che parta, una persona la apre, completa quello che manca (documento, note), fa i controlli e la conferma con il proprio nome. Le quantità non si scrivono nel registro: vengono dai fatti del gestionale e si correggono lì, con motivo e storico. Con i «quattro occhi» serve anche la conferma di un secondo utente.

## Chi lo fa e quando
- **Ufficio**: completa documento e note delle bozze, lancia i controlli. Non conferma, salvo che le regole lo permettano.
- **Amministrazione e titolare**: confermano, ritirano una conferma, scartano una bozza.
- Ogni giorno, partendo dalle righe che scadono prima (il termine è di 6 giorni, [UC-SIA-05](UC-SIA-05-scadenze.md)).

## Prima di iniziare
- Le bozze ci sono già nel «Registro SIAN», scheda «Da rivedere».
- Per l'olio delle moliture: eventuali correzioni dell'olio già decise ([UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)).

## Come si svolge
1. Si apre «Registro SIAN» › «Da rivedere»: bozze e righe che attendono la seconda conferma, ordinate per scadenza.
2. Si apre una riga: si vedono la «Sorgente» (il fatto da cui nasce), i campi che vengono dal fatto e quelli modificabili.
3. Se serve si completano documento e note (o gli altri campi ammessi), si scrive il «Motivo» e si preme «Salva le modifiche».
4. Si selezionano le righe e si preme «Verifica»: ogni riga mostra «Controlli superati», «Avvisi: N» o «Blocchi: N» ([UC-SIA-06](UC-SIA-06-controlli.md)).
5. Si preme «Conferma»: la finestra «Conferma delle registrazioni SIAN» elenca le righe escluse da un blocco e gli «Avvisi da accettare».
6. Si spunta ogni avviso (e per una riga in ritardo si indica il motivo) e si preme «Conferma (N)».
7. Le righe passano a «Confermata» (o «Attende la seconda conferma» con i quattro occhi) e si trovano nella scheda «Confermate», pronte per l'invio ([UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Va corretto l'olio di una molitura | Non si corregge nel registro: si fa la correzione dell'olio della partita ([UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)); la bozza si aggiorna da sola. |
| V2 | Va corretta una quantità che viene da un movimento, un lotto o un DDT | Si storna il movimento o il lotto, o si annulla il DDT, e lo si registra di nuovo; la bozza segue. |
| V3 | La riga è confermata ma c'è un errore | «Ritira la conferma» con un motivo, si corregge, si conferma di nuovo. |
| V4 | Il fatto non va registrato (per esempio è già stato registrato altrove) | «Scarta» con un motivo. |
| V5 | Quattro occhi accesi | Il primo conferma, la riga «Attende la seconda conferma»; un altro utente apre la stessa finestra e conferma. |
| V6 | Il fatto cambia dopo la conferma | La riga torna in bozza con «Da rivedere»; va confermata di nuovo accettando l'avviso. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Nel registro non si modificano olive, olio, litri, sansa, soggetto, botte, lotto, DDT e provenienza: il sistema risponde «Il campo … deriva dalla sorgente» e dice dove correggerlo. | Blocco |
| R2 | L'olio di una molitura si corregge con la correzione dell'olio: la bozza prende il nuovo valore da sola. | Automatico |
| R3 | Dopo il completamento della molitura l'olio non si modifica più liberamente, solo con la correzione dell'olio. | Blocco · configurabile · scelta provvisoria |
| R4 | Una correzione dell'olio che si scosta di oltre il 2 % chiede la seconda conferma di un altro utente; finché la attende, le registrazioni della partita non si confermano. | Conferma · configurabile |
| R5 | Le olive di T0A e T0B vengono dalle pesate della partita: si correggono dalle pesate ([UC-CON-02](../conferimento/UC-CON-02-validare-correggere-pesata.md)). | Calcolo |
| R6 | La riga mostra solo l'olio attuale. Il valore misurato prima della correzione non compare accanto: resta nella correzione dell'olio. | Registro |
| R7 | In una bozza si possono cambiare tipo, numero (al massimo 40 caratteri) e data del documento, e le note (al massimo 1000 caratteri). | Permesso |
| R8 | La categoria si cambia solo sui carichi (T0A, T0B, C4, SS), o su un'uscita quando il registro non conosce la categoria della botte. | Permesso |
| R9 | Cambiando la categoria di un carico, si aggiornano da sole le righe non inviate della stessa botte e dello stesso proprietario e il C4 della molenda della partita. | Automatico |
| R10 | La data si cambia solo su T0A e T0B, dal giorno della prima pesata al giorno di fine molitura; fuori: «La data va dalla prima pesata alla fine della molitura». | Blocco |
| R11 | Cambiando la data cambia anche la scadenza. | Calcolo |
| R12 | La «Categoria finale» si cambia solo su travasi (T12, T16, M1, M2) e cambi di categoria scelti a mano; per una classificazione viene dalla classificazione. | Permesso |
| R13 | Il codice si sceglie solo sulle righe «Codice da scegliere»; «Usa il codice …» applica quello suggerito. La sansa prende solo codici G e TG, l'olio mai. | Permesso |
| R14 | «Estratto a freddo» e «Prima spremitura a freddo» si indicano solo su T0A e T0B, e solo se la molitura è idonea ([UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md)). | Blocco |
| R15 | Sulle righe DOP/IGP l'ufficio completa i campi che il gestionale non conosce (raccolta, molitura, annata, contrassegni, capacità, certificato). | Permesso |
| R16 | Ogni modifica chiede un «Motivo» da 10 a 300 caratteri. | Conferma |
| R17 | Possono modificare le bozze ufficio, amministratori e titolare. | Permesso |
| R18 | Si modifica solo una bozza: «Si modifica solo una bozza: ritira prima la conferma». | Blocco |
| R19 | «Verifica» riprende ogni riga dal suo fatto e la controlla insieme alle altre selezionate, fino a 500 righe. La usano ufficio, amministratori e titolare. | Calcolo |
| R20 | Confermano i ruoli di «Chi conferma»: all'inizio solo gli amministratori (e il titolare). | Permesso · configurabile |
| R21 | Alla conferma i controlli si ripetono. Una riga con un blocco resta fuori; le altre si confermano. | Blocco |
| R22 | Ogni avviso va spuntato; l'accettazione resta nello storico con il nome di chi conferma. | Conferma |
| R23 | Per una riga oltre la scadenza servono il «Motivo della registrazione tardiva» («Malfunzionamento del SIAN attestato da AGEA» o «Altro motivo») e una «Spiegazione» da 10 a 300 caratteri, uguali per tutte le righe confermate insieme. | Conferma |
| R24 | Le righe confermate insieme si controllano insieme: un T6 si conferma insieme alla sua T0B ancora in bozza, da solo no. | Calcolo |
| R25 | La prima conferma dà alla riga il «Numero di registrazione interno», progressivo e mai riusato; resta anche se la conferma viene ritirata. | Calcolo |
| R26 | Con «Quattro occhi su ogni riga» spento, come all'inizio, basta una conferma. | Permesso · configurabile |
| R27 | Con i quattro occhi accesi la riga «Attende la seconda conferma»; la seconda la dà un altro utente: «La seconda conferma la dà un altro utente». | Blocco · configurabile |
| R28 | Rettifiche e annullamenti di righe già inviate chiedono sempre due utenti diversi (all'inizio acceso). | Conferma · configurabile |
| R29 | La seconda conferma la può dare chiunque abbia il ruolo di «Chi conferma». | Permesso |
| R30 | Se il fatto cambia dopo la conferma, la riga torna in bozza con «Da rivedere» e perde la conferma, anche la prima dei quattro occhi. | Automatico |
| R31 | «Ritira la conferma» riporta in bozza una riga confermata o in attesa della seconda conferma, finché non è esportata; chiede un motivo ed è dei ruoli di «Chi conferma». | Permesso |
| R32 | Una riga esportata non si ritira né si scarta: «La riga è già stata inviata: si corregge con una rettifica». | Blocco |
| R33 | «Scarta» vale solo per una bozza, chiede un motivo ed è dei ruoli di «Chi conferma»; la riga diventa «Annullata», «Scartata da … il …». | Permesso |
| R34 | Una bozza scartata non torna con «Ricrea bozze». | Automatico |
| R35 | Una bozza scartata torna come nuova bozza se il suo fatto cambia, per esempio con una correzione dell'olio o un DDT emesso. | Automatico |
| R36 | Una molitura con la bozza scartata compare nella «Riconciliazione» come olio senza registrazione ([UC-PAG-06](../pagamenti/UC-PAG-06-riconciliazione.md)). | Avviso |
| R37 | Il «Registro SIAN» lo vedono ufficio, amministratori e titolare; tablet, mulettista e sola lettura no. | Permesso |
| R38 | Lo «Storico» della riga, le modifiche delle bozze con il loro motivo, gli avvisi accettati, il motivo del ritardo e le conferme ritirate stanno solo nel registro attività, che dopo 30 giorni si cancella ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md)). | Registro · configurabile |

## Esempio
Partita del cliente n. 123: prima pesata il 7/11/2026, molitura finita il 10/11/2026 con 41,25 litri (37,79 kg). La T0A è confermata.

1. L'amministratore corregge l'olio a 39,80 litri: 39,80 × 0,916 = 36,46 kg. Lo scostamento è di circa il 3,5 %, oltre il 2 %: la correzione attende un secondo amministratore (R4).
2. Intanto la T0A resta com'era. Se fosse ancora in bozza, non si potrebbe confermare: «Nessuna correzione dell'olio in attesa» è un blocco.
3. Il secondo amministratore approva: la T0A diventa 36,46 kg, torna in bozza con «Da rivedere» (R30) e va confermata di nuovo accettando l'avviso.
4. Volendo, l'ufficio sposta la data della T0A al 7/11 (R10): la scadenza passa dal 16/11 al 13/11 (R11).

## Che cosa resta registrato
- **Sulla riga, per sempre**: chi l'ha confermata e quando, chi ha dato la seconda conferma, il «Numero di registrazione interno», gli ultimi risultati dei controlli, il motivo di uno scarto.
- **Nella correzione dell'olio, per sempre**: olio misurato, olio corretto, motivo, chi l'ha chiesta e chi l'ha approvata ([UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)).
- **Solo nel registro attività («Movimenti»), per 30 giorni**: ogni modifica di una bozza con i campi cambiati e il motivo (delle note solo che sono cambiate), gli avvisi accettati a ogni conferma, il motivo del ritardo, ogni conferma ritirata con il motivo e chi aveva confermato, ogni ritorno in bozza per un fatto cambiato. Da qui viene anche lo «Storico» mostrato nella riga.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Chi conferma» (Regole amministrative › Registro SIAN) | Amministratori | R20, R31, R33 |
| «Quattro occhi su ogni riga: un secondo utente conferma» (stessa sezione) | spento | R26, R27 |
| «Quattro occhi sulle rettifiche di righe già inviate» (stessa sezione) | acceso | R28 |
| «Controlli» (stessa sezione) | vedi [UC-SIA-06](UC-SIA-06-controlli.md) | R21, R22 |
| «Chi corregge» e «Seconda conferma oltre lo scostamento» (Regole amministrative › Conformità › Correzione dell'olio) | Amministratori; 2 % | R2, R4 |
| «Blocco della modifica libera» (stessa sezione) | al completamento della molitura | R3 |
| «Conservazione dello storico azioni» (Impostazioni) | 30 giorni (0 = conserva tutto) | R38 |

## Casi d'uso collegati
- [UC-SIA-01 · Preparare le registrazioni dagli eventi](UC-SIA-01-bozze-dagli-eventi.md): da dove vengono le bozze.
- [UC-SIA-06 · Controlli delle registrazioni](UC-SIA-06-controlli.md): l'elenco dei blocchi e degli avvisi.
- [UC-SIA-04 · Inviare, registrare l'esito, rettificare e annullare](UC-SIA-04-invio-esiti-rettifiche.md): il passo successivo.
- [UC-MOL-05 · Correggere l'olio dopo la molitura](../molitura/UC-MOL-05-correggere-olio.md): la correzione con motivo e quattro occhi.
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): dove finisce lo storico e per quanto tempo.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Volete vedere sulla riga SIAN l'olio misurato accanto a quello registrato, quando sono diversi? | Titolare, Amministrazione | Lo avevate chiesto; oggi la riga mostra solo il valore attuale (R6). |
| D2 | Chi conferma le registrazioni: solo gli amministratori o anche l'ufficio? Volete i quattro occhi su ogni riga o solo sulle rettifiche? | Titolare | Oggi conferma solo l'amministrazione, con una sola conferma; i quattro occhi valgono solo per le rettifiche (R20, R26, R28). |
| D3 | Va bene che l'olio, dopo la fine della molitura, si cambi solo con la correzione formale? | Titolare | È una scelta provvisoria (R3). |
| D4 | 2 % è lo scostamento giusto oltre il quale una correzione dell'olio chiede un secondo amministratore? | Titolare | Valore iniziale (R4). |
| D5 | Una bozza scartata deve tornare se il suo fatto cambia (per esempio l'olio viene corretto)? | Amministrazione | Oggi torna (R35), mentre il messaggio dello scarto dice che non verrà ricreata. |
| D6 | L'ufficio deve poter cambiare la categoria di una T0A o T0B, per esempio metterla già «extra vergine»? | Titolare | Oggi può, con un motivo (R8), senza passare dalla classificazione con l'analisi ([UC-SIA-03](UC-SIA-03-classificare-olio.md)). |
| D7 | Per quanto tempo vi serve lo storico delle correzioni e delle conferme del SIAN (motivi, avvisi accettati, ritardi giustificati)? | Titolare, Amministrazione | Oggi gran parte si cancella dopo 30 giorni (R38), mentre un controllo può arrivare anni dopo. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizi: `apps/backend/oilmill/services/sian/review.py`: `patch` e `_edits` (`EDITABLE_FIELDS`, `DERIVED_FIELDS`, `DERIVED_HINTS`, `CATEGORY_EDITABLE_CODES`, `DATE_EDITABLE_CODES`, `dependent_keys`), `check`, `confirm` (giri dei controlli, `acknowledge`, `deadline_reason` con `DEADLINE_REASON_CODES`, `needs_two`, `allocate_seq`, `content_snapshot`), `unconfirm`, `discard`. Campi modificabili: `services/sian/bodies.editable_fields` (riga 104 per la data), azioni `actions_of`, storico `line_body["history"]` letto da `AuditEvent`. Ritorno in bozza: `register._invalidate`, che come `unconfirm` azzera `confirmed_by`, `second_confirmed_by` e `content_snapshot` (`register.clear_confirmation`).
- Viste: `PATCH /api/v1/sian/operations/{id}/` e `POST …/check/` (STAFF); `POST …/confirm/`, `…/{id}/unconfirm/`, `…/{id}/discard/` (`policy_roles("sian_confirm_roles")`). Errori: `field_derived` (con `hint`), `reason_required`, `draft_not_editable`, `line_immutable`, `not_draft`, `not_confirmed`, `four_eyes_same_user` (409 se è l'esito di tutte le righe), `invalid_ids` (oltre 500).
- Correzione dell'olio: `services/compliance._apply` → `sian_hooks.on_oil_corrected`; `AdminPolicy.oil_correction_four_eyes_percent=2.00`, `oil_correction_roles="admins"`, `oil_edit_lock="completion"` (default 2 di piano-ripresa §4). Valore misurato: `OilCorrection.baseline_kg`, `before_kg`, `after_kg`, non esposti nel corpo della riga.
- Conservazione: `AppConfiguration.audit_history_days=30` (`models.py:1247`), `audit_retention.purge_expired_audit_events` cancella ogni `AuditEvent` più vecchio, task `purge-audit-events` alle 3:15; nessuna eccezione per gli eventi `sian.*`.
- UI: `apps/web-ui/src/features/sian/SianOperationsTab.jsx`, `SianOperationFlyout.jsx` (`patchBody` invia solo i campi cambiati), `SianConfirmModal.jsx` (avvisi raggruppati per codice). Capability `sian.edit` (STAFF), `sian.confirm` (policy).
- Test: `apps/backend/oilmill/tests/test_sian_confirm.py`, `test_sian_api.py`, `test_sian_fix_round.py`, `test_sian_drafts.py` (P02, P10); E2E `tests/e2e/sian.spec.js` ADM4-1, ADM4-2, ADM4-2b, ADM4-4.
- Specifiche: `docs/specs/amministrazione-sian.md` (decisioni del titolare del 12/11/2026), `docs/specs/amministrazione-parere-ondata-f.md` §2 «Decisioni» 1-7, `docs/specs/amministrazione-sian-pacchetti.md` §9.3. Conservazione dei registri: domanda per l'ICQRF e il commercialista (piano-ripresa §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R38 | **Grave.** Il titolare ha chiesto correzioni «con motivo, storico e doppia verifica». Restano in tabelle proprie solo lo stato attuale della riga (confermatari attuali, `registration_seq`, `check_results`, motivo dello scarto in `content_snapshot`), le revisioni con `correction_reason` e `OilCorrection`. Le modifiche delle bozze con motivo (`sian.draft_edited`), gli avvisi accettati e il motivo del ritardo con l'attestazione AGEA (`sian.confirmed`), le conferme ritirate o invalidate e chi le aveva date (`sian.unconfirmed`, `sian.confirmation_invalidated`) sono solo in `AuditEvent`, cancellati dopo 30 giorni. | Salvare su `SianOperation` (o in una tabella di storico del registro esclusa dalla pulizia) motivo delle modifiche, avvisi accettati e motivo del ritardo; oppure escludere gli eventi `sian.*` da `purge_expired_audit_events`. Da decidere con D7 e UC-CTR-03. |
| X2 | R6 | Il titolare ha chiesto che il valore misurato resti accanto a quello registrato: `bodies.line_body` non espone `OilCorrection.baseline_kg` né lo scostamento; il confronto esiste solo in riconciliazione (`SIAN_OIL_MISMATCH`, olio attuale contro olio inviato, senza tolleranza). | Mostrare sulla riga T0A/T0B l'olio misurato e lo scostamento quando c'è una correzione; da decidere con D1. |
| X3 | R35 | Confermata dalla lettura del codice il 28/12/2026; manca il test. In `register._present` (`register.py:556-564`) una testa scartata e mai inviata non è né aperta né `restorable`: si costruisce la revisione candidata, `reference = head` (riga 559), e se il payload del fatto è cambiato nasce una revisione `insert` in bozza, con scadenza dalla data del fatto (spesso già passata). La docstring di `review.discard` (`review.py:408-409`: «neither the hooks nor rebuild bring it back») e il testo della UI `sian.flyout.discard_help` (`translation.json:3282`, «la rigenerazione non la ricrea») dicono il contrario. Il test `test_p10_rebuild_creates_only_the_missing_drafts_from_the_start_date` (`test_sian_drafts.py:510`) prova solo un hook senza cambiamenti. | Da decidere con D5: o non creare revisioni se nulla è mai stato inviato, o dirlo nel messaggio dello scarto. |
| X4 | R8 | La categoria di T0A/T0B è modificabile dall'ufficio (`CATEGORY_EDITABLE_CODES`) senza i controlli dell'analisi che `classifications.record` applica (`classification_analysis_required=block`): una T0B messa a «evo» fa passare un TL extra vergine senza T10 né analisi. | Da decidere con D6: togliere `category` editabile su T0A/T0B (resta la classificazione) o applicare lo stesso controllo dell'analisi. |
| X5 | R10 | La specifica pacchetti §9.3 ammetteva `operation_date` «entro ±6 giorni dal fatto» e `category` su ogni bozza; il codice segue il parere dell'ondata F (decisioni 3 e 4): data solo su T0A/T0B tra prima pesata e fine molitura, categoria solo sui carichi. | Nessuna sul codice; correggere la specifica pacchetti. |
| X6 | Flyout | `DOCUMENT_TYPES` in `apps/web-ui/src/features/sian/sianApi.js:30` non ha `lab_report`, `fir` e `receipt` (presenti in `SianOperation.DOCUMENT_TYPE_CHOICES`), e `sian.document_types` non ha le loro etichette: la tabella mostra il codice grezzo (`documentLabel` usa `defaultValue`) e la tendina del flyout non contiene il valore attuale. | Aggiungere i tre tipi e le etichette it/en. |

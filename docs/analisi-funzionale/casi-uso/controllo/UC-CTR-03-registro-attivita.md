---
id: UC-CTR-03
titolo: Il registro attività
area: Controllo e regole
attori: [Titolare, Amministrazione, Ufficio]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-CTR-03 · Il registro attività

## In breve
Il gestionale scrive in un **registro attività** quasi ogni cosa che cambia: una pesata creata, validata o eliminata, una partita messa in coda, un incasso, una conferma SIAN, una correzione, un cambio delle regole. Ogni riga dice **che cosa** è successo, **chi** l'ha fatto e **quando**.

Il registro si legge nella pagina **«Registro attività»**. Da lì si possono anche **annullare** alcune operazioni della coda. Il registro **non è per sempre**: con l'impostazione iniziale, ogni notte si cancellano le righe più vecchie di 30 giorni.

## Chi lo fa e quando
- **Il sistema** scrive da solo, a ogni operazione.
- **Ufficio, Amministrazione, Titolare** leggono la pagina «Registro attività», per esempio per capire chi ha cambiato una pesata o perché manca un numero di ricevuta.
- **Amministrazione e Titolare** decidono per quanti giorni si conserva il registro.

## Prima di iniziare
- Niente: il registro si riempie da solo.

## Come si svolge
1. Si apre «Registro attività» («Cronologia globale delle azioni registrate dall'applicazione.»).
2. La pagina mostra gli ultimi 120 eventi: «Evento» (descrizione), «Tipo», «Operatore», «Data».
3. Si può filtrare per «Tipo evento» (la pagina chiede allora gli ultimi 120 di quel tipo: «Ultimi 120 eventi di tipo «…»»), per «Operatore», oppure cercare con «Cerca eventi» tra le righe caricate.
4. Il filtro «Annullabili» mostra le operazioni della coda che si possono ancora annullare.
5. Per annullarne una si preme «Annulla» sulla riga; per più righe si selezionano e si conferma «Annullare gli eventi selezionati (3)? Si annullano uno alla volta, dal più recente.»

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Senza rete | La pagina non permette di annullare: «Annullamento non disponibile offline». |
| V2 | La partita è cambiata dopo l'evento | L'annullamento si rifiuta: si annulla solo se la partita è ancora come l'evento l'ha lasciata. |
| V3 | Operazione fatta senza rete e inviata dopo | La riga ha la data dell'invio; resta anche l'ora in cui l'operazione era stata fatta sul dispositivo. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Ogni operazione che cambia i dati scrive una riga nel registro con tipo, data e ora, chi l'ha fatta e su che cosa. | Registro |
| R2 | «Chi» è l'utente; oppure il dispositivo (bilancia, muletto); «anonimo» per il cliente dal portale; «sistema» per le operazioni automatiche (per esempio il riepilogo del mattino). | Registro |
| R3 | Se un utente viene eliminato, il registro conserva il suo nome utente. | Registro |
| R4 | Ogni salvataggio di una pesata o di una partita scrive una riga anche da solo («Pesata aggiornata», «Aggiornamento coda»), oltre alla riga dell'operazione. | Automatico |
| R5 | Il registro non contiene mai nomi, codici fiscali, partite IVA, telefoni, email o indirizzi dei clienti, né i nomi dei file caricati, né PIN, password o testi dei messaggi. Il cliente si riconosce dal codice cliente. | Registro |
| R6 | Le righe scritte dalle versioni precedenti con dati personali sono state ripulite. | Registro |
| R7 | Per molte operazioni il registro conserva anche i valori di prima e di dopo (per esempio consenso del cliente, testi dei modelli, regole amministrative, modifiche delle pesate e delle bozze SIAN). | Registro |
| R8 | I valori di prima e di dopo non si vedono nella pagina «Registro attività»: si leggono solo nella pagina tecnica dell'installatore. Lo storico di una riga SIAN mostra chi, quando e il motivo, non i valori. | Permesso |
| R9 | Per le «Impostazioni modificate» resta solo quali impostazioni sono cambiate, non i valori. | Registro |
| R10 | Le righe non si modificano né si cancellano a mano, neanche dalla pagina tecnica. | Blocco |
| R11 | Se la scrittura nel registro non riesce, l'operazione va avanti lo stesso. | Automatico |
| R12 | La pagina «Registro attività» la vedono solo titolare, amministratori e ufficio. | Permesso |
| R13 | La pagina mostra al massimo 120 righe per volta, le più recenti; non si filtra per data, cliente o partita. | Calcolo |
| R14 | Dalla pagina si annullano solo tre operazioni della coda: «Inserimento in coda», «Cambio di stato» e «Partita rimossa dalla coda». | Permesso |
| R15 | Un'operazione si annulla una volta sola, e solo se la partita è ancora nello stato in cui l'operazione l'ha lasciata. | Blocco |
| R16 | L'annullamento scrive a sua volta una riga nel registro. | Registro |
| R17 | Ogni notte alle 3:15 il sistema cancella tutte le righe più vecchie di «Conservazione dello storico azioni» (30 giorni); con 0 conserva tutto. | Registro · configurabile |
| R18 | La cancellazione notturna vale per tutte le righe: conferme e modifiche SIAN, correzioni, eliminazioni di pesate, incassi annullati, cambi di ruolo, aperture del portale. | Registro · configurabile |
| R19 | Anche prima della cancellazione, la pagina non mostra le righe più vecchie del limite. | Calcolo |
| R20 | Dopo la cancellazione, di una pesata eliminata non resta traccia: né i suoi pesi né il numero della sua ricevuta. | Registro |
| R21 | Dopo la cancellazione, lo storico delle modifiche di una bozza SIAN (valori di prima e di dopo, motivo) sparisce. Restano chi ha confermato la riga e il motivo delle rettifiche già inviate. | Registro |
| R22 | Le correzioni dell'olio e gli incassi annullati hanno un loro archivio con chi, quando, motivo e valori: la cancellazione del registro non li tocca. | Registro |
| R23 | La «Conservazione dello storico azioni» la cambiano solo amministratori e titolare, in «Impostazioni › Coda, archivio e storico». | Permesso |

## Esempio
Con «Conservazione dello storico azioni» a 30 giorni:
- il 10 ottobre l'ufficio elimina la pesata 512, che aveva la ricevuta n. 40;
- per 30 giorni il «Registro attività» mostra «Pesata eliminata» con chi l'ha eliminata (il dettaglio con i pesi e la ricevuta n. 40 resta nella pagina tecnica);
- il 9 novembre, alla stessa ora dell'eliminazione, la riga sparisce dalla pagina; alle 3:15 della notte dopo viene cancellata;
- da quel momento nessuno può più spiegare perché nella numerazione manca la ricevuta n. 40.

## Che cosa resta registrato
- Le righe del registro, per i giorni di conservazione scelti.
- Gli archivi propri di alcune funzioni, che durano per sempre: correzioni dell'olio, incassi e il loro annullamento, conferme ed esiti SIAN, avvisi ai clienti, consegne, ricevute.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Conservazione dello storico azioni» (Impostazioni › Coda, archivio e storico) | 30 giorni («0 = conserva tutto.») | Quanti giorni restano le righe del registro (R17-R21). |

## Casi d'uso collegati
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md): le operazioni della coda che si annullano da qui.
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): modifiche ed eliminazioni che restano solo nel registro.
- [UC-SIA-02 · Rivedere, correggere e confermare le registrazioni](../sian/UC-SIA-02-rivedere-confermare.md): lo storico delle bozze SIAN.
- [UC-MOL-05 · Correggere l'olio dopo la molitura](../molitura/UC-MOL-05-correggere-olio.md): le correzioni, con il loro archivio.
- [UC-ACC-02 · Gestire utenti e ruoli](../accesso/UC-ACC-02-utenti-ruoli.md): i cambi di ruolo registrati.
- [UC-CTR-05 · Archivio dei documenti](UC-CTR-05-archivio-documenti.md): file caricati e scaricati.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Per quanto tempo volete conservare il registro attività? Almeno l'intera campagna, o per anni? | Titolare | Oggi si cancella dopo 30 giorni (R17), comprese le conferme SIAN, le modifiche delle bozze e le pesate eliminate (R18, R20, R21). |
| D2 | Vi serve vedere nella pagina i valori di prima e di dopo di una modifica? | Titolare, Amministrazione | Oggi si conservano ma non si vedono (R8). |
| D3 | Vi serve cercare nel registro per cliente, partita o giorno? | Amministrazione, Ufficio | Oggi si vedono solo le ultime 120 righe (R13), che in campagna coprono poche ore. |
| D4 | Il nome «Movimenti» della pagina è chiaro, o si confonde con i movimenti delle botti? | Ufficio | La pagina è il registro attività, non il registro delle botti. |

<!-- tecnico -->
## Riferimenti tecnici
- Scrittura: `apps/backend/oilmill/services/audit.record` (savepoint, eccezioni registrate nel log e mai propagate; `actor_fields`: `user`, `device`, `anonymous`, `system`; `client_info` aggiunge `payload.client = {queued_at, op}` dalle intestazioni `X-Client-Queued-At` e `Idempotency-Key`). Modello `AuditEvent` (`before`, `after`, `undoable`, `undone_at`, indici su tipo e target). Righe automatiche: `signals.py` (`post_save` di `Weighing`, `QueueTicket`; per `Customer` solo il broadcast).
- Lettura: `AuditEventsView` in `views/weighings.py` (`GET /api/v1/audit-events/?limit=&event_type=`, `roles_required(*STAFF)` più un controllo ripetuto nel metodo; `limit` max 200, la pagina chiede 120; restituisce `payload` ma non `before`/`after`); UI `apps/web-ui/src/pages/AuditPage.jsx` (`AUDIT_EVENT_TYPES`, `UNDOABLE_EVENTS`, `AUDIT_LIMIT=120`). Admin di Django: `AuditEventAdmin` in sola lettura.
- Annullamento: `POST /queue-tickets/undo/ {event_id}` → `services/queue.undo` (`UNDOABLE_EVENTS = queue.enqueued, queue.status_changed, queue.removed`; `stale_status`, `already_undone`, `not_undoable`); permesso `_require_queue_manager` (anche il tablet via API, la pagina è solo STAFF).
- Conservazione: `AppConfiguration.audit_history_days` (`default=30`, `models.py`), `audit_retention.retention_cutoff` e `purge_expired_audit_events` (cancella ogni `AuditEvent` con `created_at` prima del limite), task `oilmill.tasks.purge_audit_events` in `CELERY_BEAT_SCHEDULE["purge-audit-events"]` alle 03:15, comando `manage.py purge_audit_events`; UI `pages/SettingsPage.jsx` (`settings.audit_history_days`), PATCH `/app-settings/` ADMINS.
- Storici che dipendono solo dall'audit: `weighing.deleted` (snapshot con `receipt_number`, unica traccia della pesata, `services/weighings.delete`), `weighing.edited`, `sian.draft_edited` e `sian.unconfirmed` (`services/sian/review.py`; lo storico della riga in `services/sian/bodies.py` legge `AuditEvent` con `target_type="sianoperation"`), `customer.consent_changed`, `notification_template.updated`, `policy.changed`, `weighing.ingest_conflict`. Storici con tabella propria: `OilCorrection` (`before_*`, `after_*`, `requested_by`, `decided_by`, `reason`), `Payment` (`voided_by`, `void_reason`, `void_kind`), `SianOperation` (`confirmed_by`, `second_confirmed_by`, `revision`, `correction_reason`), `CustomerNotification`.
- Dati personali: regola nel docstring di `AuditEvent`; pulizia delle righe vecchie nella migrazione `0039_scrub_personal_data_from_audit`.
- Test: `apps/backend/oilmill/tests/test_audit_retention.py`, `test_audit_scrub.py`, `test_settings_audit.py`, `test_campaign_numbering_audit.py`; E2E `tests/e2e/audit.spec.js`.
- Gli obblighi di conservazione (fiscali, SIAN, HACCP) sono domande per commercialista, ICQRF e consulente HACCP (piano-ripresa §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R17, R18, D1 | `audit_history_days` ha `default=30` (`models.py:1247`) e la pulizia notturna delle 03:15 (`config/settings.py:221-224`) cancella ogni `AuditEvent` più vecchio, senza eccezioni per tipo (`audit_retention.py:27`): contrasta con l'invariante «ogni mutazione di dominio scrive un AuditEvent», con la decisione del titolare sulle correzioni SIAN «con motivo, storico e doppia verifica» (piano-ripresa §4) e con le conservazioni di 5 e 10 anni di qualità, fatture e HACCP: documenti e registri restano nelle loro tabelle, ma la traccia di chi li ha caricati, scaricati o cambiati dura 30 giorni. | Default 0 (conserva tutto) con una migrazione dei dati; oppure escludere dalla pulizia i tipi di dominio (`sian.*`, `weighing.deleted`, `weighing.edited`, `payment.*`, `credit.*`, `policy.changed`, `oil_correction.*`) e pulire solo quelli automatici (`*.updated` dei segnali). Da decidere con D1. |
| X2 | R20, R21 | Alcuni storici esistono solo nell'audit: la pesata eliminata con pesi e numero di ricevuta (`services/weighings.py:442-448`; la ricevuta se ne va con la pesata, `DeliveryReceipt.weighing` `CASCADE` in `models.py:2323`), le modifiche delle bozze SIAN con motivo e valori (`services/sian/review.py:874`), il motivo del ritardo di una conferma (`:360-361`) e la conferma ritirata con il suo motivo (`:401`): con la pulizia si perdono, mentre correzioni dell'olio e annullamenti degli incassi hanno tabelle proprie. Gravità alta per le bozze SIAN e i buchi nella numerazione delle ricevute. L'elenco completo degli storici SIAN che vivono solo nell'audit (avvisi accettati, motivo del ritardo con l'attestazione AGEA, conferme ritirate o invalidate, scaricamenti del file) è in UC-SIA-02 X1 e UC-SIA-04 X1. | Tabelle di storico proprie, o esclusione dalla pulizia (X1). |
| X3 | R8, D2 | `AuditEventsView` non restituisce `before`/`after`: la pagina non mostra i valori che il registro conserva. | Restituirli (sono già senza dati personali) e mostrarli nel dettaglio della riga. |
| X4 | R13, D3 | Limite fisso di 120 righe, filtro solo per tipo; le righe automatiche dei segnali (R4) riempiono presto il limite. | Paginazione e filtri per data, target (`target_type`, `target_id`) e operatore lato servizio. |
| X5 | R11 | `audit.record` ingoia gli errori: una mutazione può restare senza riga di registro, contro l'invariante di CLAUDE.md. | Valutare se far fallire le operazioni di dominio critiche (SIAN, incassi) quando l'audit non si scrive. |

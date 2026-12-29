---
id: UC-CTR-03
titolo: Il registro attività
area: Controllo e regole
attori: [Titolare, Amministrazione, Ufficio]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 4
aggiornato: 2026-12-29
codice: 57dd78b2
---

# UC-CTR-03 · Il registro attività

## In breve
Il gestionale scrive in un **registro attività** quasi ogni cosa che cambia: una pesata creata, validata o eliminata, una partita messa in coda, un incasso, una conferma SIAN, una correzione, un cambio delle regole. Ogni riga dice **che cosa** è successo, **chi** l'ha fatto e **quando**.

Il registro si legge nella pagina **«Registro attività»**. Da lì si possono anche **annullare** alcune operazioni della coda. Quasi tutto il registro si conserva **senza scadenza**. Ogni notte si cancellano solo le voci **tecniche** (movimenti della coda, link pubblici e portale del cliente, prenotazioni online, richieste dell'avviso «olio pronto», riepilogo del mattino), dopo 400 giorni con l'impostazione iniziale. Le altre le può cancellare solo l'installatore, a mano, dopo almeno 10 anni solari interi.

Ognuno legge le voci delle aree che può consultare: quelle della cooperativa, per esempio, solo amministratori e titolare.

## Chi lo fa e quando
- **Il sistema** scrive da solo, a ogni operazione.
- **Ufficio, Amministrazione, Titolare** leggono la pagina «Registro attività», per esempio per capire chi ha cambiato una pesata o perché manca un numero di ricevuta.
- **Amministrazione e Titolare** decidono per quanti giorni si conservano le voci tecniche.
- **L'installatore** cancella a mano, se il titolare lo chiede, le voci da conservare più vecchie di almeno 10 anni solari interi.

## Prima di iniziare
- Niente: il registro si riempie da solo.

## Come si svolge
1. Si apre «Registro attività» («Chi ha fatto cosa e quando; alcune azioni della coda si annullano da qui.»).
2. La pagina mostra gli ultimi 120 eventi che chi la apre può leggere: «Evento» (descrizione), «Tipo», «Operatore», «Data».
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
| R2 | «Chi» è l'utente oppure il dispositivo (bilancia, muletto). Il cliente dal portale e le operazioni automatiche (per esempio il riepilogo del mattino) restano senza nome: il registro le segna come anonime o del sistema, e nella pagina non hanno «Operatore». | Registro |
| R3 | Se un utente viene eliminato, il registro conserva il suo nome utente. | Registro |
| R4 | Ogni salvataggio di una pesata o di una partita scrive una riga anche da solo («Pesata aggiornata», «Partita aggiornata»), oltre alla riga dell'operazione. | Automatico |
| R5 | Il registro non contiene mai nomi, codici fiscali, partite IVA, telefoni, email o indirizzi dei clienti, né i nomi dei file caricati, né PIN, password o testi dei messaggi. Il cliente si riconosce dal codice cliente. | Registro |
| R6 | Le righe scritte dalle versioni precedenti con dati personali sono state ripulite. | Registro |
| R7 | Per molte operazioni il registro conserva anche i valori di prima e di dopo (per esempio consenso del cliente, testi dei modelli, regole amministrative, modifiche delle pesate e delle bozze SIAN). | Registro |
| R8 | I valori di prima e di dopo non si vedono nella pagina «Registro attività»: si leggono solo nella pagina tecnica dell'installatore. Lo storico di una riga SIAN mostra chi, quando e il motivo, non i valori. | Permesso |
| R9 | Per le «Impostazioni modificate» e per le modifiche della bilancia resta solo quali impostazioni sono cambiate, non i valori. Per «Pesate e tara» (per esempio la «Tara per cassone») restano anche i valori di prima e di dopo. | Registro · cambiata il 29/12/2026 |
| R10 | Le righe non si modificano e non si cancellano dalle pagine, neanche dalla pagina tecnica. Si cancellano solo con la pulizia notturna delle voci tecniche (R17) e con la cancellazione a mano dell'installatore (R28). | Blocco · cambiata il 29/12/2026 |
| R11 | Se la scrittura nel registro non riesce, l'operazione va avanti lo stesso. | Automatico |
| R12 | La pagina «Registro attività» la vedono solo titolare, amministratori e ufficio. | Permesso |
| R13 | La pagina mostra al massimo 120 righe per volta, le più recenti; non si filtra per data, cliente o partita. | Calcolo |
| R14 | Dalla pagina si annullano solo quattro operazioni della coda: «Inserimento in coda», «Cambio di stato», «Partita rimossa dalla coda» e «Pesate aggiunte a una partita». | Permesso · cambiata il 29/12/2026 |
| R15 | Un'operazione si annulla una volta sola, e solo se la partita è ancora nello stato in cui l'operazione l'ha lasciata. | Blocco |
| R16 | L'annullamento scrive a sua volta una riga nel registro. | Registro |
| R17 | Ogni notte alle 3:15 il sistema cancella le voci tecniche (R18) più vecchie di «Conservazione degli eventi tecnici» (400 giorni); con 0 le conserva tutte. Le altre voci non si cancellano mai da sole (R28). | Registro · configurabile · cambiata il 29/12/2026 |
| R18 | Le voci tecniche sono un elenco fisso: i movimenti della coda («Partita creata», «Partita aggiornata», «Inserimento in coda», «Cambio di stato», «Partita rimossa dalla coda», «Avanzamento della coda», «Stato cambiato dall'avanzamento» e i loro annullamenti), tranne quelli che scrivono l'olio di una molitura (il completamento e l'avanzamento con l'olio), che si conservano come «Modifica litri»; i link pubblici e il portale del cliente («Link pubblico rigenerato», «Link pubblico revocato», «Sblocco della pagina pubblica», «Portale del cliente aperto con il PIN», «Portale del cliente bloccato dopo tentativi errati»); le voci delle singole prenotazioni online, da «Prenotazione registrata» a «Prenotazioni anonimizzate»; «Avviso "olio pronto" richiesto»; «Riepilogo giornaliero all'ufficio inviato». Tutto il resto si conserva: anche «Partita modificata», i ritiri con la consegna, i calendari e le chiusure delle prenotazioni, le conferme SIAN, le correzioni, le pesate, gli incassi, i ruoli, le regole e le impostazioni. | Registro · cambiata il 29/12/2026 |
| R19 | La pagina non mostra le voci tecniche più vecchie del limite, anche prima che la notte le cancelli. Le altre voci le mostra a qualunque età. | Calcolo · cambiata il 29/12/2026 |
| R20 | La voce «Pesata eliminata», con i pesi e il numero della ricevuta, non si cancella mai da sola (R28): della ricevuta che manca nella numerazione resta chi l'ha eliminata e quando. | Registro · cambiata il 29/12/2026 |
| R21 | Lo storico delle modifiche di una bozza SIAN (valori di prima e di dopo, motivo), gli avvisi accettati, il motivo di un ritardo e le conferme ritirate non si cancellano mai da sole (R28). | Registro · cambiata il 29/12/2026 |
| R22 | Le correzioni dell'olio e gli incassi annullati hanno un loro archivio con chi, quando, motivo e valori: la cancellazione del registro non li tocca. | Registro |
| R23 | La «Conservazione degli eventi tecnici» la cambiano solo amministratori e titolare, in «Impostazioni › Coda, archivio e storico». L'aiuto dice «Solo gli eventi tecnici: quelli da conservare per legge restano. 0 = conserva tutto.» | Permesso · cambiata il 29/12/2026 |
| R24 | Un utente che compare in una voce da conservare (per esempio ha registrato una pesata o un incasso) o in una conferma SIAN non si elimina, neanche dalla pagina tecnica. In «Utenti», «Elimina» propone «Utente da disattivare»: «… ha operazioni da conservare e non si può eliminare: disattivarlo? Le sue sessioni vengono chiuse.» | Blocco · cambiata il 29/12/2026 |
| R25 | I tipi di voce aggiunti nel rilascio precedente hanno il loro nome: «Clienti doppi uniti», «Impostazioni delle pesate modificate», «Configurazione della bilancia modificata», «Pesate aggiunte a una partita», «Aggiunta di pesate annullata» e «Lotto confezionato riclassificato». La voce della cancellazione a mano (R28) non ha un nome e la pagina mostra il suo codice tecnico. | Avviso · cambiata il 29/12/2026 |
| R26 | Le pesate aggiunte a una partita già in coda (per esempio con «Inserisci in coda» quando il cliente ha già una partita dello stesso giorno) sono voci da conservare, non tecniche. La riga dice quante pesate sono entrate in quale partita («2 pesate aggiunte alla partita #14 (…)»), compare tra le «Annullabili» e «Annulla» toglie dalla partita solo le pesate aggiunte. | Registro · cambiata il 29/12/2026 |
| R27 | Ognuno legge solo le voci delle aree che può consultare. Le voci della cooperativa (libro soci, quote, impegni, conferimenti registrati, scelta conferimento o servizio delle pesate, liquidazioni, ristorni) le leggono solo amministratori e titolare. Senza l'accesso alle liquidazioni dei soci non si leggono nemmeno le voci delle fatture per conto dei soci, dei loro documenti fiscali, dei pagamenti ai soci e quelle che nominano un socio. Un tipo di voce nuovo, non ancora assegnato a un'area, lo legge solo l'account principale. | Permesso · scelta provvisoria · cambiata il 29/12/2026 |
| R28 | L'installatore può cancellare a mano, con un comando sul server, le voci da conservare più vecchie di N anni solari interi, con N di almeno 10: con 10, nel 2026 si cancellano le voci fino al 31/12/2015. Senza la conferma il comando dice solo quante sarebbero. La cancellazione resta nel registro con il numero di voci e la soglia, senza un nome. | Registro · scelta provvisoria · cambiata il 29/12/2026 |
| R29 | Il filtro «Tipo evento» elenca sempre tutti i tipi che la pagina conosce, anche quelli che chi legge non vede (R27): scelto uno di questi, la pagina mostra «Nessun movimento trovato.». | Avviso · cambiata il 29/12/2026 |

## Esempio
Con «Conservazione degli eventi tecnici» a 400 giorni:
- il 10 ottobre 2026 l'ufficio elimina la pesata 512, che aveva la ricevuta n. 40, e mette in coda la partita 12;
- «Pesata eliminata» resta senza scadenza, con chi l'ha eliminata (il dettaglio con i pesi e la ricevuta n. 40 è nella pagina tecnica): anche anni dopo si spiega perché nella numerazione manca la ricevuta n. 40 (R20);
- «Inserimento in coda» della partita 12 è una voce tecnica: il 14 novembre 2027, alla stessa ora, sparisce dalla pagina (R19); alle 3:15 della notte dopo viene cancellata (R17).

## Che cosa resta registrato
- Le voci del registro: quelle tecniche per i giorni di conservazione scelti, tutte le altre senza scadenza, salvo la cancellazione a mano dopo almeno 10 anni solari (R17, R18, R28).
- La cancellazione a mano, con il numero di voci cancellate e la soglia (R28).
- Gli archivi propri di alcune funzioni, che durano per sempre: correzioni dell'olio, incassi e il loro annullamento, conferme ed esiti SIAN, avvisi ai clienti, consegne, ricevute.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico) | 400 giorni («Solo gli eventi tecnici: quelli da conservare per legge restano. 0 = conserva tutto.»); un'installazione che aveva 30 giorni passa a 400 | Quanti giorni restano le voci tecniche del registro (R17-R19). |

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
| D1 | Il programma ora conserva per sempre tutte le voci tranne quelle tecniche, che si cancellano dopo 400 giorni (R17, R18): va bene? Va bene anche che le righe automatiche «Pesata aggiornata» restino per sempre, mentre «Partita aggiornata» si cancella? | Titolare | Prima si cancellava tutto dopo 30 giorni, comprese le conferme SIAN, le modifiche delle bozze e le pesate eliminate. L'elenco delle voci tecniche è fisso (R18). |
| D2 | Vi serve vedere nella pagina i valori di prima e di dopo di una modifica? | Titolare, Amministrazione | Oggi si conservano ma non si vedono (R8). |
| D3 | Vi serve cercare nel registro per cliente, partita o giorno? | Amministrazione, Ufficio | Oggi si vedono solo le ultime 120 righe (R13), che in campagna coprono poche ore. |
| D4 | La pagina ora si chiama «Registro attività» (prima «Movimenti»): il nome è chiaro? | Ufficio | La pagina è il registro attività, non il registro delle botti. Restano due messaggi con la parola vecchia: «Nessun movimento trovato.» e «Impossibile caricare i movimenti.» |
| D5 | Il programma ora fa così: l'ufficio non legge nel registro le voci della cooperativa, nemmeno i conferimenti che registra e le scelte conferimento o servizio che fa sulle pesate dei soci, anche se li vede in «Soci» › «Conferimenti» (R27). Va bene? | Titolare | È una scelta provvisoria: il libro soci e le liquidazioni sono solo degli amministratori, e le voci della cooperativa sono state tenute tutte insieme. |
| D6 | Volete poter cancellare le voci da conservare più vecchie di 10 anni? «N anni solari interi» va bene così: con 10, nel 2026 si cancella fino al 31/12/2015 (R28)? | Titolare, Amministrazione | È una scelta provvisoria: 10 anni è il termine di conservazione delle scritture (art. 2220 c.c.), da verificare con il commercialista. |

<!-- tecnico -->
## Riferimenti tecnici
- Scrittura: `apps/backend/oilmill/services/audit.record` (savepoint, eccezioni registrate nel log e mai propagate; `actor_fields`: `user`, `device`, `anonymous`, `system`; `client_info` aggiunge `payload.client = {queued_at, op}` dalle intestazioni `X-Client-Queued-At` e `Idempotency-Key`). Modello `AuditEvent` (`before`, `after`, `undoable`, `undone_at`, indici su tipo e target). Righe automatiche: `signals.py` (`post_save` di `Weighing`, `QueueTicket`; per `Customer` solo il broadcast).
- Lettura: `AuditEventsView` in `views/weighings.py` (`GET /api/v1/audit-events/?limit=&event_type=`, `roles_required(*STAFF)`, da 497ed93 senza il controllo ripetuto nel metodo; `limit` max 200, non numerico 400 `invalid_parameter`, la pagina chiede 120; restituisce `payload` ma non `before`/`after`). Da d54ca920 legge `services/audit.visible_events(user)`: `AUDIT_FAMILIES` dà ogni famiglia (il prefisso del tipo) allo STAFF o a delle capability (`cooperative`: `cooperative.members` o `cooperative.settlement`, ADMINS); una famiglia non elencata è del solo superuser (default-deny, un test scandisce il codice); senza `cooperative.settlement` (`einvoicing.common.sees_member_invoices`) esclude gli eventi con target una fattura `source=member_settlement`, il suo `fiscaldocument`, un `supplierpayment` con imputazioni a liquidazioni di soci, e quelli con `MEMBER_KEYS` nel payload (`member_id`, `member_number`, `member_settlement_id` e plurali). `GET /api/v1/audit-events/types/` (`AuditEventTypesView`, STAFF) dà l'elenco ordinato dei tipi che l'utente legge, entro la conservazione. Scelta provvisoria 57 dei seguiti del backend. UI `apps/web-ui/src/pages/AuditPage.jsx` (`AUDIT_EVENT_TYPES`, `UNDOABLE_EVENTS`, `AUDIT_LIMIT=120`; da d9d398c8 `customer.merged`, `settings.weighing_changed`, `scale_config.changed`, `queue.weighings_attached`, `queue.undo.weighings_attached` e `bottling.lot_reclassified` nell'elenco e in `locales/*/audit.json`, e `queue.weighings_attached` in `UNDOABLE_EVENTS`). Admin di Django: `AuditEventAdmin` in sola lettura.
- Annullamento: `POST /queue-tickets/undo/ {event_id}` → `services/queue.undo` (`UNDOABLE_EVENTS = queue.enqueued, queue.status_changed, queue.removed, queue.weighings_attached`; `stale_status`, `already_undone`, `not_undoable`, da 59946c8f `partita_would_be_empty` per un aggancio che svuoterebbe la partita); permesso `_require_queue_manager` (anche il tablet via API, la pagina è solo STAFF).
- Conservazione (commit ce8cc93): `AuditEvent.retention_class` (`technical`/`regulatory`, deciso alla scrittura da `audit_retention.retention_class` in `services/audit.record`; da 02382ace anche dal payload: un tipo tecnico con `oil_kg`, `oil_liters` o `oil_yield` (il completamento in `queue.status_changed`, `queue.advanced`) è `regulatory`, e la migrazione `0148_audit_queue_oil_regulatory` del rilascio, reversibile, riclassifica quelli già scritti; `db_default="regulatory"`; indice `audit_retention_created`; `models.py:808`), elenco chiuso `audit_retention.TECHNICAL_EVENT_TYPES` (`audit_retention.py:16-28`, default-deny: un tipo nuovo è `regulatory`); `AppConfiguration.audit_history_days` (`default=400`, `models.py:1274`), `retention_cutoff`, `within_retention` (toglie solo le tecniche oltre il limite: `AuditEventsView` in `views/weighings.py:289` e la cronologia della coda in `views/queue.py:311`), `purge_expired_audit_events` (cancella solo `retention_class=technical` prima del limite); i tipi nuovi del rilascio b5c45255 (`customer.merged`, `settings.weighing_changed` con `before`/`after`, `scale_config.changed` con i soli nomi dei campi, `queue.weighings_attached` annullabile da `services/queue.py:57`, `queue.undo.weighings_attached`) non sono in `TECHNICAL_EVENT_TYPES`, quindi `regulatory`; migrazioni `0137_audit_retention_class` (schema) e `0138_audit_retention_data` (30 → 400, classifica gli eventi tecnici esistenti con una copia congelata dell'elenco); task `oilmill.tasks.purge_audit_events` in `CELERY_BEAT_SCHEDULE["purge-audit-events"]` alle 03:15 (`config/settings.py:262-265`), comando `manage.py purge_audit_events`; da df7d0430 `manage.py purge_regulatory_audit --older-than-years N [--yes]` (`REGULATORY_MIN_YEARS=10`, art. 2220 c.c.; `regulatory_cutoff` = 1/1 dell'anno corrente − N, quindi con 10 nel 2026 fino al 31/12/2015; senza `--yes` solo il conteggio; `purge_regulatory_audit_events` in una transazione scrive `audit.regulatory_purged` `{deleted, older_than_years, before}` con `actor=None`), descritto in `docs/go-live.md` §5; scelta provvisoria 13 dei seguiti del backend; UI `pages/SettingsPage.jsx` (`settings.audit_history_days` e `settings.audit_history_help`, da 78abb9f di nuovo «Conservazione degli eventi tecnici», default del modulo 400), PATCH `/app-settings/` ADMINS.
- Utenti con storico: `services/audit.has_regulatory_history` (attore di un evento `regulatory`, o `SianOperation.confirmed_by`/`second_confirmed_by`) e `refuse_deleting_history` (409 `user_has_regulatory_history`, `suggested_action="deactivate"`), chiamata in `views/users.py:177`; admin Django `HistoryAwareUserAdmin` (`admin.py:30`, senza `delete_selected`); UI `pages/UsersPage.jsx` (`KEPT_FOR_HISTORY`, `users.keep_confirm`, `users.codes.user_has_regulatory_history`).
- Storici che dipendono solo dall'audit (tutti `regulatory` dal commit ce8cc93): `weighing.deleted` (snapshot con `receipt_number`, unica traccia della pesata, `services/weighings.delete`), `weighing.edited`, `sian.draft_edited` e `sian.unconfirmed` (`services/sian/review.py`; lo storico della riga in `services/sian/bodies.py` legge `AuditEvent` con `target_type="sianoperation"`), `customer.consent_changed`, `notification_template.updated`, `policy.changed`, `weighing.ingest_conflict`. Storici con tabella propria: `OilCorrection` (`before_*`, `after_*`, `requested_by`, `decided_by`, `reason`), `Payment` (`voided_by`, `void_reason`, `void_kind`), `SianOperation` (`confirmed_by`, `second_confirmed_by`, `revision`, `correction_reason`), `CustomerNotification`.
- Dati personali: regola nel docstring di `AuditEvent`; pulizia delle righe vecchie nella migrazione `0039_scrub_personal_data_from_audit`.
- Test: `apps/backend/oilmill/tests/test_audit_retention.py` (classi, pulizia, utenti con storico), `test_audit_scrub.py`, `test_settings_audit.py`, `test_campaign_numbering_audit.py`; E2E `tests/e2e/audit.spec.js`.
- Gli obblighi di conservazione (fiscali, SIAN, HACCP) sono domande per commercialista, ICQRF e consulente HACCP (piano-ripresa §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R17, R18, D1 | `audit_history_days` ha `default=30` (`models.py:1247`) e la pulizia notturna delle 03:15 (`config/settings.py:221-224`) cancella ogni `AuditEvent` più vecchio, senza eccezioni per tipo (`audit_retention.py:27`): contrasta con l'invariante «ogni mutazione di dominio scrive un AuditEvent», con la decisione del titolare sulle correzioni SIAN «con motivo, storico e doppia verifica» (piano-ripresa §4) e con le conservazioni di 5 e 10 anni di qualità, fatture e HACCP: documenti e registri restano nelle loro tabelle, ma la traccia di chi li ha caricati, scaricati o cambiati dura 30 giorni. **Risolta in ce8cc93 il 29/12/2026**: le voci sono tecniche (l'elenco chiuso `TECHNICAL_EVENT_TYPES`) o da conservare (tutte le altre); pulizia notturna e pagine applicano `audit_history_days`, ora 400, solo alle tecniche. A differenza della proposta, le righe automatiche `weighing.updated` dei segnali restano per sempre (è tecnica solo `queue.updated`): da confermare con D1. | Default 0 (conserva tutto) con una migrazione dei dati; oppure escludere dalla pulizia i tipi di dominio (`sian.*`, `weighing.deleted`, `weighing.edited`, `payment.*`, `credit.*`, `policy.changed`, `oil_correction.*`) e pulire solo quelli automatici (`*.updated` dei segnali). Da decidere con D1. |
| X2 | R20, R21 | Alcuni storici esistono solo nell'audit: la pesata eliminata con pesi e numero di ricevuta (`services/weighings.py:442-448`; la ricevuta se ne va con la pesata, `DeliveryReceipt.weighing` `CASCADE` in `models.py:2323`), le modifiche delle bozze SIAN con motivo e valori (`services/sian/review.py:874`), il motivo del ritardo di una conferma (`:360-361`) e la conferma ritirata con il suo motivo (`:401`): con la pulizia si perdono, mentre correzioni dell'olio e annullamenti degli incassi hanno tabelle proprie. Gravità alta per le bozze SIAN e i buchi nella numerazione delle ricevute. L'elenco completo degli storici SIAN che vivono solo nell'audit (avvisi accettati, motivo del ritardo con l'attestazione AGEA, conferme ritirate o invalidate, scaricamenti del file) è in UC-SIA-02 X1 e UC-SIA-04 X1. **Risolta in ce8cc93 il 29/12/2026**: `weighing.deleted`, `weighing.edited`, `sian.draft_edited`, `sian.confirmed` e `sian.unconfirmed` sono da conservare e la pulizia non li tocca. | Tabelle di storico proprie, o esclusione dalla pulizia (X1). |
| X3 | R8, D2 | `AuditEventsView` non restituisce `before`/`after`: la pagina non mostra i valori che il registro conserva. | Restituirli (sono già senza dati personali) e mostrarli nel dettaglio della riga. |
| X4 | R13, D3 | Limite fisso di 120 righe, filtro solo per tipo; le righe automatiche dei segnali (R4) riempiono presto il limite. | Paginazione e filtri per data, target (`target_type`, `target_id`) e operatore lato servizio. |
| X5 | R11 | `audit.record` ingoia gli errori: una mutazione può restare senza riga di registro, contro l'invariante di CLAUDE.md. | Valutare se far fallire le operazioni di dominio critiche (SIAN, incassi) quando l'audit non si scrive. |
| X6 | R17, Impostazioni | Nel rilascio 0e683540 l'impostazione si chiama ancora «Conservazione dello storico azioni», con l'aiuto «0 = conserva tutto.» (`locales/it/settings.json:48-49`), ma dal commit ce8cc93 vale solo per le voci tecniche: c8f53b1 l'aveva rinominata «Conservazione degli eventi tecnici», be79f10 l'ha riportata al testo vecchio in attesa del backend, che però è nel rilascio. Chi legge la pagina pensa che dopo 400 giorni si cancelli tutto il registro. **Risolta in 78abb9f il 29/12/2026**: «Conservazione degli eventi tecnici», con l'aiuto «Solo gli eventi tecnici: quelli da conservare per legge restano. 0 = conserva tutto.» (R17, R23). | Ripristinare il testo di c8f53b1. |
| X7 | R25 | `customer.merged` (421c052), `settings.weighing_changed` (f2c4669), `scale_config.changed` (00ee933), `queue.weighings_attached` e `queue.undo.weighings_attached` (ab5a453) non sono in `AUDIT_EVENT_TYPES` (`pages/AuditPage.jsx:14`) né in `locales/it/audit.json`: `eventTypeLabel` (`AuditPage.jsx:118`) mostra il codice. **Risolta in d9d398c8 il 29/12/2026**: i cinque tipi, e `bottling.lot_reclassified`, hanno il nome in italiano e in inglese (R25). | Aggiungere i cinque tipi con il nome in italiano e in inglese. |
| X8 | R14, R26 | `services/queue.py:57` annulla anche `queue.weighings_attached`, ma `UNDOABLE_EVENTS` di `pages/AuditPage.jsx:110` ne ha solo tre: l'aggiunta automatica a una partita dello stesso giorno (`partita_join_mode=same_day`, il valore iniziale) non si annulla dal registro. **Risolta in d9d398c8 il 29/12/2026**: `queue.weighings_attached` è tra gli annullabili della pagina, con il suo testo (R14, R26). | Aggiungere `queue.weighings_attached` agli annullabili della pagina, con il suo testo. |
| X9 | R27, R29 | Da d54ca920 la lista è filtrata per famiglia e `GET /api/v1/audit-events/types/` dà i tipi che l'utente legge, ma `pages/AuditPage.jsx` non lo chiama: il filtro «Tipo evento» si costruisce da `AUDIT_EVENT_TYPES` più i tipi visti (`AuditPage.jsx:322`), quindi l'ufficio sceglie anche i tipi `cooperative.*` e trova la pagina vuota. | Costruire le scelte del filtro da `GET /api/v1/audit-events/types/`, come chiede il rapporto dei seguiti (§7). |
| X10 | R25, R28 | `audit.regulatory_purged` (df7d0430) non è in `AUDIT_EVENT_TYPES` né in `locales/*/audit.json`: dopo una cancellazione a mano la pagina mostra il codice. | Aggiungere il tipo con il nome in italiano e in inglese, per esempio «Voci da conservare cancellate a mano». |

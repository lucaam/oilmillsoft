---
id: UC-COM-02
titolo: Avvisare il cliente
area: Comunicazione con clienti e ufficio
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 10
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-COM-02 · Avvisare il cliente

## In breve
Quando la molitura di una partita è finita, l'ufficio può mandare al cliente un **email** o un **SMS** «olio pronto», con i kg e i litri di olio, la resa e il link alla pagina della partita.

I testi vengono da **modelli** che amministratori e titolare scrivono una volta, in italiano e in inglese. Il messaggio parte solo se il cliente ha dato il **consenso** per quel canale e ha il recapito. Gli stessi modelli e canali servono anche ai riepiloghi di pagamento e ai messaggi delle prenotazioni, che hanno regole proprie.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): registra consenso e lingua del cliente; manda l'avviso dalla partita pronta, oppure a tutte le partite pronte insieme.
- **Amministrazione e Titolare**: scrivono i testi nella pagina «Modelli di notifica».
- **Superuser**: abilita e configura i canali email e SMS.
- Durante la campagna, quando le partite diventano «Pronte».

## Prima di iniziare
- Il canale è abilitato e configurato nella pagina «Configurazione» (vedi R29).
- Il cliente ha il consenso per quel canale e il recapito (email o cellulare) nella sua scheda.
- Esiste un modello attivo per l'evento «Olio pronto», per il canale e la lingua del cliente.

## Come si svolge

**Registrare il consenso**
1. L'ufficio apre la scheda del cliente, riquadro «Avvisi al cliente».
2. Accende «Avvisi via email» e/o «Avvisi via SMS», sceglie la «Lingua dei messaggi» (italiano o inglese) e preme «Salva consenso».

**Avvisare una partita**
1. Nella «Coda», sulla scheda di una partita «Pronta» o «Ritirata», l'ufficio preme «Avvisa il cliente via email» o «Avvisa il cliente via SMS».
2. Conferma: «Inviare a Rossi Mario l'SMS «olio pronto per il ritiro»?».
3. L'avviso appare «in invio», poi «inviato» oppure «non inviato» o «saltato» con il motivo.

**Avvisare tutti i pronti**
1. Nella «Coda» l'ufficio preme «Avvisa i pronti».
2. La finestra dice quante partite pronte non hanno ancora un avviso, e lascia scegliere email, SMS o tutti e due.
3. Alla conferma compare il riepilogo: «12 partite · avvisi in invio: 9, saltati: 3», con i motivi.

**Scrivere i testi**
1. Amministrazione o titolare aprono «Modelli di notifica» e scelgono un modello (evento, canale, lingua).
2. Modificano l'oggetto (solo email) e il testo, inserendo i segnaposto con un clic, e accendono o spengono «Attivo».
3. Con «Anteprima» vedono il messaggio su valori di esempio o su una partita pronta vera, poi salvano.
4. Per un evento, canale e lingua che non hanno ancora un modello preme «Nuovo modello», sceglie «Evento, canale e lingua» tra quelli che mancano e scrive oggetto e testo.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il cliente non ha il consenso, il recapito, o il canale è spento | Il pulsante del canale è disattivato e ne mostra il motivo; nell'invio a tutti la partita viene saltata con quel motivo. |
| V2 | Il cliente parla inglese ma manca il modello inglese | Si usa il modello italiano. |
| V3 | La rete cade mentre si preme il pulsante | Compare «Esito non noto: controlla lo stato dell'avviso prima di ripremere»; ripremendo non parte un secondo messaggio (R14). |
| V4 | Il servizio email o SMS non risponde | Dopo i tentativi l'avviso è «non inviato» con il motivo, per esempio «Servizio SMS non raggiungibile». |
| V5 | Partita del conto proprio | Nessun avviso: la partita non ha un cliente da avvisare. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | L'avviso «olio pronto» parte solo quando qualcuno lo chiede: alla fine della molitura il sistema non manda nulla da solo. | Automatico |
| R2 | Si può avvisare solo una partita «Pronta» o «Ritirata»; per le altre: «L'avviso è disponibile solo per moliture completate.» | Blocco |
| R3 | Avvisano ufficio, amministratori e titolare. Tablet della molitura, mulettista e sola lettura non vedono i pulsanti. | Permesso |
| R4 | Prima di ogni invio da una partita il sistema chiede conferma. | Conferma |
| R5 | Per ogni canale si controlla, in quest'ordine: un modello attivo nella lingua del cliente (o in italiano), il consenso per quel canale, il recapito, il canale abilitato. Il primo che manca fa saltare l'avviso con il suo motivo. | Blocco |
| R6 | Il pulsante di un canale che non passa i controlli è disattivato e ne mostra il motivo, per esempio «Il cliente non ha dato il consenso per questo canale», o «Canale non abilitato in Configurazione» per un canale spento. | Avviso · cambiata il 29/12/2026 |
| R7 | Per ogni cliente il consenso a email e SMS parte spento, e la lingua parte italiana, finché l'ufficio non li registra. | Automatico |
| R8 | Consenso e lingua li cambiano ufficio, amministratori e titolare; restano registrati chi e quando, con i valori di prima e di dopo. | Registro |
| R9 | L'invio avviene in sottofondo: l'avviso passa da «in invio» a «inviato», «non inviato» o «saltato». Per un avviso «non inviato» o «saltato» la card dice il motivo in una riga. | Automatico · cambiata il 01/01/2027 |
| R10 | Se la rete non risponde il sistema prova al massimo 3 volte in tutto: dopo il primo tentativo aspetta 1 secondo, dopo il secondo 2 secondi. Ogni tentativo aspetta la risposta al massimo 10 secondi. | Automatico |
| R11 | Un avviso rimasto «in invio» per più di 15 minuti diventa «non inviato» («Avviso perso per strada (nessun esito in 15 minuti)») e non parte più in ritardo. | Automatico |
| R12 | Al momento dell'invio i controlli si rifanno: se nel frattempo il consenso è stato tolto o la partita non è più pronta, l'avviso viene saltato. | Automatico |
| R13 | Dal pulsante della partita si può avvisare più volte lo stesso cliente: ogni invio confermato è un messaggio nuovo, anche se uno è già stato inviato. | Conferma |
| R14 | Ripremere il pulsante dopo un esito incerto non manda un secondo messaggio: il sistema riconosce la stessa richiesta. | Automatico |
| R15 | «Avvisa i pronti» manda l'avviso a tutte le partite «Pronte» del conto terzi che non ne hanno uno inviato o in invio, di qualsiasi giorno e campagna. | Automatico |
| R16 | «Avvisa i pronti» non considera le partite già ritirate. | Calcolo |
| R17 | Per «Avvisa i pronti» una partita è già avvisata se ha un avviso inviato su almeno un canale: l'altro canale non le viene mandato. | Calcolo |
| R18 | Le partite del conto proprio non ricevono avvisi. | Blocco |
| R19 | I modelli li modificano solo amministratori e titolare, nella pagina «Modelli di notifica». | Permesso |
| R20 | C'è al massimo un modello per evento, canale (email, SMS) e lingua (italiano, inglese). Nella pagina si cambiano oggetto, testo e «Attivo»; con «Nuovo modello» si aggiunge un modello solo per una combinazione che non ce l'ha; quando ci sono tutte, la pagina lo dice: «Esiste già un modello per ogni avviso, canale e lingua.». Un modello non si elimina: si spegne. | Permesso · cambiata il 01/01/2027 |
| R21 | Nel testo vanno solo i segnaposto ammessi: per «Olio pronto» nome del frantoio, codice cliente, nome di battesimo, numero della partita, campagna, kg di olio, litri, resa, data e ora di fine molitura, link alla pagina della partita. Un segnaposto inventato blocca il salvataggio: «Segnaposto non ammessi: …». | Blocco |
| R22 | Un segnaposto di un altro evento (per esempio l'importo da pagare in un avviso «olio pronto») si salva, ma nel messaggio esce vuoto. | Calcolo |
| R23 | Un SMS oltre 480 caratteri dà solo un avviso: «SMS oltre 480 caratteri: verrà diviso in più messaggi». | Avviso |
| R24 | I valori escono nella lingua del cliente: «37,79» e «28/12/2026 14:30» in italiano, «37.79» e «28 Dec 2026, 14:30» in inglese. | Calcolo |
| R25 | Il link del messaggio porta alla scheda pubblica della ricevuta della partita stampata per ultima come copia cliente, quella con il PIN che il cliente ha in mano; se nessuna copia cliente è stata stampata, a quella della prima pesata (vedi [UC-COM-01](UC-COM-01-portale-cliente.md) R37). | Calcolo · cambiata il 29/12/2026 |
| R26 | Se l'indirizzo pubblico del frantoio non è impostato, un modello che contiene il link avvisa «Indirizzo pubblico non configurato: il link potrebbe non aprirsi dal telefono del cliente.», e l'avviso resta anche dopo «Anteprima». | Avviso · cambiata il 30/12/2026 |
| R27 | Un modello spento non si usa: se non c'è un altro modello attivo (per esempio quello italiano), l'avviso viene saltato con «Nessun template attivo per questo canale». | Blocco |
| R28 | Il messaggio va solo al recapito del cliente, senza copie ad altri. | Automatico |
| R29 | Abilitare e configurare email («Email (SMTP)») e SMS («SMS») spetta solo al superuser, nella pagina «Configurazione». All'inizio i due canali sono spenti. | Permesso · configurabile |
| R30 | Il sistema non conserva né il testo inviato né il recapito: restano chi ha chiesto l'avviso, quando, canale, lingua, esito e motivo. | Registro |
| R31 | I messaggi delle prenotazioni (codice, conferma, promemoria, annullamento) si scrivono nella stessa pagina e usano gli stessi canali, ma vanno al recapito della prenotazione senza chiedere il consenso (vedi [UC-CON-05](../conferimento/UC-CON-05-prenotare-molitura.md)). | Automatico |
| R32 | Con i messaggi in uscita spenti dall'installazione (per esempio su una copia di prova del gestionale), nessun email né SMS parte: il pulsante resta attivo, ma ogni avviso finisce «non inviato» con «Canale non abilitato in Configurazione». | Blocco · configurabile · cambiata il 29/12/2026 |
| R33 | Nella pagina dei modelli, un canale spento è segnalato con «Il canale non è abilitato in Configurazione: gli avvisi verranno saltati.». Amministratori e titolare lo leggono, ma solo il superuser può accendere il canale (R29). | Avviso |
| R34 | Nell'anteprima sui valori di esempio il link compare come «https://[indirizzo pubblico]/public/weighing?t=esempio», mai con un indirizzo che possa sembrare vero; nell'anteprima su una partita pronta vera compare il link che riceverebbe il cliente. | Automatico |
| R35 | Le email ai clienti hanno l'aspetto del frantoio: in alto il logo, o il nome se il logo manca o non si può usare; poi il testo del modello, dove il link alla pagina della partita diventa il pulsante «Vedi la tua partita», con sotto la riga «Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta.»; in fondo la ragione sociale (o il nome del frantoio), l'indirizzo dello stabilimento, o la sede legale se lo stabilimento non è indicato, e la partita IVA. Il pulsante apre la scheda pubblica della ricevuta, senza accesso; la parte che si apre con il PIN resta l'«Area cliente» (vedi [UC-COM-01](UC-COM-01-portale-cliente.md)). Il pulsante ha il colore principale del frantoio, scurito quanto basta per leggersi bene. L'email porta anche il solo testo, come prima; se l'aspetto non si può costruire, parte con il solo testo. | Automatico · scelta provvisoria · cambiata il 02/01/2027 |
| R36 | Nell'elenco dei modelli «Anteprima» mostra l'email come la vedrà il cliente, o l'SMS come un fumetto, sui dati di esempio («Dati di esempio, non di un cliente reale.»); l'editor usa la stessa anteprima. Sui dati di esempio il pulsante e il link dell'email si vedono ma non si aprono, e sotto il pulsante c'è «Esempio: nel messaggio vero il pulsante apre la pagina della partita del cliente.»; su una partita vera si aprono. Se l'anteprima non riesce, «Riprova» rifà la stessa bozza. | Automatico · scelta provvisoria · cambiata il 02/01/2027 |
| R37 | In «Configurazione», finché le impostazioni di email e SMS non si leggono la scheda non mostra il modulo, e se la lettura non riesce mostra l'errore con «Riprova»: un salvataggio non rimette mai i canali spenti dei valori iniziali. | Blocco · cambiata il 01/01/2027 |
| R38 | Nell'editor di un modello, se le partite pronte per l'anteprima non si leggono, compare il motivo, oppure «Partite non lette: l'anteprima usa i valori di esempio.», con «Riprova». Intanto l'anteprima funziona sui valori di esempio. | Avviso |

## Esempio
Il testo iniziale dell'SMS italiano, con i valori di esempio dell'anteprima:

> Frantoio: olio pronto, partita n. 12: 37,79 kg (41,25 L), resa 13,74 %. Dettagli: (link alla pagina della partita)

L'email italiana iniziale ha oggetto «Olio pronto per il ritiro - Frantoio» e dice: «la molitura della partita n. 12 (campagna 2026/27) è stata completata il …; olio prodotto: 37,79 kg (41,25 L), resa 13,74 %; può ritirarlo presso Frantoio».

## Che cosa resta registrato
- Sulla partita: l'elenco degli avvisi con canale, lingua, chi l'ha chiesto, quando, esito e motivo; l'ultimo esito si vede sulla scheda della partita.
- Nel «Registro attività»: l'avviso richiesto con la partita, i canali e gli esiti, per 400 giorni; le modifiche dei modelli con il testo di prima e di dopo e le modifiche del consenso, senza scadenza (vedi [UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md)).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Abilita email» con server, porta, utente, password, «Usa TLS», «Email del mittente» (Configurazione › Email (SMTP)) | spento; porta 587, TLS acceso | Senza canale abilitato e server indicato gli email si saltano (R5). |
| «Abilita SMS» con «URL del webhook», «Token di autenticazione», «Mittente» (Configurazione › SMS) | spento | Come sopra, per gli SMS. |
| «Attivo» di ogni modello (Modelli di notifica) | acceso | Un modello spento non si usa (R27). |
| Messaggi in uscita (impostazione dell'installazione, la cambia il tecnico) | accesi | Spenti, nessun avviso parte (R32). |

## Casi d'uso collegati
- [UC-COM-01 · Il portale del cliente dal QR](UC-COM-01-portale-cliente.md): la pagina che il link apre.
- [UC-PAG-04 · Sollecitare i pagamenti](../pagamenti/UC-PAG-04-solleciti.md): i riepiloghi di pagamento, con gli stessi modelli e canali.
- [UC-CLI-04 · Consensi e dati personali del cliente](../clienti/UC-CLI-04-consensi-privacy.md): il consenso nella scheda del cliente.
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md): dove si trovano i pulsanti.
- [UC-CON-05 · Prenotare la molitura](../conferimento/UC-CON-05-prenotare-molitura.md): i messaggi delle prenotazioni.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Volete che l'avviso «olio pronto» parta da solo quando la molitura è completata? | Titolare, Ufficio | Oggi parte solo quando l'ufficio preme il pulsante (R1). |
| D2 | Chi registra il consenso del cliente agli avvisi, e quando (alla prima pesata, in ufficio)? | Ufficio | Parte spento per tutti (R7): senza consenso nessun avviso parte. |
| D3 | Deve essere possibile avvisare di nuovo una partita già avvisata? | Ufficio | Oggi dal pulsante sì, da «Avvisa i pronti» no (R13, R17). |
| D4 | «Avvisa i pronti» deve includere anche le partite pronte da molti giorni o di campagne passate? | Ufficio | Oggi include tutte le partite «Pronte» mai avvisate (R15). |
| D5 | Il testo iniziale dice «può ritirarlo»: va bene anche per l'olio lasciato in deposito e per le partite già ritirate, che si possono avvisare? | Titolare | Il modello è uno solo per tutte le partite pronte o ritirate (R2). |
| D6 | Quali canali userete davvero (email, SMS o tutti e due), e con quale servizio SMS? | Titolare | Oggi tutti e due sono spenti (R29). |
| D7 | Vi servono messaggi in altre lingue oltre italiano e inglese? | Ufficio | Oggi le lingue sono solo queste due (R20). |
| D8 | Il programma ora fa così (R35, R36): il pulsante delle email si chiama «Vedi la tua partita», con sotto la riga sul PIN della ricevuta, e apre la pagina della partita, la stessa del QR, senza un accesso del cliente; nell'anteprima con i dati d'esempio pulsante e link non si seguono. Va bene? | Titolare | È una scelta provvisoria (scelta 88 del piano di ripresa): la conferma il titolare. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/notices.py` (`check`, `availability`, `request_notifications`, `bulk_candidates`, `notify_ready`, `expire_stale`, `send_notification_task`, `deliver`; costanti `SMS_WARNING_LENGTH=480`, `QUEUED_EXPIRY=15 min`, `SEND_TIMEOUT_SECONDS=10`, `SEND_ATTEMPTS=3`, `BACKOFF_SECONDS=1`, `READY_STATUSES={completed, collected}`).
- Viste: `views/notices.py` (`/notification-templates/` GET e POST, `/{id}/` GET e PATCH, `/{id}/preview/`: ADMINS; un POST per evento, canale e lingua che hanno già un modello è 409 `template_exists`, «Esiste già un template per evento, canale e lingua.» (400 fino al commit 40d71018), anche quando due creazioni si incrociano: dal commit b5680022 il salvataggio è in un savepoint e l'`IntegrityError` del vincolo `uq_notification_template` diventa `_template_exists()`, non più un 500 (R20); `POST /notifications/customer/` con `Idempotency-Key`, `/notifications/oil-ready/bulk/`, `/notifications/oil-ready/candidates/`, `/customer-notifications/`, `PUT /customers/{id}/notification-consent/`: STAFF).
- Modelli iniziali: migrazione `0056_seed_notification_templates` (oil_ready it/en × email/sms); riepiloghi `0067`, `0078`; prenotazioni `0119`. Segnaposto per evento: `PLACEHOLDERS_BY_EVENT`; `oil_ready`: `mill_name`, `customer_number`, `first_name`, `queue_number`, `campaign`, `oil_kg`, `oil_liters`, `yield_percent`, `completed_at`, `portal_url`.
- Canali: `AppConfiguration.notification_*` (`models.py`), PATCH di `/app-settings/` solo superuser per i campi `notification_*` (`fields_require(SUPERUSER, prefixes=…)` in `views/settings_dashboard.AppSettingsView`, commit b6e8b53), UI `pages/AdminPage.jsx`. Testi `notices.reason.channel_disabled` e `notices.channel_not_configured` con `$t(nav.admin)` = «Configurazione» (commit 2799bc9b); dal commit cc015e9d anche il `detail` del server per `channel_disabled` (`views/notices.DETAILS`) dice «Canale non abilitato in Configurazione.», non più «in Amministrazione». SMS: POST JSON `{to, message, sender}` al webhook.
- Indirizzo del link: `PUBLIC_BASE_URL` (`OILMILL_PUBLIC_BASE_URL`), altrimenti il primo `CSRF_TRUSTED_ORIGINS` (`notices.public_base_url`). Avvisi del modello (R23, R26): `notices.warnings_for(channel, body, rendered=…)`, `public_base_url_missing` se il testo contiene `{portal_url}` senza `PUBLIC_BASE_URL`; dal commit d9d826df l'anteprima (`NotificationTemplatePreviewView`) cerca i segnaposto sul testo prima della composizione e misura l'SMS sul testo composto (prima li cercava sul testo composto, dove il link è già scritto, e l'avviso non compariva mai; la pagina, con `warnings = preview?.warnings ?? template.warnings`, perdeva anche quello del modello). Link di esempio (R34, commit cdf13db0): `pages/notification-templates/TemplatePreview.jsx` (`SAMPLE_LINK`, `sampleLinkShown`, anche sull'HTML dell'`iframe`) sostituisce l'host del link `/public/weighing?t=esempio` con `notices.preview_public_host` («[indirizzo pubblico]»); il link di una partita vera resta com'è. Link della partita (R25): `notices.portal_url`, il link valido con il `pin_issued_at` più recente tra le pesate della partita, altrimenti `first_weighing` (commit 3b6760c3).
- Messaggi in uscita (R32): `OUTBOUND_MESSAGES_ENABLED` (`OILMILL_OUTBOUND_MESSAGES_ENABLED`, default true, `config/settings.py`); spento, `notices.deliver` restituisce `channel_disabled` senza inviare (commit 9c52ba98); `check` e `availability` non lo leggono, quindi i pulsanti restano attivi. Con Redis giù l'avviso diventa `failed/broker_unavailable` in circa un secondo (`apply_async(..., retry=False)`, 6c6adde6).
- UI: `pages/NotificationTemplatesPage.jsx` (route `notification_templates`, ADMINS; PATCH, e POST con «Nuovo modello» per le sole combinazioni mancanti, `missingTemplates`, commit a7096048; elenco ordinato per evento, canale e lingua, 6bc3e370), `features/notifications/NotifyActions.jsx`, `QueueNoticeToolbar.jsx`, `ConsentPanel.jsx`, `noticeText.js`; capability `queue.notify_customer` (STAFF), `notice_templates.write` (ADMINS).
- Prenotazioni: `services/booking_notices.py` (nessun consenso, base giuridica art. 6.1.b da confermare). Riepiloghi di pagamento: `notices.request_reminders` (UC-PAG-04).
- La base giuridica degli avvisi di servizio (consenso o contratto) è una domanda per il consulente privacy (piano-ripresa §7).
- Test: `apps/backend/oilmill/tests/test_notices.py`; E2E `tests/e2e/notices.spec.js`.
- Specifica: `docs/specs/fase-2-funzioni-competitor.md` F8 (nessun invio automatico in questa ondata, §7 D10).
- Email con il marchio (R35; 0fd3c6a8, #105; 712a8545, #109): `services/notice_email.py` (`layout`, `footer`: `legal_name` o `mill_name`, `plant_address` o `registered_office`, `vat_number`; `palette`: il primario scurito a 6,5:1 per il pulsante; `mill_logo` legge il logo con `pdf.logo_data` dal commit 3c85007b (#171), prima con `images.check_size`, logo inline `cid:`) e `templates/oilmill/notice_email.html` con l'autoescape. Il messaggio è `multipart/related[alternative[testo, html], immagine]`; se `layout` fallisce, `message` manda il solo testo. L'anteprima (POST) ha in più `html`, con il logo in `data:` (null per gli SMS), e `NotificationTemplatesPage` la apre dall'azione di riga in un `<iframe sandbox>` (R36); da 0e5beb48 (#111) l'anteprima dell'editor riprova la stessa bozza (`TemplatePreview` con `onRetry={runPreview}`, `NotificationTemplatesPage.jsx:354` al commit 8299aad4). Da a7c7fd67 (#108) la scheda delle notifiche di `AdminPage` non mostra il modulo senza la lettura (R37), e `NotifyActions` scrive il motivo di un avviso fallito o saltato (`notice-status-<id>`).
- Pulsante e anteprima di esempio (R35, R36; commit bccff151, #156): `notice_email.BUTTON_LABELS` («Vedi la tua partita», «See your batch»), `PIN_HINTS` sotto il pulsante e, solo con `sample`, `SAMPLE_NOTES`; `blocks`, `layout` e `preview` hanno `sample`, che scrive il link del portale come testo e il pulsante come `<span>` in `templates/oilmill/notice_email.html`. `NotificationTemplatePreviewView` passa `sample` quando manca `ticket_id` (e per gli eventi delle prenotazioni). Test `test_notice_email.py`, `test_notices.py`; E2E `tests/e2e/notice-template-preview.spec.js`.
- Partite dell'anteprima (R38; commit 885e8c93, #158): `TemplateDrawer` in `NotificationTemplatesPage.jsx` tiene `ticketsError` (`describeError` con `notices.preview_tickets_failed`) e lo mostra con `ErrorAlert` e `onRetry` (`notice-preview-tickets-error`); l'elenco resta vuoto e l'anteprima usa i valori di esempio.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R22 | `NotificationTemplateSerializer.validate` chiama `text_errors(text)` senza evento: accetta i segnaposto di tutti gli eventi, che poi `format_values` rende vuoti. La specifica F8 ammette solo i segnaposto dell'evento. | Validare con `text_errors(text, template.event)`. |
| X2 | R13, D3 | `CustomerNotificationSendView` non controlla gli avvisi già `sent` o `queued` (l'idempotenza copre solo lo stesso tentativo), mentre `notify_ready` li salta. | Un avviso o una conferma esplicita «già avvisato il …», secondo D3. |
| X3 | Pagina dei modelli | L'elenco delle partite per l'anteprima (`/queue-tickets/?status=completed`) nasconde un errore di caricamento come lista vuota (piano-ripresa §6) e può proporre partite del conto proprio, la cui anteprima risponde 409 `own_partita_not_supported`. **In parte risolta in 885e8c93 il 02/01/2027** (R38): l'editor dice quando le partite non si leggono, con «Riprova», e intanto usa i valori di esempio. Resta che l'elenco (`/queue-tickets/?status=completed&page_size=50`, `NotificationTemplatesPage.jsx`) propone anche partite del conto proprio, la cui anteprima risponde 409 `own_partita_not_supported` (`notices.values_for`). | Mostrare l'errore e filtrare le partite conto terzi. |
| X4 | R29 | La pagina dei modelli avvisa «canale non configurato», ma amministratori e titolare non possono configurarlo: serve il superuser. **Ancora aperta il 29/12/2026**; in più i testi dicono «in Amministrazione» (`locales/it/notices.json:57` e `:125`), mentre dal commit 24b01e21 la pagina si intitola «Configurazione» e «Amministrazione» è un gruppo del menu. **In parte risolta in 2799bc9b il 29/12/2026**: i due testi dicono «in Configurazione», l'etichetta del menu (R32, R33). Resta che amministratori e titolare leggono l'avviso ma non possono accendere il canale. Dal commit cc015e9d (29/12/2026) anche il motivo che manda il server dice «Configurazione». | Dirlo nel messaggio, o aprire la configurazione dei canali agli ADMINS. |
| X5 | R26, R34 | Trovata nell'aggiornamento del 30/12/2026. L'anteprima calcolava i suoi avvisi sul testo già composto (`views/notices.py`, `warnings_for(template.channel, rendered)`), dove al posto di `{portal_url}` c'è già il link: senza indirizzo pubblico l'avviso di R26 non compariva mai, e dopo «Anteprima» la pagina perdeva anche quello del modello. In più l'anteprima sui valori di esempio mostrava il link sull'indirizzo di riserva del server (`notices.public_base_url`), che senza indirizzo pubblico può essere uno di sviluppo (`http://localhost:5173/public/weighing?t=esempio`). **Risolta in d9d826df e cdf13db0 il 30/12/2026**, come nella proposta: l'avviso resta dopo l'anteprima (R26) e il link di esempio mostra «[indirizzo pubblico]» (R34). | Cercare i segnaposto sul testo prima della composizione; nel link di esempio un indirizzo segnaposto. |

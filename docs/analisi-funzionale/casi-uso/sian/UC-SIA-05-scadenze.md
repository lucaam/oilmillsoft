---
id: UC-SIA-05
titolo: Tenere sotto controllo le scadenze SIAN
area: Registro SIAN
attori: [Amministrazione, Titolare, Ufficio]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 8
aggiornato: 2027-01-01
codice: 8299aad4
---

# UC-SIA-05 · Tenere sotto controllo le scadenze SIAN

## In breve
Ogni operazione va registrata sul SIAN entro 6 giorni dalla data in cui avviene. Il gestionale calcola la scadenza di ogni riga, segnala quelle «in scadenza» e quelle «scadute» nella dashboard, nel registro e nel riepilogo del mattino, e chiede un motivo per le registrazioni tardive. Qui si descrivono anche le regole generali del registro: da quando parte, codice dello stabilimento e CUAA del frantoio.

## Chi lo fa e quando
- **Il sistema**: calcola le scadenze, ogni mattina ricalcola i ritardi e manda il riepilogo.
- **Ufficio, amministratori e titolare**: guardano la dashboard e il registro ogni giorno.
- **Amministratori e titolare**: impostano le regole del registro, una volta all'inizio e quando cambia qualcosa.

## Prima di iniziare
- Il termine in vigore nelle «Soglie di legge» (6 giorni).
- Le regole del registro impostate: «Inizio del registro», «Codice dello stabilimento», «CUAA del frantoio».

## Come si svolge
1. La mattina l'ufficio apre la «Dashboard»: il riquadro «Registro SIAN» mostra «In scadenza (entro 2 giorni)» e «Scadute».
2. «Mostra» apre il «Registro SIAN» filtrato su quelle righe; ogni riga ha la sua «Scadenza» con lo stato.
3. L'amministrazione conferma e invia prima le righe che scadono prima ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md), [UC-SIA-04](UC-SIA-04-invio-esiti-rettifiche.md)).
4. Per una riga già scaduta, alla conferma indica il motivo del ritardo.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il frantoio è in una zona senza banda larga | Il termine è di 7 giorni. |
| V2 | La legge cambia il termine (per esempio i 3 giorni annunciati) | Si crea una nuova versione della soglia di legge, valida da quel giorno ([UC-CTR-04](../controllo/UC-CTR-04-regole-soglie.md)). |
| V3 | Il SIAN non funziona e AGEA lo attesta | Alla conferma si sceglie «Malfunzionamento del SIAN attestato da AGEA». |
| V4 | Il registro nel gestionale parte a campagna iniziata | Si imposta «Inizio del registro»: i fatti precedenti non hanno bozze e la loro giacenza fa da punto di partenza. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Scadenza = data dell'operazione + 6 giorni, festivi compresi. | Calcolo · configurabile |
| R2 | Con «Frantoio in zona senza banda larga» il termine è di 7 giorni. | Calcolo · configurabile |
| R3 | Il termine è quello della soglia di legge in vigore nel giorno dell'operazione; senza soglia vale 6 giorni. | Calcolo |
| R4 | Una rettifica o un annullamento di una riga già registrata scade dal giorno in cui nasce + il termine. | Calcolo |
| R5 | Una nuova registrazione dopo un rifiuto, uno scarto o un annullamento scade dalla data dell'operazione + il termine: spesso è già scaduta. | Calcolo |
| R6 | La S0 settimanale del banco è datata la domenica e scade il sabato dopo. | Calcolo |
| R7 | Spostando la data di una T0A o T0B si sposta la scadenza. | Calcolo |
| R8 | «In scadenza»: le righe che scadono da oggi a oggi + i «Giorni di preavviso» (2 all'inizio) e non sono ancora inviate, o sono in un file non ancora «Caricato sul portale». | Calcolo · configurabile · cambiata il 29/12/2026 |
| R9 | «Scaduta»: le righe con la scadenza passata che non sono ancora inviate, o che sono in un file non ancora «Caricato sul portale». | Calcolo |
| R10 | Una riga caricata sul portale e in attesa d'esito non è scaduta. | Calcolo |
| R11 | «Caricata dopo il termine»: la riga è stata caricata sul portale dopo la sua scadenza. | Registro |
| R12 | Una riga esportata ma non caricata che mostra «In scadenza» compare anche nel conteggio «In scadenza» della dashboard, nel filtro del registro e nel riepilogo del mattino. | Calcolo · cambiata il 29/12/2026 |
| R13 | La dashboard mostra il riquadro «Registro SIAN» a ufficio, amministratori e titolare. | Permesso |
| R14 | Nel riepilogo delle notifiche, «Scadenze SIAN: N» somma righe in scadenza e scadute. | Calcolo |
| R15 | Ogni mattina alle 7:30, se il «Riepilogo del mattino» è acceso, l'ufficio riceve «Registrazioni SIAN in scadenza o scadute: N». | Automatico · configurabile |
| R16 | Il riepilogo arriva anche come notifica push solo se le «Notifiche push degli eventi dell'ufficio» sono accese (all'inizio spente). | Automatico · configurabile |
| R17 | Ogni mattina alle 6:30 il controllo «Termine di registrazione» si ricalcola sulle righe aperte già verificate. | Automatico |
| R18 | Una riga scaduta mostra «In ritardo di N giorni (termine …)» e si conferma con il motivo del ritardo ([UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R23). | Avviso · configurabile |
| R19 | «Inizio del registro» vuoto (come all'inizio) vuol dire che tutti i fatti presenti creano bozze. | Automatico · configurabile |
| R20 | Con «Inizio del registro» impostato, i fatti precedenti non creano bozze, non si possono classificare o certificare in quella data, e la loro giacenza è il punto di partenza del controllo della giacenza. | Automatico · configurabile |
| R21 | «Codice dello stabilimento»: lettere, cifre, «-», «/» e «_», al massimo 20 caratteri; finisce nel nome del file e nelle istruzioni dell'invio. Senza, ogni riga ha un avviso. | Avviso · configurabile |
| R22 | «CUAA del frantoio»: 16 caratteri (codice fiscale) o 11 cifre (partita IVA); nel registro attività resta solo «impostato». | Blocco · configurabile |
| R23 | Il «CUAA del frantoio» oggi non viene usato: non va nel file e nessun controllo lo chiede. | Registro |
| R24 | «Origine predefinita»: la macro-area dell'olio senza provenienza indicata, all'inizio 1 (Italia). | Calcolo · configurabile |
| R25 | Le regole del registro le cambiano solo amministratori e titolare; l'ufficio le legge. Ogni cambio resta nel registro attività. | Permesso |
| R26 | La «Riconciliazione» segnala le moliture senza registrazione SIAN e quelle con olio diverso da quello inviato, senza tolleranza ([UC-PAG-06](../pagamenti/UC-PAG-06-riconciliazione.md)). | Avviso |
| R27 | Su una riga esportata in un file non ancora «Caricato sul portale», la spiegazione della scadenza dice «In scadenza: il file è esportato ma non ancora caricato sul portale.» oppure «Scaduta: il file è esportato ma non ancora caricato sul portale.». | Avviso |
| R28 | Nel «Registro SIAN» la scadenza di una riga si legge con un'icona, una parola e la data, non più dal solo colore: «Scaduta …», «In scadenza …», «Nei termini …» o «In ritardo …». Sul telefono ogni riga è una card con il soggetto per titolo e il codice come etichetta, e si apre con un tocco. | Automatico · cambiata il 01/01/2027 |

## Esempio
Molitura completata lunedì 10/11/2026 (T0A), «Giorni di preavviso» 2.

| Giorno | Stato della riga |
|---|---|
| 12/11 | nei termini |
| 14/11, 15/11, 16/11 | «In scadenza» (la scadenza è il 16/11) |
| 17/11 | «Scaduta»; il controllo dice «In ritardo di 1 giorno (termine 16/11/2026)»; la conferma chiede il motivo |
| esportata il 15/11, non ancora caricata, il 15/11 | «In scadenza», anche nel riquadro della dashboard; la scadenza spiega che il file non è ancora caricato sul portale (R27) |
| esportata il 15/11, mai caricata, il 17/11 | «Scaduta»; anche qui la scadenza spiega che il file non è ancora caricato |
| esportata il 15/11, caricata il 17/11 | «Caricata dopo il termine», prima e dopo l'esito |

In zona senza banda larga la scadenza sarebbe il 17/11.

## Che cosa resta registrato
- Sulla riga: data dell'operazione e scadenza; sull'invio: il giorno in cui è stato caricato.
- Nel registro attività: il motivo di ogni registrazione tardiva e ogni cambio delle regole, senza scadenza automatica (vedi [UC-SIA-02](UC-SIA-02-rivedere-confermare.md) R38); ogni riepilogo del mattino inviato, per 400 giorni ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R17, R18).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Termine di registrazione SIAN» (Regole amministrative › Conformità › Soglie di legge) | 6 giorni, dal 1/1/2014 | R1, R3 |
| «Frantoio in zona senza banda larga (7 giorni)» (Regole amministrative › Giacenze) | spento | R2 |
| «Giorni di preavviso» (Regole amministrative › Registro SIAN) | 2 (da 0 a 30) | R8 |
| «Inizio del registro» (stessa sezione) | vuoto | R19, R20 |
| «Codice dello stabilimento», «CUAA del frantoio», «Origine predefinita» (stessa sezione) | vuoto, vuoto, 1 | R21-R24 |
| «Riepilogo del mattino (7:30)» e «Notifiche push degli eventi dell'ufficio» (Regole amministrative › Notifiche) | acceso; spento | R15, R16 |
| «Termine di registrazione» tra i «Controlli» (Regole amministrative › Registro SIAN) | avviso | R18 |

## Casi d'uso collegati
- [UC-CTR-01 · La dashboard](../controllo/UC-CTR-01-dashboard.md) e [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): dove compaiono le scadenze.
- [UC-CTR-04 · Regole amministrative e soglie di legge](../controllo/UC-CTR-04-regole-soglie.md): la soglia del termine.
- [UC-PAG-06 · Riconciliare molitura, incassi, documenti e SIAN](../pagamenti/UC-PAG-06-riconciliazione.md).
- [UC-ACC-04 · Impostare i dati del frantoio](../accesso/UC-ACC-04-dati-frantoio.md).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Da che giorno deve partire il registro nel gestionale? Prima di quel giorno le registrazioni le avete fatte altrove? | Titolare, Amministrazione | Decide «Inizio del registro» (R19, R20); va impostato una volta e non spostato dopo aver inviato righe. |
| D2 | Il frantoio è in una zona senza banda larga? | Titolare | Cambia il termine da 6 a 7 giorni (R2). |
| D3 | Bastano 2 giorni di preavviso? | Amministrazione | R8. |
| D4 | Qual è il codice dello stabilimento sul SIAN, e il CUAA con cui il frantoio tiene il registro? | Amministrazione | Senza codice ogni riga ha un avviso (R21); il CUAA oggi non serve a nulla (R23). |
| D5 | Volete il riepilogo del mattino anche come notifica sul telefono? | Ufficio | R16. |

<!-- tecnico -->
## Riferimenti tecnici
- Scadenze: `services/sian/register.due_for`, `registration_term` → `services/stock.registration_days` (soglie `SIAN_REG_DAYS` 6 e `SIAN_REG_DAYS_NO_BROADBAND` 7, migrazioni `0061` e `0072`; senza soglia `LATE_DAYS=6` con log di errore). Stati: dal commit b216f664 una sola regola, `services/sian/review.due_state` (`review.py:1167`, un `Case` SQL: `overdue`, `soon`, `ok` per le righe aperte e le `exported` con `submission__uploaded_at` nullo; `late` per una riga inviata caricata dopo la scadenza; poi `ok` per le `exported`, `none` per le altre). `review.with_due_state` la annota sull'elenco e sul dettaglio (`views/sian._lines`; `bodies.line_body` legge `line.due_state`), e la stessa espressione decide il filtro `?due_state=` (`review.due_filter`) e i conteggi `review.due_counts` della dashboard e del riepilogo. Prima c'erano due copie, `bodies.due_state` in Python e `due_filter` (commit 339f48b: `soon`, come `overdue`, prende anche le `exported` non caricate); le righe che passano il filtro non cambiano. Ricalcolo `review.deadline_refresh` (task `sian_hooks.deadline_refresh`, `sian-deadline-refresh` 6:30, solo righe con `check_results` non vuoti). Riepilogo: `services/staff_alerts.run_digest` (7:30, `staff_digest_enabled=True`, `push_staff_events=False`), `summary()["sian_due"]`, entrambi da `staff_alerts._sian_due` con `review.due_counts` (dal commit fac4e8ad senza `sian_hooks.due_counts`, tolto).
- Politica: `AdminPolicy` sezione `sian` (`sian_due_warning_days=2`, `sian_registry_start_date=None`, `sian_establishment_code=""`, `sian_operator_cuaa=""`, `sian_default_origin_code="1"`), validazione `review._policy_errors` (`ESTABLISHMENT`, `OPERATOR_CUAA`), audit con CUAA mascherato `review._masked`. Base della giacenza: `services/sian/ledger.base_stock`.
- Viste: `GET /api/v1/sian/deadlines/` (STAFF), `GET/PATCH /api/v1/admin-policy/sian/` (STAFF lettura, ADMINS scrittura).
- UI: `apps/web-ui/src/features/sian/SianDeadlinesPanel.jsx` (montato da `pages/Dashboard.jsx` con `can(user, 'sian.read')`), `SianPolicyPanel.jsx`, `features/compliance/ThresholdsPanel.jsx`. Testo del ritardo `sian.check_details.deadline_one` e `_other` (commit 082204d3), con il termine come data (`formatDate`, commit e1c817bb; prima la data ISO). Spiegazione della scadenza (commit f9c0027): `SianOperationsTable.DueBadge` usa `sian.due_states.soon_exported` e `overdue_exported` per una riga `exported` con `due_state` `soon` o `overdue`.
- Test: `apps/backend/oilmill/tests/test_sian_drafts.py` (P10, P23), `test_sian_reconciliation.py` (P11, P12); E2E `tests/e2e/sian.spec.js` ADM4-5.
- Specifiche: `docs/specs/amministrazione-parere-ondata-f.md` §2 «Scadenze»; punti aperti `docs/piano-ripresa.md` §6 «Ondata F, registro SIAN».
- Da 59ddd094 (#130) `SianOperationsTable.jsx:47` scrive `sian.due_badge.<due_state>` con la data (R28); il drawer della riga mostra prima il modulo, con «Dettaglio della riga» chiuso.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12 | Punto aperto noto: `bodies.due_state` dà `soon` anche a una riga `exported` non caricata, mentre `due_filter("soon")` considera solo le righe aperte; il conteggio e il filtro della dashboard la escludono. **Risolta in 339f48b il 29/12/2026**: `due_filter("soon")` prende anche le righe esportate in un file non caricato (R8, R12). | Allineare `due_filter("soon")` a `due_state` per le esportate non caricate. |
| X2 | R23 | `sian_operator_cuaa` è validato e mascherato, ma nessun servizio lo usa: non è in `provisional_csv_v0` né in un controllo. | Scriverlo in `LEGGIMI.txt` e nel file, o toglierlo finché non serve al tracciato ufficiale. |
| X3 | R20 | Confermata dalla lettura del codice il 28/12/2026; manca il test. Nessun controllo impedisce di spostare in avanti `sian_registry_start_date` dopo aver inviato righe (`review._policy_errors`, `review.py:1090-1096` a a7df9405, controlla solo il formato). Da quel momento `spec_for` restituisce None per i fatti precedenti (`sources._before_start`, `sources.py:215-217`). Il primo `sync` di quelle chiavi (la verifica o la conferma di una loro bozza aperta, `review._refresh`; un hook sul fatto) le tratta come fatti spariti (`register._gone`, `register.py:454-478`): una bozza mai inviata si annulla, una riga inviata riceve una bozza di annullamento. Inoltre `ledger.base_stock` (`ledger.py:71-74`) mette nella base tutti i movimenti prima della data, mentre `candidate_rows` (`ledger.py:93-108`) non ha un limite inferiore e conta ancora le righe di quei giorni: quei carichi e scarichi contano due volte nei controlli della giacenza. | Rendere la data non modificabile dopo il primo invio, o avvisare nel pannello; da decidere con D1. |
| X4 | Soglie | `SIAN_REG_DAYS_NO_BROADBAND` non ha l'etichetta in `compliance.thresholds.codes`: il pannello «Soglie di legge» mostra il codice grezzo (`defaultValue`). **Risolta in a84b53a il 29/12/2026**: l'etichetta è «Termine di registrazione SIAN senza banda larga». | Aggiungere l'etichetta it/en. |

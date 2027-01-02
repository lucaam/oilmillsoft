---
id: UC-QUA-04
titolo: Tenere i registri HACCP
area: Qualità e HACCP
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare]
stato: da revisionare
versione: 5
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-QUA-04 · Tenere i registri HACCP

## In breve
Il piano di autocontrollo del frantoio prevede registri (acqua, infestanti, pulizie, temperature…), la gestione delle non conformità con le azioni correttive e documenti con una scadenza (piano, attestati, contratti, dichiarazioni MOCA). Il gestionale li tiene in un'unica pagina «HACCP», avvisa dei documenti in scadenza e dei registri trascurati, e non cancella mai nulla. Registri, frequenze e periodo di conservazione sono da verificare con il consulente HACCP o con l'ASL: il piano del frantoio prevale.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): registrazioni, non conformità, documenti, nella pagina «HACCP» (schede «Registri», «Non conformità», «Documenti», «Temperature»).
- **Amministrazione o Titolare**: attiva i registri, ne fissa la frequenza, registra gli attestati di formazione, imposta le regole (Regole amministrative › HACCP).
- Con la frequenza del piano; i documenti alla scadenza.

## Prima di iniziare
- I registri previsti dal piano sono attivi (i cinque obbligatori lo sono già).
- Per una simulazione di richiamo il lotto esiste (vedi [UC-PRO-01](../prodotto/UC-PRO-01-confezionamento.md)).

## Come si svolge
1. Nella scheda «Registri» l'ufficio apre un registro attivo e preme «Nuova registrazione».
2. Compila data e ora, area o attrezzatura, i campi del registro, l'esito, chi l'ha svolta e l'allegato.
3. Se l'esito è «Non conforme», il sistema propone di aprire la non conformità già compilata.
4. Nella non conformità si scrivono azione immediata, causa e azione correttiva, e si collegano botti, lotti e partite.
5. Con l'azione correttiva si preme «Chiudi la non conformità»; più tardi «Registra la verifica».
6. Nella scheda «Documenti» si registra il piano, le analisi dell'acqua, i contratti, le dichiarazioni MOCA, con la scadenza; un documento nuovo può sostituire il vecchio.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Registrazione sbagliata | Si annulla con il motivo; resta nello storico come annullata. |
| V2 | Simulazione di richiamo | Si indica il lotto: il sistema aggiunge i DDT che lo hanno consegnato e quanti destinatari. |
| V3 | Attestato di formazione | Lo registra un amministratore nella sezione «Formazione del personale»: nomina una persona. |
| V4 | Documento registrato per errore | Si annulla: se aveva sostituito un documento, quello torna in vigore. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | I registri iniziali sono dieci. Attivi, perché obbligo: «Piano di autocontrollo e revisioni», «Formazione del personale», «Acqua: potabilità (pozzo o acquedotto)», «Lotta agli infestanti», «Non conformità e azioni correttive». | Automatico |
| R2 | Non attivi, perché buona prassi: «Ritiro e richiamo (simulazioni)», «Pulizia e sanificazione», «Temperature: pasta in gramola, sala di stoccaggio», «MOCA e fornitori», «Taratura degli strumenti (termometri, sonde)». Tutti sono «Da verificare». | Automatico |
| R3 | Attivare o disattivare un registro e fissarne la frequenza attesa lo fanno solo gli amministratori. | Permesso |
| R4 | Disattivare un registro obbligatorio chiede la conferma «Disattivare un registro obbligatorio?». Il pulsante «Disattiva» si attiva solo un attimo dopo che la domanda compare (poco più di mezzo secondo): un doppio clic su «Salva» del registro non basta a disattivarlo. | Conferma · cambiata il 02/01/2027 |
| R5 | Un registro attivo senza attività entro la sua frequenza (da 1 a 3.650 giorni) mostra «Nessuna attività recente». All'inizio nessun registro ha una frequenza: nessun avviso. | Avviso · configurabile |
| R6 | Piano, formazione e MOCA si tengono con i documenti; le non conformità sono un registro a sé; gli altri con le registrazioni. Una registrazione sul tipo sbagliato è rifiutata. | Blocco |
| R7 | Un registro non attivo non riceve registrazioni. | Blocco |
| R8 | La registrazione ha un momento non futuro (5 minuti di tolleranza); area o attrezzatura obbligatoria per pulizia e temperature; botte facoltativa. | Blocco |
| R9 | L'esito («Conforme», «Non conforme», «Non applicabile») è obbligatorio per acqua, infestanti, simulazioni, pulizia e taratura; non per la temperatura della sala. | Blocco |
| R10 | Campi obbligatori: acqua, il laboratorio; infestanti, l'attività (controllo o intervento); simulazione, il lotto; temperatura, i gradi (da −30 a 60, un decimale); taratura, strumento e attività. Le postazioni con attività non superano quelle controllate. | Blocco |
| R11 | La simulazione di richiamo vuole un lotto esistente; il sistema aggiunge i litri del lotto, i DDT emessi che lo hanno consegnato e il numero di destinatari. | Automatico |
| R12 | Per la sala di stoccaggio, con le soglie del frantoio indicate e senza esito scritto, l'esito si calcola: fuori soglia è «Non conforme». Senza soglie nessun controllo. | Calcolo · configurabile |
| R13 | Una temperatura fuori soglia con un esito diverso da «Non conforme» si registra con l'avviso «Temperatura fuori dalle soglie del frantoio». | Avviso |
| R14 | Un esito «Non conforme» senza non conformità dà l'avviso e la proposta di una non conformità già compilata (descrizione, data, botte). | Avviso |
| R15 | Una registrazione si collega a una non conformità aperta oppure ne apre una nuova, mai entrambe; sta in una sola non conformità. | Blocco |
| R16 | Le registrazioni non si modificano: si annullano con un motivo da 3 a 300 caratteri. | Blocco |
| R17 | L'allegato (PDF o immagine, al massimo 10 MB) resta nell'archivio protetto e lo scarica solo l'ufficio. | Registro |
| R18 | Le non conformità sono numerate per anno di apertura e il numero non si riusa. | Automatico |
| R19 | La non conformità richiede la descrizione e una data non futura; le partite si indicano con il numero nella campagna dell'apertura. | Blocco |
| R20 | Si modifica solo finché è aperta; ogni cambio di descrizione, azione immediata, causa o azione correttiva è una nuova versione nello «Storico delle versioni». | Registro |
| R21 | Si chiude solo con l'azione correttiva («Per chiudere la non conformità serve l'azione correttiva»). | Blocco |
| R22 | La verifica dell'efficacia si registra solo dopo la chiusura, una volta. | Blocco |
| R23 | La «Rintracciabilità in avanti» mostra, per ogni lotto coinvolto, i DDT che lo hanno consegnato e i destinatari. | Automatico |
| R24 | Il documento ha titolo obbligatorio e una scadenza non precedente all'inizio; il piano vuole versione e data, la dichiarazione MOCA fornitore e materiale. | Blocco |
| R25 | Un documento nuovo può sostituire uno dello stesso tipo, che diventa «Sostituito» (non annullato). Non si sostituisce un documento annullato o già sostituito. Il modulo salva solo dopo aver letto i documenti in vigore: intanto dice «Si salva dopo aver letto i documenti in vigore.», e se la lettura non riesce «Impossibile caricare i documenti in vigore, che il nuovo può sostituire.» con «Riprova». | Blocco · cambiata il 31/12/2026 |
| R26 | Annullare un documento chiede un motivo da 3 a 300 caratteri; il documento che aveva sostituito torna in vigore. | Automatico |
| R27 | Lo stato è «Valido», «Scade tra N giorni» (entro «Promemoria prima della scadenza»), «Scaduto», «Senza scadenza», «Annullato» o «Sostituito»; contano e scadono solo i documenti in vigore. | Calcolo · configurabile |
| R28 | Documenti scaduti o in scadenza arrivano nel riepilogo del mattino dell'ufficio, con soli codici e date. | Automatico |
| R29 | Gli attestati di formazione (persona, corso, data del corso non futura, ore da 0,1 a 999,9, scadenza, file) li vedono e registrano solo gli amministratori; l'ufficio vede quanti sono. | Permesso |
| R30 | La scheda «Temperature» mostra in sola lettura le temperature delle moliture con la soglia dei 27 °C, oltre a quelle della sala. | Registro |
| R31 | Il sistema conta ciò che è oltre gli anni di conservazione (registrazioni, non conformità chiuse, documenti non più in vigore), esclude quanto legato a una non conformità aperta e non cancella mai nulla. | Automatico · configurabile |
| R32 | Registrazioni, non conformità, documenti e annullamenti: ufficio e amministratori. Registri, regole e conteggio della conservazione: amministratori. Tablet, mulettista e sola lettura no. | Permesso |

## Esempio
- Il 12/11 l'ufficio registra un'analisi dell'acqua del pozzo con esito «Non conforme»: compare la proposta «Acqua: potabilità (pozzo o acquedotto): esito non conforme del 12/11/2026.».
- Aperta, diventa la non conformità n. 3/2026; non si chiude finché non c'è l'azione correttiva («clorazione e nuovo prelievo»).
- Un attestato con scadenza 30/11: dal 31/10 è «Scade tra 30 giorni» e arriva nel riepilogo; dal 1/12 è «Scaduto».
- Soglie della sala 12,0-24,0 °C: una lettura di 26,5 °C senza esito diventa «Non conforme».

## Che cosa resta registrato
- Registrazioni con valori, esito, operatore o ditta esterna, allegato, annullamento e motivo.
- Non conformità con numero, collegamenti, versioni dei testi, chiusura e verifica (chi e quando).
- Documenti con validità, file, sostituzioni e annullamenti.
- Nel «Registro attività»: identificativi, codici, date ed esiti, mai nomi di persone, titoli, note o nomi di file.

## Impostazioni che cambiano il comportamento
| Impostazione (Regole amministrative › HACCP) | Valore iniziale | Effetto |
|---|---|---|
| «Registri attivi e frequenze» | 5 attivi, nessuna frequenza | R3-R5 |
| «Conservazione dei registri (anni)» | 5 | R31 |
| «Promemoria prima della scadenza (giorni)» | 30 | R27, R28 |
| «Sala: temperatura minima» e «Sala: temperatura massima» | vuote | R12, R13 |

## Casi d'uso collegati
- [UC-QUA-02 · Dichiarare l'olio «estratto a freddo»](UC-QUA-02-estratto-a-freddo.md): le temperature delle moliture.
- [UC-PRO-01 · Confezionare l'olio](../prodotto/UC-PRO-01-confezionamento.md) e [UC-PRO-02 · Emettere un DDT](../prodotto/UC-PRO-02-ddt.md): lotti e DDT della rintracciabilità.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): il riepilogo del mattino.
- [UC-CTR-05 · Archivio dei documenti](../controllo/UC-CTR-05-archivio-documenti.md): gli allegati.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quali registri prevede oggi il vostro piano di autocontrollo, e con che frequenza? | Titolare | Per attivarli e fissare le frequenze (R2, R5). |
| D2 | Avete soglie di temperatura per la sala di stoccaggio? | Titolare | Senza, nessun controllo (R12). |
| D3 | Chi chiude una non conformità e chi ne verifica l'efficacia? Può essere la stessa persona? | Titolare | Oggi chiunque in ufficio fa entrambe le cose (R21, R22). |
| D4 | L'ufficio può annullare registrazioni e documenti con un motivo breve (3 caratteri)? | Titolare | Altrove il motivo è di almeno 10 caratteri (R16, R26). |
| D5 | Gli attestati di formazione li deve vedere solo l'amministrazione? | Titolare | Oggi l'ufficio ne vede solo il numero (R29). |
| D6 | 30 giorni di preavviso sulle scadenze vanno bene? | Titolare | È il valore iniziale (R27). |
| D7 | Fate simulazioni di richiamo dei lotti? | Titolare | Il registro è spento all'inizio (R2, R11). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/haccp.py` (`REGISTERS`, `spec_for`, `clean_values`, `registers_overview`, `update_register`, `record_entry`, `_storage_outcome`, `nc_proposal`, `void_entry`, `open_non_conformity`, `update_non_conformity`, `close_non_conformity`, `verify_non_conformity`, `forward_traceability`, `record_document` con `KIND_REQUIRED`, `void_document`, `document_status`, `document_alerts`, `retention_report`, `temperature_readings`). `VOID_REASON_MIN=3`, `REASON_MAX=300`, `MAX_FREQUENCY_DAYS=3650`, `FUTURE_TOLERANCE` 5 minuti.
- Registri seminati da `migrations/0095_g0_seed_haccp_registers.py` (`verified=False`); soglie della sala `0102_wgh_haccp_storage_thresholds.py`; versioni e sostituzioni `0104_wg_fix_quality_haccp.py`. Digest: `services/staff_alerts.py` (`haccp.document_expired`, `haccp.document_expiring`). Archivio: `services/archive.py`, limite `settings.PROTECTED_FILE_MAX_BYTES` (10 MB, variabile `OILMILL_PROTECTED_FILE_MAX_BYTES`; dal commit cd9bd8f7 senza la costante `DEFAULT_MAX_BYTES`).
- Viste: `apps/backend/oilmill/views/haccp.py` (`haccp/registers/`, `haccp/entries/`, `.../void/`, `.../attachment/`, `haccp/non-conformities/`, `.../close/`, `.../verify/`, `haccp/documents/`, `haccp/training/` (paginati come le altre liste, con `warning_days` e `training` nella pagina; la UI li legge 25 alla volta e propone di sostituire tutti i documenti in vigore del tipo: commit b49cdf9 e cb082c4), `haccp/temperatures/`, `haccp/retention/`, `admin-policy/haccp/`). Capability `haccp.write` (STAFF), `haccp.policy`, `haccp.training` (ADMINS).
- Codici: 400 `date_in_future` (momento, apertura della non conformità o data del corso nel futuro; da 6e8c1216, prima `future_date`), `area_required`, `invalid_values`, `outcome_required`, `register_uses_documents`, `register_uses_non_conformities`, `corrective_action_required`, `invalid_validity`, `personal_document`, `person_name_required`; 409 `register_inactive`, `non_conformity_closed`, `entry_already_linked`, `already_closed`, `not_closed`, `already_verified`, `already_superseded`, `confirmation_required` (`obligation_deactivated`). Avvisi `ko_without_nc`, `temperature_out_of_range`, `register_stale`.
- Impostazioni: `AdminPolicy.haccp_retention_years` (5), `haccp_expiry_warning_days` (30), `haccp_storage_min_celsius`/`max` (null).
- UI: `apps/web-ui/src/pages/HaccpPage.jsx`, `apps/web-ui/src/features/haccp/` (`RegistersTab.jsx`, `NonConformitiesTab.jsx`, `DocumentsTab.jsx`, `TemperaturesTab.jsx`, `HaccpPolicyPanel.jsx`: da 4c8d4c74 in `Registers` il pulsante `policy-haccp-confirm` («Disattiva», `haccp.policy.confirm_off`) è disattivato finché `useConfirmation(confirming)` non è `armed`, `CONFIRM_ARM_MS = 600`, R4); `EntryFlyout.jsx`, `NcFlyout.jsx` e `DocumentFlyout.jsx` mostrano la data futura con `haccp.errors.date_in_future` (prima `haccp.errors.future_date`, 6e8c1216).
- Da 21d0c88d (#101) `DocumentFlyout` legge i documenti in vigore prima di salvare (R25): finché non li ha letti «Salva» è disattivato con `haccp.documents.save_waits_in_force`, e una lettura che non riesce si vede con `supersedes_failed` e «Riprova», così un documento nuovo non lascia in vigore anche quello che sostituisce. `NcFlyout`, `EntryFlyout` e `DocumentFlyout` mostrano una lettura fallita delle scelte con «Riprova» invece di una scelta vuota (`haccpApi.js`).
- Test: `apps/backend/oilmill/tests/test_haccp.py`; E2E `tests/e2e/haccp.spec.js` (H-01…H-04, H-1, H-2).
- Specifiche: `docs/specs/parere-ondata-g.md` §4. Domande esterne (consulente HACCP o ASL, piano-ripresa §7): registri obbligatori, frequenze, formazione regionale, conservazione, analisi delle acque.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16, R26 | Il motivo di annullamento HACCP è di almeno 3 caratteri, contro i 10 di qualità, sottoprodotti e spandimento; e l'ufficio annulla senza limiti di ruolo. | Uniformare a 10 caratteri ed eventualmente riservare gli annullamenti; da decidere con D4. |
| X2 | R5 | Per i registri tenuti con documenti l'ultima attività è la data di registrazione del documento, non la sua validità: un piano valido registrato da più tempo della frequenza risulta «Nessuna attività recente». | Usare `valid_from` o la presenza di un documento in vigore. |
| X3 | R29 | Un attestato richiede sempre il nome della persona, anche quando si sceglie un utente del gestionale (`KIND_REQUIRED` con `person_name`). | Ricavare il nome dall'utente scelto. |
| X4 | R30 | `haccp.temperatures.paste_help` dice che le letture sono «registrate in coda», ma la coda non registra temperature (vedi UC-QUA-02 X3). **Risolta in 39ab7d5 il 29/12/2026**: il testo dice ora «Le letture delle moliture, in sola lettura.». | Correggere il testo. |

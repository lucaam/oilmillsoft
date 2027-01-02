---
id: UC-OLI-04
titolo: Controllare l'autoconsumo e il fascicolo
area: Olio (ritiro, molenda, botti, autoconsumo)
attori: [Ufficio, Amministrazione, Titolare, Molitura]
revisori: [Amministrazione, Titolare]
stato: da revisionare
versione: 6
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-OLI-04 · Controllare l'autoconsumo e il fascicolo

## In breve
Per legge un produttore senza **fascicolo aziendale** può far molire olive solo per l'olio di **autoconsumo**, fino a **350 kg di olio per campagna**. Il gestionale somma, per ogni produttore, l'olio già molito qui, quello molito altrove e quello previsto dalle olive non ancora molite, lo confronta con la soglia e segnala chi è vicino o oltre. All'avvio della molitura, e alla molenda, applica la regola scelta: avvisare, chiedere un motivo o bloccare. La previsione serve solo a questo controllo e non va mai al SIAN.

## Chi lo fa e quando
- **Ufficio** (anche Amministrazione e Titolare): compila il profilo del cliente per la campagna (destinazione dell'olio, fascicolo, olio molito altrove) e consulta la pagina «Autoconsumo».
- **Molitura**: all'avvio della molitura vede la richiesta di motivo o il blocco.
- **Amministrazione e Titolare**: scelgono le regole («Conformità») e la resa della campagna.
- A ogni conferimento e prima di ogni molitura, per tutta la campagna.

## Prima di iniziare
- Il cliente ha un codice fiscale, una partita IVA o un CUAA, che lo lega agli altri clienti dello stesso produttore.
- Esiste la soglia di legge in vigore (vedi [UC-CTR-04](../controllo/UC-CTR-04-regole-soglie.md)).

## Come si svolge
1. Nella scheda «Conformità» del cliente, l'ufficio compila il «Profilo della campagna»: «Destinazione dell'olio», «Fascicolo aziendale», «Data del fascicolo o della verifica», «CUAA», «Olio molito altrove», «Resa prudente del cliente», «Note», e preme «Salva il profilo».
2. La pagina «Autoconsumo» mostra per ogni produttore lo stato («In regola», «Vicino alla soglia», «Fascicolo richiesto»), «Caricato qui» (l'olio caricato presso questo frantoio), «Previsione», «Totale» con la soglia e «Altri avvisi»; «Molito altrove», «Residuo», «Destinazione» e «Fascicolo» si aggiungono da «Colonne». Si filtra per stato, fascicolo, destinazione e campagna; «Esporta CSV».
3. Pesate, coda e schede mostrano gli stessi stati come segnali.
4. Quando la Molitura avvia una partita di un produttore con «Fascicolo richiesto», il sistema avvisa, chiede un motivo oppure blocca.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Più clienti con lo stesso CUAA (stesso produttore) | Formano un gruppo: totali, fascicolo e destinazione sono del gruppo. |
| V2 | Fascicolo presente nella campagna precedente, profilo nuovo non ancora compilato | Vale come presente, con il segnale «Fascicolo da riconfermare» (R12). |
| V3 | Campagna passata | Si vede solo l'olio molito e dichiarato, senza previsione. |
| V4 | Avanzamento della coda di più partite insieme | Le partite che chiedono un motivo non partono e compaiono tra le «Partite non avviate». |
| V5 | Manca la soglia di legge | La regola scelta vale per tutti i produttori senza fascicolo (R17). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La soglia vale per produttore: i clienti con lo stesso CUAA (senza CUAA, lo stesso codice fiscale, poi la stessa partita IVA) sono un gruppo e si sommano. | Calcolo |
| R2 | Totale = olio delle moliture completate nella campagna + «Olio molito altrove» dichiarato + olio previsto (solo nella campagna in corso). | Calcolo |
| R3 | Previsto = olive delle partite non ancora molite o in molitura, di qualunque campagna, più le pesate validate non ancora in partita (della campagna e degli ultimi 30 giorni della precedente), × la resa prudente. | Calcolo · configurabile |
| R4 | Resa prudente, la prima disponibile: quella del cliente; quella della campagna; lo storico (la resa più alta del produttore nelle ultime due campagne, con almeno 2 moliture, altrimenti il 90° percentile del frantoio con almeno 20 moliture); la «Resa manuale»; la «Resa di ripiego» (20 %). | Calcolo · configurabile |
| R5 | Con la modalità «Valore manuale» lo storico non si usa. | Calcolo · configurabile |
| R6 | All'avvio della molitura una resa scritta a mano (del cliente, della campagna o delle regole) più bassa dello storico viene sostituita dallo storico. Nel profilo compare «Resa sotto lo storico». | Calcolo |
| R7 | Soglia = «Tetto del frantoio» se indicato, mai sopra la legge; altrimenti la soglia di legge in vigore alla fine della campagna (oggi, per la campagna in corso): 350 kg. | Calcolo · configurabile |
| R8 | Un gruppo con un fascicolo valido («Presente», «Verificato» o «Da riconfermare») in almeno un cliente è «In regola», qualunque sia la quantità. | Calcolo |
| R9 | Senza fascicolo valido, se la destinazione è «Vendita del produttore», «Venduto al frantoio» o «Mista» lo stato è «Fascicolo richiesto» per qualsiasi quantità. | Calcolo |
| R10 | Senza fascicolo valido e con altra destinazione: «Fascicolo richiesto» oltre la soglia; «Vicino alla soglia» dal «Preavviso» (0,80 × 350 = 280 kg) in su; altrimenti «In regola». Esattamente 350 kg non supera la soglia. | Calcolo · configurabile |
| R11 | La destinazione del gruppo è la più impegnativa tra quelle dei suoi clienti; se i clienti dicono cose diverse compare «Profili del CUAA incoerenti». | Calcolo |
| R12 | Un cliente senza profilo nella campagna, con fascicolo «Presente» o «Verificato» nella campagna precedente, risulta «Da riconfermare» e conta come fascicolo valido. Vale per una sola campagna. | Calcolo · decisa dall'integratore il 30/12/2026 |
| R13 | «Da riconfermare» lo assegna solo il sistema: l'ufficio lo conferma con «Presente» o «Verificato», oppure indica «Assente». | Blocco |
| R14 | Il controllo che ferma qualcosa è uno solo, all'avvio della molitura (dalla coda alla molitura): pesate, coda e profilo mostrano solo segnali. Fa eccezione la molenda (R19). | Automatico |
| R15 | All'avvio con «Fascicolo richiesto»: «Avvisa e lascia partire»; «Chiedi un motivo, che resta nel Registro attività» (iniziale); «Blocca»: «Molitura bloccata», «Le regole del frantoio non consentono la molitura senza fascicolo: l'ufficio deve aggiornare il profilo del cliente.» | Conferma · configurabile · cambiata il 02/01/2027 |
| R16 | Il motivo si sceglie tra «Fascicolo in costituzione presso il CAA» (con la data della richiesta, non futura né più vecchia di un anno), «Fascicolo verificato sul SIAN», «Altro motivo» (da 10 a 200 caratteri). | Conferma |
| R17 | Se manca la soglia di legge: un produttore con fascicolo parte; per gli altri vale la stessa regola di R15, con il messaggio sulla soglia non configurata. | Conferma · configurabile |
| R18 | Un avvio confermato con un motivo resta nel «Registro attività» come deroga e l'ufficio riceve la notifica «Deroga sul fascicolo». | Registro |
| R19 | La molenda di un produttore senza fascicolo segue la stessa regola, per qualsiasi quantità (vedi [UC-OLI-02](UC-OLI-02-molenda.md) R17). | Conferma · configurabile |
| R20 | «Profilo da completare» se destinazione o fascicolo non sono indicati e il cliente ha pesate validate nella campagna. | Avviso |
| R21 | «Registro del cliente» se la destinazione del gruppo è «Vendita del produttore» o «Mista»: il cliente tiene il proprio registro SIAN. | Avviso |
| R22 | «Registrazioni mensili» se la destinazione è «Vendita del produttore» o «Mista» e l'olio molito qui e altrove supera 700 kg. | Avviso |
| R23 | Il CUAA ha da 11 a 16 lettere o cifre; vuoto vuol dire il codice fiscale del cliente. | Blocco |
| R24 | La «Data del fascicolo o della verifica» non può essere futura; «Olio molito altrove» da 0 in su; la resa del cliente da più di 0 a 60 %. | Blocco |
| R25 | Profilo e pagina «Autoconsumo»: ufficio, Amministrazione e Titolare. Regole e resa della campagna: solo Amministrazione e Titolare. Molitura, Mulettista e sola lettura non vedono la pagina «Autoconsumo» né i profili. | Permesso |
| R26 | Una correzione dell'olio che fa passare la soglia a un produttore senza fascicolo, in su o in giù, chiede la seconda conferma (vedi [UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)). Senza la soglia di legge la chiede sempre. | Conferma |
| R27 | Gli stati si ricalcolano ogni volta con le regole di oggi: cambiando tetto o preavviso cambiano subito anche gli stati delle campagne passate. | Calcolo |
| R28 | Ogni modifica del profilo e ogni esportazione restano nel «Registro attività» (senza i dati personali). | Registro |

## Esempio
Soglia 350 kg, preavviso 0,80, resa di ripiego 20 %, cliente senza fascicolo, destinazione «Autoconsumo».

| Caricato | Altrove | Olive da molire | Previsto | Totale | Stato |
|---|---|---|---|---|---|
| 150 kg | 50 kg | 500 kg | 100 kg | 300 kg | «Vicino alla soglia» (da 280 kg) |
| 150 kg | 50 kg | 800 kg | 160 kg | 360 kg | «Fascicolo richiesto»: all'avvio serve un motivo |
| 150 kg | 50 kg | 800 kg | 160 kg | 360 kg | con fascicolo «Presente»: «In regola» |

## Che cosa resta registrato
- Il profilo del cliente per ogni campagna, con chi l'ha compilato e quando.
- Nel «Registro attività»: avvii con avviso, deroghe con il motivo scelto, profili cambiati, esportazioni, regole cambiate.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Tetto del frantoio» (Regole amministrative › Conformità) | vuoto: 350 kg di legge | R7 |
| «Preavviso» (Regole amministrative › Conformità) | 0,80 | R10 |
| «Oltre la soglia, all'avvio della molitura» (Regole amministrative › Conformità) | «Chiedi un motivo, che resta nel Registro attività» | R15, R17, R19 |
| «Modalità», «Resa manuale», «Resa di ripiego» (Regole amministrative › Conformità) | «Dallo storico», vuoto, 20 % | R4, R5 |
| «Pesate di fine campagna precedente» (Regole amministrative › Conformità) | 30 giorni | R3 |
| «Resa della campagna» (Regole amministrative › Conformità) | vuota | R4 |

## Casi d'uso collegati
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md): l'avvio della molitura.
- [UC-OLI-02 · Pagare la molitura in olio](UC-OLI-02-molenda.md): la molenda senza fascicolo.
- [UC-MOL-05 · Correggere l'olio dopo la molitura](../molitura/UC-MOL-05-correggere-olio.md): correzioni oltre la soglia.
- [UC-CTR-04 · Regole amministrative e soglie di legge](../controllo/UC-CTR-04-regole-soglie.md): i 350 kg e i 700 kg.
- [UC-CLI-01 · Registrare un cliente](../clienti/UC-CLI-01-registrare-cliente.md): codice fiscale e CUAA.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Un fascicolo presente l'anno scorso può valere finché l'ufficio non lo riconferma? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 4 del piano di ripresa): il titolare può cambiarla. Oggi vale come presente, con un segnale (R12). |
| D2 | All'avvio della molitura senza fascicolo volete un motivo, un semplice avviso o il blocco? | Titolare | Oggi un motivo (R15). |
| D3 | La resa di ripiego del 20 % è prudente per le vostre olive? | Titolare | Si usa per chi non ha storico (R4): una resa bassa sottostima l'olio previsto. |
| D4 | Le partite ancora aperte di una campagna precedente devono contare nella previsione di quella nuova? | Amministrazione | Oggi contano sempre (R3). |
| D5 | Chi raccoglie dal cliente l'olio molito altrove, e quando? | Ufficio | Senza questo dato il totale è sottostimato (R2). |
| D6 | Cambiare il tetto deve cambiare anche gli stati delle campagne chiuse? | Amministrazione | Oggi sì (R27). |

<!-- tecnico -->
## Riferimenti tecnici
- Posizione: `services/compliance.py` (`Context`, `evaluate_many`, `_resolve_yield`, `group_state`, `member_profiles` con `FASCICOLO_TO_RECONFIRM`, `MIN_HISTORY_BATCHES_GROUP = 2`, `MIN_HISTORY_BATCHES_MILL = 20`, `HISTORY_PERCENTILE = 90`, `OPEN_TICKET_STATUSES` senza filtro di campagna). Guardia: `guard_milling_start` (`fascicolo_required`, `threshold_missing`, `_guard_threshold_missing`), chiamata da `queue.transition` e `queue.advance`; motivo strutturato `structured_reason` (`caa_pending`, `sian_verified`, `other`).
- Profilo: `clean_profile`, `update_profile` (`_carried_fascicolo`; «Da riconfermare» rifiutato se scritto dall'ufficio); regole: `clean_policy`, `update_policy` (`cap_above_legal`); `update_campaign_yield` (ADMINS).
- Viste: `views/compliance.py` (`compliance/self-use/`, `export.csv`, `customers/{id}/compliance/` STAFF; `admin-policy/compliance/` GET STAFF, PATCH ADMINS; `compliance/campaigns/{id}/` ADMINS).
- Soglie: `FASCICOLO_SELF_USE_MAX` 350 kg dal 25/08/2016, `MONTHLY_REG_MAX` 700 kg (migrazione `0061_e0_seed_thresholds.py`).
- UI: `pages/SelfUsePage.jsx` (da d9c98631 le intestazioni della tabella sono brevi, `compliance.selfuse.columns.loaded` «Caricato qui», `destination` «Destinazione», `fascicolo` «Fascicolo»; «Molito altrove», «Residuo», «Destinazione» e, da a6df55d4, «Fascicolo» sono colonne nascoste all'inizio, `defaultHidden`; il profilo e le altre viste tengono `compliance.loaded_here`, `compliance.fields.destination` e `fascicolo`), `features/compliance/CustomerCompliancePanel.jsx`, `CompliancePolicyPanel.jsx`, `ComplianceBadges.jsx`, `useMillingStartGuard.jsx`, `StructuredReasonFields.jsx`; testi `compliance.*` in `locales/it/compliance.json` (da 64ac288f la scelta `confirm` di «Oltre la soglia, all'avvio della molitura», `compliance.policy.modes.confirm`, dice «Chiedi un motivo, che resta nel Registro attività»; prima «… che va nell'audit»).
- Test: `apps/backend/oilmill/tests/test_compliance.py`, `test_compliance_guards.py`, `test_self_use_api.py`; E2E `tests/e2e/compliance.spec.js`.
- Specifiche: `docs/specs/fase-2-pagamenti-e-limiti.md` R1, R3; `docs/specs/amministrazione-sian.md` §1.2; `docs/specs/amministrazione-sian-pacchetti.md` §3 (ADM-1); revisione A1-A12 in `docs/specs/amministrazione-revisione-ondata-e.md`. La soglia mensile (500 o 700 kg) è una domanda all'ICQRF in `docs/piano-ripresa.md` §7.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R22 | `compliance.code_help.MONTHLY_REGISTRATION_EXCEEDED` dice «Oltre {{limit}} di olio: il cliente registra mensilmente», ma la regola R3 della specifica è il contrario: l'annotazione mensile vale **fino a** 700 kg, oltre si torna ai 6 giorni. Il codice è giusto, il testo no. **Risolta in a84b53a il 29/12/2026** («Oltre {{limit}} di olio il cliente non registra più mensilmente: registra ogni operazione nei termini ordinari.»). | Testo: «Oltre {{limit}} di olio il cliente non può più annotare mensilmente: registra entro i termini ordinari.» |
| X2 | R15, R19 | L'etichetta «Oltre la soglia, all'avvio della molitura» descrive solo un caso: la stessa regola vale anche per la destinazione non di autoconsumo (R9), per la soglia mancante (R17) e per la molenda alla consegna (R19). | Rinominare in «Produttore senza fascicolo (avvio della molitura e molenda)». |
| X3 | R27 | `Context` usa la politica attuale anche per le campagne passate: la vista di una campagna chiusa cambia con le regole di oggi. | Da decidere con D6; eventualmente fotografare tetto e preavviso a fine campagna. |

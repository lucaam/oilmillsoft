---
id: UC-PRP-01
titolo: Comprare olive (contratti e assunzioni)
area: Conto proprio
attori: [Ufficio, Amministrazione, Titolare, Pesatore]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 12
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRP-01 · Comprare olive (contratti e assunzioni)

## In breve
Il frantoio compra olive da un fornitore (olivicoltore, commerciante, società) oppure molisce olive di oliveti suoi. La pesata si segna «Conto proprio» prima della validazione: alla validazione le olive diventano del frantoio e il sistema registra una **assunzione** con la sua riga SIAN (A1, oppure AP per le olive proprie).

Poi l'ufficio conferma gli avvisi e **valorizza** l'assunzione (calcola quanto si paga al fornitore); un amministratore **approva** il prezzo. I contratti scritti con i fornitori si tengono nella stessa pagina.

## Chi lo fa e quando
- **Pesatore**: pesa le olive come per il conto terzi ([UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md)).
- **Ufficio** (e amministratori): sceglie il conto della pesata, conferma gli avvisi, valorizza, storna.
- **Amministrazione, Titolare**: scrivono i contratti e i loro prezzi, approvano o revocano il prezzo.
- Prima della campagna (contratti) e a ogni consegna di olive comprate.

## Prima di iniziare
- Il fornitore è in anagrafica, con il paese e, nella scheda «Contabilità», il «Regime IVA» ([UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md)). Un commerciante ha la spunta «Commerciante di olive».
- Se c'è, il contratto è in «Acquisti» › «Contratti».
- Le regole sono in «Regole amministrative» › «Conto proprio».

## Come si svolge
**Il contratto** (facoltativo, ma richiesto dalla legge)
1. Un amministratore apre «Acquisti» › «Contratti» › «Nuovo contratto».
2. Indica controparte, oggetto «Olive», «Modo del prezzo», inizio e fine, quantità attesa e massima, caratteristiche (cultivar, biologico, DOP/IGP, metodo di raccolta), termini di pagamento e di consegna, «Firmato il».
3. Aggiunge i prezzi con la loro data di inizio («Aggiungi prezzo») e la copia firmata («Allega»).

**La consegna**
4. La pesata si registra come sempre.
5. Prima della validazione, nella pesata, l'ufficio apre «Conto della consegna», sceglie «Le olive sono» › «Conto proprio» e preme «Salva il conto». Per un commerciante indica anche «Acquisto del commerciante dagli olivicoltori».
6. Alla validazione ([UC-CON-02](../conferimento/UC-CON-02-validare-correggere-pesata.md)) il sistema crea l'assunzione, numera la ricevuta di pesata e prepara la bozza A1.

**L'assunzione**
7. In «Acquisti» › «Assunzioni» l'ufficio apre l'assunzione. Se ci sono avvisi da confermare preme «Conferma gli avvisi» e scrive il motivo.
8. Se serve, cambia il contratto o l'ora del commerciante.
9. Preme «Valorizza»: il sistema calcola l'importo con il modo del prezzo del contratto. I modi a resa o a qualità richiedono che le olive siano già state molite ([UC-PRP-02](UC-PRP-02-molitura-conto-proprio.md)).
10. Un amministratore preme «Approva il prezzo». Da qui l'assunzione si paga e si autofattura ([UC-PRP-05](UC-PRP-05-pagare-fornitori.md)).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Olive di oliveti del frantoio | La pesata conto proprio non ha cliente: l'assunzione è «Olive proprie» e la riga SIAN è AP, senza controparte. |
| V2 | Fornitore commerciante di olive | Si registra l'ora del suo primo acquisto dagli olivicoltori: il sistema controlla le 6 ore. |
| V3 | Socio della cooperativa, con la cooperativa accesa | La consegna diventa un conferimento, non un acquisto ([UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md)). |
| V4 | Assunzione sbagliata | Si storna con un motivo, oppure si invalida la pesata: la riga A1 si annulla. Con il prezzo approvato si revoca prima l'approvazione (R33). |
| V5 | Pesata corretta dopo la validazione | L'assunzione riprende kg, data e provenienza; la valorizzazione torna «Da valorizzare». |
| V6 | Contratto più breve di 12 mesi | Si salva con il motivo della deroga, oppure con la conferma che vale comunque 12 mesi: in questo caso copre le consegne fino a 12 mesi dall'inizio (R5). |
| V7 | Regola «Un A1 al giorno per fornitore» | Le pesate dello stesso fornitore nello stesso giorno vanno in una sola riga A1. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Il conto della pesata si sceglie solo prima della validazione e fuori da una partita. Dopo: «La pesata è convalidata: il conto non cambia più.» | Blocco |
| R2 | Scelgono il conto, confermano, valorizzano e stornano l'ufficio e gli amministratori; mulettista, tablet e sola lettura no. | Permesso |
| R3 | Una pesata conto proprio **senza cliente** si valida e diventa «Olive proprie» (AP). Il sistema non chiede conferma. | Automatico |
| R4 | Alla validazione nasce l'assunzione: kg = netto della pesata, consegna = data e ora della pesata. La ricevuta di pesata prende il suo numero in quel momento. | Automatico |
| R5 | Il contratto si trova da solo: quello di olive del fornitore, non annullato, iniziato entro il giorno della consegna e non ancora finito quel giorno (se più d'uno, l'ultimo iniziato). Un contratto sotto i 12 mesi senza motivo della deroga finisce 12 mesi dopo l'inizio, anche se la fine scritta è prima (R31). Lo stesso vale quando si corregge la data di una pesata. | Automatico · cambiata il 29/12/2026 |
| R6 | Senza contratto compare «Nessun contratto scritto con il fornitore per questa consegna.» e va confermato con un motivo prima di valorizzare. | Conferma · configurabile · decisa dall'integratore il 30/12/2026 · cambiata il 31/12/2026 |
| R7 | Con la regola «Blocco» la pesata senza contratto non si valida. | Blocco · configurabile |
| R8 | Con la regola «Avviso» il contratto mancante si segnala soltanto. | Avviso · configurabile |
| R9 | Un contratto non firmato, o firmato dopo la consegna: «Il contratto non era firmato alla consegna». | Avviso |
| R10 | Oltre la quantità massima del contratto: «Quantità del contratto superata: … su un massimo di …». | Avviso |
| R11 | Un fornitore senza fascicolo aziendale valido nella campagna va confermato con un motivo. Non vale per le olive proprie. | Conferma |
| R12 | Commerciante: il limite è l'ora del suo primo acquisto arrotondata all'ora successiva, più 6 ore. Oltre compare «Consegna dopo … ore dall'acquisto del commerciante». Non blocca mai. | Avviso |
| R13 | Commerciante senza ora di acquisto: «Manca l'ora di acquisto del commerciante di olive.» Vale anche per le sue consegne conto terzi. | Avviso |
| R14 | L'ora di acquisto del commerciante non può essere dopo la consegna al frantoio. | Blocco |
| R15 | Il motivo di una conferma ha da 10 a 200 caratteri; si confermano tutti gli avvisi aperti insieme. | Conferma |
| R16 | Finché un avviso aspetta la conferma, «Valorizza» è rifiutato: «Conferma gli avvisi per proseguire.», con l'elenco degli avvisi da confermare. | Blocco |
| R17 | Importo per modo del prezzo: «€/kg di olive» = kg × prezzo; «€/kg per punto di resa» = kg × resa × prezzo; «€/kg di olio» = olio × prezzo; «€/kg di olio per categoria» = olio × prezzo della categoria proposta dall'analisi. | Calcolo |
| R18 | «Da determinare»: vale il prezzo base aggiunto al contratto quando è fissato; se manca, quello scritto dall'ufficio. Il contratto deve indicare il «Criterio del prezzo». | Calcolo |
| R19 | Con un contratto «€/kg di olive» che ha il prezzo, un prezzo scritto dall'ufficio viene ignorato. | Calcolo |
| R20 | Senza contratto l'ufficio scrive il prezzo al kg (fino a 4 decimali): senza, «Indica il prezzo al kg delle olive.» | Blocco |
| R21 | Vale il prezzo del contratto in vigore il giorno della consegna (la data «Dal» più recente non successiva). | Calcolo |
| R22 | Le maggiorazioni del contratto (biologico, DOP/IGP, cultivar) si aggiungono se la pesata ha quella caratteristica (per la cultivar vedi R40). | Calcolo |
| R23 | I modi a resa, a olio e a qualità richiedono la molitura completata: prima, «La resa non c'è ancora…». | Blocco |
| R24 | Resa del prezzo: quella della partita (olio ÷ olive, 2 decimali), una di laboratorio scritta dall'ufficio o quella convenzionale del contratto. Una resa diversa dal registro lo segnala e non cambia mai olio né registro. | Calcolo |
| R25 | La resa della partita non si usa se la partita ha olive di più fornitori: «La partita è cumulativa: la resa del singolo fornitore non esiste.» | Blocco |
| R26 | Una resa a più di 5 punti dalla «Resa attesa» delle impostazioni lo segnala. | Avviso |
| R27 | «Importo stabilito il»: la consegna per il prezzo a kg di olive con contratto; la molitura (o la data dell'analisi, se successiva) per resa, olio e qualità; il giorno della valorizzazione senza contratto; la data di fissazione per «Da determinare». | Calcolo |
| R28 | Approvano e revocano il prezzo solo amministratori e titolare. L'ufficio valorizza. | Permesso |
| R29 | Un prezzo approvato non cambia: «Il prezzo è approvato: revoca l'approvazione prima.» La revoca chiede un motivo ed è rifiutata se l'assunzione è pagata, autofatturata o in un documento del fornitore non annullato (R38); la finestra della revoca lo dice: per un acquisto «La valorizzazione torna modificabile. Non si revoca un'assunzione pagata, autofatturata o in un documento del fornitore.», per le olive proprie «Le olive proprie tornano da valorizzare, senza la valorizzazione: si valorizzano solo gli acquisti. Non si revoca un'assunzione pagata o in un documento.», per un conferimento «Il conferimento torna da valorizzare, senza la valorizzazione: lo prende il piano di liquidazione. Non si revoca un conferimento pagato o in un documento.» | Blocco · cambiata il 30/12/2026 |
| R30 | Contratti e prezzi li scrivono amministratori e titolare; l'ufficio li legge. | Permesso |
| R31 | Un contratto sotto i 12 mesi senza motivo della deroga chiede una conferma: per legge dura 12 mesi. Con il motivo resta l'avviso «Sotto i 12 mesi». | Conferma |
| R32 | Un contratto si annulla, con motivo, solo se nessuna assunzione, acquisto o vendita lo usa. | Blocco |
| R33 | Storno dell'assunzione (motivo da 10 a 200 caratteri): rifiutato se è in una partita in coda, se è già molita, pagata, con il prezzo approvato o in una fattura o autofattura. Lo stesso vale per l'invalidazione della sua pesata, che mostra gli stessi messaggi di «Assunzioni». Con il prezzo approvato il messaggio dice all'ufficio «Il prezzo dell'assunzione è approvato: un amministratore ne revoca l'approvazione, poi si storna.» e ad amministratori e titolare «Il prezzo dell'assunzione è approvato: revoca prima l'approvazione, poi stornala.» | Blocco · cambiata il 30/12/2026 |
| R34 | Correggere una pesata validata (pesi, data, provenienza, documento) riallinea l'assunzione e ricalcola gli avvisi; è rifiutato se l'assunzione è approvata, pagata o fatturata. | Automatico |
| R35 | Riga SIAN: A1 per un fornitore italiano, A2 dell'Unione Europea, A3 extra UE; AP per le olive proprie. Una riga per pesata. | Automatico · configurabile · decisa dall'integratore il 30/12/2026 |
| R36 | Documento della riga A1: il DDT del fornitore se è sulla pesata, altrimenti il numero della ricevuta di pesata («da 12 a 14» nella riga giornaliera). | Automatico |
| R37 | Olive DOP/IGP: l'ora di presa in carico va nelle note della riga A1. | Automatico |
| R38 | Un'assunzione collegata a un'autofattura viva o a un documento del fornitore non annullato non si revoca né si storna: «L'assunzione è in un'autofattura o in un documento del fornitore: elimina la bozza, annulla l'autofattura scartata dallo SdI o annulla il documento del fornitore. Un'autofattura emessa non si rettifica nel programma.» | Blocco · cambiata il 29/12/2026 |
| R39 | «Storna» non compare per un'assunzione approvata: prima si revoca l'approvazione. | Blocco |
| R40 | Nella pagina del contratto si indica la «Cultivar» del contratto, che resta scritta e non cambia il prezzo. Tra i prezzi, la maggiorazione «Cultivar» chiede la cultivar che paga e si aggiunge solo alle pesate di quella cultivar; senza la cultivar: «Scegli la cultivar della maggiorazione.» | Calcolo · cambiata il 29/12/2026 |
| R41 | «Valorizza» e «Approva il prezzo» ci sono solo per le olive acquistate. Un conferimento del socio mostra «Il conferimento del socio si valorizza e si paga con la liquidazione della Cooperativa.», le olive proprie «Le olive proprie non si valorizzano né si pagano.». Anche chiesta in altro modo, la valorizzazione è rifiutata: «Si valorizzano e si pagano solo le olive acquistate.» | Blocco · cambiata il 30/12/2026 |
| R42 | «Revoca l'approvazione» compare su ogni assunzione approvata, di qualunque tipo: anche su un conferimento del socio o su olive proprie approvati prima della regola di R41. Non compare se l'assunzione è pagata o se è in un'autofattura o in un documento del fornitore non annullato (R29, R38). | Blocco · cambiata il 30/12/2026 |
| R43 | Revocata l'approvazione, un conferimento del socio torna «Da valorizzare», senza importo, e lo valorizza il piano di liquidazione. Stessa scelta di [UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md) D8 (R29 di quel caso d'uso). Lo stesso vale per le olive proprie approvate prima di R41: tornano «Da valorizzare», senza importo, e restano così perché non si valorizzano. Un acquisto torna invece «Valorizzata», con il suo importo. | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R44 | Nella scheda dell'assunzione e nella colonna «Partita» dell'elenco (da «Colonne»), la partita si indica con il suo numero nella campagna, per esempio «n. 8», oppure «Non in partita»; la colonna si ordina per campagna e numero. | Registro · cambiata il 30/12/2026 |
| R45 | Le olive di un'assunzione si mostrano al grammo, con tre decimali, per esempio «1250,000 kg»: in «Assunzioni» come in «Partite conto proprio» ([UC-PRP-02](UC-PRP-02-molitura-conto-proprio.md) R30). | Calcolo |

## Esempio
Assunzione di 1.000 kg, partita molita con 180 kg di olio: resa 18,00 %.

| Modo del prezzo | Prezzo | Calcolo | Importo |
|---|---|---|---|
| €/kg di olive | 0,8000 €/kg | 1.000 × 0,80 | 800,00 € |
| €/kg per punto di resa | 0,0500 € | 1.000 × 18,00 × 0,05 | 900,00 € |
| €/kg di olio per categoria (l'analisi propone «Vergine») | EVO 9,50; vergine 7,00; lampante 4,00 | 180 × 7,00 | 1.260,00 € |

Commerciante che compra alle 08:10: il limite parte dalle 09:00. Consegna alle 15:00: nessun avviso; alle 15:30: avviso di 6,5 ore.

## Che cosa resta registrato
- L'assunzione con fornitore, contratto, kg, consegna, avvisi e motivo della conferma, righe del prezzo, importo, chi ha approvato e quando.
- La bozza SIAN A1 o AP ([UC-SIA-01](../sian/UC-SIA-01-bozze-dagli-eventi.md)); uno storno ne prepara l'annullamento.
- Nel «Registro attività»: contratti, prezzi, conto della pesata, assunzioni, conferme, valorizzazioni, approvazioni, revoche con il motivo e storni, senza il nome del fornitore.
- La copia firmata del contratto nell'archivio protetto.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Consegna senza contratto scritto» (Regole amministrative › Conto proprio) | «Conferma con motivo» | R6-R8 |
| «Righe A1» (Regole amministrative › Conto proprio) | «Un A1 per pesata» | R35, V7 |
| «Resa attesa» (Impostazioni) | vuota (nessun avviso) | R26 |
| Durata minima del contratto, ore del commerciante (soglie di legge, [UC-CTR-04](../controllo/UC-CTR-04-regole-soglie.md)) | 12 mesi; 6 ore | R31, R12 |

## Casi d'uso collegati
- [UC-PRP-02 · Molire le olive del frantoio](UC-PRP-02-molitura-conto-proprio.md): le assunzioni diventano una partita del frantoio.
- [UC-PRP-05 · Pagare i fornitori e le autofatture](UC-PRP-05-pagare-fornitori.md): scadenze, pagamenti, documenti.
- [UC-COO-02 · Conferimenti dei soci](../cooperativa/UC-COO-02-conferimenti-soci.md): la consegna del socio.
- [UC-SIA-02 · Rivedere, correggere e confermare le registrazioni](../sian/UC-SIA-02-rivedere-confermare.md): la bozza A1.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Comprate olive? Da chi (olivicoltori, commercianti, società) e con quale prezzo: a kg, a resa, a qualità? | Titolare | Decide quali modi del prezzo servono davvero (R17). |
| D2 | Fate firmare un contratto scritto prima della consegna? Senza contratto basta una conferma con motivo, o volete il blocco? | Titolare | Oggi è una conferma (R6): che basti la conferma è deciso dall'integratore il 30/12/2026 (scelta 21 del piano di ripresa). |
| D3 | Avete oliveti condotti dal frantoio? Una pesata conto proprio senza cliente diventa «Olive proprie» senza conferma: va bene? | Titolare, Ufficio | Una pesata della bilancia a cui si dimentica il fornitore finisce come AP (R3). |
| D4 | Preferite una riga A1 per pesata o una al giorno per fornitore? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 21 del piano di ripresa): il titolare può cambiarla. Oggi una per pesata (R35). |
| D5 | Per il prezzo a resa usate la resa della partita, del laboratorio o una resa pattuita? | Titolare | R24. |
| D6 | Senza contratto il termine di pagamento parte dal giorno in cui l'ufficio valorizza, non dalla consegna. È giusto? | Amministrazione | R27: se si valorizza tardi, la scadenza si sposta. |
| D7 | Il programma ora fa così: un contratto di 4 mesi senza motivo della deroga copre le consegne fino a 12 mesi dal suo inizio, anche dopo la fine scritta (R5, R31). Va bene? | Titolare, Amministrazione | Prima, dopo la fine scritta, le consegne risultavano senza contratto. |
| D8 | L'ufficio riesce a registrare l'ora d'acquisto dei commercianti a ogni consegna? | Ufficio | Senza, ogni consegna del commerciante ha un avviso (R13). |
| D9 | Il programma ora fa così: un'assunzione con il prezzo approvato non si storna e la sua pesata non si invalida finché un amministratore non revoca l'approvazione (R33). Va bene? | Ufficio, Amministrazione | Prima l'invalidazione della pesata annullava anche un'assunzione approvata e non pagata. |
| D10 | Un'autofattura già inviata allo SdI e accettata non si annulla nel programma, quindi l'assunzione che contiene non si storna più (R38). Come correggete un'autofattura sbagliata? | Amministrazione | Il programma non prepara note di credito per le autofatture. |
| D11 | Stessa scelta di [UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md) D8 (che cosa lascia la revoca dell'approvazione; qui R43): rispondete lì. | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 con la domanda a cui rimanda: il titolare può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/purchases.py`: `set_weighing_account`, `trader_warnings` (`ceil_hour`), `on_weighing_validated` → `record_intake`, `contract_warnings`, `fascicolo_warnings`, `confirm_intake`, `update_intake`, `price_intake` (`_yield_for`, `_analysis_for`, `_premiums`, `_expected_yield_warning`, `YIELD_TOLERANCE_POINTS=5.00`), `approve_intake` (da 02303d5 `price_intake` e `approve_intake` passano da `_purchase`: 409 `intake_not_purchase` `{intake_id, kind}` per `contribution` e `own_harvest`), `revoke_approval` (da d952cab 409 `intake_invoiced` anche con un `PurchaseDocumentLink` vivo; da f831e61f non guarda il tipo per lo stato di arrivo: `contribution` torna `open` con la valorizzazione azzerata, gli altri tipi `priced`, e l'audit `purchase.intake_approval_revoked` ha `price_status`, `before` e `after`; il controllo dei documenti è `intake_invoiced`), `void_intake` e `on_weighing_invalidated` → `_check_voidable` (da 37682c30 409 `intake_approved` per `price_status=approved`, dopo `intake_paid` e prima di `intake_invoiced`; il testo del server «Revoca prima l'approvazione del prezzo.» la pagina delle pesate lo mostrava com'è fino a 12d25264, e da 21df1790 «Assunzioni» ha `purchases.errors.intake_approved`; da 12d25264 `pages/WeighingsPage.jsx` (`refusalText`) passa ogni codice `intake_*` da `purchasesApi.errorText` con l'utente, e `IntakesTab.jsx` passa l'utente anche a storno e revoca; da 125ea501 `VARIANTS.intake_approved` sceglie `purchases.errors.intake_approved_admin` con `purchases.prices`), `on_weighing_edited`/`check_intake_editable` (409 `weighing_has_intake`), contratti `create_contract`, `duration_warning`, `conventional_end`, `legal_end` (d952cab: la fine scritta o, per un contratto breve senza deroga, la fine convenzionale), `active_contract` (filtra su `legal_end`, anche in `on_weighing_edited`), `void_contract`. Motivi `REASON_MIN, REASON_MAX = 10, 200`.
- Validazione: `services/weighings.validate` (una pesata `own` senza cliente passa: `customer_required` solo per il conto terzi), `cooperative.on_weighing_validating`.
- Viste: `apps/backend/oilmill/views/purchases.py` (`purchases/contracts/…`, `purchases/weighings/{id}/account/`, `…/checks/`, `purchases/intakes/…`); capability `purchases.write` (STAFF), `purchases.prices` (ADMINS, lettura STAFF).
- Politiche: `AdminPolicy.purchase_contract_required` (`confirm`), `a1_aggregation` (`per_weighing`); `AppConfiguration.expected_yield_percent` (null). Soglie `AGRI_CONTRACT_MIN_MONTHS=12`, `OLIVE_TRADER_DELIVERY_HOURS=6` (migrazione `0112`).
- SIAN: `services/sian/sources.py` `intake_spec`, `intake_day_spec`, `_intake_line`, `receipt_numbers`, `INTAKE_CODES`; da 111e9e94 il codice A1/A2/A3 o AP lo sceglie `intake_code`, che usa anche l'elenco dei fatti senza riga del registro.
- UI: `apps/web-ui/src/pages/PurchasesPage.jsx`, `features/purchases/WeighingAccountPanel.jsx`, `IntakesTab.jsx` (da 5c10e84 e a71fd19 valorizzazione, «Approva il prezzo» e «Revoca l'approvazione» solo con `kind === 'purchase'`; da 35fa79bb la revoca (`intake-revoke`) torna per ogni `price_status=approved` senza `payable.paid`, e da 4fda021c non con `invoiced` (campo di `intake_payload` da f831e61f), R42; il fallimento senza codice dice `purchases.intakes.revoke_approval_failed` «Approvazione non revocata»; da c6e44e9f `intake_payload` ha `queue_number` (con `weighing__queue_ticket` in `_intakes`) e da 25eeb220 la scheda lo mostra con `partitaText` (`purchases.intakes.partita_number` «n. {{number}}», «—» se manca, R44); da f971ec16 la scheda non mostra più `sian_key` («Riga SIAN: intake:9»); le olive con `intakeKgText`, tre decimali, R45; testo `purchases.intakes.not_valued_<kind>`; `purchases.errors.intake_not_purchase`; da 41e2a006 e a467f5ad `purchases.errors.intake_invoiced` nomina la bozza, l'autofattura scartata e il documento del fornitore, perché il server rifiuta la nota di credito di un'autofattura con `credit_note_self_invoice_not_supported`; da 3e46031f `purchases.intakes.revoke_help` nomina il documento del fornitore), `ContractsTab.jsx` (da b0d919d il campo `cultivar_id` del contratto e la maggiorazione `cultivar` con la sua cultivar, da `GET /cultivars/?active=1`), `OwnAccountPolicyPanel.jsx`; etichette `purchases.*` in `locales/it/purchases.json` (da 40c741c5 l'avviso `purchases.warnings.contract_missing`, R6, e gli aiuti `purchases.policy.help.purchase_contract_required` e `a1_aggregation` non citano più le norme).
- Test: `apps/backend/oilmill/tests/test_purchases.py` (P-01…P-17), `test_own_account_self_invoice.py`, `test_own_account_edits_bulk_sales.py`, `test_purchases.py`; E2E `tests/e2e/purchases.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §1.2 punti 2-4, §1.4, §1.5; `docs/specs/revisione-dominio-ondata-h.md` (B-6, deviazioni WH-P). Scelta provvisoria 21 di `docs/piano-ripresa.md` §4.
- Domande esterne collegate (piano-ripresa §7): Q-H-ICQRF-1/2 (A1 da privati, ricevuta come documento), forma scritta al cancello (consulente D.Lgs. 198/2021).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R5, R31 | `conventional_end` si mostra soltanto: `active_contract` filtra su `end_date`, quindi dopo la fine scritta di un contratto breve senza deroga compare `contract_missing`, anche se per legge il contratto dura 12 mesi. **Risolta in d952cab il 29/12/2026**: `active_contract` e `on_weighing_edited` usano `legal_end` (R5); da confermare con D7. | Usare la fine convenzionale in `active_contract` (e in `on_weighing_edited`); da decidere con D7. |
| X2 | R3 | Una pesata `own` senza cliente diventa `own_harvest` (AP) senza conferma. La guida riserva AP agli oliveti condotti dal frantoio. | Chiedere una conferma esplicita «olive proprie» in validazione; da decidere con D3. |
| X3 | R27 | Senza contratto `amount_fixed_on = timezone.localdate()` del giorno di `price_intake`: la scadenza di legge dipende da quando l'ufficio valorizza. | Usare la consegna quando il prezzo è noto alla consegna; da decidere con D6. |
| X4 | R25 | L'aiuto di «Partite conto proprio» dice «Cumulative: niente prezzi a resa o a qualità», e il parere (§1.2 punto 3) vuole 409 `yield_not_individual`; il codice rifiuta solo la resa industriale: con resa di laboratorio o convenzionale una partita cumulativa si valorizza. | Allineare codice o testo. |
| X5 | R17 | «Valorizza» e «Approva il prezzo» sono offerti anche per «Olive proprie» e per i conferimenti (`price_intake` non guarda `kind`): un'assunzione AP approvata compare tra le scadenze senza fornitore. Vedi anche [UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md) X1. **Risolta in 02303d5 il 29/12/2026** (la pagina in 5c10e84 e a71fd19): valorizzazione e approvazione rifiutate per `own_harvest` e `contribution`, che non entrano nelle scadenze né nei pagamenti dei fornitori (R41). | Rifiutare la valorizzazione per `own_harvest` e `contribution`. |
| X6 | R29, R38 | `revoke_approval` controlla solo le righe di autofattura (`live_self_invoice_lines`), non i `PurchaseDocumentLink` del fornitore, che invece `_check_voidable` e `check_intake_editable` considerano «fatturata». Dopo la revoca l'importo si può cambiare sotto una fattura del fornitore già registrata. **Risolta in d952cab il 29/12/2026**: con un documento del fornitore vivo la revoca è rifiutata con `intake_invoiced` (R38). | Rifiutare la revoca con un documento del fornitore vivo (`intake_invoiced`). |
| X7 | R40 | Il servizio accetta `cultivar_id` del contratto e la maggiorazione `cultivar`, ma `ContractsTab.jsx` non ha il campo e filtra la scelta «Cultivar» (`PREMIUMS.filter(value => value !== 'cultivar')`). **Risolta in b0d919d il 29/12/2026**: il contratto ha la «Cultivar» e la maggiorazione «Cultivar» si offre con la cultivar che paga (R40). | Aggiungere i due campi o togliere la maggiorazione dal servizio. |
| X8 | R28, R33 | Da 21df1790 il rifiuto `intake_approved` in «Assunzioni» (`locales/it/purchases.json:705`) dice «revoca prima l'approvazione», e quello della pesata (`services/purchases.py:855`) «Revoca prima l'approvazione del prezzo.», ma solo amministratori e titolare revocano (R28): l'ufficio che storna o invalida non può farlo. Per gli acconti dei soci lo stesso commit dice invece «chiedi a un amministratore» ([UC-COO-02](../cooperativa/UC-COO-02-conferimenti-soci.md) R20). **Risolta in 125ea501 il 30/12/2026** (la pagina delle pesate in 12d25264): chi non approva i prezzi legge «… un amministratore ne revoca l'approvazione, poi si storna.», amministratori e titolare «… revoca prima l'approvazione, poi stornala.»; invalidando la pesata il testo è lo stesso di «Assunzioni» (R33). | Per chi non revoca, «chiedi a un amministratore di revocare l'approvazione», come per gli acconti. |
| X9 | R29, R43 | Problema nuovo del rilascio: la finestra della revoca dice per ogni tipo «La valorizzazione torna modificabile. …» (`purchases.intakes.revoke_help`, `locales/it/purchases.json:260`; `features/purchases/IntakesTab.jsx:309`), e da 35fa79bb si apre anche su conferimenti e olive proprie. Per un conferimento la valorizzazione si cancella e la fa il piano di liquidazione (R43); le olive proprie tornano «Valorizzata», ma «Valorizza» per loro non c'è (R41). In nessuno dei due casi la valorizzazione torna modificabile. **In parte risolta in a6df55d4 e 833a639e il 30/12/2026** (R29, R43): il conferimento ha il suo testo, «Il conferimento torna da valorizzare, …» (`purchases.intakes.revoke_help_contribution`, `locales/it/purchases.json:260`; `IntakesTab.jsx:310`), e da 833a639e anche le olive proprie tornano «Da valorizzare» senza valorizzazione (`revoke_approval`, `kind != KIND_PURCHASE`; `test_an_own_harvest_approved_before_the_rule_goes_back_to_open_when_revoked`). Per le olive proprie la finestra dice ancora «La valorizzazione torna modificabile»: il testo arriva con il seguito del checkpoint 10. **Risolta in 6e3ca051 il 30/12/2026** (R29): le olive proprie hanno il loro testo, «Le olive proprie tornano da valorizzare, …» (`purchases.intakes.revoke_help_own_harvest`, `REVOKE_HELP` di `IntakesTab.jsx`). | Un testo per tipo, per esempio per il conferimento «Il conferimento torna da valorizzare: lo valorizza la liquidazione della Cooperativa.»; per le olive proprie, riportarle a «Da valorizzare» come il conferimento. |
| X10 | R44 | Trovata nell'aggiornamento del 30/12/2026: nell'elenco «Assunzioni» la colonna «Partita» (da «Colonne») mostra ancora `#<queue_ticket_id>`, il numero interno della partita (`features/purchases/IntakesTab.jsx:368`), mentre la scheda dice «n. 8» (25eeb220) e l'elenco riceve già `queue_number` (c6e44e9f, `test_the_intake_names_its_partita_by_its_number`). **Risolta in a6df55d4 il 30/12/2026** (R44): la colonna usa `partitaText`, come la scheda (`IntakesTab.jsx:369`). | Mostrare anche nella colonna il numero della partita nella campagna, come nella scheda. |

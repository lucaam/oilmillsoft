# Revisione di dominio dell'ondata E e decisioni (novembre 2026)

Questo documento raccoglie la revisione normativa dell'ondata E e le decisioni prese per il round di correzione.

- **Codice revisionato**: `fase-2/wave-e-int` @ 3d6e691 (ADM-1, F6+ADM-2, WP-PAG+ADM-5, F5, WP-NOT).
- **Revisione**: agente `esperto-frantoio`, il 20/11/2026.
- **Percorsi**: quelli indicati come `BE/` stanno sotto `apps/backend/oilmill/`.

Fonti principali:
- Guida rapida al registro olio SIAN v6: https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a
- L. 9/2013, art. 16: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art16
- DM 23/12/2013, art. 5: https://www.gazzettaufficiale.it/atto/serie_generale/caricaArticolo?art.versione=1&art.idGruppo=0&art.flagTipoArticolo=0&art.codiceRedazionale=14A00759&art.idArticolo=5&art.idSottoArticolo=1&art.idSottoArticolo1=10&art.dataPubblicazioneGazzetta=2014-02-08&art.progressivo=0
- D.Lgs. 231/2007, art. 49 (contante): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2007-11-21;231~art49
- D.Lgs. 103/2016, art. 7 (sanzioni sul registro): https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2016-05-23;103~art7
- GDPR: https://eur-lex.europa.eu/eli/reg/2016/679/oj
- Codice privacy, art. 130: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2003-06-30;196~art130
- Garante, provvedimento del 30/11/2005 sul recupero crediti: https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/1213644

## Già conformi
- **Soglia dei 350 kg** (L. 9/2013 art. 16 c. 3-bis, in vigore dall'11/1/2024).
  - Il confronto è stretto: `>`, quindi 350,00 kg è ancora ammesso.
  - Totale per CUAA; `exempt_declared` vale come assenza di fascicolo.
  - La guida v6 §2.4 indica ancora 200 kg: prevale la legge.
- **Limite del contante**: 5.000 € dal 1/1/2023, divieto per importi "pari o superiori".
  - Il valore viene da `RegulatoryThreshold` `CASH_LIMIT`.
  - La somma per partita è corretta.
  - Il frazionamento è un'euristica prudente.
- **Termine dei 6 giorni** (DM art. 5 c. 4; guida §7.1).
  - D+6 è nei termini, D+7 è in ritardo.
  - La data reale si conserva, con un motivo.
- **Molenda dentro un T0B**: T6 poi C4 (guida §8.13.13), così come l'ha implementata `BE/services/molenda.py:344-372`.

## Risposte alle domande ICQRF aperte (dalla guida v6)
- **Perdita dell'olio del frantoio**: SP "Perdite o cali di olio"; SS per i superi (§8.11.8, p. 73).
  - Per l'olio di terzi resta TP1 (§8.13.11, p. 81); per i superi di olio di terzi la guida non dà un codice.
  - Va nella mappatura di ADM-4.
- **Molenda dentro un T0B**: T6 di scarico al proprietario, poi C4 "Carico olio da molenda" (§8.13.13, p. 82; §8.11.1, p. 67).
  - Sul T6 il documento giustificativo può essere "vedasi note", con riferimento alla fattura d'acquisto.

## Rilievi e decisioni
Le decisioni seguono le scelte del titolare:
- tutto configurabile;
- un amministratore decide i valori che vanno al SIAN e può correggere l'olio con motivo, storico e quattro occhi;
- nessuna regola lega il SIAN agli scontrini.

Le politiche hanno un default prudente e restano modificabili dal pannello delle politiche.

### Autoconsumo e fascicolo (ADM-1)

| Rif. | Gravità | Rilievo | Decisione |
|---|---|---|---|
| A1 | BLOCCANTE | `FASCICOLO_NO_SALE` è solo un avviso confermabile senza motivo. Arriva alla consegna, è valutato sul singolo cliente e sulla campagna corrente. Con la molenda l'olio non è più "esclusivamente" per autoconsumo (art. 16 c. 1 e c. 3-bis), e il C4 è l'annotazione sanzionata dal c. 3. | <ul><li>La molenda da un produttore senza fascicolo segue `self_use_policy`: per default si conferma con un motivo, con audit `compliance.override` e `kind=molenda`; il blocco è configurabile.</li><li>All'avvio della molitura compare un avviso se il listino prevede la molenda.</li><li>La valutazione si fa sul gruppo CUAA e sulla campagna della molitura (`Campaign.for_date(batch.completed_at)`).</li></ul> |
| A2 | ALTO | Il controllo a quattro occhi si aggira con più correzioni sotto il 2 %. | Lo scostamento si calcola cumulato rispetto all'olio misurato al completamento. |
| A3 | ALTO | Una correzione può portare il CUAA sotto la soglia senza un'ulteriore verifica. | Se una correzione attraversa la soglia del fascicolo per un produttore senza fascicolo:<ul><li>quattro occhi obbligatori a qualunque percentuale;</li><li>flag `crosses_fascicolo_threshold` nell'audit;</li><li>evento staff.</li></ul> |
| A4 | ALTO | L'olio si modifica liberamente fino alla consegna, mentre la bozza T0A/T0B nasce al completamento. | <ul><li>Il default di `oil_edit_lock` diventa `completion`: dopo il completamento si passa solo dalla correzione formale (motivo, storico; quattro occhi sopra soglia o se si attraversa la soglia del fascicolo).</li><li>`delivery` resta configurabile.</li></ul> |
| A5 | MEDIO | Totali per gruppo, ma stato per singolo cliente. | <ul><li>Fascicolo valido se almeno un membro del CUAA è `present` o `verified`.</li><li>Vale la destinazione più restrittiva del gruppo.</li><li>Avviso `COMPLIANCE_PROFILE_CONFLICT` sulle incongruenze.</li></ul> |
| A6 | MEDIO | Senza la soglia `FASCICOLO_SELF_USE_MAX` la guardia lascia passare. | Con le politiche `confirm` e `block` risponde 409 `threshold_missing`; in `confirm` si supera con un motivo. |
| A7 | MEDIO | Una resa manuale bassa disinnesca la guardia. | La guardia usa il massimo tra la resa manuale e quella storica. I valori del SIAN non cambiano. |
| A8 | MEDIO | Il motivo è libero; il fascicolo va reinserito ogni campagna. | <ul><li>Motivi strutturati: "fascicolo in costituzione presso il CAA" (con data), "verificato sul SIAN", "altro" (testo obbligatorio).</li><li>Uno stato `present` o `verified` passa alla campagna successiva come "da riconfermare".</li></ul> |
| A9 | BASSO | Restano fuori le pesate libere di fine campagna precedente. | Si includono le pesate validate entro N giorni dalla chiusura della campagna precedente (N configurabile, default 30). |
| A10 | BASSO | La data del DDT del cliente ha solo la regola "non futura, al massimo 365 giorni". | <ul><li>La data non può essere successiva alla data locale della pesata.</li><li>Avviso se precede la pesata di oltre 3 giorni (DPR 472/1996 art. 1 c. 3).</li></ul> |
| A11 | BASSO | La soglia mensile seminata è 700 kg (guida v6 §7.2); il testo originario del DM dice 500. | <ul><li>Resta 700, con la domanda all'ICQRF.</li><li>L'avviso si applica anche alla destinazione `mixed`.</li></ul> |
| A12 | BASSO | Una soglia non si registra con `valid_from` passato; nel CSV il totale del gruppo si ripete su ogni membro. | <ul><li>Gli ADMINS possono registrare un `valid_from` passato, con un motivo.</li><li>Il CSV ha la colonna dell'identificativo del gruppo.</li><li>I `CASH_LIMIT` storici precedenti al 2023 non si seminano (il sistema nasce nel 2026).</li></ul> |

### Giacenza e molenda (F6+ADM-2)

| Rif. | Gravità | Rilievo | Decisione |
|---|---|---|---|
| B1 | ALTO | La molenda senza botte è ammessa di default, quindi non c'è il movimento né il C4. | Il default di `molenda_tank_required` diventa `True` (resta configurabile). |
| B2 | ALTO | L'incasso con metodo `oil` non crea movimenti: il frantoio acquisisce olio fuori giacenza. | <ul><li>Il metodo `oil` è rifiutato (409 `payment_method_disabled`) e sparisce dalla UI.</li><li>Il pagamento in olio passa dalla molenda alla consegna, che genera T6/C4.</li></ul> |
| B3 | MEDIO | Il termine è la costante 6. | <ul><li>Si legge la soglia `SIAN_REG_DAYS`.</li><li>La deroga ai 7 giorni per le zone senza banda larga (§7.3) è configurabile.</li><li>Il DAO annunciato il 9/10/2026, con il termine a 3 giorni, non è ancora vigente: basterà una nuova versione della soglia.</li></ul> |
| B4 | MEDIO | Consegne, travasi e perdite registrati tardi prendono la data di inserimento. | Campo `occurred_on`, con la stessa regola del ritardo (data reale, motivo, `late_registration`). |
| B5 | MEDIO | Dopo una miscela BIO o DOP/IGP confermata, l'olio perde la qualifica, ma il registro non lo sa. | <ul><li>La nuova qualifica della botte si salva (provenienza registrata sui movimenti).</li><li>Le bozze T11, T16/M2 e O1/N si generano con ADM-4 (ondata F).</li></ul> |
| B6 | MEDIO | T0A significa restituzione immediata; un olio che resta giorni in frantoio potrebbe essere un deposito (T0B). | Domanda all'ICQRF; il default resta `t0a`. |
| B7 | BASSO | La botte con più proprietari è in modalità `warn`; manca la molenda in kg di olio per quintale di olive. | <ul><li>Domanda all'ICQRF sui più proprietari.</li><li>Si aggiunge la modalità di molenda "kg di olio per quintale".</li></ul> |

### Crediti e documenti fiscali (WP-PAG+ADM-5)

| Rif. | Gravità | Rilievo | Decisione |
|---|---|---|---|
| C1 | ALTO | Una molitura pagata in olio non è mai certificabile: il credito è solo la quota in contanti. La molenda è una permuta (DPR 633/72 artt. 11, 13 c. 2 lett. d, 6 c. 3). | <ul><li>L'importo da certificare è il totale: contanti più valore dell'olio.</li><li>Il documento si collega alla consegna o alla partita.</li><li>Punto di riconciliazione `MILLING_NOT_CERTIFIED`, senza letture SIAN.</li></ul> |
| C2 | ALTO | Il credito è IVA esclusa, mentre l'incasso e il documento sono IVA inclusa: nascono acconti fittizi e solleciti con importi sbagliati. | <ul><li>Politica `price_list_vat_mode` (`included` o `excluded`) e `vat_rate` per voce di listino.</li><li>Credito, portale e sollecito mostrano sempre l'importo lordo e dicono se l'IVA è inclusa.</li><li>Default `included`: i numeri di oggi non cambiano.</li><li>L'aliquota di default si chiede al commercialista (art. 16 c. 3: quella del bene prodotto, di solito il 4 % per l'olio).</li></ul> |
| C3 | MEDIO | Un documento di tipo "altro" chiude `PAYMENT_WITHOUT_DOCUMENT`. | Serve un sottotipo (autofattura, operazione esonerata, altro) con una nota; con "altro" il punto resta aperto finché un ADMINS non conferma. |
| C4 | MEDIO | Lo storno non ha una controparte fiscale. | Il motivo si sceglie tra "errore di inserimento" e "annullamento fiscale"; il secondo richiede numero e data del documento rettificativo (annullo o reso dell'RT, nota di variazione art. 26). |
| C5 | BASSO | Lo scontrino emesso in ritardo non è distinguibile. | Si registra il ritardo (`issued_on − received_on`), visibile nella riconciliazione e nel CSV per il commercialista. |
| C6 | BASSO | Dal 2026 il POS è collegato all'RT: un POS senza documento l'Agenzia lo vede subito. | Severità più alta per gli incassi POS senza documento. |
| C7 | BASSO | Dal 1/1/2027 cambiano i riferimenti (D.Lgs. 10/2026). Nel `vat_regime` manca il regime speciale agricolo non esonerato. | <ul><li>Si aggiunge il regime al `vat_regime`.</li><li>Le fonti delle soglie fiscali si versionano quando il commercialista conferma la nuova numerazione.</li></ul> |

### Solleciti e portale (WP-NOT, F5)

| Rif. | Gravità | Rilievo | Decisione |
|---|---|---|---|
| D1 | MEDIO, blocca il rilascio | Base giuridica dei solleciti. | <ul><li>Parere: esecuzione del contratto (GDPR art. 6(1)(b)) o legittimo interesse (art. 6(1)(f)); l'art. 130 non si applica; serve l'informativa dell'art. 13.</li><li>Si aggiunge l'opposizione per cliente ai solleciti (`reminders_opt_out`), rispettata nell'invio.</li><li>I template non propongono il contante quando il totale aperto è pari o superiore a `CASH_LIMIT`.</li><li>La domanda resta aperta per il consulente privacy.</li></ul> |
| D2 | BASSO | Il portale mostra al consumatore prezzi IVA esclusa. | Segue C2: il portale mostra l'importo lordo e dice se l'IVA è inclusa. |

## Domande da inviare

### ICQRF
1. La molenda (C4) da un produttore senza fascicolo fa decadere il c. 3-bis e integra la sanzione del c. 3 dell'art. 16 della L. 9/2013?
2. La guida v6 è ancora vigente per T6+C4, SP/SS e TP1? Come si registrano i superi di olio di terzi?
3. Il C4 della molenda può andare in un recipiente che contiene ancora olio del cliente?
4. Un olio T0A ritirato giorni dopo la molitura resta T0A o diventa un deposito (T0B)?
5. Sulla registrazione oltre il sesto giorno: quale sanzione (D.Lgs. 103/2016 art. 7), si applica la diffida, come si annota?
6. La soglia mensile è di 500 kg (DM 23/12/2013 art. 5 c. 5, testo originario) o di 700 kg (guida v6 §7.2)? Quale decreto l'ha modificata?
7. Con quale codice si registra la miscela di olio BIO o DOP/IGP con olio convenzionale nel conto terzi?
8. Una botte con olio di più proprietari è ammessa nel conto terzi? Con quali registrazioni?

### Commercialista
1. Molenda e incasso in olio come permuta: valore normale, momento della certificazione, documento d'acquisto dell'olio (fattura, autofattura art. 34 c. 6, privati senza partita IVA).
2. Aliquota IVA della molitura conto terzi; i prezzi del listino ai privati sono IVA inclusa o esclusa?
3. Procedura di storno (nota di credito, annullo o reso dell'RT) e documenti di tipo "altro" ammessi.
4. Regolarizzazione dello scontrino dimenticato (ravvedimento, art. 13 D.Lgs. 472/1997).
5. Riferimenti del TU IVA dal 1/1/2027 (D.Lgs. 10/2026).

### Consulente privacy
1. Possiamo inviare per email o SMS al recapito fornito dal cliente, su richiesta manuale dell'ufficio, un riepilogo degli importi dovuti per la molitura, sulla base dell'art. 6(1)(b) o (f) del GDPR, anche a chi ha negato il consenso alle notifiche "olio pronto"?
2. Quale testo va nell'informativa?
3. Basta l'opposizione per cliente, o serve un'opposizione per singolo canale?
4. Per quanto tempo conserviamo le `CustomerNotification`?

## Stato dell'implementazione: pacchetto D1 "conformità e giacenze"
Branch `fase-2/dom-compliance`. Migrazioni `0071_domain_compliance_stock` (schema), `0072_seed_sian_reg_days_no_broadband`, `0073_policy_prudent_defaults` e `0074_threshold_crossed_preference` (dati). I punti C1-C7, D1-D2 e B2 sono del pacchetto D2.

| Rif. | Stato | Cosa c'è | Scostamenti e note |
|---|---|---|---|
| A1 | fatto | <ul><li>`advisories_for_oil_transfer(customer, *, kind, campaign=None)`: fascicolo del gruppo CUAA nella campagna della molitura (`compliance.batch_campaign`).</li><li>Con `kind=molenda`, `FASCICOLO_NO_SALE` segue `self_use_policy`: `confirm` chiede un motivo strutturato (`reason_required`, `reason_codes`) nelle `confirmations` della consegna e scrive `compliance.override` con `kind: "molenda"` e l'evento staff; `block` risponde 409 `fascicolo_no_sale` (anche nell'anteprima); `warn` resta un avviso da confermare.</li><li>All'avvio della molitura: avviso `MOLENDA_WITHOUT_FASCICOLO` se il listino della partita ha una modalità di molenda (mai un blocco).</li></ul> | Con `warn` l'avviso si conferma con `acknowledge`, come prima. L'incasso in olio (`kind=oil_payment`) resta un avviso semplice, sul gruppo CUAA. |
| A2 | fatto | `OilCorrection.baseline_kg` e `cumulative_deviation_percent`: la base è l'olio della prima correzione applicata. | Servono i quattro occhi se supera la soglia lo scostamento cumulato **o** quello del singolo passo: altrimenti un ritorno al valore misurato annullerebbe da solo una correzione approvata. |
| A3 | fatto | `crosses_fascicolo_threshold`: il totale del gruppo nella campagna della molitura attraversa la soglia (in salita o in discesa) per un produttore senza fascicolo e senza destinazione di vendita. Quattro occhi a qualunque percentuale (anche con la soglia a null), flag e totali nell'audit, evento staff `oil_correction.threshold_crossed` (nuovo tipo di notifica, `0074`). | Senza la soglia di legge l'attraversamento non si esclude: la correzione chiede la seconda conferma (`threshold_missing` nell'audit). |
| A4 | fatto | Default `completion` (`0071`; `0073` sposta la riga esistente se nessuno l'aveva scelta). Il completamento di una molitura con olio non è annullabile (`undoable: false` in set-status). La modifica dell'olio rifiutata con `oil_locked` apre la correzione formale. | Una molitura completata **senza olio** riceve ancora la sua prima misura (PATCH o riapertura): non c'è niente da proteggere. |
| A5 | fatto | Fascicolo valido se un membro del gruppo è `present`, `verified` o riportato; destinazione più restrittiva (`mixed` > `sale_own` > `sold_to_mill` > `self_use` > `unknown`); `COMPLIANCE_PROFILE_CONFLICT {fields}`; membri del gruppo nella scheda Conformità. | |
| A6 | fatto | Senza `FASCICOLO_SELF_USE_MAX`: `confirm` 409 `threshold_missing` superabile con un motivo, `block` 409 non superabile, `warn` avvio con l'avviso. Un gruppo con fascicolo parte comunque. | |
| A7 | fatto | Solo la guardia usa il massimo tra resa manuale e storica; la vista e il SIAN restano sulla resa scelta (con l'avviso `forecast_below_history`). Il 409 riporta `forecast_yield_percent`. | |
| A8 | fatto | Motivi `caa_pending` (con la data della richiesta, non futura né più vecchia di un anno), `sian_verified`, `other` (testo 10-200), per la guardia (`override_reason_code`, `override_reason_date`) e per la consegna. Uno stato `present`/`verified` passa alla campagna successiva come `to_reconfirm` (`FASCICOLO_TO_RECONFIRM`), anche quando si crea il profilo della nuova campagna. | `to_reconfirm` vale come fascicolo presente (la guardia non ferma), con il codice da riconfermare; nessun utente lo imposta. Un testo senza codice vale `other` (client precedenti). |
| A9 | fatto | Politica `self_use_previous_weighings_days` (default 30, 0-120): le pesate validate libere degli ultimi N giorni della campagna precedente entrano nella previsione. | |
| A10 | fatto | La data del DDT non segue la data locale della pesata (400); oltre 3 giorni prima, avviso `document_date_early {days}`. | Resta anche il limite dei 365 giorni. |
| A11 | fatto | `MONTHLY_REGISTRATION_EXCEEDED` anche per `mixed`; la soglia resta 700 (domanda ICQRF 6). | |
| A12 | fatto | Gli ADMINS creano una versione (`thresholds.create`); un `valid_from` passato richiede un motivo, nell'audit con `retroactive: true`. Colonna CSV "Gruppo CUAA" (il numero cliente del primo membro, mai il CUAA). I `CASH_LIMIT` storici non sono seminati. | Il PATCH di una versione resta del superuser. |
| B1 | fatto | Default `molenda_tank_required = True` (`0071`, `0073`). | |
| B3 | fatto | Termine dalla soglia `SIAN_REG_DAYS` in vigore il giorno del fatto; politica `sian_no_broadband` con la soglia `SIAN_REG_DAYS_NO_BROADBAND` (7 giorni, `0072`). | Senza la soglia, 6 giorni con un log d'errore. |
| B4 | fatto | `occurred_on` per consegna (con `late_reason`, mai prima della fine della molitura), travaso e perdita, con la regola del ritiro; il ritiro accetta anche `occurred_on`. | |
| B5 | fatto | `TankMovement.qualification_after`: il carico che mescola provenienze salva la qualifica comune (biologico solo se tutto lo è, DOP/IGP solo se è la stessa); la botte la mostra (`origins`, `mixed_origin`), i travasi la portano con sé. | La qualifica si salva anche con la politica `warn` (la miscela avviene comunque). Bozze T11, T16/M2, O1/N con ADM-4 (ondata F). |
| B6 | domanda | Domanda ICQRF 4; il default resta `t0a`. | |
| B7 | fatto | Modalità di molenda `quintal` (`molenda_kg_per_quintal`, kg di olio per quintale di olive, 0-60): copre le righe della molitura come la percentuale. | Se la molenda calcolata supera l'olio: 400 `molenda_exceeds_oil`, si indica la molenda con il motivo. Più proprietari: domanda ICQRF 8. |

### Interfaccia, contratto API ed E2E
- **Guardia all'avvio** (`useMillingStartGuard`): motivo strutturato (`StructuredReasonFields`: `compliance-override-reason-code-<codice>`, `compliance-override-reason-date`, `compliance-override-reason`); gestisce anche il 409 `threshold_missing`; mostra la resa prudente della guardia. Gli avvisi di un avvio riuscito (`MOLENDA_WITHOUT_FASCICOLO`) compaiono in un toast.
- **Consegna** (`DeliveryModal`): per un avviso con `reason_codes` il motivo strutturato (`delivery-confirm-structured-<codice>`); 409 `fascicolo_no_sale` come errore; data reale `delivery-occurred-on` con `delivery-late-reason` quando l'anteprima dice `late_registration`; tasso della molenda per quintale.
- **Scheda Conformità**: membri del gruppo CUAA (`compliance-group`), destinazione del gruppo, fascicolo da riconfermare (`compliance-reconfirm-callout`); nuovi codici nei badge.
- **Correzione dell'olio**: scostamento cumulato e attraversamento della soglia nel flyout; la modifica dei litri rifiutata con `oil_locked` apre la correzione con il valore digitato; il completamento non annullabile non registra l'undo.
- **Politiche**: `policy-forecast-previous-days` (A9), `policy-stock-no-broadband` e il termine in vigore (B3); `thresholds-new` per gli ADMINS con `thresholds-new-reason` per una data passata (A12, capability `thresholds.create`).
- **Giacenze**: data reale di travaso e perdita (`stock-transfer-date`, `stock-loss-date`), termine dalla politica; badge della qualifica della botte (`stock-qualification-<id>`, `stock-qualification-mixed`, `tanks-movement-mixed`).
- **Listino**: modalità `price-molenda-mode-quintal` con `price-molenda-quintal`.
- **DDT del cliente**: un documento più vecchio di 3 giorni della pesata lascia il modale aperto con `custdoc-warning-early`.
- **Contratto API** (in più, compatibile): `set-status` accetta `override_reason_code` e `override_reason_date` e risponde `undoable`; la consegna accetta `confirmations[].reason_code/reason_date`, `occurred_on`, `late_reason` (anche nell'anteprima `occurred_on`) e restituisce `late_reason`, `delivered_on`; travaso e perdita accettano `occurred_on`; `late_registration` ha `term_days`; `/admin-policy/stock/` ha `sian_no_broadband` e `sian_reg_days`; `/admin-policy/compliance/` ha `self_use_previous_weighings_days` e `reason_codes`; le botti hanno `mixed_origin`, i movimenti `qualification_after`; le correzioni `baseline_kg`, `cumulative_deviation_percent`, `crosses_fascicolo_threshold`; la valutazione del cliente `members`, `group_key`, `group_destination`, `fascicolo_carried_over`; le righe di Autoconsumo `group_key`, `group_destination`; i listini `molenda_kg_per_quintal`; il PUT del DDT può avere `warnings`. `POST /regulatory-thresholds/` passa agli ADMINS. Nuovo tipo di notifica staff `oil_correction.threshold_crossed`.
- **E2E**: `compliance.spec.js` (ADM1-2 con il motivo CAA, ADM1-6 olio bloccato e correzione formale, intestazione CSV), `molenda.spec.js` (MOL-5: botte obbligatoria e motivo strutturato con l'audit `kind: molenda`; MOL-1/2 con la botte non obbligatoria, ripristinata), `stock.spec.js` (B5), `queue-undo.spec.js` (con `oil_edit_lock: delivery`, ripristinato).

## Stato dell'implementazione: pacchetto D2 "fiscale e solleciti"
Branch `fase-2/dom-fiscal`, migrazioni `0075_fiscal_review_schema` (schema), `0076_fiscal_review_link_tickets`, `0077_fiscal_review_seed_vat_rate` e `0078_fiscal_review_reminder_templates` (dati). La prima dipende dalla `0074` del pacchetto D1 (grafo riconciliato all'integrazione).

| Rif. | Stato | Cosa fa il codice | Scostamenti e note |
|---|---|---|---|
| B2 | fatto | `POST /payments/` con `method: "oil"` risponde 409 `payment_method_disabled` e non scrive nulla. Il metodo sparisce dal flyout dell'incasso; gli incassi in olio di prima restano leggibili. | Il valore `oil` resta tra le scelte del modello (dati storici, vincolo `payment_oil_fields`). |
| C1 | fatto | <ul><li>Importo da certificare = totale lordo della consegna (contanti + valore della molenda), da `credits.certification`.</li><li>`FiscalDocumentCredit.ticket`: un documento si collega alla partita (`{ticket_id, amount}`) anche senza credito; la `0076` valorizza i collegamenti esistenti.</li><li>Il documento registrato con l'incasso copre anche il valore della molenda quando il suo importo lo consente.</li><li>`MILLING_NOT_CERTIFIED` (soggetto la partita, azione `link_partita_document`), senza letture SIAN.</li></ul> | Il punto si apre quando il certificato è inferiore a quanto già pagato: il valore della molenda alla consegna più i contanti con documento. I contanti senza documento sono già `PAYMENT_WITHOUT_DOCUMENT`; un credito non ancora incassato non è ancora da certificare (art. 6 c. 3). Il punto si apre dal giorno dopo la consegna: `milling_certification_grace_days` (politica) vale 1 di default, 0 lo apre subito. |
| C2 | fatto | <ul><li>Politica `price_list_vat_mode` (`included` di default) e `PriceListItem.vat_rate`.</li><li>Senza aliquota della voce vale la soglia `DEFAULT_VAT_RATE` (4 %, DPR 633/72 art. 16 c. 3, da confermare col commercialista), versionata come le altre.</li><li>L'IVA di ogni riga si congela alla chiusura degli addebiti.</li><li>Crediti, incassi e documenti sono lordi; portale e solleciti dicono "IVA inclusa".</li></ul> | <ul><li>Con `excluded` e un'aliquota mancante il lordo non si indovina mai: 409 `threshold_missing`; il PATCH della politica rifiuta `excluded` senza `DEFAULT_VAT_RATE` in vigore.</li><li>Cambiare la politica non ricalcola i crediti provvisori già aperti: vale dal successivo cambio degli addebiti.</li><li>L'anteprima della consegna dice il lordo (vedi Integrazione).</li></ul> |
| C3 | fatto | Un documento `other` richiede `other_kind` (`self_invoice`, `exempt_operation`, `other`) e una nota di almeno 10 caratteri. Con `other` non certifica finché un ADMINS non lo conferma (`POST /fiscal-documents/{id}/confirm/`, audit `fiscal_document.confirmed`): `PAYMENT_WITHOUT_DOCUMENT` resta aperto con `cause: document_unconfirmed` e l'azione `confirm_document`. | I documenti `other` creati prima, senza sottotipo, valgono come `other` da confermare. |
| C4 | fatto | Lo storno di un documento e di un incasso richiede `void_kind` (`entry_error`, `fiscal_cancellation`) oltre al motivo; l'annullamento fiscale richiede `corrective_number` e `corrective_date` (non futura, non prima del documento o dell'incasso). | Esteso anche allo storno degli incassi. |
| C5 | fatto | Ritardo = data del documento − data dell'incasso (mai negativo): nell'incasso (`certification_delay_days`), nella riga per partita (il massimo, con la molenda rispetto alla consegna) e nel CSV ("Ritardo certificazione (giorni)"). | Calcolato dai dati immutabili, non salvato. |
| C6 | fatto | Severità `high` per `PAYMENT_WITHOUT_DOCUMENT` di un incasso POS; la politica `block_delivery` prevale. | |
| C7 | fatto | Regime IVA `agri_special` (produttore agricolo in regime speciale non esonerato): nessuna autofattura. | **Aperto**: le fonti delle soglie fiscali (art. 34 → TU IVA dal 1/1/2027) si versionano quando il commercialista conferma la nuova numerazione. |
| D1 | fatto | <ul><li>`Customer.reminders_opt_out`, scritto da `PUT /customers/{id}/reminders-opt-out/` con audit `customer.reminders_opt_out_changed`.</li><li>Il sollecito è rifiutato (`reminders_opt_out`), o saltato all'invio se l'opposizione arriva dopo.</li><li>`{payment_methods}` esclude il contante quando il totale aperto è pari o superiore a `CASH_LIMIT`; un testo modificato che propone il contante oltre la soglia è saltato (`cash_not_allowed`).</li></ul> | **Aperto**: la base giuridica resta una domanda per il consulente privacy. |
| D2 | fatto | Il portale mostra totale e righe lordi, l'IVA contenuta, se i prezzi del listino la includono e il contante della consegna lordo. Nessun dato di credito, incassi o documenti. | |
| ADM-1 | fatto | `SELF_INVOICE_REQUIRED` torna `info` (pagamenti §1.4): la consegna lo mostra ma non lo chiede in conferma. | Unico tocco a `services/compliance.py`. |

**Interfaccia** (namespace `credits`, `reconciliation`, `notices`, `price_list`, `portal`):
- flyout dell'incasso senza il metodo olio, con la nota "Importi IVA inclusa" e l'avviso della molenda da certificare (`payment-document-molenda-hint`);
- conto del cliente con la certificazione di ogni credito, il ritardo del documento e lo storno con `VoidModal` (`credits-void-kind-*`, `credits-void-corrective-*`);
- scheda "Documenti fiscali" con sottotipo e nota dei documenti "altro" (`fiscal-other-kind`, `fiscal-notes`), il filtro e la conferma dei documenti da confermare (`fiscal-filter-to-confirm`, `fiscal-confirm`), lo storno con il tipo;
- riconciliazione con le colonne "Da certificare", "Molenda", "Ritardo" e la nota IVA; le azioni `link_partita_document` (`recon-partita-document-flyout`) e `confirm_document`; la severità `high` (`recon-severity-<id>`);
- regole amministrative > Crediti: modalità IVA del listino con l'aliquota di default in vigore (`policy-credits-vat-mode`) e i giorni di tolleranza (`policy-recon-certification-grace`);
- listino con l'aliquota IVA di ogni voce (`price-item-vat-rate`) e il riquadro "Prezzi IVA inclusa/esclusa"; addebiti con il lordo (`charges-total-gross`, `charges-vat-included`);
- scheda del cliente con l'opposizione ai riepiloghi (`reminders-opt-out-switch`), nel pannello dei consensi;
- portale con totale e righe IVA inclusa e la nota sui prezzi (`portal-vat-note`).

E2E: `credits.spec.js` (D2-1…D2-3), `reconciliation.spec.js` (ADM5-4 esteso, D2-4, D2-5), `price-list.spec.js`, `charges.spec.js`, `portal.spec.js`.

## Integrazione dei due pacchetti
Su `fase-2/wave-e-int`: D2 con un merge, D1 come un solo commit (squash dei commit intermedi).
- **Migrazioni**: la `0075_fiscal_review_schema` dipende ora dalla `0074_threshold_crossed_preference`, quindi il grafo è lineare: `0070` → `0071`–`0074` (D1) → `0075`–`0078` (D2). Nessuna di queste è su `main`.
- **Anteprima della consegna** (aperto di D2 su C2):
  - l'anteprima aggiunge `prices_include_vat`, `total_gross`, `amount_settled_in_oil_gross`, `amount_due_cash_gross` e l'IVA di ogni riga;
  - vale la regola di `pricing.delivery_amounts`: gli importi del listino quando tutte le righe includono l'IVA, altrimenti il lordo delle righe, con la parte in olio pari alle righe coperte;
  - il lordo è `null` quando non è noto (prezzi IVA esclusa senza aliquota): non si indovina mai;
  - il modale della consegna mostra il dovuto lordo con "IVA inclusa", o il netto con "IVA esclusa" quando è noto solo quello.
- **Conflitti risolti**:
  - `test_molenda.py`: `SELF_INVOICE_REQUIRED` è `info` (D2), e `FASCICOLO_NO_SALE` si conferma con un motivo strutturato (D1);
  - `test_thresholds.py`: entrambe le soglie seminate;
  - traduzioni: entrambe le chiavi del listino;
  - `PriceListPage.test.jsx`: due file, IVA (D2) e molenda per quintale (D1, `PriceListPage.molenda.test.jsx`).
- **Da confermare con il titolare**:
  - `to_reconfirm` vale come fascicolo presente (A8);
  - la creazione delle soglie aperta agli ADMINS (A12);
  - il default "prezzi IVA inclusa" (C2).

---
id: UC-SOT-01
titolo: Produrre e vendere il nocciolino
area: Sottoprodotti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 6
aggiornato: 2026-12-31
codice: a7df9405
---

# UC-SOT-01 · Produrre e vendere il nocciolino

## In breve
Il nocciolino separato dalla sansa si insacca e si vende, di solito come combustibile. Il gestionale tiene gli articoli (per esempio «Nocciolino sacco 20 kg»), la giacenza in sacchi e kg e le vendite, ognuna con il suo documento fiscale.

Il nocciolino si vende come sottoprodotto solo se rispetta le condizioni di legge (art. 184-bis): finché un amministratore non lo ha verificato, la vendita chiede una conferma. Il nocciolino non entra nel registro SIAN.

## Chi lo fa e quando
- **Amministrazione o Titolare**: crea l'articolo, lo classifica, mette il prezzo nel listino, storna le vendite sbagliate.
- **Ufficio**: registra i sacchi prodotti e le vendite, collega i documenti fiscali.
- Durante e dopo la campagna, quando si insacca e quando un cliente compra.

## Prima di iniziare
- L'articolo esiste nella pagina «Sottoprodotti», scheda «Articoli».
- Il listino in vigore ha una voce di tipo «Sottoprodotto» per quell'articolo, con il prezzo a sacco e la sua aliquota IVA (vedi [UC-PAG-01](../pagamenti/UC-PAG-01-listino.md)).
- Per vendere a un'impresa con fattura, il cliente è in anagrafica (vedi [UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md)).

## Come si svolge
1. L'amministratore crea l'articolo in «Articoli» con «Nuovo articolo»: codice, nome, tipo, «Peso del sacco».
2. Dopo aver verificato la scheda tecnica o il parere del consulente, l'amministratore cambia la «Classificazione» in «Sottoprodotto verificato» e scrive la nota.
3. Quando si insacca, l'ufficio apre «Giacenza», sceglie l'articolo e registra una «Produzione» in sacchi.
4. Per vendere, l'ufficio apre «Vendite» › «Nuova vendita»: cliente (facoltativo), articolo, sacchi, data, metodo di pagamento.
5. Il sistema mostra il prezzo a sacco, l'IVA e il totale.
6. L'ufficio indica il documento fiscale (documento commerciale, fattura, un documento già registrato o «Documento da emettere» con il motivo) e preme «Registra la vendita».
7. Se serve una conferma (articolo da verificare, contanti che raggiungono la soglia), il sistema la chiede e si preme «Conferma e registra».
8. I sacchi venduti escono dalla giacenza.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Cliente di passaggio, senza anagrafica | Si lascia vuoto il cliente: vale il prezzo da non socio e si usa il documento commerciale, mai la fattura. |
| V2 | Il documento fiscale si emette dopo | Si sceglie «Documento da emettere» con il motivo; poi, dalla vendita, «Collega documento». |
| V3 | Vendita al banco insieme ad altri prodotti | Si fa dal banco (vedi [UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)): valgono le stesse regole su classificazione, rifiuto e giacenza. |
| V4 | Sacchi contati male | Chi può rettificare registra una «Rettifica» in entrata o in uscita con il motivo, oppure storna la produzione sbagliata. |
| V5 | Vendita sbagliata | Un amministratore la storna con il motivo: i sacchi tornano in giacenza. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Solo gli amministratori (e il titolare) creano e modificano gli articoli e la loro classificazione. L'ufficio li vede. | Permesso |
| R2 | Il codice dell'articolo è obbligatorio (fino a 32 caratteri), si salva in maiuscolo e non si ripete, nemmeno cambiando maiuscole e minuscole. | Blocco |
| R3 | Un articolo di tipo «Altro sottoprodotto solido» non può avere nel nome «sansa» o «acque di vegetazione»: hanno codici SIAN e regole proprie. Un articolo «Nocciolino» invece può citare la sansa. | Blocco |
| R4 | Il «Peso del sacco» è maggiore di zero, con al massimo tre decimali. Un nuovo articolo propone 20 kg. | Blocco |
| R5 | Dopo il primo movimento o la prima vendita, codice e peso del sacco non cambiano più. Nome, tipo e «Attivo» si cambiano sempre. | Blocco |
| R6 | Un articolo non si cancella, si disattiva. Un articolo non attivo non riceve produzioni né rettifiche in entrata e non si vende; può solo uscire con una rettifica in uscita. | Blocco |
| R7 | Un nuovo articolo è «Da verificare». Ogni cambio di classificazione («Sottoprodotto verificato», «Rifiuto», o di nuovo «Da verificare») richiede una nota da 10 a 300 caratteri che rimandi alla scheda tecnica o al parere. | Blocco |
| R8 | Giacenza = sacchi entrati − sacchi usciti. I kg sono i sacchi × il peso del sacco, arrotondati al centesimo. | Calcolo |
| R9 | La produzione si registra a mano, in sacchi interi da 1 a 100.000. Non è collegata alle moliture né al registro della sansa. | Calcolo |
| R10 | Un movimento può avere una data passata, mai futura. Senza data vale adesso; con un giorno passato vale mezzogiorno di quel giorno. | Blocco |
| R11 | La produzione la registrano ufficio e amministratori. Rettifiche e storni dei movimenti li fa solo chi è indicato in «Possono rettificare» (all'inizio: solo gli amministratori). | Permesso · configurabile |
| R12 | Rettifiche e storni chiedono un motivo da 10 a 200 caratteri. La produzione non lo chiede. | Blocco |
| R13 | Nessuna uscita porta la giacenza sotto zero: il sistema mostra «Giacenza insufficiente: disponibili N sacchi». Vale anche per lo storno di una produzione i cui sacchi sono già usciti. | Blocco |
| R14 | I movimenti non si modificano né si cancellano. Un errore si storna una volta sola con il movimento opposto; uno storno non si storna; i movimenti di una vendita si annullano solo stornando la vendita. | Blocco |
| R15 | Il prezzo è quello della voce «Sottoprodotto» dell'articolo nel listino in vigore il giorno della vendita: da socio se il cliente è socio, altrimenti da non socio. Senza cliente vale quello da non socio. | Calcolo |
| R16 | Conta solo il listino più recente in vigore quel giorno. Se non ha la voce dell'articolo, la vendita è rifiutata con «Nessun prezzo di listino per questo articolo alla data della vendita», anche se un listino precedente l'aveva. | Blocco |
| R17 | Ogni voce di listino del nocciolino ha la sua aliquota IVA, senza un'aliquota di partenza: una voce senza aliquota non si salva e non si vende («La voce del listino non ha la sua aliquota IVA»). | Blocco · scelta provvisoria |
| R18 | La voce del nocciolino si prezza a sacco, non è mai una voce automatica della partita e il listino ne ha una sola attiva per articolo. | Blocco |
| R19 | Importo della riga = sacchi × prezzo a sacco, al centesimo. Con «Prezzi del listino» IVA inclusa l'IVA si scorpora; IVA esclusa si aggiunge. La riga conserva aliquota, IVA e lordo del giorno. | Calcolo · configurabile |
| R20 | La vendita si paga subito: contanti, POS, bonifico, assegno o altro. La vendita a credito non c'è e il pagamento in olio non è ammesso. | Blocco |
| R21 | In contanti, un totale lordo da 5.000 € in su è rifiutato («Contanti non ammessi da 5.000 € in su»). | Blocco · configurabile |
| R22 | Con un cliente indicato e il pagamento in contanti, se i suoi contanti dei 7 giorni prima e dei 7 giorni dopo la data della vendita (incassi, vendite di sottoprodotti e vendite al banco) più questa vendita arrivano alla soglia del contante, il sistema chiede una conferma e una nota: «I contanti dello stesso cliente dal … al … raggiungono la soglia (… su …): possibile frazionamento, conferma con una nota.», con il primo e l'ultimo giorno controllati. | Conferma · configurabile · cambiata il 30/12/2026 |
| R23 | Un articolo «Da verificare» si vende secondo «Vendita di un articolo da verificare»: con «Conferma dell'ufficio» (iniziale) si conferma e si vende; con «Avviso» si vende con una segnalazione; con «Blocco» non si vende. | Conferma · configurabile |
| R24 | Un articolo classificato «Rifiuto» non si vende mai. | Blocco |
| R25 | Serve il documento fiscale: uno nuovo, uno già registrato o «Documento da emettere» con un motivo di almeno 10 caratteri. Con «Documento fiscale dell'incasso» su «Avviso» si salva anche senza nulla. | Blocco · configurabile |
| R26 | Una fattura richiede il cliente: al cliente di passaggio si fa il documento commerciale. | Blocco |
| R27 | Un documento già registrato si collega solo se non è stornato, è dello stesso cliente o di nessuno e non è una rettifica né un'autofattura. Il documento di una fattura per conto dei soci, per chi non vede le liquidazioni, è come se non esistesse: «Documento fiscale non trovato.» | Blocco · cambiata il 29/12/2026 |
| R28 | Una vendita senza un documento che la certifichi apre un punto in «Riconciliazione», che si chiude collegando il documento. | Automatico |
| R29 | Dalla pagina «Nuova vendita» si vende un solo articolo per volta. | Blocco |
| R30 | Solo un amministratore storna una vendita, con un motivo di almeno 3 caratteri. I sacchi tornano in giacenza; il documento fiscale resta e, se non certifica altro, apre un punto in «Riconciliazione». | Permesso |
| R31 | Il nocciolino non entra mai nel registro SIAN. Il «Riepilogo» mostra sacchi, kg e importi venduti per mese o per giorno (vendite non stornate), per una eventuale registrazione a mano. | Automatico |
| R32 | Su un listino già usato da addebiti chiusi molitura e servizi non si cambiano più, ma il prezzo del nocciolino sì: la voce «Sottoprodotto» si aggiunge, si cambia e si toglie anche lì. La pagina lo dice: «Sottoprodotti e prodotti finiti restano modificabili.» | Blocco · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |

## Esempio
Listino con prezzi IVA inclusa. Voce «NOC20»: 4,00 € a sacco per i non soci, 3,50 € per i soci, aliquota 22 % (solo un esempio: l'aliquota vera la indica il commercialista). Sacco da 20 kg.

| Vendita | Sacchi | Prezzo | Totale lordo | IVA scorporata | Kg in uscita |
|---|---|---|---|---|---|
| Cliente di passaggio | 10 | 4,00 € | 40,00 € | 7,21 € (40 × 22 / 122) | 200,00 kg |
| Cliente socio | 10 | 3,50 € | 35,00 € | 6,31 € | 200,00 kg |
| Non socio, listino IVA esclusa | 10 | 4,00 € | 48,80 € (40 + 8,80) | 8,80 € | 200,00 kg |

Con 50 sacchi prodotti e la prima vendita, la giacenza passa da 50 a 40 sacchi (800,00 kg).

## Che cosa resta registrato
- Gli articoli con la classificazione, la nota, chi l'ha fatta e quando.
- Ogni movimento: tipo, sacchi, kg, data, motivo, utente; gli storni con il movimento stornato.
- Ogni vendita: cliente (o di passaggio), righe con prezzo, aliquota e lordo, metodo, documento o motivo del documento da emettere, conferme date; lo storno con motivo e autore.
- Nel «Registro attività»: creazione e modifica degli articoli, classificazioni, movimenti, vendite, documenti collegati, storni.
- In «Riconciliazione»: le vendite ancora senza documento.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Vendita di un articolo da verificare» (Regole amministrative › Sottoprodotti) | «Conferma dell'ufficio» | Avviso, conferma o blocco (R23) |
| «Possono rettificare» (Regole amministrative › Giacenze) | «Solo gli amministratori» | Chi rettifica e storna i movimenti (R11) |
| «Documento fiscale dell'incasso» (Regole amministrative › Crediti e incassi) | «Obbligatorio» | Se il documento è obbligatorio (R25) |
| «Finestra dei contanti frazionati (giorni)» (Regole amministrative › Crediti e incassi) | 7 | Giorni del controllo sul frazionamento (R22) |
| «Prezzi del listino» (Regole amministrative › Crediti e incassi) | «IVA inclusa» | Come si calcola l'IVA della riga (R19) |
| Limite del contante (Regole amministrative › Conformità › «Soglie di legge») | 5.000 € dal 1/1/2023 | Soglia del contante (R21, R22) |

## Casi d'uso collegati
- [UC-PAG-01 · Gestire il listino](../pagamenti/UC-PAG-01-listino.md): la voce «Sottoprodotto» e il suo prezzo.
- [UC-PAG-05 · Registrare i documenti fiscali](../pagamenti/UC-PAG-05-documenti-fiscali.md): documento commerciale e fattura.
- [UC-PAG-06 · Riconciliare molitura, incassi, documenti e SIAN](../pagamenti/UC-PAG-06-riconciliazione.md): il punto delle vendite senza documento.
- [UC-PRO-05 · Vendere al banco](../prodotto/UC-PRO-05-vendita-banco.md): il nocciolino venduto al banco.
- [UC-SOT-02 · Tenere il registro della sansa](UC-SOT-02-sansa.md): la sansa da cui si separa il nocciolino.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Vendete il nocciolino anche a privati di passaggio, senza nome? Basta il documento commerciale? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (piano di ripresa §4.3, n. 18): il titolare può cambiarla. Oggi si può vendere senza cliente, sempre con il documento commerciale (V1, R26). |
| D2 | Vendete solo sacchi da 20 kg? Avete altri formati o vendete anche sfuso? | Ufficio | Ogni formato è un articolo a sé e si vende solo a sacchi interi (R4, R9). |
| D3 | Va bene registrare a mano i sacchi prodotti, o volete che siano legati alle moliture o alla sansa? | Titolare | Oggi la produzione non ha legami con le moliture (R9). |
| D4 | Il commercialista vi ha indicato l'aliquota IVA del nocciolino? Va bene che ogni voce del listino abbia la sua, senza un'aliquota di partenza? | Amministrazione | È la scelta provvisoria 9 (R17). In pausa con il commercialista (piano di ripresa §8.1, n. 45). |
| D5 | Prima della verifica dell'art. 184-bis, il nocciolino si deve poter vendere con una conferma, con un solo avviso o mai? | Titolare | Oggi basta la conferma dell'ufficio (R23). |
| D6 | Vi capita di vendere a credito, o di vendere più articoli nella stessa vendita? | Ufficio | Oggi la vendita si paga subito (R20) e dalla pagina ha un solo articolo (R29). |
| D7 | Il programma ora fa così (R32): il prezzo del nocciolino si aggiunge o si cambia anche su un listino già in uso, senza crearne uno nuovo. Va bene? | Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 28 del piano di ripresa): il titolare può cambiarla. |
| D8 | Lo storno di una vendita deve restare solo agli amministratori? | Titolare | Oggi l'ufficio non può stornare (R30). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/byproducts.py` (`create_product`, `update_product`, `_check_scope` con `NOT_SOLID_BYPRODUCT`, `record_movement`, `reverse_movement`, `quote`, `line_amounts`, `record_sale`, `record_counter_sale`, `link_document`, `void_sale`, `detect_items`, `sales_report`). Limiti: `MAX_UNITS=100_000`, `MAX_LINES=20`, `REASON_MIN=10`, `VOID_REASON_MIN=3`, `NOTE_MIN=10`/`NOTE_MAX=300`.
- Viste: `apps/backend/oilmill/views/byproducts.py` (`byproducts/`, `.../movements/`, `byproducts/movements/{id}/reverse/`, `byproducts/price/`, `byproducts/sales/`, `.../fiscal-document/`, `.../void/`, `byproducts/report/`, `admin-policy/byproducts/`). Permessi: `roles_required(*ADMINS, read=STAFF)`, `policy_roles("stock_adjustment_roles")`; capability `byproducts.read|write|void|classify` in `apps/web-ui/src/capabilities.js`.
- Prezzi: `services/pricing.py` (`applicable_price_list`, `item_price`, `vat_of`, `check_by_product_item` → `_check_article_item`, con 400 `vat_rate_required`, `by_product_unit`, `by_product_not_automatic` e 409 `by_product_item_exists`, una seconda voce attiva dello stesso articolo nel listino, dal commit 40d71018, prima 400).
- Avviso `cash_split_suspect` da `credits.cash_split_warning` con `window_days`, `window_from`, `window_to` (72e5a278; testo `byproducts.warnings.cash_split_suspect`, 25bbad6f, e39b263f; da 2df7fafa il testo dice i giorni, `from` e `to` da `window_from` e `window_to` in `SaleFlyout.jsx`). Documento esistente: `_existing_document` con `einvoicing.common.visible_fiscal_documents` (5f42aa1c). Codici: 400 `kind_not_solid_byproduct`, `date_in_future` (un movimento o una vendita con data futura, dal commit 6e8c1216, prima `invalid_date`, che resta per una data malformata), `document_not_found`, `classification_note_required`, `price_missing`, `vat_rate_required`, `cash_limit`, `fiscal_document_required`, `customer_required_for_invoice`, `note_required`; 409 `code_taken` (codice dell'articolo già usato, dal commit 6e8c1216, prima 400), `stock_negative`, `product_in_use`, `product_inactive`, `product_is_waste`, `product_unverified`, `confirmation_required` (`byproduct_unverified`, `cash_split_suspect`), `already_reversed`, `not_reversible`, `use_source_action`, `sale_voided`, `sale_has_document`. Punto `SALE_WITHOUT_DOCUMENT`.
- Impostazioni: `AdminPolicy.byproduct_unverified_sale` (`confirm`), `stock_adjustment_roles` (`admins`), `payment_document_policy` (`require`), `cash_split_window_days` (7), `price_list_vat_mode` (`included`); soglia `CASH_LIMIT` 5000 (migrazione `0061_e0_seed_thresholds.py`).
- UI: `apps/web-ui/src/pages/ByProductsPage.jsx`, `apps/web-ui/src/features/byproducts/` (`SaleFlyout.jsx` invia una sola riga, `ProductFlyout.jsx` propone `'20'`); listino in uso in `apps/web-ui/src/pages/PriceListPage.jsx` (cc9af54b: `OUTSIDE_CHARGES` = `by_product`, `finished_product` restano modificabili, `itemEditable` riga 444; nuove voci solo di quei tipi, riga 116).
- Test: `apps/backend/oilmill/tests/test_byproducts.py`, `test_byproduct_sales.py`; E2E `tests/e2e/byproducts.spec.js` (ADM6-1…5).
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §10 (ADM-6); `docs/specs/amministrazione-parere-ondata-f.md` §3 (decisioni che prevalgono). Domande esterne (piano-ripresa §7): aliquota IVA (commercialista), condizioni del 184-bis e voce dell'allegato X (consulente ambientale), nocciolino come movimento di sansa (ICQRF).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R29 | Il servizio accetta fino a 20 righe per vendita, la UI ne manda una sola. | Aggiungere le righe in `SaleFlyout.jsx` se D6 lo conferma. |
| X2 | R32 | Scelta provvisoria 28: il backend accetta voci di sottoprodotto su un listino in uso, la UI blocca l'intero listino (piano-ripresa §5). **Risolta in cc9af54b il 29/12/2026**: R32. Da confermare con D7. | Sbloccare in `PriceListPage.jsx` le sole voci `by_product` e `finished_product`; da decidere con D7. |
| X3 | R19 | La specifica §10.3 diceva "prezzi IVA esclusa, solo etichetta"; il codice segue `price_list_vat_mode` e salva l'IVA per riga, come deciso dal parere F §3. | Nessuna: aggiornare la specifica. |
| X4 | R9 | La produzione dei sacchi non scala la sansa e non è legata alle moliture: se l'ICQRF risponde che il nocciolino è un movimento di sansa, il registro della sansa resta più alto del reale. | Attendere la risposta ICQRF; poi eventualmente un'uscita di sansa collegata alla produzione (D3). |

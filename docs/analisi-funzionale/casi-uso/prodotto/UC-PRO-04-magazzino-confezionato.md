---
id: UC-PRO-04
titolo: Gestire il magazzino del confezionato
area: Confezionamento, etichette e vendita
attori: [Ufficio, Amministrazione, Banco]
revisori: [Ufficio, Banco]
stato: da revisionare
versione: 12
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRO-04 · Gestire il magazzino del confezionato

## In breve
Il frantoio confeziona anche il **proprio** olio, per venderlo. Ogni confezionamento è un **lotto** (per esempio L26-0012) e le sue bottiglie o latte entrano nel magazzino del confezionato, contate per lotto e formato.

Da lì escono come vendita con DDT, vendita al banco, omaggio, invio al punto vendita aziendale, rottura o svuotamento in una botte; rientrano come reso. Ogni movimento prepara la sua registrazione SIAN.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): crea i lotti del frantoio e registra i movimenti, nella pagina «Prodotto finito», scheda «Magazzino».
- **Banco**: vende dal magazzino ([UC-PRO-05](UC-PRO-05-vendita-banco.md)).
- **Amministrazione**: storna i movimenti sbagliati e rimette in vendita i resi.

## Prima di iniziare
- Nella botte c'è olio **del frantoio** (non di un cliente): molito in conto proprio ([UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)), comprato sfuso o ricevuto come molenda.
- I formati delle confezioni esistono (pagina «Confezionamento», scheda dei formati).

## Come si svolge
**Creare un lotto del frantoio**
1. In «Magazzino» si sceglie «Nuovo lotto del frantoio».
2. Si sceglie la botte (l'elenco mostra solo quelle con olio del frantoio), si scrivono i kg di olio sfuso usati e le confezioni per formato. Per una botte che non è DOP/IGP si sceglie l'«Origine dell'olio», proposta dalle regole del registro SIAN.
3. Si controllano la categoria, la TMC proposta, la campagna di raccolta (solo se l'olio è tutto di quella raccolta) e «Etichettato (L); spento: L1, da etichettare dopo».
4. «Registra il lotto»: il sistema assegna il numero di lotto e carica le confezioni in giacenza.
5. Per un lotto L1, finché le confezioni sono senza etichetta si stampa il «Cartello del lotto»; quando sono etichettate si registra «Etichettato il…» dalla riga del lotto.

**Registrare un movimento**
1. Sulla riga del lotto si sceglie «Registra movimento».
2. Si sceglie il tipo: «Omaggio», «Punto vendita aziendale», «Svuotamento in botte», «Rottura», «Reso» o «Vendita con DDT».
3. Si indicano il formato e le confezioni (il modulo mostra le disponibili), poi i dati del tipo: motivo, botte, acquirente, cliente che restituisce.
4. «Registra». I movimenti del lotto si vedono con «Storico».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Lotto L1 (confezionato senza etichetta) | Non esce verso altri finché non si registra l'etichettatura con «Etichettato il…» dalla riga del lotto. |
| V2 | Svuotamento in una botte con olio di provenienza diversa (biologico, DOP/IGP) | Si chiede «Conferma lo svuotamento»: dopo, la botte non è più biologica o DOP. |
| V3 | Reso di un cliente all'ingrosso | Si indicano il cliente e il suo DDT; senza documento la registrazione SIAN riporta «vedi note». |
| V4 | Movimento sbagliato | Si storna con un motivo; nulla si cancella. |
| V6 | Lotto registrato per errore | Chi può rettificare sceglie «Storna il lotto» con un motivo, se il lotto non ha altri movimenti né DDT: l'olio torna sfuso nella botte. |
| V5 | Lotto di un cliente | Non è nel magazzino: torna al cliente con un DDT di restituzione ([UC-PRO-02](UC-PRO-02-ddt.md)). |
| V7 | Lotto «in attesa di classificazione» | La riga del lotto lo dice; «Registra movimento» offre solo «Svuotamento in botte», «Rottura» e «Reso» finché l'olio della botte non è classificato (R18, R39). |
| V8 | Lotto diventato lampante con la classificazione | Non si vende, non si regala e non va al punto vendita aziendale; esce solo come rottura e svuotamento (R40). «Registra movimento» non offre «Omaggio», «Punto vendita aziendale» né «Vendita con DDT». |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Nel magazzino ci sono solo i lotti dell'olio del frantoio. Un lotto di un cliente è rifiutato: «Il lotto … è di un cliente: non è nel magazzino del frantoio.» | Blocco |
| R2 | Un lotto del frantoio segue le regole del confezionamento ([UC-PRO-01](UC-PRO-01-confezionamento.md)): numero del lotto, densità, categoria, TMC, origine; la botte deve avere abbastanza olio del frantoio. Per una botte che non è DOP/IGP il modulo offre l'«Origine dell'olio» senza le origini DOP/IGP, con proposta quella delle regole se non è DOP/IGP, altrimenti la prima delle altre; non registra il lotto finché le regole non sono lette («Origini del lotto non caricate: riprova per scegliere l'origine.»). Per una botte DOP/IGP l'origine la dà il programma ([UC-PRO-01](UC-PRO-01-confezionamento.md) R25, R26). | Blocco · cambiata il 29/12/2026 |
| R3 | La TMC è proposta a 18 mesi dal giorno del confezionamento; si può cambiare o cancellare. | Calcolo · configurabile · decisa dall'integratore il 30/12/2026 |
| R4 | Il modulo propone sempre «Etichettato (L)», anche se nelle regole del confezionamento la proposta è spenta. | Calcolo · decisa dall'integratore il 30/12/2026 |
| R5 | Un olio DOP/IGP non si confeziona senza etichetta (L1). | Blocco · scelta provvisoria |
| R6 | Un lotto «In attesa di classificazione» si registra solo dopo «Conferma e registra». | Conferma · decisa dall'integratore il 30/12/2026 |
| R7 | Appena registrato il lotto, tutte le sue confezioni entrano in giacenza, per formato. | Automatico |
| R8 | La giacenza si conta in confezioni per lotto e formato. Litri = confezioni × capacità, al centesimo. | Calcolo |
| R9 | Disponibili = giacenza − resi in quarantena − confezioni già messe in una vendita al banco non ancora confermata. | Calcolo |
| R10 | Un'uscita non supera mai le disponibili: «Il lotto ha solo N confezioni disponibili.» Vale anche con due uscite nello stesso momento. | Blocco |
| R11 | Il formato deve essere uno del lotto; le confezioni sono un numero intero maggiore di zero. | Blocco |
| R12 | Dal «Magazzino», lotto, movimento e vendita con DDT prendono la data e l'ora del momento: non si può indicare un giorno passato. | Calcolo |
| R13 | Motivo obbligatorio, da 10 a 200 caratteri, per svuotamento, rottura e reso; facoltativo per omaggio e punto vendita. | Blocco |
| R14 | Ogni movimento prepara da solo la sua registrazione SIAN: omaggio S6, punto vendita aziendale S9, svuotamento X, reso C8, vendita con DDT S1/S2/S3. | Automatico |
| R15 | La rottura resta senza codice SIAN: è da scegliere. | Automatico |
| R16 | Un lotto L1 non esce verso altri (DDT, banco, omaggio, punto vendita) finché non è registrata l'etichettatura: «Le confezioni del lotto non sono etichettate: registra prima l'etichettatura.» Rottura e svuotamento sono ammessi. | Blocco |
| R17 | Dalla riga di un lotto del frantoio il «Magazzino» offre il «Cartello del lotto» e «Etichettato il…» per un lotto L1 non ancora etichettato, e «Storna il lotto» per un lotto senza DDT emessi. Valgono le regole del confezionamento ([UC-PRO-01](UC-PRO-01-confezionamento.md) R38, R39, R48) e R34. Dopo l'etichettatura la riga mostra «Etichettato il …». | Automatico · cambiata il 29/12/2026 |
| R18 | Un lotto «in attesa di classificazione» non si vende (né al banco né con DDT), non si regala e non va al punto vendita aziendale: «Il lotto … è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.» Esce solo come rottura e svuotamento, e rientra come reso. La riga del lotto è segnata «In attesa di classificazione» e il modulo dei movimenti non offre «Omaggio», «Punto vendita aziendale» né «Vendita con DDT». Nessuna impostazione toglie il blocco. | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R19 | Svuotamento: si sceglie la botte di arrivo; i litri tornano sfusi in quella botte. | Calcolo |
| R20 | Svuotamento: kg = litri × densità del lotto al confezionamento; la categoria resta quella del lotto. Dal modulo non si possono scrivere. | Calcolo |
| R21 | Lo svuotamento porta nella botte la provenienza del lotto (biologico, DOP/IGP). | Automatico |
| R22 | Se la botte ha olio di provenienza diversa, si chiede conferma; dopo, la botte non è più biologica o DOP. | Conferma · configurabile |
| R23 | L'olio svuotato perde la qualifica «a freddo». | Automatico |
| R24 | Un reso entra in quarantena: non si vende, non si regala, non si rompe e non si svuota. | Automatico |
| R25 | Un reso non supera le confezioni uscite verso altri (DDT, banco, omaggi, punto vendita) e non ancora rese: «Il reso supera le confezioni uscite (N).» | Blocco |
| R26 | Nel reso si possono indicare il cliente che restituisce e il numero (fino a 40 caratteri) e la data (non futura) del suo DDT. Un numero di DDT senza cliente è rifiutato. | Blocco |
| R27 | Le confezioni escono dalla quarantena solo con «Rimetti in vendita», nella pagina «Banco», scheda «Chiusura». | Permesso · configurabile |
| R28 | Vendita con DDT: si sceglie l'acquirente; il DDT di vendita di olio confezionato si emette subito ([UC-PRO-02](UC-PRO-02-ddt.md)). Dal modulo, un lotto e un formato per DDT. | Calcolo |
| R29 | Annullare il DDT di vendita riporta le confezioni in giacenza, fuori dalla quarantena. | Automatico |
| R30 | Omaggio, punto vendita, svuotamento, rottura e reso si stornano con «Storna» e un motivo da 10 a 200 caratteri: lo storno è un movimento opposto, il primo resta. | Registro |
| R31 | Non si stornano dal magazzino: la produzione (si storna il lotto), la vendita con DDT (si annulla il DDT), vendite e resi del banco (dal «Banco»), uno storno, un movimento già stornato. | Blocco |
| R32 | Lo storno non porta mai la giacenza sotto zero: per esempio non si storna un omaggio rientrato se le confezioni sono già state vendute. | Blocco |
| R33 | Lo storno di uno svuotamento toglie l'olio dalla botte; se l'olio non c'è più è rifiutato. | Blocco |
| R34 | Un lotto del frantoio si storna solo senza altri movimenti oltre alla produzione e senza DDT emessi. | Blocco |
| R35 | Il banco vede i lotti con la TMC più vicina per primi. | Calcolo |
| R36 | Ufficio e amministratori vedono il magazzino, creano i lotti e registrano movimenti e vendite con DDT; «Rottura» e «Omaggio» li registra chi può rettificare (all'inizio gli amministratori), come le perdite degli altri magazzini, e per l'ufficio il modulo parte da «Punto vendita aziendale». Tablet, mulettista e sola lettura no. | Permesso · configurabile · scelta provvisoria · cambiata il 02/01/2027 |
| R37 | Stornare i movimenti è solo degli amministratori, all'inizio. | Permesso · configurabile |
| R38 | Rimettere in vendita i resi è solo degli amministratori, all'inizio. | Permesso · configurabile |
| R39 | Quando l'olio «in attesa» della botte viene classificato, anche i lotti del frantoio confezionati da quella botte prendono la nuova categoria ([UC-PRO-01](UC-PRO-01-confezionamento.md) R21): da lì escono come gli altri lotti, salvo il lampante (R40). Lo storno della classificazione li riporta «in attesa». | Automatico · cambiata il 29/12/2026 |
| R40 | Un lotto diventato lampante con la classificazione non si vende (né al banco né con DDT), non si regala e non va al punto vendita aziendale: «Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.» Esce solo come rottura e svuotamento, e rientra come reso. La riga del lotto ne mostra la categoria, e il modulo dei movimenti non offre «Omaggio», «Punto vendita aziendale» né «Vendita con DDT». Nessuna impostazione toglie il blocco. | Blocco · obbligo di legge · cambiata il 31/12/2026 |
| R41 | Un invio al punto vendita aziendale registrato prima del blocco (R18, R40) resta valido anche se il lotto è «in attesa» o lampante: si storna, oppure le sue confezioni rientrano come reso. | Registro |
| R42 | Lo svuotamento di un lotto lampante in una botte che contiene olio di un'altra categoria chiede una conferma: «La botte contiene olio di un'altra categoria: conferma lo svuotamento del lampante.». Confermato, il sistema avvisa: «La botte ha ora olio di più categorie: omogeneizzala con un'operazione O1 (cambio di categoria).». In una botte vuota o con solo lampante non chiede nulla. | Conferma · decisa dall'integratore il 31/12/2026 · cambiata il 01/01/2027 |
| R43 | Quando lo svuotamento di un lotto chiede una conferma, gli avvisi compaiono in vista sotto «Avvisi da confermare» e l'unico pulsante diventa «Conferma lo svuotamento»: resta disattivato per un istante e finché il modulo non è valido, e Invio riporta agli avvisi senza inviare nulla. | Conferma · cambiata il 01/01/2027 |
| R44 | Quando la classificazione della botte riclassifica un lotto del frantoio «in attesa», il lotto riceve una sua riga O0, in litri, con l'avviso «Classificazione del lotto da verificare»; la sua L resta «in attesa» ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md) R29). | Automatico · cambiata il 02/01/2027 |

## Esempio
Lotto L26-0012: 20 bottiglie da 0,75 L dalla botte P1, con 13,74 kg di olio sfuso. Litri 15,00; densità 13,74 ÷ 15,00 = 0,9160.

| Movimento | Confezioni | Litri | Giacenza dopo | SIAN |
|---|---|---|---|---|
| Produzione | +20 | 15,00 | 20 | L |
| Omaggio | −2 | 1,50 | 18 | S6 |
| Punto vendita aziendale | −5 | 3,75 | 13 | S9 |
| Rottura («Bottiglia caduta dal bancale») | −1 | 0,75 | 12 | da scegliere |
| Reso dell'omaggio | +2 in quarantena | 1,50 | 12 disponibili, 2 in quarantena | C8 |
| Svuotamento di 10 bottiglie in P3 | −10 | 7,50 | 2 | X, 6,87 kg in P3 |

Un altro reso di 6 bottiglie è rifiutato: ne sono uscite verso altri 7, già rese 2, quindi al massimo 5.

## Che cosa resta registrato
- Ogni movimento: data e ora, tipo, lotto, formato, confezioni, litri, botte e kg dello svuotamento, DDT, cliente e DDT del reso, motivo, chi l'ha registrato.
- Gli storni, collegati al movimento che annullano.
- Nel «Registro attività»: lotti, movimenti, storni e rimesse in vendita, senza nomi di clienti.
- Le bozze SIAN dei movimenti ([UC-SIA-01](../sian/UC-SIA-01-bozze-dagli-eventi.md)).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «TMC proposta» (Regole amministrative › Etichette) | 18 mesi | TMC proposta del lotto (R3) |
| «Possono rettificare» (Regole amministrative › Giacenze) | «Solo gli amministratori» | Chi storna i movimenti (R37) |
| «Botti con olio di provenienza diversa (BIO, DOP/IGP)» (Regole amministrative › Giacenze) | «Chiedi conferma» | Svuotamento in una botte di altra provenienza (R22) |
| «Chi annulla e registra i resi» (Regole amministrative › Banco) | «Amministratori» | Chi rimette in vendita i resi (R27, R38) |
| «Il reso torna subito in vendita» (Regole amministrative › Banco) | spento | Acceso, i resi del banco tornano subito disponibili; i resi registrati dal magazzino vanno sempre in quarantena (R24) |

## Casi d'uso collegati
- [UC-PRO-01 · Confezionare l'olio su richiesta del cliente](UC-PRO-01-confezionamento.md): le regole del confezionamento e del lotto.
- [UC-PRO-02 · Emettere un DDT](UC-PRO-02-ddt.md): il DDT di vendita e il suo annullamento.
- [UC-PRO-03 · Preparare e stampare le etichette](UC-PRO-03-etichette.md): le etichette dei lotti.
- [UC-PRO-05 · Vendere al banco](UC-PRO-05-vendita-banco.md): la vendita dal magazzino, i resi del banco e la quarantena.
- [UC-OLI-03 · Gestire botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md): la botte dello svuotamento.
- [UC-SIA-01 · Preparare le registrazioni SIAN dagli eventi](../sian/UC-SIA-01-bozze-dagli-eventi.md): le registrazioni dei movimenti.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Confezionate olio vostro? In quali formati, e lo etichettate subito (L) o dopo (L1)? | Titolare | Il modulo propone sempre L (R4) e un olio DOP non può essere L1 (R5). Per l'olio DOP è un dato del frantoio (piano di ripresa §8.2, n. 12). |
| D2 | Il programma ora fa così (R17): dalla riga di un lotto del frantoio si stampano il cartello, si registra l'etichettatura e si storna il lotto. Va bene? | Ufficio | Prima il magazzino non aveva questi comandi e un lotto L1 del frantoio non poteva più uscire verso altri (R16). |
| D3 | Il programma ora fa così (R18, R40): l'olio confezionato «in attesa di classificazione», e quello diventato lampante con la classificazione, non si vende, non si regala e non va al punto vendita aziendale; esce solo come rottura o svuotamento in botte. Va bene? | Titolare | Obbligo di legge (Reg. UE 1308/2013, all. VII parte VIII, per il lampante; guida SIAN §7.7 e D.Lgs. 103/2016 art. 3 per l'olio «in attesa»): il programma lo blocca, non è un'impostazione e il titolare non può cambiarla. Il punto vendita aziendale vende al consumatore, come il banco (parere dell'esperto sul confezionato lampante e «in attesa», §2.2). Corretto in 85cd8eb1. |
| D4 | Che cosa fate di un reso che non si può rivendere (tappo rotto, bottiglia aperta)? | Titolare, Ufficio | Oggi esce dalla quarantena solo rimettendolo in vendita (R24, R27). |
| D5 | Chi deve poter stornare i movimenti e rimettere in vendita i resi? | Titolare | Oggi solo gli amministratori (R37, R38). |
| D6 | Avete un punto vendita aziendale separato dal banco? | Titolare | Il movimento «Punto vendita aziendale» esce dal magazzino come S9 (R14). |
| D7 | Nello svuotamento in botte, pesate l'olio o va bene il calcolo dalla densità del lotto? | Ufficio | Oggi i kg sono calcolati e non si possono scrivere (R20). |
| D8 | Vendete confezionato con DDT a negozi o ristoranti, più lotti nello stesso DDT? | Titolare | Dal magazzino si fa un lotto e un formato per DDT (R28). |
| D9 | Registrate omaggi, rotture e lotti del frantoio sempre il giorno stesso? | Ufficio | Dal magazzino non si può indicare un giorno passato (R12), e la data va nel SIAN. |
| D10 | La TMC proposta a 18 mesi va bene per il vostro olio confezionato? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 26 del piano di ripresa): il titolare può cambiarla. È una prassi, non un obbligo di legge (R3). |
| D11 | Confezionate olio non ancora classificato? Basta una conferma, o va impedito? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 10 del piano di ripresa): il titolare può cambiarla. Oggi basta «Conferma e registra» (R6); il lotto non si vende finché l'olio della botte non è classificato (R18, R39), e solo allora ha l'etichetta completa ([UC-PRO-03](UC-PRO-03-etichette.md)). |
| D12 | Vi capita di svuotare in una botte con olio extra vergine o vergine le confezioni di un lotto diventato lampante? Il sistema deve chiedere una conferma e ricordare che la categoria della botte va rivista? | Titolare | Decisa dall'integratore il 31/12/2026: sì, lo svuotamento di un lotto lampante in una botte con olio di un'altra categoria chiede una conferma, con l'avviso di omogeneizzare la botte; il titolare può cambiarla. Corretto in 231fe52c (R42). |
| D13 | Il programma ora fa così (R36): rotture e omaggi del prodotto confezionato li registra chi può rettificare, all'inizio l'amministrazione, mentre l'ufficio registra punto vendita, svuotamento e reso. Va bene? | Titolare | È una scelta provvisoria (scelta 91 del piano di ripresa): la conferma il titolare. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/finished_goods.py` (`record_production`, `record_movement` con `require_classified` (righe 184-196) per ogni uscita di `EXIT_TO_OTHERS_KINDS` = `wholesale`, `gift`, `shop_transfer`, `retail_sale` (riga 28; chiamata alle righe 285-286, con la categoria letta dopo il lock del lotto; 15fc5ff: 409 `category_unclassified_sale` per il `pending`; 9cf4f37c: 409 `category_lampante_sale` per il `lampante`; 85cd8eb1: anche il `shop_transfer`, non configurabile; il nome è di a12780c5, prima `RETURNABLE_KINDS`; `_returnable` lo usa per i resi, così un reso di un vecchio `shop_transfer` passa, R41), `record`, `available`, `_returnable`, `reverse_movement`, `reverse_for_source`, `on_run_reversed`, `on_sale_voided`, `lot_origin_keys`); lotto del frantoio `services/bottling.record_mill_run` → `_record_lot`; labelling `bottling.record_labelling`; vendita `services/delivery_notes.issue_product_sale`; rimessa in vendita `services/retail.restock` (`retail_void_roles`), prenotazioni del banco `retail.reserved_units`.
- Viste: `apps/backend/oilmill/views/labels.py` (`finished-goods/lots/`, `finished-goods/stock/`, `finished-goods/movements/`, `finished-goods/movements/{id}/reverse/` con `policy_roles("stock_adjustment_roles")`, `finished-goods/sales/`); `views/retail.py` (`retail/quarantine/`, `retail/restock/`).
- Modello: `FinishedGoodsMovement` (`models.py`, tipi `production`, `wholesale`, `gift`, `shop_transfer`, `retail_sale`, `return`, `emptying`, `breakage`, `reversal`, `restock`; immutabile).
- Codici: `category_unclassified_sale {run_id, lot_code, category, kind}`, `category_lampante_sale {run_id, lot_code, category, kind}` (`kind` solo da `record_movement`; testi «… non si vende, non si regala e non va al punto vendita.» da 85cd8eb1; tradotto in `labels.errors`, `retail.errors` e `bottling.errors` da 6840129a), `origin_required {default_origin_code}`, `lot_not_of_mill`, `lot_reversed`, `format_not_in_lot`, `lot_stock_negative {available_units}`, `return_exceeds_out {returnable_units}`, `lot_unlabelled`, `tank_required`, `reason_required` (`stock.clean_reason`, 10-200), `invalid_date` (data malformata o prima del lotto), `date_in_future` (movimento o DDT del reso nel futuro, da 6e8c1216), `invalid_customer`, `use_source_action {action}`, `already_reversed`, `not_reversible`, `lot_has_movements`, `stock_negative`, `tank_mixed_origin`.
- SIAN: `sian_hooks.on_finished_goods_movement` (`fg_movement:<id>`; la rottura `needs_code`, F-ICQRF-3), la vendita con la chiave del DDT, il banco con l'S0 di WH-R.
- UI: `apps/web-ui/src/features/labels/StockTab.jsx` (`MillLotFlyout` con `labelled: true` fisso; legge `/admin-policy/bottling/` per le origini e invia `origin_code` per una botte non certificata, righe 133-154, e2b52efa, bc33fccd, 89d4130f; il 400 `origin_required` sotto il campo, o nell'errore del modulo senza il campo, e dopo quel rifiuto l'origine scelta si invia sempre (`originAsked`, `StockTab.jsx:48`, `:97`, 761acfa0); `MovementFlyout` senza `kg` né `category_end`; `Movements` mostra l'errore di lettura dei movimenti). Etichettatura, cartello e storno del lotto anche dalla riga del lotto (a32d5c13: azioni `fg-lot-sign`, `fg-lot-labelled` con `LabelledModal`, `fg-lot-reverse` con `stock.adjust`; flag `sign_available`, `labellable`, `reversible` di `views/bottling.run_payload`, righe 195-198), oltre che in `features/bottling/OrderFlyout.jsx` per le richieste dei clienti; titolo «(L2)» per un lotto del frantoio (88bf4ea3). La vendita con DDT mostra gli avvisi del DDT (512b10a0). Lotto in attesa (26b8a2b7): `labelsModel.unclassified` (categoria vuota o `pending`, `labelsModel.js:32`), badge `fg-lot-unclassified` (`StockTab.jsx:620`); `MovementFlyout` senza `CLASSIFIED_ONLY_KINDS` (`gift`, `shop_transfer`, `sale`; 85cd8eb1, prima `SALE_KINDS` senza `shop_transfer`) per `labelsModel.notForSale` (`pending` o `lampante`, `labelsModel.js:33`, `StockTab.jsx:270`, 761acfa0); le opzioni del tipo hanno `data-test-subj` `fg-movement-kind-<kind>`. Riclassificazione: `bottling.reclassify_pending_lots` (vedi UC-PRO-01).
- Test: `apps/backend/oilmill/tests/test_finished_goods.py` (E-09, E-10, uscite, resi, storni, concorrenza; `test_a_lot_in_attesa_or_lampante_never_goes_to_the_mills_shop`, `test_a_lot_in_attesa_or_lampante_is_still_emptied_broken_and_takes_its_shop_returns_back`, `test_the_reversal_of_an_old_shop_transfer_of_a_lot_in_attesa_is_never_blocked_by_its_category`, `test_a_shop_transfer_reads_the_lots_category_under_the_lots_lock`); `test_sian_reclassified_lots.py` (xfail stretto della riclassificazione dei lotti con la botte, parere §3.1); E2E `tests/e2e/products.spec.js` (WH-E-3).
- Specifiche: `docs/specs/confezionato-lampante-e-attesa.md` §2 (uscite di un lotto lampante o «in attesa», §2.2 blocco e non avviso); `docs/specs/parere-ondata-h.md` §4.2 punto 8; `docs/specs/revisione-dominio-ondata-h.md` (A-1, M-2, M-5). Domande esterne: codice SIAN della rottura (F-ICQRF-3), rimessa in vendita dei resi (Q-H-ICQRF-7), S1-S3 (Q-H-ICQRF-11), X in botte biologica o DOP (Q-H-ICQRF-13). Scelte provvisorie 7, 10, 22, 26 in `docs/piano-ripresa.md` §4.
- Da 86a19553 (#110) il modulo dei movimenti mostra tutti gli avvisi di un 409 (`stock.warnings.<code>` o il testo del server) e rimanda l'unione dei codici chiesti; un cambio di botte, di tipo o di categoria li azzera. La conferma dell'olio misto dice che la botte perde lo stato bio o DOP/IGP, come `stock.py`. Da 231fe52c (#112) lo svuotamento del lampante (R42).
- Da c26e6ba8 (#128) la riga del lotto offre «Registra movimento» e «Storico» (`labels.stock.move`, `history`); dopo il 409 l'avviso viene portato in vista e prende il focus, e il pulsante di conferma resta disattivato per 600 ms e finché il modulo non è valido (R43; `labels.stock.to_confirm`, `mix_confirm`). Lo storico e i formati offrono «Riprova».
- Da 3215ee6c (#168) `finished_goods.ADJUSTMENT_KINDS = (gift, breakage)`: `MovementsView.get_permissions` aggiunge `policy_roles("stock_adjustment_roles")` su quelle scritture (403 fuori dalla politica), e `MovementFlyout` non le offre senza `can(user, 'stock.adjust')` (R36). Da 4c8d4c74 (#165) nessun avviso che il server chiede di confermare si conferma senza averlo visto, in ogni modulo.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16, R17 | Un L1 del frantoio non esce senza TL2 (`lot_unlabelled`), ma la UI offre `record_labelling`, `sign_pdf` e `reverse_run` solo nell'OrderFlyout delle richieste: per un lotto del frantoio non ci sono, quindi le sue confezioni non escono più verso terzi (DDT di vendita, banco, omaggio, punto vendita: `RETURNABLE_KINDS` in `services/finished_goods.py`); restano solo rottura e svuotamento in botte. L'API `/bottling/runs/{id}/labelled/` accetterebbe anche un lotto del frantoio (`record_labelling` lo gestisce senza richiesta): manca solo la pagina. **Risolta in a32d5c13 il 29/12/2026**: R17, da confermare con D2. | Aggiungere al «Magazzino» etichettatura, cartello e storno del lotto; D2. |
| X2 | R18 | `retail._check_lot` rifiuta il `pending` (M-5, scelta 22), mentre `issue_product_sale` e `record_movement` (omaggio, punto vendita) non controllano la categoria: l'olio «in attesa» esce come S1-S3, S6 o S9. Nessuna funzione aggiorna poi la categoria del lotto. **Risolta in 15fc5ff il 29/12/2026** (interfaccia 26b8a2b7; la categoria si aggiorna con 38d0e73): R18, R39, da confermare con D3. Il punto vendita aziendale (S9, `shop_transfer`) resta ammesso, come il reso, la rottura e lo svuotamento. Scarto: si blocca solo il `pending`; un lotto diventato lampante con la classificazione esce come omaggio e con DDT (`services/finished_goods.py:185-190`). **Risolta in 9cf4f37c il 29/12/2026** anche la parte lampante: vendita, omaggio e banco lo rifiutano (R40, scelta provvisoria con D3); il punto vendita aziendale resta ammesso. Vedi X7 per la pagina. | Rifiutare il `pending` anche nelle uscite verso terzi; D3. |
| X3 | R4 | `bottling_default_labelled` vale per il confezionamento dei clienti (RunFlyout), ma il `MillLotFlyout` manda sempre `labelled: true`. | Leggere la regola anche nel lotto del frantoio; D1. |
| X4 | R24, R27 | `available()` esclude la quarantena: un reso difettoso non va né in rottura né in svuotamento, se prima non lo si rimette in vendita (`retail.restock`, ADMINS, dalla pagina «Banco»). | Permettere rottura e svuotamento dalla quarantena; D4. |
| X5 | R20 | Il servizio accetta `kg` e `category_end` dello svuotamento (X, guida §8.11.6), ma il modulo non li mostra: valgono sempre la densità e la categoria del lotto. | Mostrare kg e categoria finale; D7. |
| X6 | R12 | Il servizio accetta `occurred_at` (mai futuro, mai prima del lotto, un giorno passato alle 23:59), `performed_at` del lotto con il motivo oltre il termine SIAN e `issued_on` del DDT, ma `MillLotFlyout`, `MovementFlyout` e la vendita non li mandano: tutto è datato ora. | Aggiungere la data, come nel RunFlyout dei clienti; D9. |
| X7 | R40 | La pagina non conosce il lampante: `labelsModel.unclassified` guarda solo `pending` (`apps/web-ui/src/features/labels/labelsModel.js:30`), quindi per un lotto lampante il `MovementFlyout` offre «Omaggio» e «Vendita con DDT» (`StockTab.jsx:264`) che il server rifiuta con `category_lampante_sale`, e quel codice non ha traduzione in `labels.errors` né in `retail.errors` (in inglese si legge il testo italiano del server). Nato con 9cf4f37c. **Risolta in 761acfa0 e 6840129a il 30/12/2026**: `labelsModel.notForSale` toglie «Omaggio» e «Vendita con DDT» anche per il lampante (`StockTab.jsx:270`; R40, V8) e `category_lampante_sale` ha la sua traduzione in `labels.errors`, `retail.errors` e `bottling.errors`, in it ed en. | Togliere `SALE_KINDS` anche per il lampante e tradurre `category_lampante_sale` in it ed en. |
| X8 | R18, R40 | Decisione del 30/12/2026 (D3): un lotto lampante o «in attesa» non esce verso il punto vendita aziendale. Oggi `finished_goods.record_movement` chiama `require_classified` (`services/finished_goods.py:185-196`) solo per `SALE_KINDS` (:29, :286-287), che non contiene `KIND_SHOP_TRANSFER` (S9): il lotto esce verso il punto vendita aziendale. **Risolta in 85cd8eb1 il 31/12/2026** (R18, R40, R41; V7, V8): `record_movement` chiama `require_classified` per ogni uscita di `EXIT_TO_OTHERS_KINDS`, compreso `shop_transfer` (`services/finished_goods.py:285-286`, 409 con `kind` tra gli extra), e il `MovementFlyout` toglie «Punto vendita aziendale» con `labelsModel.CLASSIFIED_ONLY_KINDS`; test per «in attesa» e per lampante in `test_finished_goods.py`. Il blocco non è configurabile: per il parere `docs/specs/confezionato-lampante-e-attesa.md` §2.2 è un obbligo. | Chiedere un lotto classificato e non lampante anche per S9 (`require_classified`), con un test per «in attesa» e uno per lampante, e non offrire più «Punto vendita aziendale» per questi lotti nel modulo dei movimenti; poi riscrivere UC-PRO-04 R18 e R40 e UC-SIA-03 R28. Correzione in corso, con un parere di esperto-frantoio sulla base normativa. |
| X9 | R20, D12 | Trovata nell'aggiornamento del 31/12/2026. Il parere `docs/specs/confezionato-lampante-e-attesa.md` §2.4 (CA-1.8, proposta per il titolare) chiede una conferma `emptying_category_mismatch {tank_id, tank_categories}` per lo svuotamento di un lotto lampante in una botte con olio di un'altra categoria, e poi l'avviso `tank_reclassification_needed` (la botte va omogeneizzata con un O1, guida p. 70). `record_movement` (`services/finished_goods.py:308-311`) prende `category_end` dal lotto e non guarda la categoria della botte: nessun codice del parere esiste. **Decisa il 31/12/2026** (D12): la conferma `emptying_category_mismatch` con l'avviso di omogeneizzare la botte; correzione in corso. **Risolta in 231fe52c il 01/01/2027** (R42): `_lampante_mix` (`services/finished_goods.py:269-282`) risponde 409 `confirmation_required` con `emptying_category_mismatch {tank_id, tank_categories}` e, confermato, avvisa `tank_reclassification_needed`; nessuna conferma per una botte vuota o di solo lampante. | Aggiungere la conferma e l'avviso del parere, se D12 lo conferma. |

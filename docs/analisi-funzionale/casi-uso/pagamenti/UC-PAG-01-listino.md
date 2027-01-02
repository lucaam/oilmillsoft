---
id: UC-PAG-01
titolo: Gestire il listino
area: Prezzi, addebiti e pagamenti
attori: [Titolare, Amministrazione, Ufficio]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 8
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PAG-01 · Gestire il listino

## In breve
Il listino raccoglie i prezzi del frantoio: la molitura, i servizi (lavaggio, defogliazione, stoccaggio, contenitori, altro), i sottoprodotti e il prodotto finito, ciascuno con un prezzo per i soci e uno per i non soci. Ogni listino ha una data di inizio e vale fino all'inizio del listino successivo.

Dal listino vengono il prezzo di molitura delle pesate, le righe degli addebiti della partita (vedi [UC-PAG-02](UC-PAG-02-addebiti-partita.md)) e i parametri della molenda usati alla consegna dell'olio.

## Chi lo fa e quando
- **Amministratori** (Amministrazione e Titolare): creano, duplicano e modificano i listini e le voci, di solito prima della campagna o quando cambiano i prezzi.
- **Ufficio**: vede il listino in sola lettura.
- Tablet della molitura, mulettista e utenti in sola lettura non vedono i prezzi.

## Prima di iniziare
- Decidere se i prezzi si scrivono IVA inclusa o IVA esclusa (vedi le impostazioni sotto).
- Per le voci dei sottoprodotti: gli articoli devono esistere nella pagina «Sottoprodotti» (vedi [UC-SOT-01](../sottoprodotti/UC-SOT-01-nocciolino.md)).
- Per le voci del prodotto finito: gli articoli delle confezioni devono esistere nella scheda «Articoli».
- Serve la rete: il listino non si modifica senza collegamento.

## Come si svolge
1. L'amministratore apre «Listino» e sceglie un listino dall'elenco. Quello valido oggi ha il segno «In vigore».
2. Crea un listino con «Nuovo listino» (nome, «Valido dal», note), oppure copia quello scelto con «Duplica».
3. Aggiunge le voci con «Nuova voce»: «Tipo», «Codice», «Nome», «Unità», «Prezzo socio», «Prezzo non socio», «Aliquota IVA», «Attiva», «Posizione».
4. Per la voce di molitura indica, se serve, «Quantità minima» e «Importo minimo».
5. Per un servizio da applicare a tutte le partite accende «Automatica su ogni partita».
6. Nel riquadro «Molenda» sceglie come si paga la molitura in olio e preme «Salva molenda».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Non esiste nessun listino | Il prezzo di molitura viene da «Impostazioni» › «Prezzi», al kg e senza minimo. La pagina dice «Nessun listino». |
| V2 | Il listino è già usato da addebiti chiusi | La pagina mostra «Listino in uso: duplicalo»: molitura e servizi non si cambiano, e per cambiarli si duplica il listino con una nuova data. Le voci dei sottoprodotti e del prodotto finito si aggiungono, si cambiano e si eliminano ancora. |
| V3 | Listino con data di inizio futura | Si prepara prima; entra in vigore da solo quel giorno. |
| V4 | Prezzo del nocciolino o di un altro sottoprodotto | Si usa il tipo «Sottoprodotto», si sceglie l'articolo, il prezzo è a sacco. La vendita è in [UC-SOT-01](../sottoprodotti/UC-SOT-01-nocciolino.md). |
| V5 | Prezzo di una confezione di olio (prodotto finito) | Si usa il tipo «Prodotto finito», si sceglie l'«Articolo del prodotto finito», il prezzo è a confezione. La vendita al banco usa questo prezzo ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | In un certo giorno vale il listino con la data «Valido dal» più recente che non sia successiva a quel giorno. | Calcolo |
| R2 | Due listini non possono iniziare lo stesso giorno: «Esiste già un listino con questa data di inizio.» | Blocco |
| R3 | Un listino con data futura entra in vigore da solo quel giorno; fino ad allora vale il precedente. | Automatico |
| R4 | Il prezzo di molitura di una pesata viene dal listino in vigore nel giorno della pesata. | Calcolo |
| R5 | Le altre righe di una partita (minimo, servizi, righe a mano) usano il listino in vigore nel giorno della sua prima pesata; per una partita senza pesate, il giorno in cui è stata creata. | Calcolo |
| R6 | Un listino ha al massimo una voce di molitura attiva: «Il listino ha già una voce di molitura attiva.» | Blocco |
| R7 | La molitura si prezza al kg o al quintale. Un prezzo al quintale si divide per 100 e si tiene a 4 decimali: 13,50 €/q.le diventa 0,1350 €/kg. | Calcolo |
| R8 | La voce di molitura non può essere «Automatica»: si applica sempre. I servizi automatici sono solo al kg, al quintale o forfettari. | Blocco |
| R9 | Il prezzo da socio vale per i clienti segnati come soci in anagrafica, quello da non socio per tutti gli altri. | Calcolo |
| R10 | Senza listino, oppure con un listino che non ha una voce di molitura attiva, il prezzo di molitura è quello di «Impostazioni» › «Prezzi» («Prezzo socio», «Prezzo non socio»), che all'inizio è 0,00 €/kg. | Calcolo · configurabile |
| R11 | I prezzi e i minimi non possono essere negativi («Il valore non può essere negativo.»). I prezzi hanno al massimo 4 decimali, la «Quantità minima» 3 e l'«Importo minimo» 2. | Blocco |
| R12 | Il codice di una voce è unico nel listino: «Codice già presente nel listino.» | Blocco |
| R13 | All'inizio i prezzi del listino sono IVA inclusa: sono gli importi che il cliente paga. Con «IVA esclusa», crediti, incassi e portale aggiungono l'IVA di ogni voce. | Calcolo · configurabile · scelta provvisoria |
| R14 | Una voce senza «Aliquota IVA» usa l'aliquota predefinita, oggi il 4 %. | Calcolo · scelta provvisoria |
| R15 | L'aliquota di una voce va da 0 a 100 %: «L'aliquota IVA va da 0 a 100.» | Blocco |
| R16 | Si può passare a «IVA esclusa» solo se esiste un'aliquota predefinita valida oggi. | Blocco |
| R17 | Cambiare tra IVA inclusa ed esclusa vale per le partite i cui addebiti si chiudono o cambiano dopo; le partite già chiuse restano come sono. | Automatico |
| R18 | Una voce «Sottoprodotto» deve indicare l'articolo e una propria aliquota IVA: quella predefinita, dell'olio, non vale. Senza aliquota: «Indica l'aliquota IVA della voce: per sottoprodotti e prodotti finiti non vale quella predefinita.» | Blocco · scelta provvisoria · cambiata il 29/12/2026 |
| R19 | Una voce «Sottoprodotto» si prezza a pezzo (sacco) e non può essere automatica. | Blocco |
| R20 | In un listino c'è al massimo una voce attiva per ciascun articolo di sottoprodotto: «Il listino ha già una voce attiva per questo articolo.» | Blocco |
| R21 | Sottoprodotti e prodotto finito non diventano mai righe degli addebiti di una partita: si vendono con la loro vendita. | Automatico |
| R22 | Un listino è «in uso» appena una partita chiude gli addebiti con le sue voci. Da allora le voci di molitura e dei servizi non si aggiungono, non si cambiano e non si eliminano, e la data non si sposta: «Il listino è usato da addebiti chiusi: duplicalo con una nuova data per cambiare i prezzi.» | Blocco |
| R23 | Su un listino in uso le voci dei sottoprodotti e del prodotto finito si aggiungono, si cambiano e si eliminano ancora: «Nuova voce» offre solo questi due tipi, e «Modifica» compare solo su queste voci. | Permesso · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R24 | Un listino con righe di addebito registrate (righe aggiunte a mano, oppure addebiti chiusi) non si elimina: «Il listino è usato da addebiti: non si può eliminare.» Un listino che prezza solo partite con addebiti aperti e senza righe a mano si elimina: le pesate tengono il loro prezzo, mentre minimo e servizi automatici passano al listino in vigore prima. Eliminando un listino si eliminano anche le sue voci. | Blocco |
| R25 | Una voce usata da righe di addebito non si elimina: «La voce è usata da addebiti aperti: eliminali prima, o disattiva la voce.» | Blocco |
| R26 | Cambiare il prezzo di molitura su un listino non ancora in uso non cambia le pesate già registrate: tengono il prezzo fissato quando sono state registrate. | Calcolo |
| R27 | Cambiare un servizio automatico o i minimi su un listino non ancora in uso cambia subito le righe automatiche delle partite con addebiti aperti. | Calcolo |
| R28 | Le righe aggiunte a mano a una partita tengono il prezzo che avevano quando sono state aggiunte, anche se poi il listino cambia. | Calcolo |
| R29 | «Duplica» copia tutte le voci (anche quelle non attive), le note e la molenda; propone lo stesso nome e la data di oggi. | Automatico |
| R30 | Dopo la creazione, nome, data e note di un listino non si cambiano dalla pagina. | Blocco |
| R31 | La molenda può essere «Non impostata», «Percentuale dell'olio» (da 0 a 100 %), «Importo convertito a un valore dell'olio» (in €/kg) oppure «Kg di olio per quintale di olive» (da 0 a 60 kg). | Calcolo · configurabile |
| R32 | Alla consegna la molenda usa i parametri del listino della partita in quel momento. | Calcolo |
| R33 | I parametri della molenda si cambiano anche su un listino in uso. | Permesso |
| R34 | Solo gli amministratori creano, duplicano, modificano ed eliminano listini e voci; l'ufficio legge «Solo gli amministratori modificano il listino.» | Permesso |
| R35 | Nel registro attività restano la creazione e l'eliminazione di un listino con tutte le sue voci, e ogni modifica di listino e voci con il prima e il dopo. | Registro |
| R36 | Un listino si elimina se nessuna riga salvata lo usa. Le partite aperte che lo usavano solo per le righe calcolate (minimo, servizi) passano in silenzio al listino rimasto in vigore in quel giorno, senza avviso. | Automatico |
| R37 | Una voce «Prodotto finito» deve indicare l'«Articolo del prodotto finito» («Scegli l'articolo del prodotto finito.») e una propria «Aliquota IVA»: quella predefinita non vale. Senza aliquota il messaggio è lo stesso dei sottoprodotti (R18). | Blocco · cambiata il 29/12/2026 |
| R38 | Una voce «Prodotto finito» si prezza a pezzo (confezione) e non può essere automatica. | Blocco · cambiata il 29/12/2026 |
| R39 | In un listino c'è al massimo una voce attiva per ciascun articolo del prodotto finito: «L'articolo ha già un prezzo attivo in questo listino.» | Blocco · cambiata il 29/12/2026 |

## Esempio
Listino «Campagna 2026/27», valido dal 01/10/2026, prezzi IVA inclusa.

| Codice | Tipo | Unità | Socio | Non socio | Altro |
|---|---|---|---|---|---|
| MOL | Molitura | al quintale | 13,50 €/q.le | 15,00 €/q.le | minimo 2 q.li |
| LAV | Lavaggio | al quintale | 1,00 €/q.le | 1,00 €/q.le | automatica |
| LAT5 | Contenitore | al pezzo | 4,00 € | 4,00 € | latta da 5 L |

- Una pesata di un socio del 15/10/2026 prende 0,1350 €/kg; quella di un non socio 0,1500 €/kg.
- IVA inclusa al 4 %: in 15,00 € l'IVA è 15,00 × 4 ÷ 104 = 0,58 €.
- Con «IVA esclusa» gli stessi 15,00 € diventano 15,00 + 0,60 = 15,60 € da pagare.

## Che cosa resta registrato
- Ogni listino con le sue voci, chi l'ha creato e quando.
- Nel «Registro attività»: creazione, modifica ed eliminazione di listini e voci, con i valori prima e dopo.
- Gli addebiti chiusi conservano una copia di descrizione e prezzo di ogni riga: un listino eliminato o cambiato dopo non li tocca.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Prezzi del listino» (Regole amministrative › Crediti e incassi › IVA del listino) | IVA inclusa | R13, R16, R17 |
| «Aliquota IVA predefinita» (Regole amministrative › Conformità › Soglie di legge) | 4 % | R14 |
| «Prezzo socio» e «Prezzo non socio» (Impostazioni › Prezzi) | 0,00 €/kg | R10 |
| Riquadro «Molenda» (Listino) | Non impostata | R31, R32 |

## Casi d'uso collegati
- [UC-CON-01 · Registrare la pesata](../conferimento/UC-CON-01-registrare-pesata.md): la pesata prende il prezzo dal listino.
- [UC-PAG-02 · Calcolare gli addebiti della partita](UC-PAG-02-addebiti-partita.md): le righe nascono dalle voci.
- [UC-OLI-02 · Pagare la molitura in olio](../olio/UC-OLI-02-molenda.md): usa i parametri della molenda.
- [UC-SOT-01 · Produrre e vendere il nocciolino](../sottoprodotti/UC-SOT-01-nocciolino.md) e [UC-PRO-05 · Vendere al banco](../prodotto/UC-PRO-05-vendita-banco.md): usano i prezzi di sottoprodotti e prodotto finito.
- [UC-PAG-07 · Controllare i ricavi del giorno](UC-PAG-07-ricavi-giorno.md): mostra gli importi calcolati con il listino.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | I prezzi che comunicate ai clienti sono IVA inclusa o IVA esclusa? | Titolare | Abbiamo scelto IVA inclusa per non cambiare gli importi di oggi (R13). In pausa con il commercialista (piano di ripresa §8.1, n. 44). |
| D2 | Latte, stoccaggio e altri servizi li fate pagare con la stessa aliquota della molitura? Quali voci hanno un'aliquota diversa? | Titolare, Amministrazione | Oggi ogni voce senza aliquota prende il 4 % (R14). In pausa con il commercialista (piano di ripresa §8.1, n. 44). |
| D3 | Se manca il prezzo di molitura (nessun listino, o listino senza molitura), il sistema deve impedire di registrare le pesate invece di usare 0,00 €? | Titolare | Oggi le pesate prendono il prezzo delle Impostazioni, che all'inizio è zero, senza avvisare (R10). |
| D4 | Il programma ora fa così: a campagna iniziata, su un listino già in uso, si aggiungono e si cambiano i prezzi di nocciolino e confezioni, mentre molitura e servizi restano fermi (R23). Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 28 del piano di ripresa): il titolare può cambiarla. Prima la pagina bloccava anche questi prezzi. |
| D5 | Se correggete il prezzo di molitura a campagna iniziata, deve valere anche per le pesate già fatte delle partite ancora aperte? | Titolare | Oggi no (R26), mentre minimi e servizi cambiano subito (R27): nella stessa partita possono convivere due prezzi. |
| D6 | Cambiare la molenda su un listino in uso deve valere anche per le consegne ancora da fare delle partite di quel listino? | Titolare | Oggi sì (R32, R33). |
| D7 | Il prezzo da socio vale anche se la cooperativa non è attiva nel gestionale? Chi è «socio» per voi? | Titolare | Oggi basta il segno «socio» in anagrafica (R9). |
| D8 | Applicate un minimo di molitura? In quintali, in euro o entrambi? | Titolare | Il sistema li gestisce entrambi, con la regola dell'integrazione più alta ([UC-PAG-02](UC-PAG-02-addebiti-partita.md)). |
| D9 | Se eliminate un listino, le partite ancora aperte devono passare al listino precedente, o volete un avviso prima? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 28 del piano di ripresa): il titolare può cambiarla. Oggi passano al listino precedente senza avviso (R36). |
| D10 | Confermate che ogni voce di sottoprodotto (per esempio il nocciolino) deve avere la sua aliquota IVA, senza un valore predefinito (R18)? | Titolare, Amministrazione | È la scelta provvisoria 9, in attesa del commercialista. In pausa con il commercialista (piano di ripresa §8.1, n. 45). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/pricing.py` (`applicable_price_list`, `milling_item`, `item_price`, `price_per_kg`, `default_milling_price`, `_config_price`, `check_by_product_item`, `check_product_article_item`, `price_list_in_use`, `frozen_for`, `OUTSIDE_CHARGES_KINDS`, `price_list_referenced`, `VatContext`, `vat_of`).
- Viste: `apps/backend/oilmill/views/pricing.py` (`PriceListsView` con `copy_from`, `CurrentPriceListView`, `PriceListDetailView` PATCH/DELETE, `PriceListItemsView`, `PriceListItemDetailView`; errori, tutti 409: `valid_from_taken` e `milling_exists` (da 400 in 40d71018), `code_taken` (da 400 in 6e8c1216), `price_list_in_use`, `item_in_use`; `MAX_KG_PER_QUINTAL = 60`). Il PATCH che sposta la data salva in un `transaction.atomic()` e trasforma l'IntegrityError dell'indice unico in 409 `valid_from_taken`: due listini spostati insieme allo stesso giorno danno 200 e 409, mai 500 (b5680022). Permessi `roles_required(*ADMINS, read=STAFF)`.
- Modelli: `PriceList` (`molenda_mode` percent/value/quintal), `PriceListItem` (vincoli `uq_price_list_item_code`, `uq_price_list_active_milling`), `AppConfiguration.member_price_per_kg`/`non_member_price_per_kg` (default 0, 2 decimali).
- IVA: `AdminPolicy.price_list_vat_mode` (default `included`, sezione `credits`, validazione in `views/credits._validate_policy`); soglia `DEFAULT_VAT_RATE` 4 % dal 1973 (`migrations/0077_fiscal_review_seed_vat_rate.py`). Scelte provvisorie 1, 9 e 28 di `docs/piano-ripresa.md` §4; l'aliquota è una domanda per il commercialista (piano-ripresa §7).
- Molenda alla consegna: `services/molenda.py` legge i parametri dal listino di `pricing.summary(ticket)["price_list"]`.
- UI: `apps/web-ui/src/pages/PriceListPage.jsx` (`ITEM_KINDS` con `finished_product` e l'articolo da `loadArticles`, 9f94894; `OUTSIDE_CHARGES` e `itemEditable`: su un listino `in_use` «Nuova voce» offre solo sottoprodotto e prodotto finito e «Modifica» solo su quelle voci, cc9af54; `ListFormModal` solo nuovo/duplica, `MolendaPanel` scrivibile anche in uso; testo `price_list.page.vat_mode_help`); `features/pricing/pricingFormat.js`; capability `price_list.write` (ADMINS). Regole del prodotto finito: `pricing._check_article_item` (codici `product_article_*` in `price_list.by_product_errors`, 400; il doppione attivo `by_product_item_exists` / `product_article_item_exists` è 409 da 40d71018; `vat_rate_required` è comune ai due tipi e il suo testo li nomina entrambi, 2feecde9). I testi italiani dicono «predefinita», mai «default» (e7979156, con un test sulle traduzioni).
- Test: `apps/backend/oilmill/tests/test_pricing.py`, `test_charges.py`; E2E `tests/e2e/price-list.spec.js`, `weighings-price.spec.js`.
- Specifica: `docs/specs/fase-2-funzioni-competitor.md` F3; `docs/specs/parere-ondata-h.md` §5.2 (H0-10); parere del 2/1/2027 sulla modalità IVA in `docs/specs/limiti-novembre-pareri.md` §1 (X7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R23 | Il server accetta voci di sottoprodotti e prodotto finito su un listino in uso (`frozen_for`, scelta 28), ma la pagina blocca tutte le voci (`PriceListPage.jsx`, `editable`). Già nota in piano-ripresa §5. **Risolta in cc9af54 il 29/12/2026.** Da confermare con D4. | Rendere modificabili in UI le voci di quei due tipi anche con il listino in uso; da confermare con D4. |
| X2 | V5, R21 | La pagina non offre il tipo «Prodotto finito» né il campo dell'articolo (`ITEM_KINDS`), mentre la scheda «Articoli» dice che i prezzi delle confezioni si impostano nel listino. Una voce creata da altre vie mostrerebbe il tipo senza traduzione. **Risolta in 9f94894 il 29/12/2026** (V5, R37-R39). | Aggiungere il tipo `finished_product` con la scelta dell'articolo e le sue regole (`check_product_article_item`). |
| X3 | R26, R27 | Cambiando il prezzo di molitura di un listino non in uso, le pesate tengono il vecchio prezzo ma l'integrazione al minimo usa subito il nuovo (`_automatic_lines` usa `price_per_kg(mill, customer)`). | Decidere con D5: riprezzare le pesate delle partite aperte, oppure calcolare il minimo con il prezzo delle pesate. |
| X4 | R10 | Un listino senza voce di molitura attiva fa prendere alle pesate il prezzo delle Impostazioni (0,00 di default) senza alcun avviso. | Avviso nella pagina «Listino» e nella validazione delle pesate a prezzo zero; da decidere con D3. |
| X5 | R30 | Il server permette di cambiare nome, data e note di un listino non in uso (PATCH), la pagina no. | Aggiungere la modifica in UI, oppure togliere il PATCH di questi campi. |
| X6 | R13 | Il testo della pagina dice che la modalità IVA «si cambia in Regole amministrative > Crediti», ma la scheda si chiama «Crediti e incassi» (`price_list.page.vat_default_text`). **Risolta in ef9ee42 il 29/12/2026** (`price_list.page.vat_mode_help`: «… le Regole amministrative, scheda Crediti e incassi.»). | Correggere il testo. |
| X7 | R13, R17 | Trovata nell'aggiornamento del 02/01/2027 (limite di novembre, piano-ripresa §6). La modalità IVA è una sola per tutto il frantoio (`AdminPolicy.price_list_vat_mode`) e `VatContext` la rilegge a ogni calcolo, ma cambiarla non ricalcola i crediti provvisori: il credito nato al ritiro (`credits.on_collected`) segue solo un cambio degli addebiti (`on_amount_changed`), e il PATCH della politica non lo tocca. Per una partita ritirata con addebiti aperti riepilogo, portale e bozza della fattura mostrano subito il lordo nuovo e il credito quello vecchio; al primo cambio degli addebiti, o alla chiusura, il credito salta alla modalità nuova, e con una riapertura capita anche a una partita già chiusa. Una partita servita a 15,00 € IVA inclusa finisce così per costarne 15,60, o viceversa. **Difetto noto, parere del 2/1, §1**: difetto reale di coerenza, perché credito e documento non coincidono e il prezzo pattuito cambia dopo il servizio; priorità MEDIA. | La modalità IVA per versione del listino (`PriceList.vat_mode`, il parere §1, R1.1-R1.6): le partite seguono il listino del giorno del servizio e un cambio si fa con un listino nuovo. In ripiego, rifiutare il cambio della politica finché ci sono partite non consegnate con addebiti aperti. Il parere sconsiglia di ricalcolare i crediti. |

Nota della verifica del 28/12/2026: R36 viene da `PriceListDetailView.delete` (`views/pricing.py:247-260` al 31/12/2026) (`price_list_referenced` guarda solo le righe salvate) e dal calcolo delle righe automatiche con `applicable_price_list(day)`.

Nota del 30/12/2026: dal commit 474db228 anche i messaggi del server per `vat_rate_required` (`services/pricing.py:235`, `:243`) dicono «predefinita».

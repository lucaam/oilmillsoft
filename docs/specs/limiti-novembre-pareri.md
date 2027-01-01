# Pareri sui limiti noti di novembre (piano-ripresa §6)

> Salvato dall'integratore il 2/1/2027. L'agente ha letto il checkout del titolare a `b8f49f6a` (31/12/2026), non `origin/main`: i numeri di riga possono essere spostati di qualche riga rispetto a `main`. Prima di implementare un punto, il pacchetto ricontrolla le righe citate e scrive un test di caratterizzazione dove il parere lo chiede.

Parere di `esperto-frantoio` del 2/1/2027 per la prossima ondata.

- **Codice letto**: `main` a `b8f49f6a`. Le righe citate sono di quel commit e i percorsi sono relativi alla radice del repository.
- **Decisioni del titolare (§4.1)**: le rispetto tutte. Ogni registrazione SIAN resta una bozza che un amministratore rivede e conferma. Nessun invio ufficiale al SIAN, allo SdI o al registratore telematico: sono in pausa.
- **Scelte provvisorie (§4.2)**: dove un parere ne tocca una lo dico. Non sono decisioni del titolare.
- **TU IVA**: dal 1/1/2027, cioè da ieri, vale il D.Lgs. 10/2026.
  - Gli articoli del DPR 633/72 citati qui sono nel testo vigente fino al 31/12/2026.
  - Corrispondenze già riscontrate nel repository: art. 6 → TU art. 24, art. 21 → TU art. 72, art. 34 → TU art. 133 (c. 6 → c. 5).
  - Per gli artt. 13 e 26 il numero nel TU è **(da verificare)** nella tabella dei riferimenti (domanda 54).

## Fonti consultate il 2/1/2027

| Fonte | Parti lette | Stato |
|---|---|---|
| DM 23/12/2013 (GU n. 32 dell'8/2/2014), copia su tuttocamere.it: https://www.tuttocamere.it/files/agricol/2013_12_23.pdf | art. 5 cc. 1 e 4, art. 13 | testo originario, in vigore dal 1/1/2014. Le modifiche successive non le ho riscontrate |
| Guida SIAN v6 del 02/11/2015 (S-AGE-ABAA-C3-11001): https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a | pp. 67-71, 76-83, 104-110 | letta |
| DPR 633/72 art. 13 c. 1, Normattiva (vig. 31/12/2026) | base imponibile «secondo le condizioni contrattuali» | letto |
| DPR 633/72 art. 26 cc. 1-3, Normattiva (testo dal 31/3/2023) | note di variazione | letto |
| DPR 633/72 art. 34 cc. 1, 6, 7, 11, Normattiva (testo dal 12/8/2018 al 31/12/2026) | c. 7: effettuazione «all'atto del versamento del prezzo» e fattura emessa dalla cooperativa per conto del socio | letto |
| DPR 633/72 art. 6 c. 1, Normattiva | non contiene la regola delle cooperative: la regola è nell'art. 34 c. 7 | letto |
| Circ. AdE 14/E/2019 | — | **non raggiunta** (404): la domanda 47 resta aperta |
| D.Lgs. 206/2005 art. 22 c. 4 lett. c) (prezzo comprensivo delle imposte) | — | **non riletto** in questa sessione |
| Reg. UE 2022/2104 art. 10 | — | come lo cita la revisione di dominio dell'ondata H (26/11/2026), non riletto |

## Sintesi

| # | Limite | Verdetto | Priorità |
|---|---|---|---|
| 1 | Cambiare la modalità IVA non ricalcola i crediti provvisori | **Difetto reale di coerenza**: credito e documento non coincidono, e il prezzo pattuito cambia dopo il servizio | MEDIA |
| 2 | SIAN: un'uscita e una classificazione dello stesso giorno | **Difetto reale**: viola l'art. 5 c. 4 del DM 23/12/2013 (ordine cronologico). Nemmeno il consiglio di oggi dà un registro giusto | **ALTA** |
| 3 | Litri del TL2 | **Corretto** per il conto terzi. Caso limite sull'L2 dei lotti del frantoio; l'etichettatura parziale manca (limite d'uso) | BASSA |
| 4 | Data predefinita della bozza fissata alla creazione | **Limite d'uso** con rischio: la data corretta a mano può essere sbagliata | MEDIA |
| 5a | L'olio certificato travasato perde la certificazione | **Difetto reale** (guida pp. 104 e 107; M1 «senza cambio di origine»), se il frantoio certifica DOP/IGP | MEDIA (ALTA con DOP) |
| 5b | L'olio DOP dei clienti (T24) non è gestito | **Funzione mancante** (guida p. 80), condizionata | BASSA (MEDIA con DOP dei clienti in deposito) |
| 5c | C7 solo in kg | **Corretto**: la C7 è il reso di sfuso (guida p. 68) | nessun lavoro |
| 6a | Più versamenti parziali: un centesimo di differenza | **Limite contabile**. Ogni fattura è giusta, ma la somma degli imponibili non torna col valore deliberato (modalità netto) | BASSA |
| 6b | Aliquota del socio fissata al primo versamento | **Difetto reale** (art. 34 c. 7: ogni versamento è un'operazione effettuata) | MEDIA |
| 6c | Versamento non stornabile dopo la fattura per conto | **Funzione mancante** (art. 26; TD04 della serie AS) | MEDIA |
| 7a | Il ricalcolo «a freddo» riguarda solo la botte T0B | **Difetto reale**: a valle resta una dicitura senza requisito (Reg. 2022/2104 art. 10) | MEDIA (ALTA se la dicitura va in etichetta) |
| 7b | Un cambio di linea o di dichiarazione richiede «Ricalcola» | **Limite d'uso**. Il ricalcolo automatico è sicuro solo con lo storico delle dichiarazioni e la fotografia del sistema di estrazione | BASSA |
| 7c | Il confezionamento non memorizza il flag | **Superato**: `BottlingRun.cold_extraction` e `first_cold_pressing` (`models.py:4124-4127`, `bottling.py:994-1005`). Da togliere dal §6. Resta il declassamento a valle (7a) | — |

**Ordine consigliato**: 2; poi 7a e 5a (subito se il titolare usa «a freddo» o DOP); poi 6b e 6c, 1, 4; poi i BASSA.

---

## 1. Modalità IVA del listino

### Oggi
- La modalità è una sola per tutto il frantoio: `AdminPolicy.price_list_vat_mode` (`apps/backend/oilmill/models.py:1391-1395`).
  - `VatContext` la rilegge a ogni calcolo (`services/pricing.py:96-111`).
  - Il riepilogo la applica alle righe aperte (`pricing.py:504-512`, `apply_vat` `:128-148`).
- La chiusura degli addebiti congela l'IVA di ogni riga (`pricing.py:712-727`). La riapertura scongela le righe manuali, che tornano a seguire la politica (`:770-771`).
- Il credito provvisorio nasce al ritiro (`services/credits.py:408-413`) e segue solo un cambio degli addebiti (`:416-426`). Il PATCH della politica non lo tocca (`views/credits.py:882-902`).
- **Effetto su una partita ritirata con addebiti aperti**:
  - riepilogo, portale e bozza di fattura mostrano subito il lordo nuovo, il credito quello vecchio;
  - al primo cambio degli addebiti, o alla chiusura, il credito salta alla modalità nuova;
  - con una riapertura capita anche a una partita già chiusa;
  - quindi una partita servita a 15,00 € IVA inclusa finisce per costarne 15,60, o viceversa.

### Comportamento giusto
- **Regola**: la base imponibile è il corrispettivo dovuto «secondo le condizioni contrattuali» (DPR 633/72 art. 13 c. 1). Il contratto è il listino esposto il giorno del servizio, e dire se il prezzo comprende l'IVA fa parte del prezzo.
- Al consumatore il prezzo va indicato comprensivo delle imposte (D.Lgs. 206/2005 art. 22 c. 4 lett. c, **non riletto**).
- **Buona pratica**: la modalità appartiene alla versione del listino, come i prezzi. Un cambio si fa con un listino nuovo da una data, e non tocca le partite dei giorni prima.

### Verdetto e priorità
Difetto reale di coerenza tra credito, riepilogo e documento fiscale. Da solo non viola una norma fiscale. **MEDIA**: la modalità si cambierà probabilmente una volta, a campagna aperta, dopo la risposta del commercialista.

### Specifica
- **Modello**:
  - `PriceList.vat_mode`, `included` o `excluded`, con `db_default='included'`.
  - Una data migration separata copia su ogni listino esistente il valore attuale della politica. Il reverse toglie la colonna.
  - `AdminPolicy.price_list_vat_mode` resta, ma diventa «Modalità IVA dei nuovi listini».
- **R1.1**: le righe aperte di una partita seguono la modalità del listino della partita (`_ticket_price_list`). Una partita senza listino, col prezzo da `AppConfiguration`, segue la politica, come oggi.
- **R1.2**: dopo una riapertura le righe manuali tornano alla modalità del listino della partita, non alla politica.
- **R1.3**: la modalità di un listino già usato da una partita (addebiti, crediti, righe chiuse) non si cambia: 409 `price_list_in_use`, il codice che esiste già.
- **R1.4**: un listino `excluded` richiede `DEFAULT_VAT_RATE` in vigore alla sua `valid_from`. Altrimenti 400 con il campo `vat_mode`, la stessa regola di oggi per la politica.
- **R1.5**: anche le vendite di nocciolino e di prodotto finito seguono la modalità del listino della voce (oggi leggono la politica: `byproducts.py:447`, `:585`, `retail.py:218`). Le righe libere delle fatture seguono ancora la politica (UC-FIS-01 R27).
- **R1.6**: cambiare la politica non scrive nessun credito.
- **Interfaccia**: la modalità va nel modulo del listino, con il default dalla politica. Nelle Regole amministrative l'etichetta diventa «IVA dei nuovi listini».
- **Ripiego minimo**, se il listino per versione non entra nell'ondata: rifiutare il cambio della politica con 409 `vat_mode_open_partite {count}` finché esistono partite non consegnate con addebiti aperti. Ricalcolare i crediti è sconsigliato, perché cambia il prezzo pattuito.

### Criteri di accettazione
- **AC1.1**
  - Dato: il listino L1 dal 1/10/2026 «IVA inclusa» e la partita P del 5/11, ritirata, con addebiti aperti per 15,00 € e credito provvisorio di 15,00 €.
  - Quando: un ADMINS imposta la politica a «IVA esclusa», con il 4 % in vigore.
  - Allora: il riepilogo di P resta 15,00 € lordi con IVA 0,58 €, il credito resta 15,00 €, c'è `policy.changed` e nessun `credit.amount_changed`.
- **AC1.2**: poi si aggiunge a P una riga manuale di 2,00 € di L1. Il credito diventa 17,00 €, non 17,68 €.
- **AC1.3**: si chiudono e si riaprono gli addebiti di P. Il lordo resta 15,00 € in tutti e tre i momenti.
- **AC1.4**: un listino L2 dal 1/12 creato senza modalità prende «IVA esclusa». Una partita del 2/12 con 15,00 € di imponibile costa 15,60 €, con IVA 0,60 €.
- **AC1.5**: il PATCH della modalità di L1 dà 409 `price_list_in_use`. Lo stesso PATCH su un listino senza partite dà 200, con un evento di audit che ha prima e dopo.
- **AC1.6**: la migrazione su una base con partite aperte, chiuse e consegnate non cambia nessun importo di riepilogo, credito, portale, riconciliazione o bozza.
- **AC1.7**: una vendita di nocciolino con una voce di L2 aggiunge l'IVA, una con una voce di L1 la scorpora. Le righe già salvate non cambiano.

### Cosa non cambia
L'IVA congelata alla chiusura (UC-PAG-02 R17), il default «IVA inclusa» (scelta 1), `threshold_missing` e i crediti sempre lordi.

### Provvisorio
L'aliquota della molitura e la modalità da usare con i privati restano per il commercialista (domanda 44, scelta 1). La regola per versione del listino non dipende dalla sua risposta.

---

## 2. Registro SIAN: uscita e classificazione nello stesso giorno

### Oggi
- La categoria di uno scarico (T6, TL, S*, T12…) si deriva dalla giacenza del registro **nel giorno**: `ledger.derived_category` prende ogni riga con `operation_date <= giorno` (`services/sian/ledger.py:160-171`, `candidate_rows(until=…)` `:93-108`), chiamato da `sources._derived` (`sources.py:376-386`).
- La classificazione:
  - ha solo una data (`classified_on`);
  - il suo momento SIAN è la fine del giorno (`sources.py:1109-1110`, `time.max`);
  - i suoi kg sono la giacenza a fine giornata (`classifications.py:107` → `stock.balance(on=day)`, `stock.py:198-207`), quindi **dopo** le uscite del giorno;
  - registrata, ricalcola le bozze aperte della stessa botte e dello stesso proprietario (`classifications.py:55-64`).
- Dentro il giorno l'ordine è quello della conferma: `registration_seq` si assegna alla prima conferma (`register.py:231-234`) e ordina sia la simulazione (`ledger.py:58-60`) sia il file (`submissions.py:79`).
- **Esempio** (da confermare con un test di caratterizzazione):
  - T0B di 1.000 kg «in attesa» del cliente C nella botte B1; il 12/11 alle 10:00 una T6 di 400 kg; alle 17:00 la classificazione in extra vergine.
  - La T10 ha 600 kg e la T6 diventa extra vergine.
  - Se la T6 si conferma per prima, `category_consistent` fallisce (`not_in_stock`, `checks.py:287-290`).
  - Se si conferma per prima la T10, come si consiglia oggi, i controlli passano ma il registro finisce con 400 kg «in attesa» e 200 kg extra vergine. In realtà C ha 0 kg «in attesa» e 600 kg extra vergine.

### Comportamento giusto
- **Regola**: DM 23/12/2013 art. 5 c. 4: «Tutte le operazioni devono essere registrate in ordine cronologico, coerenti alle azioni effettivamente svolte».
- Una T6 di olio «in attesa» è ammessa per analogia con la guida p. 77 («può essere restituito non classificato, non essendo l'olio ancora posto in commercio») **(da verificare ICQRF)**.
- Serve quindi l'ordine del momento del fatto, non quello della conferma:
  - uno scarico avvenuto prima della classificazione esce «in attesa»;
  - uno avvenuto dopo esce nella nuova categoria;
  - la T10 classifica l'olio presente al suo momento.

### Verdetto e priorità
Difetto reale: il dato SIAN è sbagliato. **ALTA**, perché nelle settimane di punta la restituzione e l'arrivo dell'analisi nello stesso giorno sono comuni.

### Specifica
- **Modello**:
  - `OilClassification.classified_at`, DateTime null. La data migration lo mette a `classified_on` alle 23:59:59 Europe/Rome, cioè il comportamento di oggi.
  - `SianOperation.fact_at`, DateTime null: il momento del fatto (`spec["moment"]`). Lo scrive ogni sincronizzazione ed è escluso dai campi che fanno una revisione. Null vale fine del giorno.
- **R2.1** Ordine del registro per simulazione, controlli, categoria derivata e file: `(operation_date, fact_at [null = 23:59:59], registration_seq [null in fondo], id)`.
- **R2.2** La categoria di uno scarico è quella della giacenza appena prima del suo momento: nello stesso giorno contano solo le righe con `fact_at` non successivo, esclusa la sua chiave.
- **R2.3** Momento della classificazione:
  - oggi, senza ora: adesso;
  - con `classified_at`: quel momento, non futuro e con i limiti di data di oggi;
  - un giorno passato senza ora: le 23:59:59, **salvo che** quel giorno ci siano uscite dello stesso proprietario da quella botte. Allora 409 `classification_time_required {exits: [{code, moment, kg}]}`, senza scrivere nulla.
  - L'API accetta `classified_at` oppure `order_in_day`: `before_exits` (un secondo prima della prima uscita del giorno) o `after_exits` (23:59:59).
- **R2.4** I kg della classificazione sono la giacenza del proprietario nella botte al suo momento (movimenti con `moved_at <= classified_at`).
- **R2.5** Registrata o stornata una classificazione, si ricalcolano solo le bozze aperte successive al suo momento.
- **R2.6** (tocca la **scelta provvisoria 50**, non una decisione del titolare):
  - un TL o TL1 precedente al momento della classificazione resta «in attesa» nel registro;
  - la scelta 50 continua a cambiare la categoria del lotto (etichette, vendite), ma non riscrive la riga TL;
  - la classificazione risponde con l'avviso `lots_register_pending {run_ids}`.
  - Oggi, a quanto leggo, le righe TL aperte prendono la categoria del lotto con la loro data anteriore al T10 (`classifications.py:123-128`, `sources.py:1170`) e finiscono in `not_in_stock` **(da confermare con un test)**.
  - Come si classifica nel registro il confezionato «in attesa» è una domanda per l'ICQRF (domande 9 e 35).
- **R2.7** Interfaccia:
  - il modulo della classificazione ha l'«Ora», con default adesso;
  - sul 409 chiede: «La classificazione è avvenuta prima o dopo l'uscita delle 10:32 (T6, 400 kg)?»;
  - il consiglio «conferma prima T0B e T10» sparisce dal manuale e dai testi.

### Criteri di accettazione
Dati comuni: la T0B del 10/11 di 1.000 kg «in attesa» del cliente C nella botte B1, e il 12/11 alle 10:00 una T6 di 400 kg.
- **AC2.1** (uscita prima):
  - Quando: alle 17:00 dello stesso giorno si classifica in extra vergine, senza ora.
  - Allora: `classified_at` è 17:00 e i kg sono 600; la T6 resta «in attesa»; la T10 passa 600 kg da «in attesa» a extra vergine.
  - In qualunque ordine si confermino T6 e T10, i controlli passano e il registro finisce con 0 kg «in attesa» e 600 kg extra vergine. Nel file la T6 precede la T10.
- **AC2.2** (classificazione prima): classificazione alle 9:00 con 1.000 kg e T6 alle 10:00. La T6 è extra vergine e nel file la T10 precede la T6, anche se la T6 è confermata per prima.
- **AC2.3** (giorno passato): il 14/11 una classificazione del 12/11 senza ora.
  - Risposta 409 `classification_time_required` con la T6 delle 10:00 e i suoi 400 kg; nulla scritto.
  - Con `classified_at` 12/11 09:00 il risultato è quello di AC2.2; con `after_exits` quello di AC2.1.
- **AC2.4**: una classificazione di un giorno passato senza uscite quel giorno prende le 23:59:59 e i kg di fine giornata, come oggi.
- **AC2.5**:
  - Dato: un lotto TL di C da B1 alle 11:00.
  - Quando: la classificazione delle 17:00.
  - Allora: la riga TL resta «in attesa», il lotto diventa extra vergine (scelta 50) e l'avviso `lots_register_pending` lo elenca.
- **AC2.6**: lo storno della classificazione di AC2.2 riporta la T6, ancora in bozza, «in attesa».
- **AC2.7**: dopo le migrazioni nessuna riga già inviata (da `exported` in poi) cambia. Non esiste una produzione (§4.1), quindi basta che le migrazioni siano reversibili e non facciano revisioni sulle righe inviate.

### Cosa non cambia
Il termine dei 6 giorni (`SIAN_REG_DAYS`), le bozze riviste e confermate, il documento `lab_report` della T10, le scelte 56 e 70, l'unicità e l'assegnazione di `registration_seq`.

### Provvisorio
- **(da verificare)** sul tracciato S-AGE-ABAA-C3-11002: se il file e il numero di registrazione interno debbano essere cronologici. In attesa, il file segue R2.1.
- ICQRF: la T6 dell'olio «in attesa» dopo un deposito, e la classificazione del confezionato (domande 9 e 35).

---

## 3. Litri dell'etichettatura TL2

### Oggi
- `labelling_liters` (`sources.py:1177-1187`) toglie dai litri del lotto quelli delle righe di confezionato nei DDT emessi prima dell'etichettatura: un giorno precedente, oppure lo stesso giorno se il DDT è stato creato prima di `labelled_at`.
- C'è un solo TL2 o L2 per lotto (`labelling_spec` `:1199-1223`). L'etichettatura è una sola, di tutto il lotto (`bottling.py:1099-1141`, `already_labelled` `:1120-1122`).

### Comportamento giusto
- Il TL2 è «la successiva operazione di etichettatura effettuata a distanza di tempo» (guida §8.13.9 p. 80; L2 §8.11.6 pp. 70-71), in litri.
- La quantità è quella delle confezioni ancora in frantoio, non etichettate, al momento dell'etichettatura.
- **Conto terzi**: l'unica uscita del confezionato di terzi è il T9 col DDT, quindi la regola di oggi è giusta.
- **Lotti del frantoio (L2)**: lo svuotamento (X) di confezioni non etichettate prima dell'etichettatura è permesso (`finished_goods.py:276-295`), ma `labelling_liters` non lo toglie. L'L2 dichiara più litri di quelli etichettati.

### Verdetto e priorità
Corretto per il conto terzi. Caso limite per l'L2. L'etichettatura parziale (metà del lotto oggi, il resto dopo) non esiste: è un limite d'uso. **BASSA**.

### Specifica
- **R3.1**: per un lotto del frantoio, i litri dell'L2 sono le confezioni in magazzino al momento dell'etichettatura (`finished_goods.stock_by_format`, quarantena inclusa) per la capacità del formato.
- **R3.2**: per il conto terzi la regola resta quella di oggi.
- **R3.3**: l'etichettatura parziale (confezioni per formato, più TL2 per lotto) si fa solo se il titolare dice che etichetta a più riprese. Oggi non va fatta.

### Criteri di accettazione
- **AC3.1**: un lotto del frantoio di 100 confezioni da 0,75 L, 10 svuotate (X) prima dell'etichettatura. L'L2 è di 67,50 L (oggi 75,00 L).
- **AC3.2**: un lotto TL1 di terzi di 100 × 1 L, con un DDT di 30 confezioni il giorno prima. Il TL2 è di 70,00 L, come oggi.
- **AC3.3**: un lotto già tutto restituito dà 409 `lot_delivered`, come oggi.

### Provvisorio
Niente oltre ai codici `verified=False`.

---

## 4. Fatture: data predefinita della bozza

### Oggi
- La data predefinita si calcola alla creazione (`einvoicing/drafts.py:1040-1041`) come la più tarda tra l'effettuazione e l'ultima fattura della serie (`default_immediate_date` `:1166-1174`, scelta 18).
- Dopo, si ricalcola solo se cambia il tipo di documento e la data è ancora quella predefinita (`:1274-1280`).
- Se nel frattempo si numera una fattura più tarda della serie, la generazione rifiuta con 409 `date_before_previous` (`issue.py:186-189`, `:600-602`) e l'ufficio corregge la data a mano.

### Comportamento giusto
- La TD01 porta la data dell'effettuazione (art. 6 → TU art. 24) e si trasmette entro 12 giorni (art. 21 c. 4 → TU art. 72).
- Che le date seguano la numerazione è la scelta provvisoria 18, in attesa della domanda 47. Con quella scelta, una data **predefinita**, cioè non scritta dall'ufficio, va ricalcolata quando si numera.
- Una data corretta a mano a caso rischia di superare i 12 giorni senza che l'ufficio se ne accorga.

### Verdetto e priorità
Limite d'uso con rischio di errore. **MEDIA**: succede ogni volta che le bozze si preparano in anticipo.

### Specifica
- **Modello**: `EInvoice.issued_on_is_default`, Boolean con `db_default=False`, quindi le bozze esistenti si comportano come oggi.
  - Diventa vero quando la data viene da `default_date`.
  - Torna falso quando l'ufficio scrive `issued_on`.
- **R4.1**: con la data predefinita, il refresh e la generazione la ricalcolano. La generazione lo fa sotto il lock della serie, subito prima di assegnare il numero. Se la data cambia, c'è l'avviso `date_updated_at_generation {from, to}`, anche nell'audit di `einvoice.generated`, oltre a `date_after_effettuazione`.
- **R4.2**: generare una fattura mentre esistono bozze della stessa serie e dello stesso anno con una data anteriore dà l'avviso, non bloccante, `earlier_draft_pending {einvoice_id, issued_on}`.
- **R4.3**: una data scritta a mano e anteriore all'ultima della serie dà ancora 409 `date_before_previous`.
- **R4.4**: la data non è mai futura. La TD24 resta nel mese delle operazioni (`deferred_outside_month`).

### Criteri di accettazione
- **AC4.1**
  - Dato: la bozza B1 della partita P1 (effettuazione 10/11) creata il 12/11 senza data, quindi col 10/11 predefinito, e la fattura di P2 (effettuazione 14/11) generata il 14/11 col n. 5.
  - Quando: si genera B1 il 15/11.
  - Allora: B1 prende il n. 6 col 14/11 e gli avvisi `date_after_effettuazione` e `date_updated_at_generation`; nessun 409.
- **AC4.2**: se il 10/11 l'aveva scritto l'ufficio, 409 come oggi.
- **AC4.3**: generare P2 mentre B1 è ancora in bozza dà `earlier_draft_pending` con B1.
- **AC4.4**: un refresh che aggiunge a B1 un pagamento del 13/11 porta la data predefinita al 13/11.
- **AC4.5**: le bozze create prima della migrazione non cambiano comportamento.

### Cosa non cambia
La numerazione alla generazione, le serie A, D, AS e AF, la data di un'AS, cioè il giorno del versamento, scritta esplicitamente.

### Provvisorio
Domanda 47 al commercialista. Se risponde che una TD01 può avere una data anteriore all'ultima numerata, la data predefinita diventa sempre l'effettuazione e `date_before_previous` diventa un avviso.

---

## 5. Etichette e SIAN

### 5a. Olio certificato travasato

#### Oggi
- La certificazione è legata alla botte, da `certified_at` fino al carico successivo (`sian/certifications.py:58-85`).
- Un travaso di olio certificato in una botte vuota genera un M1 o T12 con l'origine «13» (`sources.py:938-957` con `_provenance` `:338-346`, che per il DOP/IGP dà sempre «13»).
- Nella botte di arrivo non c'è una C9, quindi il lotto confezionato lì è «atto a divenire» (`bottling.py:975-981`) e l'etichetta DOP è rifiutata (`labels.py:860-863`).
- Il registro scarica «13» da una botte dove, dopo la C9, la giacenza è «12».

#### Comportamento giusto
- Guida p. 104: l'origine è un attributo dell'olio. Si toglie l'olio dal circuito solo con N (cambio designazione d'origine). M2 e T16 sono vietati per il DOP (p. 105), mentre l'M1 è «senza cambio di origine» (p. 69).
- Guida p. 107: la miscela di «atto a divenire» e «Dop/Igp» è ammessa, ma l'omogeneizzazione dà solo «atto a divenire». Confezionamento e vendita al consumatore solo con l'origine «Dop/Igp».
- Quindi un travaso di olio certificato, senza mescolarlo con altro, conserva la certificazione.

#### Verdetto e priorità
Difetto reale se il frantoio certifica DOP/IGP (domanda 12). **MEDIA**, che diventa ALTA con la risposta «sì».

#### Specifica
- **Modello**: `DopCertification` ha in più:
  - `kind`, `certificate` (default) o `transfer`;
  - `source`, FK a sé stessa;
  - `transfer_movement`, FK `TankMovement`;
  - un vincolo: `transfer` richiede `source` e `transfer_movement`.
  - La certificazione ereditata ripete numero, data ed ente del certificato, e non ha una riga SIAN propria.
- **R5a.1**: il travaso di olio certificato (`certification_at(origine, moved_at)` presente, stessa denominazione):
  - in una botte vuota, o con olio certificato della stessa denominazione, crea una certificazione ereditata all'istante del carico;
  - l'M1 o T12 porta «12» all'inizio e alla fine.
- **R5a.2**: se la botte di arrivo ha «atto a divenire» della stessa denominazione, prima del travaso si registra N (frantoio) o T11 (terzi) da «12» a «13» sui kg travasati, nella botte di partenza, come fa già `declass_spec`. Poi l'M1 o T12 con «13». **(da verificare ICQRF)**: N sulla partenza o sull'arrivo.
- **R5a.3**: un carico di olio «atto a divenire» (T0B, B3, C4) in una botte di olio certificato genera N o T11 da «12» a «13» sui kg certificati presenti, e la botte perde la certificazione come oggi. Oggi questa omogeneizzazione manca, perché i gruppi di provenienza non distinguono «12» da «13».
- **R5a.4**: l'annullo di una C9 è rifiutato (`certification_in_use`) anche se un lotto è stato confezionato con una certificazione ereditata da essa.

#### Criteri di accettazione
- **AC5a.1**
  - Dato: la C9 di 1.000 kg in B1 del 1/12.
  - Quando: il 3/12 si travasano 400 kg in B2 vuota.
  - Allora: l'M1 ha «12» all'inizio e alla fine; `certification_at(B2)` restituisce la certificazione ereditata; un lotto da B2 ha l'origine «12» e l'etichetta DOP è ammessa; i 600 kg di B1 restano certificati.
- **AC5a.2**: in B2 con «atto a divenire» della stessa DOP, prima N da «12» a «13» di 400 kg in B1, poi M1 con «13». B2 non è certificata.
- **AC5a.3**: in B2 con olio non DOP, il comportamento di oggi (declassamento a macroarea).
- **AC5a.4**: un T0B «13» in B1 certificata genera la N da «12» a «13» sui kg presenti.

### 5b. Olio DOP dei clienti (T24)

#### Oggi
- La certificazione è solo per l'olio del frantoio (`certifications.py:136-143`, `owner_id=None`; `models.py:4846-4850` senza proprietario).
- T24 non è seminato: compare solo nei commenti, `bottling.py:60` e `checks.py:357`.

#### Comportamento giusto
- Guida p. 80: T24 «va utilizzato per classificare l'olio di terzi come DOP/IGP quando è stato certificato dall'Organismo di Controllo», col cambio di origine da «atto a divenire» a «Dop/Igp» e gli estremi del certificato, che sono obbligatori.
- Il registro del conto terzi lo tiene chi detiene l'olio (DM 23/12/2013 art. 5 c. 1).

#### Verdetto e priorità
Funzione mancante. **BASSA**, MEDIA se il titolare tiene in deposito olio DOP dei clienti.

#### Specifica
- `DopCertification.owner`, FK Customer null (null = frantoio). Codice C9 per il frantoio, T24 per i terzi.
- T24 seminato con `verified=False`, in kg, con la botte, terzi, fonte «guida v6 §8.13.8 p. 80».
- Stesse regole della C9: kg non oltre la giacenza del proprietario, `tank_mixed_origin`, un carico successivo la fa decadere, annullo rifiutato se un lotto la usa. Anche i travasi del 5a (T12).

#### Criteri di accettazione
- **AC5b.1**: l'olio «atto a divenire» Terra di Bari del cliente C in B3. La certificazione di C con numero, data, ente e kg crea una bozza T24 (C, B3, kg, da «13» a «12», documento `certificate`). Il TL successivo di C da B3 ha «12» e l'etichetta DOP è ammessa.
- **AC5b.2**: kg oltre la giacenza di C danno 409 `certification_exceeds_stock`.

### 5c. C7 solo in kg

- **Oggi**: la C7 è in kg (`migrations/0133_hfd_reseed_codes_references.py:56`; `models.py:542`).
- **Giusto**: la C7 è «Reso di olio sfuso da clienti» (guida p. 68) e lo sfuso si registra in kg. Il reso del confezionato è la C8, in litri, ed esiste già (`sources.py:1390`).
- **Verdetto**: corretto, nessun lavoro. Se un cliente rende sfuso misurato in litri, l'ufficio converte con la densità.

### Provvisorio (5)
- Domanda 12 al titolare.
- Q-H-ICQRF-12: C9 per botte o per kg.
- ICQRF: l'ordine di N e M1 (R5a.2).
- La guida v6 è del 2015: va riscontrata sulla specifica vigente.

---

## 6. Cooperativa

### Oggi
- L'IVA della liquidazione si congela al primo versamento: aliquota, imponibile e dovuto (`cooperative_settlement.py:748-778`, `_resolve` `:1028-1041`; `models.py:3701-3708`).
- Ogni fattura per conto del socio scorpora il lordo del suo versamento (`:1122-1187`, `prices_include_vat=True`).
- Lo storno di un versamento con la fattura già generata è rifiutato: 409 `payment_invoiced`, «emetti prima la nota di credito» (`:1205-1223`). Ma la nota di credito di un'autofattura non si può fare (`einvoicing/drafts.py:1360-1362`, `credit_note_self_invoice_not_supported`).

### Comportamento giusto
- Art. 34 c. 7 DPR 633/72 (dal 2027 TU art. 133, comma **da verificare**):
  - i conferimenti dei soci «si considerano effettuati all'atto del versamento del prezzo»;
  - la fattura «può essere adempiuta» dalla cooperativa per conto del socio.
- Quindi **ogni versamento** è un'operazione con l'aliquota e il regime di quel giorno (6b), e ogni fattura calcola l'IVA sul proprio imponibile.
- Una fattura sbagliata si rettifica con la nota di variazione (art. 26 cc. 2-3; numero nel TU **da verificare**) dello stesso emittente (6c).
- Il centesimo (6a) non è un errore di legge. In modalità netto, però, la somma degli imponibili deve restare il valore deliberato: è la regola B-1 della revisione WH-C.

### Verdetto e priorità
6a limite contabile, **BASSA**. 6b difetto reale, **MEDIA**. 6c funzione mancante, **MEDIA**. La cooperativa è spenta di default (scelta 24).

### Specifica 6a + 6b: IVA per versamento
- **Modello**: `SupplierPaymentAllocation` ha in più `vat_rate`, `taxable_amount` e `vat_amount`, nullable, scritti al versamento e immutabili.
  - I campi `MemberSettlement.vat_rate`, `taxable_amount` e `payable_amount` non si scrivono più: restano per i dati esistenti.
  - Una data migration separata li copia sulle imputazioni, dalle righe AS quando esistono.
- **R6.1**: l'aliquota di ogni versamento è `member_rate(socio, paid_on)`, cioè il regime e la percentuale di compensazione del giorno del versamento.
- **R6.2**: l'IVA si calcola per versamento e per aliquota sul totale, come il riepilogo della fattura, e si ripartisce tra le imputazioni.
- **R6.3**, modalità netto:
  - il residuo è `T_res × (1 + r_giorno)`, con `T_res` = valore deliberato meno gli imponibili già versati e l'IVA arrotondata al centesimo;
  - il saldo, cioè un'imputazione pari al residuo, si chiude sull'imponibile: imponibile = `T_res`, IVA = `round(T_res × r)`;
  - un acconto scorpora il lordo.
- **R6.4**, modalità lordo: il residuo è il valore meno i versamenti, e ogni fattura scorpora il suo lordo. La somma degli imponibili può differire di qualche centesimo ed è corretto: si mostra «imponibile fatturato» senza avviso.
- **R6.5**: la fattura AS usa i valori dell'imputazione. Il totale è uguale al versamento e l'IVA resta entro il centesimo di tolleranza di `einvoicing/schema.py:320-322`.

### Specifica 6c: storno con nota di credito
- **R6.6**: se la fattura AS del versamento è consegnata o messa a disposizione, lo storno (ADMINS, con `void_kind` e motivo), nella stessa transazione:
  - crea la bozza TD04 nella serie AS, con gli stessi soggetti (cedente il socio, cessionario la cooperativa), `SoggettoEmittente` CC **(da verificare)**, le righe «Storno: …» con lo stesso imponibile e la stessa IVA, e `corrects` uguale all'originale;
  - poi storna il versamento.
  - Il punto di riconciliazione `MEMBER_CREDIT_NOTE_MISSING` resta aperto finché la TD04 non è consegnata o messa a disposizione. Lo vedono solo gli ADMINS (scelta 46).
- **R6.7**: con la fattura `sent`, 409 `payment_invoice_pending_outcome`. Con `generated` non inviata, 409 `payment_invoice_not_sent`. Con `rejected`, prima lo scarto, come oggi, poi lo storno senza TD04.
- **R6.8**: la serie AS accetta TD04 (data migration sui `document_types`). `drafts.credit_note` accetta gli originali `SOURCE_MEMBER_SETTLEMENT` solo per gli ADMINS, e dà 409 `already_credited` alla seconda.

### Criteri di accettazione
Le aliquote sono d'esempio, non normative.
- **AC6.1**, modalità netto:
  - Dato: una liquidazione di 1.000,00 € al 10 %.
  - Quando: due versamenti di 333,33 €.
  - Allora: ciascuno ha imponibile 303,03 € e IVA 30,30 €; il residuo proposto è 433,33 €, con imponibile 393,94 € e IVA 39,39 €. Alla fine gli imponibili sommano 1.000,00 € e il versato 1.099,99 €. Oggi il residuo è 433,34 € e gli imponibili sommano 1.000,01 €.
  - Un saldo di 433,34 € è rifiutato, come oggi ogni imputazione oltre il dovuto.
- **AC6.2**, modalità lordo: una liquidazione di 1.100,00 € con versamenti di 333,33 €, 333,33 € e 433,34 €. Gli imponibili sommano 1.000,01 €, l'IVA 99,99 € e i totali 1.100,00 €, senza avvisi.
- **AC6.3**
  - Dato: un socio esonerato, una compensazione del 6,4 % fino al 31/12/2026 e del 7 % dal 1/1/2027, e una liquidazione netta di 1.000,00 €.
  - Quando: un versamento di 532,00 € il 20/12/2026 e il saldo il 15/1/2027.
  - Allora: il primo è al 6,4 % (imponibile 500,00 €); il saldo proposto il 15/1/2027 è 535,00 € al 7 %. Oggi sarebbe 532,00 € al 6,4 %.
- **AC6.4**
  - Dato: il versamento P di 500,00 € con la fattura AS n. 3/2027 consegnata.
  - Quando: un ADMINS storna P.
  - Allora: nasce la bozza TD04 nella serie AS che corregge la n. 3; P è stornato; il residuo cresce di 500,00 €; c'è l'audit con l'`einvoice_id` della TD04; `MEMBER_CREDIT_NOTE_MISSING` è aperto fino alla consegna della TD04.
- **AC6.5**: lo stesso storno con la fattura `sent` dà 409 `payment_invoice_pending_outcome` e nulla cambia.
- **AC6.6**: l'ufficio non vede la TD04, la riga di riconciliazione né gli eventi (scelta 46).

### Provvisorio (6)
- Domanda 52 al commercialista: regime della cooperativa, netto o lordo, serie AS unica, socio ordinario. Domanda 50: percentuali di compensazione.
- `SoggettoEmittente` della TD04.
- Numero di partenza o salto documentato per una fattura generata e mai inviata.
- Ristorni con la ritenuta già versata (domanda 52): avviso, nessuna automazione.

---

## 7. Qualità: «a freddo»

### Oggi
- `recompute` aggiorna solo la botte T0B della molitura (`quality_cold.py:311-313`).
  - I carichi di travaso nelle altre botti tengono il loro `cold_after` (`:698-702`, `refresh_cold_after` in `stock.py:601-614` su una sola botte).
  - La molenda legge lo stato della botte di partenza **adesso**, non al momento del carico (`quality_cold.py:692-697`).
- Il lotto congela il flag al confezionamento (`bottling.py:994-1005`) e l'etichetta lo legge (`labels.py:849-852`). Questo chiude 7c.
- L'idoneità legge la linea e la dichiarazione **attuali**: `ProcessingLine.for_batch` (`models.py:5323-5328`, l'unica linea attiva se la molitura non ne ha una) e `declaration_active` (`quality_cold.py:70-73`, una sola finestra nelle regole).

### Comportamento giusto
- Le diciture «estratto a freddo» e «prima spremitura a freddo» richiedono meno di 27 °C (Reg. 2022/2104 art. 10; guida p. 109).
- La comunicazione preventiva vale «fino a che non intervengono variazioni» (guida p. 110, «art. 8 DM 807/2009», estremi **da verificare**).
- Una molitura che risulta non idonea non deve lasciare la dicitura in nessuna botte o lotto a valle.
- Una variazione dell'impianto vale da quando avviene, non all'indietro.

### Verdetto e priorità
7a difetto reale, **MEDIA**, ALTA se la dicitura va in etichetta. 7b limite d'uso, **BASSA**.

### Specifica
- **R7.1**: quando cambia l'idoneità di una molitura completata:
  - prima si lockano, per id crescente, la botte T0B, le botti raggiunte dopo dal suo olio (travasi a catena, carichi della molenda della sua partita) e i lotti confezionati da quelle botti dopo il cambio;
  - poi si ricalcolano in ordine di tempo.
- **R7.2**: un lotto che perde il flag lo perde davvero, con `bottling.lot_cold_revoked {run_id, lot_code, batch_id, label_print_ids}` e un avviso allo staff. Una nuova stampa con la dicitura dà 409 `cold_claim_not_supported`.
- **R7.3**: un lotto che potrebbe riaverlo non lo riprende da solo. C'è l'avviso `lot_cold_restorable`, e un ADMINS lo ripristina con motivo (`bottling.lot_cold_restored`).
- **R7.4**: la molenda usa lo stato della botte di partenza al momento del carico.
- **R7.5**: al completamento, la molitura fotografa il sistema di estrazione (`MillingBatch.cold_extraction_system`) e scrive la linea se era l'unica attiva.
  - La valutazione di una molitura completata usa la fotografia.
  - Cambiare il sistema di una linea non tocca il passato. Una correzione dei dati si applica con l'azione ADMINS «Ricalcola le moliture della linea dal …», con motivo.
- **R7.6**: la dichiarazione diventa uno storico, `ColdDeclaration` con presentata, riferimento, ritirata e autore, caricato dai campi delle regole con una data migration.
  - Aggiungere, correggere o ritirare una dichiarazione, o cambiare i punti che contano, ricalcola da solo le moliture della campagna aperta con la T0A o T0B non ancora esportata.
  - Quelle già esportate le elenca l'avviso `cold_recompute_sent_lines`.

### Criteri di accettazione
- **AC7.1**
  - Dato: la molitura M idonea (25,0 °C), la T0B di 1.000 kg in B1, il 20/11 un travaso di 500 kg in B2 vuota, il 21/11 un lotto L da B2 «estratto a freddo» con un'etichetta stampata.
  - Quando: il 22/11 arriva una lettura di 28,0 °C nella finestra di M.
  - Allora: M è «Non idonea»; i carichi di B1 e B2 perdono il flag; L lo perde, con l'evento e l'avviso; una nuova stampa con la dicitura dà 409; la bozza T0B perde la dicitura (UC-QUA-02 R19).
- **AC7.2**: lo storno di quella lettura rende di nuovo «a freddo» M, B1 e B2, ma non L, che ha l'avviso `lot_cold_restorable`.
- **AC7.3**: una catena B1→B2→B3: anche B3 segue.
- **AC7.4**: una dichiarazione ritirata il 15/1/2027 e ripresentata il 1/2/2027 lascia idonea una molitura del 10/12/2026 e non idonea una del 20/1/2027.
- **AC7.5**: cambiare una linea da centrifuga a pressa non cambia le moliture completate. «Ricalcola dal 1/11», con motivo, le cambia.

### Cosa non cambia
UC-QUA-02 R19 e R23, la soglia dei 27,0 °C con il confronto stretto, la scelta 16.

### Provvisorio (7)
- Domanda 37 all'ICQRF: punti di misura, e se il flag va anche su T12, M1 e TL.
- D6 di UC-QUA-02: R7.6 risponde in modo provvisorio «sì» per la dichiarazione e i punti, «no» per la linea.

---

## Osservazioni collaterali
1. **DOP «atto a divenire» confezionato**: la guida p. 107 ammette confezionamento e vendita al consumatore solo con l'origine «Dop/Igp». Oggi il programma confeziona con l'origine «13» (domanda 12). Proposta provvisoria: un avviso sul TL con «13», che diventa blocco dopo la risposta dell'ICQRF (Q-H-ICQRF-12).
2. **Autofatture AF** (art. 34 c. 6): anche per loro manca la TD04 (`drafts.py:1360-1362`). R6.8 va esteso alla sorgente `purchase`.
3. **piano-ripresa §6 da aggiornare**: il flag del confezionamento è memorizzato (7c); T24 non è seminato; la molenda legge lo stato attuale della botte (R7.4).

## Punti da validare
- **(da verificare)** ICQRF e AGEA:
  - ordine e numero di registrazione nel tracciato ufficiale;
  - T6 di olio «in attesa» dopo un deposito;
  - classificazione del confezionato «in attesa» (domande 9 e 35);
  - N sulla botte di partenza o su quella di arrivo;
  - C9 per botte o per kg;
  - confezionamento dell'olio DOP «atto a divenire»;
  - punti di misura del «a freddo» e flag su T12, M1 e TL.
- **(da verificare)** commercialista:
  - domanda 47 (data anteriore all'ultima della serie);
  - domanda 44 (modalità IVA e aliquota);
  - domande 50 e 52 (cooperativa, compensazione);
  - `SoggettoEmittente` CC nella TD04 per conto del socio;
  - numeri nel TU IVA degli artt. 13 e 26;
  - comma dell'art. 133 TU che sostituisce l'art. 34 c. 7.
- **(da verificare)** estremi del decreto della «Dichiarazione a freddo» (la guida scrive «art. 8 DM 807/2009»).
- **Titolare**: domanda 12 (DOP e olio DOP dei clienti in deposito); D6 di UC-QUA-02; etichettatura a più riprese (R3.3).

## Stato
**FATTO_CON_DUBBI**:
- domanda 47, Circ. 14/E/2019 non raggiunta;
- tracciato SIAN ufficiale;
- domande 9, 12, 35, 37, 50 e 52;
- `SoggettoEmittente` della TD04;
- numeri nel TU IVA degli artt. 13, 26 e 34 c. 7;
- testo del DM 23/12/2013 letto su una copia non ufficiale e nella versione originaria;
- due comportamenti dedotti dalla lettura del codice e da confermare con un test prima di cambiarli: l'esito del registro nell'esempio del §2 e le righe TL riscritte dalla scelta 50.

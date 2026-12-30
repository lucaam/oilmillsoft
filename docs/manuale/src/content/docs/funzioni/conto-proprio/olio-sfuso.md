---
title: "Olio sfuso: acquisti e vendite"
description: Comprare olio sfuso da un fornitore o da un cliente, vendere l'olio sfuso del frantoio con il DDT e la fattura suggerita.
sidebar:
  order: 3
---
<!-- uc: UC-PRP-03, UC-PRP-04 -->


Il frantoio compra olio sfuso da un fornitore, oppure compra l'olio che un cliente ha in deposito o che ha appena molito. Vende poi l'olio sfuso delle sue botti a imprese, lo mette in deposito presso terzi o lo sposta in un'altra sede. Ogni operazione muove le botti del frantoio e prepara le righe del [registro SIAN](/manuale/funzioni/sian/registro/).

Dal menu, in **Amministrazione**, apri **Acquisti** e scegli la scheda **Acquisti di olio** o **Vendite di sfuso**.

## Chi può fare cosa

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Registrare e stornare un acquisto di olio | sì | sì | sì |
| Registrare e stornare una vendita di sfuso | sì | sì | sì |
| Imputare un incasso dell'acquirente a una vendita di sfuso | sì | sì | sì |
| Emettere e stampare il DDT di una vendita | sì | sì | sì |
| Annullare il DDT di una vendita | sì | sì | no |
| Creare i contratti di acquisto o di vendita di sfuso | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina.

## Comprare olio da un fornitore

1. Nella scheda **Acquisti di olio** premi **Nuovo acquisto**.
2. In **Origine dell'acquisto** scegli **Da un fornitore**.
3. Scegli il **Fornitore**.
4. In **Data e ora dell'acquisto** indica quando l'olio è entrato in botte. Vuota vuol dire adesso.
5. Scegli la **Botte del frantoio** in cui va l'olio.
6. Scrivi la **Quantità** in kg.
7. Se conosci il prezzo, scrivi il **Prezzo** in €/kg (fino a 4 decimali). Senza prezzo l'acquisto non ha ancora un importo e non si paga.
8. Se c'è, scegli il **Contratto** di acquisto di olio sfuso del fornitore.
9. Scegli la **Categoria dichiarata** dal fornitore.
10. Lascia **Origine (macro-area)** su **Dal paese del fornitore**, oppure scegli il codice della macro-area e compila **Paese o dettaglio**.
11. Indica **Biologico** e **DOP/IGP** con la **Denominazione**, se valgono.
12. Compila **DDT del fornitore** e **Data del DDT**.
13. Premi **Salva**.

Il programma carica l'olio nella botte come olio del frantoio e prepara la riga C0, C1 o C2, secondo il paese del fornitore (Italia, altro Stato UE, Paese terzo).

La **Data e ora dell'acquisto** è la data del carico in botte e della riga del registro, e decide la campagna dell'acquisto. Con il prezzo, è anche il giorno da cui parte la scadenza del pagamento al fornitore. Non può essere nel futuro: il programma risponde "Data non valida." sotto il campo.

Se il programma chiede una conferma, elenca gli avvisi. Scrivi il **Motivo della conferma** e premi **Conferma e salva**. Succede quando:

- l'origine dichiarata è diversa da quella dell'olio già nella botte: "L'origine dichiarata (…) è diversa da quella dell'olio nella botte: la riga C avrà l'origine …";
- la botte è riservata all'olio dei clienti.

<!-- screenshot: purchases-acquisto-olio | /purchases?tab=oil | office | Il modulo di un acquisto di olio sfuso da un fornitore -->

![Il modulo di un acquisto di olio sfuso da un fornitore](../../../../assets/screenshot/purchases-acquisto-olio.png)

## Comprare l'olio di un cliente

Il frantoio può comprare l'olio di un cliente, in tutto o in parte. Il cliente resta proprietario del resto.

### Olio in deposito

1. Premi **Nuovo acquisto** e scegli **Olio in deposito di un cliente**.
2. Scegli il **Cliente** e la **Botte del cliente** in cui sta il suo olio.
3. Se l'acquisto non è di adesso, compila **Data e ora dell'acquisto**.
4. In **Botte del frantoio** lascia **La stessa botte**, oppure scegli un'altra botte.
5. Scrivi **Quantità** e, se lo conosci, **Prezzo**.
6. Premi **Salva**.

Il programma registra l'uscita dell'olio dal cliente (T6) e il carico per il frantoio (C0). Con **La stessa botte** l'olio non si sposta: cambia proprietario. La riga T6 ha come documento "vedasi note", con la nota della guida SIAN v6 a p. 82; la fattura o l'autofattura d'acquisto si aggiunge dopo.

### Olio di una molitura restituito subito

1. Premi **Nuovo acquisto** e scegli **Olio di una molitura del cliente**.
2. Scegli il **Cliente** e la **Partita del cliente**. L'elenco mostra solo le partite con l'olio restituito subito (T0A).
3. Se l'acquisto non è di adesso, compila **Data e ora dell'acquisto**.
4. Scegli la **Botte del frantoio**, scrivi **Quantità** e **Prezzo**.
5. Premi **Salva**.

Il T0A della molitura registra già tutto l'olio al cliente: il programma aggiunge solo il C0 della parte comprata. Non si compra più olio di quello della molitura, meno quello già comprato.

## Stornare un acquisto di olio

1. Nella riga dell'acquisto premi **Storna**.
2. Scrivi il motivo (da 10 a 200 caratteri) e conferma.

I movimenti della botte si stornano e le righe del registro seguono. Non si storna un acquisto pagato, oppure in una fattura o un'autofattura.

## Vendere olio sfuso

| **Destinazione** | Quando | Riga del registro |
|---|---|---|
| **Vendita** | Il frantoio vende l'olio a un acquirente | S1, S2 o S3 secondo il paese dell'acquirente |
| **Deposito presso terzi** | L'olio va nel deposito di un altro e resta del frantoio | S5 |
| **Altra sede** | L'olio va in un altro stabilimento dell'impresa | S4 |

1. Nella scheda **Vendite di sfuso** premi **Nuova vendita**.
2. Scegli la **Destinazione**.
3. Scegli l'**Acquirente**; per il deposito, il **Depositario**. Per un'altra sede non serve.
4. Solo per una vendita: se la merce va a un altro, scegli il **Destinatario diverso (triangolazione)**.
5. Se c'è, scegli il **Contratto** di vendita di sfuso dell'acquirente.
6. In **Consegna** indica data e ora; vuota vuol dire adesso.
7. In **Botti** compila una riga per botte del frantoio: **Botte**, **Quantità**, **Prezzo**, **IVA**. Con un'aliquota zero compila la **Natura IVA**. **Aggiungi una botte** aggiunge una riga.
8. Premi **Salva**.

In una **Vendita** l'acquirente e il destinatario della triangolazione devono essere imprese con la partita IVA. A un privato il programma risponde, sotto il campo, "È un consumatore finale: l'olio sfuso non gli si vende." (vedi [Regole e controlli](#regole-e-controlli)). A un'impresa senza il codice soggetto SIAN e non segnata **Operatore dell'olio** chiede una conferma: "L'acquirente non risulta un operatore dell'olio: conferma che lo rivende o lo confeziona.". Scrivi il **Motivo della conferma**, da 10 a 200 caratteri, e premi **Conferma e salva**.

Il programma scarica le botti e prepara una riga S per botte. La categoria di ogni riga è quella dell'olio del frantoio nella botte, secondo il registro.

Dopo una vendita il programma mostra **Fattura della vendita #…**:

- con la regola **Chiedi**: "Scegli la fattura: immediata (TD01) o differita con i DDT del mese (TD24).";
- con una regola fissa: "Fattura suggerita: TD01." oppure TD24;
- in questi due casi anche i termini: "TD01 entro il …; TD24 entro il …";
- per un acquirente con il **Paese** diverso dall'Italia, qualunque sia la regola: "Fattura esterna (emessa fuori dal gestionale)" e "Emessa la fattura, registrala in Documenti fiscali › Nuovo documento.", senza termini.

La fattura non nasce da sola: emettila dalle fatture elettroniche, o per un acquirente estero fuori dal programma (vedi [Fatturare una vendita](#fatturare-una-vendita)).

<!-- screenshot: purchases-vendita-sfuso | /purchases?tab=sales | office | Una vendita di olio sfuso con il suggerimento della fattura -->

![Una vendita di olio sfuso con il suggerimento della fattura](../../../../assets/screenshot/purchases-vendita-sfuso.png)

### Emettere e stampare il DDT

1. Nella riga della vendita premi **Emetti DDT**.
2. Controlla la **Data del DDT**: il programma propone oggi. Una data passata chiede il **Motivo della data passata**.
3. Scegli **Trasporto a cura del** e, con un vettore, compila **Vettore**.
4. Indica il **Numero di colli** e, se servono, le note.
5. Premi **Emetti DDT**.

Il DDT prende il numero della serie dell'anno, la stessa dei DDT del confezionamento, e diventa il documento delle righe S del registro. Premi **Stampa DDT** per stamparlo. Il DDT si annulla come gli altri DDT del frantoio, dagli amministratori, e non si annulla finché una fattura elettronica lo cita (vedi [Annullare un DDT](/manuale/funzioni/prodotto/confezionamento/#annullare-un-ddt)).

Il programma rifiuta il DDT se:

- la data precede la consegna: "Il DDT non può precedere la consegna del …";
- la data precede quella dell'ultimo DDT dell'anno, anche dell'ultimo DDT di un altro programma indicato nelle [Impostazioni](/manuale/amministrazione/impostazioni/#numerazione-da-un-altro-programma): "Il DDT precedente è del …: la data non può precederlo.";
- mancano i dati del frantoio mittente nelle [impostazioni](/manuale/amministrazione/impostazioni/).

Se il destinatario non ha un indirizzo, il DDT si emette con l'avviso "Il destinatario non ha un indirizzo: completalo prima di stampare il DDT."

### Fatturare una vendita

1. Dal menu, in **Clienti e vendite**, apri **Fatture elettroniche** e premi **Nuova fattura**.
2. In **Che cosa fatturi** scegli **Vendita di sfuso**.
3. Scegli l'acquirente e le sue vendite da fatturare.
4. Scegli il tipo: TD01, oppure TD24 con il DDT di ogni vendita.

Il resto del percorso è in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).

Le fatture elettroniche ai clienti esteri non si emettono dal programma. Per un acquirente estero emetti la fattura con il programma del commercialista o dell'intermediario, poi registrala nella scheda **Documenti fiscali** di **Crediti aperti** con **Nuovo documento**, tipo **Fattura** (vedi [Registrare un documento](/manuale/funzioni/vendite/documenti-fiscali/#registrare-un-documento)). Collegala poi all'incasso dell'acquirente (vedi [Collegare un documento a un incasso](/manuale/funzioni/vendite/documenti-fiscali/#collegare-un-documento-a-un-incasso)): un documento senza collegamenti diventa, dopo i giorni della regola, un punto **Documento senza riscontro** della riconciliazione. Il DDT resta il documento della riga S2 o S3 del registro.

### Incassare una vendita

L'acquirente paga la vendita con un incasso registrato nella sua anagrafica, poi imputato alla vendita.

1. Apri la scheda **Contabilità** dell'acquirente (vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)) e premi **Registra incasso**.
2. Compila l'incasso come in [Registrare un incasso](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#registrare-un-incasso). In **Imputazione** scegli **Per partita** e lascia vuoti gli importi: l'incasso resta tutto come acconto. Con **Automatica, dai crediti più vecchi** andrebbe alle partite aperte del cliente.
3. Sull'incasso premi **Imputa acconto**.
4. In **Partita o vendita di sfuso** scegli la vendita nel gruppo **Vendite di sfuso**. Ogni vendita riporta numero, giorno della consegna e residuo.
5. In **Importo da imputare** il programma propone il minore tra quanto resta dell'incasso e il residuo della vendita. Lascialo, oppure scrivi un importo più basso.
6. Premi **Imputa acconto**. Compare "Acconto imputato".

Nella colonna **Imputazioni** dell'incasso l'imputazione compare come "Vendita di sfuso · …". Si toglie con **Togli l'imputazione**, che chiede conferma con il numero della vendita (vedi [Togliere un'imputazione](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#togliere-unimputazione)).

**Imputa acconto** c'è anche per chi compra solo sfuso, su ogni incasso con una parte non imputata.

### Stornare una vendita

1. Nella riga della vendita premi **Storna**.
2. Scrivi il motivo (da 10 a 200 caratteri) e conferma.

I movimenti delle botti si stornano e le righe del registro seguono. Il programma rifiuta lo storno se:

- la vendita ha un DDT emesso: annulla prima il DDT;
- la vendita è in una fattura elettronica: serve prima la nota di credito;
- la vendita ha incassi imputati: "La vendita ha incassi imputati: togli prima le imputazioni.". Toglile dal conto del cliente con **Togli l'imputazione** (vedi [Togliere un'imputazione](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#togliere-unimputazione)).

## Regole e controlli

- **Olio in attesa di classificazione**: non si vende mai. L'olio "in attesa di classificazione" vale solo per l'olio non ancora posto in commercio (guida SIAN v6 §7.7 p. 56). La vendita da una botte in attesa risponde "L'olio della botte è in attesa di classificazione: non si vende (guida SIAN v6 p. 56)." La regola **Vendita di olio in attesa di classificazione** ha solo il valore **Blocco**. Classifica prima l'olio nel [registro SIAN](/manuale/funzioni/sian/registro/).
- **Sfuso mai al consumatore finale** (decisione del titolare): il Reg. (UE) 2022/2104 art. 4 par. 1 vuole l'olio per il consumatore in imballaggi fino a 5 litri con una chiusura che si perde alla prima apertura. In una **Vendita** il programma rifiuta un acquirente, o un destinatario della triangolazione, che ha il **Regime IVA** **Privato** oppure non ha la **Partita IVA**: "È un consumatore finale: l'olio sfuso non gli si vende.". Nessun olio esce dalla botte e nessuna riga va nel registro. **Deposito presso terzi** e **Altra sede** non hanno questo controllo. Il regime IVA si imposta nella scheda **Contabilità** del cliente (vedi [Termini di pagamento e regime IVA del cliente](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#termini-di-pagamento-e-regime-iva-del-cliente)).
- **Acquirente fuori dal commercio dell'olio**: un'impresa con la partita IVA ma senza il codice soggetto SIAN, come acquirente o come destinatario, chiede una conferma con il motivo, che resta nella vendita. Non la chiede un cliente con il codice soggetto SIAN (vedi [Impostare il codice soggetto SIAN](/manuale/funzioni/clienti-e-pagamenti/clienti/#impostare-il-codice-soggetto-sian)), né un cliente con **Operatore dell'olio** spuntato nella sua scheda: un'impresa che rivende o confeziona olio senza avere il codice (vedi [Creare un cliente](/manuale/funzioni/clienti-e-pagamenti/clienti/#creare-un-cliente)).
- **Lampante**: si vende come le altre categorie, per esempio a una raffineria (S1).
- **DOP/IGP da un Paese terzo**: il codice C2 non è ammesso per l'olio DOP/IGP (guida SIAN v6 §11.2): l'acquisto è rifiutato.
- **Origine della botte** (guida SIAN v6 p. 56): l'olio introdotto in una botte prende la designazione della miscela di destinazione. Per questo un'origine diversa da quella della botte chiede una conferma e la riga C riporta l'origine proposta.
- **Categoria dichiarata**: se è diversa dall'ultima analisi del frantoio sulla stessa botte, compare l'avviso "La categoria dichiarata (…) è diversa dall'ultima analisi della botte (…)."
- **Aliquota IVA**: ogni riga venduta con un prezzo ha la sua aliquota esplicita; il programma non usa un'aliquota predefinita. L'aliquota dell'olio venduto sfuso è una domanda aperta al commercialista.
- **Triangolazione** (guida SIAN v6 p. 83): l'acquirente è il committente, il destinatario riceve la merce. Se il codice S1, S2 o S3 vada scelto sul paese dell'acquirente o del destinatario è una domanda aperta all'ICQRF.
- **Giacenza**: non si vende né si compra dal cliente più olio di quello in giacenza: "Quantità oltre la giacenza disponibile (…)."
- **Incassi delle vendite**: si imputano solo alle vendite vere e proprie, non stornate e con un importo; un trasferimento in **Altra sede** o un **Deposito presso terzi** non si incassa. L'imputazione non supera il residuo della vendita, IVA inclusa, né la parte non imputata dell'incasso: "Al massimo …: quanto resta dell'incasso e del residuo della vendita." I contanti imputati alla stessa vendita restano sotto il limite di legge: oltre, "Contanti non ammessi da … in su: usa il POS o il bonifico." Se il programma non riesce a leggere le vendite del cliente, la finestra lo dice ("Impossibile leggere le vendite di sfuso del cliente: si imputa solo alle partite.") e propone solo le partite.
## Problemi frequenti

**"Si compra così solo l'olio di una molitura restituito subito (T0A)."**
La partita scelta ha l'olio in deposito, oppure la molitura non è completata. Per l'olio in deposito usa **Olio in deposito di un cliente**.

**"È un consumatore finale: l'olio sfuso non gli si vende."**
L'acquirente o il destinatario della triangolazione ha il regime IVA **Privato**, oppure non ha la partita IVA. Se è un'impresa, completa la partita IVA nell'anagrafica e il regime IVA nella scheda **Contabilità**; se è un privato, vendigli olio confezionato dal [banco](/manuale/funzioni/vendite/banco/).

**"L'acquirente non risulta un operatore dell'olio: conferma che lo rivende o lo confeziona."**
L'acquirente ha la partita IVA ma non il codice soggetto SIAN, per esempio un ristorante. Se lo rivende o lo confeziona, scrivi il **Motivo della conferma** e premi **Conferma e salva**. Se l'acquirente è un'impresa del commercio dell'olio, inserisci nella sua scheda il codice soggetto SIAN o spunta **Operatore dell'olio** (vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/#creare-un-cliente)): le vendite successive non chiederanno la conferma.

**"Indica l'aliquota IVA della riga."**
In una vendita una riga con il prezzo richiede l'aliquota. Con l'aliquota zero serve anche la natura IVA.

**"La vendita è in un DDT emesso: annulla prima il DDT."**
Fai annullare il DDT a un amministratore dal confezionamento, poi storna la vendita.

**"Mancano i dati del frantoio (mittente) nelle impostazioni: …"**
Il DDT riporta il frantoio come mittente. Fai completare i dati elencati nelle impostazioni del frantoio.

## Vedi anche

- [Acquisti (conto proprio)](/manuale/funzioni/conto-proprio/acquisti/)
- [Contratti, documenti e pagamenti dei fornitori](/manuale/funzioni/conto-proprio/fornitori/)
- [Botti](/manuale/funzioni/molitura/botti/)
- [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Banco](/manuale/funzioni/vendite/banco/)

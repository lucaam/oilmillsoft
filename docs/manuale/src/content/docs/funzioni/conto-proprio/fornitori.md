---
title: Contratti, documenti e pagamenti dei fornitori
description: I contratti scritti con i fornitori, le fatture ricevute, l'autofattura per gli esonerati, le scadenze di legge e i pagamenti ai fornitori.
sidebar:
  order: 4
---
<!-- uc: UC-PRP-01, UC-PRP-05 -->


Ogni acquisto del conto proprio ha un contratto, un documento fiscale e un pagamento. Il contratto fissa durata, quantità e prezzi. Il documento è la fattura del fornitore, oppure l'autofattura del frantoio per un produttore agricolo esonerato. Il pagamento va fatto entro il termine di legge, con il limite del contante.

Dal menu, in **Amministrazione**, apri **Acquisti** e scegli la scheda **Contratti**, **Documenti** o **Pagamenti**.

## Chi può fare cosa

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Consultare i contratti e scaricarne la copia firmata | sì | sì | sì |
| Creare e modificare un contratto, aggiungere prezzi, allegare la copia firmata, annullare un contratto | sì | sì | no |
| Registrare e annullare un documento del fornitore | sì | sì | sì |
| Registrare un pagamento a un fornitore | sì | sì | sì |
| Stornare un pagamento a un fornitore | sì | sì | solo con **Ufficio e amministratori** nella regola |
| Vedere, pagare e stornare le liquidazioni dei soci | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina. Lo storno dei pagamenti segue la regola **Chi storna un pagamento a un fornitore** in **Regole amministrative**, scheda **Conto proprio** (valore predefinito **Amministratori**).

## Contratti

La scheda **Contratti** elenca i contratti di acquisto e di vendita, con controparte, oggetto, durata, modo del prezzo e firma. Due segni richiamano l'attenzione: **Non firmato** e **Sotto i 12 mesi**. L'ufficio li consulta; li scrivono gli amministratori, e per l'ufficio il contratto si apre con "Solo gli amministratori modificano contratti e prezzi."

### Registrare un contratto

1. Nella scheda **Contratti** premi **Nuovo contratto**.
2. Scegli la **Controparte**.
3. Scegli l'**Oggetto**: **Olive**, **Olio sfuso (acquisto)** o **Olio sfuso (vendita)**.
4. Scegli il **Modo del prezzo**. Per le olive valgono tutti; per l'olio sfuso solo **€/kg di olio**, **€/kg di olio per categoria** e **Da determinare**.
5. Compila **Inizio** e **Fine**, e se servono **Quantità attesa (kg)** e **Quantità massima (kg)**.
6. Compila le caratteristiche: **DOP/IGP** con la **Denominazione**, **Cultivar**, **Metodo di raccolta**, **Giorni massimi tra raccolta e consegna**, **Biologico**. In **Cultivar** l'elenco riporta le cultivar registrate nel programma.
7. Scegli la **Resa del prezzo**: **Resa industriale della partita** o **Resa di laboratorio**. Se è pattuita una resa, scrivila in **Resa convenzionale (%)**.
8. Con il prezzo **Da determinare** compila il **Criterio del prezzo** e, se è nota, la **Data di fissazione del prezzo**.
9. Compila **Giorni di pagamento** solo se sono meno di quelli di legge, poi **Termini di pagamento** e **Termini di consegna**.
10. Compila **Firmato il** con la data della firma.
11. Se il contratto dura meno di 12 mesi per una ragione precisa, scrivi il **Motivo della deroga alla durata**.
12. Se vuoi, scrivi il **Primo prezzo** in €/kg (con il prezzo a qualità anche la **Categoria del primo prezzo**).
13. Premi **Salva**.

Il programma numera il contratto per anno ("3/2026") e risponde "Contratto … salvato".

Se il contratto dura meno di 12 mesi senza il motivo della deroga, il programma chiede una conferma: "Contratto sotto la durata minima". Il testo dice fino a quando la legge considera il contratto: fino a quel giorno il programma collega al contratto le consegne del fornitore, anche dopo la **Fine** scritta. Premi **Conferma la durata di legge** per salvarlo così, oppure torna al modulo e scrivi il motivo della deroga.

Dopo la creazione si cambiano solo fine, quantità, giorni e termini di pagamento, termini di consegna, data della firma, motivo della deroga, criterio e data di fissazione del prezzo, resa convenzionale e note. Controparte, oggetto, modo del prezzo, inizio e caratteristiche restano quelli del primo salvataggio.

<!-- screenshot: purchases-contratto | /purchases?tab=contracts | admin | Un contratto di acquisto di olive con i prezzi per data -->

![Un contratto di acquisto di olive con i prezzi per data](../../../../assets/screenshot/purchases-contratto.png)

### Aggiungere un prezzo

I prezzi di un contratto valgono da una data. Per un'assunzione conta il prezzo in vigore il giorno della consegna: l'ultimo con la data **Dal** non successiva.

1. Apri il contratto.
2. In **Prezzi per data** compila **Dal**.
3. Scegli il **Tipo**: **Prezzo base** o **Maggiorazione**.
4. Con il prezzo a qualità scegli la **Categoria** (Extra vergine, Vergine, Lampante). Per una maggiorazione scegli in **Maggiorazione** **Biologico**, **DOP/IGP** o **Cultivar**; con **Cultivar** scegli anche la cultivar in **Cultivar**.
5. Scrivi il **Prezzo** in €/kg, fino a 4 decimali.
6. Premi **Aggiungi prezzo**. Compare **Prezzo aggiunto**.

Un prezzo uguale dalla stessa data esiste già: "Esiste già questo prezzo dalla stessa data." Una maggiorazione **Cultivar** senza la cultivar risponde "Scegli la cultivar della maggiorazione."

Alla valorizzazione la maggiorazione **Biologico** vale per una pesata biologica, **DOP/IGP** per una pesata certificata, **Cultivar** per una pesata di quella cultivar. Puoi registrare più maggiorazioni **Cultivar**, una per cultivar.

### Allegare la copia firmata

1. Apri il contratto.
2. In **Copia firmata** scegli il file firmato (PDF o immagine).
3. Premi **Allega**.

Il file va nell'archivio protetto perché contiene dati personali. **Scarica** lo salva sul computer; il programma non lo apre mai nel browser.

### Annullare un contratto

1. Apri il contratto e premi **Storna**.
2. Scrivi il motivo (da 10 a 200 caratteri) e conferma.

Si annulla solo un contratto che nessuna assunzione, acquisto o vendita usa: altrimenti "Il contratto è usato da assunzioni, acquisti o vendite."

## Documenti dei fornitori

La scheda **Documenti** elenca le fatture ricevute dai fornitori, con tipo, numero, date, importi, collegamenti e file. Sotto c'è **Consegne senza documento**.

### Registrare un documento ricevuto

1. Premi **Nuovo documento**.
2. Scegli il **Fornitore**.
3. Scegli il **Tipo**: **TD01 · Fattura**, **TD24 · Fattura differita**, **TD02 · Acconto**, **TD04 · Nota di credito** o **Altro documento**.
4. Compila **Numero**, **Data** e **Ricevuto il**.
5. Compila **Imponibile**, **IVA** e **Totale**. Il totale deve essere imponibile più IVA.
6. In **Fattura** spunta le assunzioni e gli acquisti di olio del fornitore che il documento fattura.
7. Se vuoi, allega il **File** (PDF, XML o immagine).
8. Premi **Salva**.

Il programma rifiuta un documento dello stesso fornitore con lo stesso numero e la stessa data: "Il documento del fornitore è già registrato." Per un produttore esonerato avvisa: "Il fornitore è un produttore esonerato: l'autofattura la emette il frantoio (Fatture elettroniche)."

### Consegne senza documento

L'elenco **Consegne senza documento** mostra le assunzioni e gli acquisti di olio ancora senza fattura del fornitore. Una consegna entra nell'elenco dal 16 del mese successivo, più i giorni della regola **Giorni prima di «documento senza riscontro»** (in **Regole amministrative**, scheda **Crediti e incassi**; il valore predefinito è 7).

Vale solo per i fornitori in **Regime ordinario**, **Produttore agricolo in regime speciale** o **Regime forfettario**. Non vale per un esonerato (l'autofattura è del frantoio), per un **Privato**, per un regime **Non indicato** e per le olive proprie. Il regime IVA si imposta nella scheda del cliente, sezione **Termini di pagamento e regime IVA** (vedi [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)).

### Autofattura per un produttore esonerato

Per il produttore agricolo esonerato la fattura la emette il frantoio, al posto suo.

1. Fai approvare il prezzo dell'assunzione, oppure dai un prezzo all'acquisto di olio.
2. Dal menu, in **Clienti e vendite**, apri **Fatture elettroniche** e premi **Nuova fattura**.
3. In **Che cosa fatturi** scegli **Autofattura acquisti**.
4. Scegli il fornitore e le assunzioni approvate o gli acquisti di olio da autofatturare. L'elenco propone solo le assunzioni di tipo **Acquisto**: un **Conferimento del socio** si paga con la liquidazione della cooperativa e le **Olive proprie** non si pagano.
5. Prosegui come per ogni fattura elettronica (vedi [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)).

Il programma emette una TD01 nella serie delle autofatture, con l'IVA alle percentuali di compensazione di olive e olio. Le percentuali non sono precaricate: senza, l'autofattura è rifiutata con "Percentuale di compensazione da impostare: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge).". Le inserisce un amministratore, dopo aver sentito il commercialista: vedi [Impostare una percentuale di compensazione](/manuale/amministrazione/soglie-normative/#impostare-una-percentuale-di-compensazione).

### Annullare un documento

1. Nella riga del documento premi **Storna**.
2. Scrivi il motivo (da 3 a 200 caratteri) e conferma.

I collegamenti del documento smettono di contare: le consegne tornano senza documento.

<!-- screenshot: purchases-documenti | /purchases?tab=documents | office | I documenti dei fornitori e le consegne ancora senza documento -->

![I documenti dei fornitori e le consegne ancora senza documento](../../../../assets/screenshot/purchases-documenti.png)

## Scadenze e pagamenti

### Le scadenze

L'elenco **Scadenze dei fornitori** mostra quanto il frantoio deve: per ogni scadenza **Per** (assunzione o acquisto), **Consegna**, **Importo**, **Pagato**, **Residuo**, **Stato** e **Note**. **Mostra anche i pagati** aggiunge le scadenze saldate.

Una scadenza nasce:

- da un'assunzione di tipo **Acquisto** con il prezzo **Approvata**;
- da un acquisto di olio con un importo;
- per gli amministratori, anche da una liquidazione di un socio (vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/)).

Un **Conferimento del socio** e le **Olive proprie** non hanno mai una scadenza qui e non si pagano come acquisti: il conferimento si paga con la [liquidazione](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/).

La data di scadenza parte dal più tardo tra il giorno della consegna e il giorno in cui l'importo è stabilito (molitura, analisi o fissazione del prezzo). Si aggiungono 30 giorni per le olive (con **Olive deperibili** su **Sì**) oppure 60 per l'olio, o i **Giorni di pagamento** del contratto se sono meno.

Lo **Stato** è uno di questi: "Da pagare entro il …", "In scadenza il …" (dai giorni della regola **Avviso di scadenza (giorni prima)**, il valore predefinito è 5), "Scaduto il …", **Pagato**. Per una scadenza superata la colonna **Note** dice anche il ritardo e gli interessi di mora, maggiorati di 4 punti: "Scaduto il …, … gg di ritardo: interessi di mora maggiorati di … punti.". Il programma li indica soltanto, non li calcola.

### Registrare un pagamento

1. Nella scheda **Pagamenti** premi **Nuovo pagamento**.
2. Scegli il **Fornitore** e scrivi l'**Importo**.
3. Scegli il **Metodo**: **Contanti**, **POS**, **Bonifico**, **Assegno** o **Altro**. Il pagamento in olio non esiste.
4. Compila **Pagato il** (non una data futura) e, se serve, il **Riferimento**.
5. In **Imputazione** scegli:
   - **Automatica**: il programma paga le scadenze del fornitore dalla più vicina;
   - **A mano**: scrivi quanto pagare per ciascuna scadenza, entro il residuo.
6. Premi **Salva**.

Se il pagamento supera le scadenze aperte, il resto non imputato rimane come anticipo: "Pagamento non imputato per …: resta come anticipo."

Per un socio in regime ordinario compare **Aliquota IVA del prodotto del socio**: la fattura per suo conto usa questa aliquota (da verificare con il commercialista). Vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

Se il pagamento salda la liquidazione di un socio ma la fattura per suo conto non si crea, il pagamento si registra comunque e sopra le scadenze compare l'avviso "Pagamento registrato senza la fattura per conto del socio: creala dalla pagina Soci." (vedi [Creare la fattura dopo il pagamento](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/#creare-la-fattura-dopo-il-pagamento)). Con la serie dei soci disattivata l'avviso è "Pagamento registrato senza la fattura per conto del socio: la serie dei soci (AS) non è attiva. Un amministratore la attiva in Impostazioni, «Serie dei soci (AS)»; poi la fattura si crea dalla pagina Soci.", seguito dal link **Apri la serie dei soci** (vedi [Attivare o disattivare la serie dei soci](/manuale/funzioni/vendite/fatture-elettroniche/#attivare-o-disattivare-la-serie-dei-soci)).

<!-- screenshot: purchases-pagamenti | /purchases?tab=payments | admin | Le scadenze dei fornitori e i pagamenti -->

![Le scadenze dei fornitori e i pagamenti](../../../../assets/screenshot/purchases-pagamenti.png)

### Stornare un pagamento

1. Nella riga del pagamento premi **Storna**.
2. In **Perché si storna** scegli **Errore di inserimento** o **Annullamento fiscale**.
3. Scrivi il motivo (da 3 a 200 caratteri) e conferma.

Le imputazioni del pagamento smettono di contare e le scadenze tornano aperte. Il pulsante compare solo a chi la regola **Chi storna un pagamento a un fornitore** lo consente. Un pagamento che salda la liquidazione di un socio lo storna solo un amministratore; se la fattura per conto del socio è già generata, serve prima la nota di credito.

## Regole e controlli

- **Contratto scritto** (D.Lgs. 198/2021 art. 3 cc. 2-4): la cessione di prodotti agricoli si fa con un contratto scritto stipulato prima della consegna, con durata, quantità e caratteristiche, prezzo (fisso o determinabile con criteri scritti nel contratto), consegna e pagamento. La durata minima è di 12 mesi, salvo una deroga motivata, anche per la stagionalità. Senza deroga la legge considera il contratto comunque di 12 mesi. Per questo un prezzo **Da determinare** chiede il criterio, e un contratto breve senza motivo chiede la conferma della durata di legge. Quando cerca il contratto di una consegna il programma usa la stessa durata: un contratto dal 1/10/2026 al 31/12/2026 senza deroga copre le consegne fino al 30/9/2027; con la deroga vale la **Fine** scritta. Il testo di aiuto **Firmato il** lo ricorda: "Il contratto va firmato prima della consegna."
- **Resa convenzionale**: "Una resa pattuita, salvata a parte: non cambia mai la resa del registro." Il titolare ha escluso la resa sottostimata: la resa del registro resta quella misurata.
- **Termini di pagamento** (D.Lgs. 198/2021 art. 4 cc. 1-2): 30 giorni per i prodotti deperibili, 60 per gli altri, dalla consegna o dal giorno in cui l'importo è stabilito, il più tardo dei due. In ritardo gli interessi sono maggiorati di 4 punti. Che le olive da molire siano "deperibili" è da verificare con un consulente: per questo è una regola (**Olive deperibili**).
- **Limite del contante** (D.Lgs. 231/2007 art. 49): il contante è vietato da 5.000 € in su, anche quando paga il frantoio. Il programma rifiuta un pagamento in contanti pari o superiore alla soglia ("Pagamento in contanti non ammesso da … in su."), e anche un pagamento che porterebbe i contanti pagati sulla stessa assunzione o sullo stesso acquisto alla soglia. La soglia è nelle [soglie normative](/manuale/amministrazione/soglie-normative/).
- **Autofattura dell'esonerato** (DPR 633/72 art. 34 c. 6; dal 1/1/2027 D.Lgs. 10/2026 art. 133 c. 5): per il produttore agricolo esonerato (volume d'affari fino a 7.000 €) chi compra emette la fattura con le percentuali di compensazione, ne consegna una copia al produttore e la registra a parte. La consegna è l'effettuazione (art. 6 c. 1): l'autofattura va emessa entro 12 giorni, e l'emissione in ritardo dà un avviso, mai un blocco. Il caso del prezzo fissato dopo la consegna è da verificare con il commercialista.
- **Fornitore privato**: chi vende le olive del proprio giardino senza essere imprenditore non emette documenti IVA. Il frantoio conserva la ricevuta di pesata (la copia del frantoio). Il trattamento ai fini dei redditi è da verificare con il commercialista.
- **Documenti e file**: contratti firmati e documenti dei fornitori contengono dati personali. Stanno nell'archivio protetto e si scaricano soltanto.

## Problemi frequenti

**"Un prezzo da determinare indica il criterio."**
Con il modo **Da determinare** scrivi nel **Criterio del prezzo** come si fisserà il prezzo (art. 3 c. 2 D.Lgs. 198/2021).

**"Il totale è imponibile più IVA."**
Controlla i tre importi del documento: il totale deve essere la somma esatta di imponibile e IVA.

**"Si paga o si autofattura un'assunzione con il prezzo approvato."**
L'assunzione è solo valorizzata. Fai approvare il prezzo a un amministratore (vedi [Acquisti di olive](/manuale/funzioni/conto-proprio/acquisti-di-olive/#approvare-il-prezzo)).

**"L'acquisto non ha un importo."**
L'acquisto di olio è stato registrato senza prezzo e non ha una scadenza. Senza importo non si paga.

**"Le liquidazioni dei soci si pagano dalla pagina Soci (amministratori)."**
Hai provato a imputare un pagamento a una liquidazione di un socio senza essere amministratore.

## Vedi anche

- [Acquisti (conto proprio)](/manuale/funzioni/conto-proprio/acquisti/)
- [Acquisti di olive](/manuale/funzioni/conto-proprio/acquisti-di-olive/)
- [Olio sfuso: acquisti e vendite](/manuale/funzioni/conto-proprio/olio-sfuso/)
- [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)
- [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
- [Soglie normative](/manuale/amministrazione/soglie-normative/)

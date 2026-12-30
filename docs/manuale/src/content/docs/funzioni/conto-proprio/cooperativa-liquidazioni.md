---
title: Liquidazioni
description: Il piano di liquidazione della campagna con i prezzi deliberati, gli acconti, l'approvazione con i saldi, i pagamenti ai soci e la fattura per loro conto.
sidebar:
  order: 13
---
<!-- uc: UC-COO-03 -->


La liquidazione paga ai soci il valore delle olive conferite nella campagna. La scheda **Liquidazioni** contiene il piano con i prezzi deliberati dalla cooperativa, gli acconti, l'approvazione con i saldi, le rettifiche e l'elenco **Da pagare ai soci**, da cui si pagano acconti, saldi e ristorni. È solo degli amministratori: contiene dati economici dei soci.

Dal menu, in **Amministrazione**, apri **Soci**, poi la scheda **Liquidazioni**, e scegli la **Campagna**. Le funzioni della cooperativa devono essere accese: vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

Il percorso di una campagna:

1. crea il piano con i comparti e i prezzi deliberati;
2. premi **Calcola** per vedere i valori dei soci;
3. durante la campagna registra e paga gli acconti;
4. a prezzi definitivi approva il piano: nascono i saldi;
5. paga i saldi; a ogni pagamento nasce la bozza della fattura per conto del socio;
6. per correggere un piano approvato crea un **piano di rettifica**.

<!-- screenshot: cooperative-liquidazioni | /cooperative?tab=settlements | admin | Il piano di liquidazione con i comparti e l'elenco da pagare ai soci -->

![Il piano di liquidazione con i comparti e l'elenco da pagare ai soci](../../../../assets/screenshot/cooperative-liquidazioni.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Creare, calcolare e approvare il piano; creare una rettifica | sì | sì | no |
| Registrare e stornare un acconto | sì | sì | no |
| Pagare un acconto, un saldo o un ristorno | sì | sì | no |
| Creare la fattura per conto del socio di un pagamento, collegare la fattura emessa dal socio | sì | sì | no |
| Attivare o disattivare la serie dei soci (AS), in **Impostazioni** | sì | sì | no |
| Scaricare il prospetto del socio | sì | sì | no |
| Stornare un pagamento a un socio (in **Acquisti**, scheda **Pagamenti**) | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina. L'ufficio non vede le liquidazioni dei soci nemmeno nei pagamenti della pagina **Acquisti**, né le fatture per conto dei soci (serie AS) nella pagina **Fatture elettroniche**.

## Creare il piano di liquidazione

Ogni campagna ha un solo piano. Finché manca, la scheda mostra il modulo **Piano di liquidazione della campagna**.

1. Per ogni comparto compila:
   - **Categoria**: **Qualsiasi**, **Extra vergine**, **Vergine** o **Lampante**;
   - **Certificazione**: **Nessuna**, **DOP** o **IGP**;
   - **Biologico**, se il comparto è dell'olio biologico;
   - **Metodo** e il suo prezzo (vedi la tabella sotto);
   - **Griglia dei coefficienti**, per i metodi **Per qualità** e **A punti**: acidità massima = coefficiente, per fascia, con la virgola nei decimali, per esempio «0,50=1,00; 0,80=0,95». Le fasce si separano con il punto e virgola; il programma accetta anche il punto al posto della virgola.
2. Per un altro comparto premi **Aggiungi un comparto**; per toglierne uno, **Togli il comparto**.
3. Premi **Crea il piano**. Il piano è in **Bozza**.

| Metodo | Prezzo | Valore del conferimento |
|---|---|---|
| **Per kg di olive** | **€/kg di olive** | kg di olive × prezzo |
| **Per resa (kg di olio)** | **€/kg di olio** | kg di olive × resa della partita del socio × prezzo |
| **Per qualità** | **€/kg di olio** | kg di olio come sopra × prezzo × coefficiente della griglia per l'acidità dell'ultima analisi della partita |
| **A punti** | **€ per punto** | kg di olive × coefficiente della griglia (1 senza griglia) × prezzo |

Esempio con **Per qualità**: comparto extra vergine a 8,0000 €/kg di olio, griglia «0,50=1,00; 0,80=0,95», socio con 2.000,000 kg di olive e resa del 17,50 %: 350,00 kg di olio. Con un'acidità di 0,30 il valore è 2.800,00 €; con 0,60 è 2.660,00 €.

Due comparti non possono avere la stessa categoria, certificazione e biologico.

### A quale comparto va un conferimento

- Il programma cerca un comparto con lo stesso biologico e la stessa certificazione della pesata e con la categoria dell'olio (quella proposta dall'ultima analisi della partita); se non c'è, un comparto **Qualsiasi**.
- Un conferimento biologico o certificato che finisce in un comparto diverso chiede una conferma all'approvazione: "Un conferimento biologico o certificato finisce in un comparto diverso."
- Un conferimento di una categoria senza il suo comparto, e senza un comparto **Qualsiasi**, non si liquida: "Un conferimento classificato … non ha il suo comparto."

## Calcolare il piano e cambiare i prezzi

1. Premi **Calcola**. Compare **Piano ricalcolato.** e l'elenco dei soci con **Olive**, **Valore**, **Acconti** e **Saldo**, più il totale ("Totale: … di olive, …").
2. Se compare **Conferimenti non liquidabili: …**, leggi l'elenco e correggi la causa (vedi [Problemi frequenti](#problemi-frequenti)).
3. Per cambiare comparti o prezzi premi **Modifica i prezzi**, correggi e premi **Salva**. Il piano torna da calcolare: premi di nuovo **Calcola**.

Il calcolo di una bozza è un'anteprima: i valori si fissano solo all'approvazione.

Il piano conta tutti i conferimenti della campagna. Il loro valore lo calcola solo il piano: in **Acquisti**, scheda **Assunzioni**, un conferimento non si valorizza e non si approva, e non compare tra le scadenze dei fornitori. Il socio riceve il valore dei conferimenti solo da acconti e saldi della liquidazione.

## Registrare un acconto

Il riquadro **Acconto a un socio** compare quando il piano della campagna è in bozza.

1. Scegli il **Socio**.
2. Scegli la **Base**: **Forfettario** (indica l'**Importo**) oppure **Per kg conferito** (indica i **€ per kg**: l'importo è kg conferiti nella campagna × € per kg).
3. Premi **Registra l'acconto**. Compare "Acconto di … registrato." e l'acconto entra in **Da pagare ai soci**.

Il programma confronta gli acconti del socio con il valore stimato dal piano in bozza:

- oltre il **Rapporto massimo degli acconti** (il valore predefinito è 80 %) chiede una conferma: "Gli acconti (… € già dati + … €) superano … €, il limite sul valore stimato di … €.";
- se il piano non sa valutare nessun conferimento del socio chiede una conferma: **Nessuna stima del valore dei conferimenti: conferma l'acconto con un motivo.**;
- se ne sa valutare solo una parte avvisa: "Stima parziale: il piano valuta … € sui conferimenti che sa liquidare."

Per confermare scrivi un **Motivo** da 10 a 200 caratteri e premi **Conferma**.

Un socio senza conferimenti nella campagna non riceve acconti: "Il socio non ha conferimenti nella campagna."

### Stornare un acconto

Si storna solo un acconto non pagato, finché il piano non è approvato.

1. Nella riga dell'acconto in **Da pagare ai soci** premi **Storna**.
2. Scrivi il **Motivo** (da 3 a 200 caratteri) e premi **Storna**.

Un acconto già pagato si storna dopo aver stornato i suoi pagamenti (vedi [Stornare un pagamento](#stornare-un-pagamento)).

## Approvare il piano

1. Premi **Calcola** e controlla valori e saldi.
2. Premi **Approva**.
3. Se compare **Serve una conferma**, leggi gli avvisi, scrivi un **Motivo** da 10 a 200 caratteri e premi **Conferma**.

Con conferimenti non liquidabili l'approvazione è rifiutata: correggi prima le cause elencate da **Calcola**.

Compare **Piano approvato: saldi registrati.** Per ogni socio nasce un **Saldo** = valore dei conferimenti − acconti non stornati, con scadenza il giorno dell'approvazione. Anche un socio con acconti e senza conferimenti valutati riceve il saldo, negativo.

:::caution
Un piano approvato non si modifica più: prezzi, comparti e valori restano quelli. Una correzione si fa con un piano di rettifica.
:::

Un saldo negativo è a debito del socio: compare **A debito del socio** con l'avviso "Saldo a debito del socio n. …: … € (gestione del conguaglio da verificare)." Non si paga e non genera fatture.

## Rettificare un piano approvato

1. Nel piano approvato premi **Rettifica**. Compare **Piano di rettifica creato.** e un **Piano di rettifica n. …** in bozza, con i comparti in vigore.
2. Correggi i prezzi con **Modifica i prezzi**, poi premi **Calcola**.
3. Controlla le righe: contengono solo le differenze rispetto ai piani già approvati. Un conferimento stornato dopo l'approvazione compare come riga negativa: "Conferimento stornato: la rettifica ne riprende il valore."
4. Premi **Approva**. Le differenze diventano saldi dei soci.

C'è una sola rettifica in bozza alla volta.

## Pagare un socio

L'elenco **Da pagare ai soci** mostra acconti, saldi e ristorni in denaro della campagna:

| Colonna | Contenuto |
|---|---|
| **Voce** | **Acconto**, **Saldo** o **Ristorno** |
| **Socio** | numero e nome del socio |
| **Importo** | il valore deliberato |
| **Dovuto** | quanto paga la cooperativa, con l'aliquota dell'IVA per conto del socio, oppure **IVA da determinare** |
| **Scadenza**, **Pagato**, **Residuo** | la data della voce, quanto è già pagato e quanto manca |
| **Stato** | **Da pagare**, **Scaduto** (passata la scadenza), **Pagato**, **A debito del socio** |
| **Fatture** | per ogni pagamento: il numero della fattura per conto del socio, la bozza, **Crea la fattura del …**; con **La emette il socio**, **Collega la fattura del socio (…)** oppure **Fattura del socio collegata** |
| **Note** | avvisi: saldo a debito, fattura del socio mancante, termini di pagamento, IVA da determinare |

**Scadenza** e **Pagato** non si vedono subito: aggiungile da **Colonne**.

Per pagare:

1. Nella riga premi **Paga**.
2. Leggi la nota: con **La cooperativa per conto del socio** "Il versamento è un'operazione effettuata: nasce la bozza della fattura per conto del socio (TD01, serie AS)."; con **La emette il socio** "Il socio emette la propria fattura: collegala alla liquidazione entro 12 giorni."
3. Scegli il **Metodo**: **Bonifico**, **Assegno**, **Contanti**, **POS** o **Altro**.
4. Lascia vuoto l'**Importo** per pagare tutto il residuo, oppure indica una parte. Non può superare il residuo.
5. Indica la **Data del pagamento** (non futura) e, se vuoi, il **Riferimento (CRO, assegno)**.
6. Per un socio in regime ordinario compila **Aliquota del socio in regime ordinario**.
7. Premi **Paga**. Compare "Pagamento registrato: bozza di fattura n. … per conto del socio." oppure **Pagamento registrato.**, con gli eventuali avvisi.

Gli amministratori possono pagare le liquidazioni dei soci anche da **Acquisti**, scheda **Pagamenti**, insieme agli altri debiti verso il socio: vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

Per ogni voce puoi scaricare il **Prospetto del socio** della campagna (PDF): conferimenti con kg, resa, categoria, coefficiente, prezzo e valore; valore totale, acconti, ristorni in denaro, dovuto, pagato, da pagare; i versamenti con fattura, imponibile e IVA.

## La fattura per conto del socio

Con la regola **Fattura del conferimento** su **La cooperativa per conto del socio** (valore predefinito), ogni pagamento di un acconto, di un saldo o di un ristorno dei conferimenti crea una bozza di fattura elettronica:

- tipo TD01, emessa dalla cooperativa per conto del socio (cedente il socio, cessionario la cooperativa);
- nella serie AS, unica per tutti i soci;
- una riga per voce pagata; il totale è il pagamento, IVA compresa;
- per un socio in regime speciale, il riferimento ALI-COMP su ogni riga.

La bozza si genera e si invia allo SdI dalla pagina **Fatture elettroniche** (origine **Per conto del socio**): vedi [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/). Lì la generano, la inviano e ne importano le ricevute solo gli amministratori: per l'ufficio le fatture per conto dei soci non compaiono.

Nessuna fattura nasce per un socio **Privato** ("Socio privato: nessuna fattura per suo conto."), per un saldo negativo, né per un ristorno dei servizi (vedi [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/)).

### Creare la fattura dopo il pagamento

Un dato mancante non blocca mai un pagamento già fatto: il pagamento si registra e il programma avvisa "Pagamento registrato senza la fattura per conto del socio: … Creala dopo dalla liquidazione." Le cause tipiche: la percentuale di compensazione mancante, il regime IVA del socio non indicato, l'aliquota del socio ordinario non indicata, il socio forfettario. Se la serie dei soci è disattivata, la causa è "La serie dei soci (AS) non è attiva: un amministratore la attiva in Impostazioni, «Serie dei soci (AS)»" e sotto l'avviso compare il link **Apri la serie dei soci**.

1. Completa il dato mancante: il regime IVA nell'anagrafica del cliente (vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)), oppure la percentuale di compensazione (vedi [Impostare una percentuale di compensazione](/manuale/amministrazione/soglie-normative/#impostare-una-percentuale-di-compensazione)). Per la serie dei soci premi **Apri la serie dei soci**: si apre **Impostazioni** alla sezione **Serie dei soci (AS)**, dove la attivi con un motivo (vedi [Attivare o disattivare la serie dei soci](/manuale/funzioni/vendite/fatture-elettroniche/#attivare-o-disattivare-la-serie-dei-soci)). Poi torna alla scheda **Liquidazioni**.
2. Nella colonna **Fatture** premi **Crea la fattura del …** sul pagamento.
3. Per un socio in regime ordinario indica l'**Aliquota del socio in regime ordinario**.
4. Premi **Crea la bozza**. La nota ricorda: "La fattura totalizza il pagamento (…) e ne scorpora l'IVA."

Se il dato manca ancora, la bozza è rifiutata con la causa, per esempio **Manca la percentuale di compensazione delle olive: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge).** Con la serie dei soci ancora disattivata il rifiuto è "La serie dei soci (AS) non è attiva: un amministratore la attiva in Impostazioni, «Serie dei soci (AS)».", con il link **Apri la serie dei soci**.

### Il socio che fattura da sé

Con **La emette il socio** la cooperativa non crea bozze. Il socio emette la propria fattura per ogni versamento; dopo 12 giorni da un versamento senza fattura collegata la voce mostra "Manca la fattura del socio per il pagamento del …".

Per collegare la fattura del socio al suo pagamento:

1. Registra la fattura ricevuta dal socio in **Acquisti**, scheda **Documenti**, con il socio come **Fornitore** (vedi [Registrare un documento ricevuto](/manuale/funzioni/conto-proprio/fornitori/#registrare-un-documento-ricevuto)).
2. In **Da pagare ai soci**, colonna **Fatture**, premi **Collega la fattura del socio (…)** sul pagamento.
3. In **Documento del socio** scegli la fattura. L'elenco propone i documenti non annullati del socio che non sono già collegati a un pagamento delle liquidazioni della campagna, con tipo, numero, data e totale, e il primo è già scelto. Se il socio non ha documenti da proporre compare "Nessun documento del socio: registralo in Acquisti, scheda Documenti." e **Collega la fattura** resta disattivato.
4. Premi **Collega la fattura**. Compare **Fattura del socio collegata al pagamento.**

La colonna **Fatture** mostra **Fattura del socio collegata** e l'avviso della fattura mancante sparisce.

Una fattura del socio vale per un solo pagamento, e il suo totale deve essere l'importo del pagamento. Il programma rifiuta:

- un documento collegato a un altro pagamento, per esempio di un'altra campagna o collegato nel frattempo da un altro utente: «Il documento è già collegato a un altro pagamento: scegline un altro.»;
- un documento con un totale diverso dall'importo del pagamento: «Il totale del documento (… €) non è quello del pagamento (… €).».

<!-- DA VERIFICARE: scelta provvisoria (services/cooperative_settlement.py:931-939): il totale del documento si confronta con la somma delle imputazioni del pagamento alla voce. Il modulo toglie i documenti collegati ai pagamenti non stornati delle liquidazioni della campagna aperta (SettlementsTab.jsx:111-113, :683); il server controlla ogni pagamento non stornato (cooperative_settlement.py:931-935). Da confermare con il titolare. -->

## IVA della fattura per conto del socio

L'aliquota dipende dal regime IVA del socio, scritto nell'anagrafica del cliente (**Regime IVA**), e dalla regola **Regime IVA della cooperativa**:

| Regime IVA del socio | Aliquota della fattura |
|---|---|
| **Privato** | nessuna IVA, nessuna fattura |
| **Produttore agricolo esonerato** | la percentuale di compensazione delle olive, sempre |
| **Produttore agricolo in regime speciale** | la percentuale di compensazione se la cooperativa è in **Regime speciale (art. 34)** o **Non indicato**; l'aliquota del prodotto, da indicare al pagamento, se è in **Regime ordinario** |
| **Regime ordinario** | l'aliquota del prodotto, da indicare al pagamento |
| **Regime forfettario** | nessuna fattura: "Socio forfettario: la fattura per suo conto non si emette (natura N2.2 da verificare)." |
| **Non indicato** | nessuna fattura finché non indichi il regime |

La regola **IVA del prezzo deliberato** decide come si legge il prezzo del piano:

- **Imponibile, IVA in aggiunta** (valore predefinito): il valore è l'imponibile e al socio si paga valore × (1 + aliquota). Esempio con una percentuale di prova del 6,4 % (quella vera la indica il commercialista): saldo di 1.500,00 €, dovuto 1.596,00 €, fattura con imponibile 1.500,00 € e IVA 96,00 €.
- **IVA compresa**: il dovuto è il valore e la fattura ne scorpora l'IVA.

La finestra di pagamento lo ricorda, per esempio "Prezzo deliberato imponibile (da verificare): valore …, dovuto … con l'IVA al …".


L'aliquota e il modo dell'IVA si fissano sulla voce al primo pagamento che li risolve. Finché il programma non sa l'aliquota, il **Dovuto** è senza IVA ("IVA per conto del socio ancora da determinare: il dovuto è senza IVA finché manca il dato."): completa il dato prima di pagare.

## Stornare un pagamento

Un pagamento a un socio si storna da **Acquisti**, scheda **Pagamenti**, con le regole degli altri pagamenti ai fornitori (vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)). In più:

- serve un amministratore, anche se la regola sugli storni dei pagamenti è aperta all'ufficio;
- lo storno cancella la bozza della fattura per conto del socio;
- se la fattura è già stata generata lo storno è rifiutato: "Il pagamento è in una fattura già generata: prima la nota di credito."

:::caution
Oggi la nota di credito di una fattura per conto del socio non è gestita: un pagamento la cui fattura è già generata non si storna più. Prima di generare la fattura controlla importo e data del pagamento.
:::

## Regole e controlli

- **Prezzo deliberato.** I prezzi li delibera l'organo della cooperativa: il programma li applica, non li calcola come dato contabile (specifica WH-C, §2.2 punto 4).
- **Effettuazione e fattura per conto del socio.** Per l'art. 34 c. 7 del DPR 633/72 (dal 1/1/2027 art. 133 c. 6 del D.Lgs. 10/2026) i passaggi ai soci "si considerano effettuati all'atto del versamento del prezzo" e l'obbligo di fattura "può essere adempiuto dagli enti stessi per conto dei produttori agricoli conferenti", con copia al socio. Per questo ogni versamento, acconti compresi, è un'operazione e ha la sua fattura.
- **Compensazione.** Al socio esonerato (art. 34 c. 6) e al socio in regime speciale verso una cooperativa in regime speciale (art. 34 c. 1) si applica la percentuale di compensazione. La percentuale delle olive non è precaricata: la indica il commercialista e un amministratore la inserisce nel riquadro **Soglie di legge**, dove compare come **Da impostare**. Senza, la fattura non nasce.
- **Da verificare con il commercialista.** Prezzo netto o lordo (**IVA del prezzo deliberato**); regime IVA della cooperativa; serie AS unica o per socio ("Serie … unica per tutti i soci: da verificare con il commercialista."); TD01 o TD02 per gli acconti (il valore predefinito è TD01); effettuazione per il socio ordinario ("Socio in regime ordinario: l'effettuazione al pagamento è da verificare (art. 34 c. 11)."); soci forfettari e senza partita IVA; gestione del saldo negativo.
- **Termine della fattura.** La fattura per conto del socio va emessa entro 12 giorni dal versamento (soglia dei giorni di emissione, la stessa della fattura immediata).
- **Contanti.** Un pagamento in contanti pari o superiore al limite di legge (5.000 €, D.Lgs. 231/2007 art. 49) è rifiutato: "Contanti non ammessi da … € in su."
- **Termini di pagamento.** Quando una voce scade oltre 30 o 60 giorni dal primo conferimento del socio nella campagna compare "Pagamento oltre … giorni dal primo conferimento (D.Lgs. 198/2021, da verificare)." Il D.Lgs. 198/2021, art. 4 c. 1, non prevede eccezioni per le cooperative; se si applichi ai conferimenti liquidati a fine campagna è una domanda aperta. È solo un avviso.
- **Dati personali.** Il prospetto del socio si scarica soltanto, solo dagli amministratori.

### Limiti di oggi

Da sapere finché non saranno risolti:

- più pagamenti parziali della stessa voce scorporano l'IVA ciascuno: la somma degli imponibili può differire di un centesimo per pagamento;
- l'aliquota del socio si fissa al primo pagamento e non cambia per i pagamenti successivi della stessa voce;
- l'ufficio non vede in **Acquisti** i pagamenti che liquidano i soci (scelta da confermare con il titolare);
- i saldi negativi e i ristorni dei soci del servizio non hanno IVA né fattura: la nota di variazione (TD04) si prepara a mano.

## Problemi frequenti

**"Manca la resa: le olive non sono ancora molite."** Il metodo **Per resa (kg di olio)** o **Per qualità** richiede la molitura della partita del socio. Aspetta la molitura o usa **Per kg di olive**.

**"La partita è cumulativa: la resa del socio non esiste."** La partita contiene olive di più fornitori. Per i metodi sull'olio le partite proprie devono essere di un solo socio.

**"Il prezzo a qualità richiede l'analisi dell'olio."** Registra l'analisi della partita in [Qualità](/manuale/funzioni/molitura/qualita/).

**"L'acidità … è fuori dalla griglia."** L'acidità supera l'ultima fascia della griglia: aggiungi una fascia con **Modifica i prezzi**.

**"Il piano è approvato: non si modifica, si rettifica."** Usa **Rettifica**.

**"Il socio ha liquidazioni con l'altro modo dell'IVA del prezzo: stornale o ripristina il modo."** La regola **IVA del prezzo deliberato** è cambiata mentre il socio aveva acconti: ogni socio resta con un solo modo nella campagna.

**"Il saldo è a debito del socio: non si paga."** Il saldo è negativo; il conguaglio è da gestire con il commercialista.

**"Nel frattempo è cambiato un socio della liquidazione: riprova."** Un altro utente ha modificato i dati di un socio durante l'approvazione. Ripeti **Approva**.

**"Il documento è già collegato a un altro pagamento: scegline un altro."** La fattura del socio scelta è già la fattura di un altro versamento. Ogni versamento ha la sua fattura: chiedi al socio quella giusta, registrala in **Acquisti**, scheda **Documenti**, e collegala.

**"Il totale del documento (… €) non è quello del pagamento (… €)."** Il totale della fattura del socio, il primo importo, non è l'importo pagato con quel versamento, il secondo. Controlla il documento registrato in **Acquisti**, scheda **Documenti**: se l'hai registrato male, annullalo e registralo di nuovo; se la fattura del socio è sbagliata, chiedine una corretta.

## Vedi anche

- [Conferimenti, impegni e prevalenza](/manuale/funzioni/conto-proprio/cooperativa-conferimenti/)
- [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/)
- [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)
- [Acquisti](/manuale/funzioni/conto-proprio/acquisti/): pagamenti ai fornitori e loro storno
- [Soglie normative](/manuale/amministrazione/soglie-normative/)
- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/): le regole

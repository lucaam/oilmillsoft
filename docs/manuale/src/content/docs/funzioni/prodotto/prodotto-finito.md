---
title: Prodotto finito
description: Confezionare l'olio del frantoio, tenere il magazzino delle confezioni, registrare omaggi, resi, rotture, svuotamenti e vendite con DDT.
sidebar:
  order: 2
---
<!-- uc: UC-PRO-04, UC-PRO-02 -->


La pagina **Prodotto finito** serve per l'olio confezionato del frantoio, cioè l'olio di proprietà del frantoio e non dei clienti.
Raccoglie quattro schede:
- **Articoli**: i prodotti in vendita, con i dati dell'etichetta;
- **Testi e modelli**: le diciture di legge e l'impaginazione delle etichette;
- **Magazzino**: i lotti del frantoio con le confezioni in giacenza e i loro movimenti;
- **Stampe**: le etichette stampate dai lotti.

Questa pagina descrive il magazzino. Articoli, testi, modelli e stampe sono in [Etichette](/manuale/funzioni/prodotto/etichette/).
Le confezioni dei clienti (olio in deposito confezionato su richiesta) non entrano in questo magazzino: si gestiscono in [Confezionamento](/manuale/funzioni/prodotto/confezionamento/).

Dal menu, in **Cantina e produzione**, apri **Prodotto finito**, poi la scheda **Magazzino**.

<!-- screenshot: products-magazzino | /products?tab=stock | office | Lotti del frantoio con la giacenza per formato -->

![Lotti del frantoio con la giacenza per formato](../../../../assets/screenshot/products-magazzino.png)

## Chi può fare cosa

La pagina è del personale d'ufficio: **Tablet**, **Mulettista** e **Visualizzatore** non la vedono.

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Consultare articoli, testi, modelli, magazzino e stampe | sì | sì | sì |
| Registrare un lotto del frantoio | sì | sì | sì |
| Stampare il cartello e registrare l'etichettatura di un lotto L1 | sì | sì | sì |
| Registrare uscite al punto vendita, svuotamenti e resi | sì | sì | sì |
| Registrare omaggi e rotture | sì | sì | solo se la regola **Possono rettificare** è **Anche l'ufficio** |
| Vendere confezioni con un DDT | sì | sì | sì |
| Stornare un movimento del magazzino o un lotto del frantoio | sì | sì | solo se la regola **Possono rettificare** è **Anche l'ufficio** |
| Annullare il DDT di una vendita (da **Confezionamento**) | sì | sì | no |
| Cambiare le regole delle etichette e della TMC | sì | sì | no |

La regola **Possono rettificare** sta nella scheda **Giacenze** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/). Per impostazione predefinita solo gli amministratori stornano e registrano omaggi e rotture: confezioni che escono senza un destinatario né un documento, come le perdite degli altri magazzini. Senza la regola, in **Tipo** l'ufficio non trova **Omaggio** e **Rottura**.

Tutte le operazioni richiedono la rete: senza connessione i pulsanti restano disattivati (vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

## Confezionare l'olio del frantoio

Un lotto del frantoio nasce dall'olio di proprietà del frantoio in una botte. Quell'olio arriva da molenda, molitura in conto proprio o acquisti di sfuso (vedi [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/) e [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)).

1. Nella scheda **Magazzino** scegli **Nuovo lotto del frantoio**. Si apre **Confezionamento di olio del frantoio**.
2. In **Botte** scegli la botte. L'elenco mostra solo le botti con olio del frantoio, con i kg disponibili. Se non ce ne sono, compare **Nessuna botte con olio del frantoio.**
3. In **Olio sfuso** scrivi i kg che escono dalla botte, al massimo con due decimali.
4. In **Categoria** scegli **Olio extra vergine di oliva**, **Olio di oliva vergine** o **In attesa di classificazione**.
5. Controlla **Origine dell'olio**: il programma propone l'origine predefinita delle regole del registro SIAN, di solito 1 - Italia. Le origini DOP/IGP (12, 13 e 14) non sono nell'elenco: se l'origine predefinita è una di queste, il programma propone la prima delle altre. Scegline un'altra se l'olio ha un'origine diversa. Per una botte di olio DOP/IGP il campo non c'è: il lotto prende l'origine 13 ("atto a divenire"), oppure 12 se la botte ha la certificazione C9.
6. In **Confezioni** scrivi quante confezioni hai riempito per ogni formato. Sotto compare il totale dei litri.
7. Controlla **TMC**. Il programma propone la data di oggi più i mesi delle regole (il valore predefinito è 18). Puoi cambiarla anche dopo, fino alla prima stampa delle etichette del lotto (vedi [Etichette](/manuale/funzioni/prodotto/etichette/#la-tmc-e-i-valori-massimi-del-lotto)).
8. Compila **Campagna di raccolta** (per esempio `2026/2027`) solo se tutto l'olio del lotto viene da quella raccolta.
9. Lascia acceso **Etichettato (L); spento: L1, da etichettare dopo** se le confezioni sono già etichettate. Spegnilo se le etichetti dopo: il lotto L1 ha bisogno del cartello finché resta senza etichetta (vedi [Etichettare un lotto L1](#etichettare-un-lotto-l1)).
10. Scegli **Registra il lotto**. Con un olio **In attesa di classificazione** il programma chiede una conferma: in fondo al modulo compare **Avvisi** e il pulsante diventa **Conferma e registra**. Leggi l'avviso e scegli **Conferma e registra**. Il pulsante si attiva 600 millisecondi dopo la comparsa dell'avviso, e Invio non conferma: riporta in vista l'avviso.

Il programma:
- assegna il numero di lotto con il formato delle regole del confezionamento, con la stessa numerazione dei lotti dei clienti;
- scarica i kg dalla botte;
- carica in magazzino le confezioni di ogni formato;
- prepara nel [registro SIAN](/manuale/funzioni/sian/registro/) la bozza L (lotto etichettato) o L1 (lotto senza etichetta).

Il lotto compare nell'elenco con l'operazione (L o L1), la data di confezionamento, la categoria, la TMC e la giacenza per formato. Il segno **A freddo** indica che l'olio aveva la qualifica "a freddo" nella botte al momento del confezionamento (vedi [Qualità](/manuale/funzioni/molitura/qualita/)). Il segno **In attesa di classificazione** indica un lotto registrato con quella categoria: non si regala, non si vende e non va al punto vendita finché non prende la categoria dalla classificazione della botte (vedi [Regole e controlli](#regole-e-controlli)).

Se il lotto viene registrato con degli avvisi (densità fuori intervallo, provenienza mista, TMC lunga), la scheda li mostra sotto **Lotto ... registrato.** Leggili prima di chiudere.

:::note
Il lotto del frantoio si registra sempre con la data e l'ora di oggi.
:::

## Stampare il cartello di un lotto L1

Le confezioni senza etichetta che restano in giacenza devono avere esposto il cartello del lotto (guida SIAN v6, p. 81).

1. Nel menu della riga del lotto L1 scegli **Cartello del lotto**.
2. Stampa il PDF che si apre e appendilo alle confezioni.

La voce c'è finché il lotto non è etichettato e ha confezioni in magazzino. Il contenuto del cartello è quello descritto in [Confezionamento](/manuale/funzioni/prodotto/confezionamento/#stampare-il-cartello-del-lotto).

## Etichettare un lotto L1

Registra l'etichettatura quando hai messo l'etichetta sulle confezioni di un lotto L1.

1. Nel menu della riga del lotto scegli **Etichettato il…**. Si apre **Etichettatura del lotto … (L2)**.
2. In **Data dell'etichettatura** lascia oggi o indica il giorno. Non può essere futura né precedere il confezionamento. Oltre il termine di registrazione SIAN scrivi anche il **Motivo del ritardo**.
3. Scegli **Registra l'etichettatura**.

Il lotto mostra "Etichettato il 03/12/2026" e il programma prepara nel [registro SIAN](/manuale/funzioni/sian/registro/) la bozza L2. Da quel momento le confezioni possono uscire dal magazzino e il cartello non serve più.

**Etichettato il…** c'è solo per un lotto L1 non ancora etichettato e non stornato, con confezioni in magazzino.

## Registrare un movimento del magazzino

1. Nella riga del lotto scegli **Registra movimento**. Si apre **Movimento del lotto ...**.
2. In **Tipo** scegli il movimento (tabella sotto). Sotto il campo compare cosa registra.
3. In **Formato** scegli il formato. Sotto compare **Disponibili: ...**.
4. In **Confezioni** scrivi il numero. Sotto compaiono i litri.
5. Compila i campi del tipo scelto (tabella sotto).
6. In **Motivo** scrivi la causa, da 10 a 200 caratteri. È obbligatorio per svuotamento, rottura e reso, facoltativo per gli altri. Non scrivere dati personali.
7. Scegli **Registra**. Compare **Movimento registrato.**

| Tipo | Quando | Campi in più | Riga SIAN preparata |
|---|---|---|---|
| **Omaggio** | confezioni regalate | nessuno | S6 |
| **Punto vendita aziendale** | confezioni portate a un punto vendita del frantoio | nessuno | S9 |
| **Svuotamento in botte** | confezioni riversate in una botte come sfuso | **Nella botte** | X |
| **Rottura** | confezioni rotte | nessuno | bozza senza codice |
| **Reso** | confezioni restituite | **Cliente che restituisce (facoltativo)**, **DDT del cliente**, **Data del DDT** | C8 |
| **Vendita con DDT** | vendita all'ingrosso | **Acquirente** | S1, S2 o S3, dal DDT |

Per un lotto in attesa di classificazione o di olio lampante **Tipo** non offre **Omaggio**, **Punto vendita aziendale** né **Vendita con DDT**, e propone **Svuotamento in botte**.

La vendita è descritta nella sezione successiva.

### Svuotamento in botte

L'olio delle confezioni torna sfuso nella botte scelta.
- I kg caricati nella botte sono i litri delle confezioni per la densità del lotto.
- L'olio porta con sé la provenienza del lotto: biologico, DOP/IGP e denominazione.
- Quando lo svuotamento chiede una conferma, in fondo al modulo compare **Avvisi**, con una riga per ogni caso, e il modulo lo porta in vista:
  - "La botte contiene olio di provenienza diversa (BIO, DOP/IGP): confermando, la botte perde il biologico o la DOP/IGP.": dopo lo svuotamento la botte perde la qualifica biologica o DOP/IGP e nel registro SIAN nasce la riga del cambio (N o O1) da registrare;
  - "La botte contiene olio di un'altra categoria: conferma lo svuotamento del lampante.": un lotto lampante va in una botte che ha olio di un'altra categoria. Dopo lo svuotamento compare "La botte ha ora olio di più categorie: omogeneizzala con un'operazione O1 (cambio di categoria).", e il cambio di categoria si registra dalla [Classificazione](/manuale/funzioni/sian/classificazione/).

  Il pulsante in fondo al pannello, al posto di **Registra**, diventa **Conferma lo svuotamento**: sceglilo per procedere. La conferma vale per tutte le righe. Il pulsante si attiva 600 millisecondi dopo la comparsa degli avvisi, e Invio non conferma: riporta in vista gli avvisi.
- L'olio svuotato perde sempre la qualifica "a freddo".

Se la regola delle botti con provenienza mista è "solo avviso", lo svuotamento passa senza conferma (scheda **Giacenze** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/)).

### Reso

Le confezioni rese entrano in quarantena: restano nella giacenza del lotto ma non si possono vendere.
- Per il reso di un cliente all'ingrosso, scegli il cliente e indica il numero e la data del suo DDT: il C8 li riporta.
- Senza documento il C8 riporta "vedi note".
- Se scrivi il numero del DDT devi indicare anche il cliente.

Le confezioni in quarantena si rimettono in vendita dalla pagina **Banco**, scheda **Chiusura**, con **Rimetti in vendita** (vedi [Banco](/manuale/funzioni/vendite/banco/)).

### Rottura

Il codice SIAN della rottura di confezionato non è ancora stabilito (domanda aperta all'ICQRF). Il programma prepara una bozza senza codice: chi conferma il registro SIAN lo sceglie.

## Vendere confezioni con un DDT

1. Nella riga del lotto scegli **Registra movimento**.
2. In **Tipo** scegli **Vendita con DDT**.
3. Scegli **Formato** e **Confezioni**.
4. In **Acquirente** scegli il cliente dall'anagrafica.
5. Scegli **Registra**. Compare **DDT ... emesso.**, con gli eventuali avvisi del DDT: per esempio "Il cliente non ha un indirizzo: il DDT lo riporta vuoto.".

Il programma emette il DDT con la data di oggi e la causale "Vendita olio confezionato", e scarica le confezioni dal magazzino. Nel registro SIAN prepara la riga S1, S2 o S3 in litri con il lotto, secondo il paese dell'acquirente: Italia, Unione Europea o fuori UE.

Il DDT si stampa dalla pagina **Confezionamento**, scheda **DDT**. Da lì gli amministratori lo annullano: le confezioni tornano in magazzino. Un DDT citato da una fattura elettronica non si annulla finché la fattura non è eliminata o stornata con la nota di credito (vedi [Annullare un DDT](/manuale/funzioni/prodotto/confezionamento/#annullare-un-ddt)).

Da questa scheda una vendita ha un solo lotto e un solo formato, con la data di oggi.

La vendita al consumatore con il documento commerciale si fa dal [Banco](/manuale/funzioni/vendite/banco/).

## Consultare e stornare i movimenti

1. Nella riga del lotto scegli **Storico**. Sotto l'elenco compare **Movimenti del lotto ...**, con data, tipo, formato, confezioni (+ in entrata, − in uscita), litri e botte o DDT. Se lo storico non si legge compare l'errore con **Riprova**.
2. Per annullare un movimento sbagliato scegli **Storna** sulla sua riga.
3. In **Motivo dello storno** scrivi la causa, da 10 a 200 caratteri.
4. Scegli **Storna**. Compare **Movimento stornato.**

Lo storno registra il movimento opposto: il movimento originale resta, con il segno **Stornato**.

**Storna** compare solo per omaggi, uscite al punto vendita, svuotamenti, rotture e resi registrati da questa scheda. Gli altri movimenti si annullano dall'operazione che li ha creati:
- **Produzione**: si annulla solo stornando il lotto (sezione successiva);
- **Vendita (DDT)**: si annulla il DDT in **Confezionamento**;
- vendite e resi al banco: dalla pagina **Banco**.

## Stornare un lotto del frantoio

Storna un lotto registrato per errore: botte, kg, categoria o confezioni sbagliati.

1. Storna prima gli altri movimenti del lotto (omaggi, uscite al punto vendita, svuotamenti, rotture, resi, vendite al banco) e fai annullare il DDT delle sue vendite.
2. Nel menu della riga del lotto scegli **Storna il lotto**.
3. Scrivi il **Motivo**, da 10 a 200 caratteri, e conferma con **Storna il lotto**.

Compare "Lotto … stornato.". L'olio torna sfuso nella botte del frantoio, le confezioni escono dal magazzino e il lotto sparisce dall'elenco. Nel registro SIAN la bozza L (o L1, con la sua L2) si annulla; una riga già inviata riceve la rettifica di annullamento. Il numero del lotto non si riusa: registra di nuovo il lotto giusto.

Il programma rifiuta lo storno se:
- il lotto ha altri movimenti del magazzino: "Il lotto ha movimenti del magazzino: stornali prima.";
- il lotto è in un DDT emesso: "Il lotto è in un DDT emesso: annulla prima il DDT.";
- la botte non ha più posto per l'olio.

**Storna il lotto** compare solo a chi può rettificare, secondo la regola **Possono rettificare**, e solo per un lotto senza DDT.

## Regole e controlli

- **Solo l'olio del frantoio.** Il magazzino contiene solo i lotti del frantoio. Un lotto di un cliente è rifiutato: "Il lotto è di un cliente: non è nel magazzino del frantoio."
- **Giacenza mai negativa.** Un'uscita non supera le confezioni disponibili del formato. Le disponibili escludono quelle in quarantena e quelle prenotate dalle bozze del banco. Il messaggio è "Il lotto ha solo ... confezioni disponibili."
- **Reso non oltre l'uscito.** Un reso non supera le confezioni uscite dal frantoio (vendite, omaggi, punto vendita, banco) meno quelle già rese.
- **Lotto L1.** Le confezioni non etichettate (L1) non escono dal frantoio finché non sono etichettate (guida SIAN v6, p. 81). Omaggio, punto vendita, vendita e banco sono rifiutati: "Le confezioni del lotto non sono etichettate: registra prima l'etichettatura." Rottura e svuotamento restano possibili. Dopo **Etichettato il…** le confezioni escono come quelle di un lotto L.
- **DOP/IGP sempre etichettato.** Un olio DOP/IGP non si confeziona come L1 (guida SIAN v6, p. 105): spegnere **Etichettato (L); spento: L1, da etichettare dopo** è rifiutato.
- **Olio lampante.** Non si confeziona. Un lotto in attesa che la classificazione della botte rende lampante non si regala, non si vende e non va al punto vendita aziendale, che lo venderebbe al dettaglio: **Tipo** non offre **Omaggio**, **Punto vendita aziendale** né **Vendita con DDT** e il banco non lo propone. Anche il server lo rifiuta, con «Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.», per esempio con il modulo aperto prima della classificazione. Restano possibili svuotamento, rottura e reso, e un'uscita al punto vendita registrata prima si storna come le altre.
  <!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 11): il lampante non si vende e non si regala: bloccato su vendita con DDT, omaggio, punto vendita aziendale (#62) e banco (services/finished_goods.py:185-196, require_classified). La UI non offre Omaggio, Punto vendita aziendale e Vendita con DDT per il lampante (CLASSIFIED_ONLY_KINDS, labelsModel.js:31; StockTab.jsx:270). -->
- **In attesa di classificazione.** Si confeziona solo con una conferma, perché la regola è una domanda aperta all'ICQRF. L'olio in attesa di classificazione è olio non ancora messo in commercio (guida SIAN v6, §7.7, p. 56): per decisione del titolare non si vende mai. Il lotto quindi non si regala, non si vende e non va al punto vendita aziendale: nella scheda **Magazzino** ha il segno **In attesa di classificazione**, il movimento non offre **Omaggio**, **Punto vendita aziendale** né **Vendita con DDT**, il banco non lo propone e la stampa dell'etichetta completa di un articolo è rifiutata. Il controllo è anche nel server: un omaggio, un'uscita al punto vendita o una vendita con DDT di quel lotto è rifiutato con «Il lotto … è in attesa di classificazione: non si vende, non si regala e non va al punto vendita.», e il DDT rifiutato non consuma il numero. Anche il [banco](/manuale/funzioni/vendite/banco/#cosa-si-vende-e-cosa-no) rifiuta il lotto. Restano possibili svuotamento, rottura e reso. Conviene classificare l'olio prima di confezionarlo.
- **La classificazione della botte aggiorna il lotto.** Quando classifichi l'olio del frantoio di una botte (O0, vedi [Classificazione](/manuale/funzioni/sian/classificazione/#classificare-lolio)), i lotti del frantoio in attesa confezionati da quella botte prendono la nuova categoria. Vale per i lotti non stornati confezionati dopo l'ultimo carico della botte e non oltre il giorno della classificazione: un lotto confezionato prima di un carico successivo contiene olio diverso da quello analizzato e resta in attesa. La classificazione lo dice nel suo esito, per esempio "Un lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.". Il cambio resta nel registro delle attività. Lo storno della classificazione riporta in attesa i lotti che quella classificazione aveva aggiornato, se non sono stornati e hanno ancora quella categoria: da quel momento non si regalano e non si vendono più. Un lotto della botte passato a quella categoria senza il collegamento alla classificazione resta com'è, e lo storno lo segnala con il codice del lotto: "Il lotto … non torna in attesa di classificazione: controllane la categoria." (vedi [Stornare una classificazione](/manuale/funzioni/sian/classificazione/#stornare-una-classificazione)). Un lotto rimasto in attesa si corregge solo stornandolo, finché non ha altri movimenti (vedi [Stornare un lotto del frantoio](#stornare-un-lotto-del-frantoio)), e registrandolo di nuovo.
  <!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 9): allo storno della classificazione i lotti tornano «in attesa»; quelli che la classificazione non raggiunge restano «in attesa», con un avviso, finché non si classificano (services/bottling.py:1216-1235, restore_pending_lots; services/sian/classifications.py:157-158; avviso pending_lots_not_reclassified, testo sian.classifications.pending_lots_left, SianClassificationsTab.jsx:225, SianClassifyFlyout.jsx:121). -->
- **Origine.** Le origini 12, 13 e 14 sono dei lotti DOP/IGP: per un lotto da una botte senza certificazione DOP/IGP il modulo non le offre, nemmeno quando una di loro è l'origine predefinita delle regole. Il lotto da una botte DOP/IGP prende l'origine dal programma (vedi [Biologico e DOP/IGP](/manuale/funzioni/prodotto/confezionamento/#biologico-e-dopigp)). Se un amministratore cambia l'origine predefinita in una DOP/IGP mentre il modulo è aperto, la registrazione è rifiutata e sotto **Origine dell'olio** compare «Scegli l'origine del lotto: quella predefinita delle regole (DOP/IGP) non vale per questa botte.»: controlla l'origine e registra di nuovo, il modulo invia quella scelta.
- **TMC.** Deve seguire il giorno del confezionamento. Una TMC oltre i mesi di avviso delle regole (il valore predefinito è 24) dà solo un avviso: la L. 9/2013 art. 7 non fissa un massimo. I 18 mesi proposti sono una prassi, non un limite di legge. Dopo la prima stampa delle etichette del lotto la TMC non cambia più: nel modulo della stampa **TMC del lotto** è in sola lettura.
- **Campagna di raccolta.** Si scrive `AAAA/AAAA` con due anni consecutivi. È una tua dichiarazione: indicala solo se il lotto viene al 100 % da quella raccolta (L. 9/2013 art. 7 c. 3). È distinta dalla campagna SIAN, che va dal 1/7 al 30/6.
- **Movimenti datati.** Un movimento non precede il confezionamento del lotto e non è nel futuro.
- **Dati del frantoio per il DDT.** Senza ragione sociale, sede legale e partita IVA il DDT non si emette: "Mancano i dati del frantoio (...): completali nelle Impostazioni." Li inseriscono gli amministratori in [Impostazioni](/manuale/amministrazione/impostazioni/).
- **Registro SIAN.** Ogni lotto e ogni movimento prepara una bozza nel [registro SIAN](/manuale/funzioni/sian/registro/): va rivista e confermata entro il termine di registrazione.

:::caution
Lo storno dello svuotamento riprende l'olio dalla botte. Se quell'olio è già uscito, lo storno è rifiutato per giacenza insufficiente.
:::

## Problemi frequenti

**Il lotto non compare in Botte.** La botte non contiene olio del frantoio. Controlla le giacenze per proprietario in [Botti](/manuale/funzioni/molitura/botti/).

**"Giacenza insufficiente: disponibili ..." registrando il lotto.** I kg di **Olio sfuso** superano l'olio del frantoio nella botte. Correggi i kg o scegli un'altra botte.

**"Un olio ... non si confeziona senza etichetta (TL1)".** La botte contiene olio DOP/IGP. Accendi **Etichettato (L); spento: L1, da etichettare dopo**.

**"Origini del lotto non caricate: riprova per scegliere l'origine."** Il programma non è riuscito a leggere le origini, di solito per la rete, e il campo **Origine dell'olio** non compare. Per una botte senza certificazione il lotto non si registra finché le origini non arrivano: premi **Riprova** sotto il messaggio, con la rete.

**"Le confezioni del lotto non sono etichettate".** Il lotto è un L1. Le confezioni escono solo dopo l'etichettatura: registrala con **Etichettato il…** (vedi [Etichettare un lotto L1](#etichettare-un-lotto-l1)).

**In Tipo non compaiono Omaggio, Punto vendita aziendale e Vendita con DDT.** Il lotto ha il segno **In attesa di classificazione**. Registra l'analisi dell'olio in [Qualità](/manuale/funzioni/molitura/qualita/) e classifica l'olio del frantoio della botte in [Classificazione](/manuale/funzioni/sian/classificazione/#classificare-lolio): il lotto prende la categoria se è stato confezionato dopo l'ultimo carico della botte e non oltre il giorno della classificazione. Altrimenti storna il lotto (vedi [Stornare un lotto del frantoio](#stornare-un-lotto-del-frantoio)) e registralo di nuovo con la categoria giusta.

**"Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita."** La classificazione della botte ha reso lampante l'olio del lotto. Il lotto resta al frantoio: riversalo in una botte con **Svuotamento in botte**, oppure, se la classificazione era sbagliata, falla stornare: il lotto torna in attesa.

**"Il proprietario non ha olio in questa botte in quella data." classificando l'olio.** Alla fine del giorno della classificazione il frantoio non ha olio in quella botte, per esempio perché il lotto l'ha confezionato tutto: la classificazione non si registra e il lotto resta in attesa. Storna il lotto, classifica l'olio tornato nella botte e registra di nuovo il lotto con la categoria giusta.

**"Il lotto ha movimenti del magazzino: stornali prima."** Stornando un lotto, restano movimenti del lotto oltre alla produzione. Stornali da **Storico**, poi storna il lotto.

**"Questo movimento si annulla dall'operazione che lo ha generato."** Il movimento è una produzione, una vendita con DDT o una vendita al banco: annullalo dalla sua operazione (vedi [Consultare e stornare i movimenti](#consultare-e-stornare-i-movimenti)).

**Il reso non è vendibile.** I resi restano in quarantena: rimettili in vendita dal [Banco](/manuale/funzioni/vendite/banco/).

## Vedi anche

- [Etichette](/manuale/funzioni/prodotto/etichette/): articoli, testi, modelli e stampe.
- [Confezionamento](/manuale/funzioni/prodotto/confezionamento/): formati, lotti dei clienti, DDT.
- [Banco](/manuale/funzioni/vendite/banco/): vendita al consumatore e resi in quarantena.
- [Registro SIAN](/manuale/funzioni/sian/registro/).
- [Botti](/manuale/funzioni/molitura/botti/).
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

---
title: Confezionamento
description: Confezionare su richiesta l'olio in deposito dei clienti, assegnare il lotto e restituirlo con il DDT.
sidebar:
  order: 1
---
<!-- uc: UC-PRO-01, UC-PRO-02 -->


Il cliente lascia l'olio in [conto deposito](/manuale/riferimento/glossario/) nelle botti del
frantoio e chiede di confezionarlo: per esempio 30 latte da 5 L. In questa pagina registri la
richiesta, il confezionamento con il suo lotto e il documento di trasporto (DDT) con cui
restituisci le confezioni. La usa il personale d'ufficio. Dal menu, in **Cantina e produzione**, apri **Confezionamento**.

Il percorso di una richiesta:

1. La richiesta: formati e quantità che il cliente vuole. Non muove olio.
2. Il confezionamento (TL): scarichi i kg di sfuso dalla botte del cliente e registri le
   confezioni ottenute. Il programma assegna un lotto unico.
3. Il DDT: restituisci al cliente le confezioni del lotto, tutte o in più volte.
4. La chiusura: quando ogni lotto è stato restituito per intero, la richiesta si chiude.

La pagina ha tre schede: **Richieste**, **DDT** e **Formati**. Le operazioni che scrivono dati
richiedono la connessione al server (vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

<!-- screenshot: bottling-richieste | /bottling | office | Elenco delle richieste di confezionamento con i litri attesi e restituiti -->

![Elenco delle richieste di confezionamento con i litri attesi e restituiti](../../../../assets/screenshot/bottling-richieste.png)

## Chi può fare cosa

La pagina è del personale d'ufficio: **Tablet**, **Mulettista** e **Visualizzatore** non la
vedono.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere richieste, lotti, DDT e formati | Sì | Sì | Sì |
| Registrare, modificare, annullare e chiudere una richiesta | Sì | Sì | Sì |
| Registrare un confezionamento (TL o TL1) e l'etichettatura (TL2) | Sì | Sì | Sì |
| Stampare il cartello di un lotto | Sì | Sì | Sì |
| Stornare un confezionamento | Sì | Sì | Solo se le regole lo consentono |
| Emettere e stampare un DDT | Sì | Sì | Sì |
| Annullare un DDT | Sì | Sì | No |
| Creare, modificare ed eliminare i formati | Sì | Sì | No |
| Cambiare le regole del confezionamento | Sì | Sì | No |
| Inserire i dati del frantoio stampati sul DDT | Sì | Sì | No |

Lo storno di un confezionamento segue la regola **Possono rettificare** della scheda
**Giacenze** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/):
il valore predefinito è **Solo gli amministratori**; il titolare può scegliere **Anche l'ufficio**.

## Registrare una richiesta

Una richiesta riguarda un solo cliente. Puoi registrarla dal suo conto deposito o da questa
pagina.

### Dal conto deposito del cliente

1. Dal menu, in **Clienti e vendite**, apri **Clienti** e apri il cliente con **Modifica**.
2. Scegli la scheda **Conto deposito**: vedi la giacenza del cliente per botte.
3. Premi **Confeziona**. Si apre **Nuova richiesta di confezionamento** con il cliente già
   indicato.
4. In **Formati e quantità** scrivi il numero di confezioni per ogni formato. **Litri attesi**
   si aggiorna mentre scrivi: confezioni × capacità.
5. Se vuoi, scegli la **Botte preferita** tra quelle del deposito e scrivi le **Note**.
6. Premi **Registra la richiesta**.

### Dalla pagina Confezionamento

1. Nella scheda **Richieste** premi **Nuova richiesta**.
2. Scegli il **Cliente**, poi compila formati, botte e note come sopra.
3. Premi **Registra la richiesta**.

Compare "Richiesta n. 12 registrata." e si apre la richiesta. Se il cliente non ha olio in
deposito ricevi l'avviso "Il cliente non ha olio in deposito: la giacenza si verifica al
confezionamento.": la richiesta si registra lo stesso.

La **Botte preferita** è facoltativa: la botte vera si sceglie al confezionamento, ed è lì che
il programma controlla la giacenza. Nelle note non scrivere dati personali.

## Modificare o annullare una richiesta

Nella scheda **Richieste** premi **Apri** sulla riga della richiesta.

- **Modifica i formati**: cambia formati, quantità, botte preferita e note. Il pulsante c'è solo
  finché la richiesta non ha alcun confezionamento, nemmeno stornato. Dopo il salvataggio puoi
  annullare la modifica con il pulsante **Annulla ultima azione** della barra in alto, che dice
  "Ripristina i formati della richiesta n. 12".
- **Annulla la richiesta**: c'è finché la richiesta non ha confezionamenti validi. Scrivi il
  **Motivo** (da 10 a 200 caratteri) e conferma. Annullare non muove olio.

Una richiesta annullata resta nell'elenco con lo stato **Annullata**.

## Registrare un confezionamento

Registra il confezionamento a lavoro fatto, con i kg misurati in uscita dalla botte e le
confezioni davvero ottenute.

1. Apri la richiesta e premi **Registra confezionamento**.
2. In **Botte** scegli la botte da cui hai scaricato l'olio. L'elenco mostra solo le botti dove
   il cliente ha olio, con la sua giacenza ("Giacenza del cliente: 500,00 kg").
3. In **Kg di sfuso scaricati** scrivi i kg misurati, al massimo con due decimali.
4. In **Confezioni ottenute** correggi il numero di confezioni per formato: il programma
   propone le quantità della richiesta.
5. Controlla **Litri ottenuti** e **Densità implicita (kg/L)**.
6. In **Data del confezionamento** lascia oggi o indica il giorno in cui hai confezionato.
   Oltre il termine di registrazione SIAN compare anche **Motivo del ritardo**: compilalo.
7. Controlla la **Categoria dell'olio**. Scelta la botte, il programma propone la categoria che il
   registro SIAN ha per l'olio del cliente in quella botte e la scrive sotto il campo, per esempio
   "Nel registro SIAN: Olio di oliva vergine". Se il cliente ha più categorie nella botte propone
   quella con più kg. Se il registro non risponde, o se l'olio è lampante, propone **Olio extra
   vergine di oliva**: **Olio di oliva lampante (non confezionabile)** compare nell'elenco ma non si
   sceglie. Cambiala se l'olio confezionato è un altro: la categoria che scegli tu resta anche se
   poi cambi botte, e il lotto nasce con quella.
8. Controlla **Origine dell'olio**: il programma propone l'origine predefinita delle regole del
   registro SIAN, di solito 1 - Italia. Le origini DOP/IGP (12, 13 e 14) non sono nell'elenco: se
   l'origine predefinita è una di queste, il programma propone la prima delle altre. Scegline
   un'altra se l'olio ha un'origine diversa. Per una botte di olio DOP/IGP il campo non c'è: l'origine la assegna il programma
   (vedi [Biologico e DOP/IGP](#biologico-e-dopigp)).
9. Lascia acceso **Confezioni etichettate (TL)** se hai messo l'etichetta con il lotto su ogni
   confezione. Spegnilo se le confezioni restano senza etichetta (TL1).
10. Compila **Da consumarsi preferibilmente entro**: il modulo lo lascia vuoto, ma senza il lotto non
   ha l'etichetta. Puoi indicarlo anche dopo, fino alla prima stampa delle etichette del lotto (vedi
   [Termine minimo e campagna di raccolta](#termine-minimo-e-campagna-di-raccolta)).
   Se vuoi, compila **Campagna di raccolta** (nella forma 2026/2027) e **Note**.
11. Premi **Registra il confezionamento**.

Compare "Lotto assegnato: L26-0007" con i litri e la densità. Per un lotto senza etichetta compare
anche "Stampa il cartello del lotto dalla richiesta.". Il programma:

- scarica i kg dalla giacenza del cliente in quella botte (nel conto deposito il movimento è
  **Scarico per confezionamento**, con il lotto come riferimento);
- prepara la bozza del TL (o del TL1) nel [Registro SIAN](/manuale/funzioni/sian/registro/);
- mostra il lotto nella richiesta, con le confezioni da restituire per formato.

Esempio: 137,40 kg scaricati, 30 latte da 5 L. Litri ottenuti 150,00 L, densità 0,9160.

Una richiesta può avere più confezionamenti: ognuno ha il suo lotto, una sola botte e un solo
giorno.

<!-- screenshot: bottling-confezionamento | /bottling | office | Registrazione di un confezionamento con l'anteprima di litri e densità -->

![Registrazione di un confezionamento con l'anteprima di litri e densità](../../../../assets/screenshot/bottling-confezionamento.png)

## Etichettare un lotto confezionato senza etichetta

Un lotto registrato senza etichetta (TL1) ha il pulsante **Etichettato il…** finché ci sono
confezioni del lotto ancora in frantoio.

1. Apri la richiesta e, sul lotto, premi **Etichettato il…**. Si apre **Etichettatura del lotto
   … (TL2)**.
2. In **Data dell'etichettatura** lascia oggi o indica il giorno. Non può essere futura né
   precedere il confezionamento. Oltre il termine di registrazione SIAN scrivi anche il **Motivo del
   ritardo**.
3. Premi **Registra l'etichettatura**.

Il lotto mostra "Etichettato il 03/12/2026" e il programma prepara la bozza del TL2 nel
registro SIAN. Da quel momento il cartello del lotto non serve più.

Un lotto senza etichetta dell'olio del frantoio si etichetta dalla pagina
[Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#etichettare-un-lotto-l1).

## Stampare il cartello del lotto

Il confezionato senza etichetta che resta in giacenza deve avere esposto un cartello con lotto,
confezioni, capacità, designazione con l'origine e l'eventuale biologico (guida SIAN v6, p. 81).

1. Apri la richiesta e, sul lotto, premi **Cartello del lotto**.
2. Stampa il PDF che si apre e appendilo alle confezioni.

Il cartello riporta lotto, designazione, origine, data del confezionamento, cliente (solo il
numero), termine minimo e campagna di raccolta se indicati, e per ogni formato le confezioni
prodotte e quelle ancora in giacenza. Il pulsante c'è solo per i lotti senza etichetta non
ancora etichettati, finché ci sono confezioni del lotto ancora in frantoio: quando i DDT le hanno
restituite tutte, il pulsante sparisce. Il cartello di un lotto dell'olio del frantoio si stampa
dalla pagina [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#stampare-il-cartello-di-un-lotto-l1).

## Stornare un confezionamento

Storna un confezionamento registrato per errore: kg sbagliati, botte sbagliata, confezioni
sbagliate.

1. Apri la richiesta e, sul lotto, premi **Storna il confezionamento**.
2. Scrivi il **Motivo** (da 10 a 200 caratteri) e conferma.

Lo sfuso torna nella botte del cliente, il lotto resta nell'elenco con **Stornato** e il
programma prepara lo storno nel registro SIAN. Poi registra di nuovo il confezionamento giusto:
avrà un lotto nuovo, perché il numero di un lotto non si riusa.

:::caution
Un lotto che compare in un DDT emesso non si storna: prima un amministratore deve annullare
il DDT. Lo storno fallisce anche se la botte nel frattempo non ha più posto per lo sfuso.
:::

Il movimento di scarico non si storna dalla pagina [Botti](/manuale/funzioni/molitura/botti/):
"Si corregge stornando il lotto di confezionamento".

## Emettere un DDT

Il DDT accompagna la restituzione al cliente delle sue confezioni e, se serve, dell'olio sfuso
che ha ritirato dal deposito.

1. Apri la richiesta e premi **Emetti DDT**. In alternativa, nella scheda **DDT** premi
   **Emetti DDT** e scegli il cliente in **Destinatario (proprietario dell'olio)**.
2. In **Confezioni dei lotti** controlla le confezioni per lotto e formato. Dalla richiesta il
   programma propone tutte le confezioni ancora da restituire dei suoi lotti; dalla scheda
   **DDT** quelle di tutti i lotti aperti del cliente. Puoi scriverne meno ("Disponibili: 30").
3. In **Olio sfuso ritirato** spunta i ritiri di sfuso dal deposito da mettere nel DDT, se ce ne
   sono.
4. Lascia la **Data** di oggi. Una data passata chiede il **Motivo della data passata**.
5. Scegli **Trasporto a cura del**: **Destinatario (ritira il cliente)**, **Mittente (consegna
   il frantoio)** o **Vettore**. Con **Vettore** scrivi la sua ragione sociale.
6. Se vuoi, indica il **Numero di colli**, la **Causale del trasporto** e le **Note**. Con la
   causale vuota il DDT riporta "Restituzione olio ottenuto da lavorazione conto terzi in conto
   deposito".
7. Premi **Emetti il DDT**.

Compare "DDT 12/2026 emesso" con i litri e i kg. Il programma:

- scala le confezioni dal saldo dei lotti;
- prepara nel registro SIAN il T9 di ogni lotto e collega il documento al T6 dello sfuso;
- chiude le richieste i cui lotti sono a zero, se la regola di chiusura automatica è accesa
  ("Richieste chiuse: 1.").

Premi **Stampa (2 copie)** per stampare subito.

<!-- screenshot: bottling-ddt | /bottling | office | Emissione del DDT con le righe precompilate dai lotti -->

![Emissione del DDT con le righe precompilate dai lotti](../../../../assets/screenshot/bottling-ddt.png)

## Stampare un DDT

Nella scheda **DDT** premi **Stampa** sulla riga del DDT. Si apre il PDF in formato A4 con una
pagina per copia: "Copia frantoio", "Copia cliente" e, se il trasporto è a cura del vettore,
"Copia vettore". Ogni stampa aumenta il numero nella colonna **Stampe**. Il PDF non viene
salvato: per una copia rifai la stampa.

La ristampa è identica all'originale: mittente, destinatario e righe sono quelli del giorno di
emissione, anche se nel frattempo è cambiato l'indirizzo del cliente.

La scheda **DDT** elenca tutti i DDT del frantoio, con una sola numerazione per anno (se arrivi da un altro programma, la numerazione riprende dall'ultimo DDT che indichi: vedi [L'ultimo documento di una serie](/manuale/funzioni/vendite/fatture-elettroniche/#lultimo-documento-di-una-serie)): le
restituzioni di olio di questa pagina, le uscite di sansa della pagina
[Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/) e le vendite di
olio confezionato del frantoio della pagina
[Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/). Si emettono dalle loro pagine;
qui li cerchi, li stampi e li annulli.

## Annullare un DDT

Un DDT emesso non si modifica. Se contiene un errore, un amministratore lo annulla e l'ufficio
ne emette uno nuovo.

1. Nella scheda **DDT** premi **Annulla il DDT** sulla riga.
2. Scrivi il **Motivo** (da 10 a 200 caratteri) e conferma.

Il DDT resta nell'elenco come **Annullato** e il suo numero non si riusa. Le confezioni tornano
da restituire, le richieste che il DDT aveva chiuso si riaprono e il programma aggiorna il
registro SIAN. Un DDT di vendita di confezionato riporta le confezioni nel magazzino del
prodotto finito.

Una consegna della coda il cui ritiro è in un DDT non si annulla: compare "Il ritiro è nel DDT …
del …: annulla prima il DDT in Confezionamento, poi la consegna.". Annulla prima il DDT, poi la
consegna (vedi [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)).

Un DDT citato da una fattura elettronica, di solito una fattura differita (TD24), non si annulla:
compare "Il DDT è in una fattura elettronica: elimina la bozza o stornala con una nota di credito,
poi annulla il DDT.". Vale anche per una bozza. In
[Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) elimina la bozza, oppure
emetti la nota di credito della fattura (vedi
[Annullare una fattura emessa con la nota di credito](/manuale/funzioni/vendite/fatture-elettroniche/#annullare-una-fattura-emessa-con-la-nota-di-credito)).
Il DDT si annulla quando la nota di credito ha la ricevuta di consegna o di mancata consegna dello
SdI, oppure dopo l'annullo di una fattura scartata.

## Chiudere una richiesta

Con la regola **Chiudi la richiesta al DDT che azzera l'ultimo lotto** accesa (valore predefinito), la
richiesta si chiude da sola al DDT che restituisce le ultime confezioni.

Altrimenti apri la richiesta e premi **Chiudi la richiesta**. Il programma la chiude solo se
ogni lotto non stornato è a zero. Se restano confezioni risponde "Ci sono litri da restituire:"
con i lotti e i litri residui: emetti prima il DDT con quelle confezioni.

## Gestire i formati

La scheda **Formati** mostra il catalogo dei formati con capacità, tipo, uso per la
ristorazione e se il formato è **Confezionato** secondo i limiti di oggi. Il programma parte con
sei formati: latte da 5 L e 3 L, bottiglie da 1 L, 0,75 L, 0,5 L e 0,25 L.

Solo gli amministratori modificano il catalogo.

1. Premi **Nuovo formato**, oppure **Modifica** sulla riga di un formato.
2. Compila **Codice** (lettere maiuscole, cifre, - e _, al massimo 16 caratteri), **Nome**,
   **Tipo** (**Latta**, **Bottiglia**, **Bag in box**, **Altro**) e **Capacità** in litri.
3. Accendi **Per la ristorazione** per un formato destinato a ristoranti e mense. Compare
   **Chiusura antirabbocco**: spuntala se la confezione ha la chiusura che ne impedisce il
   riutilizzo una volta esaurita.
4. In **Etichetta ambientale** premi **Aggiungi un componente** per ogni parte della confezione.
   Per ogni componente compila **Componente** e **Codice del materiale**, e se vuoi **Raccolta**:
   per esempio "Bottiglia", "GL 70", "Raccolta vetro". Al massimo 20 componenti; **Togli il
   componente** toglie una riga.
5. Se vuoi, indica la **Voce del listino** da usare per l'addebito e la **Posizione**
   nell'elenco.
6. Premi **Salva il formato**.

Le righe dell'etichetta ambientale si stampano sull'etichetta degli articoli di quel formato (vedi
[Etichette](/manuale/funzioni/prodotto/etichette/)). Il programma non propone codici dei materiali:
li scrivi tu. Un formato per la ristorazione senza chiusura antirabbocco ha nell'elenco il segno
**Senza antirabbocco**.

Un formato già usato in una richiesta, in un confezionamento o in un DDT non si elimina e non
cambia codice, tipo, capacità né uso per la ristorazione: si spegne **Attivo**. Chiusura
antirabbocco ed etichetta ambientale si cambiano anche su un formato usato. Un formato non
attivo non compare nelle nuove richieste. **Elimina** c'è solo per i formati mai usati.

## Regole del confezionamento e dati del frantoio

Gli amministratori impostano queste regole nella scheda **Confezionamento** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/):

| Regola | Predefinito | Cosa decide |
|---|---|---|
| **Formato del lotto** | `L{yy}-{nnnn}` | Come si scrive il lotto. "Prossimo lotto:" mostra l'anteprima |
| **Limite ordinario** | 5 L | Fino a quanti litri un formato è confezionato |
| **Limite per la ristorazione** | 25 L | Lo stesso, per i formati per la ristorazione |
| **Densità minima** e **Densità massima** | 0,9000 e 0,9300 | Fuori da questo intervallo il confezionamento dà un avviso |
| **Chiudi la richiesta al DDT che azzera l'ultimo lotto** | acceso | La chiusura automatica |
| **Proponi le confezioni etichettate (TL)** | acceso | Come parte l'interruttore **Confezioni etichettate (TL)** nel confezionamento |

Il DDT stampa come mittente i dati del frantoio: **Ragione sociale**, **Sede legale**,
**Indirizzo dello stabilimento**, **Partita IVA** e **Codice fiscale**. Li inserisce un
amministratore nel riquadro "Dati del frantoio (mittente dei DDT)" delle
[Impostazioni](/manuale/amministrazione/impostazioni/). Senza ragione sociale, sede legale e
partita IVA nessun DDT si emette.

## Regole e controlli

### Il lotto

- Il lotto lo fissa il confezionatore, sotto la propria responsabilità (D.Lgs. 231/2017 art. 17).
  Nel registro SIAN va solo il lotto riportato in etichetta (guida SIAN v6, §7.5).
- Ogni confezionamento ha un lotto suo: un solo proprietario, una sola botte, un solo giorno.
  Il lotto non si condivide mai tra clienti o giornate.
- Il numero è un progressivo per anno, assegnato dal programma. Un numero non si riusa, nemmeno
  dopo uno storno; il primo lotto dell'anno nuovo riparte da 1.
- Il formato del lotto inizia con la L, contiene l'anno (`{yy}` o `{yyyy}`) e il progressivo una
  sola volta (`{n}`... `{nnnn}`). Oltre ai segnaposto ammette solo lettere maiuscole, cifre, `-`
  e `/`, e il lotto scritto non supera i 20 caratteri. Senza l'anno il lotto si ripeterebbe
  l'anno dopo.
- Il lotto deve stare su ogni confezione, visibile, leggibile e indelebile.

### Confezionato e formati

- È confezionato un formato fino a 5 L, o fino a 25 L se è per la ristorazione (guida SIAN v6,
  §7.5, p. 54). Un formato oltre il limite non si crea e non entra in richieste o
  confezionamenti: "Il formato supera il limite del confezionato".
- I formati per la ristorazione sono solo per l'uso in cucina e la preparazione dei pasti. Per
  la tavola servono confezioni etichettate con chiusura antimanomissione e un sistema che ne
  impedisca il riutilizzo una volta esaurite, cioè l'antirabbocco (L. 9/2013 art. 7 c. 2). Il
  DDT di un formato per la ristorazione riporta questa nota.

### Litri, kg e densità

- I litri del confezionamento sono confezioni × capacità: quelli "effettivamente ottenuti dal
  processo di confezionamento" (guida SIAN v6, §8.17). Il programma non li ricava mai dai kg con
  un fattore di conversione.
- Il TL scarica in kg lo sfuso del cliente e carica in litri il confezionato.
- La densità implicita è kg scaricati diviso litri ottenuti. Fuori dall'intervallo delle regole
  compare "Densità 0,9400 fuori dall'intervallo 0,9000-0,9300.": è solo un avviso e il
  confezionamento si registra lo stesso. Serve a scoprire un errore nei kg o nelle confezioni.
- I kg non possono superare la giacenza del cliente in quella botte: "Giacenza insufficiente:
  disponibili …". In questo caso non si consuma nessun numero di lotto.

### Categoria dell'olio

- La categoria è obbligatoria. Si confezionano l'**Olio extra vergine di oliva** e l'**Olio di
  oliva vergine**.
- L'**Olio di oliva lampante** non si confeziona per la vendita al dettaglio, senza eccezioni.
  <!-- DA VERIFICARE: la specifica (amministrazione-parere-ondata-f.md §1, decisione 4) cita il Reg. UE 1308/2013 all. VII parte VIII "da verificare"; non citato qui per questo motivo -->
- L'**Olio in attesa di classificazione** chiede la conferma **Confermo il confezionamento
  dell'olio in attesa di classificazione**. Se il TL sia ammesso per questo olio è una domanda
  aperta all'ICQRF: conviene classificare prima l'olio (vedi
  [Qualità](/manuale/funzioni/molitura/qualita/) e il
  [Registro SIAN](/manuale/funzioni/sian/registro/)).
- La categoria del lotto è quella scelta al confezionamento. Un lotto in attesa non ha l'etichetta
  completa e i DDT lo descrivono «Olio in attesa di classificazione». Prende la categoria quando
  classifichi l'olio del cliente in quella botte (T10, vedi
  [Classificazione](/manuale/funzioni/sian/classificazione/#classificare-lolio)), se non è stornato
  ed è stato confezionato dopo l'ultimo carico della botte e non oltre il giorno della
  classificazione. Un lotto confezionato prima di un carico successivo resta in attesa: contiene
  olio diverso da quello analizzato, e la classificazione lo dice nel suo esito, per esempio «Un
  lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.».
  Se alla fine del giorno il cliente non ha più olio nella botte, la classificazione è rifiutata
  con «Il proprietario non ha olio in questa botte in quella data.», seguito dallo stesso avviso
  se ci sono lotti che restano in attesa.
  Lo storno della classificazione riporta in attesa i lotti che quella classificazione aveva
  aggiornato, se non sono stornati e hanno ancora quella categoria. Un lotto della botte passato a
  quella categoria senza il collegamento alla classificazione resta com'è, e lo storno lo segnala
  con il codice del lotto: «Il lotto … non torna in attesa di classificazione: controllane la
  categoria.» (vedi
  [Stornare una classificazione](/manuale/funzioni/sian/classificazione/#stornare-una-classificazione)).
  Negli altri casi, per cambiare la categoria storna il confezionamento, finché il lotto non è in un
  DDT emesso, e registralo di nuovo.
  <!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 9): i lotti tornano «in attesa» prima delle righe SIAN e le loro righe TL aperte si risincronizzano; quelli che la classificazione non raggiunge (confezionati prima dell'ultimo carico) restano «in attesa», con un avviso (services/bottling.py:1216-1235, restore_pending_lots; services/sian/classifications.py:157-158). -->
- La categoria scelta deve essere quella dell'olio nella botte. Il modulo propone quella del
  registro SIAN, ma non blocca una scelta diversa: lotto ed etichette nascono con la categoria
  scelta, e la differenza emerge solo nel registro SIAN, dove la bozza del TL non supera il
  controllo di coerenza delle categorie. Il registro non guarda
  l'ordine delle operazioni nello stesso giorno: un TL registrato il giorno di una
  classificazione prende già la nuova categoria. Conferma nel registro la classificazione (T10)
  prima del confezionamento.
- L'olio di oliva e l'olio di sansa vengono da una raffineria, non da una molitura: non si
  confezionano da questa pagina.

### Biologico e DOP/IGP

- Il lotto prende biologico e certificazione dalla botte. Se la botte contiene olio di
  provenienza diversa (biologico e convenzionale, DOP/IGP e altro), il lotto non è né biologico
  né DOP/IGP e compare "Botte con olio di provenienza mista: il lotto non è biologico né
  DOP/IGP.".
- Un lotto di olio DOP/IGP si confeziona sempre con l'etichetta: TL1 e TL2 non si usano per gli
  oli DOP/IGP (guida SIAN v6, §11.2, pp. 104-105). L'interruttore **Confezioni etichettate (TL)**
  resta acceso e bloccato.
- L'origine di un lotto DOP/IGP è 13, "atto a divenire DOP/IGP", con la denominazione; diventa
  12, "DOP/IGP", se l'olio della botte è già certificato. Gli altri lotti hanno l'origine scelta in
  **Origine dell'olio**, che parte dall'origine predefinita delle regole del registro SIAN (1,
  Italia). Le origini 12, 13 e 14 sono dei lotti DOP/IGP: per gli altri lotti il modulo non le offre,
  nemmeno quando una di loro è l'origine predefinita delle regole. In quel caso propone la prima delle altre
  origini, e il lotto nasce con quella. Lo stesso vale per i lotti dell'olio del frantoio (vedi
  [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#confezionare-lolio-del-frantoio)).
- Il programma non dà mai in silenzio un'origine DOP/IGP a un lotto di una botte senza
  certificazione. Se un amministratore cambia l'origine predefinita in una DOP/IGP mentre il
  modulo è aperto, la registrazione è rifiutata con «Scegli l'origine del lotto: quella predefinita
  delle regole (DOP/IGP) non vale per questa botte.», sotto **Origine dell'olio** o, se il campo
  non c'è, in cima al modulo. Controlla l'origine in **Origine dell'olio** e registra di nuovo:
  da quel momento il modulo invia sempre l'origine scelta.
  <!-- DA VERIFICARE: scelta provvisoria (services/bottling.py:824-832, 400 origin_required): l'origine predefinita DOP/IGP su una botte non DOP/IGP non si applica e il lotto chiede l'origine. Dopo il rifiuto il modulo invia l'origine scelta anche se uguale al default letto all'apertura (RunFlyout.jsx:138, :157, :171; StockTab.jsx:48, :97, :113). Da confermare con il titolare. -->
- Si può confezionare olio DOP "atto a divenire", mentre la guida SIAN (p. 107) ammette solo
  l'olio certificato: è una decisione del titolare, ancora aperta. L'olio certificato travasato
  in un'altra botte perde la certificazione.
- I dati DOP/IGP della guida (p. 105: raccolta, molitura, annata, collarini, certificato) sono
  per ora un avviso nel registro SIAN, non un blocco, finché il titolare non dice se confeziona
  olio DOP.
- Il lotto conserva l'indicazione "estratto a freddo" dell'olio della botte al momento dello
  scarico (vedi [Qualità](/manuale/funzioni/molitura/qualita/)).

### Etichetta (TL) o cartello (TL1)

- Il TL è il confezionamento con l'etichetta; il TL1 il confezionamento senza etichetta; il TL2
  l'etichettatura successiva di un lotto TL1 (guida SIAN v6, §8.13.9, p. 80). Il programma propone
  il TL: lo decide la regola **Proponi le confezioni etichettate (TL)**.
- Finché il confezionato senza etichetta resta in giacenza serve il cartello del lotto
  (guida SIAN v6, p. 81).
- Nel registro il TL2 riporta i litri del lotto meno quelli già restituiti con DDT precedenti.

### Termine minimo e campagna di raccolta

- **Da consumarsi preferibilmente entro** è il termine minimo di conservazione (TMC): lo fissa il
  confezionatore (L. 9/2013 art. 7 c. 3). Deve essere successivo al giorno del
  confezionamento. Un termine oltre il massimo delle regole delle etichette dà solo un avviso.
- Per un lotto del cliente il modulo non propone la TMC e la accetta vuota, ma senza TMC
  l'etichetta non si stampa, nemmeno quella di solo lotto e TMC.
- La TMC di un lotto già confezionato si aggiunge o si cambia nel modulo della stampa delle
  etichette, nel campo **TMC del lotto** del riquadro **Dati del lotto …**, fino alla prima
  stampa del lotto (vedi
  [La TMC e i valori massimi del lotto](/manuale/funzioni/prodotto/etichette/#la-tmc-e-i-valori-massimi-del-lotto)).
  Dopo la prima stampa non cambia più: il campo è in sola lettura e dice "Stampata con le prime
  etichette del lotto: non cambia più.".
- La **Campagna di raccolta** è quella delle olive (per esempio 2026/2027) e può comparire in
  etichetta solo se tutto l'olio viene da quella raccolta (L. 9/2013 art. 7). È diversa dalla
  campagna SIAN, che va dal 1/7 al 30/6.

### Date e registrazioni tardive

- La data del confezionamento e dell'etichettatura non è mai futura né più vecchia di un anno.
- Oltre il termine di registrazione SIAN (6 giorni dal fatto, DM 23/12/2013 art. 5 c. 4; 7 per un
  frantoio in zona senza banda larga, se impostato nella scheda **Giacenze** delle regole)
  serve il **Motivo del ritardo** e compare l'avviso "Registrazione tardiva". La data resta
  quella vera.

### Il DDT

- Il DDT riporta data, numero e anno, mittente (il frantoio), destinatario (il proprietario
  dell'olio), trasporto e vettore, causale, righe con formato, confezioni, litri e lotto, kg e
  botte per lo sfuso, numero di colli (DPR 472/1996 art. 1 c. 3).
- È una restituzione, non una vendita: per questo riporta "Destinatario (proprietario
  dell'olio)" e la causale. Per i beni consegnati a terzi in lavorazione o in deposito la
  presunzione di cessione si supera con il DDT integrato dalla causale (DPR 441/1997 art. 1).
- La numerazione è per anno, sulla data del DDT. Date e numeri restano in ordine: un DDT non
  può avere una data precedente al DDT precedente dello stesso anno ("Il DDT n. 11 è del
  20/11/2026: la data non può precederlo.").
- Se nell'anno hai già emesso DDT con un altro programma, la numerazione può riprendere dal suo
  ultimo numero, che un amministratore indica prima del primo DDT dell'anno (vedi
  [L'ultimo documento di una serie](/manuale/funzioni/vendite/fatture-elettroniche/#lultimo-documento-di-una-serie));
  poi non si cambia più. Il primo DDT riceve il numero successivo e non può avere una data
  precedente a quella dell'ultimo DDT indicato: il messaggio è lo stesso, con il numero e la data
  del DDT dell'altro programma.
- La data non è futura, non precede il confezionamento dei lotti né il ritiro dello sfuso.
  Una data passata chiede un motivo e dà l'avviso "DDT con data passata".
- Tutte le righe sono del cliente del DDT. Le confezioni non superano quelle ancora da
  restituire del lotto ("Il lotto ha solo 4 confezioni da restituire."). Un lotto stornato non
  entra in un DDT. Un ritiro di sfuso entra in un solo DDT emesso.
- Il cliente deve avere un nominativo. Senza indirizzo il DDT si emette con l'indirizzo vuoto e
  un avviso. Senza l'indirizzo dello stabilimento il luogo di partenza stampato è la sede legale.
- Numerazione e numero di copie non sono fissati dalla norma: le due copie (tre con il vettore)
  sono la scelta in attesa del commercialista.
- Per la restituzione immediata dell'olio a fine molitura (T0A) il programma non emette DDT.

### Registro SIAN

Ogni operazione prepara una bozza nel [Registro SIAN](/manuale/funzioni/sian/registro/), che un
amministratore rivede e conferma prima dell'invio:

| Operazione | Registrazione |
|---|---|
| Confezionamento con etichetta | TL: scarico in kg dello sfuso, carico in litri del confezionato, con il lotto |
| Confezionamento senza etichetta | TL1 |
| Etichettatura successiva | TL2 |
| DDT, per ogni lotto | T9: restituzione del confezionato, con litri, lotto, numero e data del DDT |
| DDT, ritiro di sfuso | Il DDT diventa il documento giustificativo del T6 |
| Storno del confezionamento | TL e TL2 del lotto spariscono: la bozza si annulla, una riga già inviata riceve la rettifica di annullamento |
| Annullamento del DDT | I T9 del DDT spariscono; il T6 dello sfuso perde il documento e torna da rivedere |

Il registro controlla che i litri restituiti con i T9 non superino quelli del TL.

### Addebiti

Il confezionamento non genera addebiti. Latte e bottiglie si addebitano a mano al cliente con
una voce del [listino](/manuale/funzioni/clienti-e-pagamenti/listino/) (vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)), finché il
titolare non decide diversamente. La **Voce del listino** del formato è solo un promemoria.

## Problemi frequenti

**"Il cliente non ha olio in deposito." al posto delle botti.** Il cliente non ha giacenza in
nessuna botte: l'olio è stato restituito a fine molitura o ritirato. Controlla la scheda **Conto
deposito** del cliente o la pagina [Botti](/manuale/funzioni/molitura/botti/).

**"Giacenza insufficiente: disponibili …"** I kg scaricati superano la giacenza del cliente in
quella botte. Controlla i kg e la botte scelta.

**"Mancano i dati del frantoio (…): li completa un amministratore nelle Impostazioni."** Mancano ragione sociale,
sede legale o partita IVA del frantoio. Chiedi a un amministratore di inserirli nelle
[Impostazioni](/manuale/amministrazione/impostazioni/).

**"Il cliente non ha un nominativo."** Completa l'anagrafica del cliente in
[Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/).

**"Il lotto è in un DDT emesso: annulla prima il DDT."** Per stornare il confezionamento un
amministratore deve prima annullare i DDT che contengono il lotto.

**"Il DDT è in una fattura elettronica: elimina la bozza o stornala con una nota di credito, poi
annulla il DDT."** Una fattura, di solito una differita (TD24), cita il DDT. Elimina la bozza, oppure
emetti la nota di credito della fattura e aspetta la ricevuta dello SdI; poi annulla il DDT (vedi
[Annullare un DDT](#annullare-un-ddt)).

**"Ci sono litri da restituire: …" alla chiusura.** Restano confezioni del lotto da
restituire. Emetti il DDT con le confezioni restanti. Se le confezioni non esistono, il
confezionamento è sbagliato: annulla i DDT, storna il lotto e registralo di nuovo. La rottura di
confezioni di un cliente non ha ancora un'operazione: il codice da usare è una domanda aperta
all'ICQRF.

**"Il DDT n. … è del …: la data non può precederlo."** Usa una data uguale o successiva a quella
del DDT indicato. Per il primo DDT dell'anno il DDT indicato può essere l'ultimo dell'altro
programma, dichiarato nelle [Impostazioni](/manuale/amministrazione/impostazioni/#numerazione-da-un-altro-programma).

**"Formato del lotto non valido: deve contenere l'anno e il progressivo."** La regola **Formato
del lotto** non è valida. Chiedi a un amministratore di correggerla.

**"Conferma gli avvisi per procedere."** Hai scelto **Olio in attesa di classificazione** senza
spuntare la conferma.

**"Un olio DOP … non si confeziona senza etichetta (TL1)"** La botte contiene solo olio DOP/IGP:
registra il confezionamento con **Confezioni etichettate (TL)** acceso.

**Un formato non compare nella richiesta.** Il formato non è attivo o supera il limite del
confezionato. Controlla la scheda **Formati**.

**"Il formato è già usato: si può solo disattivare."** Un formato usato non si elimina e non
cambia capacità: spegni **Attivo** e crea un formato nuovo.

**Un'operazione non parte senza rete.** Richieste, confezionamenti e DDT richiedono la
connessione al server.

## Vedi anche

- [Botti](/manuale/funzioni/molitura/botti/): giacenze, conto deposito e ritiri di sfuso.
- [Qualità](/manuale/funzioni/molitura/qualita/): classificazione dell'olio e "estratto a freddo".
- [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/): lotti del frantoio, etichette,
  magazzino e DDT di vendita.
- [Registro SIAN](/manuale/funzioni/sian/registro/): revisione e conferma di TL, TL1, TL2 e T9.
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/): le regole del
  confezionamento e chi può rettificare.
- [Permessi per ruolo](/manuale/riferimento/permessi/).

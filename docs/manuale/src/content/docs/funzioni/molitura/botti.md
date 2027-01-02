---
title: Botti
description: Botti e serbatoi dell'olio, giacenze per proprietario, ritiri, travasi, perdite, giacenze iniziali, storni e ritiro di una botte.
sidebar:
  order: 2
---
<!-- uc: UC-OLI-03 -->


La pagina delle botti mostra quanto olio c'è in ogni botte, di chi è e come si è mosso. Da qui
l'ufficio registra i ritiri dal deposito e i travasi; gli amministratori registrano perdite e
giacenze iniziali, stornano i movimenti sbagliati e ritirano le botti. Dal menu, in **Cantina e produzione**, apri **Botti**: la
pagina si intitola **Botti e serbatoi**.

Ogni kg di olio in una botte ha un proprietario: un cliente oppure il frantoio. La giacenza di un
proprietario in una botte non scende mai sotto zero. I movimenti non si modificano e non si
cancellano: un movimento sbagliato si storna con un motivo.

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere botti, proprietari e movimenti | Sì | Sì | Sì | No | No | No |
| Creare una botte | Sì | Sì | Sì | No | No | No |
| Cambiare la capacità in kg | Sì | Sì | Sì | No | No | No |
| Registrare un ritiro o un travaso | Sì | Sì | Sì | No | No | No |
| Registrare una perdita o una giacenza iniziale | Sì | Sì | Solo se la regola lo permette | No | No | No |
| Stornare un movimento | Sì | Sì | Solo se la regola lo permette | No | No | No |
| Ritirare una botte o rimetterla in uso | Sì | Sì | No | No | No | No |
| Scegliere la botte a fine molitura | Sì | Sì | Sì | Sì, senza vedere i proprietari | No | No |
| Stampare il cartello della botte (pagina **Qualità**) | Sì | Sì | Sì | No | No | No |
| Cambiare le regole delle giacenze | Sì | Sì | No | No | No | No |

Perdite, giacenze iniziali e storni seguono la regola **Possono rettificare** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/): per impostazione
predefinita solo gli amministratori, oppure anche l'ufficio.

## Cosa mostra la pagina

### Elenco delle botti

| Colonna | Contenuto |
|---|---|
| **Botte** | Il codice SIAN del recipiente (per esempio S1), altrimenti il codice della botte; sotto, il nome. |
| **Riempimento** | Barra con la percentuale e i litri contenuti. |
| **Kg** | Kg contenuti. |
| **Liberi / capacità** | Litri liberi sulla capacità in litri. |
| **Capacità (kg)** | La capacità in kg dell'anagrafica SIAN dei recipienti, facoltativa. Si cambia con la matita. |
| **Proprietari** | Numero cliente di chi ha olio nella botte, oppure **Frantoio**. Oltre i tre proprietari, **… e altri N**: passa con il mouse sopra la cella per leggerli tutti, oppure apri i dettagli. |
| **Stato** | Stato della botte e avvisi (vedi sotto). |

Nella colonna **Stato** possono comparire:

- lo stato della botte: **Disponibile**, **In uso**, **Manutenzione** o **Piena**, oppure
  **Ritirata** se la botte non riceve olio;
- **N proprietari**: la botte contiene olio di più proprietari;
- **Giacenza negativa**: una giacenza sotto zero rimasta dai dati importati prima delle giacenze per
  proprietario;
- la provenienza dell'olio, solo quando è particolare: **BIO**, la certificazione DOP o IGP con il
  nome, e **Miscela** quando nella botte è stato mescolato olio di provenienze diverse e resta solo
  la qualifica comune. L'olio convenzionale non ha indicazioni nell'elenco: lo dicono i dettagli
  della botte.

<!-- screenshot: tanks-elenco | /tanks | office | Elenco delle botti con riempimento, proprietari e stato -->

![Elenco delle botti con riempimento, proprietari e stato](../../../../assets/screenshot/tanks-elenco.png)

### Dettagli di una botte

Scegli **Dettagli** sulla riga della botte. La finestra mostra:

- la provenienza dell'olio contenuto, **Convenzionale** compreso, e **Ritirata dal …** per una
  botte ritirata;
- **Riempimento**, **Contenuto**, **Capacità**, **Liberi / capacità**, **Codice SIAN del recipiente**, **Materiale**,
  **Posizione**, **Note**;
- **Avvisi della botte**, se ce ne sono;
- **Proprietari**: kg e litri di ogni proprietario;
- **Movimenti**, dal più recente, 10 per pagina, con il pulsante **Storna** sui movimenti che si
  stornano da qui;
- **Classificazioni SIAN**: il collegamento alle classificazioni dell'olio della botte nel
  [Registro SIAN](/manuale/funzioni/sian/registro/);
- **Ritira la botte** o **Rimetti in uso**, per gli amministratori.

<!-- screenshot: tanks-dettaglio | /tanks | admin | Dettagli di una botte con proprietari e movimenti -->

![Dettagli di una botte con proprietari e movimenti](../../../../assets/screenshot/tanks-dettaglio.png)

### Movimenti recenti

Nella stessa pagina, **Movimenti recenti** mostra gli ultimi 200 movimenti di tutte le botti: botte,
**Tipo**, **Proprietario**, kg e litri con il segno, data e **Motivo o riferimento**. I filtri rapidi
raggruppano i tipi: **Moliture**, **Molenda**, **Ritiri**, **Travasi**, **Perdite**, **Rettifiche**,
**Confezionamento** e **Conto proprio** (acquisti e vendite di olio del frantoio). Un movimento stornato porta il badge **Stornato**. Per lo storico completo di una
botte apri i suoi dettagli.

## Di chi è l'olio nelle botti

| Situazione | Proprietario in botte | Da dove arriva |
|---|---|---|
| Conto terzi con **In deposito** (T0B) | Il cliente | Completamento della molitura: [Molitura](/manuale/funzioni/molitura/molitura/#scegliere-la-destinazione) |
| Conto deposito | Il cliente | L'olio T0B resta in botte finché il cliente non lo ritira, in una o più volte |
| Molenda | Il frantoio | Consegna della partita: [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/) |
| Conto proprio | Il frantoio | Molitura delle partite del frantoio e acquisti di olio sfuso: [Acquisti e conto proprio](/manuale/funzioni/conto-proprio/acquisti/) |
| Giacenza iniziale | Il cliente o il frantoio | Avvio del registro |

L'olio restituito subito (**Restituzione immediata**, T0A) non entra mai in una botte.

L'estratto del deposito di un cliente, per campagna, è nella scheda **Conto deposito** della sua
scheda cliente, con il saldo per botte e il pulsante **Registra un ritiro**. Vedi
[Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/).

## Creare una botte

1. Scegli **Nuova botte**.
2. Compila **Codice botte** e **Nome** (obbligatori).
3. In **Codice SIAN del recipiente** scrivi il codice del recipiente nell'anagrafica SIAN, per esempio
   S1: card e registri mostrano questo codice, se c'è.
4. Scrivi la **Capacità** in litri (obbligatoria) e, se la conosci, la **Capacità (kg)**.
5. Compila, se servono, **Materiale**, **Posizione**, **Stato** e **Note**. Nelle note non scrivere
   dati personali.
6. Scegli **Salva botte**.

La botte compare nell'elenco. Subito dopo puoi eliminarla con il pulsante **Annulla ultima azione**
della barra in alto, che dice **Elimina la botte …**, finché non ha movimenti. Una botte con movimenti non si elimina mai: si ritira.

Dopo la creazione, dalla pagina si cambiano solo la **Capacità (kg)** e il ritiro della botte.

## Registrare un ritiro dal deposito

Il ritiro (T6) è l'olio che un cliente porta via dal suo deposito.

1. Scegli **Ritiro**. Si apre **Ritiro dal deposito**.
2. Scegli il **Cliente** e la **Botte**. Accanto a ogni botte compare l'olio del cliente.
3. Scrivi la **Quantità** in kg. Sotto il campo compare **Disponibili …**.
4. Controlla la **Data del ritiro** (il programma propone oggi) e, se la conosci, l'**Ora del ritiro**. Senza ora,
   un giorno passato è registrato alle 23:59.
5. In **Riferimento del documento** scrivi, se c'è, il numero del DDT. Aggiungi le **Note**, senza dati
   personali.
6. Se la data è oltre il termine di registrazione SIAN, scrivi il **Motivo della registrazione
   tardiva**.
7. Scegli **Registra il ritiro**.

Il messaggio **Ritiro di … registrato: saldo …** riporta il saldo del cliente nella botte.

Puoi registrare il ritiro anche dalla scheda **Conto deposito** del cliente: il cliente è già scelto.
Per un ritiro con DDT di restituzione vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/),
dove si emettono i DDT.

## Registrare un travaso

1. Scegli **Travaso**.
2. Scegli **Dalla botte**, il **Proprietario** dell'olio da spostare e **Alla botte**. La botte di
   arrivo deve essere diversa e non ritirata.
3. Scrivi la **Quantità** in kg.
4. Controlla la **Data dell'operazione** (la data reale, se registri dopo).
5. Scrivi il **Motivo**, da 10 a 200 caratteri.
6. Scegli **Registra il travaso**. Se il programma chiede di confermare un avviso (per esempio olio di
   provenienza diversa nella botte di arrivo), leggilo e scegli **Conferma e registra**.

Il travaso registra due movimenti collegati: **Travaso in uscita** e **Travaso in entrata**, con lo
stesso proprietario.

## Registrare una perdita

Una perdita è olio realmente perso (sversamento, cali).

1. Scegli **Perdita**.
2. Scegli la **Botte** e il **Proprietario**.
3. Scrivi la **Quantità** in kg, la **Data dell'operazione** e il **Motivo** (da 10 a 200 caratteri).
4. Scegli **Registra la perdita**.

## Registrare la giacenza iniziale

La giacenza iniziale serve all'avvio del registro: l'olio che è già in botte quando inizi a usare il
programma.

1. Scegli **Giacenza iniziale**.
2. Scegli la **Botte** e il **Proprietario**: **Frantoio** oppure **Un cliente**, e in quel caso il
   **Cliente**.
3. Scrivi la **Quantità** in kg e, se li conosci, i **Litri (facoltativi)**: se mancano, si calcolano
   dai kg con la densità.
4. In **Categoria nel registro** scegli la categoria che il registro SIAN aveva per quest'olio:
   **Extra vergine**, **Vergine** o **Lampante**. Se non la sai, lascia **In attesa di
   classificazione**.
5. Scrivi il **Motivo** e scegli **Registra la giacenza**.

La giacenza iniziale non genera righe nel registro SIAN. L'olio con una categoria entra già
classificato; quello **In attesa di classificazione** va classificato dal
[Registro SIAN](/manuale/funzioni/sian/registro/) e conta nelle scadenze della scheda **Botti** della
pagina [Qualità](/manuale/funzioni/molitura/qualita/#botti-categoria-scadenze-e-cartello).

## Stornare un movimento

1. Apri i **Dettagli** della botte.
2. Sulla riga del movimento scegli **Storna**. La finestra **Storna il movimento** riepiloga tipo,
   kg, botte, proprietario e data: il movimento resta e se ne aggiunge uno opposto.
3. Scrivi il **Motivo dello storno**, da 10 a 200 caratteri, senza dati personali.
4. Premi **Storna il movimento**.

Lo storno di un travaso storna anche l'altra metà. Uno storno non si storna: se hai stornato per
errore, registra di nuovo il movimento giusto.

Alcuni movimenti non si stornano da qui: la riga dice da dove si correggono (vedi
[Movimenti che si correggono altrove](#movimenti-che-si-correggono-altrove)).

## Ritirare una botte

Una botte fuori uso si ritira, non si elimina: i suoi movimenti sono la tracciabilità dell'olio.

1. Apri i **Dettagli** della botte.
2. Scegli **Ritira la botte** e conferma con **Ritira la botte** in **Ritirare la botte …?**.

Una botte ritirata non riceve più olio; quello che contiene si può ancora ritirare o travasare. Non
compare più tra le botti di fine molitura e il **Tablet** non la vede. Per riusarla scegli **Rimetti in
uso**.

## Il cartello della botte

Il cartello del recipiente (art. 5-bis DM 23/12/2013) si stampa dalla pagina Qualità, scheda
**Botti**. Vedi [Qualità](/manuale/funzioni/molitura/qualita/#stampare-il-cartello-della-botte).

## Regole e controlli

### Controlli di ogni movimento

Il programma controlla ogni movimento, in quest'ordine:

1. Botte ritirata: non riceve carichi. Storni e correzioni restano possibili.
2. Quantità: maggiore di zero, al massimo due decimali. I litri, se non li indichi, sono kg / la
   densità: servono solo a misurare il volume della botte.
3. Giacenza: dopo un'uscita la giacenza del proprietario nella botte resta ≥ 0, in ogni momento
   dalla data del movimento in poi. Un ritiro datato nel passato deve trovare l'olio già in botte quel
   giorno.
4. Capienza: dopo un'entrata i litri non superano la capacità.
5. Più proprietari: un carico in una botte che contiene olio di un altro proprietario (guida SIAN
   v6 §8.13.6). Con la regola **Avvisa** passa con l'avviso **La botte contiene olio di più
   proprietari.**; con **Blocca** è rifiutato, salvo che il proprietario abbia già olio in quella
   botte.
6. Provenienza diversa: un carico di olio BIO o DOP/IGP in una botte con olio di altra provenienza,
   o il contrario. Mescolato, l'olio perde la qualifica: alla botte resta solo la qualifica comune
   (badge **Miscela**). Con la regola **Chiedi conferma** serve una conferma esplicita; con **Avvisa
   soltanto** passa con l'avviso.

Lo **Stato** della botte (**Disponibile**, **In uso**, **Manutenzione**, **Piena**) è
un'indicazione per chi legge: non blocca i carichi. Per fermare i carichi, ritira la botte.

### Data dell'operazione e registrazione tardiva

- Ritiri, travasi e perdite hanno la data reale dell'operazione: mai futura, al massimo un anno
  indietro.
- Il termine di registrazione SIAN è quello della soglia di legge in vigore: 6 giorni (DM 23/12/2013
  art. 5 c. 4), 7 giorni per un frantoio in zona senza banda larga (guida SIAN v6 §7.3, regola
  **Frantoio in zona senza banda larga (7 giorni)**).
- Oltre il termine la registrazione è tardiva: serve un motivo da 10 a 200 caratteri e la risposta
  riporta **Registrazione tardiva: N giorni dal fatto (termine T). Il motivo è annotato.**

### Movimenti e registro SIAN

| Tipo di movimento | Quando nasce | Riga SIAN |
|---|---|---|
| **Carico da molitura** | Completamento con **In deposito** | La T0B della molitura |
| **Correzione dell'olio** | Olio della molitura modificato o corretto | Aggiorna la T0B |
| **Scarico molenda** | Consegna di una partita in deposito con molenda | T6 del cliente |
| **Carico molenda** | Molenda caricata in una botte del frantoio | C4 del frantoio |
| **Ritiro** | Ritiro dal deposito o alla consegna | T6, con il DDT come documento quando c'è |
| **Travaso in uscita**, **Travaso in entrata** | Travaso | T12 (olio di un cliente) o M1 (olio del frantoio); se mescola olio DOP/IGP, anche la riga che lo fa uscire dal circuito DOP/IGP |
| **Perdita** | Perdita | TP1 (olio di un cliente) o SP (olio del frantoio) |
| **Giacenza iniziale** | Avvio del registro | Nessuna |
| **Scarico per confezionamento** | Lotto di confezionamento | La riga del lotto (TL o TL1) |
| **Svuotamento di confezionato** | Svuotamento di un lotto del frantoio | X |
| **Storno** | Storno di un movimento | La riga del movimento stornato si annulla, o riceve una rettifica se già inviata |

Ogni riga nasce come bozza da rivedere: vedi [Registro SIAN](/manuale/funzioni/sian/registro/).

### Movimenti che si correggono altrove

| Movimento | Come si corregge |
|---|---|
| **Carico da molitura** | Cambiando la destinazione dalla card della partita: [Molitura](/manuale/funzioni/molitura/molitura/#cambiare-la-destinazione-dopo-il-completamento) |
| **Correzione dell'olio** | Con una nuova correzione dell'olio |
| **Scarico molenda**, **Carico molenda**, **Ritiro** registrati alla consegna | Annullando la consegna |
| **Scarico per confezionamento** | Stornando il lotto di confezionamento: [Confezionamento](/manuale/funzioni/prodotto/confezionamento/) |
| **Svuotamento di confezionato** | Stornando lo svuotamento: [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/) |
| Movimenti del conto proprio (molitura del frantoio, acquisti e vendite di olio sfuso) | Riaprendo la molitura, o annullando l'acquisto o la vendita: [Acquisti e conto proprio](/manuale/funzioni/conto-proprio/acquisti/) |
| **Ritiro** riportato in un DDT emesso | Annullando prima il DDT, poi stornando il ritiro |

### Regole delle giacenze

Nella scheda **Giacenze** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
gli amministratori impostano:

| Campo | Valori | Predefinito |
|---|---|---|
| **Destinazione predefinita** | **Restituzione immediata (T0A)**, **In deposito (T0B)** | **Restituzione immediata (T0A)** |
| **Botti con più proprietari** | **Avvisa**, **Blocca** | **Avvisa** |
| **Botti con olio di provenienza diversa (BIO, DOP/IGP)** | **Chiedi conferma**, **Avvisa soltanto** | **Chiedi conferma** |
| **La molenda va sempre in una botte del frantoio** | sì, no | sì (valore proposto, da confermare con il titolare) |
| **Possono rettificare** | **Solo gli amministratori**, **Anche l'ufficio** | **Solo gli amministratori** |
| **Frantoio in zona senza banda larga (7 giorni)** | sì, no | no |

Il riquadro mostra **Termine in vigore: N giorni.** La destinazione predefinita è quella proposta in
**Completa…** e in **Avanza…**: l'operatore può cambiarla.

## Problemi frequenti

**«Giacenza insufficiente: disponibili …»**
Il proprietario non ha abbastanza olio in quella botte, oppure non lo aveva alla data indicata.
Controlla botte, proprietario e data. Un ritiro datato nel passato non può usare olio caricato dopo.

**«La botte non ha posto: liberi …»**
La botte di arrivo è piena. Scegli un'altra botte o registra prima i ritiri.

**«La botte contiene olio di altri proprietari e le regole non lo ammettono.»**
La regola **Botti con più proprietari** è **Blocca**. Usa un'altra botte o chiedi a un amministratore.

**«Per una data di oltre N giorni fa serve il motivo (da 10 a 200 caratteri).»**
La data è oltre il termine di registrazione SIAN in vigore: 6 giorni, 7 con la regola **Frantoio in
zona senza banda larga (7 giorni)**. Scrivi il motivo nel campo **Motivo della registrazione
tardiva**, che il modulo mostra quando la data è oltre il termine.

**«Questo movimento non si storna direttamente.»**
Il movimento è nato da un'altra operazione: il messaggio dice quale usare (vedi
[Movimenti che si correggono altrove](#movimenti-che-si-correggono-altrove)).

**«Il ritiro è in un DDT emesso: annulla prima il DDT.»**
Annulla il DDT dalla pagina **Confezionamento**, poi storna il ritiro.

**«La botte ha movimenti registrati (tracciabilità dell'olio): non si può eliminare, si ritira.»**
Una botte con movimenti non si elimina. Ritirala.

**I pulsanti Perdita e Giacenza iniziale non ci sono.**
Il tuo ruolo non può rettificare le giacenze: la regola **Possono rettificare** è **Solo gli
amministratori**.

## Vedi anche

- [Molitura](/manuale/funzioni/molitura/molitura/): destinazione dell'olio a fine molitura.
- [Qualità](/manuale/funzioni/molitura/qualita/): categoria dell'olio nelle botti, scadenze e cartello.
- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/): consegna e molenda.
- [Confezionamento](/manuale/funzioni/prodotto/confezionamento/): lotti e DDT dal deposito.
- [Registro SIAN](/manuale/funzioni/sian/registro/): righe generate dai movimenti.
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

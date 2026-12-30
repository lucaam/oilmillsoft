---
title: Sansa e acque di vegetazione
description: Il registro della sansa (produzione, uscite, ritiri, inventari, DDT) e le acque di vegetazione con i loro contenitori e il limite di stoccaggio.
sidebar:
  order: 2
---
<!-- uc: UC-SOT-02, UC-SOT-03 -->


La [sansa](/manuale/riferimento/glossario/) e le [acque di vegetazione](/manuale/riferimento/glossario/) sono i sottoprodotti di ogni molitura. Il programma ne tiene
due registri, nella pagina [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/):

- **Sansa**: la produzione calcolata dalla percentuale dichiarata al SIAN, le uscite, la sansa
  ritirata dai clienti, gli inventari e i DDT. Le uscite e le differenze di inventario creano le
  bozze del [registro SIAN](/manuale/funzioni/sian/registro/);
- **Acque di vegetazione**: i contenitori, le acque prodotte da ogni molitura, le uscite, i
  travasi e il tempo di stoccaggio. Le acque non hanno righe SIAN.

Dal menu, in **Cantina e produzione**, apri **Sottoprodotti**, poi la scheda **Sansa** o **Acque di vegetazione**. Lo
spandimento sui terreni ha una pagina sua: [Spandimento](/manuale/funzioni/sottoprodotti/spandimento/).

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere i registri della sansa e delle acque | Sì | Sì | Sì |
| Registrare uscite di sansa, ritiri del cliente, inventari, emettere il DDT della sansa | Sì | Sì | Sì |
| Scegliere chi tiene la sansa di una partita | Sì | Sì | Sì |
| Registrare la giacenza iniziale della sansa e delle acque | Sì | Sì | Secondo la regola |
| Registrare la sansa delle moliture completate senza percentuale | Sì | Sì | Secondo la regola |
| Stornare un movimento di sansa, annullare un inventario | Sì | Sì | Secondo la regola |
| Creare e modificare i contenitori delle acque | Sì | Sì | Sì |
| Registrare misure, uscite, cali e travasi delle acque | Sì | Sì | Sì |
| Stornare la misura delle acque di una molitura | Sì | Sì | Sì, finché la molitura non è in un'operazione SIAN confermata; dopo, secondo la regola |
| Stornare gli altri movimenti delle acque | Sì | Sì | Secondo la regola |
| Confermare le bozze SIAN delle uscite di sansa | Sì | Sì | Secondo la regola **Chi conferma** |
| Cambiare le regole della sansa | Sì | Sì | No |

"Secondo la regola", dove non è indicata: la regola **Possono rettificare** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Giacenze**
(valore predefinito **Solo gli amministratori**).

## La sansa

### Prima di iniziare: la percentuale di sansa

Al SIAN lo stabilimento del frantoio è registrato con una percentuale di sansa da molitura: il
SIAN calcola da sé la sansa prodotta (guida SIAN v6 §6.2.6, p. 44). Il programma usa la stessa
percentuale.

Un amministratore la copia dall'anagrafica SIAN dello stabilimento nelle Regole amministrative,
scheda **Sottoprodotti**, campo **Percentuale di sansa dichiarata al SIAN**. Non ha un valore
predefinito: finché manca, la scheda mostra "Manca la percentuale di sansa dichiarata al SIAN",
la produzione non si registra e le uscite sono rifiutate.

Le moliture completate mentre la percentuale mancava restano senza sansa. Dopo aver impostato la
percentuale, registra la loro sansa dalla scheda **Sansa** (vedi
[Registrare la sansa delle moliture senza percentuale](#registrare-la-sansa-delle-moliture-senza-percentuale)).

Nella stessa scheda si impostano anche:

- **A chi resta la sansa del conto terzi**: al **frantoio** (valore predefinito) o al **cliente**. Una
  singola partita può dire altrimenti (vedi
  [Scegliere chi tiene la sansa di una partita](#scegliere-chi-tiene-la-sansa-di-una-partita));
- **Valore della sansa**, in euro per tonnellata: facoltativo. Con il valore impostato, le partite
  che lasciano al frantoio sansa per più del 5 % del corrispettivo lo segnalano (vedi
  [L'avviso sul valore della sansa](#lavviso-sul-valore-della-sansa)).

### Il riepilogo della scheda

La scheda **Sansa** mostra la **Giacenza teorica SIAN del frantoio**, la sansa **Prodotta nella
campagna**, la **Percentuale dichiarata** e l'**Ultimo inventario**. Sotto, una riga dice a chi
resta la sansa del conto terzi quando non si indica altro, per esempio "Se non si indica altro, la
sansa del conto terzi resta al frantoio."; se ce n'è, la riga "Sansa dei clienti: ..." riporta i kg
di ogni cliente.

Se nella campagna ci sono moliture completate senza la loro sansa, sotto il riepilogo compare
l'elenco **N moliture senza la loro sansa** (vedi
[Registrare la sansa delle moliture senza percentuale](#registrare-la-sansa-delle-moliture-senza-percentuale)).
Seguono i **Movimenti**, gli **Inventari** e le partite in **Chi tiene la sansa delle partite**.
Per ogni movimento la colonna **SIAN** dice lo stato della sua bozza nel registro.

<!-- screenshot: sansa-registro | /byproducts?tab=pomace | office | Il registro della sansa con la giacenza teorica e i movimenti -->

![Il registro della sansa con la giacenza teorica e i movimenti](../../../../assets/screenshot/sansa-registro.png)

### La produzione

Al completamento di una molitura il programma registra la **Produzione teorica**: le olive della
partita per la percentuale dichiarata. Per esempio, con il 40 % una partita di 1.000 kg di olive
dà 400,00 kg di sansa. La produzione non crea righe SIAN: i codici G1 e G2 non si usano per la
produzione (guida SIAN v6 p. 74).

La sansa di una partita conto terzi resta al frantoio o al cliente secondo la regola **A chi resta
la sansa del conto terzi**, salvo una scelta diversa sulla partita. La sansa di una partita conto
proprio resta sempre al frantoio.

Se una molitura torna in coda, la sua produzione teorica sparisce.

### Registrare la sansa delle moliture senza percentuale

Una molitura completata mentre mancava la percentuale non ha la sua produzione teorica. Finché ce
n'è almeno una nella campagna in corso, sotto il riepilogo compare **N moliture senza la loro
sansa** (con una sola: **N molitura senza la sua sansa**), con **Partita**, **Completata il**,
**Olive** e **Sansa teorica**.

1. Controlla che la percentuale sia impostata (vedi
   [Prima di iniziare](#prima-di-iniziare-la-percentuale-di-sansa)). Senza, **Registra la sansa**
   resta disattivato e **Sansa teorica** mostra "—".
2. Sulla molitura premi **Registra la sansa**. Si apre **Sansa della partita N**.
3. Scrivi il **Motivo**, da 10 a 200 caratteri.
4. Premi **Registra la sansa**. Compare "Sansa della partita N registrata" e la molitura esce
   dall'elenco.

La produzione teorica prende la data del completamento della molitura e la percentuale di oggi.
Va al frantoio o al cliente come ogni produzione: secondo la regola o la scelta della partita. Non
crea righe SIAN.

Il pulsante c'è solo per chi può rettificare. Gli altri vedono l'elenco con "Completate mentre
mancava la percentuale: la loro sansa la registra un amministratore."

L'elenco mostra solo le moliture della campagna in corso, e il programma registra solo la loro
sansa: la produzione di una molitura di un'altra campagna cambierebbe il registro di una campagna
chiusa. Se la campagna cambia mentre l'elenco è aperto, **Registra la sansa** risponde «La molitura è
della campagna …: la sansa si registra solo per le moliture della campagna ….», con la campagna
della molitura e quella in corso.

### Scegliere chi tiene la sansa di una partita

La sezione **Chi tiene la sansa delle partite** elenca tutte le partite della campagna in corso che
hanno già la produzione teorica, dalla più recente, con **Partita**, **Cliente**, **Prodotta**, **Ritirata** e **Sansa a**:
**Cliente** o **Frantoio**, con "come da regola" quando la partita segue la regola. Per trovare
una partita scrivi nel campo di ricerca, **Numero di partita o di cliente**, il numero della
partita o il numero del cliente, esatti. L'elenco mostra 25 partite per pagina: con più partite,
sotto l'elenco scegli la pagina o cambia **Righe per pagina**. Se il cambio di pagina non riesce, l'elenco tiene le righe che vedi e mostra l'errore con
**Riprova**.

1. Sulla partita premi **Cambia**. Si apre **Sansa della partita ...**.
2. In **Sansa a** scegli **Al cliente**, **Al frantoio** oppure **Come la regola (...)**.
3. Premi **Salva**. Compare "Sansa della partita ... aggiornata".

La sansa già prodotta passa al nuovo proprietario: il programma storna la produzione teorica e la
registra di nuovo, con gli stessi kg e la stessa data, a nome del nuovo proprietario. Le giacenze
del frantoio e del cliente cambiano anche per i giorni passati. Le produzioni stornate non contano:
anche dopo più cambi, la sansa **Prodotta nella campagna** e l'avviso sul valore della sansa
contano solo l'ultima registrazione.

Le partite conto proprio non hanno **Cambia**. Una partita compare nell'elenco solo dopo il
completamento della molitura, quando ha la sua produzione teorica. Dopo un ritiro del cliente il
cambio è rifiutato: chi può rettificare storna prima il ritiro.

### L'avviso sul valore della sansa

In **Sansa a**, accanto a **Frantoio**, una partita può mostrare un'icona di informazione. Il
suggerimento dice "Sansa lasciata al frantoio per …: oltre il 5 % del corrispettivo (…)." L'icona
compare quando:

- il **Valore della sansa** è impostato nelle Regole amministrative, scheda **Sottoprodotti**;
- la sansa della partita resta al frantoio;
- la partita ha il suo credito, cioè quello che il cliente paga in denaro, IVA inclusa (vedi
  [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)): nasce alla
  consegna o al ritiro;
- i kg di sansa lasciati al frantoio, per il valore a tonnellata, superano il 5 % del credito.

Per esempio, 4.000 kg di sansa a 20,00 €/t valgono 80,00 €. Con un credito di 1.200,00 € il 5 % è
60,00 €: l'icona compare. L'avviso è solo informativo: non blocca nulla e non cambia il credito.

### Registrare un'uscita di sansa

1. Nella scheda **Sansa** premi **Nuova uscita**. Si apre **Uscita di sansa**.
2. Scegli la **Destinazione**. Il programma mostra il codice SIAN che ne deriva:

   | Destinazione | Codice SIAN |
   |---|---|
   | **Sansificio o altra ditta italiana** | G3 |
   | **Ditta estera** | G4 |
   | **Altro stabilimento proprio** | G5 |
   | **Biogas o compost di altra impresa** | G3 |
   | **Reimpiego nell'impresa** | G9 |
   | **Spandimento su terreni di terzi** | G3 |
   | **Rifiuto** | Lo sceglie l'amministratore nel registro SIAN |

3. Indica la **Quantità** in kg.
4. Scegli la **Controparte**. È obbligatoria per sansificio, ditta estera, biogas di altra impresa
   e spandimento su terreni di terzi: una ditta con partita IVA e codice soggetto SIAN.
5. Indica la **Data** e, se c'è, il **Trasportatore**.
6. Per un **Rifiuto** indica il **Codice EER** (6 cifre, con l'asterisco se pericoloso, dal
   consulente ambientale), il **Numero del FIR** e il file del **FIR** (PDF, immagine o XML), che
   resta nell'archivio protetto. Senza i tre dati **Registra** resta disattivato.
7. Scrivi le **Note** se servono e premi **Registra**. Compare "Uscita registrata".

Nasce la bozza SIAN dell'uscita, da rivedere e confermare nel registro: non parte mai da sola.
Se l'uscita supera la giacenza teorica compare l'avviso "Uscita oltre la giacenza teorica (... kg):
il registro SIAN la blocca fino a un inventario con supero." Registra l'inventario e conferma la
G7 insieme alla G3.

Nella colonna **Documento** un'uscita come rifiuto mostra "FIR ... · EER ...": l'icona **Scarica il
FIR** salva il file sul computer.

Le sanse umide sparse sui terreni escono con un'uscita **Reimpiego nell'impresa** o **Spandimento
su terreni di terzi**. Registra prima l'uscita, poi lo spandimento, e collegali scegliendo l'uscita
nello spandimento (vedi
[Registrare uno spandimento](/manuale/funzioni/sottoprodotti/spandimento/#registrare-uno-spandimento)).

### Registrare la sansa ritirata dal cliente

Se la sansa della partita resta al cliente e il cliente la porta via:

1. Premi **Ritiro del cliente**. Si apre **Sansa ritirata dal cliente**.
2. Scegli la **Partita**: l'elenco mostra tutte le partite della campagna con la sansa del
   cliente, dalla più recente, con "Prodotta ..., già ritirata ...".
3. Indica la **Quantità** e premi **Registra**. Compare "Ritiro registrato".

Se la partita non è nell'elenco, la sua sansa resta al frantoio: cambia prima chi la tiene (vedi
[Scegliere chi tiene la sansa di una partita](#scegliere-chi-tiene-la-sansa-di-una-partita)).

La bozza SIAN nasce senza codice: se serva TG3 o TG9 è una domanda aperta all'ICQRF.
L'amministratore sceglie il codice prima di confermarla.

### Emettere il DDT della sansa

Un'uscita o un ritiro del cliente può avere il suo DDT.

1. Sul movimento premi **Emetti DDT**. Si apre il DDT della sansa, con i kg e il destinatario.
2. Controlla la **Data del DDT**. Per una data passata scrivi il **Motivo della data passata**,
   almeno 10 caratteri.
3. Scegli **Trasporto a cura del**: **Destinatario**, **Mittente** o **Vettore**. Con il vettore
   scrivi il suo nome.
4. Indica il **Numero di colli** e le **Note**, se servono.
5. Premi **Emetti**. Compare "DDT ... emesso". **Stampa** lo stampa.

Un'uscita verso un altro stabilimento proprio (G5) o un reimpiego (G9) senza controparte va alla
sede propria del frantoio: lo stabilimento di destinazione va nelle note. Il DDT è il documento
della riga SIAN dell'uscita. Usa la numerazione annuale dei DDT dell'olio: va confermato con il
commercialista. Un DDT emesso si annulla dall'elenco dei DDT del
[Confezionamento](/manuale/funzioni/prodotto/confezionamento/): lo fanno gli amministratori.

### Fare l'inventario della sansa

L'inventario confronta la sansa contata con la giacenza teorica e registra la differenza.

1. Premi **Inventario**. Si apre **Inventario della sansa**.
2. Indica il **Giorno della conta**. Il programma mostra la **Giacenza teorica** di quel giorno.
3. Scrivi la **Giacenza fisica** in kg. Il programma mostra "Differenza di ... kg: bozza G6."
   (fisica sotto la teorica) o "bozza G7." (sopra), oppure "Nessuna differenza: nessuna bozza."
4. Allega il **Verbale** (PDF o immagine), se c'è, e scrivi le **Note**.
5. Premi **Registra**. Compare "Inventario registrato".

Per esempio, con una giacenza teorica di 5.000,00 kg e una fisica di 4.700,00 kg nasce una G6 di
300,00 kg. La tabella **Inventari** mostra gli ultimi 10 inventari, per giorno della conta, con
**Teorica**, **Giacenza fisica** e **Differenza**. Sulla riga di un inventario con il verbale, l'icona **Scarica il
verbale** salva il file sul computer. **Annulla** storna la differenza e annulla la sua bozza SIAN,
o la rettifica se già inviata: lo fa chi può rettificare, con un motivo di almeno 10 caratteri.

### La giacenza iniziale

Per partire con la sansa già presente in frantoio:

1. Premi **Giacenza iniziale**. Si apre **Giacenza iniziale di sansa**. Il pulsante c'è solo per
   chi può rettificare.
2. Indica la **Quantità** e la **Data**.
3. Scrivi il **Motivo**, almeno 10 caratteri.
4. Premi **Registra**. Compare "Giacenza iniziale registrata".

La giacenza iniziale non crea righe SIAN.

### Stornare un movimento di sansa

1. Sul movimento premi **Storna**. Si apre **Storna il movimento**.
2. Scrivi il **Motivo**, almeno 10 caratteri, e conferma con **Storna**.

Lo storno registra il movimento opposto: la bozza SIAN dell'uscita viene annullata, o rettificata
se già inviata. Si stornano le uscite, i ritiri del cliente e le giacenze iniziali. Gli altri
movimenti si annullano dalla loro origine:

- la produzione teorica: rimettendo in coda la molitura;
- la differenza di un inventario: annullando l'inventario;
- un'uscita con un DDT emesso: annullando prima il DDT;
- un'uscita collegata a uno spandimento: annullando prima lo spandimento. Al posto di **Storna**
  la riga dice "In uno spandimento (n. …): si storna dopo averlo annullato."

## Le acque di vegetazione

### I contenitori

Le acque si tengono in contenitori (silos, cisterne, vasche), in m³.

1. Nella scheda **Acque di vegetazione** premi **Nuovo contenitore**.
2. Scrivi **Codice**, **Nome** e **Volume** in m³.
3. Indica il **Comune (codice ISTAT)**, 6 cifre, e l'**Ubicazione**.
4. Indica gli estremi della **Comunicazione di stoccaggio al sindaco** e la **Data della
   comunicazione**.
5. Spunta **Contenitore predefinito delle moliture** per il contenitore che riceve le acque di
   ogni molitura. Ce n'è al massimo uno: sceglierne un altro sposta la spunta.
6. Lascia spuntato **Attivo**.
7. Premi **Salva**. Compare "Contenitore salvato".

La tabella mostra per ogni contenitore la **Giacenza**, il **Volume**, l'**Età** delle acque più
vecchie, **Attivo** e, accanto al codice, **predefinito** e **Senza comunicazione di stoccaggio**.
Un contenitore non si cancella: premi **Modifica** e togli la spunta da **Attivo**. Un contenitore
non attivo non riceve acque. Il codice non cambia dopo il primo movimento.

### Le acque di una molitura

Al completamento della molitura il programma stima le acque nel contenitore predefinito: le
tonnellate di olive per il rapporto della linea (m³ per tonnellata di olive). Se la linea non ha
un rapporto suo, vale quello del sistema di estrazione indicato in
[Qualità](/manuale/funzioni/molitura/qualita/):

| Sistema di estrazione | m³ di acque per t di olive |
|---|---|
| Pressa | 0,65 |
| Centrifuga a due fasi | 0,15 |
| Centrifuga a tre fasi | 1,00 |
| Centrifuga a due fasi e mezzo | 0,65 |

I valori vengono dalla guida tecnica della Regione Campania (2006) e sono solo una stima. Per la
percolazione non c'è una stima. Senza rapporto o senza contenitore predefinito la stima non si
registra: per quella molitura registra la misura con **Nuovo movimento** (vedi sotto). Imposta il
contenitore predefinito prima delle moliture: una molitura rimessa in coda e completata di nuovo
registra la stima con le impostazioni di quel momento.

La misura, con il contalitri o il livello della vasca, prevale sulla stima. Per misurare una
molitura che ha la stima:

1. Nei **Movimenti delle acque**, sulla riga della molitura con il tipo **Produzione** e
   **stimata**, premi **Misura**. Si apre **Misura della molitura (stima ...)**, con il contenitore
   della stima.
2. Indica il **Volume (m³)** misurato.
3. Premi **Salva**. Compare "Movimento registrato".

La stima viene stornata e la misura prende la data di fine molitura, come dice la riga "La misura
vale per la molitura del ...". La riga della misura riporta **misurata**.

Per una molitura senza stima né misura:

1. Premi **Nuovo movimento**.
2. In **Tipo** scegli **Misura di una molitura**.
3. Scegli la **Molitura**. Sotto il campo leggi "Le moliture completate senza acque registrate; la
   misura prende la data di fine molitura. Una stima si misura dalla sua riga.". L'elenco mostra le
   moliture completate che non hanno ancora le loro acque, né stimate né misurate, al massimo le 50
   avviate più di recente, con "Partita N", il giorno e, per il conto terzi, il numero del cliente.
4. Scegli il **Contenitore** in cui sono le acque.
5. Indica il **Volume (m³)** e premi **Salva**. Compare "Movimento registrato".

La misura prende la data di fine molitura: il modulo non chiede la data. Una molitura che ha la
stima non è nell'elenco: si misura con **Misura** sulla riga della stima, come sopra.

La misura fatta dalla riga della stima sostituisce la stima, anche se la misura va in un altro
contenitore: il programma la storna. La sostituzione è rifiutata se, senza la stima, quel
contenitore resterebbe senz'acqua in un giorno successivo, perché quelle acque sono già uscite.

Una misura già registrata non compare più tra le moliture da misurare. Per correggerla:

1. Storna la misura: sulla sua riga, con il tipo **Produzione** e **misurata**, segui i passi di
   [Stornare un movimento delle acque](#stornare-un-movimento-delle-acque). La molitura torna
   nell'elenco di **Misura di una molitura**.
2. Registra la misura giusta con **Nuovo movimento** e il tipo **Misura di una molitura**, come
   sopra.

Il personale d'ufficio storna la misura finché la molitura non è in un'operazione SIAN confermata.
Dopo, la storna chi può rettificare.

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 67): l'Ufficio storna la misura delle acque che ha registrato fino alla conferma SIAN della molitura (e88818c8; views/pomace.py:52-59, services/vegetation_water.py:548-554). -->

### Uscite, cali, giacenze iniziali e travasi

1. Premi **Nuovo movimento**.
2. Scegli il **Contenitore** e il **Tipo**: **Uscita come rifiuto**, **Calo** oppure **Giacenza
   iniziale**. La giacenza iniziale c'è solo per chi può rettificare. Per **Misura di una
   molitura** vedi [Le acque di una molitura](#le-acque-di-una-molitura).
3. Indica il **Volume (m³)** e la **Data**.
4. Per un'uscita come rifiuto indica il **Codice EER**, il **Numero del FIR** e il file del
   **FIR**, obbligatori, poi, se ci sono, la **Controparte**, il **Trasportatore** e il **Documento
   di trasporto**.
5. Per un calo o una giacenza iniziale scrivi il **Motivo**, almeno 10 caratteri.
6. Premi **Salva**. Compare "Movimento registrato".

Per spostare acque da un contenitore all'altro:

1. Premi **Travaso**. Il pulsante è attivo con almeno due contenitori.
2. Scegli **Da** e **A**, due contenitori diversi.
3. Indica il **Volume (m³)** e premi **Salva**. Compare "Travaso registrato".

Le acque sparse sui terreni escono con lo spandimento (vedi
[Spandimento](/manuale/funzioni/sottoprodotti/spandimento/)). Nella colonna **Documento**
un'uscita come rifiuto mostra "FIR ... · EER ...", con l'icona **Scarica il FIR**.

La giacenza di un contenitore non scende mai sotto zero, né il giorno del movimento né nei
giorni successivi. Un'uscita con una data passata non può usare acque arrivate dopo.

### Il tempo di stoccaggio

L'**Età** è quella delle acque più vecchie ancora nel contenitore, con il giorno da cui sono
stoccate: le prime entrate sono le prime uscite. Sotto la tabella, se c'è almeno un contenitore, la
riga "Età delle acque più vecchie: avviso da ... giorni, limite di ... giorni." riporta i due valori
in vigore.

Dai giorni dell'avviso (il valore predefinito è 25, **Avviso sulle acque stoccate dopo (giorni)**
nelle Regole amministrative, scheda **Spandimento**) l'**Età** del contenitore ha un'icona di
avviso, un triangolo: le acque più vecchie sono stoccate da almeno quei giorni. Oltre il limite di
stoccaggio, 30 giorni con le regole in vigore, l'**Età** ha un'altra icona, un cerchio con una
croce, sopra la tabella compare **Acque
stoccate oltre il limite** con i codici dei contenitori e si apre un punto in
[Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/): spandi le acque,
smaltiscile o chiudi il punto con un motivo. Il programma non blocca nulla: il tempo passa
comunque.

<!-- screenshot: acque-contenitori | /byproducts?tab=vegetation_water | office | I contenitori delle acque con giacenza ed età -->

![I contenitori delle acque con giacenza ed età](../../../../assets/screenshot/acque-contenitori.png)

### Stornare un movimento delle acque

1. Sul movimento premi **Storna**. Si apre **Storna il movimento**.
2. Scrivi il **Motivo**, da 10 a 200 caratteri, e conferma con **Storna**. Compare "Movimento
   stornato".

**Storna** compare a chi può rettificare su ogni movimento che si storna. Al resto del personale
d'ufficio compare solo sulla misura di una molitura (**Produzione** con **misurata**), finché nessuna
operazione SIAN della molitura è **Attende la seconda conferma**, **Confermata**, **Esportata**,
**Acquisita**, **Acquisita con errori** o **Respinta**. Se la molitura viene confermata mentre la
pagina è aperta, lo storno è rifiutato (vedi [Problemi frequenti](#problemi-frequenti)) e la riga
perde **Storna**.

Lo storno registra il movimento opposto; un travaso si storna tutto. La stima di una molitura non
si storna (si rimette in coda la molitura) e nemmeno uno spandimento (si annulla lo spandimento).
Lo storno di un'entrata è rifiutato se quelle acque sono già uscite dopo.

## Regole e controlli

- **I codici delle uscite.** Per la vendita o la cessione della sansa, anche gratuita, si usano
  sempre G3 (ditta italiana) o G4 (ditta estera), "indipendentemente dall'uso" del destinatario.
  G9 vale solo per la sansa reimpiegata nella stessa impresa, per esempio per l'energia (guida
  SIAN v6 §8.12.2, p. 74). Per lo spandimento della sansa umida su terreni di terzi il programma
  usa G3: è da verificare con l'ICQRF. Tutti i codici sono **Da verificare**.
- **Inventario.** G6 (perdite o cali) e G7 (superi) compensano la differenza tra la sansa
  calcolata e quella effettivamente uscita (guida SIAN v6 §8.12.3, p. 75). La giacenza di sansa
  è in kg (guida SIAN v6 §9.5.3, p. 99).
- **Sansa del conto terzi.** La prassi lascia la sansa al frantoio, secondo le condizioni del
  servizio: è il valore predefinito, da confermare con il titolare. Se resta al cliente i codici sarebbero
  quelli per terzisti (TG3, TG9: guida SIAN v6 §8.13.12): domanda aperta all'ICQRF. Anche se la
  sansa delle partite T0A e T0B vada registrata con i codici G o TG è una domanda all'ICQRF.
- **Il 5 % della sansa lasciata al frantoio.** La sansa lasciata al frantoio non si tassa a parte
  se vale non più del 5 % del corrispettivo in denaro (DPR 633/72 art. 11; dal 2027 TU IVA art.
  30). Con il **Valore della sansa** impostato, la partita che supera il 5 % mostra un avviso
  informativo (vedi [L'avviso sul valore della sansa](#lavviso-sul-valore-della-sansa)). Il
  programma non blocca nulla: decide il commercialista.
- **La sansa come rifiuto.** Servono il codice EER, il FIR (digitale per gli iscritti al RENTRI)
  e un trasportatore iscritto all'Albo. Il programma registra i riferimenti a mano: non è
  collegato al RENTRI. Quale codice SIAN usare è una domanda all'ICQRF.
- Le acque di vegetazione si possono spandere sui terreni agricoli se non trattate e senza
  additivi, salvo l'acqua di diluizione delle paste e di lavaggio degli impianti (L. 574/1996
  art. 1).
- Lo stoccaggio delle acque dura al massimo 30 giorni, in silos, cisterne o vasche, previa
  comunicazione al sindaco del luogo di stoccaggio (L. 574/1996 art. 6). Un contenitore senza la
  comunicazione avvisa quando riceve acque: "Il contenitore non ha la comunicazione di stoccaggio
  al sindaco."
- **Quando diventano rifiuti.** Fuori dalle condizioni della L. 574/1996 (senza comunicazione,
  oltre i limiti, su terreni esclusi, con additivi, oltre lo stoccaggio) acque e sanse umide
  vanno gestite come rifiuti, con codice EER, FIR e impianto autorizzato. È un parere da chiedere
  al consulente ambientale.
- **Dati personali.** I nomi di controparti e trasportatori non entrano nel Registro attività.

## Problemi frequenti

**"Manca la percentuale di sansa dichiarata al SIAN nelle regole dei sottoprodotti."** Un
amministratore la indica nelle Regole amministrative, scheda **Sottoprodotti**.

**"Indica la controparte (una ditta con partita IVA e codice soggetto SIAN)."** Per quella
destinazione serve la controparte. Se la ditta non ha il codice soggetto, impostalo nella sua
scheda (vedi [Codici e anagrafiche](/manuale/funzioni/sian/codici/)).

**"Un rifiuto richiede codice EER, numero del FIR e il FIR. Mancano: ..."** Completa i dati
indicati e allega il file del FIR.

**"Il cliente ha già ritirato la sansa della partita."** La partita ha un ritiro del cliente: chi
può rettificare storna prima il ritiro, poi cambia chi tiene la sansa.

**Il ritiro del cliente dice "Nessuna partita con la sansa del cliente in questa campagna."**
Nessuna partita della campagna ha la sansa al cliente. Cambia chi la tiene in **Chi tiene la sansa
delle partite**, poi registra il ritiro.

**"Annulla prima il DDT dell'uscita."** L'uscita ha un DDT emesso: annulla il DDT, poi storna
l'uscita.

**"La molitura ha già la sua sansa."** Un altro utente ha registrato la sansa della molitura nel
frattempo, oppure la molitura è stata completata di nuovo. Chiudi la finestra: la sua produzione
teorica c'è già.

**"Il contenitore resterebbe senz'acqua il ...: disponibili ... m³."** Il movimento porterebbe la
giacenza sotto zero quel giorno o in un giorno successivo. Controlla data e volume.

**"La molitura è già in un'operazione SIAN confermata: lo storno della misura spetta a un
amministratore."** Un'operazione SIAN della molitura è stata confermata dopo che hai aperto la
pagina. Chiedi lo storno della misura a un amministratore.

**"Il contenitore non è attivo."** Le acque entrano solo in un contenitore attivo. Premi
**Modifica** sul contenitore e spunta **Attivo**, oppure scegli un altro contenitore.

**"Mancano i dati del frantoio (mittente) nelle impostazioni."** Il DDT richiede i dati del
frantoio: un amministratore li completa in [Impostazioni](/manuale/amministrazione/impostazioni/).

## Vedi anche

- [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/)
- [Spandimento](/manuale/funzioni/sottoprodotti/spandimento/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)

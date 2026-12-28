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
| Registrare la giacenza iniziale della sansa | Sì | Sì | Secondo la regola |
| Stornare un movimento di sansa, annullare un inventario | Sì | Sì | Secondo la regola |
| Creare e modificare i contenitori delle acque | Sì | Sì | Sì |
| Registrare misure, uscite, cali, giacenze iniziali e travasi delle acque | Sì | Sì | Sì |
| Stornare un movimento delle acque | Sì | Sì | Secondo la regola |
| Confermare le bozze SIAN delle uscite di sansa | Sì | Sì | Secondo la regola **Chi conferma** |
| Cambiare le regole della sansa | Sì | Sì | No |

"Secondo la regola", dove non è indicata: la regola **Possono rettificare** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Giacenze**
(default **Solo gli amministratori**).

## La sansa

### Prima di iniziare: la percentuale di sansa

Al SIAN lo stabilimento del frantoio è registrato con una percentuale di sansa da molitura: il
SIAN calcola da sé la sansa prodotta (guida SIAN v6 §6.2.6, p. 44). Il programma usa la stessa
percentuale.

Un amministratore la copia dall'anagrafica SIAN dello stabilimento nelle Regole amministrative,
scheda **Sottoprodotti**, campo **Percentuale di sansa dichiarata al SIAN**. Non ha un valore
predefinito: finché manca, la scheda mostra "Manca la percentuale di sansa dichiarata al SIAN",
la produzione non si registra e le uscite sono rifiutate.

:::caution
Inserire la percentuale dopo non ricalcola le moliture già completate: restano senza produzione
teorica di sansa. Si recuperano solo riaprendo la molitura e completandola di nuovo, quando l'olio
non è bloccato (vedi [Molitura](/manuale/funzioni/molitura/molitura/#quando-lolio-si-blocca)),
oppure con l'inventario della sansa, che registra la differenza come G7. Imposta la percentuale
prima della prima molitura della campagna.
:::

Nella stessa scheda si impostano anche:

- **A chi resta la sansa del conto terzi**: al frantoio (default) o al cliente;
- **Valore della sansa**, in euro per tonnellata: facoltativo, previsto per l'avviso del 5 %, che
  oggi non compare (vedi [Regole e controlli](#regole-e-controlli)).

### Il riepilogo della scheda

La scheda **Sansa** mostra la **Giacenza teorica SIAN del frantoio**, la sansa **Prodotta nella
campagna**, la **Percentuale dichiarata**, l'**Ultimo inventario** e la sansa dei clienti, poi i
**Movimenti** e gli **Inventari**. Per ogni movimento la colonna **SIAN** dice lo stato
della sua bozza nel registro.

<!-- screenshot: sansa-registro | /byproducts?tab=pomace | office | Il registro della sansa con la giacenza teorica e i movimenti -->

### La produzione

Al completamento di una molitura il programma registra la **Produzione teorica**: le olive della
partita per la percentuale dichiarata. Per esempio, con il 40 % una partita di 1.000 kg di olive
dà 400,00 kg di sansa. La produzione non crea righe SIAN: i codici G1 e G2 non si usano per la
produzione (guida SIAN v6 p. 74).

La sansa di una partita conto terzi resta al frantoio o al cliente secondo la regola **A chi resta
la sansa del conto terzi**.

:::note
Il programma prevede che la sansa di una singola partita resti al cliente anche quando la regola
dice altrimenti, ma oggi la pagina non ha il comando per indicarlo: vale la regola per tutte le
partite.
:::

Se una molitura torna in coda, la sua produzione teorica sparisce.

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
   consulente ambientale), il **Numero del FIR** e il file del **FIR**, che resta nell'archivio
   protetto.
7. Scrivi le **Note** se servono e premi **Registra**. Compare "Uscita registrata".

Nasce la bozza SIAN dell'uscita, da rivedere e confermare nel registro: non parte mai da sola.
Se l'uscita supera la giacenza teorica compare l'avviso "Uscita oltre la giacenza teorica (... kg):
il registro SIAN la blocca finché non si conferma un supero (G7) con l'inventario." Registra
l'inventario e conferma la G7 insieme alla G3.

### Registrare la sansa ritirata dal cliente

Se la sansa della partita resta al cliente e il cliente la porta via:

1. Premi **Ritiro del cliente**. Si apre **Sansa ritirata dal cliente**.
2. Scegli la **Partita**: l'elenco mostra le partite della campagna con la sansa del cliente,
   con "Prodotta ..., già ritirata ...".
3. Indica la **Quantità** e premi **Registra**.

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
4. Allega il **Verbale**, se c'è, e scrivi le **Note**.
5. Premi **Registra**. Compare "Inventario registrato".

Per esempio, con una giacenza teorica di 5.000,00 kg e una fisica di 4.700,00 kg nasce una G6 di
300,00 kg. Gli inventari compaiono nella tabella **Inventari** con **Teorica** e **Differenza**.
**Annulla** storna la differenza e annulla la sua bozza SIAN, o la rettifica se già inviata.

### La giacenza iniziale

Per partire con la sansa già presente in frantoio premi **Giacenza iniziale**, indica la
**Quantità**, la **Data** e il **Motivo** (almeno 10 caratteri), poi **Registra**. Non crea righe
SIAN.

### Stornare un movimento di sansa

1. Sul movimento premi **Storna**.
2. Scrivi il **Motivo** e conferma.

Lo storno registra il movimento opposto: la bozza SIAN dell'uscita viene annullata, o rettificata
se già inviata. Alcuni movimenti si annullano dalla loro origine:

- la produzione teorica: rimettendo in coda la molitura;
- la differenza di un inventario: annullando l'inventario;
- un'uscita con un DDT emesso: annullando prima il DDT;
- un'uscita di sanse umide usata in uno spandimento: annullando prima lo spandimento.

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
6. Premi **Salva**. Compare "Contenitore salvato".

La tabella mostra per ogni contenitore la **Giacenza**, il **Volume**, l'**Età** delle acque più
vecchie e i badge **predefinito** e **Senza comunicazione di stoccaggio**. Un contenitore non si
cancella: si disattiva. Il codice non cambia dopo il primo movimento.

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
percolazione non c'è una stima. Senza rapporto o senza contenitore predefinito non si registra
nulla.

La misura, con il contalitri o il livello della vasca, prevale sulla stima. Sul movimento di
produzione stimato premi **Misura**, indica il **Contenitore** e il **Volume (m³)** misurato e
salva: la stima viene stornata e la misura prende la data della molitura.

### Uscite, cali, giacenze iniziali e travasi

1. Premi **Nuovo movimento**.
2. Scegli il **Contenitore** e il tipo: **Uscita come rifiuto**, **Calo** o **Giacenza
   iniziale**.
3. Indica il **Volume (m³)** e la **Data**.
4. Per un'uscita come rifiuto indica il codice EER, il numero del FIR, il file del FIR, la
   controparte, il trasportatore e il **Documento di trasporto**.
5. Per un calo o una giacenza iniziale scrivi il **Motivo**, almeno 10 caratteri.
6. Premi **Salva**. Compare "Movimento registrato".

Per spostare acque da un contenitore all'altro premi **Travaso**, scegli **Da** e **A**, il volume
e salva. Le acque sparse sui terreni escono con lo spandimento (vedi
[Spandimento](/manuale/funzioni/sottoprodotti/spandimento/)).

La giacenza di un contenitore non scende mai sotto zero, né il giorno del movimento né nei
giorni successivi. Un'uscita con una data passata non può usare acque arrivate dopo.

### Il tempo di stoccaggio

L'**Età** è quella delle acque più vecchie ancora nel contenitore: le prime entrate sono le prime
uscite. Dopo i giorni dell'avviso (25 di default) il contenitore è segnalato. Oltre i 30 giorni
compare **Acque stoccate oltre il limite** e si apre un punto in
[Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/): spandi le acque,
smaltiscile o chiudi il punto con un motivo. Il programma non blocca nulla: il tempo passa
comunque.

<!-- screenshot: acque-contenitori | /byproducts?tab=vegetation_water | office | I contenitori delle acque con giacenza ed età -->

### Stornare un movimento delle acque

Premi **Storna** sul movimento, scrivi il **Motivo** e conferma. Lo storno registra il movimento
opposto; un travaso si storna tutto. La stima di una molitura non si storna (si rimette in coda la
molitura) e nemmeno uno spandimento (si annulla lo spandimento).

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
  servizio: è il default, da confermare con il titolare. Se resta al cliente i codici sarebbero
  quelli per terzisti (TG3, TG9: guida SIAN v6 §8.13.12): domanda aperta all'ICQRF. Anche se la
  sansa delle partite T0A e T0B vada registrata con i codici G o TG è una domanda all'ICQRF.
- **Il 5 % della sansa lasciata al frantoio.** La sansa lasciata al frantoio non si tassa a parte
  se vale non più del 5 % del corrispettivo in denaro (DPR 633/72 art. 11; dal 2027 TU IVA art.
  30). Il programma prevede un avviso informativo quando è impostato il **Valore della sansa**, ma
  oggi nessuna pagina lo mostra: il confronto con il 5 % fallo con il commercialista, che comunque
  decide.
- **La sansa come rifiuto.** Servono il codice EER, il FIR (digitale per gli iscritti al RENTRI)
  e un trasportatore iscritto all'Albo. Il programma registra i riferimenti a mano: non è
  collegato al RENTRI. Quale codice SIAN usare è una domanda all'ICQRF.
- Le acque di vegetazione si possono spandere sui terreni agricoli se non trattate e senza
  additivi, salvo l'acqua di diluizione delle paste e di lavaggio degli impianti (L. 574/1996
  art. 1).
- Lo stoccaggio delle acque dura al massimo 30 giorni, in silos, cisterne o vasche, previa
  comunicazione al sindaco del luogo di stoccaggio (L. 574/1996 art. 6). Un contenitore senza la
  comunicazione avvisa quando riceve acque: "Il contenitore non ha la comunicazione di stoccaggio
  al sindaco (L. 574/1996 art. 6)."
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

**"Un rifiuto richiede codice EER, numero del FIR e il FIR."** Completa i tre dati e allega il
file del FIR.

**"Annulla prima il DDT dell'uscita."** L'uscita ha un DDT emesso: annulla il DDT, poi storna
l'uscita.

**"Il contenitore resterebbe senz'acqua il ...: disponibili ... m³."** Il movimento porterebbe la
giacenza sotto zero quel giorno o in un giorno successivo. Controlla data e volume.

**"Mancano i dati del frantoio (mittente) nelle impostazioni."** Il DDT richiede i dati del
frantoio: un amministratore li completa in [Impostazioni](/manuale/amministrazione/impostazioni/).

## Vedi anche

- [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/)
- [Spandimento](/manuale/funzioni/sottoprodotti/spandimento/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)

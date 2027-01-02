---
title: Statistiche
description: L'andamento della molitura degli ultimi 14 giorni e il confronto tra campagne, anche alla stessa data, per cliente, zona e cultivar, con il CSV.
sidebar:
  order: 2
---
<!-- uc: UC-CTR-02 -->


La pagina **Statistiche** ha due schede:

- **Operatività**: quanto lavora il frantoio, gli ultimi 14 giorni e la coda di adesso;
- **Campagne**: i numeri di una [campagna](/manuale/riferimento/glossario/) SIAN (1/7–30/6) a
  confronto con un'altra, anche alla stessa data, con le tabelle per cliente, zona e cultivar.

Dal menu, in **Amministrazione**, apri **Statistiche**. La pagina è del personale d'ufficio e serve solo a leggere: non cambia
niente.

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere le schede **Operatività** e **Campagne** | sì | sì | sì | — | — | — |
| Esportare le tabelle in CSV | sì | sì | sì | — | — | — |

## La scheda Operatività

| Riquadro | Cosa mostra |
|---|---|
| **Kg / ora (reale)** | i kg di olive moliti per ora di molitura, su tutte le moliture concluse. Sotto, il ritmo atteso delle impostazioni: "Attesi: …/h, … al giorno", oppure "Valori attesi non impostati nelle Impostazioni" se **Kg moliti all'ora** e **Kg moliti al giorno** sono a zero |
| **Litri / ora (reale)** | i litri di olio prodotti per ora di molitura |
| **Tempo medio molitura (min)** | la durata media reale di una molitura, sulle ultime 20 moliture concluse, con sotto quante sono: "Su una molitura misurata" o "Su N moliture misurate". Senza moliture concluse mostra "—". Con meno di 3 moliture concluse sotto compare anche "Le stime della coda usano N min dalle Impostazioni, fino a 3 moliture completate" |

**Andamento degli ultimi 14 giorni** ha tre grafici, giorno per giorno:

- **Kg pesati**: i kg netti delle pesate validate;
- **Kg moliti**: i kg di olive delle moliture concluse quel giorno;
- **Litri prodotti**: i litri di olio di quelle moliture.

**Coda e previsioni** dice quante partite sono **In coda**, quante **In molitura** e quanti **Posti
liberi** restano: le **Moliture contemporanee** delle [impostazioni](/manuale/amministrazione/impostazioni/)
meno le moliture in corso.

**Kg / ora (reale)** e **Litri / ora (reale)** contano tutte le moliture concluse. **Tempo medio
molitura (min)** è sempre la media misurata, delle ultime 20 moliture concluse, anche quando sono
meno di 3. Le previsioni della [dashboard](/manuale/funzioni/controllo/dashboard/#previsioni-operative)
e della coda usano la stessa media solo dalla terza molitura conclusa: da lì il riquadro ha lo stesso
valore della **Durata molitura** della dashboard. Prima la dashboard e la coda usano la **Durata di
una molitura** delle impostazioni, e il riquadro lo dice con il numero di minuti. La dashboard
scrive sotto **Previsioni operative** se le sue stime vengono dalla media misurata o dai tempi delle
impostazioni. Il ritmo atteso si imposta in
[Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#molitura-e-tempi-attesi).

## La scheda Campagne

1. Apri la scheda **Campagne**. Si apre sulla campagna corrente, confrontata con la precedente.
2. In **Campagna** scegli la campagna da guardare.
3. In **Confronta con** scegli la campagna di confronto, oppure **Nessun confronto**.
4. Lascia selezionato **A pari data (fino al …)** per fermare entrambe le campagne allo stesso giorno
   dell'anno, cioè oggi. Senza la spunta, ogni campagna arriva alla sua fine (quella in corso fino a
   oggi).

<!-- screenshot: stats-campagne | /stats | office | Confronto della campagna corrente con la precedente a pari data -->

![Confronto della campagna corrente con la precedente a pari data](../../../../assets/screenshot/stats-campagne.png)

### Gli indicatori

Ogni riquadro ha il valore della campagna e, con un confronto, la differenza in percentuale e il
valore dell'altra campagna. Senza un valore precedente, o con il precedente a zero, la differenza è
"n.d.".

| Indicatore | Come si calcola |
|---|---|
| **Kg conferiti** | kg netti delle pesate validate nella campagna |
| **Conferimenti** | numero di quelle pesate |
| **Clienti** | clienti con almeno una pesata validata |
| **Quota soci (kg)** | parte dei kg conferiti portata dai soci |
| **Partite molite** | partite con la molitura conclusa nella campagna |
| **Kg moliti** | kg di olive di quelle partite |
| **Olio (kg)**, **Olio (L)** | olio di quelle partite |
| **Resa ponderata** | kg di olio ÷ kg di olive delle partite con l'olio registrato, × 100 |
| **Kg medi per partita** | kg moliti ÷ partite molite |
| **Molenda (kg)** | kg di olio trattenuti come molenda |
| **Ricavi** | gli stessi importi della pagina [Ricavi](/manuale/funzioni/controllo/ricavi/) sui giorni della campagna, con le righe di partita |

Esempio di resa ponderata: due partite, 100 kg di olive che danno 15 kg di olio e 300 kg che ne
danno 36: (15 + 36) ÷ (100 + 300) = 12,75 %. Non è la media delle due rese (15 % e 12 %).

### Il grafico

**Andamento cumulato per giorno di campagna** sovrappone le campagne: sull'asse orizzontale i
**Giorni dal 1° luglio**, sull'asse verticale il totale progressivo, con l'unità scritta sopra il
grafico, per esempio «kg conferiti (cumulati)». In **Grandezza del grafico**
scegli **Conferiti**, **Moliti** o **Olio**.

### Le tabelle

- **Clienti**: per ogni cliente kg conferiti, kg della campagna di confronto, differenza in kg e in
  percentuale, partite, olio e resa. Ordinata per kg conferiti: chi ha conferito meno dell'anno
  scorso si trova con l'ordinamento per **Differenza kg**.
- **Zone**: in **Tipo di zona** scegli **Comune del cliente**, **Provincia del cliente** o **Comune
  di provenienza** delle olive. Il comune di provenienza è quello della prima particella della
  pesata; senza particelle la zona è **Non indicato**.
- **Cultivar**: i kg per cultivar della pesata. La resa per cultivar conta solo le partite di una sola
  cultivar; le altre sono nella riga **Miscela**.

**Esporta CSV** sotto ogni tabella scarica tutte le righe, con il punto e virgola come separatore e
la virgola nei decimali: Excel lo apre in colonne.

## Regole e controlli

**Quali pesate contano.** Solo le pesate validate, per la loro data e ora italiana: una pesata alle
23:30 del 30 giugno è della campagna che si chiude, una all'00:30 del 1° luglio della nuova. Le olive
che il frantoio compra per il conto proprio non entrano nei ricavi.

**Quale campagna ha l'olio.** Molitura, olio, resa e molenda contano nella campagna della data di
molitura (la fine della molitura), non in quella in cui la partita è entrata in coda: una partita
pesata il 29 giugno e molita il 2 luglio porta l'olio nella nuova campagna. Una partita non ancora
conclusa non è molita.

**Campagna SIAN e campagna di raccolta.** Le statistiche usano la campagna SIAN, dal 1/7 al 30/6.
La "campagna di raccolta" delle etichette è un'altra cosa.

## Problemi frequenti

**"Nessuna campagna registrata."** Il programma non ha ancora pesate in nessuna campagna.

**Gli indicatori dell'anno scorso sono più bassi di quanto ricordi.** È selezionato **A pari
data (fino al …)**: l'anno scorso è fermato allo stesso giorno di oggi. Togli la spunta per vedere
la campagna intera.

**"Non è stato possibile caricare le statistiche di campagna."** Il server non ha risposto. Premi
**Riprova**: rilegge anche l'elenco delle campagne, se non era stato letto.

**Sotto Tempo medio molitura (min) compare "Le stime della coda usano … min dalle Impostazioni,
fino a 3 moliture completate".** Le moliture concluse sono meno di 3. Il riquadro mostra la media
delle moliture misurate, ma le stime della coda e della dashboard usano ancora la **Durata di una
molitura** delle [impostazioni](/manuale/amministrazione/impostazioni/#molitura-e-tempi-attesi).
Dalla terza molitura conclusa usano la media reale e la riga sparisce.

**Tempo medio molitura (min) mostra "—".** Non c'è ancora una molitura conclusa da misurare.

**Il tablet non apre la pagina.** Le statistiche sono solo per il personale d'ufficio.

## Vedi anche

- [Dashboard](/manuale/funzioni/controllo/dashboard/)
- [Ricavi](/manuale/funzioni/controllo/ricavi/)
- [Campagna](/manuale/amministrazione/campagna/)

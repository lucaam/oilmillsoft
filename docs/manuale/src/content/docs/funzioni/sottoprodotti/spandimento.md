---
title: Spandimento
description: Il piano di spandimento delle acque di vegetazione e delle sanse umide (L. 574/1996), con terreni, comunicazioni al sindaco, registro degli spandimenti e ordinanze.
sidebar:
  order: 3
---
<!-- uc: UC-SOT-04 -->


Le acque di vegetazione e le sanse umide si possono spandere sui terreni agricoli come
ammendanti, alle condizioni della L. 574/1996: comunicazione al sindaco almeno 30 giorni prima,
limiti di m³ per ettaro e per anno, terreni esclusi. La scheda **Spandimento** della pagina
[Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/) tiene il piano di spandimento in
quattro parti:

- **Terreni**: i terreni con il catasto, gli ettari e le esclusioni;
- **Comunicazioni**: le comunicazioni al sindaco, con la relazione tecnica;
- **Registro**: gli spandimenti fatti, giorno per giorno;
- **Ordinanze**: le ordinanze del sindaco che sospendono lo spandimento o riducono i limiti.

Dal menu, in **Cantina e produzione**, apri **Sottoprodotti**, poi la scheda **Spandimento**. Le acque escono dai contenitori
descritti in [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/).

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere terreni, comunicazioni, registro e ordinanze | Sì | Sì | Sì |
| Creare e modificare i terreni | Sì | Sì | Sì |
| Preparare, inviare e ritirare le comunicazioni, allegare la relazione tecnica | Sì | Sì | Sì |
| Registrare uno spandimento, esportare il registro | Sì | Sì | Sì |
| Registrare un'ordinanza del sindaco | Sì | Sì | Sì |
| Annullare uno spandimento, revocare un'ordinanza | Sì | Sì | Secondo la regola |
| Scegliere la regione e i giorni dell'avviso sulle acque | Sì | Sì | No |
| Aggiungere una versione delle regole regionali | Sì | Sì | No |

"Secondo la regola": la regola **Possono rettificare** delle Regole amministrative, scheda
**Giacenze** (valore predefinito **Solo gli amministratori**).

## Prima di iniziare: la regione

Le regole dello spandimento sono regionali. Un amministratore sceglie la **Regione** nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda
**Spandimento**: **Nazionale** (L. 574/1996), **Campania** o un'altra regione che un amministratore
ha aggiunto. Non c'è un valore predefinito: senza regione la scheda mostra **Spandimento
disattivato** e nessuno spandimento si registra.

La scheda mostra le regole in vigore: il nome delle **Regole**, l'**Impianto** del
frantoio, il **Limite delle acque** e il **Limite delle sanse umide** in m³ per ettaro e per
anno, il **Preavviso** e l'**Anno**. Se ci sono ordinanze attive, compare anche **Ordinanze del
sindaco in vigore** con il comune, il numero e l'effetto di ognuna.

| Regole | Acque, impianto tradizionale | Acque, impianto continuo | Acque, impianto misto | Sanse umide, tradizionale | Sanse umide, continuo | Anno |
|---|---|---|---|---|---|---|
| **Nazionale** (L. 574/1996) | 50 | 80 | 50 | non definito | non definito | qualsiasi 365 giorni |
| **Campania** | 50 | 80 | 50 | 10 | 15 | dal 1/9 al 31/8 |

Per entrambe il preavviso è di 30 giorni e lo stoccaggio massimo delle acque di 30 giorni. Il
**Preavviso** della scheda è quello delle regole in vigore, mai meno dei 30 giorni della legge
nazionale: lo stesso numero vale nella comunicazione e nel controllo dello spandimento. Le regole
non sono ancora verificate dal consulente ambientale e la scheda lo ricorda con "Regole da
verificare con il consulente ambientale.": valgono come scelta prudente. Gli amministratori le
leggono nelle Regole amministrative, sezione **Regole per regione**. Quando una regione cambia le
sue regole aggiungono una **Nuova versione**, con la data da cui vale (vedi
[Aggiungere una versione delle regole regionali](/manuale/amministrazione/regole-amministrative/#aggiungere-una-versione-delle-regole-regionali)).
Dalla scheda **Spandimento** dei Sottoprodotti le regole non si modificano.

L'impianto dipende dalle linee di lavorazione attive e dal loro sistema di estrazione, indicato in
[Qualità](/manuale/funzioni/molitura/qualita/): la pressa è un impianto a ciclo tradizionale, le
centrifughe a ciclo continuo, entrambe un impianto misto. Senza il sistema di estrazione
l'impianto è "non determinato". Il **Percolamento** non ha un ciclo: con una sola linea attiva a
percolamento l'impianto è "non determinato" e ogni spandimento è rifiutato, anche delle acque delle
altre linee. Quale ciclo assegnargli è una domanda per il consulente ambientale.

<!-- screenshot: spandimento-regole | /byproducts?tab=spreading | office | Le regole in vigore e i terreni del piano di spandimento -->

![Le regole in vigore e i terreni del piano di spandimento](../../../../assets/screenshot/spandimento-regole.png)

## Registrare un terreno

1. Nella parte **Terreni** premi **Nuovo terreno**.
2. Indica il **Comune (codice ISTAT)**, la **Sezione**, il **Foglio** e la **Particella**.
3. Indica la **Superficie** e la **SAU** in ettari. La SAU non supera la superficie.
4. Scegli il **Titolare** tra i clienti, oppure scrivilo in **Titolare (testo)**, e il **Titolo
   di possesso**: **Proprietà**, **Affitto**, **Comodato** o **Altro**.
5. In **Esclusioni** spunta i casi dell'art. 5 della L. 574/1996 che valgono per il terreno:
   - a) a meno di 300 m dalle aree di salvaguardia delle captazioni;
   - b) a meno di 200 m dai centri abitati;
   - c) colture orticole in atto;
   - d) falda a contatto con le acque di percolazione o a meno di 10 m;
   - e) terreno gelato, innevato, saturo d'acqua o inondato.
6. Indica la data in **Esclusioni verificate il**. Il programma propone oggi.
7. Lascia spuntato **Attivo**.
8. Premi **Salva**. Compare "Terreno salvato".

La colonna **Esclusioni** mostra **Ammesso**, **Escluso (lett. ...)** con le lettere dell'art. 5,
oppure **Verifica da ripetere** se la verifica ha più di un anno. **Modifica** corregge il terreno; un terreno non più
usato si mette non attivo, togliendo la spunta da **Attivo**. Il catasto di un terreno con
spandimenti non cambia. Catasto e titolare sono dati personali: li vede solo l'ufficio, mai il
Registro attività.

## Preparare e inviare una comunicazione al sindaco

Una comunicazione vale per un solo comune: quello in cui si trovano i terreni (L. 574/1996 art. 3).

1. Nella parte **Comunicazioni** premi **Nuova comunicazione**. Il pulsante è attivo quando c'è
   almeno un terreno. Il modulo ricorda "Una comunicazione per comune, al sindaco, con ... di
   preavviso.", con i giorni delle regole in vigore.
2. Scegli il **Comune (codice ISTAT)** tra quelli dei terreni attivi e non esclusi, e scrivi il
   **Destinatario**.
3. Indica il periodo, **Dal** e **Al**.
4. Lascia il **Modello** su **Automatico (AV1 la prima volta, poi AVS)**, salvo scelte diverse.
5. In **Terreni e quantità previste** aggiungi ogni terreno del comune con il **Materiale**
   (**Acque di vegetazione** o **Sanse umide**) e i **m³ previsti**. **Aggiungi un terreno** e
   l'icona **Togli il terreno** cambiano l'elenco.
6. Premi **Salva**. Compare "Comunicazione salvata". La comunicazione è una **Bozza**: per
   correggerla, nel menu della riga scegli **Modifica**.
7. Allega la relazione tecnica: nel menu della riga scegli **Relazione tecnica**. Allega il **File
   della relazione** (PDF o P7M), scegli il **Professionista** (**Agronomo**, **Perito agrario**,
   **Agrotecnico**, **Geologo**), indica l'**Iscrizione all'albo** e la **Data della relazione**,
   poi premi **Salva**. Compare "Relazione tecnica allegata".
8. Premi l'icona **PDF** sulla riga: il programma prepara la comunicazione con le parti del
   modello (frantoio, terreni, contenitore di stoccaggio). Firmala e inviala al comune: l'invio lo
   fa il frantoio.
9. Quando è partita premi **Inviata** sulla riga. Si apre **Comunicazione inviata**: indica
   **Inviata il**, poi, se li hai, il **Numero di protocollo** e la **Data di protocollo**, e premi
   **Inviata**. Compare "Comunicazione segnata come inviata" e lo stato diventa **Inviata**, con la
   data.

Sulla riga restano l'icona **PDF** e, per una bozza, **Inviata**; **Modifica**, **Relazione
tecnica** e **Ritira** stanno nel menu della riga. **Modifica** e **Inviata** valgono solo per una
bozza; **Relazione tecnica** e **Ritira** per una bozza o una comunicazione inviata.

La tabella mostra il **Periodo** con l'anno di spandimento che la comunicazione copre ("Anno di
spandimento: ... → ..."), il **Modello**, lo **Stato**, i **m³ previsti** per le acque e per le
sanse umide e la colonna **Relazione**: **Sì**, con l'icona **Scarica la relazione tecnica**,
oppure **Manca**.

:::caution[Relazione tecnica]
La L. 574/1996 art. 3 vuole con ogni comunicazione la relazione di un agronomo, perito agrario,
agrotecnico o geologo iscritto all'albo. Senza relazione, per segnare la comunicazione come
inviata devi spuntare **Confermo l'invio senza la relazione tecnica allegata**.
:::

### Ritirare una comunicazione

1. Nel menu della riga scegli **Ritira**. Si apre **Ritira la comunicazione**.
2. Scrivi il **Motivo**, almeno 10 caratteri, e conferma con **Ritira**.

Compare "Comunicazione ritirata" e lo stato diventa **Ritirata**. Una comunicazione con
spandimenti registrati non si ritira: annulla prima gli spandimenti.

## Registrare uno spandimento

1. Nella parte **Registro** premi **Nuovo spandimento**. Il pulsante è attivo quando c'è almeno
   un terreno.
2. Scegli il **Terreno** tra quelli attivi e il **Materiale**. Un terreno escluso compare con
   "(escluso)".
3. Indica il **Volume (m³)** e la **Data**.
4. Lascia la **Comunicazione** su **Automatica**: il programma usa la comunicazione inviata del
   terreno per quel materiale e per l'anno di spandimento della data. Scegline una solo se ce n'è
   più di una.
5. Per le acque scegli il **Contenitore** da cui escono: il programma propone il contenitore
   predefinito delle moliture. Per le sanse umide scegli invece l'**Uscita di sansa** da cui vengono (vedi
   sotto).
6. Indica, se ci sono, il **Documento di trasporto**, la **Targa** e chi lo ha **Eseguito da**.
7. In **Condizioni del giorno** spunta le due dichiarazioni dell'art. 5, lettere c ed e:
   - **Dichiaro che sul terreno non ci sono colture orticole in atto** (lettera c);
   - **Dichiaro che il terreno non è gelato, innevato, saturo d'acqua né inondato** (lettera e).
8. Premi **Salva**. Compare "Spandimento registrato", con gli eventuali avvisi.

Lo spandimento delle acque scarica il contenitore scelto. **Nessun contenitore: non scarica le
acque da una vasca** registra lo spandimento sul terreno senza toccare i contenitori: giacenza ed
età delle vasche restano quelle di prima e il punto **Acque stoccate oltre il limite** resta
aperto. **Esporta CSV** scarica il registro degli spandimenti.

Le sanse umide non vengono dai contenitori delle acque: con il materiale **Sanse umide** il modulo
non mostra il **Contenitore**. Mostra invece l'**Uscita di sansa**, con le uscite del registro
della sansa che si possono collegare:

- con la destinazione **Reimpiego nell'impresa** o **Spandimento su terreni di terzi**;
- non stornate;
- non collegate a uno spandimento non annullato: l'uscita di uno spandimento annullato si sceglie
  di nuovo.

L'elenco mostra al massimo le 100 più recenti tra queste uscite.

Ogni voce mostra il giorno, i kg e la destinazione. Lo spandimento non fa uscire la sansa dal suo
registro: registra prima l'uscita nella scheda **Sansa** (vedi
[Registrare un'uscita di sansa](/manuale/funzioni/sottoprodotti/sansa-e-acque/#registrare-unuscita-di-sansa)),
poi sceglila qui. Con **Nessuna: non collegata al registro della sansa** lo spandimento si
registra senza collegamento. Finché lo spandimento non è annullato, l'uscita collegata non si
storna.

Le due dichiarazioni sono condizioni del giorno, non del terreno: non sono mai spuntate in anticipo
e vanno ripetute a ogni spandimento. Senza entrambe **Salva** resta disattivato.

<!-- screenshot: spandimento-nuovo | /byproducts?tab=spreading | office | Un nuovo spandimento con le dichiarazioni del giorno -->

![Un nuovo spandimento con le dichiarazioni del giorno](../../../../assets/screenshot/spandimento-nuovo.png)

### Annullare uno spandimento

1. Sullo spandimento premi **Annulla**. Si apre **Annulla lo spandimento**. Il pulsante c'è solo
   per chi può rettificare.
2. Scrivi il **Motivo**, almeno 10 caratteri, e conferma con **Annulla**.

Compare "Spandimento annullato". Le acque tornano nel contenitore e lo spandimento resta nel
registro come **Annullato**, con la sua uscita di sansa. L'uscita torna libera: si può stornare,
oppure collegare a un nuovo spandimento.

## Registrare un'ordinanza del sindaco

Il sindaco può sospendere lo spandimento o ridurre i limiti (L. 574/1996 art. 2 c. 2).
L'ordinanza vale per tutti i terreni del comune.

1. Nella parte **Ordinanze** premi **Nuova ordinanza**. Il pulsante è attivo quando c'è almeno un
   terreno.
2. Scegli il **Comune (codice ISTAT)** tra quelli dei terreni registrati.
3. Scrivi l'**Ordinanza (numero)** e la data in **Emessa il**.
4. Indica **Dal** e, se c'è, **Al**. Senza data finale vale fino alla revoca.
5. Spunta **Sospende lo spandimento**, oppure indica il limite ridotto in **Limite ridotto: Acque
   di vegetazione** o **Limite ridotto: Sanse umide**, in m³/ha. Senza almeno uno dei due effetti
   **Salva** resta disattivato.
6. Premi **Salva**. Compare "Ordinanza registrata".

Una sospensione rifiuta ogni spandimento nel comune; un limite ridotto prevale su quello delle
regole. La tabella mostra il **Periodo**, l'**Effetto** e lo **Stato**, **Attiva** o **Revocata**.
Le ordinanze attive compaiono anche tra le regole in vigore.

Per chiudere un'ordinanza premi **Revoca**, scrivi il **Motivo** (almeno 10 caratteri) e conferma
con **Revoca**. Compare "Ordinanza revocata". Il pulsante c'è solo per chi può rettificare.

## Regole e controlli

Il programma rifiuta lo spandimento quando:

- manca una comunicazione inviata al sindaco per quel terreno e quel materiale, o la comunicazione
  è di un altro anno di spandimento;
- la comunicazione è stata inviata da meno dei giorni di preavviso delle regole in vigore: "La
  comunicazione va inviata almeno ... giorni prima: si può spandere dal ...";
- con questo spandimento il terreno supera il limite dell'anno: "Oltre il limite di legge: ... m³
  già sparsi su ... ammessi nell'anno.";
- le regole della regione non definiscono un limite per quel materiale e quell'impianto;
- il terreno ha un'esclusione dell'art. 5;
- un'ordinanza del sindaco sospende lo spandimento nel comune;
- il contenitore resterebbe senza acqua;
- uno spandimento di sanse umide indica un contenitore delle acque;
- l'uscita di sansa scelta è stornata, non è un'uscita per lo spandimento o è già collegata a un
  altro spandimento non annullato;
- mancano le dichiarazioni del giorno.

Il programma avvisa soltanto quando:

- il terreno è vicino al limite dell'anno (dal 90 %);
- lo spandimento è fuori dal periodo della comunicazione, ma dentro il suo anno;
- si superano i m³ previsti dalla comunicazione, restando nel limite;
- le esclusioni del terreno sono state verificate più di un anno fa;
- sullo stesso terreno ci sono acque e sanse umide nello stesso anno: se i limiti si sommino è da
  verificare;
- la comunicazione non ha la relazione tecnica.

Le fonti dei limiti e delle regole:

- **Limiti.** 50 m³/ha/anno per gli impianti a ciclo tradizionale e 80 per quelli a ciclo
  continuo (L. 574/1996 art. 2). Il limite si calcola sulla SAU del terreno, altrimenti sulla
  superficie, e non è mai superabile: è un limite di legge. Il limite di una regione non è mai
  più largo di quello nazionale. I 50 m³/ha dell'impianto misto, nelle regole nazionali, sono una
  scelta prudente, non un testo di legge.
- **Sanse umide.** La L. 574/1996 art. 1 c. 2 estende alle sanse umide le norme sulle acque, art.
  2 compreso. Se valgano gli stessi limiti è una domanda per il consulente ambientale: finché non
  risponde, con le regole nazionali il limite resta vuoto e lo spandimento delle sanse è
  rifiutato. La guida tecnica della Campania (2006) fissa 10 e 15 m³/ha/anno.
- **Comunicazione.** Al sindaco del comune dei terreni, almeno 30 giorni prima, con la relazione
  tecnica (L. 574/1996 art. 3). Per la Campania, per ogni campagna olearia, la prima volta con il
  modello AV1 e la relazione, poi con il modello AVS.
- **Terreni esclusi.** Le cinque esclusioni dell'art. 5 della L. 574/1996.
- **Distribuzione.** Uniforme, senza ruscellamento (L. 574/1996 art. 4).
- **Anno.** La legge nazionale dice "nel periodo di un anno": il programma conta ogni periodo di
  365 giorni che contiene il giorno, la scelta più prudente. La Campania usa l'anno dal 1/9 al
  31/8.
- **Regole regionali.** Pendenze, zone vulnerabili ai nitrati e coltura in atto sono regole
  regionali: stanno nelle regole della regione, non nel programma.
- **Sanzioni.** Le irroga il comune (L. 574/1996 art. 8); i controlli sono dell'agenzia
  ambientale (art. 9).
- **Registro.** Se esista un registro degli spandimenti obbligatorio, e con quale modello, dipende
  dalla regione: è da verificare. Il programma lo tiene comunque.

## Problemi frequenti

**"Lo spandimento è disattivato: manca la regione nelle Regole amministrative."** Un
amministratore sceglie la regione nella scheda **Spandimento** delle Regole amministrative.

**"Manca una comunicazione inviata al sindaco per questo terreno e materiale."** Prepara la
comunicazione con quel terreno e quel materiale e segnala **Inviata**.

**"La comunicazione del terreno vale per l'anno di spandimento dal ... al ...: per questa data
serve una nuova comunicazione al sindaco."** La comunicazione è di un altro anno: preparane una
nuova.

**"Le regole della regione non definiscono un limite per questo materiale e questo impianto."**
Con le regole nazionali lo spandimento delle sanse umide non è ammesso; oppure l'impianto è "non
determinato": indica il sistema di estrazione delle linee in Qualità. Con una linea attiva a
**Percolamento** l'impianto resta "non determinato" anche con il sistema indicato (vedi
[Prima di iniziare: la regione](#prima-di-iniziare-la-regione)).

**"Una comunicazione per comune: il terreno è di un altro comune."** Prepara una comunicazione
separata per ogni comune.

**"La comunicazione ha spandimenti registrati: annullali prima."** Annulla gli spandimenti, poi
ritira la comunicazione.

**"L'uscita di sansa è in uno spandimento registrato: va annullato prima."** Dopo l'apertura del
modulo un altro spandimento ha preso la stessa uscita. Un'uscita si collega a un solo spandimento
non annullato. Chiudi il modulo e riaprilo con **Nuovo spandimento**: l'elenco non la propone più.
Scegli un'altra uscita oppure **Nessuna: non collegata al registro della sansa**.

**"L'uscita di sansa è stata stornata."** L'uscita è stata stornata dopo l'apertura del modulo.
Chiudi il modulo e riaprilo con **Nuovo spandimento**: l'elenco non la propone più.

## Vedi anche

- [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/)
- [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/)
- [Qualità](/manuale/funzioni/molitura/qualita/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

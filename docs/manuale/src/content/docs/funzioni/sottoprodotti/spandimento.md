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

"Secondo la regola": la regola **Possono rettificare** delle Regole amministrative, scheda
**Giacenze** (default **Solo gli amministratori**).

## Prima di iniziare: la regione

Le regole dello spandimento sono regionali. Un amministratore sceglie la **Regione** nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda
**Spandimento**: **Nazionale (L. 574/1996)** oppure **Campania**. Non c'è un valore predefinito:
senza regione la scheda mostra **Spandimento disattivato** e nessuno spandimento si registra.

La scheda mostra le regole in vigore: il nome delle **Regole**, l'**Impianto** del
frantoio, il **Limite delle acque** e il **Limite delle sanse umide** in m³ per ettaro e per
anno, il **Preavviso**, l'**Anno** e le **Ordinanze del sindaco in vigore**.

| Regole | Acque, impianto tradizionale | Acque, impianto continuo | Acque, impianto misto | Sanse umide, tradizionale | Sanse umide, continuo | Anno |
|---|---|---|---|---|---|---|
| **Nazionale (L. 574/1996)** | 50 | 80 | 50 | non definito | non definito | qualsiasi 365 giorni |
| **Campania** | 50 | 80 | 50 | 10 | 15 | dal 1/9 al 31/8 |

Per entrambe il preavviso è di 30 giorni e lo stoccaggio massimo delle acque di 30 giorni. Le
regole non sono ancora verificate dal consulente ambientale: valgono come scelta prudente. Gli
amministratori le leggono nelle Regole amministrative, sezione **Regole per regione**; dalla
pagina non si modificano.

L'impianto dipende dalle linee di lavorazione attive e dal loro sistema di estrazione, indicato in
[Qualità](/manuale/funzioni/molitura/qualita/): la pressa è un impianto a ciclo tradizionale, le
centrifughe a ciclo continuo, entrambe un impianto misto. Senza il sistema di estrazione
l'impianto è "non determinato". Il **Percolamento** non ha un ciclo: con una sola linea attiva a
percolamento l'impianto è "non determinato" e ogni spandimento è rifiutato, anche delle acque delle
altre linee. Quale ciclo assegnargli è una domanda per il consulente ambientale.

<!-- screenshot: spandimento-regole | /byproducts?tab=spreading | office | Le regole in vigore e i terreni del piano di spandimento -->

## Registrare un terreno

1. Nella parte **Terreni** premi **Nuovo terreno**.
2. Indica il **Comune (codice ISTAT)**, la **Sezione**, il **Foglio** e la **Particella**.
3. Indica la **Superficie** e la **SAU** in ettari. La SAU non supera la superficie.
4. Scegli il **Titolare** tra i clienti, oppure scrivilo in **Titolare (testo)**, e il **Titolo
   di possesso**: **Proprietà**, **Affitto**, **Comodato** o **Altro**.
5. In **Esclusioni (L. 574/1996 art. 5)** spunta i casi che valgono per il terreno:
   - a) a meno di 300 m dalle aree di salvaguardia delle captazioni;
   - b) a meno di 200 m dai centri abitati;
   - c) colture orticole in atto;
   - d) falda a contatto con le acque di percolazione o a meno di 10 m;
   - e) terreno gelato, innevato, saturo d'acqua o inondato.
6. Indica la data in **Esclusioni verificate il**.
7. Premi **Salva**. Compare "Terreno salvato".

La colonna **Esclusioni** mostra **Ammesso**, **Escluso (art. 5, lett. ...)** oppure **Verifica da
ripetere** se la verifica ha più di un anno. Il catasto di un terreno con spandimenti non cambia.
Catasto e titolare sono dati personali: li vede solo l'ufficio, mai il Registro attività.

## Preparare e inviare una comunicazione al sindaco

Una comunicazione vale per un solo comune: quello in cui si trovano i terreni (L. 574/1996 art. 3).

1. Nella parte **Comunicazioni** premi **Nuova comunicazione**.
2. Indica il **Comune (codice ISTAT)** e il **Destinatario**.
3. Indica il periodo, **Dal** e **Al**.
4. Lascia il **Modello** su **Automatico (AV1 la prima volta, poi AVS)**, salvo scelte diverse.
5. In **Terreni e quantità previste** aggiungi ogni terreno con il **Materiale** (**Acque di
   vegetazione** o **Sanse umide**) e i m³ previsti. **Aggiungi un terreno** e **Togli il
   terreno** cambiano l'elenco.
6. Premi **Salva**. La comunicazione è una **Bozza**: si modifica con **Modifica**.
7. Allega la relazione tecnica: premi **Relazione tecnica**, scegli il **Professionista**
   (**Agronomo**, **Perito agrario**, **Agrotecnico**, **Geologo**), indica l'**Iscrizione
   all'albo**, la **Data della relazione** e il **File della relazione**, poi salva.
8. Premi **PDF**: il programma prepara la comunicazione con le parti del modello (frantoio,
   terreni, contenitore di stoccaggio). Firmala e inviala al comune: l'invio lo fa il frantoio.
9. Quando è partita premi **Inviata**: indica **Inviata il**, il **Numero di protocollo** e la
   **Data di protocollo**, poi conferma. Lo stato diventa **Inviata**.

La tabella mostra il periodo e l'**Anno di spandimento** che la comunicazione copre, il modello,
lo stato, i m³ previsti per le acque e per le sanse umide e la colonna **Relazione**.

:::caution[Relazione tecnica]
La L. 574/1996 art. 3 vuole con ogni comunicazione la relazione di un agronomo, perito agrario,
agrotecnico o geologo iscritto all'albo. Senza relazione, per segnare la comunicazione come
inviata devi spuntare **Confermo l'invio senza la relazione tecnica allegata**.
:::

### Ritirare una comunicazione

Premi **Ritira**, scrivi il **Motivo** e conferma. Lo stato diventa **Ritirata**. Una comunicazione
con spandimenti registrati non si ritira: annulla prima gli spandimenti.

## Registrare uno spandimento

1. Nella parte **Registro** premi **Nuovo spandimento**.
2. Scegli il **Terreno** e il **Materiale**.
3. Indica i m³ e la **Data**.
4. Lascia la **Comunicazione** su **Automatica**: il programma usa la comunicazione inviata del
   terreno per quel materiale. Scegline una solo se ce n'è più di una.
5. Per le acque scegli il **Contenitore** da cui escono.
6. Indica, se ci sono, il **Documento di trasporto**, la **Targa** e chi lo ha **Eseguito da**.
7. In **Condizioni del giorno (art. 5 lett. c ed e)** spunta le due dichiarazioni:
   - **Dichiaro che sul terreno non ci sono colture orticole in atto (lett. c)**;
   - **Dichiaro che il terreno non è gelato, innevato, saturo d'acqua né inondato (lett. e)**.
8. Premi **Salva**. Compare "Spandimento registrato", con gli eventuali avvisi.

Le acque escono dal contenitore. Con **Nessun contenitore** lo spandimento si registra, ma le
acque non escono da nessun contenitore: giacenza ed età delle vasche restano quelle di prima e il
punto **Acque stoccate oltre 30 giorni** resta aperto. Per le acque del frantoio scegli sempre il
contenitore di provenienza. **Esporta CSV** scarica il registro degli spandimenti.

Le due dichiarazioni sono condizioni del giorno, non del terreno: vanno ripetute a ogni
spandimento. Senza entrambe lo spandimento è rifiutato.

<!-- screenshot: spandimento-nuovo | /byproducts?tab=spreading | office | Un nuovo spandimento con le dichiarazioni del giorno -->

### Annullare uno spandimento

Premi **Annulla** sullo spandimento, scrivi il **Motivo** e conferma. Le acque tornano nel
contenitore e lo spandimento resta nel registro come **Annullato**.

## Registrare un'ordinanza del sindaco

Il sindaco può sospendere lo spandimento o ridurre i limiti (L. 574/1996 art. 2 c. 2).
L'ordinanza vale per tutti i terreni del comune.

1. Nella parte **Ordinanze** premi **Nuova ordinanza**.
2. Scegli il **Comune (codice ISTAT)** tra quelli dei terreni registrati.
3. Scrivi l'**Ordinanza (numero)** e la data in **Emessa il**.
4. Indica **Dal** e, se c'è, **Al**. Senza data finale vale fino alla revoca.
5. Spunta **Sospende lo spandimento**, oppure indica il limite ridotto per le acque o per le sanse
   umide, in m³/ha.
6. Premi **Salva**. Compare "Ordinanza registrata".

Una sospensione rifiuta ogni spandimento nel comune; un limite ridotto prevale su quello delle
regole. La scheda elenca le ordinanze attive tra le regole in vigore. **Revoca** la chiude, con un
motivo.

## Regole e controlli

Il programma rifiuta lo spandimento quando:

- manca una comunicazione inviata al sindaco per quel terreno e quel materiale, o la comunicazione
  è di un altro anno di spandimento;
- la comunicazione è stata inviata da meno dei giorni di preavviso: "La comunicazione va inviata
  almeno 30 giorni prima: si può spandere dal ...";
- con questo spandimento il terreno supera il limite dell'anno: "Oltre il limite di legge: ... m³
  già sparsi su ... ammessi nell'anno.";
- le regole della regione non definiscono un limite per quel materiale e quell'impianto;
- il terreno ha un'esclusione dell'art. 5;
- un'ordinanza del sindaco sospende lo spandimento nel comune;
- il contenitore resterebbe senza acqua;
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

## Vedi anche

- [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/)
- [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/)
- [Qualità](/manuale/funzioni/molitura/qualita/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

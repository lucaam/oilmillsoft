---
title: Qualità
description: Campioni, analisi e classificazione dell'olio, scadenze, temperature delle moliture e menzioni «a freddo», laboratori, panel, linee e cartello delle botti.
sidebar:
  order: 3
---
<!-- uc: UC-QUA-01, UC-QUA-02, UC-QUA-03 -->


La pagina Qualità raccoglie quello che serve a classificare l'olio e a usare le menzioni
facoltative:

- i campioni prelevati e i rapporti di prova del laboratorio;
- la categoria proposta dai limiti di legge;
- le scadenze di classificazione dell'olio in botte;
- le temperature delle moliture e l'idoneità a «estratto a freddo» e «prima spremitura a freddo»;
- il cartello delle botti.

La usa il personale d'ufficio. Dal menu, in **Cantina e produzione**, apri **Qualità**. La classificazione vera e propria (la riga
T10 o O0 del registro) si registra dal [Registro SIAN](/manuale/funzioni/sian/registro/), scegliendo
l'analisi registrata qui.

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere la pagina e tutte le schede | Sì | Sì | Sì | No | No | No |
| Registrare, spedire e stornare un campione | Sì | Sì | Sì | No | No | No |
| Registrare e stornare un'analisi, allegare e scaricare il rapporto | Sì | Sì | Sì | No | No | No |
| Registrare e stornare letture di temperatura, ricalcolare l'idoneità | Sì | Sì | Sì | No | No | No |
| Stampare il cartello della botte | Sì | Sì | Sì | No | No | No |
| Creare e modificare laboratori e panel | Sì | Sì | Sì | No | No | No |
| Creare e modificare le linee di lavorazione | Sì | Sì | No | No | No | No |
| Classificare l'olio (Registro SIAN) | Sì | Sì | Sì | No | No | No |
| Stornare una classificazione (Registro SIAN) | Sì | Sì | No | No | No | No |
| Cambiare le regole della qualità | Sì | Sì | No | No | No | No |
| Vedere i conteggi dei documenti oltre la conservazione | Sì | Sì | No | No | No | No |

Le letture di una sonda di temperatura arrivano dal dispositivo, con la sua chiave: vedi
[Dispositivi](/manuale/amministrazione/dispositivi/).

## Le schede della pagina

| Scheda | Contenuto |
|---|---|
| **Botti** | L'olio di ogni proprietario in ogni botte: categoria, olio in attesa e scadenza, menzione «a freddo», cartello. |
| **Campioni** | I campioni prelevati, con codice, soggetto, finalità, laboratorio e spedizione. |
| **Analisi** | I rapporti di prova, con la categoria proposta e il file del rapporto. |
| **Moliture e temperature** | Le moliture con l'idoneità «a freddo» e le letture di temperatura. |
| **Laboratori e panel** | Laboratori con l'accreditamento e panel di assaggio con il riconoscimento. |
| **Linee** | Le linee di lavorazione e il loro sistema di estrazione. |

Niente si annulla con il pulsante **Annulla ultima azione** della barra in alto: un campione, un'analisi o una lettura sbagliati si
stornano con un motivo e restano nello storico come **Stornato**.

## Botti: categoria, scadenze e cartello

La scheda **Botti** mostra, per ogni botte, l'olio di ciascun proprietario (numero cliente o
**Frantoio**) con:

- la categoria nel registro SIAN, comprese le classificazioni appena registrate e ancora in bozza;
- lo stato della classificazione dell'olio in attesa: **Nessun campione**, **Campione prelevato**,
  **Campione inviato**, **Rapporto ricevuto**, **Classificato**;
- la scadenza della classificazione: **Entro il …** oppure **Scaduta il …**. Il suggerimento indica il
  carico in attesa più vecchio e i kg in attesa;
- gli avvisi, per esempio **Classificazione in scadenza**, **Classificazione scaduta**, **Olio in
  attesa su olio già classificato: serve una nuova analisi**.

La colonna **«A freddo»** riporta la menzione che l'olio della botte può portare. La colonna
**Cartello** dice se il cartello è **Aggiornato** o **Da aggiornare**, con la data di stampa (**Stampato
il …** o **Mai stampato**).

Con i filtri scegli una botte, le **Scadenze** (**In scadenza**, **Scadute**) oppure **Solo cartelli
da aggiornare**.

<!-- screenshot: quality-botti | /quality?tab=tanks | office | Olio per proprietario con scadenze di classificazione e stato del cartello -->

![Olio per proprietario con scadenze di classificazione e stato del cartello](../../../../assets/screenshot/quality-botti.png)

### Stampare il cartello della botte

1. Nella scheda **Botti**, sulla riga della botte, scegli **Stampa cartello**.
2. Si apre il PDF **Cartello del recipiente**: stampalo e appendilo alla botte.

Il cartello riporta il codice della botte, il codice SIAN e la capacità totale e, per ogni
proprietario, numero cliente o **Frantoio**, categoria, origine, biologico e indicazioni facoltative
(«a freddo», campagna di raccolta). Non riporta nomi.

Se lo stesso proprietario ha nella botte olio di più categorie, per esempio extravergine e olio in
attesa di classificazione, il cartello riporta ogni categoria su una riga, con i suoi kg. Con una
sola categoria i kg non si stampano.

Il programma registra cosa è stato stampato: se dopo cambia qualcosa che il cartello riporta (una
classificazione, un carico che cambia la qualifica, un travaso, la botte svuotata, i kg di una
categoria di un proprietario che ne ha più d'una) il cartello torna **Da aggiornare** finché non lo
ristampi. Un carico o un ritiro che cambia solo i kg di un proprietario con una sola categoria non
cambia il cartello: resta **Aggiornato**.

## Registrare un campione

1. Nella scheda **Campioni** scegli **Nuovo campione**.
2. In **Soggetto** scegli **Botte e proprietario**, **Partita** oppure **Lotto**:
   - **Botte e proprietario**: scegli la **Botte** e il **Proprietario** (chi ha olio nella botte, con i
     kg);
   - **Partita**: scegli la partita molita;
   - **Lotto**: scegli il lotto di confezionamento.
3. Indica il **Giorno del prelievo** e l'**Ora**. Senza ora vale adesso, se il giorno è oggi, o
   mezzogiorno di un altro giorno.
4. Scegli la **Finalità**: **Classificazione**, **Autocontrollo**, **Richiesta del cliente**,
   **Controllo ufficiale**. Per un controllo ufficiale scrivi anche **Dove è custodita l'aliquota
   dell'operatore**: serve per la controperizia (Reg. UE 2022/2105 art. 11).
5. Se lo sai già, indica il **Laboratorio** e **Inviato il**.
6. Controlla **Aliquote** (da 1 a 20) e, se serve, **Kg rappresentati**: vuoto vale la giacenza al
   momento del prelievo.
7. Compila **Metodo** (il programma propone EN ISO 5555), **Sigilli**, **Punto di prelievo**, **Prelevato da (se
   esterno)** e **Note**.
8. Scegli **Registra il campione**.

Il campione riceve un codice della campagna, per esempio C26-0001: «C», le ultime due cifre
dell'anno in cui inizia la campagna, un numero progressivo.

### Registrare la spedizione

Sulla riga del campione scegli **Spedizione**, indica il **Laboratorio** e il giorno dell'invio
(**Inviato il**), poi premi **Registra la spedizione**. Nella scheda **Botti** lo stato passa a
**Campione inviato**.

### Stornare un campione

Sulla riga del campione scegli **Storna**, scrivi il motivo (da 10 a 300 caratteri) e premi **Storna
il campione**. Il campione resta nello storico come stornato. Se ha analisi valide, vanno stornate
prima.

## Registrare il rapporto di prova

1. Nella scheda **Analisi** scegli **Nuova analisi**.
2. Scegli il **Campione**.
3. Compila **Numero del rapporto**, **Data del rapporto** e, se vuoi, **Ricevuto il**.
4. Il **Laboratorio** è di norma quello del campione. Scegli il **Panel** che ha fatto la valutazione
   organolettica: senza panel (Md e Mf) l'olio non si classifica extra vergine né vergine.
5. In **Parametri** scrivi i valori del rapporto, arrotondati come nel rapporto. Ogni campo dice quanti
   decimali accetta. Per l'assorbimento indica se è **K268 o K270**.
6. Se il laboratorio dichiara una categoria, sceglila in **Categoria del laboratorio**.
7. Mentre scrivi, il riquadro **Categoria proposta** mostra la categoria che risulta dai limiti in
   vigore al giorno del prelievo e spiega i valori fuori limite.
8. Scegli **Registra l'analisi**.

Il messaggio **Analisi N registrata: proposta …** riporta la categoria proposta. Nell'elenco la
colonna **Categoria proposta** compare accanto alla **Categoria del laboratorio**: se sono diverse
compare l'avviso **La categoria del laboratorio è diversa da quella proposta**.

<!-- screenshot: quality-analisi | /quality?tab=analyses | office | Nuova analisi con la categoria proposta e i valori fuori limite -->

![Nuova analisi con la categoria proposta e i valori fuori limite](../../../../assets/screenshot/quality-analisi.png)

### Allegare e scaricare il rapporto

1. Sulla riga dell'analisi scegli **Allega rapporto**.
2. Scegli il file del rapporto e conferma.

Il file resta nell'archivio protetto del programma e lo scarica solo il personale d'ufficio, con
**Scarica**. Si allega una sola volta per analisi. Sono ammessi PDF, PNG, JPEG, ZIP, P7M, XML, CSV e
TXT, con il contenuto coerente con l'estensione.

### Stornare un'analisi

Sulla riga dell'analisi scegli **Storna**, scrivi il motivo e premi **Storna l'analisi**. Se una
classificazione si basa su quella analisi (**Usata da N classificazioni**), va stornata prima la
classificazione.

## Classificare l'olio dopo l'analisi

La classificazione assegna la categoria all'olio «in attesa di classificazione» di un proprietario in
una botte. Si registra dal **Registro SIAN**, scheda **Classificazioni**, con **Classifica olio**
(vedi [Registro SIAN](/manuale/funzioni/sian/registro/)). La parte della qualità è il campo
**Analisi**:

1. Compila botte, proprietario, data e **Categoria dopo l'analisi**.
2. In **Analisi** scegli il rapporto di prova: l'elenco mostra le analisi valide dei campioni di quella
   botte e di quel proprietario e quelle dei campioni delle partite molite in quella botte: per un
   cliente le sue partite, per il **Frantoio** le partite del conto proprio. Ogni voce riporta la
   categoria proposta («RdP … del … · campione · proposta …»).
   Il riferimento dell'analisi diventa il documento della riga T10 o O0.
3. Se compare **Conferma richiesta**, leggi gli avvisi, spuntali e, quando serve, scrivi il **Motivo
   della conferma** (da 10 a 300 caratteri, senza dati personali: resta nel registro delle attività).
4. Registra la classificazione.

Il campo avvisa prima del salvataggio:

- **L'analisi propone …: una categoria superiore non è ammessa.** La classificazione verrà rifiutata.
- **Per … l'analisi non riporta tutti i parametri chimici: serve una conferma con un motivo, se le
  regole lo ammettono.**
- **L'analisi propone …: classifichi volontariamente più in basso.** È ammesso.

Dopo la classificazione la scheda **Botti** mostra la nuova categoria e il cartello torna **Da
aggiornare**. I controlli completi sono in [Controlli della classificazione](#controlli-della-classificazione).

## Moliture e temperature

La scheda **Moliture e temperature** elenca le moliture avviate, dalla più recente, con **Linea**,
**Idoneità** (**Non valutata**, **Idonea**, **Non idonea**), **Temperatura massima** e menzione ammessa.
Il filtro sceglie l'idoneità. **Dettaglio** apre la molitura con i motivi, le letture e la soglia.

<!-- screenshot: quality-moliture | /quality?tab=millings | office | Dettaglio di una molitura: linea, idoneità «a freddo» e letture di temperatura -->

![Dettaglio di una molitura: linea, idoneità «a freddo» e letture di temperatura](../../../../assets/screenshot/quality-moliture.png)

Una molitura è **Idonea** quando valgono tutte queste condizioni:

1. ha almeno una lettura di temperatura tra l'inizio e il completamento;
2. la lettura più alta è sotto i 27 °C (confronto stretto: 27,0 °C non è ammesso);
3. la «Dichiarazione a freddo» del frantoio è presentata e non ritirata al giorno del completamento;
4. la linea ha un sistema di estrazione indicato.

La menzione ammessa dipende dal sistema della linea: **Pressa idraulica** → **Prima spremitura a
freddo**; centrifuga (a due, tre o due fasi e mezzo) o **Percolamento** → **Estratto a freddo**. Mai
entrambe.

Una molitura **Non idonea** mostra i motivi: **Linea non indicata**, **Sistema di estrazione della
linea non indicato**, **Manca la «Dichiarazione a freddo»**, **Nessuna lettura di temperatura**,
**Temperatura massima non inferiore a 27 °C**, **Soglia dei 27 °C non definita**.

L'idoneità si calcola al completamento, torna **Non valutata** se la molitura viene riaperta e si
ricalcola a ogni lettura registrata o stornata dopo il completamento.

### Registrare una lettura a mano

1. Apri il **Dettaglio** della molitura.
2. Se la molitura non ha una linea e il frantoio ha più linee attive, in **Nuova lettura** compare
   **Linea**: scegli la linea su cui è stata molita la partita. Finché non scegli, **Registra la
   lettura** resta disattivato. Con una sola linea attiva il campo non compare e la lettura va su
   quella linea.
3. In **Nuova lettura** scegli il **Punto**: **Pasta in gramola**, **Ingresso decanter**, **Pressa**,
   **Acqua di processo**.
4. Indica **Giorno** e **Ora** e i **°C**, con un decimale, tra −5 e 60.
5. Premi **Registra la lettura**. Compare **Lettura registrata.**

Una lettura fuori dalla durata della molitura viene registrata con l'avviso **Lettura fuori dalla
durata della molitura**. Le letture delle sonde compaiono con la fonte **Sonda**.

Una molitura senza linea prende la linea della sua prima lettura a mano, se la linea è ancora attiva.
Se un amministratore l'ha disattivata mentre il modulo era aperto, la lettura viene registrata con
quella linea ma la molitura resta senza. Il **Dettaglio** mostra la linea presa in **Linea** e da
quel momento l'idoneità «a freddo» usa quella linea; se la molitura è già completata, l'idoneità si
ricalcola subito. La molitura prende la linea una volta sola: le letture
successive non la cambiano e stornare la lettura non la toglie. Le letture delle sonde non danno
la linea a una molitura che non ce l'ha.

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 72): la molitura senza linea prende la linea della prima lettura a mano, una volta sola; le letture delle sonde non la impostano (#9, 94e7744e; services/quality_cold.py:518-523, ingest a quality_cold.py:570). -->

La stima delle acque di vegetazione si fa solo al completamento. Una molitura completata senza
linea non ha la stima, anche se prende la linea dopo: registra la misura delle sue acque (vedi
[Le acque di una molitura](/manuale/funzioni/sottoprodotti/sansa-e-acque/#le-acque-di-una-molitura)).

### Stornare una lettura

Sulla riga della lettura scegli **Storna**, scrivi il motivo e premi **Storna la lettura**. La
lettura resta nello storico come stornata e l'idoneità della molitura si ricalcola.

### Ricalcolare l'idoneità

Se dopo il completamento cambiano la linea, la dichiarazione o i punti di misura delle regole, il
dettaglio mostra **Con i dati di adesso sarebbe: …**. Scegli **Ricalcola** per salvare il nuovo
stato.

### Effetto sul registro SIAN

Con la regola **Menzione «a freddo» sulle bozze** su **Suggerita**, la bozza T0A o T0B di una molitura
idonea riceve la menzione. L'ufficio può sempre toglierla dal registro, perché la menzione è
facoltativa; non può metterla su una molitura non idonea. Se una lettura cambia l'idoneità quando la
riga è ancora in bozza, la bozza si aggiorna; da una riga già confermata o inviata il programma toglie
solo una menzione non più ammessa.

Nelle botti la menzione segue l'olio: un carico o un travaso che mescola olio «a freddo» con olio che
non lo è fa perdere la menzione a tutta la botte (avviso **Il miscuglio perde la menzione «a
freddo»**).

## Laboratori e panel

Nella scheda **Laboratori e panel**:

- **Nuovo laboratorio**: **Nome**, **Ente di accreditamento**, **Numero di accreditamento**,
  **Scadenza dell'accreditamento**, **Prove accreditate**, **Note**, poi **Salva il laboratorio**.
  Lo stato è **Accreditato** con ente
  e numero e la scadenza non passata, **Accreditamento scaduto** dopo la scadenza, **Non accreditato**
  senza ente o numero.
- **Nuovo panel**: **Nome**, **Estremi del riconoscimento** (elenco MASAF dei comitati di assaggio),
  **Riesame entro il**, **Note**, poi **Salva il panel**. Lo stato è **Riconosciuto**, **Riesame
  scaduto** oppure **Non riconosciuto** senza gli estremi.

Laboratori e panel non si cancellano: con **Modifica** togli **Attivo** e non compaiono più nelle
scelte. Un laboratorio non accreditato o un panel non riconosciuto non bloccano: la classificazione
avvisa o chiede una conferma, secondo le regole.

## Linee di lavorazione

La scheda **Linee** elenca le linee con **Sistema di estrazione**, **Attiva**, **Potenzialità (t in 8
ore)**, **Acque di vegetazione (m³/t)** e **Sansa umida (kg/kg)**. Il sistema decide la menzione «a
freddo» ammessa; i rapporti servono alla sansa e alle acque di vegetazione
([Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/)) e la potenzialità alle
[Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/).

Solo gli amministratori creano e modificano le linee (**Nuova linea**, **Modifica**, poi **Salva la
linea**). Il **Codice**
ha lettere, cifre, - e _, al massimo 16 caratteri, e non cambia dopo la creazione. Una linea in uso non
si cancella: si disattiva.

Il programma parte con la linea L1 «Linea 1», senza sistema di estrazione: finché un
amministratore non lo indica, nessuna molitura è idonea alle menzioni «a freddo».

:::caution
Con una sola linea attiva la molitura registra quella linea all'avvio e la tiene anche se dopo si
attiva una seconda linea; una molitura senza linea che si completa con una sola linea attiva prende
quella linea al completamento. Con l'aggiornamento del programma prendono la linea anche le moliture
già registrate senza linea, se il frantoio ha sempre avuto una sola linea. Con più linee
attive il personale d'ufficio e il **Tablet** scelgono la linea all'avvio (**Su quale linea va la
partita n. …?**, vedi [Avviare la molitura](/manuale/funzioni/conferimento/coda/#avviare-la-molitura));
una partita prenotata prende la linea della fascia oraria, se è ancora attiva. Con **Avanza…** una partita
prenotata resta sulla linea della fascia oraria, se è ancora attiva; la prima delle altre va sulla linea
della molitura completata, se è ancora libera; le successive sulla **Linea** scelta (vedi [Far avanzare la coda](/manuale/funzioni/conferimento/coda/#la-linea-delle-partite-avviate)).
Una molitura avviata con **Non indicata** non ha una linea. Con **Avanza…** e **Non indicata:
nessuna linea registrata** restano senza linea la molitura completata che non ne aveva una e le
partite avviate che non prendono né la linea della prenotazione né quella liberata. Una molitura
senza linea risulta **Non idonea** con **Linea non indicata** finché non riceve una linea con la
prima lettura a mano (vedi [Registrare una lettura a mano](#registrare-una-lettura-a-mano)).
:::

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 73): con una sola linea attiva la molitura la registra all'avvio e al completamento, e la migrazione 0159 la dà alle moliture vecchie senza linea (#31, 27dbc780; services/queue.py:_line). -->

Cambiare il sistema di estrazione o la potenzialità di una linea dopo la data della dichiarazione a
freddo dà l'avviso **Impianto della linea cambiato dopo la dichiarazione a freddo**: la dichiarazione
va aggiornata. Cambiare nome o note non conta.

## Regole e controlli

### Limiti di legge e categoria proposta

La categoria dell'olio deriva dai limiti dell'allegato I del Reg. (UE) 2022/2104 (tabella A), in
vigore dal 24/11/2022; dal 24/10/2026 l'allegato I è sostituito dal Reg. (UE) 2026/2358, con gli
stessi limiti più le cere. Il programma usa i limiti in vigore al giorno del prelievo.

| Parametro | Extra vergine | Vergine | Lampante |
|---|---|---|---|
| **Acidità libera (%)** | ≤ 0,80 | ≤ 2,0 | > 2,0 |
| **Perossidi (meq O2/kg)** | ≤ 20,0 | ≤ 20,0 | — |
| **K232** | ≤ 2,50 | ≤ 2,60 | — |
| **K268 / K270** | ≤ 0,22 | ≤ 0,25 | — |
| **ΔK** | ≤ 0,01 | ≤ 0,01 | — |
| **Mediana del difetto (Md)** | = 0,0 | ≤ 3,5 | > 3,5 |
| **Mediana del fruttato (Mf)** | > 0,0 | > 0,0 | — |
| **Esteri etilici (mg/kg)** | ≤ 35 | — | — |
| Cere, dal 24/10/2026 | C42+C44+C46 ≤ 150 mg/kg | C42+C44+C46 ≤ 150 mg/kg | C40+C42+C44+C46 ≤ 300 mg/kg |
| **Polifenoli (mg/kg)** | nessun limite | — | — |

Come si arriva alla **Categoria proposta**:

1. **Extra vergine** se tutti i limiti dell'extra vergine sono rispettati e tutti i parametri che
   limita sono presenti, Md e Mf compresi.
2. Altrimenti **Vergine**, con la stessa regola.
3. Altrimenti **Lampante**, se un valore è fuori dai limiti del vergine: una sola caratteristica
   fuori limite riclassifica l'olio (allegato I, nota b). Per il lampante acidità e Md possono
   essere contemporaneamente fuori dai valori (nota c); l'Md può essere ≤ 3,5 con Mf = 0,0 (nota 3).
4. Altrimenti **Non determinabile**: mancano Md e Mf (**Manca la valutazione del panel (Md e Mf)**) o un
   parametro chimico (**Manca un parametro chimico**).

Il confronto è diretto, senza tolleranze, sui valori arrotondati del rapporto (Reg. UE 2022/2105 art. 9
par. 5): il valore va ai decimali del limite, arrotondato per eccesso dalla cifra 5 (nota a: ΔK 0,014 è
0,01, 0,015 è 0,02). Le cere sono un criterio di purezza: fuori limite danno l'avviso **Un criterio di
purezza è fuori limite: decide l'ufficio** e non cambiano la categoria. I polifenoli si registrano
senza regole. Senza limiti caricati per una categoria compare **Limiti di legge non caricati** e il
programma non propone mai l'extra vergine.

### Scadenze della classificazione

Le scadenze vengono dalla circolare ICQRF 0316321/2025 («tutti gli operatori»). Per ogni olio in
attesa di un proprietario in una botte vale il carico in attesa più vecchio ancora presente:

| Olio prodotto | Classificazione entro |
|---|---|
| da luglio al 31 dicembre | 10 gennaio |
| a gennaio | 10 febbraio |
| dal 1° febbraio | 6 giorni dalla produzione |

La riga di classificazione va poi registrata nel SIAN entro 6 giorni: è la scadenza della riga nel
registro. **Classificazione in scadenza** compare negli ultimi 3 giorni, **Classificazione scaduta**
dopo. L'olio restituito subito (T0A) non entra nelle scadenze: non resta nel registro del frantoio.
Un travaso e la molenda presa da una botte portano con sé il giorno di produzione dell'olio che
spostano.

### Menzioni «a freddo»

- «Prima spremitura a freddo»: solo olio extra vergine o vergine ottenuto a meno di 27 °C con la prima
  spremitura meccanica della pasta di olive, con presse idrauliche tradizionali (Reg. UE 2022/2104
  art. 10 lett. a).
- «Estratto a freddo»: solo olio extra vergine o vergine ottenuto a meno di 27 °C per percolazione o
  centrifugazione (art. 10 lett. b).
- Per usare le diciture il frantoio presenta la «Dichiarazione a freddo» (DM 8077/2009 art. 8; guida
  SIAN v6 §12.2): vale finché non cambia qualcosa nell'impianto. Data e riferimento si registrano
  nelle regole della qualità.
- La conformità si prova anche con le registrazioni automatiche delle temperature (Reg. UE 2022/2105
  art. 5 par. 2).
- Quali punti di misura devono stare sotto i 27 °C è una domanda aperta all'ICQRF. Per
  impostazione predefinita contano tutte le letture della molitura; la regola **Punti di misura che contano** può limitarli.
- Le menzioni valgono solo per extra vergine e vergine: il cartello e la scheda **Botti** non le
  riportano su altre categorie.

### Cartello del recipiente

Il cartello si aggiorna contestualmente alla classificazione e a ogni operazione che cambia categoria,
origine o indicazioni facoltative (art. 5-bis c. 1 DM 23/12/2013; circolare ICQRF 0316321/2025). La
mancata tenuta dei cartelli è sanzionata dal D.Lgs. 103/2016 art. 8. La campagna di raccolta compare
solo se tutto l'olio della botte viene dalla stessa raccolta (Reg. UE 2022/2104 art. 11).

### Campioni e analisi

- Il campione di una botte richiede che il proprietario avesse olio in quella botte al momento del
  prelievo: altrimenti **Il proprietario non aveva olio in questa botte in quel momento.**
- Il campione di un lotto stornato è rifiutato: **Il lotto è stornato.**
- Il giorno di invio non precede il prelievo, e richiede il laboratorio.
- Dopo la registrazione del campione cambiano solo i dati della spedizione: per il resto storna il
  campione e registralo di nuovo.
- La data del rapporto non precede il prelievo; **Ricevuto il** non precede la data del rapporto.
- Md e Mf vanno da 0 a 10.

### Controlli della classificazione

Il programma rilegge l'analisi con i limiti in vigore al giorno del prelievo e a quello della
classificazione, e usa il risultato più severo.

| Caso | Cosa succede |
|---|---|
| Categoria più alta di quella che l'analisi dimostra | Rifiutata: **L'analisi non dimostra la categoria scelta.** Nessuna conferma la supera: sarebbe una falsa designazione. |
| Extra vergine o vergine senza Md e Mf | Rifiutata: **Senza Md e Mf l'olio non si classifica extra vergine né vergine.** |
| Campione di un'altra botte o proprietario | Rifiutata: **Il campione è di un'altra botte o di un altro proprietario.** |
| Campione successivo alla data della classificazione | Rifiutata: **Il campione è successivo alla classificazione.** |
| Analisi o campione stornati | Rifiutata: **L'analisi o il suo campione sono stornati.** |
| Nessuna analisi | Regola: **Blocca** (predefinita per extra vergine e vergine) o conferma con motivo (predefinita per il lampante: declassare non è un rischio di frode). |
| Campione della botte prelevato prima di un carico successivo, di qualsiasi proprietario | Regola: **Blocca** (predefinita) o conferma con motivo. |
| Campione di una partita, mentre la botte contiene anche altri carichi | Il campione non è rappresentativo (Reg. UE 2022/2105 art. 5 par. 2). Regola: conferma con motivo (predefinita) o **Blocca**. |
| Manca un parametro chimico della categoria scelta | Regola: conferma con motivo (predefinita) o **Blocca**. |
| Laboratorio non accreditato, panel non riconosciuto | Regola: conferma (predefinita) o solo avviso. Il panel conta solo per extra vergine e vergine. |
| Analisi più vecchia dell'età massima dal prelievo | Avviso **Analisi vecchia di N giorni** (il valore predefinito è 60 giorni). |
| Categoria più bassa della proposta | Avviso **Categoria inferiore a quella dell'analisi**. |

Quello che è stato confermato, con il motivo, resta nel registro delle attività. Per l'autocontrollo
la norma letta non impone un laboratorio accreditato né un panel riconosciuto: è una domanda aperta
all'ICQRF, e per questo il programma chiede solo una conferma.

### Regole della qualità

Nella scheda **Qualità** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
gli amministratori impostano:

| Campo | Valori | Predefinito |
|---|---|---|
| **Extra vergine e vergine senza analisi** | **Blocca**, **Chiedi una conferma** | **Blocca**. Vale per la classificazione e anche per la categoria di una bozza SIAN di T0A, T0B o C4: con **Blocca** la bozza offre l'extravergine e il vergine solo se un'analisi della partita, della molitura o della botte li dimostra, con tutti i parametri presenti e nei limiti; altrimenti l'olio resta in attesa di classificazione (vedi [Registro SIAN](/manuale/funzioni/sian/registro/#la-categoria-dellolio-molito)) |
| **Lampante senza analisi** | **Blocca**, **Chiedi una conferma** | **Chiedi una conferma**. Con **Blocca** anche la bozza SIAN di T0A, T0B o C4 offre il lampante solo se c'è un'analisi, qualunque sia il suo risultato |
| **Campione della botte precedente a un carico** | **Blocca**, **Chiedi una conferma** | **Blocca** |
| **Campione della partita in una botte con altri carichi** | **Blocca**, **Chiedi una conferma** | **Chiedi una conferma** |
| **Parametro chimico mancante nell'analisi** | **Blocca**, **Chiedi una conferma** | **Chiedi una conferma** |
| **Età massima dell'analisi (giorni)** | da 1 a 730; vuoto = mai | 60 |
| **Laboratorio non accreditato** | **Solo avviso**, **Chiedi una conferma** | **Chiedi una conferma** |
| **Panel non riconosciuto** | **Solo avviso**, **Chiedi una conferma** | **Chiedi una conferma** |
| **Menzione «a freddo» sulle bozze** | **Suggerita**, **Mai dal sistema** | **Suggerita** |
| **Punti di misura che contano** | i punti; nessuno = tutte le letture | nessuno |
| **Anni di conservazione** | da 1 a 30, dalla fine della campagna: è un minimo, il programma non cancella nulla | 5 (da verificare) |
| **Dichiarazione a freddo presentata il** | una data | vuoto |
| **Riferimento della dichiarazione** | il numero o il protocollo del Portale dell'olio | vuoto |
| **Dichiarazione ritirata il** | una data, non prima della presentazione | vuoto |

Dal giorno del ritiro della dichiarazione nessuna molitura è idonea.

### Documenti oltre la conservazione

Nella stessa scheda, sotto le regole, gli amministratori vedono il riquadro **Documenti oltre la
conservazione**. Conta i campioni delle campagne finite prima della data limite, le loro analisi e i
rapporti di prova allegati. La data limite è oggi meno gli **Anni di conservazione**. Il riquadro
mostra solo i numeri: non elenca i documenti e non li cancella. Vedi
[Regole amministrative](/manuale/amministrazione/regole-amministrative/#qualità).

## Problemi frequenti

**Tutte le moliture sono «Non idonea» con «Sistema di estrazione della linea non indicato».**
La linea non ha il sistema di estrazione. Un amministratore lo indica nella scheda **Linee**, poi
**Ricalcola** sulle moliture già completate.

**Le moliture sono «Non idonea» con «Linea non indicata».**
Ci sono più linee attive e la molitura è partita senza linea: con **Non indicata**, o con
**Avanza…** e **Non indicata: nessuna linea registrata** quando né la prenotazione né la linea
liberata dalla molitura completata le hanno dato una linea. Vedi l'avviso in
[Linee di lavorazione](#linee-di-lavorazione). Apri il **Dettaglio** della molitura e registra una
lettura a mano scegliendo la **Linea**: la molitura prende quella linea e, se è completata,
l'idoneità si ricalcola (vedi [Registrare una lettura a mano](#registrare-una-lettura-a-mano)).

**«Indica la linea della lettura.» sotto Linea.**
La molitura non ha una linea sua. Quando hai aperto il dettaglio c'era una sola linea attiva, poi
un amministratore ne ha creata o attivata un'altra. Il dettaglio si rilegge e compare **Linea**:
scegli la linea e premi di nuovo **Registra la lettura**.

**«Nessuna linea attiva: un amministratore la attiva nella scheda Linee.»**
La molitura non ha una linea e nel frantoio non c'è nessuna linea attiva, quindi non c'è una linea
da scegliere. Un amministratore attiva la linea nella scheda **Linee**, con **Modifica** e
**Attiva**; poi riapri il dettaglio e registra la lettura.

**«Manca la «Dichiarazione a freddo»».**
Le regole della qualità non hanno la data di presentazione, oppure la dichiarazione è ritirata. Un
amministratore la registra nelle Regole amministrative.

**«Il campione è stato prelevato prima di un carico successivo nella botte.»**
Dopo il prelievo nella botte è entrato altro olio: il campione non rappresenta più la botte. Preleva
un nuovo campione e registra la nuova analisi.

**«Il campione ha analisi valide: stornale prima.»**
Storna prima le analisi del campione, poi il campione.

**«Una classificazione si basa su questa analisi: stornala prima.»**
Un amministratore storna la classificazione dal Registro SIAN, poi puoi stornare l'analisi.

**Nel campo Analisi della classificazione non c'è il rapporto.**
Il campo elenca solo le analisi valide dei campioni prelevati da quella botte per quel proprietario
(soggetto **Botte e proprietario**) e dei campioni delle partite che la molitura ha messo in quella
botte (soggetto **Partita**): le partite del cliente, o quelle del conto proprio per l'olio del
**Frantoio**. Le analisi di un campione di lotto non compaiono: in questo caso preleva il campione
dalla botte.

**«Il rapporto di prova è già allegato.»**
Il rapporto si allega una sola volta. Se il file è sbagliato, storna l'analisi e registrala di nuovo.

## Vedi anche

- [Botti](/manuale/funzioni/molitura/botti/): giacenze e movimenti dell'olio.
- [Molitura](/manuale/funzioni/molitura/molitura/): completamento e destinazione dell'olio.
- [Registro SIAN](/manuale/funzioni/sian/registro/): classificazioni e righe T10, O0, T11, O1.
- [Etichette](/manuale/funzioni/prodotto/etichette/): le menzioni sull'etichetta del confezionato.
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

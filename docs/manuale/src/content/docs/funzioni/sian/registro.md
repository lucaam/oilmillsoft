---
title: Registro SIAN
description: Le bozze del registro telematico degli oli, da dove nascono, come si rivedono e si confermano entro il termine.
sidebar:
  order: 1
---
<!-- uc: UC-SIA-01, UC-SIA-02, UC-SIA-05 -->


Il registro telematico degli oli del SIAN (detto anche RTO) raccoglie ogni operazione su olive
e olio: carichi, scarichi, travasi, confezionamento, vendite. Lo tiene il frantoio, anche per
l'olio dei clienti [conto terzi](/manuale/riferimento/glossario/) (DM 23/12/2013 art. 5 c. 1). Le quantità sono in kg, ogni
operazione ha il suo codice e va registrata entro 6 giorni.

OilMillSoft prepara le registrazioni dalle operazioni di tutti i giorni. Ognuna nasce come
**bozza**: una persona la rivede, la conferma con il proprio nome e poi la invia al portale.
Nulla parte da solo: è una decisione del titolare. Dal menu, in **Amministrazione**, apri **Registro SIAN**.

La pagina serve al personale d'ufficio e agli amministratori. Il lavoro del registro è diviso
in queste pagine:

- questa pagina: come nascono le bozze, come si rivedono, si confermano e si tengono nei termini;
- [Controlli del registro](/manuale/funzioni/sian/controlli/): cosa verifica il programma prima della
  conferma e dell'invio;
- [Invio ed esiti](/manuale/funzioni/sian/invio/): il file per il portale, l'esito, le rettifiche e
  le registrazioni fatte a mano;
- [Classificazione e certificazione](/manuale/funzioni/sian/classificazione/): la categoria dell'olio
  dopo l'analisi e la certificazione DOP/IGP;
- [Codici e anagrafiche](/manuale/funzioni/sian/codici/): i codici delle operazioni, il codice
  soggetto dei clienti, la capacità delle botti;
- [Autoconsumo](/manuale/funzioni/sian/autoconsumo/): il fascicolo aziendale e la soglia dei 350 kg.

In ogni scheda del registro una riga ricorda: "Il file d'invio è in formato provvisorio: le righe si
inseriscono a mano sul portale SIAN.". Il link **Come si invia** apre la pagina
[Invio ed esiti](/manuale/funzioni/sian/invio/) di questo manuale.

:::caution[Formato del file provvisorio]
Il file che il programma genera usa il formato provvisorio **CSV per la revisione e l'inserimento
a mano**, che nella scheda **Invii ed esiti** compare con il codice `provisional_csv_v0`. Non è il
tracciato ufficiale S-AGE-ABAA-C3-11002, che non è ancora disponibile. Serve per rivedere le
righe e inserirle a mano sul portale SIAN. Il caricamento e l'esito restano a cura
dell'amministrazione.
:::

<!-- screenshot: sian-da-rivedere | /sian_registry?tab=drafts | admin | La scheda Da rivedere, ordinata per scadenza -->

![La scheda Da rivedere, ordinata per scadenza](../../../../assets/screenshot/sian-da-rivedere.png)

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non vedono il registro.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere il registro e le scadenze in dashboard | Sì | Sì | Sì |
| Verificare le righe (**Verifica**) | Sì | Sì | Sì |
| Completare documento, note e gli altri campi modificabili di una bozza | Sì | Sì | Sì |
| Impostare il codice soggetto SIAN di un cliente | Sì | Sì | Sì |
| Classificare l'olio, registrare una certificazione DOP/IGP | Sì | Sì | Sì |
| Confermare, ritirare la conferma, scartare, rettificare | Sì | Sì | Secondo la regola |
| Generare e scaricare il file, segnarlo caricato, importare l'esito | Sì | Sì | Secondo la regola |
| Registrare una riga inserita a mano sul portale | Sì | Sì | Secondo la regola |
| Stornare una classificazione, annullare una certificazione | Sì | Sì | No |
| Ricreare le bozze mancanti (**Ricrea bozze**) | Sì | Sì | No |
| Cambiare le regole del registro | Sì | Sì | No |
| Modificare i codici SIAN | Sì | No | No |

"Secondo la regola": decide la regola **Chi conferma** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Registro SIAN**.
Il valore predefinito è **Amministratori**; con **Amministratori e ufficio** anche il ruolo Ufficio
conferma e invia. Chi non può confermare vede la scritta "La conferma e l'esportazione spettano
ai ruoli delle regole SIAN."

## Come nascono le bozze

Ogni fatto del programma che va nel registro crea una bozza con il suo codice. Il fatto è la
**Sorgente** della riga: nel pannello della riga, sezione **Dettaglio della riga**, lo apri con
**Apri**. Per un lotto del
frantoio (righe L, L1, L2) e le vendite con DDT del suo olio (S1-S3) **Apri** porta a **Prodotto
finito**, scheda **Magazzino**; per il lotto di un cliente (TL, TL1, TL2) apre in
**Confezionamento** la richiesta di confezionamento del lotto, oppure l'elenco delle richieste se
il lotto non ne ha una.

Il **Dettaglio della riga** raccoglie i campi che vengono dal fatto, in sola lettura, e la
**Sorgente**. Per una bozza che puoi modificare il pannello mostra prima **Campi modificabili** e
tiene chiuso il **Dettaglio della riga**: aprilo quando ti serve. Per le altre righe è già aperto.

In fondo al **Dettaglio della riga**, a chi può confermare il registro, compare la **Chiave della
sorgente**, per esempio batch:12:T0A, con **Copia**. Le righe registrate senza un fatto del gestionale
non la mostrano. **Registra a mano** non chiede la chiave: con **Su un fatto del gestionale** il fatto
si cerca per codice, cliente, botte, lotto o partita (vedi
[Registrare una riga inserita a mano sul portale](/manuale/funzioni/sian/invio/#su-un-fatto-del-gestionale)).
I fatti che non hanno una riga sono nella scheda
[Fatti senza riga](/manuale/funzioni/sian/invio/#fatti-senza-riga).

| Fatto | Codice della bozza |
|---|---|
| Molitura completata, olio restituito subito al cliente | T0A, senza botte, con le olive della partita e tutto l'olio, [molenda](/manuale/riferimento/glossario/) compresa |
| Molitura completata, olio messo in una botte del frantoio | T0B, con la botte |
| Molenda di una T0A messa in una botte del frantoio | C4 del frantoio |
| Molenda di una T0B | T6 di scarico al cliente, poi C4 di carico del frantoio |
| Ritiro dell'olio sfuso del cliente | T6, con il DDT dello sfuso se c'è |
| Perdita di olio | TP1 per l'olio di un cliente, SP per l'olio del frantoio |
| Travaso | T12 per l'olio di un cliente, M1 per l'olio del frantoio |
| Classificazione dell'olio dopo l'analisi | T10 o O0; T11 o O1 per un cambio di categoria |
| Confezionamento | TL o TL1, con il lotto; TL2 per l'etichettatura di un lotto TL1 |
| DDT di restituzione dell'olio confezionato | T9, una riga per lotto |
| Uscite e inventari della sansa | G3, G4, G5, G9, G6, G7 (vedi [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/)) |
| Conto proprio: moliture, conferimenti, acquisti e vendite di sfuso | B3 (oppure B0 e B2), A1, A2, A3, AP, C0, C1, C2, S1-S5 (vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)) |
| Vendite al banco e movimenti del prodotto finito del frantoio | S0, S6, S9, C8, X (vedi [Banco](/manuale/funzioni/vendite/banco/) e [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/)) |
| Certificazione dell'olio DOP/IGP del frantoio | C9 |

Alcuni fatti creano una bozza senza codice: il badge **Codice da scegliere** lo segnala e
il personale d'ufficio sceglie il codice prima della conferma. Succede per un travaso che fa perdere la
qualifica biologica, per una miscela di provenienze confermata in una botte, per la sansa di un
cliente o per una sansa smaltita come rifiuto. Il programma suggerisce un codice.

Non hanno una riga propria il carico della molitura in botte e la correzione dell'olio in botte
(li segue la T0B), lo scarico della botte per il confezionamento (lo registra il TL), le giacenze
iniziali e i dati importati dal vecchio gestionale, che fanno da base al registro.

### Quando il fatto cambia

Le quantità, il soggetto, le botti e il lotto della riga vengono sempre dal fatto. Se il fatto
cambia, la riga lo segue:

- una **Bozza** prende i valori nuovi;
- una riga **Confermata** o che **Attende la seconda conferma** torna **Bozza** con il badge
  **Da rivedere**: va confermata di nuovo;
- una riga già inviata non cambia: nasce una rettifica in bozza, collegata alla riga inviata
  (vedi [Invio ed esiti](/manuale/funzioni/sian/invio/#rettifiche-e-annullamenti));
- se il fatto sparisce (destinazione cambiata, consegna annullata, movimento o lotto stornato, DDT
  annullato), una bozza diventa **Annullata**; una riga inviata riceve un annullamento in bozza.

Se una molitura torna in coda, il programma cancella le sue righe mai inviate.

## Le schede del registro

| Scheda | Cosa mostra |
|---|---|
| **Da rivedere** | Le bozze e le righe che attendono la seconda conferma, ordinate per scadenza |
| **Confermate** | Le righe confermate, pronte per il file |
| **Inviate** | Le righe esportate, con l'esito del SIAN |
| **Invii ed esiti** | I file generati, il caricamento e l'esito (vedi [Invio ed esiti](/manuale/funzioni/sian/invio/)) |
| **Tutte** | Tutte le righe, con i filtri **Stato**, **Codice**, **Campagna**, **Scadenza**, **Cliente** e **Solo l'ultima revisione** |
| **Classificazioni** | Le classificazioni dell'olio (vedi [Classificazione e certificazione](/manuale/funzioni/sian/classificazione/)) |
| **Certificazioni DOP/IGP** | Le certificazioni dell'olio DOP/IGP del frantoio |
| **Codici** | I codici delle operazioni (vedi [Codici e anagrafiche](/manuale/funzioni/sian/codici/)) |

Gli stati di una riga sono: **Bozza**, **Attende la seconda conferma**, **Confermata**,
**Esportata**, **Acquisita**, **Acquisita con errori**, **Respinta**, **Annullata**.

### La tabella delle righe

Le schede **Da rivedere**, **Confermate**, **Inviate** e **Tutte** mostrano le righe in una tabella,
25 per pagina: per vederne di più cambia **Righe per pagina**. **Apri**, alla fine di ogni riga, apre
il pannello della riga. Sul telefono, e in modalità touch sotto i 992 px, ogni riga è una scheda con
il soggetto per titolo e il codice in un riquadro: toccala per aprirla.

| Colonna | Cosa mostra | All'apertura |
|---|---|---|
| **Scadenza** | il termine della riga, con un'icona, una parola e la data, per esempio "Scaduta 05/12/26" (vedi [Le scadenze](#le-scadenze)) | visibile |
| **Data** | la data dell'operazione | visibile solo in **Inviate** |
| **Codice** | il codice dell'operazione; passa con il mouse sopra il codice per leggerne la descrizione | sempre visibile |
| **Soggetto** | il numero e il nome del cliente, oppure il frantoio | visibile |
| **Botte / lotto** | la botte, le due botti di un travaso o il lotto | visibile |
| **Olive** | i kg di olive delle righe di una molitura | nascosta |
| **Olio** | i kg di olio, o i kg di sansa seguiti da «sansa», con il badge **misurato ≠ registrato** | visibile |
| **Litri** | i litri di olio | nascosta |
| **Documento** | tipo, numero e data del documento | nascosta |
| **Stato** | lo stato e i badge della riga | sempre visibile |
| **Controlli** | l'esito dei controlli (vedi [Verificare e confermare le righe](#verificare-e-confermare-le-righe)) | visibile; non c'è in **Inviate** |
| **Numero SIAN** | il numero dato dal SIAN all'esito | visibile in **Inviate**, nascosta in **Tutte**; non c'è nelle altre schede |

Le colonne nascoste si mostrano con **Colonne**. **Codice** e **Stato** restano sempre. La scelta vale
per quella scheda del registro e resta su questo dispositivo. In **Inviate** le righe sono ordinate per **Data**,
dalla più recente; nelle altre schede per **Scadenza**, dalla più vicina. Premi il titolo di
**Scadenza** o di **Data** per cambiare l'ordine.

Sul telefono ogni riga diventa una scheda: in alto il **Codice**, poi lo stato e i controlli, poi le
altre colonne visibili con il loro nome, e **Apri** in fondo. Si seleziona con la casella in alto a
sinistra della scheda. Una riga su cui non si può fare nessuna azione ha la casella disattivata,
con il suggerimento **Nessuna azione possibile su questa riga.**

Nella scheda **Tutte** i filtri stanno sopra la tabella: **Stato**, **Codice**, **Campagna**,
**Scadenza** (**Qualsiasi**, **Scadute**, **In scadenza**), **Cliente** e **Solo l'ultima revisione**.
I filtri restano nell'indirizzo della pagina.

Dalla [riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/) il registro si
apre già filtrato su una partita: il filtro compare come **Partita n. … (…)**, con il numero della
partita e la campagna, per esempio "Partita n. 12 (2026/27)", e si toglie con **Togli il filtro**.
Se il programma non trova più la partita, il filtro compare come "Partita (id …)".

## Rivedere e completare una bozza

1. Dal menu, in **Amministrazione**, apri **Registro SIAN**. Si apre la scheda **Da rivedere**.
2. Apri la riga. In alto trovi **Campi modificabili**. I campi che vengono dal fatto, in sola
   lettura, e la **Sorgente** sono nel **Dettaglio della riga**, chiuso: aprilo se ti servono.
3. In **Campi modificabili** completa quello che serve:
   - **Tipo di documento**, **Numero del documento** e **Data del documento**: il giustificativo
     dell'operazione. Con **Vedasi note** scrivi il riferimento nelle **Note**;
   - **Note**, senza dati personali;
   - **Codice dell'operazione**, solo per le righe con **Codice da scegliere**;
   - **Data dell'operazione**, solo per T0A e T0B, tra la prima pesata e la fine della molitura.
     Sotto il campo compare "Dal … al … (dalla prima pesata alla fine della molitura)."; se la
     prima pesata e la fine della molitura sono nello stesso giorno, "Solo il … (dalla prima
     pesata alla fine della molitura).";
   - **Categoria**, solo per i carichi (T0A, T0B, C4, SS): il programma propone **Olio in attesa di
     classificazione**. Per T0A, T0B e C4 vedi [La categoria dell'olio molito](#la-categoria-dellolio-molito);
   - **Categoria finale**, per i travasi e i cambi di categoria;
   - **Estratto a freddo** e **Prima spremitura a freddo**, solo per T0A e T0B (vedi
     [Qualità](/manuale/funzioni/molitura/qualita/));
   - i campi DOP/IGP, per l'olio DOP/IGP (vedi
     [Classificazione e certificazione](/manuale/funzioni/sian/classificazione/#campi-dopigp-di-una-riga)).
4. Scrivi il **Motivo**, da 10 a 300 caratteri.
5. Premi **Salva le modifiche**. Compare "Modifiche salvate."

La modifica, con chi l'ha fatta e il motivo, resta nel registro delle attività: la vedi nello
**Storico** della riga e nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione),
che non la cancella mai in automatico.

I tipi di documento sono:

| Tipo di documento | Cos'è |
|---|---|
| **DDT del frantoio** | il documento di trasporto emesso dal frantoio |
| **DDT del cliente** | il documento di trasporto del cliente, per esempio quello delle olive conferite |
| **Fattura** | una fattura |
| **Documento commerciale** | lo scontrino del registratore telematico |
| **Nessun documento** | l'operazione non ha un giustificativo |
| **Vedasi note** | il riferimento è scritto nelle **Note** |
| **Rapporto di prova** | l'analisi di laboratorio, per esempio quella di una classificazione (T10, O0, T11, O1) |
| **Formulario di identificazione dei rifiuti (FIR)** | il formulario della sansa o delle acque di vegetazione mandate via come rifiuto |
| **Ricevuta del frantoio (pesata o acquisto)** | la ricevuta di pesata o d'acquisto del frantoio, per esempio per un acquisto di olive (A1) senza il DDT del fornitore |
| **Certificato dell'organismo di controllo** | il certificato della certificazione DOP/IGP (C9) |

Due punti sono domande aperte all'ICQRF: come si cita il rapporto di
prova sulla riga di una classificazione, e se la ricevuta di pesata del frantoio basta come
giustificativo di un A1.

### La categoria dell'olio molito

La **Categoria** di una T0A, T0B o C4 segue le regole dell'analisi della classificazione, nella
scheda **Qualità** delle Regole amministrative (vedi [Qualità](/manuale/funzioni/molitura/qualita/)).
Sotto il campo leggi "Senza analisi l'olio molito resta in attesa di classificazione.".

L'elenco offre le categorie che il programma accetta per quella riga: **Olio in attesa di
classificazione**, la categoria salvata, quelle che le regole ammettono senza analisi e quelle che
un'analisi dimostra. Contano le analisi non stornate di un campione non stornato della partita,
della molitura, oppure della botte e del proprietario della riga prelevato dal giorno
dell'operazione in poi. Per una categoria con la regola su **Blocca**:

- l'extravergine e il vergine compaiono solo se un'analisi li dimostra, come per la **Categoria
  proposta** in [Qualità](/manuale/funzioni/molitura/qualita/#limiti-di-legge-e-categoria-proposta):
  tutti i parametri che la categoria limita sono presenti e nei limiti. Il programma legge
  l'analisi con i limiti del giorno del prelievo e con quelli del giorno dell'operazione, e usa il
  risultato più severo. A differenza della classificazione, un parametro mancante non si supera
  con un motivo: l'olio resta in attesa;
- il lampante compare con qualsiasi analisi.

Con i valori predefiniti e senza analisi scegli tra **Olio in attesa di classificazione** e
**Olio di oliva lampante**: l'extravergine e il vergine chiedono l'analisi, il lampante si salva con
il **Motivo** della modifica.

L'extravergine e il vergine all'olio di una botte li dà la
[classificazione](/manuale/funzioni/sian/classificazione/) (T10 o O0), con l'analisi. Da una bozza
T0B o C4, che hanno la botte:

1. Sotto la **Categoria** premi **Classifica l'olio della botte**. Si apre la scheda
   **Classificazioni** del registro, filtrata su quella botte.
2. Registra la classificazione (vedi [Classificare l'olio](/manuale/funzioni/sian/classificazione/#classificare-lolio)).

La T0A non ha la botte, quindi non ha il pulsante.

Una categoria che le regole bloccano si salva solo con un'analisi che la dimostra. Se le analisi
cambiano mentre la riga è aperta, per esempio perché una viene stornata, il salvataggio è
rifiutato e sotto il campo compare:

- "Le analisi non dimostrano «…»: all'ultima mancano …." se la riga ha analisi, ma nessuna
  dimostra la categoria scelta, e all'analisi prelevata per ultima mancano dei parametri che la
  categoria limita. Il messaggio nomina la categoria e i parametri, per esempio "all'ultima mancano
  K232, ΔK": completali nell'analisi, in
  [Qualità](/manuale/funzioni/molitura/qualita/#registrare-il-rapporto-di-prova);
- "Le analisi dell'olio non dimostrano questa categoria." negli altri casi in cui la riga ha
  analisi ma nessuna dimostra la categoria scelta, per esempio con i valori fuori dai limiti;
- "Senza analisi l'olio molito resta in attesa: registra la classificazione con l'analisi." se la
  riga non ha più analisi.

Quando salvi una categoria che un'analisi dimostra, la riga tiene il riferimento a quell'analisi.
Nel **Dettaglio della riga**, dopo la **Categoria**, compare **Analisi della categoria** con il
rapporto di prova: "Rapporto … del …", oppure "Analisi (id …)" se il programma non riesce a
leggere il rapporto. **Apri le analisi** apre la scheda **Analisi** della pagina **Qualità**. Se il
fatto cambia la categoria della riga, il riferimento all'analisi si toglie.

### Correggere un valore che viene dal fatto

Quantità, soggetto, botti e lotto non si modificano nella riga: si correggono alla sorgente, e la
bozza li riprende da sola.

| Cosa è sbagliato | Dove si corregge |
|---|---|
| L'olio misurato | Con la correzione dell'olio della molitura (vedi [Molitura](/manuale/funzioni/molitura/molitura/)) |
| Cliente o botti di un movimento | Storna il movimento e registralo di nuovo (vedi [Botti](/manuale/funzioni/molitura/botti/)) |
| La provenienza | Nelle pesate della partita o nella botte |
| Lotto o DDT | Storna il lotto o annulla il DDT (vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/)) |
| La data di un'operazione diversa da T0A e T0B | Nella data del fatto |
| La categoria di uno scarico | Deriva dalla giacenza della botte: classifica l'olio o correggi il carico |

### Olio misurato e olio registrato

Dopo una correzione applicata dell'olio della molitura, le righe con l'olio della molitura (T0A,
T0B; B3 o B2 per il conto proprio) mostrano anche l'olio misurato al completamento. Una bozza prende
l'olio corretto; una riga già inviata tiene il suo olio, e la rettifica porta quello corretto (vedi
[Quando il fatto cambia](#quando-il-fatto-cambia)). L'olio misurato compare anche se le correzioni
hanno poi riportato l'olio al valore misurato: in quel caso lo scostamento è 0. Compare in due
punti:

- nel **Dettaglio della riga**, **Olio misurato** dice i kg misurati e lo scostamento dell'olio della
  riga, in kg e in percentuale;
- nell'elenco, sotto l'**Olio**, compare il badge **misurato ≠ registrato** quando lo scostamento
  supera la **Tolleranza** delle regole. Passa con il mouse sopra il badge per leggere l'olio
  misurato, quello registrato, lo scostamento e la tolleranza. Il badge compare anche nel **Dettaglio della riga**,
  accanto a **Olio misurato**.

La **Tolleranza** è una percentuale, da 0 a 100 con al massimo 2 decimali. Il valore predefinito è 0:
ogni scostamento mostra il badge. La impostano gli amministratori nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/#registro-sian), scheda
**Registro SIAN**, riquadro **Olio misurato**. Il ruolo Ufficio non apre quella pagina: legge la
tolleranza nel suggerimento del badge.

Ogni correzione, con l'olio prima e dopo, è nello **Storico delle correzioni** della molitura (vedi
[Molitura](/manuale/funzioni/molitura/molitura/#lo-storico)). La tolleranza vale solo per il badge:
la [riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/) apre il punto **SIAN
diverso dall'olio misurato** a ogni differenza tra l'olio inviato e quello della molitura, senza
tolleranza.

## Verificare e confermare le righe

1. Nella scheda **Da rivedere** seleziona le righe. Il contatore **Righe selezionate: N** dice
   quante sono.
2. Premi **Verifica**. Il programma esegue i controlli e risponde con "Verifica: ... senza
   problemi, ... con avvisi, ... con blocchi." La colonna **Controlli** mostra per ogni riga
   **Controlli superati**, **Avvisi: N**, **Blocchi: N** o, se la riga non è ancora verificata,
   **Da verificare**. Passa con il mouse sopra il distintivo per leggere i nomi dei controlli non
   superati; cosa verifica ognuno è in [Controlli del registro](/manuale/funzioni/sian/controlli/).
3. Premi **Conferma**: il pulsante riporta il numero delle righe selezionate che si possono
   confermare. Si apre **Conferma delle registrazioni SIAN**, che ripete i controlli sulle righe
   selezionate, insieme.
4. Leggi il riepilogo:
   - **Escluse da un blocco**: righe che non si confermano finché non le correggi;
   - **Serve un altro utente**: righe di cui hai già dato la prima conferma;
   - **Avvisi da accettare**: spunta ogni avviso. L'icona **Cosa verifica il controllo** accanto
     all'avviso spiega cosa controlla. L'accettazione resta nello storico con il tuo nome.
5. Se una riga è oltre il termine, scegli il **Motivo della registrazione tardiva** e scrivi la
   **Spiegazione**, da 10 a 300 caratteri.
6. Premi **Conferma**. Compare "Confermate: ...; in attesa della seconda conferma: ...".

Le righe confermate prendono il **Numero di registrazione interno**, che non cambia più, e
passano nella scheda **Confermate**. Da qui si genera il file: vedi
[Invio ed esiti](/manuale/funzioni/sian/invio/).

Conferma insieme le righe che dipendono l'una dall'altra, per esempio la T0B e il T6 della stessa
botte: il controllo della giacenza le legge nell'ordine delle date. Cosa controlla il programma è
in [Controlli del registro](/manuale/funzioni/sian/controlli/).

### Con i quattro occhi

Con la regola **Quattro occhi su ogni riga: un secondo utente conferma**, la prima conferma
porta la riga a **Attende la seconda conferma**. Un secondo utente, diverso dal primo, la
conferma di nuovo dalla scheda **Da rivedere**. Chi ha dato la prima conferma legge "Hai dato la
prima conferma (...): la seconda la dà un altro utente." Per impostazione predefinita la regola è spenta.
Con la regola accesa aspetta un secondo utente anche una registrazione a mano (vedi
[Invio ed esiti](/manuale/funzioni/sian/invio/#con-i-quattro-occhi)). Le regole dei quattro occhi,
una volta accese, le spegne solo il **Superuser**.

Le rettifiche di righe già inviate chiedono sempre due utenti, finché è attiva la regola
**Quattro occhi sulle rettifiche di righe già inviate** (attiva per impostazione predefinita).

## Ritirare una conferma

Una riga **Confermata** o che **Attende la seconda conferma**, non ancora esportata, torna in
bozza.

1. Apri la riga.
2. Premi **Ritira la conferma**.
3. Scrivi il **Motivo**, da 10 a 300 caratteri, e premi **Ritira la conferma**. Compare
   "Conferma ritirata."

La riga torna **Bozza** e si modifica di nuovo. Il numero di registrazione interno resta nello
storico. Chi aveva confermato, chi ha ritirato la conferma e il motivo restano nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione), che non li
cancella mai in automatico. Una riga già esportata non si ritira: si corregge con una rettifica.

## Scartare una bozza

Scarta una bozza quando il fatto non va registrato.

1. Apri la bozza. Se è confermata, ritira prima la conferma.
2. Premi **Scarta**.
3. Scrivi il **Motivo**, da 10 a 300 caratteri, e premi **Scarta**. Compare "Bozza scartata."

La bozza diventa **Annullata**, con chi l'ha scartata e quando. **Ricrea bozze** non la riporta
indietro.

## Ricreare le bozze mancanti

Se un fatto non ha la sua bozza (per esempio dopo aver anticipato l'**Inizio del registro**),
gli amministratori la ricreano.

1. Premi **Ricrea bozze**.
2. In **Dal giorno** indica da quando cercare i fatti. Vuoto: tutti, dall'inizio del registro.
3. Premi **Ricrea**.

Compare "Bozze create: ...; già presenti: ...; saltate: ...". Le bozze che esistono già non
cambiano; quelle scartate non tornano.

## Le scadenze

Nell'elenco del registro la colonna **Scadenza** mostra il termine di ogni riga: un'icona, una
parola e la data, per esempio "Scaduta 05/12/26". Passa con il mouse sopra la scadenza per leggere
lo stato per intero:

| Riga | Nella colonna | Passando con il mouse |
|---|---|---|
| Non ancora inviata, termine passato | "Scaduta …" | "Scaduta: il termine di registrazione è passato." |
| Non ancora inviata, termine entro i giorni di preavviso | "In scadenza …" | "In scadenza entro i giorni di preavviso." |
| Esportata in un file non ancora segnato **Caricato sul portale**, termine entro i giorni di preavviso | "In scadenza …" | "In scadenza: il file è esportato ma non ancora caricato sul portale." |
| Esportata in un file non ancora segnato **Caricato sul portale**, termine passato | "Scaduta …" | "Scaduta: il file è esportato ma non ancora caricato sul portale." |
| Termine oltre i giorni di preavviso, oppure file caricato nei termini e in attesa d'esito | "Nei termini …" | "Nei termini." |
| File caricato dopo il termine | "In ritardo …" | "Caricata dopo il termine." |

Una riga acquisita nei termini, respinta o annullata non ha più un termine: la colonna mostra "—".
Una riga esportata conta nelle scadenze come una riga non inviata finché il suo file non è segnato
**Caricato sul portale** (vedi [Invio ed esiti](/manuale/funzioni/sian/invio/#caricare-il-file-sul-portale)).

La [dashboard](/manuale/funzioni/controllo/dashboard/) mostra al personale d'ufficio il riquadro
**Registro SIAN** con due numeri:

- **In scadenza (entro ... giorni)**: righe che scadono entro i **Giorni di preavviso** delle
  regole (il valore predefinito è 2), non ancora inviate oppure esportate in un file non ancora segnato
  **Caricato sul portale**;
- **Scadute**: righe con il termine passato, non ancora inviate oppure esportate in un file non
  ancora segnato **Caricato sul portale**.

**Mostra** apre la scheda **Tutte** filtrata su quelle righe; **Apri il registro** apre il
registro.

Ogni mattina alle 6:30 il programma ricalcola il controllo del termine delle righe già
verificate.

## Regole e controlli

- **Termine.** Una registrazione scade il sesto giorno dopo la data dell'operazione, festivi
  compresi: D+6 è nei termini, D+7 è in ritardo (DM 23/12/2013 art. 5 c. 4; guida SIAN v6 §7.1).
  Per un frantoio in zona senza banda larga il termine è di 7 giorni (guida SIAN v6 §7.3): lo
  attiva la regola **Frantoio in zona senza banda larga (7 giorni)** nella scheda **Giacenze**
  delle Regole amministrative. Il valore viene dalle
  [soglie normative](/manuale/amministrazione/soglie-normative/): una legge nuova è una nuova
  versione della soglia.
- **Termine di una rettifica.** Una rettifica o un annullamento di una riga già acquisita scade
  6 giorni dopo il giorno in cui nasce; la data dell'operazione resta quella del fatto.
- **Ritardo.** Il ritardo si misura sul momento in cui il file è segnato **Caricato sul
  portale**: una riga caricata e in attesa d'esito non è scaduta.
- **Ordine cronologico.** Il registro va tenuto in ordine di data e coerente con le operazioni
  svolte (DM 23/12/2013 art. 5 c. 4): il programma avvisa se ci sono bozze più vecchie non
  inviate per la stessa botte e lo stesso proprietario.
- **Un cliente per riga.** Le operazioni conto terzi si registrano per singolo cliente, senza
  cumulare più clienti (guida SIAN v6 §8.13).
- **Il cliente e il registro.** Il cliente che tiene l'olio per autoconsumo non registra nulla
  (DM 23/12/2013 art. 5 c. 2); tiene un proprio registro se ritira lo sfuso per venderlo (guida
  SIAN v6, p. 14). Vedi [Autoconsumo](/manuale/funzioni/sian/autoconsumo/).
- **Unità.** Lo sfuso in kg, il confezionato in litri (guida SIAN v6 §8.17).
- **Campagna.** Dal 1° luglio al 30 giugno, stabilita dalla data dell'operazione.
- **Nessun legame con la cassa.** Nessun controllo del registro legge incassi, scontrini o
  fatture: i due obblighi sono indipendenti (decisione del titolare).
- **Inizio del registro.** Con la regola **Inizio del registro** non nascono bozze per i fatti
  precedenti a quella data.
- **Senza rete.** Conferme, scarti, file ed esiti richiedono la connessione al server (vedi
  [Senza rete](/manuale/per-iniziare/senza-rete/)).
- **Nessun annulla.** Le azioni del registro non hanno l'annulla: una conferma si ritira, una
  riga inviata si rettifica.

Le regole del registro (chi conferma, quattro occhi, giorni di preavviso, inizio del registro,
tolleranza dell'olio misurato, gravità dei controlli, formato del file, codice dello stabilimento,
CUAA del frantoio, origine predefinita) si impostano nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Registro SIAN**.

:::tip
Conferma la T0B e la classificazione (T10) prima del confezionamento (TL) o del ritiro (T6) dello
stesso olio. Il programma non distingue l'ordine delle operazioni nello stesso giorno: un'uscita
registrata il giorno di una classificazione prende già la nuova categoria.
:::

## Problemi frequenti

**La conferma è esclusa da un blocco "Giacenza del registro non negativa".** Lo scarico (un T6, un
TL) è confermato prima del suo carico. Seleziona anche la T0B o il carico della stessa botte e
conferma le righe insieme.

**"Si modifica solo una bozza: ritira prima la conferma."** Stai modificando una riga confermata.
Premi **Ritira la conferma**, correggi e conferma di nuovo.

**"Il campo ... deriva dalla sorgente."** Il valore viene dal fatto. Correggilo alla sorgente,
come nella tabella di [Correggere un valore che viene dal fatto](#correggere-un-valore-che-viene-dal-fatto).

**"La seconda conferma la dà un altro utente."** Con i quattro occhi la stessa persona non dà
entrambe le conferme. Chiedi a un collega abilitato.

**Una riga ha il badge "Da rivedere".** Il fatto è cambiato dopo la conferma. Controlla i valori
nuovi, accetta l'avviso **Da rivedere dopo una modifica** e conferma di nuovo.

**Una riga ha il badge "misurato ≠ registrato".** L'olio della molitura è stato corretto, e lo
scostamento dall'olio misurato supera la **Tolleranza**. Il badge non blocca la conferma né il file.
Controlla la correzione nello **Storico delle correzioni** della molitura: se è giusta, conferma la
riga come le altre (vedi [Olio misurato e olio registrato](#olio-misurato-e-olio-registrato)).

**La coda non rimuove una partita: "La partita ha righe già inviate al registro SIAN".** Una
partita con righe nel registro resta. Le righe inviate si correggono con una rettifica o un
annullamento (vedi [Invio ed esiti](/manuale/funzioni/sian/invio/#rettifiche-e-annullamenti)).

## Vedi anche

- [Controlli del registro](/manuale/funzioni/sian/controlli/)
- [Invio ed esiti](/manuale/funzioni/sian/invio/)
- [Classificazione e certificazione](/manuale/funzioni/sian/classificazione/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Glossario](/manuale/riferimento/glossario/)

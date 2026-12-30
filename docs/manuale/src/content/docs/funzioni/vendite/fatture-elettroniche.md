---
title: Fatture elettroniche
description: Preparare e generare le fatture FatturaPA, caricarle sullo SdI, importare le ricevute, correggere gli scarti ed emettere le note di credito.
sidebar:
  order: 2
---
<!-- uc: UC-FIS-01, UC-FIS-03 -->


La pagina **Fatture elettroniche** prepara le fatture FatturaPA del frantoio: le fatture delle
[partite](/manuale/riferimento/glossario/), delle vendite di sottoprodotti e di olio sfuso, le
fatture libere, le autofatture della [molenda](/manuale/riferimento/glossario/) e degli acquisti, le
note di credito. Il programma genera il file XML e ne tiene le ricevute. L'invio al Sistema di
Interscambio (SdI) lo fai tu, fuori dal programma. La usa il personale d'ufficio.

Dal menu, in **Clienti e vendite**, apri **Fatture elettroniche**.

:::note
Il programma non invia nulla allo SdI né a un intermediario: la pagina lo ricorda con **Invio
manuale allo SdI**. Scarichi il file XML, lo carichi tu sul portale Fatture e Corrispettivi
dell'Agenzia delle Entrate o su quello del tuo intermediario, poi importi qui le ricevute dello SdI.
:::

Ogni fattura generata diventa anche un documento fiscale con l'etichetta SdI nella scheda
**Documenti fiscali** di **Crediti aperti**: vedi [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/).
Le azioni che scrivono richiedono la connessione al server ([Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

<!-- screenshot: einvoices-elenco | /einvoices?tab=issued | office | Le fatture emesse e inviate, con stato e numero SdI -->

![Le fatture emesse e inviate, con stato e numero SdI](../../../../assets/screenshot/einvoices-elenco.png)

## Chi può fare cosa

La pagina è del personale d'ufficio: **Tablet**, **Mulettista** e **Visualizzatore** non la vedono.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|:-:|:-:|:-:|
| Vedere le fatture, scaricare il file XML e la copia di cortesia | sì | sì | sì |
| Creare, modificare ed eliminare una bozza; ricontrollarla; generarla | sì | sì | sì |
| Segnare una fattura come inviata, importare le ricevute, scaricare lo ZIP | sì | sì | sì |
| Rigenerare e reinviare una fattura scartata | sì | sì | sì |
| Registrare la consegna della copia di cortesia | sì | sì | sì |
| Fatturare una partita o una vendita già certificata da un altro documento, con un motivo | sì | sì | no |
| Creare la nota di credito (TD04) di una fattura emessa | sì | sì | no |
| Annullare una fattura scartata dallo SdI | sì | sì | no |
| Emettere la fattura che sostituisce una fattura annullata dopo lo scarto | sì | sì | sì |
| Registrare un documento commerciale di vendita del registratore telematico | sì | sì | sì |
| Registrare un annullo o un reso del registratore telematico | sì | sì | no |
| Compilare i dati del cliente per la fattura elettronica | sì | sì | sì |
| Modificare i dati del frantoio per la fattura elettronica (**Impostazioni**) | sì | sì | no |
| Riprendere la numerazione da un altro programma (**Impostazioni**) | sì | sì | no |
| Modificare la regola **Fatturazione elettronica** (l'ufficio la legge soltanto) | sì | sì | no |
| Vedere e gestire le fatture per conto dei soci della cooperativa (serie AS) | sì | sì | no |
| Attivare o disattivare la serie dei soci (AS) (**Impostazioni**) | sì | sì | no |

La nota di credito creata da un amministratore è una bozza: la genera, la invia e ne importa le
ricevute anche l'**Ufficio**.

Le fatture per conto dei soci riportano i dati economici dei soci, quindi l'**Ufficio** non le
vede: non compaiono nell'elenco, il filtro **Origine** non offre **Per conto del socio** e il
filtro **Serie** non offre la serie AS. Una loro ricevuta dello SdI importata dall'ufficio è
rifiutata come se la fattura non esistesse («Nessuna fattura generata con il file …»).

## Prima di iniziare: i dati per la fattura

Senza questi dati il programma non genera la fattura e indica cosa manca.

### Dati del frantoio

Li compila un amministratore, una volta sola. Vedi [Impostazioni](/manuale/amministrazione/impostazioni/).

1. Dal menu, in **Sistema**, apri **Impostazioni**.
2. Nella sezione **Dati del frantoio per la fattura elettronica** compila:
   - **Regime fiscale**: il codice RF della tabella in vigore, per esempio RF01 per il regime ordinario;
   - **Sede**: **Indirizzo**, **Numero civico**, **CAP** (cinque cifre), **Comune**, **Provincia** (due lettere), **Nazione**;
   - **Iscrizione al REA**, solo per le società iscritte: **Ufficio (provincia)**, **Numero REA**, **Capitale sociale**, **Socio**; con ufficio e numero serve anche lo **Stato di liquidazione**;
   - **IBAN**: stampato nelle fatture pagate con bonifico (MP05);
   - **Codice destinatario del frantoio** (7 caratteri, serve anche per le autofatture) e **PEC del frantoio**.
3. Premi **Salva i dati per la fattura elettronica**. Il programma conferma con **Dati per la
   fattura elettronica salvati.**

Finché manca un dato, la sezione dice **Per emettere fatture elettroniche mancano: …** con l'elenco.
Ragione sociale e partita IVA vengono dai dati legali del frantoio, nella stessa pagina.

### Dati del cliente

1. Dal menu, in **Clienti e vendite**, apri **Clienti** e apri il cliente.
2. Controlla l'anagrafica: nome o ragione sociale, codice fiscale o partita IVA, indirizzo, CAP,
   comune e provincia. Vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/).
3. Apri la scheda **Fattura elettronica**. Il riquadro **Dati per la fattura elettronica** elenca i
   campi che mancano, oppure dice **Dati completi per emettere una fattura elettronica.**
4. Compila il recapito:
   - **Codice destinatario**: 7 caratteri, lettere maiuscole e cifre;
   - **PEC**: si usa quando manca il codice destinatario;
   - senza codice né PEC la fattura va con il codice 0000000 e devi consegnare al cliente la copia di cortesia.
5. Solo per un produttore agricolo esonerato, a cui fai l'autofattura: compila **Regime fiscale**,
   il regime del cedente.
6. Premi **Salva i dati di fatturazione**.
7. Dopo aver controllato i dati con il cliente premi **Verificati con il cliente**: il programma
   registra la data in **Ultima verifica con il cliente**.

Se un collega ha modificato il cliente nel frattempo, il programma non sovrascrive i suoi dati:
premi **Ricarica** e ripeti la modifica.

## Riprendere la numerazione da un altro programma

Se quest'anno hai già emesso fatture o DDT con un altro programma, indica da dove continuano i numeri
prima di generare il primo documento. Senza questa indicazione la prima fattura di una serie
nell'anno ha il numero 1. Lo fa un amministratore, dalle
[Impostazioni](/manuale/amministrazione/impostazioni/#numerazione-da-un-altro-programma).

1. Dal menu, in **Sistema**, apri **Impostazioni**.
2. In fondo al riquadro **Dati del frantoio per la fattura elettronica**, in **Numerazione da un altro
   programma**, premi **Riprendi la numerazione**. Si apre un pannello con due parti:
   **Progressivo dei file per lo SdI** e **Ultimo documento di una serie**.

<!-- screenshot: settings-numerazione | /settings | admin | Il pannello Numerazione da un altro programma, con il progressivo dei file e l'ultimo documento della serie -->

![Il pannello Numerazione da un altro programma, con il progressivo dei file e l'ultimo documento della serie](../../../../assets/screenshot/settings-numerazione.png)

Ogni modifica chiede un **Motivo**, da 10 a 300 caratteri, senza dati personali. Senza rete **Salva**
resta disattivato.

### Il progressivo dei file per lo SdI

Il nome di ogni file per lo SdI termina, prima dell'estensione, con un progressivo di 5 caratteri,
cifre o lettere maiuscole.
Il pannello mostra **Ultimo progressivo usato: …**, oppure **Nessun progressivo usato finora.**, e il nome
del prossimo file in **Il prossimo file si chiamerà ….**

1. Premi **Imposta l'ultimo progressivo**.
2. In **Ultimo progressivo usato** scrivi il progressivo dell'ultimo file inviato con l'altro
   programma, 5 caratteri. Le lettere diventano maiuscole da sole.
3. Scrivi il **Motivo**.
4. Premi **Salva**. Compare **Progressivo dei file aggiornato.** e il pannello mostra il nome del
   prossimo file.

Il progressivo va solo avanti: il programma rifiuta un valore uguale o precedente all'ultimo usato,
compresi i file generati da questo programma. Nell'ordine le cifre vengono prima delle lettere:
dopo 00009 viene 0000A, dopo 0000Z viene 00010.

### L'ultimo documento di una serie

1. In **Serie** scegli la serie delle fatture, tra quelle attive, oppure **DDT · Documenti di trasporto**.
2. In **Anno** scegli l'anno: quello scorso, quello in corso o il prossimo. Il pannello mostra
   **Ultimo documento dell'altro programma: n. … del …**, oppure **Nessun documento dichiarato: la
   serie parte da 1.**
3. Premi **Indica l'ultimo documento**.
4. In **Ultimo numero emesso** scrivi il numero dell'ultimo documento dell'altro programma in quella
   serie e in quell'anno, fino a 7 cifre. Con 0 togli l'indicazione e la serie riparte da 1.
5. In **Data dell'ultimo documento** scrivi la data di quel documento: deve cadere nell'anno scelto.
   Con il numero 0 il campo non compare.
6. Scrivi il **Motivo**.
7. Premi **Salva**. Compare **Numerazione della serie … nel … salvata.**

Il primo documento della serie in quell'anno riceve il numero successivo: dopo il 40 dell'altro
programma viene il 41. La data indicata vale come quella dell'ultimo documento della serie: una
fattura dello stesso anno con una data precedente non si genera, e il primo DDT dell'anno non può
avere una data precedente («Il DDT n. … è del …: la data non può precederlo.»).

Puoi correggere l'indicazione finché la serie non ha un documento in quell'anno. Dopo, al posto del
pulsante, il pannello dice **La serie … ha già documenti nel …: il punto di partenza non si cambia
più.**

Ogni modifica compare nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) come
**Progressivo d'invio allo SdI impostato** o **Punto di partenza della numerazione impostato**, anche per i DDT.

## Le schede della pagina

| Scheda | Stati che contiene |
|---|---|
| **Bozze** | **Bozza** |
| **Emesse e inviate** | **Generata**, **Inviata**, **Consegnata**, **Non consegnata (emessa)** |
| **Esiti e scarti** | **Scartata dallo SdI**, **Annullata dopo lo scarto** |
| **Tutte** | tutte le fatture |

In ogni scheda filtri per **Cerca** (il numero come stampato, per esempio A/12, oppure il numero o il
nome del cliente), **Tipo**, **Origine**, **Serie**, **Cliente**, **Dal** e **Al**. **Origine**
comprende anche le fatture che non nascono da **Nuova fattura**: **Vendita al banco**, **Per conto
del socio** e **Nota di credito**. **Per conto del socio** in **Origine** e la serie AS in **Serie**
compaiono solo agli amministratori. Nelle schede **Emesse e inviate** e **Tutte** il filtro **Copie di
cortesia da consegnare** mostra solo le fatture la cui copia è ancora da dare al cliente.

L'elenco mostra 25 fatture per pagina. Insieme allo stato, una fattura annullata da una nota di
credito porta **Stornata da nota di credito**, una con la copia ancora da dare **Copia da
consegnare**, un'autofattura **Autofattura**.

## Gli stati di una fattura

1. **Bozza**: non ha numero, si modifica e si elimina.
2. **Generata**: ha il numero della serie e il file XML. Da qui non si modifica più.
3. **Inviata**: hai caricato il file sullo SdI e l'hai segnata come inviata.
4. L'esito arriva con la ricevuta che importi:
   - **Consegnata** (ricevuta di consegna, RC);
   - **Non consegnata (emessa)** (mancata consegna, MC): la fattura è emessa, il cliente la trova nella sua area riservata;
   - **Scartata dallo SdI** (notifica di scarto, NS): la fattura non è emessa.
5. Una fattura scartata si corregge e si reinvia con lo stesso numero, oppure un amministratore la
   porta in **Annullata dopo lo scarto**. Le sue operazioni si fatturano poi con una nuova fattura,
   che la sostituisce.

Solo una fattura **Consegnata** o **Non consegnata (emessa)** certifica le partite, gli incassi e le
vendite che fattura. Una fattura generata e non ancora consegnata non chiude il punto di
riconciliazione **Molitura non certificata** ([Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)).

## Creare una bozza

1. Dal menu, in **Clienti e vendite**, apri **Fatture elettroniche**.
2. Premi **Nuova fattura**.
3. In **Che cosa fatturi** scegli l'origine (tabella sotto).
4. Scegli il **Cliente**. Il programma elenca cosa puoi fatturargli.
5. Seleziona le partite, la vendita o gli acquisti da fatturare, oppure scrivi le righe se la fattura è libera.
6. Se compare **Sostituisce la fattura annullata**, lascia **Nessuna** oppure scegli la fattura
   annullata che questa sostituisce: vedi [Emettere la fattura sostitutiva](#emettere-la-fattura-sostitutiva).
7. Scegli il **Tipo di documento**: **Fattura** (TD01, immediata) o **Fattura differita** (TD24).
   Le autofatture sono sempre TD01: l'autofattura differita mensile non è ancora disponibile.
8. Lascia vuote **Data della fattura** e **Serie** per usare quelle predefinite, oppure scegline una.
9. Se vuoi, indica **Modalità di pagamento**, **Scadenza del pagamento** (richiede la modalità) e
   **Causale**. La causale si stampa nella fattura: non scriverci dati personali di altri.
10. Premi **Crea la bozza**. La bozza si apre con i suoi avvisi.

| Origine | Che cosa fattura | Note |
|---|---|---|
| **Partite** | Le partite molite del cliente con gli addebiti chiusi. I totali sono quelli del riepilogo della partita, molenda compresa | TD01 o TD24. Sono elencate le partite più recenti del cliente |
| **Vendita sottoprodotti** | Una vendita di sansa o nocciolino del cliente ancora senza documento fiscale | Le righe con l'IVA della vendita |
| **Libera** | Righe scritte dall'ufficio, con l'aliquota di ogni riga | Vedi [Fattura libera](#fattura-libera) |
| **Autofattura molenda** | L'olio della molenda ceduto da un produttore agricolo esonerato | TD01 nella serie delle autofatture. Vedi [Autofattura della molenda](#autofattura-della-molenda) |
| **Vendita di sfuso** | Le vendite di olio sfuso del frantoio a un acquirente | TD01, o TD24 con il DDT di ogni vendita. Vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/) |
| **Autofattura acquisti** | Le olive (assunzioni di tipo **Acquisto** con il prezzo approvato) e l'olio comprati da un produttore agricolo esonerato. Un conferimento del socio e le olive proprie non si autofatturano | TD01 nella serie delle autofatture. Vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/) |

Due origini non si scelgono qui: la fattura che il cliente chiede al banco (**Vendita al banco**)
nasce dalla pagina [Banco](/manuale/funzioni/vendite/banco/#chiedere-la-fattura), quella per conto
del socio (**Per conto del socio**) dal pagamento della liquidazione in
[Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/). Entrambe compaiono poi in questa
pagina come le altre, e il filtro **Origine** le distingue. Quelle per conto del socio le vedono
solo gli amministratori.

### Quali partite si possono fatturare

Una partita non si può selezionare quando:
- ha gli addebiti aperti: chiudili prima ([Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/));
- è già in un'altra fattura, anche in bozza: il programma mostra **Già nella fattura** o
  **Già nella bozza** con il link **Apri la fattura**. Elimina la bozza, oppure annulla la fattura con
  una nota di credito;
- è già certificata da un altro documento (**Già certificata per** l'importo): solo un
  amministratore può fatturarla, vedi
  [Fatturare una partita già certificata](#fatturare-una-partita-già-certificata).

Le partite di una fattura sono di un solo cliente. Una partita del conto proprio non si fattura.

### Fattura libera

1. In **Che cosa fatturi** scegli **Libera** e il cliente.
2. Decidi se i prezzi sono **Prezzi IVA inclusa**:
   - acceso: l'imponibile si ricava per aliquota e il totale è quello incassato;
   - spento: i prezzi sono netti e l'IVA si aggiunge per aliquota.
3. Per ogni riga compila **Descrizione**, **Quantità**, **Unità**, il prezzo unitario, **Aliquota IVA**.
   Con aliquota zero scegli la **Natura IVA**.
4. In una fattura differita (TD24) di beni indica il **DDT** di ogni riga.
5. Premi **Aggiungi riga** per le righe successive.

### Autofattura della molenda

Quando il cliente che paga con la molenda è un produttore agricolo esonerato, il frantoio emette
la fattura al suo posto (DPR 633/72 art. 34 c. 6; dal 1/1/2027 TU IVA art. 133 c. 5).

1. In **Che cosa fatturi** scegli **Autofattura molenda** e il cliente. Sono elencate le sue partite
   con una molenda consegnata.
2. Scegli una partita.
3. Lascia vuoto **Valore al kg dell'olio** per usare quello della consegna o del listino, oppure scrivilo.
4. Premi **Crea la bozza**.

L'autofattura ha il produttore come cedente e il frantoio come cessionario, ha l'IVA calcolata con
la percentuale di compensazione e va nella serie delle autofatture. Il cliente deve avere il
regime IVA **Produttore agricolo esonerato** e, nella scheda **Fattura elettronica**, il
**Regime fiscale**. Consegna sempre la copia al produttore.

### Data e serie predefinite

| Tipo | Serie predefinita | Data predefinita |
|---|---|---|
| Fattura (TD01) delle partite | A | Il giorno dell'effettuazione: l'ultimo incasso delle partite (o la consegna dell'olio della molenda), altrimenti la molitura. Se l'ultima fattura della serie ha una data successiva, quella |
| Fattura differita (TD24) | D | L'ultima operazione del mese |
| Altre fatture (TD01) e note di credito (TD04) | A | La data della generazione |
| Autofatture (molenda, acquisti) | AF | La data della generazione |
| Fatture per conto dei soci | AS | Il giorno del pagamento al socio |

La data predefinita di una TD01 delle partite non è mai anteriore all'ultima fattura della serie.
Quando differisce dall'effettuazione, il programma avvisa e scrive nella causale del file i giorni
dei pagamenti, da cui decorre il termine di emissione (art. 21 c. 2 lett. g-bis).

Una data che scrivi tu non cambia più. Se cambi il tipo di documento di una bozza, serie e data che
non hai toccato passano a quelle del nuovo tipo.

La serie AS numera solo le fatture per conto dei soci e non è mai la serie predefinita di un'altra
fattura. In **Serie** di una bozza compare solo per le fatture per conto dei soci: per le altre
fatture e le autofatture il campo non la offre. All'**Ufficio** non compare nemmeno nel filtro
**Serie** dell'elenco.

La serie AS è attiva dall'installazione. Se è disattivata, il pagamento a un socio si registra
senza la fattura per conto del socio, con la causa "La serie dei soci (AS) non è attiva: un
amministratore la attiva in Impostazioni, «Serie dei soci (AS)»." (vedi
[Creare la fattura dopo il pagamento](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/#creare-la-fattura-dopo-il-pagamento)).
Per un pagamento registrato in **Acquisti** l'avviso dice anche che poi la fattura si crea dalla
pagina **Soci** (vedi [Registrare un pagamento](/manuale/funzioni/conto-proprio/fornitori/#registrare-un-pagamento)).
La serie si attiva e si disattiva dalle **Impostazioni**, come qui sotto.

### Attivare o disattivare la serie dei soci

La sezione è solo degli amministratori: all'**Ufficio** non compare. Delle serie, da qui si attiva
e si disattiva soltanto la AS. Serve la rete: senza, la casella è disattivata.

1. Dal menu, in **Sistema**, apri **Impostazioni**.
2. In fondo al riquadro **Dati del frantoio per la fattura elettronica**, nella sezione **Serie dei
   soci (AS)**, spunta **Serie attiva** per attivarla, oppure togli la spunta per disattivarla.
   Sotto la casella leggi "Le fatture emesse per conto dei soci si numerano solo in questa serie.".
3. Leggi la conferma. **Attivare la serie dei soci (AS)?** avverte "Una serie unica per tutti i
   soci va verificata con il commercialista."; **Disattivare la serie dei soci (AS)?** avverte
   "Con la serie disattivata le fatture per conto dei soci non si creano.".
4. Scrivi il **Motivo**, da 10 a 200 caratteri, senza dati personali.
5. Premi **Attiva la serie** oppure **Disattiva la serie**. Compare **Serie dei soci (AS) attivata**
   oppure **Serie dei soci (AS) disattivata**.

Finché non confermi, la casella resta com'era: **Annulla** chiude la conferma senza cambiare
nulla. Il cambio resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/), con
il motivo, come "Serie dei soci AS attivata" o "Serie dei soci AS disattivata": lo vedono solo gli
amministratori.

Quando un pagamento a un socio o la creazione della sua fattura trovano la serie disattivata, il
messaggio nella pagina **Soci**, e l'avviso del pagamento in **Acquisti**, hanno il link **Apri la
serie dei soci**, che porta a questa sezione. In **Acquisti** il link lo vedono solo gli
amministratori.

## Correggere una bozza

1. Apri la bozza dalla scheda **Bozze** con **Apri**.
2. Correggi **Tipo di documento**, **Data della fattura**, **Serie**, **Modalità di pagamento**,
   **Scadenza del pagamento** o **Causale**, e le descrizioni delle righe.
3. Solo in una fattura libera: premi **Modifica le righe** per cambiare cliente, prezzi e righe.
4. Premi **Salva la bozza**. **Annulla le modifiche** torna ai dati salvati.

Le righe delle altre bozze vengono dall'origine. Se nel frattempo hai cambiato gli addebiti o la
vendita, premi **Aggiorna dall'origine**. **Ricontrolla** ripete i controlli della generazione.

Per eliminare una bozza premi **Elimina la bozza** e conferma. La bozza non ha ancora un numero:
eliminarla non lascia buchi nella numerazione.

## Generare la fattura

1. Apri la bozza.
2. Leggi i controlli: **N problemi bloccano la generazione** elenca cosa correggere, **N avvisi**
   cosa controllare. Quando non c'è nulla compare **Controlli superati (schema …).**
3. Salva le modifiche, se ne hai fatte: con modifiche non salvate la fattura non si genera.
4. Per una fattura di partite lascia acceso **Collega gli incassi delle partite** se vuoi che gli
   incassi già registrati, imputati solo a quelle partite e senza un documento, siano documentati
   da questa fattura.
5. Premi **Genera la fattura** e conferma.

Il programma assegna il prossimo numero della serie nell'anno della fattura, crea il file XML e il
documento fiscale. Da quel momento la fattura non si modifica più: si annulla solo con una nota di
credito. Se la generazione fallisce, il numero non è consumato.

Il numero continua dall'ultimo documento della serie nell'anno, anche quello indicato per un altro
programma: vedi [Riprendere la numerazione da un altro programma](#riprendere-la-numerazione-da-un-altro-programma).

Con il punto di partenza la prima fattura della serie riceve il numero successivo a quello
dichiarato, e la sua data non può precedere la data dichiarata. Il punto di partenza di una serie si
imposta solo finché la serie non ha documenti in quell'anno; il progressivo dei file può solo
aumentare. Il [Registro attività](/manuale/funzioni/controllo/registro-attivita/) riporta **Punto di partenza della numerazione impostato** e **Progressivo d'invio allo SdI impostato**.

Il file segue lo schema FatturaPA in vigore il giorno in cui generi la fattura: 1.2.3 fino al
10/1/2027, 1.2.4 dall'11/1/2027.

:::caution
La generazione non si annulla. Prima di premere **Genera la fattura** controlla cliente, righe,
data e serie.
:::

## Inviare la fattura allo SdI

Con l'adattatore manuale l'invio è un'operazione che fai fuori dal programma.

1. Apri la fattura **Generata** e premi **Scarica XML**. Per inviarne più di una, nell'elenco
   seleziona le fatture e premi **Scarica ZIP (N)**: l'archivio ha il nome richiesto dallo SdI.
2. Fuori dal programma, entra nel portale Fatture e Corrispettivi dell'Agenzia delle Entrate, o nel
   pannello del tuo intermediario, e carica il file (puoi firmarlo prima, in formato `.p7m`).
3. Torna nella fattura. In **Identificativo SdI** scrivi, se vuoi, quello che il portale mostra
   dopo il caricamento.
4. Premi **Segna come inviata**. La fattura passa a **Inviata**.

Il file scaricato si chiama come lo vuole lo SdI: `IT`, il codice fiscale del frantoio (o la partita
IVA, se il codice fiscale manca), `_` e un progressivo di 5 caratteri. Ogni file generato, anche
con una rigenerazione, e ogni ZIP hanno un progressivo nuovo (vedi
[Il progressivo dei file per lo SdI](#il-progressivo-dei-file-per-lo-sdi)).

Si selezionano solo le fatture con il file, una pagina dell'elenco per volta: cambiando pagina la
selezione si azzera. Nella scheda **Bozze** lo ZIP non c'è.

## Importare le ricevute dello SdI

1. Dal portale scarica le ricevute delle fatture inviate: file XML, oppure firmati `.p7m`.
2. Dal menu, in **Clienti e vendite**, apri **Fatture elettroniche** e premi **Importa ricevute SdI**. Dalla singola fattura
   puoi usare **Importa ricevuta**: il programma rifiuta le ricevute di altre fatture.
3. Scegli i file, al massimo 50 per volta, e premi il pulsante che li importa.
4. Leggi l'esito di ogni file: il tipo di ricevuta, la fattura e il suo nuovo stato, oppure
   **Rifiutata** con il motivo.

Il programma abbina ogni ricevuta alla fattura dal nome del file.

| Ricevuta | Nuovo stato | Cosa fare |
|---|---|---|
| **Ricevuta di consegna** (RC) | **Consegnata** | Nulla: la fattura certifica |
| **Mancata consegna** (MC) | **Non consegnata (emessa)** | La fattura certifica. Consegna al cliente la copia di cortesia |
| **Notifica di scarto** (NS) | **Scartata dallo SdI** | Leggi gli errori in **Ricevute dello SdI** e correggi: vedi [Correggere una fattura scartata](#correggere-una-fattura-scartata) |

Una ricevuta è rifiutata quando:
- non è una ricevuta dello SdI leggibile (non è XML, non è in UTF-8, contiene una dichiarazione DOCTYPE);
- è una ricevuta delle fatture alla pubblica amministrazione o di quelle ricevute (esito, decorrenza
  termini, attestazione): non sono gestite;
- è già stata importata;
- non ha l'impronta del file inviato, o l'impronta è diversa;
- nessuna fattura generata ha quel nome di file.

La ricevuta di un file precedente della stessa fattura (prima di una rigenerazione) si conserva ma
non cambia lo stato.

## Consegnare la copia di cortesia

La copia di cortesia serve quando il cliente non ha né codice destinatario né PEC, dopo una mancata
consegna e per ogni autofattura (al produttore).

1. Apri la fattura e premi **Copia di cortesia PDF**: il PDF dice di non avere valore fiscale.
2. Stampala o inviala al cliente.
3. Premi **Copia consegnata** e conferma. La fattura riporta chi l'ha consegnata e quando.

## Correggere una fattura scartata

Una fattura scartata non è emessa e mantiene il suo numero.

1. Apri la fattura dalla scheda **Esiti e scarti**.
2. In **Ricevute dello SdI** leggi gli **Errori** dello scarto.
3. Correggi i dati indicati: l'anagrafica o la scheda **Fattura elettronica** del cliente, oppure i
   dati del frantoio in **Impostazioni**. Le righe di una fattura generata non si modificano.
4. Premi **Ricontrolla**.
5. Premi **Rigenera e reinvia** e conferma: il programma crea un nuovo file con lo stesso numero e
   la stessa data. La fattura torna **Generata**.
6. Carica di nuovo il file sullo SdI, segna la fattura come inviata e importa la nuova ricevuta.

Se reinvii oltre 5 giorni dallo scarto il programma avvisa: verifica con il commercialista.

Se la fattura non va reinviata, un amministratore la annulla:

1. Apri la fattura scartata e premi **Annulla dopo lo scarto**.
2. Scrivi il motivo, almeno 10 caratteri, e conferma.

La fattura passa ad **Annullata dopo lo scarto**, il suo documento fiscale è stornato, le partite e
la vendita tornano fatturabili. Le fatturi con una nuova fattura, che riceverà un nuovo numero: vedi
[Emettere la fattura sostitutiva](#emettere-la-fattura-sostitutiva).

## Emettere la fattura sostitutiva

La fattura che sostituisce una fattura **Annullata dopo lo scarto** la emette anche l'**Ufficio**.

1. Apri la fattura annullata dalla scheda **Esiti e scarti**.
2. Premi **Emetti la fattura sostitutiva**. Si apre **Nuova fattura elettronica** con l'origine e il
   cliente della fattura annullata, e la fattura annullata già scelta in **Sostituisce la fattura annullata**.
3. Seleziona le partite, la vendita o gli acquisti da fatturare, oppure scrivi le righe se la fattura è libera.
4. Completa gli altri campi come in [Creare una bozza](#creare-una-bozza).
5. Premi **Crea la bozza**. La bozza si apre e in **Documenti collegati** riporta **Sostituisce:**
   con il link alla fattura annullata.

La fattura annullata riporta **Sostituita da:** con il link alla nuova. Alla generazione la causale
del file aggiunge «Emessa in sostituzione della fattura n. … del … scartata dallo SdI».

<!-- screenshot: einvoices-sostitutiva | /einvoices?tab=rejected | office | La nuova fattura aperta da una fattura annullata, con il campo Sostituisce la fattura annullata già compilato -->

![La nuova fattura aperta da una fattura annullata, con il campo Sostituisce la fattura annullata già compilato](../../../../assets/screenshot/einvoices-sostitutiva.png)

Il pulsante **Emetti la fattura sostitutiva** c'è finché nessuna fattura sostituisce quella annullata:
lo toglie anche una bozza che la sostituisce. Non c'è sulle note di credito né sulle fatture
**Vendita al banco** e **Per conto del socio**, che nascono da altre pagine.

### Scegliere la fattura da sostituire

Puoi indicare la fattura annullata anche partendo da **Nuova fattura**. Dopo che hai scelto il
cliente compare il campo **Sostituisce la fattura annullata**, se il cliente ha fatture annullate
dopo lo scarto che nessuna fattura sostituisce ancora. Il campo elenca solo quelle dello stesso
tipo: per una fattura le fatture, per un'autofattura (**Autofattura molenda**, **Autofattura
acquisti**) le autofatture. Le note di credito e le fatture **Per conto del socio** non compaiono. Ogni voce riporta il tipo di
documento, il numero con la data e l'importo.

- Con **Nessuna** il programma collega da solo la fattura annullata dello stesso cliente e dello
  stesso tipo che fatturava le stesse partite, le stesse vendite o gli stessi acquisti, se è una
  sola. Una fattura libera non si collega da sola: scegli tu la fattura in **Sostituisce la fattura
  annullata**.
- Con una fattura scelta il programma controlla che sia dello stesso cliente e dello stesso tipo
  (una fattura per una fattura, un'autofattura per un'autofattura, mai una nota di credito),
  annullata dopo lo scarto e non già sostituita. Un tipo diverso è rifiutato con «Una fattura si
  sostituisce con un documento dello stesso tipo, mai con una nota di credito.». Non controlla che
  fatturi le stesse operazioni: verificalo tu prima di creare la bozza.

Una fattura annullata è sostituita da una sola bozza o fattura: se due bozze la scelgono nello
stesso momento, la seconda riceve «La fattura scartata è già sostituita da un'altra.».

Il collegamento si decide quando crei la bozza e dopo non cambia. Per cambiarlo elimina la bozza e
creane una nuova. Anche il cliente di una bozza che sostituisce un'altra fattura non cambia: in una
fattura libera, con **Modifica le righe**, il campo del cliente è bloccato e dice "Sostituisce la
fattura …: il cliente resta il suo.". Per un altro cliente crea un'altra bozza. Se anche la fattura
sostitutiva viene annullata dopo lo scarto, la fattura originale torna tra quelle da sostituire.

## Annullare una fattura emessa con la nota di credito

Una fattura **Consegnata** o **Non consegnata (emessa)** non si cancella e non si storna dalla scheda
**Documenti fiscali**: si annulla con una nota di credito (TD04). La crea un amministratore.

1. Apri la fattura e premi **Nota di credito**.
2. Scrivi il motivo, almeno 10 caratteri: diventa la causale della nota di credito.
3. Controlla la **Data della fattura** della nota di credito: è oggi, puoi cambiarla ma non può
   precedere la fattura.
4. Conferma. Si apre una bozza TD04 con le righe della fattura e il riferimento all'originale.
5. Genera la nota di credito, inviala allo SdI e importane la ricevuta come per ogni fattura.

Quando la nota di credito è consegnata (o emessa senza consegna), la fattura originale risulta
**Stornata da nota di credito**: il suo documento fiscale è stornato come annullamento fiscale, con
numero e data della nota di credito, e le sue partite e la sua vendita si possono fatturare di nuovo.

Una fattura ha una sola nota di credito valida. La rettifica di un'autofattura non è ancora gestita.

## Fatturare una partita già certificata

Una partita è già certificata quando un altro documento fiscale la copre: un documento registrato a
mano, uno importato da Fatture in Cloud, un documento commerciale del registratore. Fatturarla di
nuovo darebbe due documenti per la stessa operazione, quindi l'**Ufficio** non può sceglierla.

Un amministratore può emettere comunque la fattura:

1. In **Nuova fattura** seleziona la partita con **Già certificata per**.
2. Compila **Motivo per emettere comunque la fattura**: almeno 10 caratteri, senza dati personali.
3. Premi **Crea la bozza**.

Per una vendita di sottoprodotti il motivo si chiede dopo il primo rifiuto. Il motivo resta nella
fattura, in **Emessa comunque, motivo**.

## Registrare un documento commerciale del registratore telematico

Il registratore telematico (RT) stampa il documento commerciale, fa la chiusura giornaliera e
trasmette i corrispettivi all'Agenzia delle Entrate. Il programma non trasmette nulla: qui riporti i
dati del documento stampato, perché certifichi partite e incassi. Le vendite al banco si registrano
invece da [Banco](/manuale/funzioni/vendite/banco/).

1. Dal menu, in **Clienti e vendite**, apri **Fatture elettroniche** e premi **Documento commerciale RT**.
2. Scegli il **Tipo**: **Vendita**, oppure **Annullo** o **Reso** (solo gli amministratori).
3. Per un annullo o un reso scegli il **Documento originale**, il documento di vendita che annulli o
   rendi. Lo scontrino di una vendita al banco compare con "· vendita al banco" e non si sceglie
   (vedi sotto).
4. Compila **Matricola dell'RT** (lettere e cifre, fino a 20), **Numero** nella forma zzzz-nnnn
   (chiusura e documento) e **Data del documento**, mai futura.
5. Riporta gli importi lordi: **Contanti**, **Pagamento elettronico**, **Non riscosso**. Il totale è
   la loro somma.
6. Se vuoi, compila la **Ripartizione IVA (facoltativa)**: deve sommare al totale.
7. Scegli il **Cliente (facoltativo)**. Per una vendita con il cliente puoi indicare le **Partite
   certificate** e gli **Incassi documentati**.
8. Premi **Registra il documento**.

Regole dell'annullo e del reso:
- l'annullo ha l'importo del documento originale e lo storna come annullamento fiscale;
- il reso arriva al massimo a quanto resta del documento originale; un reso parziale lascia valido
  l'originale per la parte che resta, e il programma lo segnala;
- non possono precedere il documento originale e sono del suo stesso cliente;
- non certificano partite né incassi.

:::caution
Lo scontrino di una vendita al [banco](/manuale/funzioni/vendite/banco/) non si annulla e non si
rende da qui. In **Documento originale** compare disattivato, con "· vendita al banco" dopo numero,
matricola, data e importo, e sotto il campo compare "Le vendite al banco si annullano e si rendono
dal Banco." con il link **Apri le vendite del banco**. Il link apre la scheda **Vendite** del
banco sul giorno delle vendite di quegli scontrini; se sono di giorni diversi, su oggi.
Registra l'annullo o il reso da lì, con **Annulla** o **Reso** sulla riga della vendita: il
banco registra anche il documento di annullo o di reso, riporta la merce in magazzino e aggiorna il
registro SIAN.
:::

Il documento compare nella scheda **Documenti fiscali** di **Crediti aperti**. La riconciliazione
confronta il pagamento elettronico con gli incassi POS collegati al documento (punto **Pagamento
elettronico RT diverso dal POS**).

<!-- screenshot: einvoices-rt-documento | /einvoices | office | Il modulo del documento commerciale del registratore telematico -->

![Il modulo del documento commerciale del registratore telematico](../../../../assets/screenshot/einvoices-rt-documento.png)

## Regole e controlli

### Cosa blocca la generazione

| Messaggio | Cosa fare |
|---|---|
| Dati del cliente incompleti: mancano ... | Completa l'anagrafica del cliente |
| Il codice destinatario ha 7 caratteri, lettere maiuscole e cifre | Correggi il codice nella scheda **Fattura elettronica** del cliente |
| Mancano dati fiscali del frantoio nelle impostazioni | Un amministratore completa i dati del frantoio |
| Una voce non ha un'aliquota IVA propria | Solo la molitura usa l'aliquota predefinita: dai un'aliquota alla voce del listino o della vendita |
| Una voce ad aliquota zero richiede la natura IVA | Indica la natura (N1, N2.x, ...) |
| La data non può essere futura | Correggi la data |
| La data precede quella dell'ultima fattura della serie | Scegli una data da quel giorno in poi, o un'altra serie. Conta anche l'ultimo documento indicato per un altro programma |
| Una fattura differita riguarda le operazioni del mese della sua data | Togli l'operazione dell'altro mese o cambia la data |
| Una fattura differita di beni indica il DDT di ogni riga | Collega il DDT o emetti una fattura immediata |
| L'autofattura vale solo per un produttore agricolo esonerato | Controlla il regime IVA del cliente |
| Percentuale di compensazione da impostare: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge) | Vedi [Problemi frequenti](#problemi-frequenti) |
| La partita è già certificata da un altro documento fiscale | Vedi [Fatturare una partita già certificata](#fatturare-una-partita-già-certificata) |
| Le fatture alla pubblica amministrazione non sono gestite | Emetti la fattura fuori dal programma |
| I clienti esteri non sono gestiti qui: registra la fattura come documento esterno in Documenti fiscali | Emetti la fattura con il programma del commercialista o dell'intermediario, poi registrala in [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/#registrare-un-documento) con **Nuovo documento**, collegata alla vendita |
| Il file della fattura non supera la validazione dello schema | Segnala l'errore all'assistenza |

Il rifiuto per un cliente estero arriva prima della numerazione: non consuma né il numero della
serie né il progressivo dei file. La scheda **Fattura elettronica** del cliente estero mostra lo
stesso messaggio.

Il programma controlla il file con le regole dello schema FatturaPA e con i controlli delle
specifiche tecniche dell'Agenzia delle Entrate che si possono ripetere senza lo SdI. Non usa i file
XSD ufficiali, che non sono distribuiti con il programma.

### Avvisi

Gli avvisi non bloccano la generazione:
- fattura in ritardo: sono passati più di 12 giorni dall'effettuazione;
- fattura differita in ritardo: è passato il 15 del mese successivo alle operazioni;
- autofattura in ritardo: sono passati più di 12 giorni dalla consegna o dal pagamento;
- consegna al cliente la copia di cortesia;
- partita IVA o codice fiscale che non tornano con la cifra di controllo: verificali;
- imposta di bollo virtuale applicata;
- reinvio dopo più di 5 giorni dallo scarto;
- data posteriore all'effettuazione, per seguire l'ultima fattura della serie.

### Termini e riferimenti normativi

- **Effettuazione**: la molitura è una prestazione di servizi, effettuata al pagamento; ogni incasso,
  acconti compresi, va documentato (DPR 633/72 art. 6 c. 3; dal 2027 TU IVA art. 24).
- **Fattura immediata (TD01)**: entro 12 giorni dall'effettuazione (DPR 633/72 art. 21 c. 4; guida
  AdE alla compilazione v1.10, p. 7).
- **Fattura differita (TD24)**: le operazioni di un mese allo stesso cliente, con i DDT per i beni,
  entro il 15 del mese successivo (art. 21 c. 4 lett. a; guida v1.10, pp. 26-27). Le TD24 hanno una
  serie propria, D, perché sono datate nel mese precedente.
- **Numerazione**: progressiva per serie e anno (art. 21), assegnata alla generazione e mai alla bozza.
- **Molenda**: la molitura pagata in parte in olio si fattura per il totale, contanti più valore
  dell'olio; la causale indica la permuta (DPR 633/72 art. 11; dal 2027 TU IVA art. 30).
- **Aliquota della molitura**: quella del bene prodotto, l'olio (DPR 633/72 art. 16 c. 3; dal 2027
  TU IVA art. 34 c. 3). Il 4 % predefinito va confermato dal commercialista. Le altre voci (lavaggio,
  stoccaggio, contenitori, imbottigliamento) richiedono un'aliquota propria.
- **Autofattura dell'esonerato**: DPR 633/72 art. 34 c. 6, dal 1/1/2027 TU IVA art. 133 c. 5. Serie
  AF con registrazione separata, copia al produttore.
- **Imposta di bollo**: 2,00 € sulle fatture con righe senza IVA (nature N1, N2.x, N4) oltre 77,47 €
  (DPR 642/1972, tariffa all. A, parte I, art. 13). Le soglie sono in
  [Soglie normative](/manuale/amministrazione/soglie-normative/) e vanno riscontrate sulla guida AdE.
- **Scarto**: si corregge e si reinvia con lo stesso numero e la stessa data entro 5 giorni (circ.
  13/E/2018, da riscontrare).
- **Conservazione**: il programma conserva XML e ricevute per gli anni della regola (il valore predefinito è 10,
  art. 39 DPR 633/72 e art. 2220 c.c.) e lo indica nella fattura. Non fa la conservazione a norma:
  la fa l'intermediario, oppure il servizio dell'Agenzia delle Entrate con adesione.
- **TU IVA**: dal 1/1/2027 il D.Lgs. 10/2026 sostituisce gli articoli del DPR 633/72; le diciture
  stampate cambiano riferimento in base alla data della fattura.

### Cosa resta da confermare col commercialista

- Fattura elettronica o documento commerciale per la molitura dei privati (art. 22).
- Voce della tabella A dell'olio e aliquote dei servizi diversi dalla molitura.
- Molenda: documenti, valore normale, percentuale di compensazione dell'olio.
- Acconti: TD02 o TD01; fattura di fine campagna.
- Serie di numerazione (A, D, AF, AS) e reinvio dopo uno scarto oltre i 5 giorni.
- Bollo: nature soggette, addebito al cliente, versamento.
- Scelta dell'intermediario SdI e della conservazione: oggi c'è solo l'adattatore manuale.

### La regola Fatturazione elettronica

Nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/), sezione
**Fatturazione elettronica**. La modificano gli amministratori; l'**Ufficio** la legge.

| Campo | Predefinito | Significato |
|---|---|---|
| **Adattatore della fattura elettronica** | `manual_xml_v1` | Il file XML si scarica e si carica a mano sullo SdI |
| **Adattatore del registratore telematico** | `manual` | L'operatore riporta i dati del documento stampato dall'RT |
| **Anni di conservazione dei file** | 10 | Da 1 a 30 anni |
| **Addebita il bollo al cliente** | spento | Acceso, la fattura aggiunge la riga «Rimborso imposta di bollo» N1. Da confermare con il commercialista |

Il tipo di fattura suggerito per le vendite di olio sfuso è nella sezione del conto proprio: vedi
[Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

## Problemi frequenti

**Nella nuova fattura la partita non si può selezionare.** Ha gli addebiti aperti, è già in un'altra
fattura o in una bozza, oppure è già certificata. Leggi l'indicazione accanto alla partita e vedi
[Quali partite si possono fatturare](#quali-partite-si-possono-fatturare).

**Genera la fattura non si può premere.** Ci sono problemi elencati nei controlli, oppure modifiche
non salvate. Correggi, premi **Salva la bozza** e poi **Ricontrolla**.

**La bozza ora dice che la data precede l'ultima fattura della serie.** La data predefinita si
calcola alla creazione della bozza. Se nel frattempo è stata generata un'altra fattura della serie
con una data successiva, correggi la data a mano.

**"Percentuale di compensazione da impostare: la inserisce un amministratore in Regole
amministrative, scheda Conformità (Soglie di legge)."** L'autofattura richiede la percentuale di
compensazione dell'olio (per le olive comprate, quella delle olive), che il programma non ha
all'installazione. Con la regola **ALI-COMP nelle fatture** accesa serve anche alla fattura di una
vendita di olio sfuso. Il valore lo dà il commercialista. Un amministratore lo inserisce nel riquadro
**Soglie di legge**, sulla riga **Da impostare**, con **Imposta il valore** (vedi
[Impostare una percentuale di compensazione](/manuale/amministrazione/soglie-normative/#impostare-una-percentuale-di-compensazione)).
Poi ripeti l'operazione che si era fermata: **Crea la bozza**, oppure **Ricontrolla** su una bozza già creata.

**Una ricevuta è rifiutata: «L'impronta della ricevuta non è quella del file inviato».** Hai
caricato sullo SdI un file diverso da quello generato, oppure la ricevuta è di un'altra fattura.
Scarica di nuovo la ricevuta dal portale. Per un file firmato `.p7m` la ricevuta si accetta senza
confronto, con un avviso.

**La nuova fattura non dice che sostituisce quella annullata.** La bozza è stata creata con
**Nessuna** in **Sostituisce la fattura annullata**, e il collegamento automatico non si è fatto: la
bozza è libera, oppure fattura operazioni diverse, oppure più fatture annullate e non ancora
sostituite fatturavano le stesse operazioni. Il collegamento non si aggiunge dopo: elimina la bozza
e creala di nuovo con **Emetti la fattura sostitutiva** dalla fattura annullata. Da **Nuova fattura**
scegli la fattura nel campo **Sostituisce la fattura annullata**. Vedi
[Emettere la fattura sostitutiva](#emettere-la-fattura-sostitutiva).

**Il campo Sostituisce la fattura annullata non compare.** Il cliente non ha fatture annullate dopo
lo scarto dello stesso tipo, oppure ognuna è già sostituita da un'altra fattura, anche in bozza.
Controlla il cliente scelto e, nella fattura annullata, **Sostituita da:** in **Documenti collegati**.
Se al posto del campo compare **Impossibile caricare le fatture annullate del cliente.**, premi
**Riprova**.

**«La fattura scartata è già sostituita da un'altra.»** Un'altra fattura, anche una bozza, ha già
sostituito quella che hai scelto, per esempio un collega nel frattempo. Sotto il campo premi **Apri
la fattura** per vederla. Se è una bozza creata per sbaglio, eliminala e riprova.

**Il pulsante Nota di credito non c'è.** La nota di credito si crea solo da una fattura consegnata o
emessa senza consegna, non da un'autofattura, e non se ne esiste già una. Serve un amministratore.

**Gli addebiti della partita non si riaprono, o la consegna non si annulla.** Gli addebiti sono in una
fattura elettronica: elimina la bozza, oppure annulla la fattura con una nota di credito, poi riprova.

**«Il progressivo di invio non torna indietro: indicane uno dopo ….»** Il progressivo che hai scritto
non viene dopo l'ultimo usato, contando anche i file generati da questo programma. Se l'ultimo file
dell'altro programma viene prima di quello indicato, non serve cambiare nulla. Vedi
[Il progressivo dei file per lo SdI](#il-progressivo-dei-file-per-lo-sdi).

**Il pulsante Indica l'ultimo documento non c'è.** La serie ha già un documento nell'anno scelto, e il
pannello lo dice con **La serie … ha già documenti nel …: il punto di partenza non si cambia più.**
Se i numeri si sovrappongono a quelli dell'altro programma, segnalalo all'assistenza prima di
generare altri documenti della serie.

**«Il documento è della vendita al banco n. …: annulla la vendita dal Banco, che registra anche il
documento di annullo.»** Il documento originale scelto è lo scontrino di una vendita al banco. Premi
**Apri le vendite del banco** sotto il messaggio: la scheda **Vendite** si apre sul giorno della
vendita. Annulla la vendita da lì (vedi
[Annullare una vendita](/manuale/funzioni/vendite/banco/#annullare-una-vendita)). Per un reso il
messaggio dice "registra il reso dal Banco, che registra anche il documento di reso.": registralo
con **Reso** sulla riga della vendita.

## Vedi anche

- [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
- [Banco](/manuale/funzioni/vendite/banco/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)
- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
- [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)
- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Soglie normative](/manuale/amministrazione/soglie-normative/)

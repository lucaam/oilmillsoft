---
title: Documenti fiscali
description: Registrare, collegare, confermare e stornare i documenti che certificano incassi, partite e vendite.
sidebar:
  order: 1
---
<!-- uc: UC-PAG-05 -->


Ogni incasso del frantoio e ogni [partita](/manuale/riferimento/glossario/) consegnata vanno
certificati da un documento fiscale. Può essere il documento commerciale stampato dal
registratore telematico, una fattura oppure un altro documento. Il programma tiene l'elenco di
tutti i documenti registrati e li collega agli incassi, alle partite e alle vendite che
certificano. Le differenze diventano punti della
[riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/).

Dal menu, in **Clienti e vendite**, apri **Crediti aperti**, poi la scheda **Documenti fiscali**. La usa il personale
d'ufficio. Gli amministratori confermano gli "altri" documenti e stornano quelli sbagliati.

<!-- screenshot: credits-documenti-fiscali | /credits?tab=documents | office | La scheda Documenti fiscali con l'elenco dei documenti e i filtri -->

![La scheda Documenti fiscali con l'elenco dei documenti e i filtri](../../../../assets/screenshot/credits-documenti-fiscali.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere l'elenco dei documenti | sì | sì | sì | — | — | — |
| Registrare un documento (**Nuovo documento**) | sì | sì | sì | — | — | — |
| Collegare un documento a un incasso o a una partita | sì | sì | sì | — | — | — |
| Scollegare un documento da una partita | sì | sì | sì | — | — | — |
| Confermare un **Altro documento** di sottotipo **Altro** | sì | sì | — | — | — | — |
| Stornare un documento (**Storna**) | sì | sì | — | — | — | — |
| Annullare una fattura elettronica con la nota di credito | sì | sì | — | — | — | — |

I documenti delle fatture per conto dei soci (serie AS) li vedono solo gli amministratori, come le
liquidazioni della cooperativa: l'**Ufficio** non li trova nell'elenco. Tablet, Mulettista e
Visualizzatore non vedono importi, crediti né documenti. Il permesso di
registrare, collegare e scollegare è `fiscal_documents.write`, quello di confermare
`fiscal_documents.confirm`, quello di stornare `fiscal_documents.void`: l'elenco completo è in
[Permessi per ruolo](/manuale/riferimento/permessi/).

## Tipi di documento

| Tipo | Cos'è | Certifica |
|---|---|---|
| **Documento commerciale** | Il documento stampato dal registratore telematico (lo "scontrino"), con il suo numero e la **Matricola del registratore** | Subito |
| **Fattura** registrata a mano | Una fattura emessa fuori dal programma, per esempio con un altro gestionale | Subito |
| **Fattura** elettronica, con il segno **SdI** | Una fattura generata nella pagina [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/): il documento nasce da solo alla generazione | Solo dopo la ricevuta di consegna (RC) o di mancata consegna (MC) dello SdI |
| **Altro documento**, sottotipo **Autofattura** | Un'autofattura registrata a mano | Subito |
| **Altro documento**, sottotipo **Operazione esonerata** | Un'operazione per cui non si emette un documento fiscale | Subito |
| **Altro documento**, sottotipo **Altro** | Qualsiasi altro documento | Solo dopo la conferma di un amministratore |

Alcuni documenti non certificano nulla e non si collegano a incassi, partite o vendite. Nell'elenco
hanno il segno **Non certifica**:
- l'annullo e il reso del registratore telematico;
- la nota di credito elettronica (TD04);
- l'autofattura elettronica con cui il frantoio compra l'olio della
  [molenda](/manuale/riferimento/glossario/) da un produttore esonerato.

## Dove nascono i documenti

Un documento si registra una sola volta e poi si collega. Questi sono i punti del programma in
cui nasce:

| Dove | Quando |
|---|---|
| **Registra incasso**, sezione **Documento fiscale** ([Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)) | Il documento è stato emesso insieme all'incasso |
| **Collega documento**, nella posizione del cliente o tra le azioni della riconciliazione | Il documento è stato emesso dopo l'incasso |
| **Nuovo documento**, nella scheda **Documenti fiscali** | Il documento va registrato da solo, per esempio una fattura per una partita, o un **Altro documento** |
| **Documento della partita**, tra le azioni della riconciliazione | La partita è stata pagata in tutto o in parte con la molenda |
| [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) | Alla generazione di ogni fattura elettronica |
| [Banco](/manuale/funzioni/vendite/banco/) e **Documento commerciale RT** in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) | Alla registrazione di una vendita, di un annullo o di un reso del registratore telematico |
| [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/) | Alla vendita di nocciolino o sansa |

:::tip
Prima di registrare un documento cercalo nell'elenco con **Cerca per numero o cliente**. Se c'è
già, usalo con **Collega documento esistente**: un secondo documento con lo stesso tipo,
matricola, numero e data viene rifiutato.
:::

## Leggere l'elenco

L'elenco mostra i documenti dal più recente. Per ogni documento vedi:
- **Tipo**, con il sottotipo degli altri documenti e i segni **SdI**, annullo o reso del
  registratore, **Non certifica**. Da una fattura elettronica apri la fattura con **Apri la fattura
  elettronica**;
- **Numero**, con la matricola del registratore tra parentesi, e **Data**;
- l'importo, IVA inclusa. Per un documento del registratore, sotto l'importo, la divisione tra
  contanti, elettronico e non riscosso;
- **Cliente**: può mancare, se il documento non è ancora di nessun cliente;
- lo stato: **Valido**, **Da confermare**, **Confermato** oppure **stornato**, con il tipo di
  storno e il documento rettificativo.

Due colonne sono nascoste; per mostrarle premi **Colonne**:
- **Incassi collegati**: la somma degli incassi, delle vendite di sottoprodotti e delle vendite al
  banco confermate pagati con il documento;
- **Collegato ai crediti**: la somma dei collegamenti alle partite.

Per restringere l'elenco usa i filtri:
- **Tutti i tipi**, oppure un tipo solo;
- spunta **Senza collegamenti**: i documenti non stornati che nessun incasso, vendita di
  sottoprodotti, vendita al banco o partita usa;
- spunta **Solo da confermare**: gli altri documenti di sottotipo **Altro** che aspettano un
  amministratore;
- **Cerca per numero o cliente**: numero del documento, numero o nome del cliente.

L'elenco carica i documenti a blocchi di 200. Se ce ne sono altri, sotto l'elenco compare **Mostra
altri (… di …)**, con quanti ne vedi e quanti sono: premilo per caricare il blocco successivo.

## Registrare un documento

1. Nella scheda **Documenti fiscali** scegli **Nuovo documento**.
2. In **Tipo** scegli **Documento commerciale**, **Fattura** o **Altro documento**.
3. Scrivi il **Numero** del documento, al massimo 40 caratteri.
4. Per un documento commerciale scrivi la **Matricola del registratore**, al massimo 20 caratteri.
5. Per un **Altro documento** scegli il **Sottotipo** e scrivi una **Nota** di almeno 10 caratteri
   che spieghi di che documento si tratta, senza dati personali.
6. Indica la **Data**: non può essere nel futuro.
7. Indica l'**Importo del documento**, IVA inclusa.
8. Se il documento è di un cliente, cercalo in **Cliente** con almeno due lettere.
9. In **Collegamenti ai crediti** compaiono le partite del cliente con il loro importo. Scrivi
   accanto a ciascuna la quota che il documento certifica. La somma delle quote non può superare
   l'importo del documento.
10. Scegli **Salva documento**.

Il documento compare nell'elenco con lo stato **Valido**, oppure **Da confermare** se è un altro
documento di sottotipo **Altro**. I collegamenti aggiornano subito i punti della riconciliazione.

Un documento senza cliente e senza collegamenti resta di nessuno. Lo puoi collegare dopo
all'incasso di qualsiasi cliente: da quel momento è di quel cliente.

:::note
Per registrare un documento serve la rete. Vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/).
:::

## Collegare un documento a un incasso

Usa questa procedura quando l'incasso è stato registrato con **Documento da emettere** e lo
scontrino o la fattura sono arrivati dopo.

1. Apri il documento mancante da una di queste due strade:
   - in **Crediti aperti**, apri la riga del cliente e, accanto all'incasso **senza documento**,
     scegli **Collega documento**;
   - in **Riconciliazione**, scheda **Punti aperti**, sul punto **Incasso senza documento** scegli
     **Collega documento**.
2. Scegli **Documento commerciale**, **Fattura** oppure **Collega documento esistente**.
3. Per un documento nuovo scrivi **Numero** e **Data**, e per il documento commerciale la
   **Matricola del registratore**. L'**Importo del documento** è facoltativo per il documento
   commerciale: se lo lasci vuoto vale quello dell'incasso. Per la fattura è obbligatorio.
4. Per un documento esistente sceglilo in **Documento**: l'elenco propone i documenti del cliente
   e quelli senza cliente, mai quelli stornati né quelli segnati **Non certifica**.
5. Scegli **Collega**.

Il punto **Incasso senza documento** si chiude da solo. Il documento si collega anche alle partite
su cui l'incasso è imputato, per le stesse quote. Se l'importo del documento lo consente, copre
anche il valore della molenda di quelle partite ancora da certificare.

Un incasso ha un solo documento: se ne ha già uno valido il programma rifiuta il secondo. Per un
**Altro documento** registralo prima nella scheda **Documenti fiscali**, poi collegalo con
**Collega documento esistente**.

## Collegare un documento a una partita

Una partita è certificata quando i documenti collegati coprono il suo importo da certificare:
- il totale lordo della consegna, cioè i contanti più il valore della molenda;
- per un ritiro senza consegna, l'importo del credito.

Una partita pagata solo con la molenda non ha nulla da incassare, ma va certificata lo stesso.

### Dal credito della partita

Usa questa strada quando il documento è già registrato, per esempio una fattura registrata con
**Nuovo documento** senza collegamenti, o un documento che copre più partite.

1. Apri la scheda **Contabilità** del cliente, oppure la sua riga in **Crediti aperti** con
   **Mostra crediti e incassi**.
2. Nella tabella **Crediti**, colonna **Documenti**, sulla riga della partita premi **Collega un
   documento**. Si apre **Collega un documento alla partita N**.
3. In **Documento** scegli il documento. L'elenco riporta per ognuno quanto resta da collegare.
4. In **Importo da collegare** il programma propone il minore tra quanto resta del documento e
   quanto la partita deve ancora certificare (l'importo del credito, se la partita è già
   certificata). Lascialo o correggilo, IVA inclusa.
5. Premi **Collega**. Compare "Documento collegato alla partita".

L'elenco propone i documenti del cliente e quelli senza cliente che certificano, non sono stornati,
non sono già collegati a quella partita e hanno ancora un importo da collegare. Non propone le
fatture elettroniche dello SdI: le loro partite sono quelle che fatturano. Se nessun documento va
bene compare "Nessun documento del cliente con un importo ancora da collegare.". Il pulsante non
c'è sui crediti annullati.

### Dalla riconciliazione

1. In **Riconciliazione**, scheda **Punti aperti**, sul punto **Molitura non certificata** scegli
   **Documento della partita**. Il programma mostra quanto va certificato, quanto vale la
   molenda e quanto è già certificato.
2. Scegli **Nuovo documento** oppure **Documento già registrato**.
3. Per un documento nuovo compila **Tipo**, **Numero**, **Data**, la **Matricola del registratore**
   se è un documento commerciale, e l'**Importo del documento**, IVA inclusa.
4. In **Importo da collegare alla partita** il programma propone quanto manca da certificare.
5. Scegli **Collega alla partita**.

Per collegare a una partita un documento registrato senza collegamenti, puoi anche usare sul punto
**Documento senza riscontro** l'azione **Collega a una partita**.

Le partite di una fattura elettronica sono quelle elencate nella fattura: non si aggiungono né si
tolgono qui. Si cambiano con una nota di credito e una nuova fattura.

## Scollegare un documento da una partita

Se hai collegato un documento alla partita sbagliata, scollegalo: il documento resta registrato,
solo la partita smette di esserne certificata.

1. Apri la scheda **Contabilità** del cliente, oppure la sua riga in **Crediti aperti** con
   **Mostra crediti e incassi**.
2. Nella tabella **Crediti**, colonna **Documenti**, trova il documento sulla riga della partita e
   premi **Scollega il documento** accanto.
3. Il programma chiede "Scollegare … dalla partita …?" e ricorda che il documento resta registrato.
   Conferma con **Scollega il documento**. Compare "Documento scollegato".

La riconciliazione ricontrolla subito la partita e il documento. Se i documenti rimasti non coprono
più l'importo da certificare, la partita può tornare tra i punti **Molitura non certificata**; un
documento rimasto senza collegamenti può diventare **Documento senza riscontro**. Per un cliente con
partita IVA si ricalcola la scadenza del credito.

Per collegare il documento alla partita giusta premi **Collega un documento** sulla sua riga (vedi
[Dal credito della partita](#dal-credito-della-partita)).

Un documento stornato non si scollega. Una fattura elettronica dello SdI non si scollega: il
programma risponde "Le partite di una fattura elettronica sono quelle che fattura: si cambiano con
una nota di credito e una nuova fattura.". Serve la rete.

## Confermare un altro documento

Un **Altro documento** di sottotipo **Altro** non certifica finché un amministratore non lo
controlla. Fino ad allora l'incasso che lo usa resta tra i punti **Incasso senza documento**.

1. Nella scheda **Documenti fiscali** spunta **Solo da confermare**.
2. Leggi tipo, numero, data, importo e cliente del documento.
3. Scegli **Conferma**. Il programma chiede: "Il documento di tipo "altro" certificherà i suoi
   incassi e le sue partite; l'operazione resta nel registro delle attività."
4. Conferma.

Lo stato diventa **Confermato** e i punti di riconciliazione dei suoi incassi si chiudono. La
conferma resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) con il nome di chi l'ha
fatta. Puoi confermare anche dal punto della riconciliazione, con **Conferma documento**.

## Stornare un documento

Un documento non si modifica mai: numero, data e importo restano quelli registrati. Se è sbagliato
un amministratore lo storna e l'ufficio ne registra uno nuovo.

1. Nella riga del documento scegli **Storna**.
2. In **Tipo di storno** scegli:
   - **Errore di inserimento**: il documento è stato registrato male nel programma, ma quello
     fiscale è giusto o non esiste;
   - **Annullamento fiscale**: il documento fiscale è stato annullato davvero.
3. Per un annullamento fiscale indica il documento rettificativo: l'annullo o il reso del
   registratore telematico, oppure la nota di variazione (art. 26 DPR 633/72). Scrivi il
   **Numero del documento rettificativo** e la **Data del documento rettificativo**. La data non
   può essere nel futuro né precedere quella del documento stornato.
4. Scrivi il **Motivo**, da 3 a 200 caratteri, senza dati personali.
5. Scegli **Storna**.

Nell'elenco il documento resta, con lo stato **stornato** e il tipo di storno. Gli incassi
collegati tornano **senza documento** e riaprono il punto **Incasso senza documento**. I
collegamenti alle partite smettono di certificare. Per i clienti con partita IVA si ricalcola la
scadenza dei crediti collegati.

:::caution
Lo storno non si annulla. Dopo lo storno registra il documento corretto e ricollega gli incassi,
altrimenti restano tra i punti aperti della riconciliazione.
:::

Una fattura elettronica non si storna qui. Nella sua riga, al posto di **Storna**, c'è **Nota di
credito**, che apre la fattura nella pagina
[Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/): da lì un amministratore
emette la nota di credito (TD04). Quando lo SdI conferma la nota di credito, con la ricevuta di
consegna (RC) o di mancata consegna (MC), il documento della fattura risulta stornato con
l'annullamento fiscale e il numero della nota di credito.

Anche un documento commerciale del registratore si corregge prima sul registratore, con
l'annullo o il reso. Registra l'annullo o il reso in
[Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/#registrare-un-documento-commerciale-del-registratore-telematico).
Per lo scontrino di una vendita al banco annullo e reso si registrano solo dal
[Banco](/manuale/funzioni/vendite/banco/#annullare-una-vendita), che riporta anche la merce in
giacenza: in Fatture elettroniche lo scontrino di una vendita al banco non si sceglie come documento
originale.

Per questo, nella riga del documento di una vendita al banco, accanto a **Storna** c'è
**Annulla dal banco**, qualunque sia lo stato della vendita. Il pulsante apre la scheda **Vendite**
del Banco sul giorno della vendita, anche se il documento è stato registrato in un giorno
successivo: lì annulla la vendita con **Annulla**, o registra il reso con **Reso**, sulla sua riga.
Passandoci sopra il puntatore compare "Il documento è di una vendita al banco: annullo e reso si
registrano dal Banco, che riprende anche la merce.".

**Storna** su quel documento serve solo per un documento registrato male: la finestra offre solo
**Errore di inserimento** e dice "Solo per un documento registrato male: lo scontrino stampato resta
valido e la vendita torna «Da emettere». Per annullare la vendita usa «Annulla dal banco».". Dopo
lo storno la vendita resta confermata, con le sue confezioni scaricate e la sua riga
S0, e nella scheda **Vendite** del Banco torna ad avere **Registra documento**: registra da lì il
documento giusto (vedi
[Registrare il documento emesso dopo](/manuale/funzioni/vendite/banco/#registrare-il-documento-emesso-dopo)).
Nella [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/) la vendita compare
subito tra i punti **Vendita al banco senza documento commerciale**, finché non registri il
documento giusto. Anche il server accetta per quel documento solo l'errore di inserimento: l'annullamento fiscale di
una vendita al banco si fa dal Banco.

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 55): sul documento di una vendita al banco «Storna» offre solo l'errore di inserimento, che rimette la vendita con il documento «Da emettere»; l'annullamento fiscale si fa dal banco e il server lo rifiuta qui con 409 use_source_action (FiscalDocumentsTab.jsx:395, services/credits.py:1507-1544). -->

<!-- screenshot: credits-storno-documento | /credits?tab=documents | admin | La finestra di storno di un documento con il tipo di storno e il documento rettificativo -->

![La finestra di storno di un documento con il tipo di storno e il documento rettificativo](../../../../assets/screenshot/credits-storno-documento.png)

## Regole e controlli

### Ogni incasso ha il suo documento

La molitura è una prestazione di servizi e si considera effettuata al pagamento. Un acconto rende
effettuata l'operazione per l'importo pagato: ogni incasso, acconti compresi, va documentato
(DPR 633/72 art. 6 c. 3-4; dal 1/1/2027 TU IVA, D.Lgs. 10/2026, art. 24).

Per questo **Registra incasso** chiede sempre il documento fiscale. Se il documento non c'è ancora
scegli **Documento da emettere** e scrivi il motivo, almeno 10 caratteri: l'incasso si salva e si
apre il punto **Incasso senza documento**. Non esiste un incasso "senza documento" come categoria
normale: resta un punto aperto finché non colleghi il documento o non storni l'incasso, e non si
chiude con un motivo.
Uno scontrino dimenticato si sistema emettendolo e collegandolo all'incasso.

La regola **Documento fiscale dell'incasso** nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/),
scheda **Crediti e incassi**, decide cosa succede se l'ufficio non indica nulla:
- **Obbligatorio** (valore predefinito): l'incasso non si salva senza documento o senza il motivo;
- **Avviso**: l'incasso si salva lo stesso e il punto si apre comunque.

Un incasso con il POS senza documento ha una gravità più alta degli altri: dal 2026 il POS è
collegato al registratore telematico e l'Agenzia delle entrate vede subito il pagamento
elettronico.

### La molenda si certifica con la molitura

La molenda è una permuta: il frantoio presta il servizio e riceve olio in pagamento (DPR 633/72
art. 11; dal 1/1/2027 TU IVA art. 30). Il documento della partita certifica il totale, cioè i
contanti più il valore dell'olio della molenda. Quando registri l'incasso di una partita con la
molenda ancora da certificare, la sezione **Documento fiscale** lo ricorda: lo scontrino della
consegna la comprende, e il suo importo è il totale. Il trattamento IVA della molenda è una domanda
aperta al commercialista.

### Fattura, documento commerciale, esonero

Il programma segue queste regole:
- **Fattura**: va emessa entro 12 giorni dall'effettuazione. Per i servizi resi nello stesso mese
  allo stesso cliente si può emettere una sola fattura differita entro il 15 del mese successivo (DPR 633/72
  art. 21 c. 4; dal 1/1/2027 TU IVA art. 72). Tra soggetti stabiliti in Italia la fattura è
  elettronica e passa dallo SdI, anche verso i consumatori, ai quali va data una copia. Le fatture
  elettroniche si emettono in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).
- **Documento commerciale e corrispettivi**: per le prestazioni rese in locali aperti al pubblico
  la fattura serve solo se il cliente la chiede entro l'effettuazione (DPR 633/72 art. 22; dal
  1/1/2027 TU IVA art. 81). I corrispettivi si memorizzano e si trasmettono all'Agenzia delle
  entrate con il registratore telematico (D.Lgs. 127/2015 art. 2; dal 1/1/2027 TU IVA art. 82). Il
  programma non trasmette nulla: lo fa il registratore. Se la molitura per i privati rientri in
  questo caso, o richieda la fattura, è una domanda aperta al commercialista.
- **Operazione esonerata**: gli esoneri dall'obbligo di certificazione del DPR 696/1996 art. 2
  sono una domanda al commercialista. Usa il sottotipo solo per i casi che il
  commercialista ti ha indicato.
  <!-- DA VERIFICARE: nessuna specifica dice quali operazioni vanno registrate con il sottotipo "Operazione esonerata" (amministrazione-revisione-ondata-e.md C3 lo introduce senza esempi; amministrazione-parere-ondata-f.md cita il DPR 696/1996 art. 2 solo per il nocciolino). -->
- **Produttori agricoli esonerati**: un produttore agricolo con un volume d'affari dell'anno
  precedente fino a 7.000 €, fatto per almeno due terzi di cessioni di prodotti agricoli, non versa
  l'IVA e non emette documenti né fatture elettroniche (DPR 633/72 art. 34 c. 6; dal 1/1/2027
  TU IVA art. 133 c. 5). Quando il frantoio compra da lui nell'esercizio d'impresa, per esempio
  l'olio della molenda, emette l'autofattura al posto suo, con le percentuali di compensazione, e
  gliene consegna una copia. Il programma non conosce il volume d'affari: il regime lo dichiara il
  cliente e l'ufficio lo segna nel campo **Regime IVA** della posizione del cliente, come
  **Produttore agricolo esonerato** (vedi [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)).
  Con quel regime la consegna con la molenda mostra l'avviso "Produttore agricolo esonerato: l'olio
  ceduto come molenda richiede l'autofattura." L'autofattura si emette in
  [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/). Il campo **Regime IVA** è
  solo un attributo: il programma non ne ricava alcun calcolo dell'IVA. Per un **Produttore agricolo
  in regime speciale** non si fa l'autofattura.

### Documenti immutabili e duplicati

- Numero, data e importo di un documento non cambiano. Un errore si corregge con lo storno e un
  documento nuovo.
- Due documenti validi con lo stesso tipo, matricola, numero e data non possono esistere: il
  secondo viene rifiutato con "Esiste già un documento con lo stesso tipo, matricola, numero e
  data."
- Gli importi di documenti, incassi e crediti sono sempre IVA inclusa, anche quando il listino è
  IVA esclusa.
- La data di un documento non può essere nel futuro.

### Collegamenti

- I collegamenti di un documento alle partite non possono superare il suo importo.
- Un documento di un cliente non si collega all'incasso o alla partita di un altro cliente.
- Un documento stornato, o che non certifica, non si collega.
- Una partita si collega a un documento solo se è stata consegnata o ha un credito.
- Le partite del conto proprio del frantoio non hanno nulla da certificare: non si collegano.
- Per un cliente con partita IVA la scadenza del credito si conta dalla data della prima fattura
  collegata. Collegare, scollegare o stornare una fattura ricalcola la scadenza.
- Le partite di una fattura elettronica non si collegano né si scollegano a mano.
- Se il documento arriva dopo l'incasso, la posizione del cliente lo segnala con "Certificato con
  N giorni di ritardo". Il ritardo è anche nell'esportazione CSV della riconciliazione.

### SIAN e documenti fiscali

Nessuna regola lega il [registro SIAN](/manuale/funzioni/sian/registro/) ai documenti fiscali, in
nessuna direzione: un documento mancante non blocca una registrazione SIAN, e il SIAN non blocca un
documento. Documenti e SIAN si confrontano solo nella riconciliazione.

### I punti della riconciliazione sui documenti

| Punto | Quando si apre | Come si chiude |
|---|---|---|
| **Incasso senza documento** | Un incasso non stornato non ha documento, ha un documento stornato o un altro documento non ancora confermato | **Collega documento**, **Conferma documento**, oppure lo storno dell'incasso |
| **Documento con importo diverso dagli incassi** | Gli incassi e le vendite collegati a un documento superano il suo importo | Storno dell'incasso o del documento sbagliato |
| **Documento senza riscontro** | Un documento non ha incassi, vendite né partite collegati dopo i giorni della regola (il valore predefinito è 7), oppure è collegato solo a crediti annullati | **Collega a una partita**, **Collega a un incasso**, oppure lo storno |
| **Molitura non certificata** | Il certificato di una partita consegnata è inferiore a quanto già pagato (molenda più contanti con documento), dal giorno dopo la consegna | **Documento della partita** |
| **Vendita senza documento** | Una vendita di sottoprodotti non ha documento | **Collega documento** |

Ogni punto, tranne **Incasso senza documento**, si può anche chiudere con un motivo, da chi la regola
**Chi chiude i punti** autorizza.
I punti del banco e del registratore sono spiegati in [Banco](/manuale/funzioni/vendite/banco/);
il resto in [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/).

Nella scheda **Crediti e incassi** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
gli amministratori decidono anche:
- **Giorni prima di «documento senza riscontro»**: il valore predefinito è 7;
- **Giorni dopo la consegna prima di segnalare una molitura non certificata**: il valore predefinito è 1, cioè dal
  giorno dopo; 0 apre il punto subito;
- per ogni punto, se è solo un avviso o se blocca la consegna dell'olio al cliente. È l'unico
  blocco che la riconciliazione può dare.

### Da confermare col commercialista

Restano aperte queste domande, che il titolare deve girare al commercialista:
- molitura per i privati: fattura elettronica o documento commerciale (art. 22);
- aliquota IVA della molitura: il programma usa il 4 % come aliquota predefinita, quella dell'olio;
- molenda come permuta: valore normale, documenti, autofattura dell'esonerato;
- acconti: fattura di acconto (TD02) o fattura ordinaria;
- gli storni e i riferimenti del TU IVA dal 1/1/2027.

## Problemi frequenti

**"Esiste già un documento con lo stesso tipo, matricola, numero e data."**
Il documento è già registrato, spesso insieme all'incasso. Cercalo con **Cerca per numero o
cliente** e usalo con **Collega documento esistente**.

**Il documento non compare tra quelli da collegare.**
È di un altro cliente, è stornato, oppure non certifica (annullo, reso, nota di credito,
autofattura). Per una partita, non compaiono nemmeno le fatture elettroniche: le loro partite le
decide la fattura.

**Il punto "Incasso senza documento" resta aperto dopo il collegamento.**
Il documento è un **Altro documento** di sottotipo **Altro**: chiedi a un amministratore di
confermarlo.

**"Una fattura elettronica si annulla con una nota di credito (TD04), dalle fatture elettroniche."**
Hai provato a stornare una fattura elettronica. Usa **Nota di credito** e prosegui in
[Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).

**"I collegamenti superano l'importo del documento."**
La somma delle quote scritte per le partite è più alta dell'importo. Riduci le quote, oppure
registra un secondo documento per il resto.

**"La partita non ha né una consegna né un credito da certificare."**
La partita non è ancora stata consegnata né ritirata. Collega il documento dopo la consegna.

**"Il documento è della vendita al banco n. …: l'annullamento fiscale si registra dal Banco."**
Hai scelto **Annullamento fiscale** per il documento di una vendita al banco: per quel documento il
server accetta solo l'errore di inserimento. Ricarica la pagina: la riga mostra **Annulla dal
banco**. Da lì annulla la vendita, o registra il reso, nel
[Banco](/manuale/funzioni/vendite/banco/#annullare-una-vendita).

**"Il documento rettificativo non può precedere il ..."**
Nello storno con **Annullamento fiscale** la data del documento rettificativo è prima di quella
del documento. Correggi la data.

**"Il documento è cambiato nel frattempo: riprova."**
Mentre confermavi lo storno qualcuno ha registrato un incasso o un collegamento sul documento. Il
programma non ha stornato niente. Premi di nuovo **Storna**: il nuovo storno comprende anche quelli.

**Ho sbagliato l'importo di un documento.**
Non si modifica. Chiedi a un amministratore di stornarlo con **Errore di inserimento**, registra
il documento giusto e ricollega gli incassi.

**Ho collegato il documento alla partita sbagliata.**
Il documento è giusto, il collegamento no: non serve lo storno. Scollegalo con **Scollega il
documento** (vedi [Scollegare un documento da una partita](#scollegare-un-documento-da-una-partita)).

**"Le partite di una fattura elettronica sono quelle che fattura: si cambiano con una nota di credito e una nuova fattura."**
Hai provato a scollegare una fattura elettronica dello SdI. Emetti la nota di credito in
[Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) e una nuova fattura per le
partite giuste.

## Vedi anche

- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
- [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)
- [Banco](/manuale/funzioni/vendite/banco/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

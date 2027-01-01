---
title: Banco
description: Vendere al banco il prodotto finito del frantoio con il registratore telematico, annulli, resi e chiusura giornaliera.
sidebar:
  order: 3
---
<!-- uc: UC-PRO-05, UC-FIS-02 -->


La pagina **Banco** registra le vendite al banco dell'olio confezionato del frantoio e dei
sottoprodotti in listino, come il nocciolino. Lo scontrino, cioè il documento commerciale, lo emette
il registratore telematico (RT): il programma prepara la vendita, impegna la merce e registra i dati
del documento che il registratore ha stampato. La usa il personale d'ufficio, anche da un tablet o da
uno schermo touch al banco. Dal menu, in **Clienti e vendite**, apri **Banco**.

La pagina ha tre schede: **Vendita** (la vendita veloce), **Vendite** (le vendite di un giorno, con
annulli, resi, documenti e fatture) e **Chiusura** (la chiusura giornaliera, le righe S0 del registro
SIAN e i resi in quarantena).

:::note
Il programma non comunica con il registratore e non trasmette nulla all'Agenzia delle Entrate.
Memorizzazione, chiusura giornaliera e invio dei corrispettivi li fa il registratore. Il programma
usa l'adattatore manuale: tu riporti a mano matricola, numero, data e importo del documento stampato.
:::

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet, Mulettista, Visualizzatore |
|---|---|---|---|---|
| Aprire la pagina, vedere vendite, chiusure, S0 e quarantena | sì | sì | sì | no |
| Creare la bozza e confermare una vendita, scartare una bozza | sì | sì | sì | no |
| Registrare il documento commerciale emesso dopo la vendita | sì | sì | sì | no |
| Preparare la fattura di una vendita | sì | sì | sì | no |
| Registrare la chiusura giornaliera (Z) | sì | sì | sì | no |
| Annullare una vendita, registrare un reso, rimettere in vendita un reso, annullare una chiusura | sì | sì | secondo la regola | no |
| Cambiare le regole del banco | sì | sì | no | no |

"Secondo la regola": decide la regola **Chi annulla e registra i resi** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Banco**. Il valore
predefinito è **Amministratori**; il titolare può scegliere **Ufficio e amministratori**.

## Cosa serve per vendere

Il banco mostra in **Prodotti in vendita** solo ciò che si può vendere oggi:

- i lotti del frantoio (mai quelli di un cliente) etichettati e non stornati, con confezioni
  disponibili nel magazzino del [prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/);
- un articolo del prodotto finito attivo, del formato e della categoria del lotto;
- una voce attiva del listino in vigore oggi per l'articolo (tipo **Prodotto finito**, vedi
  [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/#prodotto-finito)) o per il sottoprodotto
  (tipo **Sottoprodotto**), con la sua aliquota IVA. Una voce senza aliquota non compare: il
  programma non usa mai un'aliquota predefinita.

Le confezioni disponibili sono già al netto di quelle impegnate dalle bozze aperte. I lotti sono in
ordine di TMC, la più vicina per prima. Senza un listino in vigore il banco non ha prezzi e non vende.

## Vendere al banco

La vendita ha due fasi: la bozza impegna la merce, il documento del registratore la conferma.

<!-- screenshot: retail-vendita | /retail?tab=sale | office | La vendita veloce: prodotti in vendita, righe, pagamento e bozza -->

![La vendita veloce: prodotti in vendita, righe, pagamento e bozza](../../../../assets/screenshot/retail-vendita.png)

1. Apri la scheda **Vendita**.
2. In **Prodotti in vendita** cerca l'articolo per nome, formato o lotto e premi **Aggiungi**. Ogni
   pressione aggiunge una confezione; puoi anche scrivere il numero in **Pezzi**.
3. Togli una riga sbagliata con **Togli**. Il totale appare in **Totale da incassare (IVA inclusa)**.
4. Se il cliente chiede la fattura, sceglilo in **Cliente** e attiva **Il cliente chiede la fattura**.
   Altrimenti lascia il campo vuoto: la vendita resta anonima. Scelto il cliente, il programma
   rilegge i prezzi: per un socio **Prodotti in vendita**, le righe e il totale passano al prezzo da
   socio. Il pagamento torna tutto in contanti.
5. Indica il pagamento: **Tutto in contanti**, **Tutto con il POS**, oppure dividi l'importo tra
   **Contanti**, **Elettronico (POS)** e **Non riscosso**. Le tre parti devono fare il totale.
6. Premi **Crea la bozza di vendita**. Il programma crea la bozza e impegna le confezioni per 2 ore.
7. Sul registratore emetti il documento commerciale dell'importo della bozza, con lo stesso
   pagamento (contanti o carta sul POS collegato al registratore).
8. Copia dal documento stampato **Matricola RT**, **Numero del documento** (come stampato,
   chiusura-progressivo: `zzzz-nnnn`) e **Data del documento**. Controlla l'**Importo stampato**: il
   programma lo propone uguale al totale della bozza.
9. Premi **Conferma con il documento**.

Il programma conferma la vendita, scarica le confezioni dal magazzino, aggiorna la riga S0 del lotto
nel registro SIAN e registra il documento tra i
[documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/). Se il cliente aveva chiesto la
fattura, prepara anche la bozza della fattura (vedi
[Chiedere la fattura](#chiedere-la-fattura)). Se una parte è **Non riscosso**, apre un punto della
[riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/), **Vendita al banco non
riscossa**, con l'importo da incassare (vedi [Pagamento e contante](#pagamento-e-contante)). Con
**Nuova vendita** riparti da capo.

:::tip
Matricola e numero sono già proposti: il programma prende la matricola dell'ultimo documento
registrato e il numero successivo. Confrontali sempre con lo scontrino prima di confermare.
:::

Se il programma chiede una conferma (per esempio i contanti di un cliente che nei giorni vicini
raggiungono la soglia, o un sottoprodotto non verificato), leggi gli avvisi in **Da confermare
prima di creare la bozza**, scrivi la **Nota** se è richiesta e premi **Confermo e creo la bozza**.

### Scartare una bozza

Se il cliente rinuncia prima dello scontrino, premi **Scarta la bozza**: le confezioni tornano
disponibili e la vendita resta nell'elenco come **Scartata**. Una bozza si scarta anche dalla scheda
**Vendite**.

Una bozza non confermata entro 2 ore smette di impegnare la merce. Si può ancora confermare: il
programma controlla di nuovo la giacenza e rifiuta se nel frattempo le confezioni sono finite.

## Confermare senza il documento commerciale

Usalo solo se il registratore non ha stampato il documento (carta finita, registratore guasto).

1. Nella bozza premi **Documento da emettere**.
2. Leggi l'avviso e premi **Conferma senza documento**.

La vendita è confermata e la merce scaricata: compare "Vendita n. … confermata (…): il documento
commerciale è da emettere.", e nella scheda **Vendite** il documento risulta **Da emettere**. Si
apre il punto di [riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
"Vendita al banco senza documento commerciale".

### Registrare il documento emesso dopo

1. Emetti lo scontrino dimenticato sul registratore.
2. Nella scheda **Vendite** scegli il **Giorno** della vendita e premi **Registra documento** sulla
   sua riga.
3. Copia **Matricola RT**, **Numero del documento** e **Data del documento** e premi **Registra il
   documento**.

Il punto di riconciliazione si chiude da solo. La data del documento non può precedere la vendita.

## Consultare le vendite del giorno

<!-- screenshot: retail-vendite | /retail?tab=sales | admin | Le vendite di un giorno con documento, pagamento, stato e azioni -->

![Le vendite di un giorno con documento, pagamento, stato e azioni](../../../../assets/screenshot/retail-vendite.png)

Nella scheda **Vendite** scegli il **Giorno** e, se serve, lo **Stato**: **Bozza**, **Confermata**,
**Annullata**, **Scartata**. Ogni riga mostra le confezioni (e quelle rese), il **Totale**, il
**Pagamento** diviso tra contanti e POS, il numero del **Documento** e le azioni che il tuo ruolo può
fare. Se la vendita ha un cliente, compare il suo numero, mai il nome.

Altre pagine aprono questa scheda già su un giorno. **Apri le vendite del banco**, nei punti della
[riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/) e nel
[documento commerciale del registratore](/manuale/funzioni/vendite/fatture-elettroniche/#registrare-un-documento-commerciale-del-registratore-telematico),
la apre sul giorno della vendita. Anche **Annulla dal banco**, nei
[documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/#stornare-un-documento), la apre sul
giorno della vendita, pure quando il documento è stato registrato in un giorno successivo.

Dopo un'azione (documento, fattura, reso, annullo) la scheda mostra l'esito e gli avvisi del
programma. Leggili e premi **Chiudi**.

## Chiedere la fattura

Una fattura si chiede in due modi:

- **durante la vendita**: con **Cliente** e **Il cliente chiede la fattura** (passo 4). Alla
  conferma il programma prepara una bozza di fattura TD01 intestata al cliente, che nella Causale
  richiama il documento commerciale;
- **dopo la vendita**: nella scheda **Vendite** premi **Fattura** sulla riga, scegli il **Cliente**
  (se la vendita ne ha già uno resta quello) e premi **Prepara la fattura**.

La bozza compare tra le [fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) con
l'origine **Vendita al banco**: lì si controlla, si genera e si invia allo SdI. Una vendita ha al
massimo una fattura: quando ne ha una, **Fattura** non compare sulla sua riga. Il programma
mostra due avvisi: la fattura chiesta dopo la vendita e il possibile doppio conteggio dei
corrispettivi (vedi [Regole e controlli](#fattura-su-richiesta)).

## Annullare una vendita

L'annullo storna tutta la vendita. Serve la regola **Chi annulla e registra i resi**.

1. Se la vendita ha il documento commerciale, emetti sul registratore il documento di annullo, dello
   stesso importo dell'originale.
2. Nella scheda **Vendite** premi **Annulla** sulla riga.
3. Copia matricola, numero e data del documento di annullo (i campi compaiono solo se la vendita ha
   il documento).
4. Scrivi il **Motivo**, da 10 a 200 caratteri, senza dati personali.
5. Premi **Annulla la vendita** e conferma.

Le confezioni tornano in giacenza, la vendita diventa **Annullata** e la riga S0 del lotto si
ricalcola: se era ancora in bozza scende, se era già stata inviata al SIAN riceve una rettifica. Il
documento originale risulta annullato con il documento di annullo come rettificativo.

Il programma rifiuta l'annullo:

- di una vendita con un reso: registra il reso del resto;
- di una vendita con una fattura elettronica: prima elimina la bozza della fattura, oppure, se è già
  emessa, stornala con una nota di credito.

## Registrare un reso

Il reso restituisce una parte delle confezioni. Serve la regola **Chi annulla e registra i resi** e
la vendita deve avere il suo documento commerciale.

1. Emetti sul registratore il documento di reso.
2. Nella scheda **Vendite** premi **Reso** sulla riga.
3. Per ogni riga indica quante confezioni rientrano: il programma mostra quante sono ancora
   **Rendibili**.
4. Copia matricola, numero, data e **Importo stampato** del documento di reso.
5. Scrivi il **Motivo** e premi **Registra il reso**.

L'importo del reso è il prezzo pagato per le confezioni rese, in proporzione; le ultime confezioni di
una riga prendono il resto dell'importo. Se non si indica altro, il rimborso va sullo stesso mezzo dell'originale
(contanti, poi elettronico). Un reso parziale lascia valido il documento originale per la parte non
resa; un reso che arriva all'intero importo lo annulla.

Le confezioni rese vanno in **Resi in quarantena**, fuori dalla giacenza vendibile, e nel registro
SIAN nasce una bozza C8 in litri con il lotto e il documento di reso. Un sottoprodotto non si rende:
si annulla la vendita.

## Rimettere in vendita un reso

1. Apri la scheda **Chiusura** e scorri a **Resi in quarantena**.
2. Premi **Rimetti in vendita** sul lotto e formato.
3. Indica le **Confezioni** e il **Motivo**, poi conferma.

Le confezioni escono dalla quarantena e tornano disponibili al banco. Serve la regola **Chi annulla e
registra i resi**.

:::caution
Se il confezionato reso da un consumatore si possa rimettere in vendita è ancora una domanda
all'ICQRF. Finché non risponde, decidi caso per caso con il titolare.
:::

## Registrare la chiusura giornaliera

A fine giornata il registratore stampa la chiusura giornaliera (Z) e invia i corrispettivi. I suoi
totali vanno copiati nel programma, che li confronta con i documenti registrati.

<!-- screenshot: retail-chiusura | /retail?tab=close | office | Il giorno del banco, la chiusura Z e il confronto con i documenti -->

![Il giorno del banco, la chiusura Z e il confronto con i documenti](../../../../assets/screenshot/retail-chiusura.png)

1. Esegui la chiusura giornaliera sul registratore.
2. Apri la scheda **Chiusura** e controlla il **Giorno**.
3. Leggi **Il giorno del banco**: **Vendite confermate**, quelle **Senza documento**, **Totale**,
   **Contanti**, **Elettronico (POS)** e, per ogni registratore, i documenti e il netto del giorno
   ("Registratore …: … documenti, netto …"). Se il registratore ha documenti senza la divisione del
   pagamento, sotto compare il loro importo: "… da documenti senza ripartizione: nella chiusura
   possono stare in contanti, elettronico o non riscosso.".
4. In **Chiusura giornaliera (Z)** inserisci **Matricola RT**, **Numero della chiusura** (quattro
   cifre, come stampato), **Totale**, **Contanti**, **Elettronico** e **Non riscosso**, come stampati. Contanti,
   elettronico e non riscosso devono fare il totale.
5. Premi **Registra la chiusura**.

Se il giorno del banco non si legge compare l'errore, per esempio **Impossibile caricare la
chiusura**, con **Riprova**.

In **Chiusure del giorno** la colonna **Confronto con i documenti** mostra **Coincide** oppure
**Differenza** con l'importo. Sotto, se il registratore ha documenti senza la divisione del
pagamento, compare "… senza ripartizione" con il loro importo. Una differenza apre il punto di
riconciliazione "Chiusura del registratore diversa dai documenti".

Il confronto usa tutti i documenti commerciali registrati con quella matricola in quel giorno: le
vendite, meno annulli e resi. Le vendite annullate con un documento di un altro giorno contano nel
giorno della vendita; l'annullo conta nel suo.

Un documento commerciale registrato senza la divisione del pagamento conta nel totale ma non in un
mezzo di pagamento preciso. Sono così i documenti registrati con un incasso, con **Collega
documento** o con **Nuovo documento** nei [documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/),
e quelli delle vendite di sottoprodotti. Il confronto li accetta su contanti, elettronico o non
riscosso: la chiusura coincide se il totale è giusto e nessuno dei tre importi della chiusura è sotto
quello dei documenti con la divisione.

Per ogni registratore e giorno si registra una sola chiusura. Una chiusura sbagliata si annulla con
**Annulla la chiusura** e il motivo (regola **Chi annulla e registra i resi**), poi si inserisce di
nuovo.

## Le righe S0 del registro SIAN

Ogni vendita confermata di olio confezionato entra nella S0 (vendita al consumatore) del suo lotto.
La sezione **S0 del registro SIAN** della scheda **Chiusura** mostra le righe con **Periodo**,
**Lotto**, **Litri**, **Data dell'operazione**, **Scadenza** e **Stato**.

Con il periodo predefinito, settimanale per lotto, una riga somma i litri venduti dal lunedì alla
domenica: la data dell'operazione è la domenica, la scadenza il sabato successivo. Le righe sono
bozze del [registro SIAN](/manuale/funzioni/sian/registro/) e seguono la sua revisione e conferma.
Una S0 datata a una domenica futura non si conferma.

Il periodo si fissa riga per riga alla conferma della vendita: cambiare la regola non sposta le
vendite già confermate. I sottoprodotti non vanno nella S0.

## Regole e controlli

### Documento commerciale e registratore

- Il registratore memorizza ogni vendita, emette il documento commerciale, fa la chiusura giornaliera
  e trasmette i corrispettivi all'Agenzia delle Entrate. Il documento commerciale sostituisce
  scontrino e ricevuta; va memorizzato e consegnato non oltre l'ultimazione dell'operazione (D.Lgs.
  127/2015 art. 2 c. 1 e c. 5; dal 1/1/2027 TU IVA, D.Lgs. 10/2026, art. 82).
- Dal 1/1/2026 il POS è sempre collegato al registratore (D.Lgs. 127/2015 art. 2 c. 3; L. 207/2024
  art. 1 c. 77; provvedimento AdE del 31/10/2025). La riconciliazione confronta la parte elettronica
  del documento con i pagamenti POS: una differenza apre "Pagamento elettronico RT diverso dal POS".
- Il programma usa l'adattatore manuale (regola **Adattatore del registratore telematico** nella
  scheda **Fatturazione elettronica** delle Regole amministrative): l'operatore riporta i dati del
  documento stampato. Modello e protocollo del registratore in uso sono una domanda aperta al
  titolare; finché non risponde il programma non pilota il registratore.
- Formati: matricola da 1 a 20 lettere maiuscole e cifre; numero `zzzz-nnnn`; numero della chiusura
  di quattro cifre. La data non può essere futura.
- L'importo del documento deve essere quello della vendita: un importo diverso è rifiutato. Lo stesso
  documento (matricola, numero e data) non si registra due volte.
- Una vendita confermata senza documento apre il punto "Vendita al banco senza documento
  commerciale". Con la regola **Vendita senza documento del registratore** sul valore predefinito **Punto di
  riconciliazione di severità alta** il punto ha severità alta; con **Solo un avviso** ha severità
  ordinaria. Lo scontrino dimenticato si sistema emettendolo sul registratore e registrandolo nel
  programma: è una decisione del titolare.

### Pagamento e contante

- Contanti, POS e non riscosso devono fare il totale della vendita, IVA inclusa.
- **Non riscosso** non crea un credito del cliente: l'importo non compare in **Crediti aperti** e
  nessun riepilogo lo chiede. Una vendita confermata con una parte non riscossa apre invece il punto
  **Vendita al banco non riscossa** della
  [riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/), di gravità predefinita
  **Avviso**. Nella colonna **Oggetto** il punto riporta la vendita e l'importo non riscosso:
  "Vendita al banco n. … del …, non riscossi …". Il punto resta aperto finché non viene chiuso con
  un motivo, da chi la regola **Chi chiude i punti** autorizza (per impostazione predefinita gli amministratori):
  chiudilo quando hai incassato. Se annulli la vendita, il punto si risolve da solo.
- Il contante è vietato da 5.000 € in su, anche con più pagamenti frazionati (D.Lgs. 231/2007 art.
  49). La soglia è quella in vigore nelle [soglie normative](/manuale/amministrazione/soglie-normative/):
  una vendita con contanti pari o superiori è rifiutata.
- Se la vendita ha un cliente, il programma somma i suoi contanti nei 7 giorni prima e dopo oggi
  (regola **Finestra dei contanti frazionati (giorni)**): incassi, vendite di sottoprodotti e altre
  vendite al banco. Se con questa vendita arrivano alla soglia, chiede una conferma con una nota:
  "I contanti dello stesso cliente dal … al … raggiungono la soglia (… su …): conferma con una
  nota.". Le due date sono il primo e l'ultimo giorno della finestra; il primo importo è la somma
  dei contanti, il secondo la soglia. Una vendita anonima non ha questo controllo.
- Il frantoio deve accettare le carte di debito e di credito (DL 179/2012 art. 15).

### Cosa si vende e cosa no

- Solo il prodotto finito del frantoio: un lotto di un cliente, stornato o non etichettato è
  rifiutato, come un articolo non attivo o di un altro formato o categoria.
- **Lo sfuso non si vende mai al consumatore finale.** Il Reg. (UE) 2022/2104 art. 4 par. 1 vuole
  l'olio per il consumatore in confezioni fino a 5 litri con una chiusura che si perde alla prima
  apertura. Il banco non propone le botti e il programma rifiuta ogni riga di sfuso.
- L'olio in attesa di classificazione non si vende, nemmeno con una conferma: il lotto non
  compare tra i prodotti in vendita (guida SIAN v6 §7.7 p. 56; Reg. 2022/2104 art. 6). Se il lotto
  torna in attesa dopo che l'hai messo in una bozza, la conferma è rifiutata con «Il lotto … è in
  attesa di classificazione: non si vende, non si regala e non va al punto vendita.». Quando classifichi l'olio
  della botte, il lotto prende la categoria e compare tra i prodotti in vendita, se è stato
  confezionato dopo l'ultimo carico della botte e non oltre il giorno della classificazione. Se
  quella classificazione viene stornata, il lotto torna in attesa e non si vende più (vedi
  [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#regole-e-controlli)).
- Il lampante non si vende al banco. Un lotto in attesa che la classificazione della botte rende
  lampante non compare tra i prodotti in vendita; se era già in una bozza, la conferma è rifiutata
  con «Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.».
  <!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 11): il lampante non si vende e non si regala: bloccato su vendita con DDT, omaggio e banco (services/finished_goods.py:193-196, require_classified). -->
- Il prezzo è quello della voce del listino in vigore oggi, con la sua aliquota: senza prezzo o
  senza aliquota la vendita è rifiutata. Vale il **Prezzo socio** se la vendita ha un cliente socio,
  il **Prezzo non socio** per gli altri clienti e per la vendita anonima. La scheda **Vendita** mostra
  e somma gli stessi prezzi con cui il programma calcola la bozza: finché non li ha riletti per il
  cliente scelto, **Crea la bozza di vendita** resta disattivato.
- Un sottoprodotto classificato come rifiuto non si vende; uno non verificato (art. 184-bis D.Lgs.
  152/2006) segue la regola dei sottoprodotti: blocco, conferma o avviso.
- Due cassieri che vendono l'ultima confezione nello stesso momento: uno solo riesce, l'altro riceve
  la giacenza insufficiente.

### Fattura su richiesta

- Nel commercio al minuto in locali aperti al pubblico la fattura non è obbligatoria se il cliente
  non la chiede entro il momento dell'operazione (DPR 633/72 art. 22; dal 2027 TU IVA art. 81). La
  fattura chiesta dopo la vendita dà l'avviso "Fattura chiesta dopo la vendita": verifica con il
  commercialista.
- Fattura e documento commerciale della stessa vendita: come non contare due volte i corrispettivi è
  da verificare con il commercialista. Il programma lo segnala con un avviso.
- Una fattura richiede il cliente. La fattura di una vendita anonima collega il cliente alla vendita;
  il documento commerciale resta anonimo.

### Annulli, resi e quarantena

- Annullo e reso si fanno con il documento del registratore: l'annullo ha l'importo dell'originale,
  il reso al massimo quanto resta da rendere. Nessuno dei due può precedere il documento originale ed
  entrambi sono del cliente dell'originale.
- Annullo e reso di una vendita al banco si registrano solo da questa pagina, che riporta la merce
  in magazzino e aggiorna il registro SIAN (S0 o C8). In **Fatture elettroniche**, nel **Documento
  commerciale RT** di annullo o reso, lo scontrino di una vendita al banco compare in **Documento
  originale** con "· vendita al banco" e non si sceglie (vedi
  [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/#registrare-un-documento-commerciale-del-registratore-telematico)).
  Nei [documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/#stornare-un-documento) il suo
  documento ha **Annulla dal banco**, e **Storna** solo per un documento registrato male: la vendita
  torna con il documento **Da emettere** e si registra di nuovo con **Registra documento**.
- Per impostazione predefinita il reso va in quarantena (regola **Il reso torna subito in vendita** spenta). Accesa, le
  confezioni rese tornano subito vendibili.
- Il reso genera la C8 (carico per reso di confezionato dal consumatore) con il documento commerciale
  del reso (guida SIAN v6 §8.11.1 p. 68). Se il tipo di documento della C8 sia "documento
  commerciale" è una domanda all'ICQRF.
- Motivi da 10 a 200 caratteri, senza dati personali: restano nel registro delle attività.

### S0 nel registro SIAN

- Le vendite al consumatore si registrano con la S0 per totale settimanale per lotto (dal lunedì
  alla domenica), con la data della domenica e la registrazione entro il sabato successivo; in
  alternativa per giorno e lotto o per singola vendita (guida SIAN v6 §7.1 p. 53). Il programma usa
  il totale settimanale, se le regole non dicono altro.
- Categoria, origine e biologico della S0 vengono dal lotto.
- Una settimana a cavallo del 30/6, fine della campagna SIAN, forse va divisa al 30/6: è una domanda
  all'ICQRF.

### Dati personali

Una vendita anonima non salva dati personali. Il cliente si collega solo per la fattura; nelle
vendite, negli avvisi e nel registro delle attività compare il suo numero, mai il nome. Non scrivere
dati personali in note e motivi.

### Senza rete

Creare la bozza, confermare, annullare, rendere e registrare la chiusura richiedono la connessione al
server: senza rete i pulsanti non sono disponibili (vedi
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

### Regole del banco

Le imposta un amministratore nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Banco**:

| Regola | Predefinito | Effetto |
|---|---|---|
| **Vendita senza documento del registratore** | **Punto di riconciliazione di severità alta** | La severità del punto aperto da una vendita confermata con il documento da emettere |
| **Periodo della S0** | **Settimanale per lotto** | Oppure **Giornaliera per lotto** o **Per singola vendita** |
| **Il reso torna subito in vendita** | spenta | Spenta: il reso va in quarantena |
| **Chi annulla e registra i resi** | **Amministratori** | Annulli, resi, rimesse in vendita e annullo delle chiusure; oppure **Ufficio e amministratori** |

## Problemi frequenti

**Un articolo non compare tra i prodotti in vendita.** Manca una delle condizioni di
[Cosa serve per vendere](#cosa-serve-per-vendere): lotto non etichettato, in attesa di
classificazione o lampante, voce di listino assente o senza aliquota, confezioni finite o impegnate
da una bozza.
Controlla il lotto nel [prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/) e la voce nel
[listino](/manuale/funzioni/clienti-e-pagamenti/listino/).

**"Il documento del registratore (…) non ha l'importo della vendita (…)."** Lo scontrino è stato emesso per un
importo diverso dalla bozza. Annulla lo scontrino sul registratore ed emettine uno dell'importo giusto.

**"Contanti non ammessi da 5.000,00 € in su."** Dividi il pagamento: la parte oltre la soglia con il
POS.

**"Esiste già un documento con questa matricola, numero e data."** Il numero è già stato registrato,
di solito per una vendita precedente. Ricontrolla il numero stampato.

**"La chiusura di questo registratore e giorno è già registrata."** Se quella registrata è sbagliata,
annullala e inseriscila di nuovo.

**Annulla e Reso non compaiono.** Il tuo ruolo non è nella regola **Chi annulla e registra i resi**:
chiedi a un amministratore. **Reso** compare solo per una vendita con il documento commerciale e con
confezioni ancora da rendere; **Annulla** non compare dopo un reso.

**"La vendita ha una fattura elettronica".** Prima di annullare elimina la bozza della fattura, o
stornala con una nota di credito, dalle
[fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).

**"Il documento è della vendita al banco n. …: annulla la vendita dal Banco, che registra anche il
documento di annullo."** Hai registrato l'annullo dello scontrino da **Fatture elettroniche**. Premi
**Apri le vendite del banco** sotto il messaggio: la scheda **Vendite** si apre sul giorno della
vendita. Premi **Annulla** sulla riga della vendita. Per un reso il messaggio è "Il documento è della
vendita al banco n. …: registra il reso dal Banco, che registra anche il documento di reso.": premi
**Reso** sulla riga.

**«Il lotto … è olio lampante: non si vende, non si regala e non va al punto vendita.» alla conferma.** Dopo la creazione
della bozza la classificazione della botte ha reso lampante l'olio del lotto. Scarta la bozza con **Scarta la
bozza** e prepara una nuova vendita senza quel lotto. Con «Il lotto … è in attesa di
classificazione: non si vende, non si regala e non va al punto vendita.» la classificazione del lotto è stata
stornata: fai lo stesso.

**Un punto di riconciliazione per una vendita con il non riscosso.** Il punto è **Vendita al banco
non riscossa**: la vendita ha una parte **Non riscosso**. Quando il cliente ha pagato, chiudi il
punto con un motivo, o chiedilo a un amministratore (vedi
[Chiudere un punto](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/#chiudere-un-punto)).

## Vedi anche

- [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
- [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)
- [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/)
- [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Glossario](/manuale/riferimento/glossario/)

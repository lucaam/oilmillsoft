---
title: Molitura
description: Registrare l'olio di una partita molita, la resa e la destinazione dell'olio, e correggere l'olio dopo il completamento.
sidebar:
  order: 1
---
<!-- uc: UC-MOL-04, UC-MOL-05 -->


La molitura è la lavorazione di una [partita](/manuale/riferimento/glossario/). Comincia quando la
partita passa **In molitura** e finisce quando la completi. Il programma registra:

- l'ora di inizio e di fine;
- l'olio prodotto, in kg e in litri;
- la resa;
- la destinazione dell'olio: restituito subito al cliente oppure lasciato in una botte del frantoio.

La registrano il personale d'ufficio e il **Tablet** in sala, dalle card della coda: dal menu, in **Lavorazione**, apri
**Coda**. Gli stati della partita e gli spostamenti tra le corsie sono descritti in
[Coda](/manuale/funzioni/conferimento/coda/). Questa pagina descrive i dati della molitura.

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Completare la molitura con l'olio (**Completa…**, **Avanza…**) | Sì | Sì | Sì | Sì | No | No |
| Scegliere o cambiare la destinazione dell'olio | Sì | Sì | Sì | Sì | No | No |
| Modificare l'olio prima del blocco (**Modifica litri**) | Sì | Sì | Sì | Sì | No | No |
| Vedere una correzione in attesa | Sì | Sì | Sì | No | No | No |
| Chiedere, confermare o respingere una correzione dell'olio | Sì | Sì | Solo se la regola lo permette | No | No | No |
| Annullare una richiesta di correzione | Sì | Sì | Solo la propria | No | No | No |
| Impostare densità dell'olio, resa attesa e rese previste | Sì | Sì | No | No | No | No |
| Cambiare le regole della correzione | Sì | Sì | No | No | No | No |

La correzione dell'olio segue la regola **Chi corregge** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/): per impostazione
predefinita solo gli amministratori, oppure anche l'ufficio. Chi chiede una correzione non può confermarla.

## Cosa registra la molitura

| Dato | Come si ottiene |
|---|---|
| Inizio | L'ora in cui la partita entra **In molitura**. |
| Linea | Quella scelta all'avvio o, per una partita prenotata, quella della fascia oraria della prenotazione, se è ancora attiva. Con una sola linea attiva il programma usa quella. Vedi [Avviare la molitura](/manuale/funzioni/conferimento/coda/#avviare-la-molitura). |
| Fine | L'ora del completamento. Non può precedere l'inizio. |
| Olio in kg e in litri | Scrivi la quantità in una unità; l'altra la calcola il programma con la densità. |
| Unità misurata | Quella in cui hai scritto la quantità: **L** o **kg**. |
| Densità | Quella delle impostazioni al momento della registrazione. Resta sulla molitura: se cambia dopo, le moliture già registrate non cambiano. |
| Resa | Kg di olio su 100 kg di olive della partita, con due decimali (per esempio 14,39 %). Sotto compaiono i litri per kg di olive, con tre decimali (**Resa: 0,157 L/kg**). |
| Destinazione | **Restituzione immediata** (T0A) oppure **In deposito** (T0B) con la botte. Per una partita del frantoio, una botte del frantoio. |
| «A freddo» | L'idoneità alle menzioni «a freddo», calcolata al completamento dalle letture di temperatura: vedi [Qualità](/manuale/funzioni/molitura/qualita/#moliture-e-temperature). |

Sulle card della corsia **Pronte** l'olio compare così: «52,40 L · 48,00 kg · resa 14,39 %». Una
molitura completata senza olio mostra **Olio non registrato**. Se la resa è sotto la resa attesa
delle impostazioni, la card mostra **Resa sotto l'attesa (…)** con la resa attesa: è solo un
avviso.

## Completare la molitura

1. Nella corsia **In molitura**, sulla card della partita, scegli **Completa…**. Si apre
   **Completa la partita n. N**, con il cliente e i kg di olive.
2. Scegli l'unità in cui hai misurato l'olio: **L** o **kg**. Il dispositivo ricorda la scelta per
   le volte successive (la prima volta propone i litri).
3. Scrivi la quantità in **Litri di olio** (o **Kg di olio**). Sotto il campo compaiono l'altra unità e
   la resa sulle olive della partita.
4. In **Destinazione dell'olio** scegli **Restituzione immediata** oppure **In deposito**. Con
   **In deposito** scegli la **Botte**: l'elenco mostra per ogni botte i litri liberi.
5. Scegli **Completa e salva**.

La partita passa in **Pronte** con l'olio. Con **In deposito** l'olio è caricato nella botte a nome del
cliente. Se c'è qualcosa da controllare compare **Partita n. N completata, con avvisi**, con il motivo:
per esempio la botte contiene olio di altri proprietari, oppure la resa è fuori dalle rese previste
(**Resa …, sotto la minima prevista (…): controlla l'olio registrato.**). Vedi
[Quantità, densità e resa](#quantità-densità-e-resa).

<!-- screenshot: queue-completa | /queue | tablet | Completamento di una partita con olio e destinazione -->

![Completamento di una partita con olio e destinazione](../../../../assets/screenshot/queue-completa.png)

Se non scegli la destinazione, il campo mostra quella che il programma applicherà: la destinazione
precedente della molitura (se era stata riaperta), altrimenti la **Destinazione predefinita** delle
regole delle giacenze (il valore predefinito è **Restituzione immediata**).

Senza rete la partita si completa lo stesso: l'operazione parte quando la rete torna e la card mostra
**Olio in attesa di invio: …** con la quantità. Vedi
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/).

### Completare senza olio

Se l'olio non è ancora misurato, scegli **Completa senza olio**. La card mostra **Olio non
registrato** e il registro SIAN non riceve nessuna riga finché l'olio manca. Appena hai la misura:

1. Sulla card della partita apri il menu della card e scegli **Modifica litri**. Si apre **Olio
   della partita n. N**.
2. Scrivi la quantità e scegli **Salva l'olio**.

La prima misura di una molitura completata senza olio è ammessa anche con il blocco al completamento,
finché la partita non è consegnata. Dopo la prima misura, con il blocco al completamento o con la
partita già ritirata, l'olio si cambia solo con **Correggi olio**.

**Segna ritirata** non controlla l'olio: una partita completata senza olio si segna ritirata lo
stesso. La prima misura si registra anche dopo il ritiro, con **Modifica litri** sulla card della
corsia **Ritirate**, e il registro SIAN riceve allora la sua riga T0A o T0B. Con **In deposito** la
botte riceve il carico.

:::caution
Una partita ritirata resta nella corsia **Ritirate** per due giorni dalla sua ultima modifica, poi
passa all'**Archivio**, dove le partite non hanno azioni. Registra l'olio finché la partita è sulla
bacheca: dall'archivio non si registra più, e la riga SIAN della molitura non nasce.
:::

### Completare con Avanza

**Avanza…** completa la partita che è in molitura da più tempo e avvia le partite in coda fino alla
capienza. Nella finestra **Avanza la molitura** scrivi l'olio e la destinazione della partita che si
completa, poi scegli **Avanza la coda**. Funziona solo con la rete. Le partite che il controllo del fascicolo
non lascia partire restano in coda e compaiono in **Partite non avviate**. Gli avvisi della partita
completata, come quello della resa, compaiono nel messaggio finale, preceduti dal numero della partita.

## Scegliere la destinazione

| Scelta | Cosa succede all'olio | Riga SIAN |
|---|---|---|
| **Restituzione immediata** | Il cliente porta via l'olio. Non entra in nessuna botte. | T0A, senza recipiente: tutto l'olio, molenda compresa. |
| **In deposito** | L'olio entra nella botte scelta, a nome del cliente, come **Carico da molitura**. | T0B, con la botte. |
| **Botte del frantoio** (solo partite del frantoio) | L'olio entra nella botte scelta, a nome del frantoio. | B3, oppure B0 e B2, secondo le regole del conto proprio. |

Il **Tablet** vede le botti con i litri liberi, ma non vede i proprietari dell'olio che contengono.

Per la partita del frantoio la botte è obbligatoria. Una botte riservata all'olio dei clienti dà
l'avviso **La botte … è riservata all'olio dei clienti**, ma non blocca. Vedi
[Acquisti e conto proprio](/manuale/funzioni/conto-proprio/acquisti/).

## Cambiare la destinazione dopo il completamento

Sulle card di **Pronte** il badge **T0A** o **T0B · S1** indica la destinazione.

1. Tocca il badge. Si apre **Destinazione dell'olio della partita n. N**, con la destinazione attuale.
2. Scegli la nuova destinazione e, per **In deposito**, la botte.
3. Scegli **Cambia destinazione**. Se il programma chiede di confermare un avviso, controllalo e scegli
   **Conferma e cambia**.

Il cambio vale solo per una partita ancora **Pronte**, senza consegna e senza correzioni dell'olio in
attesa. Da **Restituzione immediata** a **In deposito** l'olio entra nella botte; al contrario il carico
viene stornato con il motivo «Destinazione cambiata»; un cambio di botte storna e ricarica. Dopo il
salvataggio puoi tornare alla destinazione di prima con il pulsante **Annulla ultima azione** della barra in alto,
che dice **Riporta la destinazione della partita n. … a …**. Serve la rete.

## Modificare la quantità prima del blocco

Finché l'olio non è bloccato puoi modificarlo dalla coda:

1. Sulla card della partita apri il menu della card e scegli **Modifica litri**.
2. Correggi la quantità in **Olio della partita n. N** e scegli **Salva l'olio**.

Con **In deposito** la botte segue la nuova quantità: il programma registra la differenza come
**Correzione dell'olio**. Se la resa è fuori dalle rese previste compare **Olio della partita n. N
salvato, con avvisi**, con lo stesso testo del completamento. Dopo il salvataggio puoi tornare al
valore di prima con **Annulla ultima azione**, nella barra in alto (**Ripristina l'olio della partita n. N**), se nessuno ha cambiato l'olio nel frattempo e l'olio non si è bloccato. Con il blocco
**Al completamento della molitura** (il valore predefinito) la prima misura su una partita in **Pronte**
blocca subito l'olio: l'annullamento viene rifiutato e il valore si cambia solo con **Correggi
olio**.

Quando l'olio è bloccato il programma risponde **L'olio di questa molitura non si modifica più: usa la
correzione dell'olio.** A chi può correggere l'olio si apre direttamente la correzione, con il valore
appena scritto.

## Correggere l'olio dopo il blocco

Dopo il blocco l'olio cambia solo con la correzione formale: un valore nuovo, un motivo, lo storico e,
oltre una soglia, la conferma di un secondo utente.

1. Sulla card della partita, in **Pronte** o **Ritirate**, scegli **Correggi olio**. Si apre
   **Correzione dell'olio misurato** con **Olio registrato**, **Unità misurata** e **Densità della
   molitura**.
2. In **Unità del valore corretto** scegli **L** o **kg**.
3. Scrivi il valore in **Valore corretto**. Sotto compare il risultato: «Dopo la correzione: …,
   scostamento …». Se lo scostamento supera la soglia, compare anche **servirà la seconda conferma di
   un altro utente**.
4. Scrivi il **Motivo**, da 10 a 300 caratteri, senza dati personali.
5. Scegli **Chiedi la correzione**.

Se la seconda conferma non serve, la correzione si applica subito. Altrimenti la card mostra il badge
**In attesa di seconda conferma** e l'olio resta quello di prima finché un altro utente non decide.

<!-- screenshot: queue-correzione-olio | /queue | admin | Correzione dell'olio misurato con la richiesta in attesa e lo storico -->

![Correzione dell'olio misurato con la richiesta in attesa e lo storico](../../../../assets/screenshot/queue-correzione-olio.png)

### Confermare o respingere una correzione

1. Sulla card tocca il badge **In attesa di seconda conferma**.
2. Leggi la richiesta: valore prima e dopo, scostamento, chi l'ha chiesta, motivo.
3. Scegli **Conferma**, oppure **Respingi** e scrivi il **Motivo del rifiuto** (da 10 a 300 caratteri).

Conferma e respinge solo un utente diverso da chi ha chiesto la correzione, con il ruolo della regola.
Chi l'ha chiesta vede **La conferma spetta a un altro utente abilitato.** e può solo scegliere
**Annulla la richiesta**. Anche un amministratore può annullare la richiesta di un altro.

### Lo storico

In fondo alla finestra, **Storico delle correzioni** elenca tutte le correzioni della molitura:
data, olio prima e dopo, scostamento, scostamento **Cumulato** rispetto all'olio misurato al
completamento, stato (**In attesa**, **Applicata**, **Respinta**, **Annullata**), utenti e motivo. Le
correzioni non si cancellano: una correzione sbagliata si corregge con un'altra correzione.

## Effetti sui registri

| Fatto | Registro SIAN | Botti | Altro |
|---|---|---|---|
| Completamento con olio, **Restituzione immediata** | Bozza T0A | Nessun movimento | Idoneità «a freddo», sansa teorica |
| Completamento con olio, **In deposito** | Bozza T0B con la botte | **Carico da molitura** a nome del cliente | Idoneità «a freddo», sansa teorica |
| Completamento della partita del frantoio | Bozza B3 (o B0 e B2) | Carico nella botte del frantoio | |
| Completamento senza olio | Nessuna riga | Nessun movimento | |
| Olio registrato o modificato prima del blocco | La bozza segue l'olio | Carico mancante o **Correzione dell'olio** della differenza | |
| Correzione applicata | La bozza segue il valore corretto; dopo l'invio nasce una rettifica. La riga mostra l'**Olio misurato** e, oltre la tolleranza, il badge **misurato ≠ registrato** (vedi [Olio misurato e olio registrato](/manuale/funzioni/sian/registro/#olio-misurato-e-olio-registrato)) | **Correzione dell'olio** della differenza (solo T0B) | Riconciliazione aggiornata |
| Cambio di destinazione | La bozza diventa T0A o T0B | Carico stornato o caricato | |
| Molitura riaperta | Le righe della partita non ancora inviate si eliminano | Il carico T0B si storna («Molitura riaperta») | L'idoneità «a freddo» torna **Non valutata** |

Ogni riga nasce come bozza: chi ha il permesso della regola **Chi conferma** (per impostazione predefinita gli amministratori) la rivede e la conferma prima dell'invio. Vedi
[Registro SIAN](/manuale/funzioni/sian/registro/). La sansa e le acque prodotte dalla molitura sono in
[Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/).

## Regole e controlli

### Quantità, densità e resa

- Il SIAN usa i kg: i kg sono l'unità di legge, i litri servono al volume delle botti.
- Indichi una sola quantità per volta, in kg o in litri. I valori hanno due decimali,
  arrotondati al centesimo.
- La conversione usa la **Densità dell'olio** delle impostazioni: tra 0,8500 e 0,9500 kg/L, di
  norma 0,9160 kg/L (guida SIAN v6 §8.17). La densità resta sulla molitura: cambiarla vale solo per
  le registrazioni successive.
- La **Resa attesa** è la percentuale di olio sulle olive sotto la quale la card mostra **Resa sotto
  l'attesa (…)**. Vuota: nessun avviso. Densità e resa attesa le imposta un amministratore in
  [Impostazioni](/manuale/amministrazione/impostazioni/).
- Ogni volta che registri l'olio, con **Completa…**, **Avanza…** o **Modifica litri**, il programma
  controlla la resa (kg di olio su kg di olive × 100) con la **Resa minima prevista** e la **Resa
  massima prevista** delle [Impostazioni](/manuale/amministrazione/impostazioni/#molitura-e-tempi-attesi):
  all'inizio 8,00 % e 30,00 %. Fuori da queste rese l'olio si salva lo stesso, con un avviso:
  **Resa …, sotto la minima prevista (…): controlla l'olio registrato.** oppure **Resa …, sopra la
  massima prevista (…): controlla l'olio registrato.** Il titolo è **Partita n. N completata, con
  avvisi** dopo **Completa…** e **Olio della partita n. N salvato, con avvisi** dopo **Modifica litri**;
  con **Avanza…** il testo è nel messaggio finale, preceduto dal numero della partita. Se con
  **Avanza…** alcune partite non partono, il riepilogo resta aperto con **Partite non avviate** e
  il testo della resa è nel riquadro **Avvisi**, con il numero e il proprietario della partita.
  Serve a trovare gli errori di battitura, per esempio litri scritti al posto dei kg.
- Le due rese le cambia un amministratore. La minima non può superare la massima. Un campo vuoto
  toglie quel limite: con tutti e due vuoti il programma non controlla la resa.
- Il programma rifiuta l'olio solo oltre 999 litri per kg di olive (per esempio grammi scritti al
  posto dei kg). Controlla la resa che compare sotto il campo prima di salvare. Un valore sbagliato
  si cambia con **Modifica litri** finché l'olio non è bloccato, poi con **Correggi olio**.

### Quando l'olio si blocca

La regola **Blocco della modifica libera** (Regole amministrative, scheda **Conformità**) decide da
quando l'olio si cambia solo con la correzione formale:

- **Al completamento della molitura** (predefinito): appena la molitura è completata con l'olio. È il
  valore proposto, da confermare con il titolare.
- **Alla consegna**: l'olio si modifica dalla coda fino alla consegna.

In ogni caso l'olio è bloccato quando:

- la partita è ritirata e l'olio è registrato: una partita ritirata senza olio riceve ancora la
  prima misura;
- la partita ha una consegna registrata;
- c'è una correzione in attesa della seconda conferma.

Con l'olio bloccato non si riapre la molitura (**Riapri molitura**) e non si annulla il
completamento.

### Controlli della correzione

| Il programma rifiuta | Messaggio |
|---|---|
| La partita non è completata né ritirata, o la molitura non ha olio | **Si corregge solo l'olio di una molitura completata, con l'olio registrato.** |
| Motivo più corto di 10 o più lungo di 300 caratteri | **Indica il motivo (almeno 10 caratteri).** |
| Valore uguale a quello registrato | **Il valore è uguale a quello registrato.** |
| Valore zero o negativo | **Indica un valore maggiore di zero.** |
| Un'altra correzione è già in attesa | **C'è una correzione dell'olio in attesa della seconda conferma.** |
| Con **In deposito**, l'olio è già uscito dalla botte e la botte andrebbe sotto zero | **La correzione renderebbe negativa la giacenza della botte.** |
| Alla conferma, l'olio è cambiato dopo la richiesta | **L'olio è cambiato dopo la richiesta: annullala e chiedine una nuova.** |
| Conferma o rifiuto da parte di chi ha chiesto | **La seconda conferma spetta a un altro utente.** |

La conversione della correzione usa la densità della molitura, non quella attuale delle impostazioni.

### Seconda conferma

La seconda conferma (quattro occhi) serve quando vale una di queste condizioni:

- lo scostamento della correzione supera la soglia **Seconda conferma oltre lo scostamento**: il
  valore predefinito è 2 %; vuoto = mai; 0 = sempre;
- lo scostamento rispetto all'olio misurato al completamento (**Cumulato**) supera la stessa soglia:
  più correzioni piccole non sommano una correzione grande senza un secondo utente;
- la correzione porta il totale del produttore sopra o sotto la soglia del fascicolo aziendale, per
  un produttore senza fascicolo. In questo caso la finestra lo dice: **La correzione attraversa la
  soglia del fascicolo: serve la seconda conferma di un altro utente.** Vedi
  [Autoconsumo](/manuale/funzioni/sian/autoconsumo/).

Una correzione in attesa non conta nei totali di autoconsumo: conta l'olio applicato.

### Consegna già registrata

Se la partita ha già una consegna, la correzione cambia l'olio della molitura ma non ricalcola la
consegna: molenda e olio restituito restano quelli registrati.

:::caution
La finestra della correzione non avvisa che la consegna non è stata ricalcolata. Se molenda e olio
restituito vanno rifatti sul valore corretto, annulla la consegna e registrala di nuovo: la nuova
consegna legge l'olio corretto. Vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/).
:::

### Destinazione

- **In deposito** senza botte: **Scegli la botte in cui va l'olio.**
- Botte ritirata: **La botte è ritirata e non riceve olio.**
- Botte senza spazio: **La botte non ha posto: liberi …**.
- Botte con olio di altri proprietari e regola **Blocca**: **La botte contiene olio di altri
  proprietari e le regole non lo ammettono.** Con la regola **Avvisa** il completamento passa con
  l'avviso.
- Botte con olio di provenienza diversa (BIO, DOP/IGP) e regola **Chiedi conferma**: il completamento
  viene rifiutato, perché l'olio perderebbe la qualifica. Prima di completare la finestra avvisa:
  **La botte … contiene olio di provenienza diversa**. Scegli un'altra botte, oppure completa con
  **Restituzione immediata** e cambia poi la destinazione dal badge, dove puoi confermare il carico.

Le regole sulle botti sono descritte in [Botti](/manuale/funzioni/molitura/botti/#regole-e-controlli).

### Regole amministrative della correzione

Nella scheda **Conformità** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/),
riquadro **Correzione dell'olio**, gli amministratori impostano:

| Campo | Valori | Predefinito |
|---|---|---|
| **Chi corregge** | **Amministratori**, **Ufficio** | **Amministratori** |
| **Seconda conferma oltre lo scostamento** | una percentuale; vuoto = mai; 0 = sempre | 2 % |
| **Blocco della modifica libera** | **Alla consegna**, **Al completamento della molitura** | **Al completamento della molitura** |

## Problemi frequenti

**«L'olio di questa molitura non si modifica più: usa la correzione dell'olio.»**
L'olio è bloccato (vedi [Quando l'olio si blocca](#quando-lolio-si-blocca)). Usa **Correggi olio**. Il
**Tablet** non corregge l'olio: chiedi all'ufficio o a un amministratore.

**«La molitura ha già olio registrato: completala invece di rimetterla in coda.»**
Una partita in molitura con l'olio registrato non torna in coda. Completala; se l'olio è sbagliato,
correggilo dopo.

**Il completamento con In deposito viene rifiutato.**
La botte è piena, ritirata, contiene olio di provenienza diversa o di un altro proprietario con la
regola **Blocca**. L'errore compare sotto il campo **Botte**. Scegli un'altra botte, oppure completa
con **Restituzione immediata** e cambia la destinazione dal badge.

**La correzione resta «In attesa di seconda conferma».**
Lo scostamento supera la soglia, oppure la correzione attraversa la soglia del fascicolo. Deve
confermarla un altro utente abilitato. Chi l'ha chiesta può solo annullarla.

**«La correzione renderebbe negativa la giacenza della botte.»**
Parte dell'olio è già uscita dalla botte (molenda, ritiro) e una correzione al ribasso porterebbe la
giacenza del cliente sotto zero. Controlla i movimenti della botte in [Botti](/manuale/funzioni/molitura/botti/):
se un ritiro è sbagliato, va stornato prima.

**«La destinazione non si può più cambiare: la partita non è pronta, è già consegnata o ha una correzione dell'olio in attesa.»**
Il cambio vale solo per le partite in **Pronte**, senza consegna. Con una correzione in attesa, falla
prima confermare o annullare.

**Il registro SIAN non ha la riga della molitura.**
La molitura è stata completata senza olio. Registra l'olio con **Modifica litri**, anche se la partita
è già nella corsia **Ritirate**: la bozza nasce in quel momento (vedi
[Completare senza olio](#completare-senza-olio)).

**«Resa …, sotto la minima prevista (…): controlla l'olio registrato.»**
La resa della partita è fuori dalle rese previste delle Impostazioni (all'inizio 8,00 % e 30,00 %).
Controlla l'olio scritto: se è sbagliato, correggilo con **Modifica litri** o, se l'olio è già
bloccato, con **Correggi olio**. Se è giusto, non serve fare niente. Vale lo stesso per **Resa …,
sopra la massima prevista (…): controlla l'olio registrato.**

## Vedi anche

- [Coda](/manuale/funzioni/conferimento/coda/): stati della partita e spostamenti.
- [Botti](/manuale/funzioni/molitura/botti/): giacenze e movimenti dell'olio in deposito.
- [Qualità](/manuale/funzioni/molitura/qualita/): temperature e menzioni «a freddo».
- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/): la consegna dell'olio.
- [Registro SIAN](/manuale/funzioni/sian/registro/): revisione e conferma delle bozze.
- [Autoconsumo](/manuale/funzioni/sian/autoconsumo/): soglia del fascicolo e previsione.

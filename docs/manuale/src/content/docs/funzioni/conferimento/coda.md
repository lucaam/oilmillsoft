---
title: Coda
description: Formare le partite, seguirle nella bacheca dalla coda al ritiro, avviare e completare la molitura, togliere una partita dalla coda e avvisare il cliente.
sidebar:
  order: 3
---
<!-- uc: UC-MOL-01, UC-MOL-02 -->


La coda raccoglie le [partite](/manuale/riferimento/glossario/) da molire e le segue fino al
ritiro dell'olio. Una partita è l'insieme delle pesate di **un solo cliente** che si moliscono
insieme. La pagina la usano il personale d'ufficio e il **Tablet** in sala, che la trova come
pagina iniziale. Dal menu, in **Lavorazione**, apri **Coda**.

<!-- screenshot: queue-bacheca | /queue | tablet | Bacheca della coda con le corsie In coda, In molitura, Pronte e Ritirate -->

![Bacheca della coda con le corsie In coda, In molitura, Pronte e Ritirate](../../../../assets/screenshot/queue-bacheca.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Coda** e l'**Archivio** | sì | sì | sì | sì | — | — |
| Formare una partita (**Aggiungi partita**) e scegliere la partita da **Accoda** | sì | sì | sì | sì | — | — |
| Avviare, completare, segnare il ritiro, rimettere in coda, riaprire | sì | sì | sì | sì | — | — |
| Far avanzare la coda (**Avanza…**) | sì | sì | sì | sì | — | — |
| Registrare l'olio e la sua destinazione al completamento | sì | sì | sì | sì | — | — |
| **Modifica litri** (prima che l'olio si blocchi) | sì | sì | sì | sì | — | — |
| **Togli dalla coda** | sì | sì | sì | sì | — | — |
| Scegliere la linea all'avvio o in **Avanza…**, con più linee attive | sì | sì | sì | sì | — | — |
| Vedere le **Pesate della partita (N)** | sì | sì | sì | — | — | — |
| Avvisare il cliente via email o SMS, anche **Avvisa i pronti** | sì | sì | sì | — | — | — |
| Addebiti, consegna e incassi dalla card | sì | sì | sì | — | — | — |
| Correggere l'olio bloccato | sì | sì | se le [Regole amministrative](/manuale/amministrazione/regole-amministrative/) lo permettono | — | — | — |

Il **Mulettista** mette in coda le proprie pesate dalla pagina
[Pesate](/manuale/funzioni/conferimento/pesate/#mettere-una-pesata-in-coda), ma non apre la coda.

## La bacheca

La scheda **Bacheca** mostra le partite in quattro corsie, una per stato, ognuna con il
conteggio. Su uno schermo stretto, come un tablet in verticale, vedi una corsia alla volta:
la scegli con i pulsanti delle corsie, che riportano lo stesso conteggio.

| Corsia | Partite | Cosa mostra la card | Azione principale |
|---|---|---|---|
| **In coda** | in attesa di molitura | kg di olive, **avvio stimato** con l'ora, scadenza | **Avvia molitura** |
| **In molitura** | in lavorazione | kg, la linea se è indicata (**linea …**), minuti trascorsi (**da N min**), **fine stimata** con l'ora oppure **fine a momenti** | **Completa…** |
| **Pronte** | molite, olio da ritirare: restano qui finché non le segni ritirate | kg, la linea se è indicata, **pronta dalle** con l'ora, olio e resa, destinazione dell'olio | **Segna ritirata** |
| **Ritirate** | ritirate negli ultimi due giorni | righe compatte con **ritirata alle** e l'ora; la corsia si apre con **Mostra** | — |

Ogni card ha il numero della partita (**#12**), il numero e il nome del cliente e una sola azione
principale, quella della corsia. Gli altri passaggi di stato, **Modifica litri**, **Togli dalla
coda** e **Pesate della partita (N)** sono nel menu della card. Le azioni sul cliente hanno
pulsanti propri, separati dal menu, e le vede il personale d'ufficio: **Addebiti**, **Consegna**,
**Registra incasso**, gli avvisi via email e SMS e, sulle partite molite, **Correggi olio**. Le card
mostrano anche:

- la scadenza della molitura: **Scaduta**, **Scade oggi**, **Scade domani** o **Scade il**
  seguito dalla data;
- **BIO** e **DOP**/**IGP** con la denominazione: olive da molire separate;
- **Conto proprio** per le partite del frantoio, senza cliente (vedi
  [Acquisti](/manuale/funzioni/conto-proprio/acquisti/));
- lo stato delle operazioni fatte senza rete: **In attesa di invio**, **Da risolvere**, **Non
  applicata**.

Con il cliente il personale d'ufficio vede gli avvisi che contano adesso, sul credito e sul
fascicolo aziendale. Gli avvisi solo informativi, come **Profilo da completare**, stanno in
un'icona: toccala o passaci sopra per leggerli.

Nella pagina compaiono anche:

- **Capienza N/M**: le partite in molitura sul massimo delle **Moliture contemporanee**
  impostate. Lo stesso N/M compare sulla corsia **In molitura**;
- **Prossimo avvio ~** con l'ora, se ci sono partite in coda; **Previsioni non disponibili** se i
  tempi non si calcolano. L'ora è il primo avvio stimato tra le partite **In coda**: le partite già
  in molitura non contano. L'avvio stimato di ogni partita è sulla sua card;
- **In tempo reale**, oppure **Aggiornamento ogni 30 s** se il collegamento in tempo reale non è
  attivo, oppure **Aggiornamenti sospesi** senza rete o con il server non raggiungibile;
  **Aggiornato alle** con l'ora.

Con la capienza piena la corsia **In coda** mostra una volta sola **Capienza piena N/M** con **Le
partite in coda possono partire quando finisce una molitura.**, e **Avvia molitura** è disattivato
su tutte le card.

Per la bacheca ci sono il filtro **Scadute**, il filtro **In attesa di invio**, la ricerca **Cerca n.,
codice o nome…** (numero della partita, numero o nome del cliente) e **Azzera filtri**.

La scheda **Archivio** elenca solo le partite ritirate da più di due giorni, contati dalla loro
ultima modifica: le partite pronte restano sulla bacheca finché non le segni ritirate. Le colonne
sono numero, **Cliente**, **Olive**, **Olio** e **Ultimo aggiornamento**, con la ricerca **Cerca
n., codice o nome**. Quante partite mostra lo decidono le
[Impostazioni](/manuale/amministrazione/impostazioni/) (**Archivio: criterio**, ultimi N giorni o
ultime N partite). L'archivio è in sola lettura: le sue righe non hanno azioni.

## La partita e il suo numero

- Una partita raccoglie le pesate di **un solo cliente**, e solo pesate della stessa provenienza:
  il biologico non si mescola con il convenzionale, il DOP o IGP non si mescola con altro olio.
- Il numero si assegna alla creazione ed è progressivo nella campagna SIAN (1° luglio – 30
  giugno): a ogni campagna la numerazione riparte da 1. Un numero non si riusa.
- Una partita rimessa in coda dalla molitura tiene il suo numero e va in fondo alla coda.
- Finché è in coda, una partita può ricevere altre pesate del cliente: tiene il suo numero e il
  suo posto (vedi [Aggiungere un carico arrivato dopo](#aggiungere-un-carico-arrivato-dopo)).
- I kg di olive della partita sono la somma dei netti delle sue pesate.

## Formare una partita

### Dai suggerimenti

È il modo normale: unisce le pesate validate del cliente che non sono ancora in una partita.

1. Premi **Aggiungi partita (N)**: N è il numero di suggerimenti.
2. Nella scheda **Suggerimenti (N)** trovi, dal più vecchio, un suggerimento per cliente: numero e
   nome, quante pesate, i kg, la scadenza, le etichette **BIO** o **DOP**/**IGP**. Un cliente con
   pesate di provenienza diversa ha un suggerimento per gruppo.
3. Premi **Accoda** sul suggerimento.
4. Se il cliente ha in coda una partita che può ricevere tutte le pesate del suggerimento, si apre
   **In quale partita vanno le pesate di …?**, con il numero del cliente. In **Partita** scegli:
   - **Aggiungi alla partita n. N**: le pesate entrano nella partita del cliente già in coda. Sotto
     ogni partita la finestra dice **In coda · pesate dello stesso giorno** oppure **In coda ·
     pesate di un altro giorno**;
   - **Crea una partita nuova**: **Una partita a sé, molita separatamente.**
5. Conferma con il pulsante della finestra, che ripete la scelta: **Aggiungi alla partita n. N**
   oppure **Crea una partita nuova**.

Le pesate del suggerimento vanno in una partita sola. Se entrano in una partita che c'era già,
compare **Pesata aggiunta alla partita n. N**, oppure **N pesate aggiunte alla partita n. N**: la
partita tiene numero e posto. Altrimenti nasce una partita nuova in fondo alla corsia **In coda**.

La finestra non si apre, e nasce subito una partita nuova, se il cliente non ha in coda una
partita che può ricevere le pesate (le condizioni sono in [Regole e controlli](#regole-e-controlli))
o se l'impostazione è **Sempre in una partita nuova**. Quando si apre:

- con **Nella partita dello stesso giorno, da sole** è già scelta la prima partita con pesate dello
  stesso giorno di ognuna delle pesate del suggerimento;
- con **Chiedi all'operatore (l'accodamento automatico crea una partita nuova)**, o se nessuna
  partita ha pesate dello stesso giorno, niente è già scelto: la finestra dice **Scegli dove
  accodare le pesate.** e il pulsante di conferma resta disattivato finché non scegli.

**Annulla**, nella finestra, la chiude senza accodare le pesate.

I suggerimenti mostrati sono al massimo 20. Se le pesate sono già finite in una partita, per
esempio da un altro tablet, compare **Le pesate sono già nella partita n. N.**

### A mano, per olive pesate altrove

1. Premi **Aggiungi partita** e apri **Inserimento manuale**.
2. Scegli il **Cliente** e scrivi i **Kg olive** (più di zero, fino a due decimali).
3. Premi **Aggiungi alla coda**.

La partita nasce senza pesate: i kg sono quelli scritti.

### Altri modi

- dalla pagina **Pesate**, con **Inserisci in coda** (vedi
  [Pesate](/manuale/funzioni/conferimento/pesate/#mettere-una-pesata-in-coda));
- alla validazione, se nelle [Impostazioni](/manuale/amministrazione/impostazioni/) è attiva
  **Accoda automaticamente le pesate validate**;
- all'arrivo di un cliente prenotato, con **Registra arrivo**: vedi
  [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/#registrare-larrivo).

Con **Accoda** e con **Inserisci in coda**, se il cliente ha già una partita in coda che può
ricevere le pesate, scegli tu la partita. Con l'accodamento automatico decide l'impostazione
**Pesate successive dello stesso cliente** delle
[Impostazioni](/manuale/amministrazione/impostazioni/#coda-archivio-e-storico).

### Aggiungere un carico arrivato dopo

Un carico arrivato dopo, dello stesso giorno o di un altro, entra nella partita del cliente
finché la partita è in coda. Dalla coda lo aggiungi con **Accoda** sul suggerimento del cliente,
scegliendo **Aggiungi alla partita n. N** (vedi [Dai suggerimenti](#dai-suggerimenti)). Dalla
pagina [Pesate](/manuale/funzioni/conferimento/pesate/#mettere-una-pesata-in-coda):

1. Valida la nuova pesata.
2. Sulla sua riga premi **Inserisci in coda**.
3. In **In quale partita va la pesata N?** scegli **Aggiungi alla partita n. N** sulla partita del
   cliente. Sotto la partita la finestra dice **In coda · pesate dello stesso giorno** oppure **In
   coda · pesate di un altro giorno**.
4. Conferma con **Aggiungi alla partita n. N**.

Compare **Pesata aggiunta alla partita n. N**. La partita tiene il suo numero e il suo posto, e i kg
di olive crescono. Per tenere il carico separato scegli invece **Crea una partita nuova**.

Con l'impostazione **Sempre in una partita nuova** la scelta non c'è: ogni carico fa una partita
nuova. Per molirli insieme, finché le partite sono in coda, toglile dalla coda (vedi
[Togliere una partita dalla coda](#togliere-una-partita-dalla-coda)), poi premi **Aggiungi partita
(N)** e **Accoda** sul suggerimento del cliente: le pesate formano una partita sola, con un nuovo
numero, in fondo alla coda.

Una partita inserita a mano, senza pesate, non riceve pesate: il nuovo carico fa una partita a sé.

## Gli stati della partita

```
In coda ──Avvia molitura──▶ In molitura ──Completa…──▶ Pronte ──Segna ritirata──▶ Ritirate
   ▲                            │    ▲                    │   ▲                     │
   └──────Rimetti in coda───────┘    └──Riapri molitura───┘   └────Annulla ritiro───┘
```

| Da | A | Pulsante | Quando si può |
|---|---|---|---|
| **In coda** | **In molitura** | **Avvia molitura** | se c'è capienza |
| **In molitura** | **Pronte** | **Completa…** | sempre, con o senza olio |
| **In molitura** | **In coda** | **Rimetti in coda** (menu della card) | se non è registrato olio e gli addebiti non sono chiusi |
| **Pronte** | **Ritirate** | **Segna ritirata** | sempre per il personale d'ufficio, con un avviso se c'è un saldo aperto; per il **Tablet** anche, salvo che la regola **Ritiro con saldo aperto** sia **Blocca il tablet** |
| **Pronte** | **In molitura** | **Riapri molitura** (menu della card) | se l'olio non è bloccato |
| **Ritirate** | **Pronte** | **Annulla ritiro** (menu della card) | se non c'è una consegna registrata e nessun incasso sul credito provvisorio |

Il programma mostra solo i pulsanti che il server permette in quel momento. Le partite segnate
**Da confermare** (stati **Registrato** e **Accettato**, che il programma oggi non crea più) si
portano in coda con **Metti in coda**.

## Avviare la molitura

1. Sulla card in **In coda** premi **Avvia molitura**.
2. Se il frantoio ha più linee attive, compare **Su quale linea va la partita n. N?**. In **Linea**
   scegli la linea su cui va la partita, oppure l'ultima opzione: **Quella della prenotazione**,
   già scelta, per una partita prenotata; **Non indicata**, senza linea, per le altre.
3. Premi **Avvia molitura**. Finché non scegli, il pulsante resta disattivato.
4. Se il cliente deve avere il fascicolo aziendale e non risulta, il programma avvisa, chiede un
   motivo o blocca, secondo le regole del frantoio: vedi
   [Autoconsumo](/manuale/funzioni/sian/autoconsumo/).

La partita passa in **In molitura** e l'ora di avvio è quella del momento. La card mostra la linea
indicata, per esempio **linea L2**. **Annulla**, nella finestra della linea, lascia la partita in
coda.

Se la linea della prenotazione è stata disattivata dopo la prenotazione, la finestra tratta la
partita come una senza prenotazione: **Quella della prenotazione** non c'è, resta **Non indicata**,
nessuna opzione è già scelta e sotto **Linea** compare "La linea della prenotazione non è più
attiva: scegli la linea.". Con **Non indicata** la molitura parte senza linea.

<!-- screenshot: queue-scelta-linea | /queue | office | La finestra Su quale linea va la partita, all'avvio della molitura -->

![La finestra Su quale linea va la partita, all'avvio della molitura](../../../../assets/screenshot/queue-scelta-linea.png)

La linea serve alle menzioni «a freddo» e alle stime di sansa e acque di vegetazione: vedi
[Qualità](/manuale/funzioni/molitura/qualita/#linee-di-lavorazione). Con una sola linea attiva la
finestra non si apre e la molitura registra quella linea, che resta sua anche se dopo si attiva una
seconda linea. Per la linea con **Avanza…** vedi
[Far avanzare la coda](#far-avanzare-la-coda). Una molitura partita senza linea prende la linea
dalla prima lettura di temperatura che il personale d'ufficio registra a mano: vedi
[Registrare una lettura a mano](/manuale/funzioni/molitura/qualita/#registrare-una-lettura-a-mano).

Con la capienza piena **Avvia molitura** è disattivato e la corsia **In coda** mostra **Capienza
piena N/M**: completa prima una molitura in corso.

## Completare la molitura

1. Sulla card in **In molitura** premi **Completa…**. Si apre **Completa la partita n. N**.
2. Scrivi l'olio prodotto in **Litri di olio** oppure, scegliendo **kg**, in **Kg di olio**.
3. In **Destinazione dell'olio** scegli **Restituzione immediata** oppure **In deposito** con la
   **Botte**. Se non scegli, vale la destinazione predefinita che il campo indica.
4. Premi **Completa e salva**. Se l'olio non è ancora misurato, premi **Completa senza olio** e
   registralo dopo con **Modifica litri**.

La partita passa in **Pronte**. Se c'è qualcosa da controllare, per esempio una resa fuori dalle
rese previste, compare **Partita n. N completata, con avvisi** con il motivo. Unità dell'olio, resa,
densità, botti e correzioni sono spiegate in [Molitura](/manuale/funzioni/molitura/molitura/). Se
la destinazione non va bene (botte piena, olio di provenienza diversa), il rifiuto compare sul campo
e la partita resta in molitura.

## Segnare il ritiro

1. Sulla card in **Pronte** premi **Segna ritirata**.
2. Se il cliente ha un saldo da pagare, il personale d'ufficio vede **Ritiro della partita N con
   saldo aperto** con gli importi: premi **Ritira comunque** per proseguire. Sul **Tablet**
   compare dopo il ritiro **Partita N: saldo da regolare in ufficio.**, senza importi.

Un saldo aperto non blocca il ritiro, salvo che le regole del frantoio blocchino il ritiro dal
tablet: vedi [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/).
**Segna ritirata** non controlla nemmeno che l'olio sia registrato. Una partita ritirata senza olio
riceve ancora la prima misura con **Modifica litri**, finché è nella corsia **Ritirate** (vedi
[Completare senza olio](/manuale/funzioni/molitura/molitura/#completare-senza-olio)).
Consegna dell'olio, molenda e incassi si registrano dalla card con i pulsanti dell'ufficio: vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/).

## Far avanzare la coda

**Avanza…** fa due cose in un colpo: completa la molitura in corso da più tempo e avvia le partite
in coda, nell'ordine, fino alla capienza. Serve solo con la rete.

1. Premi **Avanza…**. Si apre **Avanza la molitura** con l'anteprima, per esempio **Completa #11
   (C0004) e avvia #12 (C0003).**
2. Se una partita si completa, puoi scrivere l'olio e la destinazione, come in **Completa…**.
3. Se compare **Linea**, scegli una linea oppure **Non indicata: nessuna linea registrata**. Finché
   non scegli, **Avanza la coda** resta disattivato. Quando compare e su quale linea vanno le
   partite è spiegato in [La linea delle partite avviate](#la-linea-delle-partite-avviate).
4. Premi **Avanza la coda**. Il riepilogo dice quali partite sono state completate e avviate.

Se intanto un altro dispositivo ha già fatto avanzare la coda, il programma non completa una
partita diversa da quella dell'anteprima: ricarica la pagina e riprova. Le partite che il
controllo del fascicolo non lascia partire restano in coda e il riepilogo le elenca in **Partite
non avviate**, con il motivo. Gli avvisi della partita completata, per esempio una resa fuori
dalle rese previste, sono nel riepilogo con il numero della partita (vedi
[Quantità, densità e resa](/manuale/funzioni/molitura/molitura/#quantità-densità-e-resa)). Se su
questo dispositivo ci sono operazioni non ancora inviate, l'anteprima lo segnala: mostra lo stato
del server.

### La linea delle partite avviate

Con una sola linea attiva **Avanza…** non chiede la linea e vale quella. Con più linee attive il
programma assegna le linee così:

- la molitura che si completa senza una linea prende la linea scelta, e la libera;
- una partita prenotata va sulla linea della fascia oraria della sua prenotazione, anche se la molitura
  completata libera un'altra linea. Se nel frattempo quella linea è stata disattivata, la partita
  va come una senza prenotazione;
- la linea liberata dalla molitura completata va alla prima partita avviata senza prenotazione, se
  nessuna partita prenotata avviata prima di lei è andata su quella linea;
- le altre partite senza prenotazione vanno sulla linea scelta.

Con **Non indicata: nessuna linea registrata** restano senza linea la molitura che si completa
senza una linea e le partite senza prenotazione che non prendono la linea liberata, finché la prima
lettura di temperatura a mano non dà loro una linea. Le partite prenotate vanno comunque sulla linea
della prenotazione, se è ancora attiva.

**Linea** non compare in due casi. Qui una partita prenotata su una linea disattivata conta come
senza prenotazione.

- Non si completa nessuna molitura e tutte le partite da avviare vanno sulla linea della loro
  prenotazione.
- La molitura che si completa ha una linea e parte al massimo una partita, senza prenotazione: prende
  la linea liberata.

Negli altri casi **Linea** compare: per esempio quando la molitura che si completa non ha una linea,
quando insieme alla linea liberata parte anche una partita prenotata, e quando la capienza non è
disponibile e l'anteprima non sa quali partite partiranno.

Sopra le scelte leggi:

- se la molitura che si completa ha una linea, "Le partite prenotate restano sulla linea della
  prenotazione, se è attiva; la linea liberata, …, va alla prima delle altre se è ancora libera, le
  successive su quella scelta.";
- se la molitura che si completa non ha una linea e tutte le partite da avviare vanno sulla linea
  della loro prenotazione, "La linea va alla molitura completata.".

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 66): la partita prenotata resta sulla linea della prenotazione, la linea liberata va alla prima avviata senza prenotazione (b6798dd8; services/queue.py:442-450, pages/queue/AdvanceDialog.jsx:56-63). -->

Se nel frattempo la linea scelta è stata disattivata, sotto **Linea** compare "La linea scelta non
esiste o non è più attiva: scegline un'altra." e quella linea resta nell'elenco, ma non si può più
scegliere.

## Rimettere in coda, riaprire, annullare il ritiro

- **Rimetti in coda** (da **In molitura**): la partita torna in fondo alla coda con lo stesso
  numero. Non si può se è già registrato dell'olio (va completata) o se gli addebiti della
  partita sono chiusi.
- **Riapri molitura** (da **Pronte**): la molitura riprende e l'olio registrato resta. Non si può
  quando l'olio è bloccato: vedi [Regole e controlli](#regole-e-controlli).
- **Annulla ritiro** (da **Ritirate**): la partita torna **Pronte** e il credito provvisorio del
  ritiro si annulla. Non si può se è registrata la consegna (si annulla dalla consegna stessa) o se
  sul credito ci sono già incassi: la card dice "La partita ha incassi imputati: l'ufficio toglie
  prima le imputazioni.". L'ufficio le toglie dalla scheda **Contabilità** del cliente (vedi
  [Togliere un'imputazione](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#togliere-unimputazione)),
  poi annulla il ritiro.

## Togliere una partita dalla coda

1. Sulla card in **In coda** apri il menu della card e scegli **Togli dalla coda**. Si apre
   **Togliere la partita n. N dalla coda?**, che dice cosa succede alle pesate: **Le sue N pesate
   tornano da accodare.**, **La sua pesata torna da accodare.** oppure **La partita non ha pesate:
   nessuna torna da accodare.** Quando la coda viene dalla copia salvata sul dispositivo dice
   **Le eventuali pesate tornano da accodare.**
2. Premi **Togli dalla coda**.

La partita sparisce dalla coda e le sue pesate tornano tra i suggerimenti. Se la partita veniva da
una prenotazione, la prenotazione torna **Arrivata**. Serve la rete.

Il programma non toglie la partita dalla coda quando:

- la partita è già in molitura o oltre: rimettila prima in coda;
- la partita ha olio registrato;
- la partita ha addebiti registrati, o addebiti chiusi;
- il cliente ha già ricevuto avvisi per questa partita;
- la partita ha righe già inviate al [registro SIAN](/manuale/funzioni/sian/registro/).

## Le pesate della partita

Il personale d'ufficio apre nel menu della card la voce **Pesate della partita (N)**. La finestra
**Pesate della partita n. N** elenca **Data e ora**, **Netto** e **Stato** (**Validata** o **Da
validare**) di ogni pesata. Serve la rete. Le pesate si correggono dalla pagina
[Pesate](/manuale/funzioni/conferimento/pesate/).

## Avvisare il cliente

Sulle card **Pronte** e **Ritirate** il personale d'ufficio ha **Avvisa il cliente via email** e
**Avvisa il cliente via SMS**: il messaggio «olio pronto per il ritiro» parte dopo la conferma.
**Avvisa i pronti**, nella bacheca, avvisa in una volta tutte le partite completate che non
hanno ancora un avviso inviato o in invio. Il programma salta, con il motivo, i clienti senza
consenso o senza recapito e i canali spenti. I messaggi partono solo quando qualcuno preme il
pulsante, mai da soli. Sulla card il distintivo dice canale ed esito dell'ultimo avviso; se
l'avviso non è partito o è stato saltato, una riga accanto dice il motivo, per esempio "Il cliente
non ha dato il consenso per questo canale". Testi, consensi ed esiti sono in
[Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/).

## L'ordine della coda e i tempi stimati

- L'ordine della corsia **In coda** è quello di arrivo in coda. Una partita rimessa in coda va in
  fondo. L'annullamento di un passaggio di stato la riporta al posto che aveva.
- Con la prenotazione online e la regola **Priorità in coda** su **Ordine delle fasce orarie**, la
  partita di un cliente prenotato prende il posto della prima partita in coda arrivata dopo l'inizio
  della sua fascia oraria o con una fascia successiva: quella e le seguenti scalano di un posto. Annullando
  l'accodamento, le partite spostate tornano al loro posto. Vedi
  [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/).
- Avvio stimato e fine stimata si calcolano dalla durata di una molitura e dalle **Moliture
  contemporanee** delle [Impostazioni](/manuale/amministrazione/impostazioni/): ogni partita in
  coda prende il primo posto che si libera tra le moliture contemporanee e lo tiene per una
  durata. La durata è la media delle ultime 20 moliture concluse, quando ce ne sono almeno 3;
  prima vale la **Durata di una molitura** delle impostazioni.
- La fine stimata di una partita in molitura è la sua ora di avvio più la stessa durata, mai prima
  di adesso: se la durata è già passata, la card dice **fine a momenti**.
- Sono stime: una molitura più lunga o più corta sposta tutte le successive.

Gli stessi tempi compaiono sulla TV e sulla pagina del QR: vedi
[Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/).

## Annullare l'ultima operazione

Il pulsante **Annulla ultima azione** della barra in alto (sul telefono **Annulla**) annulla
l'ultima operazione accettata dal server (vedi
[Muoversi nel programma](/manuale/per-iniziare/interfaccia/#annullare-lultima-azione)). Sulla coda:

| Operazione | Cosa fa il pulsante |
|---|---|
| Partita accodata (suggerimento o inserimento manuale) | **Annulla l'inserimento della partita n. N**: la toglie, finché è in coda |
| Pesate di un suggerimento entrate in una partita già in coda | **Togli dalla partita n. N**: toglie dalla partita solo quelle pesate, finché la partita è in coda e ha altre pesate; la partita resta |
| Passaggio di stato | **Riporta la partita n. N a «stato»**, finché la partita è ancora nello stato in cui l'hai lasciata |
| Partita tolta dalla coda | **Rimetti in coda la partita n. N**: torna con il suo numero, se è ancora libero, e le pesate ancora libere |
| **Modifica litri** | **Ripristina l'olio della partita n. N**, se nessuno l'ha cambiato nel frattempo e l'olio non si è bloccato |

Gli inserimenti, le pesate aggiunte, i passaggi di stato e le partite tolte dalla coda si annullano anche dopo,
dal [Registro attività](/manuale/funzioni/controllo/registro-attivita/#annullare-un-evento-della-coda).

Un completamento con l'olio registrato non si annulla quando l'olio si blocca al completamento:
l'olio si cambia solo con la correzione. Per lo stesso motivo, con la regola predefinita
l'annullamento di **Modifica litri** è sempre rifiutato perché l'olio è bloccato: la prima misura
su una partita **Pronte** blocca l'olio appena salvata. Per tornare al valore di prima usa la
correzione dell'olio. Se nel frattempo qualcuno ha cambiato la partita,
l'annullamento viene scartato con un messaggio.

## Senza rete

Senza rete si possono accodare partite, cambiare stato alle partite (avviare, completare anche con
l'olio, segnare il ritiro, rimettere in coda, riaprire) e modificare i litri: le operazioni restano
sul dispositivo e partono quando il server risponde. Una partita accodata senza rete compare in
fondo a **In coda** come **#—** con **Numero assegnato alla sincronizzazione**. Quando la coda
viene dalla copia salvata sul dispositivo, **Accoda** non chiede la partita: quando l'operazione
parte, il server applica l'impostazione **Pesate successive dello stesso cliente**, e le pesate
possono entrare in una partita del cliente già in coda invece di formarne una nuova. Servono la rete
**Avanza…**, **Togli dalla coda**, **Pesate della partita (N)** e gli avvisi al cliente. Vedi
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/).

## Regole e controlli

**Un cliente, una provenienza.** Una partita contiene pesate di un solo cliente. Le olive
biologiche si moliscono separate dalle convenzionali, e quelle DOP o IGP separate dalle altre e
tra denominazioni diverse: il programma non le mette mai nella stessa partita e lo rifiuta anche
quando si cambia la provenienza di una pesata già in coda.

**Le pesate successive del cliente.** Una pesata entra in una partita del cliente già in coda solo
se la partita non è ancora in molitura, ha già delle pesate (non è inserita a mano), ha la stessa
provenienza e la stessa campagna SIAN della pesata, non ha gli addebiti chiusi né righe nel
[registro SIAN](/manuale/funzioni/sian/registro/). Tra queste partite, l'impostazione **Pesate
successive dello stesso cliente** delle [Impostazioni](/manuale/amministrazione/impostazioni/#coda-archivio-e-storico)
decide:

- **Nella partita dello stesso giorno, da sole** (valore iniziale): l'accodamento automatico mette
  le pesate nella prima partita in coda con una pesata dello stesso giorno di ognuna, secondo l'ora
  italiana; **Accoda** e **Inserisci in coda** chiedono la partita, con quella dello stesso giorno
  già scelta;
- **Chiedi all'operatore (l'accodamento automatico crea una partita nuova)**: l'accodamento
  automatico crea una partita nuova; **Accoda** e **Inserisci in coda** chiedono la partita, senza
  niente di già scelto;
- **Sempre in una partita nuova**: ogni accodamento crea una partita nuova, senza chiedere.

I dettagli di **Inserisci in coda** sono in
[Pesate](/manuale/funzioni/conferimento/pesate/#regole-e-controlli).

**Scadenza della molitura.** La scadenza è il numero di **Giorni di scadenza della molitura**
dopo la prima pesata validata della partita. Si imposta nelle
[Impostazioni](/manuale/amministrazione/impostazioni/): il valore iniziale è 4, con 0 nessuna
scadenza. Il filtro **Scadute** mostra le partite ancora da molire oltre la scadenza.

**Capienza.** Non entrano in molitura più partite delle **Moliture contemporanee** impostate
(valore iniziale 1). Il controllo vale anche quando due tablet avviano nello stesso momento: uno
dei due riceve **Capacità di molitura raggiunta.**

**Olio bloccato.** Con la regola predefinita l'olio di una molitura completata si blocca appena è
registrato: **Modifica litri** e **Riapri molitura** sono rifiutati con **L'olio di questa
molitura non si modifica più: serve la correzione dell'olio.** Chi può correggere l'olio passa
direttamente alla correzione formale, con motivo e doppia verifica. Una molitura completata senza
olio riceve comunque la prima misura, anche dopo il ritiro. Dopo la consegna l'olio è sempre
bloccato, e dopo il ritiro anche, una volta registrato. Vedi
[Molitura](/manuale/funzioni/molitura/molitura/) e
[Regole amministrative](/manuale/amministrazione/regole-amministrative/).

**Addebiti chiusi.** Quando gli addebiti di una partita sono chiusi, la partita non torna in coda
e non si toglie dalla coda: un amministratore deve riaprirli prima.

**Stato cambiato.** Ogni passaggio dice al server da quale stato parte. Se intanto un altro
dispositivo ha mosso la partita, il passaggio è rifiutato con **Lo stato della partita è cambiato
nel frattempo.** e la card mostra lo stato vero.

## Problemi frequenti

**Avvia molitura è disattivato e in coda compare «Capienza piena».** Le partite in molitura sono
già quante le **Moliture contemporanee** impostate. Completa una molitura in corso, oppure chiedi a
un amministratore di controllare **Moliture contemporanee**.

**«Le pesate sono già nella partita n. N.»** Un altro dispositivo ha accodato le stesse pesate
prima di te. La partita c'è già: cercala con il numero.

**Il cliente ha due partite invece di una.** Con **Accoda** o con **Inserisci in coda** è stata
scelta **Crea una partita nuova**, oppure le pesate sono di giorni diversi e sono state accodate
dall'accodamento automatico, oppure l'impostazione non è **Nella partita dello stesso giorno, da
sole**. Può anche darsi che la prima partita fosse già in molitura, avesse gli addebiti chiusi,
fosse inserita a mano o avesse olive di provenienza diversa. Se le partite sono ancora in coda e le
olive sono della stessa provenienza, togli dalla coda la seconda partita, poi premi **Accoda** sul
suggerimento del cliente e scegli **Aggiungi alla partita n. N**. Con **Sempre in una partita
nuova** segui invece [Aggiungere un carico arrivato dopo](#aggiungere-un-carico-arrivato-dopo).

**Le pesate sono entrate in una partita che c'era già.** Nella finestra di **Accoda** era scelta
**Aggiungi alla partita n. N**, oppure le pesate sono entrate con l'accodamento automatico e
l'impostazione **Nella partita dello stesso giorno, da sole** (vedi
[Regole e controlli](#regole-e-controlli)). Se le volevi separate, premi subito **Annulla ultima
azione** (**Togli dalla partita n. N**), poi premi di nuovo **Accoda** sul suggerimento e scegli **Crea una
partita nuova**.

**«La partita è già in molitura: le pesate aggiunte restano.»** Hai premuto **Annulla ultima
azione** dopo l'avvio della molitura. Le pesate restano nella partita.

**«La partita resterebbe senza pesate: toglila dalla coda invece di annullare l'aggiunta.»** Nel
frattempo sono uscite dalla partita le altre pesate, e restano solo quelle aggiunte. Se la partita
non serve, toglila con **Togli dalla coda** (vedi
[Togliere una partita dalla coda](#togliere-una-partita-dalla-coda)).

**«La partita ha addebiti registrati…» quando la togli dalla coda.** Elimina prima le righe degli
addebiti (con gli addebiti aperti), poi togli la partita dalla coda.

**Una partita non è più sulla bacheca.** È stata ritirata più di due giorni fa: è
nell'**Archivio**. Le partite pronte restano sulla bacheca finché non le segni ritirate.

**La card in molitura dice «fine a momenti».** La molitura dura più della durata stimata: la fine
stimata non va mai prima di adesso. Completa la partita quando l'olio è pronto.

**Compare «Dati delle 10:30, non aggiornati».** La pagina mostra la copia salvata sul
dispositivo perché il server non risponde. Le operazioni restano possibili e partono al ritorno della rete.

## Vedi anche

- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Molitura](/manuale/funzioni/molitura/molitura/)
- [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/)
- [Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/)
- [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/)
- [Guida del Tablet](/manuale/ruoli/tablet/)

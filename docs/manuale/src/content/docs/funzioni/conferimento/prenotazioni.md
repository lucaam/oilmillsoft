---
title: Prenotazioni
description: Calendari delle linee, fasce orarie e chiusure, prenotazioni dell'ufficio e dei clienti, conferma e annullamento, arrivo del cliente che diventa partita.
sidebar:
  order: 4
---
<!-- uc: UC-CON-05, UC-CON-06 -->


La prenotazione assegna a un cliente una fascia oraria di molitura su una linea, con i kg di olive che
pensa di portare. All'arrivo il **Tablet** o l'ufficio registrano l'arrivo e la prenotazione
diventa la partita del cliente in coda. La prenotazione online, cioè la pagina pubblica dove i
clienti prenotano da soli, è spenta finché un amministratore non la accende: anche da spenta
l'ufficio registra le prenotazioni prese al telefono. Dal menu, in **Lavorazione**, apri **Prenotazioni**.

Il titolo della pagina porta lo stato della prenotazione online:

- **Prenotazione online spenta**: il suggerimento ricorda che si accende nelle Regole
  amministrative, dopo aver pubblicato l'informativa;
- **Prenotazione online attiva · conferma …**, con il modo di conferma in vigore (**con il codice
  inviato al contatto**, **dell'ufficio** o **automatica**);
- **N da confermare**, quando ci sono prenotazioni che aspettano la conferma dell'ufficio.

<!-- screenshot: bookings-giorno | /bookings | office | Scheda Giorno con le fasce orarie della linea e le prenotazioni del giorno -->

![Scheda Giorno con le fasce orarie della linea e le prenotazioni del giorno](../../../../assets/screenshot/bookings-giorno.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Prenotazioni**, schede **Giorno** ed **Elenco** | sì | sì | sì | sì | — | — |
| **Registra arrivo**, scegliendo un cliente esistente | sì | sì | sì | sì | — | — |
| Registrare all'arrivo il consenso agli avvisi | sì | sì | sì | — | — | — |
| Vedere telefono ed email di chi ha prenotato | sì | sì | sì | — | — | — |
| **Nuova prenotazione** dall'ufficio | sì | sì | sì | — | — | — |
| **Conferma**, **Annulla prenotazione**, **Nuovo link di gestione** | sì | sì | sì | — | — | — |
| Schede **Calendari** e **Informativa** | sì | sì | sì | — | — | — |
| Accendere la prenotazione online e cambiarne le regole | sì | sì | — | — | — | — |

Il **Tablet** vede delle prenotazioni il nome di chi arriva, per riconoscerlo, mai telefono ed
email. Le regole della prenotazione online sono nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), sezione
**Prenotazione online**.

## Preparare i calendari

Ogni linea di molitura ha il suo calendario. La linea deve avere la sua capacità in tonnellate
ogni 8 ore, che si indica nella scheda della linea (vedi [Qualità](/manuale/funzioni/molitura/qualita/)).

1. Apri la scheda **Calendari**. **Calendari delle linee** elenca le linee con **Capacità**,
   **Fascia oraria**, **Orari** e **Stato**.
2. Premi **Crea calendario** sulla linea (o **Modifica** se c'è già).
3. Compila:
   - **Durata della fascia oraria (minuti)**: 60 se non scegli altro;
   - **Kg minimi** e **Kg massimi** di una prenotazione;
   - **Orari**: per ogni giorno le fasce, per esempio `08:00-12:00, 14:00-18:00`; un giorno vuoto è
     chiuso;
   - **Aperto dal** e **Aperto fino al**, se il calendario vale solo per un periodo;
   - **Attivo**: lascialo acceso perché la linea offra le sue fasce orarie. Nell'elenco un calendario
     spento risulta **Spento**.
4. Premi **Salva il calendario**.

La capienza di ogni fascia oraria la calcola il programma: vedi [Regole e controlli](#regole-e-controlli).

## Le chiusure

Una chiusura toglie dalle prenotazioni un periodo: un guasto, una festa, una manutenzione.

1. In **Calendari**, sezione **Chiusure**, scegli la **Linea** oppure **Tutte le linee**.
2. Indica **Dalle** e **Alle**, con giorno e ora.
3. Scrivi il **Motivo (per l'ufficio)**: il cliente non lo vede.
4. Premi **Aggiungi chiusura**.

Se nel periodo ci sono prenotazioni attive compare **Nel periodo chiuso ci sono N prenotazioni
attive: annullale con un motivo se serve.** La chiusura non le annulla da sola. **Elimina la
chiusura** riapre il periodo.

## L'informativa sulla privacy

La prenotazione online non si accende senza un'informativa pubblicata. Il testo è del titolare,
da scrivere con il consulente privacy: il programma non ne propone uno.

1. Apri la scheda **Informativa** e premi **Nuova versione**.
2. Scrivi **Titolo** e **Testo (italiano)**. **Testo (inglese)** è facoltativo: senza, la pagina in
   inglese mostra il testo italiano.
3. Premi **Pubblica la nuova versione**. Compare **Versione N pubblicata.**

**Versioni pubblicate** elenca le versioni con la data. Chi prenota online deve dichiarare di aver
letto la versione in vigore in quel momento, e la prenotazione ricorda quale.

## La scheda Giorno

Per il giorno e la linea scelti (**Tutte le linee**, oppure una linea) la scheda mostra:

- **Fasce orarie**: per ogni fascia oraria **Chiuso**, oppure i kg confermati sul massimo (**N
  confermati su M**) e quelli ancora **in attesa**;
- **Prenotazioni del giorno**, in ordine di fascia oraria: codice, ora, linea, kg, nome, stato, avvisi e,
  se c'è, il numero della partita.

**Giorno precedente**, **Giorno successivo**, il campo **Giorno** e **Oggi** cambiano giorno. La
scheda si aggiorna da sola ogni minuto e quando cambiano prenotazioni o coda.

La scheda **Elenco** mostra tutte le prenotazioni con i filtri di stato e linea, **Dal** e **Al**, e
la ricerca per codice, nome o cliente. Ogni riga si apre con **Dettagli**: dati della
prenotazione, messaggi mandati al contatto (**Messaggio**, **Canale**, **Esito**, **Quando**) e i
pulsanti delle azioni.

## Registrare una prenotazione dall'ufficio

Per un cliente che prenota al telefono o allo sportello.

1. Nella scheda **Giorno** premi **Nuova prenotazione**.
2. Scegli **Linea**, **Giorno** e **Fascia oraria**: ogni fascia mostra i kg ancora liberi (**liberi N kg**).
3. Scrivi le **Olive stimate (kg)**.
4. Accendi **Biologico** e scegli **DOP/IGP**, se servono: una partita non mescola olive di
   provenienza diversa, e l'ufficio ne tiene conto.
5. In **Destinazione dell'olio** scegli **Autoconsumo**, **Vendita** o **Non indicata**. Con
   **Vendita** il programma ricorda che può servire il fascicolo aziendale prima della molitura.
6. In **Cliente** scegli un cliente esistente, oppure scrivi **Nome** e **Telefono** o **Email** di
   chi prenota. Scegli la **Lingua dei messaggi**.
7. Lascia spuntato **Conferma subito** per confermarla adesso; senza spunta, la prenotazione resta
   **In attesa di conferma**.
8. Premi **Registra la prenotazione**. Compare **Prenotazione PR-XXXX registrata.** con il link di
   gestione per il cliente: è mostrato solo ora, copialo se il cliente lo vuole.

L'ufficio può prenotare anche fuori dalla finestra e dal preavviso della pagina pubblica, purché la
fascia oraria non sia già finita. Se la fascia oraria è piena vedi [Superare la capienza](#superare-la-capienza).

## Confermare una prenotazione

Le prenotazioni **In attesa di conferma** aspettano il codice del cliente o la conferma
dell'ufficio. L'ufficio riceve la notifica **Prenotazione da confermare** quando una prenotazione
ha bisogno di lui.

1. Apri la prenotazione con **Dettagli**.
2. Premi **Conferma**.

Alla conferma il contatto riceve il messaggio di conferma, se è attivo un canale SMS o email. Una
prenotazione trattenuta per l'ufficio con la conferma **Automatica** (vedi le assenze in
[Regole e controlli](#regole-e-controlli)) ha già avuto il messaggio alla richiesta: la tua
conferma non ne manda un secondo. Se il cliente arriva prima che tu la confermi, la prenotazione
ha anche **Registra arrivo**: registra l'arrivo come per le altre (vedi
[Registrare l'arrivo](#registrare-larrivo)).

### Superare la capienza

Se la fascia oraria non ha più posto compare **Fascia oraria piena: N confermati su M. Per
confermare comunque serve un motivo.**

1. Scrivi il **Motivo**.
2. Premi **Conferma oltre la capienza**.

La prenotazione porta l'avviso **Confermata oltre la capienza della fascia oraria, con un motivo.**

## Annullare una prenotazione

1. Apri la prenotazione con **Dettagli** e premi **Annulla prenotazione**.
2. Scrivi il **Motivo**: resta sulla prenotazione per l'ufficio.
3. Premi **Annulla la prenotazione**.

La prenotazione diventa **Annullata dal frantoio** e la fascia oraria torna libera. Il contatto riceve
l'avviso dell'annullamento solo se la prenotazione era stata confermata, oppure se era trattenuta
per l'ufficio e la sua pagina la mostrava confermata. Una prenotazione
**Diventata partita** non si annulla: si toglie la partita dalla coda.

## Dare un nuovo link di gestione

Se il cliente ha perso il link della sua prenotazione:

1. Apri la prenotazione con **Dettagli** e premi **Nuovo link di gestione**.
2. Copia il link con **Copia** e mandalo al cliente.

Il link precedente smette di funzionare.

## Registrare l'arrivo

Quando il cliente prenotato arriva in frantoio.

1. Nella scheda **Giorno** premi **Registra arrivo** sulla prenotazione (o dai **Dettagli**). Si apre
   **Arrivo della prenotazione PR-XXXX** con giorno, ora, linea, kg e nome.
2. In **Cliente** cerca il cliente per numero o nome. Se è nuovo, l'ufficio lo crea prima da
   [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/). Puoi anche lasciarlo vuoto e
   collegarlo dopo.
3. Il personale d'ufficio può registrare qui il **Consenso agli avvisi** del cliente, **SMS** o
   **Email**, se lo dà ora.
4. Premi **Registra arrivo**.

Il programma collega la prenotazione alla partita del cliente:

- se il cliente ha già una partita in coda creata oggi, senza prenotazione, collega quella;
- altrimenti, se il cliente ha pesate validate non in coda, le mette in coda subito. Le pesate
  vanno in una partita nuova oppure, secondo l'impostazione **Pesate successive dello stesso
  cliente** (vedi [Pesate](/manuale/funzioni/conferimento/pesate/#regole-e-controlli)), in una
  partita del cliente già in coda: la prenotazione prende la partita in cui sono entrate. Una
  partita ha una sola prenotazione: le pesate non entrano mai in una partita che ne ha già
  un'altra, e in quel caso il programma apre una partita nuova, che prende la prenotazione. In tutti
  e due i casi compare **PR-XXXX: arrivata, in coda come partita n. N.**;
- altrimenti compare **PR-XXXX: arrivata. La partita nascerà con la prima pesata del cliente.**:
  la prenotazione la prende la prima partita del cliente creata in giornata, oppure la partita del
  cliente già in coda, senza prenotazione, in cui entrano le sue pesate successive.

La prenotazione passa da **Arrivata** a **Diventata partita**. Senza cliente resta **Arrivata** con
l'avviso **Arrivo senza un cliente associato: collegalo appena possibile.**: premi di nuovo
**Registra arrivo** e scegli il cliente. Se la partita viene tolta dalla coda, la prenotazione
torna **Arrivata**.

Un cliente segnato **Assente** che arriva in ritardo si registra allo stesso modo.

All'avvio della molitura una partita prenotata va sulla linea della fascia oraria, se quella linea è ancora
attiva: con più linee attive la finestra della linea propone **Quella della prenotazione**, già
scelta (vedi
[Avviare la molitura](/manuale/funzioni/conferimento/coda/#avviare-la-molitura)). Se la linea della
fascia oraria è stata disattivata dopo la prenotazione, la finestra non propone **Quella della
prenotazione**: resta **Non indicata**, nessuna opzione è già scelta e sotto **Linea** compare "La
linea della prenotazione non è più attiva: scegli la linea.".

Anche con **Avanza…** una partita prenotata va sulla linea della fascia oraria, se è ancora attiva,
qualunque linea lasci libera la molitura completata e qualunque **Linea** sia scelta nella
finestra. Su una linea disattivata va come una partita senza prenotazione. Quando la finestra chiede
la linea è spiegato in
[La linea delle partite avviate](/manuale/funzioni/conferimento/coda/#la-linea-delle-partite-avviate).

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 66): con Avanza… la partita prenotata resta sulla linea della prenotazione (b6798dd8, services/queue.py:442-446). -->

## Gli stati della prenotazione

| Stato | Quando | Azioni |
|---|---|---|
| **In attesa di conferma** | appena creata: aspetta il codice del contatto o l'ufficio | **Conferma**, **Annulla prenotazione**; se è trattenuta per l'ufficio con la conferma **Automatica**, anche **Registra arrivo** |
| **Confermata** | confermata dal codice, dall'ufficio o in automatico | **Registra arrivo**, **Annulla prenotazione** |
| **Arrivata** | arrivo registrato, partita non ancora collegata | **Registra arrivo**, **Annulla prenotazione** |
| **Diventata partita** | collegata alla partita del cliente | — |
| **Assente** | confermata, o trattenuta per l'ufficio con la conferma **Automatica**, ma nessun arrivo entro due ore dalla fine della fascia oraria | **Registra arrivo** |
| **Annullata dal cliente** | annullata dal link di gestione | — |
| **Annullata dal frantoio** | annullata dall'ufficio con un motivo | — |

Il **Tablet** vede solo **Registra arrivo**.

## La prenotazione online dei clienti

Quando un amministratore la accende, il cliente prenota da solo dalla pagina pubblica di
prenotazione del frantoio, senza account. L'indirizzo pubblico del frantoio lo configura chi
installa il programma (vedi [Coda pubblica](/manuale/installazione/coda-pubblica/)).

### Cosa fa il cliente

1. Sceglie la **Linea** e il **Giorno**: la pagina dice fino a quanti giorni avanti si prenota e con
   quante ore di preavviso.
2. Sceglie la **Fascia oraria**. Di ogni fascia vede solo **Disponibile**, **Pochi posti** o
   **Completo**, mai i kg o i nomi degli altri. Se le fasce del giorno non si leggono compare
   **Impossibile leggere le fasce orarie del giorno.** con **Riprova**.
3. Scrive le **Olive stimate (kg)** nei limiti della linea, la provenienza e la **Destinazione
   dell'olio**. Sotto il campo la pagina scrive i limiti della linea: «Da … a … kg.» con il minimo
   e il massimo, «Fino a … kg.» con il solo massimo, «Almeno … kg.» con il solo minimo. Per una
   linea senza limiti non scrive nulla. Con **Vendita** la pagina avvisa: «Se vendi l'olio, può servire il fascicolo
   aziendale prima della molitura: portalo all'arrivo.»
4. Scrive il **Nome** e, in **Telefono o email**, il **Telefono** o l'**Email**. Codice fiscale e
   partita IVA non si chiedono: li raccoglie l'ufficio all'arrivo.
5. Spunta **Ho letto l'informativa sulla privacy (versione N)** e preme **Prenota la molitura**.

Si apre la pagina **La tua prenotazione**, con il **Codice da dare all'arrivo** (per esempio
`PR-7K3Q`), lo stato, la fascia oraria e il contatto mascherato. Secondo le regole:

- **Codice al contatto**: il cliente riceve un codice di 6 cifre, lo scrive entro 10 minuti e preme
  **Conferma**; se non arriva, **Invia un nuovo codice**;
- **Ufficio**: la pagina dice **La richiesta è arrivata al frantoio: riceverai la conferma.**;
- **Automatica**: la prenotazione è confermata subito.

Dalla stessa pagina il cliente annulla con **Annulla la prenotazione** fino al limite indicato in
**Annullabile da qui fino al**. Dopo l'arrivo la pagina mostra la partita e il suo stato. Il link di
questa pagina è l'unico accesso del cliente alla prenotazione: deve conservarlo. Se la pagina non
si legge, per esempio senza rete, compare "Impossibile caricare la prenotazione." con **Riprova**.
Un link incompleto o di una prenotazione che non esiste dice "Prenotazione non trovata.", senza
**Riprova**.

Nella pagina di prenotazione il pulsante **Prenota la molitura** è sempre attivo. Se manca qualcosa la richiesta non parte: sotto
ogni campo incompleto compare cosa manca, per esempio **Scegli una fascia oraria.** o **Indica un
telefono o un'email.**, e il cursore va sul primo. Se nel giorno non resta una fascia libera, sotto
il giorno compare **Scegli un giorno con fasce orarie libere.** Se le fasce si stanno ancora
caricando, la pagina lo dice: **Le fasce orarie del giorno si stanno caricando.** Un rifiuto del
frantoio che riguarda un campo, per esempio **La fascia oraria non ha più posto per questa
quantità.**, compare sotto quel campo.

Se la pagina di prenotazione non si apre compare **Impossibile caricare la pagina di prenotazione.** con
**Riprova**. Con la prenotazione online spenta la pagina dice **La prenotazione online non è attiva:
contatta il frantoio.**

<!-- screenshot: public-booking | /public/booking | anonimo | Pagina pubblica di prenotazione con linea, giorno e fascia oraria -->

![Pagina pubblica di prenotazione con linea, giorno e fascia oraria](../../../../assets/screenshot/public-booking.png)

## Regole e controlli

**Capienza della fascia oraria.** Il programma la calcola così: capacità della linea in t/8 h ×
1000 / 8 × ore della fascia × **Quota della capienza offerta alle prenotazioni**. La quota parte da
0,80: il resto resta a chi arriva senza prenotare. Esempio: linea da 8,00 t/8 h, fascia di 60
minuti, quota 0,80 → 800 kg per fascia. Con 500 kg confermati entra ancora una prenotazione da 300
kg, una da 301 kg è rifiutata con **La fascia oraria non ha più posto per questa quantità.** Contano i kg delle
prenotazioni confermate, arrivate e diventate partita, e di quelle trattenute per l'ufficio con la
conferma **Automatica** (vedi le assenze, più sotto). La capienza si controlla anche quando due
clienti prenotano gli ultimi kg nello stesso istante: uno dei due è rifiutato.

**Sovraprenotazione.** Con **Sovraprenotazione ammessa** a 1,00 (il valore iniziale) i kg
confermati non superano mai la capienza; con 1,10 la superano al massimo del 10 %. L'ufficio va
oltre solo con un motivo.

**Tempi della pagina pubblica.** Valori iniziali delle regole:

| Regola | Valore iniziale | Effetto |
|---|---|---|
| **Finestra prenotabile (giorni)** | 14 | quanti giorni avanti si prenota |
| **Preavviso minimo (ore)** | 12 | le fasce orarie più vicine non si prenotano online |
| **Annullamento dal link fino a (ore prima)** | 6 | dopo, il cliente annulla solo chiamando il frantoio |
| **Assenze dopo cui conferma l'ufficio** | 2 | assenze nella campagna con lo stesso contatto |
| **Priorità in coda** | **Ordine di arrivo** | con **Ordine delle fasce orarie** la partita prenotata prende il posto della prima partita in coda arrivata dopo l'inizio della sua fascia, che scala di un posto con le seguenti |
| **Conservazione (giorni dopo la fascia oraria)** | 90 | poi le prenotazioni non diventate partita perdono nome e contatto |

Le regole si cambiano nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/).
La prenotazione online si accende solo dopo aver pubblicato l'informativa.

**Conferma.** Con **Codice al contatto** serve un canale SMS o email attivo nell'amministrazione:
senza canali la conferma passa all'ufficio. Il codice vale 10 minuti e cinque tentativi; il
programma ne conserva solo un'impronta. Ogni giorno partono al massimo 300 codici in tutto e 6 per
lo stesso contatto: oltre, la prenotazione aspetta la conferma dell'ufficio. Un contatto ha al
massimo tre prenotazioni attive.

**Assenze.** Due ore dopo la fine della fascia oraria, una prenotazione confermata senza arrivo diventa
**Assente**. Un contatto con troppe assenze nella campagna (regola **Assenze dopo cui conferma
l'ufficio**) passa alla conferma dell'ufficio, che vede l'avviso **Questo contatto è risultato
assente N volte in questa campagna.** Cosa vede il cliente dipende dal modo di conferma:

- in modalità **Automatica** non si accorge di nulla. La pagina gli mostra la prenotazione
  confermata, riceve come gli altri il messaggio di conferma alla richiesta e il promemoria del
  giorno prima, e senza arrivo la prenotazione diventa **Assente**. Per l'ufficio la prenotazione resta
  **In attesa di conferma**, e i suoi kg occupano già la fascia oraria. Se il cliente arriva, l'arrivo si
  registra come per le altre, anche dal **Tablet**;
- con **Codice al contatto**, dopo il codice giusto la pagina dice che la richiesta aspetta il
  frantoio, mentre per gli altri la prenotazione risulta subito confermata.

Conferma o annulla presto le prenotazioni trattenute.

**Messaggi al contatto.** Il codice di verifica, la conferma, il promemoria del giorno prima
(alle 17) e l'annullamento sono messaggi di servizio della prenotazione, mai pubblicitari. I testi
sono nei [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/).
<!-- DA VERIFICARE: la base giuridica dei messaggi di servizio (Reg. UE 2016/679 art. 6 par. 1 lett. b) è una domanda aperta al consulente privacy (docs/specs/parere-ondata-h.md §3.6). -->

**Dati personali.** La pagina pubblica chiede solo nome e un recapito, mai codice fiscale o
partita IVA. Telefono ed email li vede solo il personale d'ufficio. Quando la prenotazione diventa
partita di un cliente in anagrafica, il programma cancella il contatto della prenotazione: da quel
momento vale la scheda del cliente. Le prenotazioni mai diventate partita perdono nome e contatto
dopo il periodo di **Conservazione**: restano stato e kg per le statistiche. Lo schermo pubblico
della coda non mostra niente delle prenotazioni.

**Limiti contro gli abusi.** La pagina pubblica accetta, per impostazione predefinita e dallo stesso indirizzo di
rete, 10 richieste di prenotazione o reinvii del codice all'ora, 10 verifiche o annullamenti al
minuto e 120 letture al minuto. Un contatto con tre prenotazioni attive riceve la stessa risposta.
Oltre, la pagina dice quanto aspettare: "Troppe richieste: riprova tra … minuti." (o secondi).
Senza l'indicazione dell'attesa compare **Troppe richieste: riprova più tardi.**

## Problemi frequenti

**La pagina mostra «Prenotazione online spenta».** È lo stato iniziale. L'ufficio può comunque
registrare le prenotazioni. Per accenderla, un amministratore pubblica l'informativa e poi la
accende nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

**«La linea non ha una capacità (t/8 h)».** Indica la capacità nella scheda della linea, poi crea
il calendario.

**Il cliente dice che il codice non arriva.** Nessun canale SMS o email è attivo, il recapito è
sbagliato, oppure il limite di codici del giorno è raggiunto. Conferma la prenotazione
dall'ufficio.

**«Troppo tardi per annullare dal link: contatta il frantoio.»** Il cliente ha superato il limite
di annullamento. Annulla tu, con un motivo.

**La prenotazione è Arrivata ma non diventa partita.** Il cliente non ha ancora pesate in coda, o
non è collegato un cliente. Collega il cliente con **Registra arrivo** e metti in coda le sue
pesate: la prima partita della giornata prende la prenotazione.

## Vedi anche

- [Coda](/manuale/funzioni/conferimento/coda/)
- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/)
- [Guida del Tablet](/manuale/ruoli/tablet/)

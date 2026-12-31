---
title: Lavorare senza rete
description: Cosa si può fare quando la rete o il server non rispondono, come partono le operazioni salvate sul dispositivo e come si risolvono i conflitti.
sidebar:
  order: 6
---
<!-- uc: UC-ACC-03 -->


In frantoio la rete può cadere, soprattutto allo scarico e in sala. Il programma continua a
funzionare per le operazioni di tutti i giorni: le salva sul dispositivo e le invia appena il
server risponde. Le operazioni che spostano denaro, cancellano dati o avvisano i clienti
invece aspettano la rete.

## Come capire se sei offline

Lo stato della connessione è nella barra in alto:

| Stato | Significato |
|---|---|
| **Online** | Tutto normale. |
| **Offline** | Il dispositivo non ha rete. |
| **Server non raggiungibile** | La rete c'è, ma il server non risponde. |
| **Invio 2/5** | Sta inviando le operazioni salvate. |
| **3 in attesa** | Operazioni salvate su questo dispositivo, non ancora inviate. |
| **2 da risolvere** | Operazioni che il server non ha applicato perché i dati sono cambiati nel frattempo. |

Senza rete compare anche il riquadro **Connessione assente**. Gli elementi con una modifica
non ancora inviata mostrano **In attesa di invio**.

Anche online, se gli aggiornamenti in tempo reale non sono disponibili, i dati si aggiornano a
intervalli: lo dice lo stato della connessione con **Aggiornamenti in tempo reale non disponibili**.

## Cosa si può fare senza rete

| Operazione | Senza rete |
|---|---|
| Cambiare lo stato di una partita (avviare, completare, segnare ritirata, rimettere in coda, riaprire), anche completare con i litri | Sì |
| Modificare i litri di una molitura | Sì |
| Mettere in coda le pesate di un cliente, inserire un cliente in coda a mano | Sì, tranne **Inserisci in coda** del Mulettista dalla pagina **Pesate** |
| Registrare una pesata a mano | Sì |
| Assegnare il cliente a una pesata, anche creandolo al volo dal muletto | Sì |
| Validare una pesata | Sì |
| Creare o modificare un cliente (solo personale d'ufficio) | Sì, per 24 ore |
| Annullare l'ultima azione | No: un'operazione in attesa si scarta dal pannello |
| Pagamenti, incassi, prezzi, ricalcolo dei ricavi | No |
| Cancellazioni (pesate, clienti, utenti, botti, movimenti, partite) | No |
| Annullare la validazione di una pesata | No |
| Far avanzare la coda di più partite insieme | No |
| Avvisi email o SMS ai clienti, rigenerare il link QR | No |
| Impostazioni, amministrazione, utenti, uscire | No |

Le operazioni non disponibili hanno il pulsante disattivato con la scritta
**Non disponibile offline**.

Il motivo: denaro, cancellazioni e avvisi ai clienti devono basarsi sullo stato del server in
quel momento, e un avviso partito non si può ritirare.

## Le operazioni in attesa

Le operazioni fatte senza rete restano sul dispositivo e partono appena il server risponde,
**finché la pagina è aperta**. Le vedi in **Operazioni in attesa**, che si apre dallo stato
della connessione o dal riquadro in alto.

<!-- screenshot: operazioni-in-attesa | /queue | tablet | Il pannello delle operazioni in attesa -->

![Il pannello delle operazioni in attesa](../../../assets/screenshot/operazioni-in-attesa.png)

Per ogni operazione vedi cosa è, su quale partita, pesata o cliente (con il numero, mai il
nome), quando l'hai fatta e lo stato: **In attesa di invio**, **In invio**,
**Bloccata da un'operazione precedente**, **Da risolvere**, **Non riuscita**, **Scaduta**,
**Inviata**. Le inviate restano nell'elenco per 10 minuti.

Dal pannello puoi:

- **Riprova** un'operazione non riuscita;
- **Scarta** un'operazione che non vuoi più inviare: vengono scartate anche quelle che
  dipendono da lei;
- **Reinvia** un'operazione scaduta, dopo aver controllato che sia ancora valida;
- **Risolvi** un conflitto (vedi sotto).

Le operazioni restano sul dispositivo al massimo 48 ore. Quelle con dati dei clienti (nuovo
cliente, modifica di un cliente) 24 ore: dopo, i dati vengono cancellati dal dispositivo.

### Ricaricare la pagina senza rete

Con il collegamento sicuro (indirizzo `https://`) il programma si riapre anche senza rete, dopo
che è stato aperto almeno una volta con la rete: ricaricando la pagina, o riaprendo l'app, vedi il
programma in stato offline, con i dati già letti e le operazioni in attesa. I dati vengono solo
dalla copia ridotta salvata dal programma (vedi sotto), mai da una pagina vecchia del browser.
Il manuale invece senza rete non si apre.

:::caution[In HTTP non ricaricare la pagina senza rete]
Se l'indirizzo comincia con `http://`, una pagina ricaricata senza rete non si riapre: il browser
mostra la sua pagina d'errore. Con la rete assente non ricaricare la pagina e non chiudere la
scheda. Le operazioni salvate non si perdono, ma partono solo quando riapri il programma con la rete.
:::

## Risolvere un conflitto

Un conflitto nasce quando, mentre eri senza rete, qualcun altro ha cambiato lo stesso dato:
per esempio hai completato la partita 11 con 52,4 litri e intanto un collega l'ha completata
con 50,0. Il programma non sceglie da solo.

1. Premi **Risolvi** sull'operazione, nel pannello o sull'elemento.
2. Leggi la tua operazione e la versione del server, con l'ora e chi l'ha fatta.
3. Scegli **Tieni la versione del server** (la tua operazione viene scartata) oppure
   **Applica la mia**: la frase dice cosa succede, per esempio "52,4 L al posto di 50,0 L"
   oppure "porta la partita da In coda a In molitura".
4. Premi **Conferma la scelta**.

Per un cliente modificato da te e dal server, il programma unisce da solo i campi cambiati
solo da te e ti chiede di scegliere, campo per campo, quelli cambiati da entrambi
(**Mio** o **Server**).

## Uscire con operazioni in attesa

Senza rete non si esce: compare **Uscita non disponibile offline**.

Con la rete, se hai operazioni non inviate, il programma chiede cosa farne:

- **Esci e conserva**: restano sul dispositivo e partono al tuo prossimo accesso, entro 48 ore.
  Nessun altro utente può inviarle;
- **Elimina ed esci**: vengono cancellate;
- **Resta**: non esci.

Le operazioni con dati dei clienti vengono eliminate comunque all'uscita.

Se sullo stesso dispositivo entra un altro utente, vede solo quante operazioni di un altro
utente sono in attesa, senza dettagli, e non può inviarle: ognuno invia le proprie, così il
registro delle attività resta corretto.

## Se il server era spento all'avvio

Se il server non risponde quando apri il programma, il programma parte con l'ultima sessione
salvata sul dispositivo e mostra **Sessione da verificare**. I dati mostrati sono quelli salvati
sul dispositivo, con la loro ora. Appena il server torna, il programma verifica la sessione e
aggiorna i dati.

In HTTP questo vale solo se la pagina del programma si apre e non risponde il server dei dati; se
non risponde nemmeno la pagina, il browser mostra la sua pagina d'errore: riprova quando il server
è di nuovo acceso.

## Se l'app non si avvia dopo un aggiornamento

Dopo un aggiornamento del server, una pagina aperta da prima può chiedere un pezzo dell'app che sul
server non c'è più. Lo stesso succede se la copia dell'app salvata sul dispositivo è rovinata. Il
programma ricarica la pagina da solo, una volta. Se il pezzo manca ancora nei 10 secondi dopo il
ricaricamento, non ricarica di nuovo: compare il riquadro **L'interfaccia non è riuscita ad avviarsi**.

1. Premi **Ricarica la pagina**.
2. Se il riquadro torna, premi **Ripara l'app**, con la scritta "Scarica di nuovo l'app sul
   dispositivo. Le operazioni in attesa restano.". Il programma cancella la copia dell'app salvata
   sul dispositivo, la scarica di nuovo dal server e si riapre.
3. Riattiva le notifiche push: nella scheda **Notifiche su questo dispositivo** premi **Attiva**
   (vedi [Notifiche](/manuale/per-iniziare/notifiche/#attivare-le-notifiche-push-su-questo-dispositivo)).
   La riparazione toglie l'iscrizione del dispositivo, e le notifiche non tornano da sole.

La riparazione non tocca le operazioni in attesa né i dati già letti: dopo la riapertura li ritrovi.
Il riquadro offre anche **Ripristina le impostazioni locali e ricarica**, che azzera tema, lingua e
preferenze degli elenchi di questo browser.

**Ripara l'app** compare solo se il dispositivo ha una copia dell'app, cioè con il collegamento
sicuro (`https://`), e se il server web dell'app risponde entro 3 secondi, anche quando il resto
del programma è fermo. Senza rete o con il server spento il pulsante non c'è: la copia sul dispositivo è l'unico modo di aprire il programma, e va tenuta.

## Quali dati restano sul dispositivo

Per lavorare senza rete il dispositivo conserva una copia ridotta dei dati: coda con le stime dei
tempi, ultime 50 pesate, alcune impostazioni (tara e peso massimo dei cassoni, capienza di molitura, nome del
frantoio). I clienti compaiono con il numero e il nome mascherato
(per esempio "G\*\*\* D\*\*\*"); nomi completi, codici fiscali e prezzi non vengono salvati.
Senza rete il selettore dei clienti cerca per numero cliente e tra i clienti già aperti
in quella sessione.

## Vedi anche

- [HTTPS](/manuale/installazione/https/): come il tecnico attiva HTTPS sul server.
- [Coda](/manuale/funzioni/conferimento/coda/) e [Pesate](/manuale/funzioni/conferimento/pesate/).

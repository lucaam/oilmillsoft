---
title: Notifiche
description: "Le notifiche nel programma e quelle push sul dispositivo: attivarle, provarle, spegnerle, quali eventi arrivano e a chi."
sidebar:
  order: 4
---
<!-- uc: UC-COM-03 -->

Il programma avvisa in due modi:

- dentro il programma, nel **Centro notifiche** e con un messaggio a comparsa, mentre la
  pagina è aperta;
- sul dispositivo, con una notifica push del sistema (telefono, tablet, computer), anche con il
  programma chiuso. Serve il collegamento sicuro (HTTPS) e va attivata su ogni dispositivo.

Le notifiche push le ricevono **Superuser**, **Amministratore**, **Ufficio**, **Tablet** e
**Mulettista**. Il **Visualizzatore** non le riceve mai.

## Scegliere gli eventi

1. Apri le **Notifiche** dalla barra in alto: si apre il **Centro notifiche**.
2. Apri **Preferenze notifiche**.
3. Accendi o spegni gli eventi che ti interessano.

La scelta vale per il tuo utente, sia per i messaggi nel programma sia per le notifiche push. Il
**Tablet** e il **Mulettista** partono con pesate e partite accese. Le stesse preferenze si
trovano anche in **Impostazioni** → **Preferenze personali**.

Gli eventi che arrivano anche come push:

| Evento | Testo |
|---|---|
| Una pesata nuova | «Nuova pesata», con il numero del cliente |
| Una partita entra in coda, anche quando nasce già in coda | «Partita N in coda» |
| Una partita entra in molitura | «Partita N in molitura» |
| Una partita è pronta | «Partita N pronta» |
| Gli avvisi dell'ufficio: crediti scaduti, correzioni dell'olio, scadenze SIAN, documenti HACCP, prenotazioni da confermare, link bloccati | il nome dell'avviso, con un conteggio |

Gli avvisi dell'ufficio partono come push solo se un amministratore ha acceso
**Notifiche push degli eventi dell'ufficio** nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Notifiche**.
All'inizio è spento. Vale solo finché è acceso anche l'interruttore generale **Notifiche push**
(vedi [Quando il server non manda notifiche push](#quando-il-server-non-manda-notifiche-push)).

Le tue azioni non ti mandano notifiche: chi registra una pesata non riceve «Nuova pesata».

:::note
I testi delle notifiche push sono generici, con il solo numero del cliente o della partita: mai
nomi, importi o altri dati personali, perché compaiono anche sulla schermata di blocco del
dispositivo.
:::

## Attivare le notifiche push su questo dispositivo

<!-- screenshot: notifiche-dispositivo | /dashboard | office | La scheda Notifiche su questo dispositivo nel Centro notifiche -->

![La scheda Notifiche su questo dispositivo nel Centro notifiche](../../../assets/screenshot/notifiche-dispositivo.png)

1. Apri il **Centro notifiche** e poi **Preferenze notifiche**.
2. Nella scheda **Notifiche su questo dispositivo** premi **Attiva**.
3. Il browser chiede il permesso di mostrare notifiche: consenti.

Compare **Notifiche attive su questo dispositivo** e lo stato diventa
**Attive su questo dispositivo.**. Se neghi il permesso compare
**Permesso non concesso: le notifiche restano spente.**.

La prima volta, circa due secondi dopo l'accesso, il programma propone da solo
**Ricevi gli avvisi di OilMill anche con l'app chiusa.**, con **Attiva** e **Non ora**. Dopo una
risposta non lo ripropone: per cambiare idea usa la scheda.

### Provare

Premi **Invia prova**: arriva una notifica di prova su questo dispositivo e compare
**Notifica di prova inviata**. Si possono mandare al massimo 6 prove al minuto.

Se compare **La notifica di prova non è partita. Disattiva e riattiva le notifiche.**, fai così e
riprova.

### Spegnere

Premi **Disattiva**: compare **Notifiche disattivate su questo dispositivo**. Vale solo per questo
dispositivo; sugli altri restano come sono.

## Come arrivano

- Con il programma aperto e in primo piano, vedi il messaggio nel programma e la notifica del
  sistema arriva in silenzio.
- Gli aggiornamenti della stessa partita sostituiscono la notifica precedente invece di
  accumularsi.
- Toccando la notifica si apre la pagina giusta per il tuo ruolo: il **Tablet** va alla
  **Vista tablet**, l'ufficio alla pagina con il dato in evidenza. Se nessuno è entrato, la pagina
  si apre dopo l'accesso.

## Tablet condiviso

Le notifiche seguono il dispositivo, non la persona:

- quando esci (**Menu utente** → **Esci**) il server dimentica il dispositivo, e da lì non ricevi
  più nulla;
- quando entra un altro utente su un dispositivo che aveva le notifiche attive, le notifiche passano
  a lui da sole, con le sue preferenze.

Per non riceverle su quel dispositivo usa **Disattiva**.

## Quando il server non manda notifiche push

Un amministratore può spegnere le notifiche push per tutti con **Notifiche push**, l'interruttore
generale nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/#spegnere-le-notifiche-push),
scheda **Notifiche**. Per impostazione predefinita è acceso. Spento:

- nessun dispositivo riceve notifiche push, né quelle di pesate e partite né gli avvisi
  dell'ufficio;
- la scheda **Notifiche su questo dispositivo** dice **Le notifiche push non sono attive sul server.**
  e non ha pulsanti: **Invia prova** non c'è;
- il programma non propone più di attivarle;
- le notifiche dentro il programma, nel **Centro notifiche**, continuano ad arrivare.

Il tuo dispositivo resta iscritto. Quando un amministratore riaccende l'interruttore, le notifiche
push tornano senza che tu faccia niente. Quelle degli eventi avvenuti mentre era spento non arrivano.

## iPhone e iPad

Su iPhone e iPad le notifiche push arrivano solo all'app aggiunta alla schermata Home, con iOS 16.4 o
successivo. Aperto in Safari, il programma dice
**Aggiungi OilMill alla schermata Home e riaprila da lì.**. Come si aggiunge è in
[Installare l'app](/manuale/per-iniziare/installare-app/).

## Cosa dice la scheda

| Stato | Significato |
|---|---|
| **Verifica in corso…** | Il programma controlla lo stato; alla prima apertura aspetta che l'app sia scaricata sul dispositivo. |
| **Attive su questo dispositivo.** | Ricevi le notifiche push qui. |
| **Non attive su questo dispositivo.** | Premi **Attiva** per riceverle. |
| **Servono il collegamento sicuro (HTTPS).** | Il programma è aperto in HTTP: il tecnico deve attivare HTTPS (vedi [HTTPS](/manuale/installazione/https/)). |
| **Aggiungi OilMill alla schermata Home e riaprila da lì.** | Sei su iPhone o iPad in Safari: installa l'app. |
| **Questo browser non riceve notifiche push.** | Il browser non le supporta: usa Chrome, Edge, Firefox o Safari aggiornati. |
| **Le notifiche push non sono attive sul server.** | Un amministratore ha spento **Notifiche push** nelle Regole amministrative, oppure mancano le chiavi sul server. Chiedi a un amministratore; se l'interruttore è acceso, avvisa il tecnico. |
| **Bloccate nel browser: consentile nelle impostazioni del sito.** | Hai negato il permesso: riaccendilo dalle impostazioni del sito nel browser, poi premi **Attiva**. |

## Limiti

- Al massimo 10 dispositivi per utente: attivandone un undicesimo, il più vecchio smette di
  ricevere.
- Al massimo 30 attivazioni all'ora per utente.
- Le notifiche passano dai servizi push di Google, Mozilla, Apple e Microsoft: il dispositivo deve
  essere collegato a internet, non solo alla rete del frantoio.

## Problemi frequenti

**«Troppe richieste: riprova tra … secondi.»** (o minuti) Hai superato le 6 prove al minuto o le 30 attivazioni all'ora: il messaggio dice quanto aspettare. Se il server non indica l'attesa, compare **«Troppe richieste ravvicinate. Riprova tra un minuto.»**

**«Questo dispositivo è registrato da un altro utente: attiva di nuovo le notifiche.»** Sul dispositivo le notifiche erano di un altro utente: premi **Attiva**.

**«Il server non conosce questo dispositivo: disattiva e riattiva le notifiche.»** Il dispositivo è
stato dimenticato (per esempio dopo un'uscita) o le chiavi del server sono cambiate: premi
**Disattiva** e poi **Attiva**.

**«Il tuo ruolo non riceve notifiche push.»** Il **Visualizzatore** non le riceve.

**Le notifiche dell'ufficio non arrivano come push.** Controlla che un amministratore abbia acceso
**Notifiche push** e **Notifiche push degli eventi dell'ufficio**, e che l'evento sia acceso nelle
tue preferenze.

**Dopo «Ripara l'app» le notifiche push non arrivano più.** La riparazione toglie l'iscrizione del
dispositivo. Nella scheda **Notifiche su questo dispositivo** premi **Attiva** (vedi
[Se l'app non si avvia dopo un aggiornamento](/manuale/per-iniziare/senza-rete/#se-lapp-non-si-avvia-dopo-un-aggiornamento)).

## Vedi anche

- [Installare l'app](/manuale/per-iniziare/installare-app/)
- [Muoversi nel programma](/manuale/per-iniziare/interfaccia/#le-notifiche)
- Per il tecnico: [HTTPS](/manuale/installazione/https/) e le chiavi delle notifiche in
  [Configurazione](/manuale/installazione/configurazione/).

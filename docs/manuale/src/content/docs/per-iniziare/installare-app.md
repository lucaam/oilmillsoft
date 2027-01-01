---
title: Installare l'app
description: "Installare OilMill come app su Android, iPhone, iPad e computer: cosa serve, i passi per ogni dispositivo, gli aggiornamenti."
sidebar:
  order: 5
---

Il programma si può installare come app sul dispositivo: si apre da un'icona, a schermo pieno, e su
iPhone e iPad è l'unico modo per ricevere le [notifiche push](/manuale/per-iniziare/notifiche/).
L'app è lo stesso programma del browser, con gli stessi dati: non c'è niente da scaricare da uno
store.

Per installarla serve il collegamento sicuro (HTTPS): l'indirizzo deve cominciare con `https://`.
Se comincia con `http://`, chiedi al tecnico (vedi [HTTPS](/manuale/installazione/https/)).

## Dove si trova Installa app

- Nelle pagine normali: nel **Menu utente**, sopra **Guida** ed **Esci**.
- Nelle viste a schermo intero, come la **Vista tablet** e la **Vista pubblica**: nel **Menu**, dopo
  le pagine. Su uno schermo stretto viene prima di **Indietro**, **Home** ed **Esci**. Il
  **Mulettista**, che entra nella **Vista tablet**, installa l'app da qui.

## Android, e computer con Chrome o Edge

1. Apri il programma nel browser ed entra.
2. Premi **Installa app** (vedi [Dove si trova Installa app](#dove-si-trova-installa-app)).
3. Conferma nella finestra di installazione del browser.

L'icona di OilMill compare tra le app del telefono o del computer.

**Installa app** compare solo quando il browser può installare l'app: con HTTPS, e se l'app non è
già installata su quel dispositivo. Con i browser che non installano, per esempio Firefox sul
computer, **Installa app** non c'è: il programma funziona lo stesso nel browser.

## iPhone e iPad

1. Apri il programma in **Safari** ed entra.
2. Premi **Installa app**: si apre **Installa OilMill** con le istruzioni.
3. Tocca Condividi nella barra di Safari.
4. Scegli Aggiungi alla schermata Home.
5. Riapri il programma dall'icona sulla schermata Home, non da Safari.

Su iPhone e iPad le notifiche push arrivano solo all'app aperta dalla schermata Home, con iOS 16.4 o
successivo.

## La prima apertura

La prima volta l'app si scarica sul dispositivo, circa 6-9 MB: aprila con la rete. Da lì in poi,
se la rete cade, il programma si riapre lo stesso in stato offline, con i dati già letti e le
operazioni in attesa (vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

Il manuale invece non si apre senza rete: serve il server del frantoio.

## Gli aggiornamenti

Quando il tecnico aggiorna il programma sul server, l'app lo scopre da sola e mostra **Nuova
versione disponibile**: appena legge dal server che la versione è cambiata, al più tardi entro
un'ora o quando la riporti in primo piano. Vale anche nel browser, senza l'app installata: lì
**Aggiorna** ricarica la pagina. La versione in uso è l'ultima riga del **Menu utente**.

1. Premi **Aggiorna**. L'app si ricarica con la versione nuova.

Mentre ci sono operazioni in invio il pulsante è disattivato e dice **Invio in corso…**: aspetta
qualche secondo, le operazioni in attesa non si perdono.

Se dopo l'aggiornamento una pagina non si apre, l'app si ricarica da sola una volta. Se non basta,
il riquadro d'errore offre **Ripara l'app**: vedi
[Se l'app non si avvia dopo un aggiornamento](/manuale/per-iniziare/senza-rete/#se-lapp-non-si-avvia-dopo-un-aggiornamento).

## Disinstallare

Si disinstalla come ogni app del dispositivo (su Android tieni premuta l'icona, sul computer dal
menu dell'app). I dati restano sul server. Prima di disinstallare controlla che non ci siano operazioni in
attesa di invio.

## Problemi frequenti

**Né nel Menu utente né nel Menu della vista a schermo intero c'è «Installa app».** L'app è già
installata, oppure il browser non la installa, oppure l'indirizzo è in `http://`.

**Su iPhone le notifiche non si attivano.** Il programma è aperto da Safari: aggiungilo alla
schermata Home e riaprilo dall'icona.

**«Nuova versione disponibile» non sparisce.** Premi **Aggiorna**. Se il pulsante dice
**Invio in corso…**, aspetta che le operazioni in attesa siano partite.

**Dopo un aggiornamento compare «L'interfaccia non è riuscita ad avviarsi».** Premi **Ricarica la
pagina**. Se il riquadro torna, premi **Ripara l'app**: l'app si scarica di nuovo sul dispositivo,
come alla [prima apertura](#la-prima-apertura), e le operazioni in attesa restano. Poi riattiva le
notifiche push con **Attiva** nella scheda **Notifiche su questo dispositivo**.

**Nel riquadro d'errore non c'è «Ripara l'app».** Il dispositivo è senza rete, il server web
dell'app non risponde entro 3 secondi, oppure l'indirizzo è in `http://` e il dispositivo non tiene una copia
dell'app. Riprova quando la rete e il server rispondono; in `http://` usa **Ricarica la pagina**.

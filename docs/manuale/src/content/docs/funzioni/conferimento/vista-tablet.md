---
title: Vista tablet
description: L'elenco dei clienti per il tablet e il muletto, con la ricerca, la nuova pesata di un cliente, lo schermo intero e la modalità touch.
sidebar:
  order: 5
---
<!-- uc: UC-CON-01, UC-MOL-02 -->


La **Vista tablet** è l'elenco dei clienti pensato per lo scarico e la sala: si cerca un
cliente in pochi tocchi e, per chi registra le pesate, si apre la sua pesata. È la pagina iniziale
del **Mulettista**; la usano anche il **Tablet** e il personale d'ufficio. Dal menu, in **Lavorazione**, apri **Vista tablet**.

<!-- screenshot: tablet-customers | /tablet_customers | forklift | Vista tablet a schermo intero con la ricerca e il pulsante Nuova pesata -->

![Vista tablet a schermo intero con la ricerca e il pulsante Nuova pesata](../../../../assets/screenshot/tablet-customers.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Vista tablet** e cercare i clienti | sì | sì | sì | sì | sì | — |
| **Nuova pesata** per un cliente | sì | sì | sì | — | sì | — |
| Creare o modificare un cliente (pagina [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)) | sì | sì | sì | — | — | — |

## Cosa mostra

L'elenco contiene tutti i clienti dell'anagrafica, in ordine di codice. Le colonne sono tre:
**Codice**, **Cliente** e **Comune/Prov.** (comune e provincia).

Codice fiscale, partita IVA, telefoni, email e indirizzo non compaiono, per nessun ruolo: lo
schermo di un tablet allo scarico lo vedono in molti. Al **Tablet** e al **Mulettista** il server
manda del cliente solo numero, nome, comune e provincia: gli altri dati non arrivano sul
dispositivo.

**Ultimo aggiornamento: …** dice l'ora in cui sono stati letti i dati. L'elenco si aggiorna da solo quando
qualcuno crea o modifica un cliente e comunque ogni minuto. Se il server non risponde, l'elenco
resta quello dell'ultimo caricamento, con l'ora e un messaggio di errore con **Riprova**.

## Cercare un cliente

1. Nel campo di ricerca scrivi una o più parole: codice, nome, comune o provincia. Maiuscole e
   accenti non contano. Il codice fiscale, la partita IVA e il telefono non si cercano da qui.
2. L'elenco si riordina per pertinenza: prima chi corrisponde nel codice, poi nel nome, poi nel
   comune e nella provincia. Un cliente che corrisponde a più parole sale in cima.
3. Per restringere usa il filtro **Provincia**.

Esempio: con «prova 12» vengono prima i clienti di nome Prova che hanno 12 nel codice. Il testo
cercato non finisce nell'indirizzo della pagina.

Se una notifica riguarda un cliente, toccandola la riga del cliente si evidenzia per 6 secondi.

## Registrare una pesata per un cliente

1. Trova il cliente.
2. Premi **Nuova pesata** sulla sua riga.
3. Si apre la pagina **Pesate** con **Nuova pesata manuale** e il cliente già scelto.
   Prosegui come in [Registrare una pesata a mano](/manuale/funzioni/conferimento/pesate/#registrare-una-pesata-a-mano).

Il **Tablet** non registra pesate: per lui l'elenco serve a trovare il cliente, per esempio per
riconoscerlo in coda.

## Lo schermo intero

**Vista tablet** e **Vista pubblica** sono viste a schermo intero: al posto del menu normale hanno
solo questi comandi:

- **Indietro** e **Home**, che riporta alla pagina iniziale del ruolo;
- **Menu**, con le altre pagine che il ruolo può aprire e, se il dispositivo può installare l'app,
  **Installa app** (vedi [Installare l'app](/manuale/per-iniziare/installare-app/));
- **Annulla ultima azione** (sul telefono **Annulla**) e lo stato della rete;
- **Esci**.

Su uno schermo stretto **Indietro**, **Home** ed **Esci** sono dentro **Menu**, dopo le pagine e
**Installa app**.

La vista si apre a schermo intero se nelle preferenze personali è attivo **Schermo intero
automatico sulle viste tablet e pubblica**. È attivo all'inizio per **Tablet**, **Mulettista** e
**Visualizzatore**, spento per il personale d'ufficio, che apre la vista dentro la pagina normale.
Le preferenze sono descritte in [Muoversi nel programma](/manuale/per-iniziare/interfaccia/).

## La modalità touch

La **Modalità touch**, nel **Menu utente**, ingrandisce pulsanti e campi e non nasconde niente nei
suggerimenti a comparsa, che sul tablet non si vedono. Vale per il dispositivo, non per la
persona:

- **Automatica**: si accende da sola sugli schermi a sfioramento;
- **Sempre attiva**: per un computer con lo schermo a sfioramento che il programma non riconosce;
- **Disattivata**.

In modalità touch le schede di pesata, assegnazione del cliente e completamento della molitura si
aprono a tutto schermo e i campi non aprono la tastiera da soli: la tastiera compare solo quando
tocchi un campo.

## Problemi frequenti

**Il pulsante Nuova pesata non c'è.** Il tuo ruolo non registra pesate: succede con il
**Tablet**.

**Il cliente non è nell'elenco.** Non è ancora in anagrafica. Il **Mulettista** registra la pesata
e crea il cliente al volo con **Nuovo cliente rapido** (vedi
[Pesate](/manuale/funzioni/conferimento/pesate/#associare-il-cliente)); l'ufficio completa poi la
scheda.

**Non trovo il cliente con il codice fiscale o il telefono.** La vista tablet cerca solo per
codice, nome, comune e provincia. Cerca il cliente per nome o codice. Il personale d'ufficio
cerca per codice fiscale, partita IVA o telefono nella pagina
[Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/#cercare-un-cliente).

**Non trovo il menu delle altre pagine.** Sei nella vista a schermo intero: usa **Menu**, oppure
**Home** o **Indietro** per uscire dalla vista.

**L'elenco non si aggiorna.** Controlla **Ultimo aggiornamento: …** e la rete del tablet. Premi
**Riprova** se compare l'errore.

## Vedi anche

- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Muoversi nel programma](/manuale/per-iniziare/interfaccia/)
- [Guida del Mulettista](/manuale/ruoli/mulettista/) e [Guida del Tablet](/manuale/ruoli/tablet/)

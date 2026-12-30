---
title: Amministratore
description: "Il ruolo Amministratore: tutto il lavoro d'ufficio più listino, correzioni, annulli, regole, utenti e impostazioni del frantoio."
sidebar:
  order: 4
---

Il ruolo **Amministratore** fa tutto ciò che fa l'**Ufficio** (vedi la [guida dell'ufficio](/manuale/ruoli/ufficio/))
e in più le operazioni che correggono o annullano ciò che è già stato registrato, i prezzi e la
configurazione del frantoio. Di solito è il titolare o chi ne fa le veci.

## Cosa vedi in più dell'ufficio

Nel menu, oltre alle pagine dell'ufficio: **Utenti**, **Regole amministrative** e
**Modelli di notifica**. In **Impostazioni** vedi e modifichi anche le sezioni del frantoio.
Vedi la [panoramica dell'amministrazione](/manuale/amministrazione/).

## Cosa fai solo tu

| Area | Operazioni | Dove |
|---|---|---|
| Clienti | unire un cliente doppio in quello da tenere | [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/#unire-un-cliente-doppio) |
| Pesate | modificare o cancellare una pesata validata; annullare una validazione dopo 15 minuti | [Pesate](/manuale/funzioni/conferimento/pesate/) |
| Prezzi | modificare il listino, riaprire gli addebiti chiusi, ricalcolare i ricavi | [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/), [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/) |
| Pagamenti | annullare un pagamento, concordare una scadenza, avviare la scansione della riconciliazione | [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/), [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/) |
| Documenti | annullare documenti fiscali, DDT e fatture elettroniche; fatturare partite già certificate | [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/), [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) |
| Olio e botti | dismettere una botte, gestire i formati del confezionamento | [Botti](/manuale/funzioni/molitura/botti/), [Confezionamento](/manuale/funzioni/prodotto/confezionamento/) |
| SIAN | ricostruire le operazioni, revocare una classificazione | [Registro SIAN](/manuale/funzioni/sian/registro/) |
| Sottoprodotti | annullare una vendita, classificare gli articoli | [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/) |
| HACCP | gli attestati di formazione | [HACCP](/manuale/funzioni/sottoprodotti/haccp/) |
| Acquisti | contratti, prezzi e approvazione delle valutazioni | [Acquisti](/manuale/funzioni/conto-proprio/acquisti/) |
| Cooperativa | libro soci, piani di liquidazione, acconti, ristorni | [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/) |
| Configurazione | utenti, impostazioni del frantoio, regole amministrative, modelli di notifica | [Amministrazione](/manuale/amministrazione/) |

## Le operazioni che puoi affidare all'ufficio

Per impostazione predefinita alcune operazioni sono degli amministratori, ma nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/) puoi estenderle a
tutto il personale d'ufficio:

- le correzioni dell'olio;
- le rettifiche di giacenza;
- la chiusura della riconciliazione;
- la conferma delle registrazioni SIAN;
- l'annullo dei pagamenti ai fornitori;
- l'annullo delle vendite al banco.

Prima di farlo considera che queste operazioni cambiano dati già usati in registri e documenti.

## Ogni settimana e a fine campagna

- Controlla nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) le operazioni sensibili:
  correzioni, annulli, modifiche di pesate validate. Gli eventi della cooperativa, delle fatture
  per conto dei soci e dei pagamenti ai soci li vedete solo tu e il Superuser, non l'ufficio, che
  vede solo quelli dei conferimenti.
- Verifica che il [Registro SIAN](/manuale/funzioni/sian/registro/) non abbia registrazioni
  scadute e che la [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
  non abbia punti aperti da giorni.
- Prima del 1° luglio leggi [Campagna](/manuale/amministrazione/campagna/).
- Chiedi al tecnico di verificare che i backup funzionino: vedi
  [Backup e ripristino](/manuale/installazione/backup-e-ripristino/).

## Cosa resta al Superuser

La pagina **Configurazione** (bilancia, SSO, canali email e SMS), la gestione degli altri superuser
e i codici SIAN. Nome, logo e colori del frantoio li cambi anche tu, in
[Impostazioni](/manuale/amministrazione/impostazioni/#branding-del-frantoio). Vedi la [guida del superuser](/manuale/ruoli/superuser/).

---
title: Ufficio
description: La giornata di chi lavora in ufficio con il ruolo Ufficio, dall'arrivo delle olive al ritiro dell'olio e ai registri.
sidebar:
  order: 1
---

Il ruolo **Ufficio** è quello di chi accoglie i clienti, segue pesate, coda e molitura,
incassa e tiene i registri. Vede quasi tutto il programma; le eccezioni sono elencate in
fondo alla pagina.

## Cosa vedi quando entri

Entri nella **Dashboard**, con le cose da guardare oggi: scadenze SIAN, crediti scaduti,
correzioni da confermare, stato dei dispositivi. Vedi [Dashboard](/manuale/funzioni/controllo/dashboard/).

Nel menu hai tutte le pagine delle sezioni **Lavorazione**, **Clienti e vendite**,
**Cantina e produzione** e **Amministrazione** (il **Listino** in sola lettura); della sezione
**Sistema** hai **Registro attività** e **Impostazioni**. Le sezioni sono descritte in
[Muoversi nel programma](/manuale/per-iniziare/interfaccia/#il-menu).

## La giornata tipo

### All'apertura

1. Guarda la [Dashboard](/manuale/funzioni/controllo/dashboard/): registrazioni SIAN in
   scadenza, crediti scaduti, dispositivi che non rispondono.
2. Controlla le [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/) del giorno.

### Quando arriva un cliente

1. Se è nuovo, crealo in [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/): codice
   fiscale o partita IVA, recapiti, consensi per gli avvisi. Prima cercalo per codice fiscale o
   partita IVA: se ha già due schede, chiedi a un amministratore di unirle. Per ogni cliente
   della campagna compila anche il profilo di conformità, con la destinazione dell'olio e il fascicolo
   aziendale: vedi [Autoconsumo](/manuale/funzioni/sian/autoconsumo/#compilare-il-profilo-di-conformità-del-cliente).
2. Le olive vengono pesate dalla bilancia o dal muletto, oppure registri la pesata a mano.
   Assegna ogni pesata al cliente e validala: vedi [Pesate](/manuale/funzioni/conferimento/pesate/).
   Se dopo **Valida** compare **Prezzo scritto a mano mantenuto**, la pesata ha un prezzo scritto a
   mano diverso dal listino del cliente. Se deve valere il listino, annulla la validazione entro 15
   minuti e premi **Torna al prezzo del listino** nella scheda della pesata, oppure chiedi a un
   amministratore. Vedi [Tornare al prezzo del listino](/manuale/funzioni/conferimento/pesate/#tornare-al-prezzo-del-listino).
3. Stampa la ricevuta con il QR: il cliente lo usa per seguire la sua partita. Vedi
   [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/).
4. Metti in coda le pesate del cliente con **Inserisci in coda**, oppure dalla coda con **Accoda**.
   Se il cliente ha già in coda una partita che può riceverle, il programma chiede in quale partita
   vanno, oppure se crearne una nuova.
   Vedi [Mettere una pesata in coda](/manuale/funzioni/conferimento/pesate/#mettere-una-pesata-in-coda)
   e [Coda](/manuale/funzioni/conferimento/coda/).

### Durante la molitura

1. Segui la [Coda](/manuale/funzioni/conferimento/coda/): le partite passano da **In coda** a
   **In molitura** a **Pronta**. Con più linee attive, all'avvio scegli la linea della partita.
2. A fine molitura registra l'olio e la sua destinazione: vedi
   [Molitura](/manuale/funzioni/molitura/molitura/) e [Botti](/manuale/funzioni/molitura/botti/).
3. Avvisa il cliente che l'olio è pronto: vedi
   [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/).

### Al ritiro

1. Controlla gli addebiti della partita (molitura, servizi, molenda): vedi
   [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/).
2. Registra il pagamento: vedi
   [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/).
3. Emetti il documento: vedi [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
   e [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).
4. Segna la partita come **Ritirata** nella [Coda](/manuale/funzioni/conferimento/coda/).

### A fine giornata

1. Controlla gli incassi in [Ricavi](/manuale/funzioni/controllo/ricavi/) e, se vendi al
   banco, fai la chiusura giornaliera in [Banco](/manuale/funzioni/vendite/banco/).
2. Rivedi le bozze del [Registro SIAN](/manuale/funzioni/sian/registro/): le registrazioni
   vanno fatte entro 6 giorni.
3. Registra produzione e uscite dei sottoprodotti: vedi
   [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/) e
   [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/).

### Quando serve

- Imbottigliare: [Confezionamento](/manuale/funzioni/prodotto/confezionamento/) e
  [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/).
- Campioni e analisi: [Qualità](/manuale/funzioni/molitura/qualita/).
- Registri HACCP: [HACCP](/manuale/funzioni/sottoprodotti/haccp/).
- Acquisti di olive e olio del frantoio: [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).
- Quadrature tra incassi, documenti e registri: [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/).

## Cosa non puoi fare

Queste operazioni sono degli amministratori. Se ti servono, chiedi a chi ha il ruolo
**Amministratore** o **Superuser**.

- Modificare il listino e riaprire gli addebiti chiusi.
- Modificare o cancellare una pesata validata; annullare una validazione dopo 15 minuti.
- Annullare pagamenti, documenti fiscali, DDT, fatture elettroniche e vendite di sottoprodotti.
- Unire due schede dello stesso cliente.
- Vedere nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) gli eventi della cooperativa, delle fatture per conto dei soci e dei pagamenti ai soci.
- Gestire il libro soci e le liquidazioni della cooperativa. Con le funzioni della cooperativa
  accese è il libro soci a decidere chi è **Socio**: dalla scheda del cliente non si cambia.
- Cambiare impostazioni del frantoio, regole amministrative, modelli di notifica e utenti.

Alcune operazioni, come le rettifiche di giacenza, le correzioni dell'olio, la conferma delle
registrazioni SIAN, la chiusura della riconciliazione e l'annullo dei pagamenti ai fornitori e
delle vendite al banco, sono degli amministratori ma il titolare
può affidarle anche all'ufficio nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/).
L'elenco completo è in [Permessi per ruolo](/manuale/riferimento/permessi/).

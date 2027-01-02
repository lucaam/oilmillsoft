---
title: Permessi per ruolo
description: La matrice completa - quali pagine vede ogni ruolo, quali azioni può fare, le azioni che seguono le Regole amministrative e le restrizioni del server per stato del dato.
sidebar:
  order: 1
---

Questa pagina elenca chi vede cosa e chi può fare cosa nel programma. Il programma nasconde i pulsanti che un ruolo non può usare, ma il controllo vero lo fa il server: una richiesta di un ruolo non ammesso viene rifiutata con "Permessi insufficienti per questa operazione." anche se arriva da fuori dalla pagina.

Come si assegnano i ruoli è in [Utenti e ruoli](/manuale/amministrazione/utenti/).

## Ruoli e gruppi

| Ruolo | Nome tecnico |
|---|---|
| **Superuser** | `superuser` |
| **Amministratore** | `admin` |
| **Ufficio** | `office` |
| **Tablet** | `tablet` |
| **Mulettista** | `forklift` |
| **Visualizzatore** | `viewer` |

Nelle tabelle i ruoli sono raggruppati così:

| Gruppo | Ruoli |
|---|---|
| amministratori | Superuser, Amministratore |
| personale d'ufficio | Superuser, Amministratore, Ufficio |
| ufficio e Tablet | Superuser, Amministratore, Ufficio, Tablet |
| ufficio e Mulettista | Superuser, Amministratore, Ufficio, Mulettista |
| tutti | i sei ruoli |

Un account disattivato non entra e non fa nulla, qualunque sia il ruolo.

## Pagina iniziale

| Ruolo | Pagina che si apre dopo l'accesso |
|---|---|
| Superuser, Amministratore, Ufficio | **Dashboard** |
| Tablet | **Coda** |
| Mulettista | **Vista tablet** |
| Visualizzatore | **Impostazioni** |

Chi apre la **Dashboard** senza poterla vedere viene portato alla propria pagina iniziale.

## Pagine

S = Superuser, A = Amministratore, U = Ufficio, T = Tablet, M = Mulettista, V = Visualizzatore.

| Voce di menu | Percorso | S | A | U | T | M | V |
|---|---|---|---|---|---|---|---|
| **Dashboard** | `/dashboard` | sì | sì | sì | — | — | — |
| **Statistiche** | `/stats` | sì | sì | sì | — | — | — |
| **Clienti** | `/customers` | sì | sì | sì | — | — | — |
| **Acquisti** | `/purchases` | sì | sì | sì | — | — | — |
| **Soci** | `/cooperative` | sì | sì | sì | — | — | — |
| **Autoconsumo** | `/self_use` | sì | sì | sì | — | — | — |
| **Pesate** | `/weighings` | sì | sì | sì | — | sì | — |
| **Botti** | `/tanks` | sì | sì | sì | — | — | — |
| **Qualità** | `/quality` | sì | sì | sì | — | — | — |
| **Confezionamento** | `/bottling` | sì | sì | sì | — | — | — |
| **Prodotto finito** | `/products` | sì | sì | sì | — | — | — |
| **Sottoprodotti** | `/byproducts` | sì | sì | sì | — | — | — |
| **HACCP** | `/haccp` | sì | sì | sì | — | — | — |
| **Coda** | `/queue` | sì | sì | sì | sì | — | — |
| **Prenotazioni** | `/bookings` | sì | sì | sì | sì | — | — |
| **Registro attività** | `/audit` | sì | sì | sì | — | — | — |
| **Vista tablet** | `/tablet_customers` | sì | sì | sì | sì | sì | — |
| **Vista pubblica** | `/public_queue` | sì | sì | sì | sì | sì | sì |
| **Impostazioni** | `/settings` | sì | sì | sì | sì | sì | sì |
| **Ricavi di oggi** | `/revenue_today` | sì | sì | sì | — | — | — |
| **Listino** | `/price_list` | sì | sì | sì | — | — | — |
| **Crediti aperti** | `/credits` | sì | sì | sì | — | — | — |
| **Fatture elettroniche** | `/einvoices` | sì | sì | sì | — | — | — |
| **Banco** | `/retail` | sì | sì | sì | — | — | — |
| **Riconciliazione** | `/reconciliation` | sì | sì | sì | — | — | — |
| **Registro SIAN** | `/sian_registry` | sì | sì | sì | — | — | — |
| **Modelli di notifica** | `/notification_templates` | sì | sì | — | — | — | — |
| **Regole amministrative** | `/admin_policies` | sì | sì | — | — | — | — |
| **Utenti** | `/users` | sì | sì | — | — | — | — |
| **Configurazione** | `/administration` | sì | — | — | — | — | — |

Dentro **Impostazioni** le sezioni del frantoio sono solo degli amministratori; gli altri vedono le proprie preferenze. Dentro **Soci** il libro soci e le liquidazioni sono solo degli amministratori.

Il server dà alcune letture ridotte anche a ruoli che non vedono la pagina, perché servono altrove: l'elenco dei clienti al tablet e al mulettista (per la vista tablet, le pesate e la coda) con solo numero, nome, comune e provincia, le botti al tablet in forma ridotta (per la destinazione dell'olio), le regole amministrative all'ufficio (per applicarle).

## Azioni

Ogni azione ha un nome tecnico (la "capability"), lo stesso nel programma e nel server. Le azioni con «Regola» seguono un campo delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/#i-ruoli-configurabili): per impostazione predefinita sono degli amministratori, e il titolare può allargarle al personale d'ufficio.

### Pesate e conferimento

| Capability | Azione | Chi |
|---|---|---|
| `weighings.manage` | Registrare una pesata, assegnare il cliente, correggere i pesi di una pesata non validata, validarla, metterla in coda scegliendo la partita | ufficio e Mulettista |
| `weighings.price` | Prezzi delle pesate, eliminazione di una pesata non validata, nuovo link QR della ricevuta | personale d'ufficio |
| `weighings.edit_validated` | Correggere i pesi di una pesata validata (fino alla molitura) o eliminarla | amministratori |
| `weighings.invalidate` | Annullare la validazione di una pesata | personale d'ufficio, poi solo amministratori (vedi sotto) |
| `receipt.print` | Stampare la ricevuta della pesata | ufficio e Mulettista |
| `provenance.edit` | Provenienza della pesata: cultivar, terreni, certificazioni | ufficio e Mulettista, ristretto per stato |
| `customer_document.edit` | Documento di trasporto del cliente sulla pesata | ufficio e Mulettista, ristretto per stato |
| `cultivars.write` | Elenco delle cultivar | amministratori |

### Coda e prenotazioni

| Capability | Azione | Chi |
|---|---|---|
| `queue.manage` | Inserire in coda, cambiare stato, rimuovere, registrare i litri, scegliere la linea all'avvio e in **Avanza…**, con più linee attive | ufficio e Tablet |
| `milling.destination` | Destinazione dell'olio a fine molitura (T0A o T0B, botte) | ufficio e Tablet |
| `queue.notify_customer` | Avvisi email e SMS al cliente («olio pronto») | personale d'ufficio |
| `booking.read` | Vedere calendari, fasce orarie e prenotazioni | ufficio e Tablet |
| `booking.manage` | Calendari, chiusure, confermare o annullare una prenotazione, nuovo link | personale d'ufficio |
| `booking.checkin` | Accettare all'arrivo una prenotazione, che diventa partita | ufficio e Tablet; creare un nuovo cliente o registrare il consenso all'accettazione: personale d'ufficio |
| `booking.policy` | Regole delle prenotazioni | amministratori |

### Clienti, listino e addebiti

| Capability | Azione | Chi |
|---|---|---|
| `customers.manage` | Anagrafica dei clienti, consenso agli avvisi; lo stato di socio solo con la cooperativa spenta | personale d'ufficio |
| `customers.merge` | Unire un cliente doppio in quello da tenere: pesate, partite, crediti, profili di conformità e prenotazioni passano, il doppione viene eliminato | amministratori |
| `offline.customer_ops` | Creare o modificare clienti senza rete | personale d'ufficio |
| `reminders.opt_out` | Registrare l'opposizione del cliente ai riepiloghi di pagamento | personale d'ufficio |
| `price_list.write` | Listini e loro voci | amministratori |
| `charges.edit` | Addebiti della partita | personale d'ufficio |
| `charges.reopen` | Riaprire gli addebiti chiusi | amministratori |
| `delivery.record` | Consegna dell'olio, molenda, annullamento della consegna | personale d'ufficio |
| `revenue.reprice` | Cambiare il prezzo delle pesate validate (**Ricavi di oggi**) | amministratori |
| `campaign_stats.read` | Statistiche per campagna | personale d'ufficio |

### Pagamenti, documenti e riconciliazione

| Capability | Azione | Chi |
|---|---|---|
| `credits.read` | Vedere crediti e importi | personale d'ufficio |
| `payments.write` | Registrare e imputare un incasso, imputare un acconto alla partita scelta, togliere un'imputazione | personale d'ufficio |
| `payments.void` | Stornare un incasso | amministratori |
| `credits.remind` | Inviare i riepiloghi di pagamento e vedere quelli inviati | personale d'ufficio |
| `credits.agree_due` | Scadenza concordata di un credito, con la nota | amministratori |
| `credits.policy` | Regole di crediti e incassi | amministratori |
| `fiscal_documents.write` | Registrare, collegare e scollegare documenti fiscali, anche dal credito di una partita (**Collega un documento**) | personale d'ufficio |
| `fiscal_documents.void` | Annullare un documento fiscale | amministratori |
| `fiscal_documents.confirm` | Confermare un documento di tipo «altro» | amministratori |
| `reconciliation.read` | Vedere la riconciliazione | personale d'ufficio |
| `reconciliation.close` | Chiudere i punti aperti | Regola **Chi chiude i punti** |
| `reconciliation.scan` | Lanciare a mano il controllo della riconciliazione | amministratori |

Tablet, Mulettista e Visualizzatore non vedono mai importi né crediti.

### Autoconsumo, olio e giacenze

| Capability | Azione | Chi |
|---|---|---|
| `compliance.read` | Posizione di autoconsumo e fascicolo dei clienti | personale d'ufficio |
| `compliance.write` | Aggiornare la posizione del cliente nella campagna | personale d'ufficio |
| `compliance.policy` | Regole di conformità, resa della campagna, vedere le soglie di legge | amministratori |
| `thresholds.create` | Nuova versione datata di una soglia di legge, anche il primo valore di una percentuale di compensazione **Da impostare** | amministratori |
| `thresholds.write` | Correggere una versione di una soglia | Superuser |
| `oil.correct` | Chiedere, approvare e rifiutare una correzione dell'olio misurato | Regola **Chi corregge** |
| `stock.read` | Giacenze, movimenti delle botti, estratto del deposito del cliente | personale d'ufficio |
| `stock.move` | Travasi e ritiri dal deposito | personale d'ufficio |
| `stock.adjust` | Perdite, giacenze iniziali e storni di movimenti (anche di lotti, sottoprodotti, sansa, acque, spandimento, prodotto finito); omaggi e rotture delle confezioni; la sansa delle moliture senza percentuale. La misura delle acque di una molitura la storna anche chi ha `byproducts.pomace`, finché la molitura non è in un'operazione SIAN confermata o inviata | Regola **Possono rettificare** |
| `stock.admin` | Ritirare una botte, regole delle giacenze | amministratori |

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 67): l'Ufficio storna la misura delle acque fino alla conferma SIAN della molitura (e88818c8; views/pomace.py:52-59, services/vegetation_water.py:548-554). -->

### Confezionamento e prodotto finito

| Capability | Azione | Chi |
|---|---|---|
| `bottling.read` | Vedere richieste e lotti di confezionamento | personale d'ufficio |
| `bottling.write` | Richieste, lotti (TL), chiusura e annullamento delle richieste | personale d'ufficio |
| `ddt.issue` | Emettere e stampare un DDT | personale d'ufficio |
| `ddt.void` | Annullare un DDT | amministratori |
| `formats.write` | Formati delle confezioni | amministratori |
| `bottling.policy` | Regole del confezionamento | amministratori |
| `labels.write` | Dati in etichetta degli articoli, testi, modelli, TMC e valori massimi alla TMC dei lotti | personale d'ufficio; segnare un testo come verificato: amministratori |
| `labels.print` | Stampare le etichette | personale d'ufficio |
| `labels.policy` | Regole delle etichette | amministratori |

### Registro SIAN

| Capability | Azione | Chi |
|---|---|---|
| `sian.read` | Registro, invii e scadenze | personale d'ufficio |
| `sian.edit` | Documento e note di una bozza, codice SIAN del cliente, classificazione e certificazione dell'olio | personale d'ufficio |
| `sian.confirm` | Confermare, ritirare, scartare, rettificare, registrare a mano; generare e scaricare il file; registrare caricamento ed esito | Regola **Chi conferma** |
| `sian.codes` | Codici delle operazioni SIAN | Superuser |
| `sian.rebuild` | Ricostruire le bozze | amministratori |
| `sian.classify_reverse` | Stornare una classificazione o una certificazione | amministratori |
| `sian.policy` | Regole del registro SIAN | amministratori |

### Sottoprodotti, sansa e spandimento

| Capability | Azione | Chi |
|---|---|---|
| `byproducts.read` | Vedere sottoprodotti, sansa, acque, spandimento | personale d'ufficio |
| `byproducts.write` | Produzione e vendite dei sottoprodotti | personale d'ufficio |
| `byproducts.void` | Annullare una vendita di sottoprodotti | amministratori |
| `byproducts.classify` | Articoli e loro classificazione (art. 184-bis), regole dei sottoprodotti e della sansa | amministratori |
| `byproducts.pomace` | Registro della sansa (produzione, uscite, inventari) e acque di vegetazione; stornare la misura delle acque di una molitura finché la molitura non è in un'operazione SIAN confermata o inviata | personale d'ufficio |
| `spreading.write` | Piano di spandimento: terreni, comunicazioni, eventi | personale d'ufficio |
| `spreading.policy` | Regole dello spandimento | amministratori |

### Qualità e HACCP

| Capability | Azione | Chi |
|---|---|---|
| `quality.read` | Campioni, analisi, letture di temperatura, scadenze | personale d'ufficio |
| `quality.write` | Laboratori, panel, campioni, analisi, letture a mano, cartello della botte | personale d'ufficio |
| `quality.policy` | Regole della qualità, linee di lavorazione, rapporto di conservazione dei rapporti di prova | amministratori |
| `haccp.write` | Voci dei registri, non conformità, documenti di conformità | personale d'ufficio |
| `haccp.policy` | Regole HACCP, attivazione dei registri, riepilogo della conservazione | amministratori |
| `haccp.training` | Attestati di formazione, anche solo per vederli | amministratori |

### Fatture elettroniche e banco

| Capability | Azione | Chi |
|---|---|---|
| `einvoice.issue` | Bozze, generazione e invio delle fatture elettroniche, ricevute SdI | personale d'ufficio |
| `einvoice.void` | Nota di credito o scarto di una fattura rifiutata | amministratori |
| `einvoice.override` | Fatturare partite già certificate da un altro documento, con motivo; annullo o reso di un documento del registratore | amministratori |
| `einvoicing.policy` | Regole della fatturazione elettronica; numerazione da un altro programma (ultimo documento di una serie o dei DDT, progressivo dei file per lo SdI) | amministratori |
| `retail.sell` | Vendita al banco | personale d'ufficio |
| `retail.void` | Annullare una vendita, registrare un reso, rimettere in vendita, annullare una chiusura | Regola **Chi annulla e registra i resi** |
| `retail.policy` | Regole del banco | amministratori |

### Conto proprio e cooperativa

| Capability | Azione | Chi |
|---|---|---|
| `purchases.write` | Assunzioni di olive, acquisti e vendite di sfuso, documenti dei fornitori | personale d'ufficio |
| `purchases.prices` | Contratti e prezzi, approvazione della valorizzazione di un'assunzione | amministratori |
| `supplier_payments.write` | Pagamenti ai fornitori | personale d'ufficio; i pagamenti che liquidano un socio: amministratori |
| `supplier_payments.void` | Stornare un pagamento a un fornitore | Regola **Chi storna un pagamento a un fornitore**; se paga un socio, solo amministratori |
| `own_account.policy` | Regole del conto proprio | amministratori |
| `cooperative.members` | Libro soci, anche solo per vederlo | amministratori |
| `cooperative.settlement` | Piani di liquidazione, acconti, approvazione, ristorni; vedere le fatture «Per conto del socio» (serie AS), i loro documenti fiscali e i pagamenti che liquidano un socio, anche nel **Registro attività**; attivare o disattivare la serie AS, con un motivo (**Impostazioni**, sezione **Serie dei soci (AS)**) | amministratori |
| `cooperative.policy` | Regole della cooperativa | amministratori |

### Notifiche e amministrazione

| Capability | Azione | Chi |
|---|---|---|
| `staff_alerts.read` | Notifiche dell'ufficio | personale d'ufficio |
| `notifications.push` | Ricevere le notifiche push su un dispositivo ([Notifiche](/manuale/per-iniziare/notifiche/)) | personale d'ufficio, Tablet e Mulettista; mai il Visualizzatore |
| `notifications.policy` | Regole di notifiche e riepiloghi, compreso l'interruttore generale **Notifiche push** ([Regole amministrative](/manuale/amministrazione/regole-amministrative/#spegnere-le-notifiche-push)) | amministratori |
| `notice_templates.write` | Modelli di notifica: aggiungere quelli mancanti, modificare, accendere e spegnere | amministratori |
| `settings.operational` | Sezioni del frantoio in **Impostazioni**, compresi nome, logo e colori | amministratori |
| `users.manage_superusers` | Creare, modificare ed eliminare i superuser, assegnare il ruolo **Superuser** | Superuser |

### Integrazione impianti

| Capability | Azione | Chi |
|---|---|---|
| `plant.read` | Letture dell'impianto | personale d'ufficio (non ancora disponibile) |
| `plant.devices` | Dispositivi e tag dell'impianto | amministratori (non ancora disponibile) |
| `plant.policy` | Regole dell'integrazione impianti | amministratori (la scheda non c'è ancora) |

## Restrizioni del server

Oltre al ruolo, il server guarda lo stato del dato. Queste regole valgono anche per chi ha il permesso dell'azione.

### Pesate validate e non validate
- Una pesata non validata la modificano ufficio e Mulettista; il Mulettista non tocca il prezzo. La elimina il personale d'ufficio.
- Una pesata validata la modificano o eliminano solo gli amministratori: gli altri ricevono "Pesata validata: solo un amministratore può modificarla." o, per l'eliminazione, "Solo gli amministratori possono eliminare una pesata validata.". Il cliente di una pesata validata non si cambia.
- Una pesata del conto proprio con un'assunzione di olive non si elimina: si invalida.
- La validazione si annulla dall'ufficio entro 15 minuti dalla validazione; dopo, solo gli amministratori: "Annullare una validazione dopo 15 minuti spetta a un amministratore.". Una validazione senza ora registrata è solo degli amministratori.
- Il Mulettista valida le pesate e le mette in coda. Se il cliente ha una partita in coda che può ricevere la pesata, sceglie lui la partita o una partita nuova: la partita dello stesso giorno è già scelta, salvo che le Impostazioni dicano di chiedere all'operatore.
- Il server non manda i prezzi al Mulettista e rifiuta un prezzo scritto da lui.

### Provenienza e documento del cliente
- Prima della validazione: ufficio e Mulettista.
- Pesata validata: solo il personale d'ufficio; gli altri ricevono "Pesata validata: la provenienza la corregge l'ufficio." o "Pesata validata: il documento del cliente lo corregge l'ufficio.".
- Partita in molitura, pronta o ritirata: solo gli amministratori; gli altri ricevono "La partita è già in molitura: ... la corregge un amministratore.".
- Quando il tuo ruolo non può più correggere il documento del cliente, la pesata non offre l'azione.

### Clienti
- Il Tablet e il Mulettista leggono dei clienti solo numero, nome, comune e provincia, anche dentro pesate e partite. Cercano per numero, nome, comune o badge: la ricerca non guarda codice fiscale, partita IVA e telefoni, e un filtro su questi dati, sullo stato di socio o sulla qualità dei dati non trova nessuno.
- Il Mulettista crea un cliente solo assegnando una pesata, con nome e cognome: gli altri dati li completa l'ufficio.
- Con le funzioni della cooperativa accese, lo stato di socio si cambia solo dal libro soci: il server rifiuta il cambio dalla scheda del cliente con "Con la cooperativa attiva lo stato di socio si cambia dal libro soci.".
- Un cliente con pesate, partite o documenti non si elimina. Un doppione con documenti o registrazioni a suo nome, oltre a pesate, partite, crediti, profili di conformità e prenotazioni, non si unisce.
- Il suggerimento degli indirizzi (**Cerca indirizzo** nella scheda cliente) è solo del personale d'ufficio: il server rifiuta la ricerca di Tablet, Mulettista e Visualizzatore.

### Coda e ritiro
- Il Tablet fa tutte le operazioni della coda, compresi **Togli dalla coda** e l'annullamento.
- Nella pagina **Coda**, con più linee attive, la linea la scelgono il personale d'ufficio e il Tablet, all'avvio e in **Avanza…**. Con **Avanza…** una partita prenotata resta sulla linea della sua prenotazione, se è ancora attiva; la linea liberata dalla molitura completata va alla prima delle altre, se è ancora libera; le successive vanno sulla linea scelta, oppure restano senza linea con **Non indicata: nessuna linea registrata**. Una molitura senza linea la prende dalla prima lettura di temperatura a mano, che registra il personale d'ufficio.
- Una partita si toglie dalla coda solo prima della molitura.
- Con **Ritiro con saldo aperto** su **Blocca il tablet**, il Tablet non segna ritirata una partita con un importo da saldare; l'ufficio sì, con l'avviso.
- Una partita già consegnata non torna da ritirata a pronta: si annulla prima la consegna.
- Una partita con gli addebiti chiusi non si rimette in coda finché un amministratore non li riapre.
- La consegna dell'olio e il suo annullamento sono del personale d'ufficio, mai del Tablet.

### Botti e movimenti
- Creare una botte e modificarne i dati è del personale d'ufficio; ritirarla è degli amministratori.
- I movimenti nati da molitura, consegna, correzione o confezionamento non si stornano direttamente: si usa l'azione della loro origine.

### Conferme del registro SIAN
- Con **Quattro occhi su ogni riga: un secondo utente conferma** acceso, una conferma attende la conferma di un secondo utente diverso.
- La rettifica di una riga già inviata chiede per impostazione predefinita un secondo utente.
- Scaricare il file di invio segue la regola **Chi conferma**: non basta poter vedere il registro.

### Account degli utenti
- Un amministratore non gestisce gli account superuser e non assegna il ruolo **Superuser**: "Solo un superuser gestisce gli account superuser e il loro ruolo.".
- Nessuno cambia il proprio ruolo, si disattiva o si elimina.
- Un account che ha già lavorato (pesate, incassi, registrazioni) non si elimina: si disattiva.
- Deve restare sempre almeno un superuser attivo.

### Registro attività
- L'Ufficio vede gli eventi di tutte le aree, tranne quelli della cooperativa (libro soci, quote, impegni, piani di liquidazione, acconti, ristorni), che vedono solo gli amministratori. Dei conferimenti dei soci vede **Conferimento registrato** e **Conferimento o servizio scelto sulla pesata**, perché li registra e li legge con `purchases.write`.
- Chi non ha `cooperative.settlement` non vede nemmeno gli eventi di una fattura per conto di un socio, del suo documento fiscale, di un pagamento che liquida un socio, né un altro evento che nomina un socio o una sua liquidazione.
- Un'area nuova, che il programma non ha ancora assegnato, la vede solo il Superuser.
- Il filtro **Tipo evento** offre i tipi degli eventi già registrati che il ruolo vede, senza contare gli eventi tecnici oltre la conservazione. Se il programma non riesce a leggerli, offre l'elenco completo: per un tipo che il ruolo non vede la tabella resta vuota. Vedi [Registro attività](/manuale/funzioni/controllo/registro-attivita/#chi-può-fare-cosa).

### Dispositivi
- Bilancia, muletto e sonde entrano con il proprio token e scrivono solo i propri dati: vedi [Dispositivi](/manuale/amministrazione/dispositivi/).

## Vedi anche

- [Utenti e ruoli](/manuale/amministrazione/utenti/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- Le guide per ruolo: [Ufficio](/manuale/ruoli/ufficio/), [Tablet](/manuale/ruoli/tablet/), [Mulettista](/manuale/ruoli/mulettista/), [Amministratore](/manuale/ruoli/amministratore/), [Superuser](/manuale/ruoli/superuser/), [Visualizzatore](/manuale/ruoli/visualizzatore/)

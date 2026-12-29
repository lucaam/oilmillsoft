---
title: Registro attività
description: Il registro di chi ha fatto cosa e quando - cosa contiene, come cercare, come annullare un'operazione della coda, per quanto tempo si conserva e cosa non registra mai.
sidebar:
  order: 4
---
<!-- uc: UC-CTR-03 -->


La pagina **Registro attività** è il registro del programma: ogni creazione, modifica, conferma, storno e cancellazione fatta da una persona, da un dispositivo o dal programma stesso, con l'operatore e l'ora. Serve a ricostruire una giornata, a capire chi ha cambiato un dato e ad annullare un'operazione sbagliata della coda. La usa il personale d'ufficio.

Dal menu, in **Sistema**, apri **Registro attività**.

<!-- screenshot: audit-elenco | /audit | office | Elenco dei movimenti con evento, tipo, operatore e data -->

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet, Mulettista, Visualizzatore |
|---|---|---|---|---|
| Vedere i movimenti | sì | sì | sì | no |
| Annullare un evento della coda | sì | sì | sì | no |
| Cambiare per quanto tempo si conservano | sì | sì | no | no |

## Cosa registra

Ogni riga è un evento, con quattro colonne:

| Colonna | Contenuto |
|---|---|
| **Evento** | La descrizione: per esempio "Cliente modificato 345" o "Partita #12: In coda → In molitura". Per gli eventi senza una descrizione propria, il nome del tipo. |
| **Tipo** | Il tipo di evento, per esempio **Regole amministrative modificate**. |
| **Operatore** | Lo username di chi ha agito, o del dispositivo (`device-scale`, `device-forklift`). "—" per le operazioni del programma stesso (attività notturne, avvio) e per quelle anonime delle pagine pubbliche. |
| **Data** | Giorno e ora, all'ora italiana. |

Il registro copre tutte le aree. Tra gli eventi più utili:
- clienti: creazione, modifica, consenso agli avvisi, termini di pagamento;
- pesate: registrazione, modifica (con i campi cambiati), assegnazione del cliente, validazione, annullamento della validazione, eliminazione;
- coda: inserimento, cambi di stato, rimozione, consegna e loro annullamenti;
- olio e giacenze: olio registrato, correzioni dell'olio, movimenti di botte, storni;
- denaro: addebiti, incassi, imputazioni, storni, documenti fiscali, riepiloghi di pagamento richiesti, riprezzature;
- registri: SIAN (bozze, conferme, rettifiche, esportazioni, esiti), sansa, acque, spandimento con le versioni delle regole regionali (**Nuova versione delle regole di spandimento**), HACCP, qualità;
- fatture elettroniche: bozze, generazione, invio, ricevute dello SdI, e le due impostazioni della numerazione, **Punto di partenza della numerazione delle fatture impostato** (anche per i DDT) e **Progressivo d'invio allo SdI impostato**. Le imposta un amministratore dalle **Impostazioni**: vedi [Riprendere la numerazione da un altro programma](/manuale/funzioni/vendite/fatture-elettroniche/#riprendere-la-numerazione-da-un-altro-programma);
- amministrazione: utenti (creazione, ruolo, attivazione, password reimpostata, eliminazione), accessi SSO, regole amministrative, soglie normative, impostazioni, modelli di notifica, dispositivi attivati o disattivati;
- file: archiviazione e scaricamento di documenti protetti.

Sulla pagina compaiono gli ultimi 120 eventi. Il registro completo resta nel database fino alla scadenza della conservazione.

## Cercare un evento

- **Cerca eventi**: filtra le righe caricate per testo, per esempio il numero del cliente o della partita.
- **Tipo evento**: scegli un tipo dall'elenco. Il filtro chiede al server gli ultimi 120 eventi di quel tipo, non solo quelli già sulla pagina: sopra la tabella compare "Ultimi 120 eventi di tipo «...»".
- **Operatore**: filtra per username tra gli operatori degli eventi caricati.
- **Annullabili**: mostra solo gli eventi della coda che si possono ancora annullare.
- **Aggiorna**: ricarica l'elenco. La pagina si aggiorna anche da sola quando cambiano clienti, pesate o coda.

Per cercare un evento vecchio, scegli prima il **Tipo evento**, poi cerca nel testo.

## Annullare un evento della coda

Si annullano dal registro tre tipi di evento: l'inserimento di una partita in coda, un cambio di stato della partita, la rimozione di una partita dalla coda.

1. Trova l'evento. Con il filtro **Annullabili** vedi solo quelli annullabili.
2. Seleziona **Annulla** sulla riga. Compare "Evento annullato".

Per annullarne più di uno, selezionali e scegli **Annulla**, poi conferma: "Annullare gli eventi selezionati (...)? Si annullano uno alla volta, dal più recente.".

Il programma annulla solo se la partita è ancora come l'evento l'ha lasciata. Per esempio non annulla un inserimento in coda se la partita è già in molitura. Un evento già annullato, o una rimozione fatta dal programma, non si annulla. L'annullamento scrive a sua volta un evento nel registro. Senza rete l'annullamento non è disponibile: "Annullamento non disponibile offline".

Le altre operazioni si correggono dalla pagina della loro funzione (storno, nuova versione, annullamento), non da qui.

## Conservazione

Gli eventi si conservano per il numero di giorni di **Conservazione dello storico azioni**, in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#coda-archivio-e-storico). Il valore iniziale è 30 giorni; 0 vuol dire conservare tutto. Il limite vale per tutti gli eventi allo stesso modo: il programma non tiene più a lungo quelli che servono a dimostrare un obbligo di legge.

- Ogni notte alle 3:15 il programma cancella gli eventi più vecchi del limite.
- La pagina mostra solo gli eventi dentro il limite, anche prima della cancellazione notturna.
- Il tecnico può lanciare la stessa pulizia a mano con il comando `purge_audit_events`: vedi [Comandi](/manuale/riferimento/comandi/).
- Aprire la pagina non cancella mai nulla.

Alcune informazioni hanno una tabella propria e restano anche dopo la cancellazione degli eventi:

- le correzioni dell'olio, con chi le ha chieste e decise, quando e il motivo (lo **Storico delle correzioni** della molitura);
- gli incassi stornati, con chi li ha stornati, quando e il motivo;
- le registrazioni SIAN con la conferma attuale (chi l'ha data, quando, il numero di registrazione interno), le rettifiche con il loro motivo, gli invii e gli esiti;
- le versioni delle soglie normative, con valore, fonte e data.

Altre esistono solo in questo registro e si perdono dopo i giorni di conservazione:

- le modifiche delle bozze SIAN, con il motivo;
- gli avvisi accettati alla conferma SIAN e il motivo del ritardo, compreso il malfunzionamento attestato da AGEA;
- le conferme SIAN ritirate o invalidate e chi le aveva date, e gli scaricamenti del file SIAN;
- le pesate eliminate, con il numero della loro ricevuta;
- la storia delle regole amministrative e delle soglie normative: chi le ha cambiate, quando e, per le versioni retroattive, il motivo;
- i cambi di ruolo e di stato degli utenti, e ogni altro evento di questa pagina.

:::danger
Oggi la cancellazione notturna elimina anche gli eventi normativi dell'elenco qui sopra. Con il valore iniziale di 30 giorni il frantoio non può più dimostrare, per esempio, perché una registrazione SIAN è stata fatta in ritardo o chi ha ritirato una conferma. Decidi con il consulente per quanto tempo devi poterlo dimostrare e imposta il numero di giorni, oppure 0. Gli eventi cancellati non si recuperano, se non da un backup.
:::

## Cosa non contiene

Il registro è letto da tutto l'ufficio, per questo non contiene dati personali dei clienti:
- niente codice fiscale, CUAA, partita IVA, telefono, email, indirizzo o nome completo;
- i clienti compaiono con il numero cliente, le partite con il numero e gli importi in euro;
- il CUAA del frantoio, quando si cambia nelle regole del SIAN, compare solo come «impostato»;
- le impostazioni modificate compaiono con i nomi dei campi, mai con i valori; password, token e segreti mai;
- degli avvisi ai clienti resta la richiesta con canale ed esito, mai il testo né il recapito;
- dei file archiviati restano tipo, dimensione e impronta, mai il nome del file.

Restano invece i motivi scritti dagli operatori, per esempio quello di una conferma o di una correzione. Per questo sotto ogni campo motivo il programma ricorda di non inserire dati personali: scrivi "Cliente 345 ha portato il documento in ritardo", non il nome del cliente.

## Problemi frequenti

**Non trovo un evento di due mesi fa.** È oltre la conservazione ed è stato cancellato. Controlla il valore in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#coda-archivio-e-storico). Cosa resta comunque nelle pagine delle funzioni è in [Conservazione](#conservazione).

**Il filtro Operatore non elenca un collega.** L'elenco contiene solo gli operatori degli eventi caricati. Scegli prima un **Tipo evento**.

**Annulla risponde con un errore.** La partita è cambiata dopo l'evento: un altro operatore l'ha già spostata. Correggi dalla [Coda](/manuale/funzioni/conferimento/coda/).

## Vedi anche

- [Coda](/manuale/funzioni/conferimento/coda/)
- [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/)
- [Utenti e ruoli](/manuale/amministrazione/utenti/)

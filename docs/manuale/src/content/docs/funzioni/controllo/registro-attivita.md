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

![Elenco dei movimenti con evento, tipo, operatore e data](../../../../assets/screenshot/audit-elenco.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere i movimenti | sì | sì | sì | — | — | — |
| Vedere gli eventi della cooperativa e dei pagamenti ai soci | sì | sì | — | — | — | — |
| Annullare un evento della coda | sì | sì | sì | — | — | — |
| Cambiare per quanto tempo si conservano gli eventi tecnici | sì | sì | — | — | — | — |

Chi ha il ruolo **Ufficio** vede gli eventi di tutte le aree tranne quelli della cooperativa: libro soci, quote, impegni, piani di liquidazione, acconti, ristorni. Dei conferimenti dei soci vede **Conferimento registrato** e **Conferimento o servizio scelto sulla pesata**. Non vede gli eventi delle fatture emesse per conto di un socio, dei loro documenti fiscali e dei pagamenti che liquidano un socio. Gli altri eventi della cooperativa li vedono solo gli amministratori.

## Cosa registra

Ogni riga è un evento. All'apertura la tabella mostra tre colonne:

| Colonna | Contenuto |
|---|---|
| **Evento** | La descrizione: per esempio "Cliente modificato 345" o "Partita n. 12: In coda → In molitura". Sotto la descrizione, in piccolo, il tipo di evento, per esempio **Cambio di stato**, quando la descrizione non comincia già con il tipo. Se l'evento ha un motivo scritto da una persona, per esempio quello di una correzione o di uno storno, sotto compare anche "Motivo: …". Per gli eventi senza una descrizione propria, il nome del tipo. |
| **Operatore** | Lo username di chi ha agito, o del dispositivo (`device-scale`, `device-forklift`). "—" per le operazioni del programma stesso (attività notturne, avvio) e per quelle anonime delle pagine pubbliche. |
| **Data** | Giorno e ora, all'ora italiana. |

La colonna **Tipo**, con il tipo di evento, per esempio **Regole amministrative modificate**, è
nascosta: la mostri con **Colonne** (vedi [Gli elenchi](/manuale/per-iniziare/interfaccia/#gli-elenchi)).

Il registro copre tutte le aree. Tra gli eventi più utili:
- clienti: creazione, modifica, consenso agli avvisi, termini di pagamento, unione di due schede doppie (**Clienti doppi uniti**);
- pesate: registrazione, modifica (con i campi cambiati), assegnazione del cliente, validazione, annullamento della validazione, eliminazione;
- coda: inserimento, pesate aggiunte a una partita esistente (**Pesate aggiunte a una partita**), cambi di stato, rimozione, consegna e loro annullamenti;
- olio e giacenze: olio registrato, correzioni dell'olio, movimenti di botte, storni, e i lotti confezionati in attesa di classificazione che prendono la categoria dell'olio della botte (**Lotto confezionato riclassificato**);
- denaro: addebiti, incassi, imputazioni, storni, documenti fiscali, riepiloghi di pagamento richiesti, riprezzature;
- registri: SIAN (bozze, conferme, rettifiche, esportazioni, esiti), sansa, acque, spandimento con le versioni delle regole regionali (**Nuova versione delle regole di spandimento**), HACCP, qualità;
- fatture elettroniche: bozze, generazione, invio, ricevute dello SdI, e le due impostazioni della numerazione, **Punto di partenza della numerazione impostato** (anche per i DDT) e **Progressivo d'invio allo SdI impostato**. Le imposta un amministratore dalle **Impostazioni**: vedi [Riprendere la numerazione da un altro programma](/manuale/funzioni/vendite/fatture-elettroniche/#riprendere-la-numerazione-da-un-altro-programma);
- amministrazione: utenti (creazione, ruolo, attivazione, password reimpostata, eliminazione), accessi SSO, regole amministrative, soglie normative, impostazioni, anche quelle delle pesate (**Impostazioni delle pesate modificate**), configurazione della bilancia (**Configurazione della bilancia modificata**), modelli di notifica, dispositivi attivati o disattivati;
- file: archiviazione e scaricamento di documenti protetti;
- cooperativa, solo per gli amministratori: ammissione, modifica e uscita dei soci, documenti dei soci, movimenti delle quote, impegni e conferimenti, piani di liquidazione, acconti, ristorni, fatture per conto dei soci, e l'attivazione o la disattivazione della loro serie (**Serie delle fatture dei soci attivata o disattivata**, con "Serie dei soci AS attivata" o "Serie dei soci AS disattivata").

Gli eventi della coda indicano la partita con il suo numero nella campagna, anche i cambi di stato fatti da **Avanza…** (**Stato cambiato dall'avanzamento**) e gli annullamenti: per esempio "Partita n. 12: In coda → In molitura" oppure, per un **Cambio di stato annullato**, "Partita n. 12 riportata a In coda". Con quel numero la trovi anche in **Cerca eventi**. Altre descrizioni:
- **Partita modificata**: "Partita n. … modificata";
- **Avanzamento della coda**: la partita completata e quante partite sono state avviate, per esempio "Avanzamento coda: completata la partita n. …, avviate … partite"; senza una partita completata, "Avanzamento coda: avviate … partite".

Un evento vecchio di una partita poi rimossa può non avere il numero. In quel caso la descrizione dice "Partita rimossa" al posto del numero, per esempio "Partita rimossa: In coda → In molitura". Il registro non mostra mai, al posto del numero, il numero interno della partita.

Lo storno di una classificazione dell'olio (**Classificazione dell'olio stornata**) nomina i lotti che ha lasciato nella loro categoria, da controllare, come il messaggio dello storno: per esempio "Classificazione dell'olio stornata: i lotti L26-0001, L26-0002 e altri 3 non tornano in attesa di classificazione". Uno storno che non ha lasciato lotti da controllare, o registrato da una versione precedente del programma, mostra solo il tipo. Vedi [Stornare una classificazione](/manuale/funzioni/sian/classificazione/#stornare-una-classificazione).

Sulla pagina compaiono gli ultimi 120 eventi che il tuo ruolo può vedere. Gli altri restano nel database: quelli normativi finché il tecnico non li cancella a mano, dopo almeno 10 anni; quelli tecnici fino alla scadenza della conservazione (vedi [Conservazione](#conservazione)).

## Cercare un evento

- **Cerca eventi**: filtra le righe caricate per testo, per esempio il numero del cliente o della partita.
- **Tipo evento**: scegli un tipo dall'elenco. Il filtro chiede al server gli ultimi 120 eventi di quel tipo, non solo quelli già sulla pagina: sopra la tabella compare "Ultimi 120 eventi di tipo «...»". L'elenco contiene i tipi degli eventi che il registro conserva e che il tuo ruolo può vedere: un tipo senza eventi, o di eventi che il tuo ruolo non vede, non c'è. Se il server non risponde, l'elenco offre tutti i tipi del programma.
- **Operatore**: filtra per username tra gli operatori degli eventi caricati.
- **Annullabili**: mostra solo gli eventi della coda che si possono ancora annullare.
- **Aggiorna**: ricarica l'elenco. La pagina si aggiorna anche da sola quando cambiano clienti, pesate o coda.

Per cercare un evento vecchio, scegli prima il **Tipo evento**, poi cerca nel testo.

## Annullare un evento della coda

Si annullano dal registro quattro tipi di evento: l'inserimento di una partita in coda, l'aggiunta di pesate a una partita esistente, un cambio di stato della partita, la rimozione di una partita dalla coda.

1. Trova l'evento. Con il filtro **Annullabili** vedi solo quelli annullabili.
2. Seleziona **Annulla** sulla riga. Compare "Evento annullato".

Per annullarne più di uno, selezionali e scegli **Annulla**, poi conferma: "Annullare gli eventi selezionati (...)? Si annullano uno alla volta, dal più recente.".

Il programma annulla solo se la partita è ancora come l'evento l'ha lasciata. Per esempio non annulla un inserimento in coda se la partita è già in molitura. Un evento già annullato, o una rimozione fatta dal programma, non si annulla. L'annullamento scrive a sua volta un evento nel registro. Senza rete l'annullamento non è disponibile: "Annullamento non disponibile offline".

Le altre operazioni si correggono dalla pagina della loro funzione (storno, nuova versione, annullamento), non da qui.

### Annullare l'aggiunta di pesate a una partita

Quando una pesata validata entra in una partita del cliente non ancora in molitura, invece che in una partita nuova, il registro scrive **Pesate aggiunte a una partita**, con la descrizione "N pesate aggiunte alla partita n. N (…)". Succede sia quando la accoda un operatore sia con l'accodamento automatico.

1. Trova l'evento **Pesate aggiunte a una partita**.
2. Seleziona **Annulla** sulla riga. Compare "Evento annullato".

Il programma toglie dalla partita solo le pesate di quell'evento. La partita tiene il suo numero, il suo posto in coda e le altre pesate, e i suoi kg diventano quelli delle pesate rimaste; le pesate tolte restano validate, fuori da ogni partita, e si possono accodare di nuovo. Nel registro compare **Aggiunta di pesate annullata**, con "Tolte dalla partita n. … le … pesate aggiunte".

L'aggiunta si annulla finché la partita non è in molitura, i suoi addebiti non sono chiusi e le restano altre pesate oltre a quelle aggiunte. Subito dopo l'accodamento la annulli anche con il pulsante **Annulla ultima azione** della barra in alto: vedi [Annullare l'ultima azione](/manuale/per-iniziare/interfaccia/#annullare-lultima-azione).

## Conservazione

Il programma divide gli eventi in due classi. La classe dipende dal tipo di evento e si decide quando l'evento nasce.

| Classe | Quali eventi | Per quanto tempo |
|---|---|---|
| Tecnici | gli spostamenti della coda (inserimento, cambio di stato, avanzamento, rimozione e i loro annullamenti), tranne quelli che registrano l'olio della molitura; i link pubblici delle ricevute (rigenerazione, revoca, sblocco del nome, accesso all'area cliente con il PIN, blocco dopo i tentativi errati); le prenotazioni online; le richieste di invio degli avvisi ai clienti; il riepilogo giornaliero al personale | i giorni di **Conservazione degli eventi tecnici**, in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#coda-archivio-e-storico): il valore predefinito è 400, 0 = sempre |
| Normativi | tutti gli altri, compresi la modifica di una partita in coda (cliente e kg), le pesate aggiunte a una partita e il loro annullamento, le consegne, e i cambi di stato e gli avanzamenti della coda che registrano i chili o i litri dell'olio | il programma non li cancella mai in automatico; il tecnico può cancellare a mano quelli di almeno 10 anni solari interi prima |

- Ogni notte alle 3:15 il programma cancella gli eventi tecnici più vecchi del limite.
- La pagina non mostra gli eventi tecnici oltre il limite, anche prima della cancellazione notturna.
- Il tecnico può lanciare la stessa pulizia a mano con il comando `purge_audit_events`: vedi [Comandi](/manuale/riferimento/comandi/#purge_audit_events).
- Aprire la pagina non cancella mai nulla.

Restano quindi, tra gli altri, finché nessuno li cancella a mano:

- le modifiche delle bozze SIAN, con il motivo;
- gli avvisi accettati alla conferma SIAN e il motivo del ritardo, compreso il malfunzionamento attestato da AGEA;
- le conferme SIAN ritirate o invalidate e chi le aveva date, e gli scaricamenti del file SIAN;
- le pesate eliminate, con il numero della loro ricevuta;
- chi ha registrato dalla coda l'olio di una molitura;
- la storia delle regole amministrative e delle soglie normative: chi le ha cambiate, quando e, per le versioni retroattive, il motivo;
- i cambi di ruolo e di stato degli utenti;
- incassi, storni, documenti fiscali, correzioni dell'olio e movimenti di botte.

Dopo i giorni impostati si perdono solo gli eventi tecnici: per esempio chi ha spostato una partita in coda e quando, chi ha rigenerato il link di una ricevuta, gli sblocchi del nome dalla pagina pubblica, la storia di una prenotazione e le richieste di invio degli avvisi. Gli eventi cancellati non si recuperano, se non da un backup.

### Cancellare gli eventi normativi più vecchi

Gli eventi normativi si cancellano solo a mano, dal server, con il comando `purge_regulatory_audit`: vedi [Comandi](/manuale/riferimento/comandi/#purge_regulatory_audit). Se e quando farlo lo decide il titolare, che lo chiede al tecnico.

- Il comando conta gli anni solari interi: con 10 anni, nel 2026 cancella gli eventi fino al 31 dicembre 2015, e quelli del 2016 restano.
- Non accetta meno di 10 anni, il termine di conservazione delle scritture contabili (art. 2220 del Codice civile).
- Prima dice quanti eventi cancellerebbe, senza toccarli; li cancella solo se il tecnico conferma.
- La pulizia lascia nel registro l'evento **Eventi normativi oltre il termine di conservazione eliminati a mano**, con operatore "—" e la descrizione "Eliminati a mano … eventi normativi anteriori al … (oltre … anni)".

## Cosa non contiene

Il registro è letto da tutto l'ufficio, per questo non contiene dati personali dei clienti:
- niente codice fiscale, CUAA, partita IVA, telefono, email, indirizzo o nome completo;
- i clienti compaiono con il numero cliente, le partite con il numero e gli importi in euro;
- il CUAA del frantoio, quando si cambia nelle regole del SIAN, compare solo come «impostato»;
- le impostazioni modificate compaiono solo con il tipo di evento, per esempio **Impostazioni delle pesate modificate**, mai con i valori; password, token e segreti mai;
- degli avvisi ai clienti resta la richiesta con canale ed esito, mai il testo né il recapito;
- dei file archiviati restano tipo, dimensione e impronta, mai il nome del file.

Restano invece i motivi scritti dagli operatori, per esempio quello di una conferma o di una correzione: la colonna **Evento** li mostra sotto la descrizione. Per questo sotto ogni campo motivo il programma ricorda di non inserire dati personali: scrivi "Cliente 345 ha portato il documento in ritardo", non il nome del cliente.

## Problemi frequenti

**Non trovo un evento di due mesi fa.** La pagina carica solo gli ultimi 120 eventi. Scegli il **Tipo evento**, poi cerca nel testo. Un evento tecnico più vecchio dei giorni di **Conservazione degli eventi tecnici** è stato cancellato: vedi [Conservazione](#conservazione).

**Il filtro Operatore non elenca un collega.** L'elenco contiene solo gli operatori degli eventi caricati. Scegli prima un **Tipo evento**.

**Il filtro Tipo evento non elenca il tipo che cerco.** Il registro non ha eventi di quel tipo che il tuo ruolo può vedere: non sono mai successi, sono eventi tecnici già cancellati (vedi [Conservazione](#conservazione)), oppure sono della cooperativa, delle fatture per conto dei soci o dei pagamenti ai soci, che il ruolo **Ufficio** non vede. In questo caso chiedi a un amministratore.

**Annulla risponde con un errore.** La partita è cambiata dopo l'evento: un altro operatore l'ha già spostata. Correggi dalla [Coda](/manuale/funzioni/conferimento/coda/).

**«La partita è già in molitura: le pesate aggiunte restano.»** Hai annullato un'aggiunta di pesate dopo l'avvio della molitura. Le pesate restano nella partita: dopo l'avvio non si tolgono più.

**«Gli addebiti della partita sono chiusi: un amministratore deve riaprirli prima.»** Gli addebiti della partita sono chiusi. Chiedi a un amministratore di riaprirli, poi annulla di nuovo.

**«Le pesate aggiunte non sono più nella partita: non c'è niente da annullare.»** Le pesate di quell'evento sono già uscite dalla partita, per esempio con un altro annullamento.

**«La partita resterebbe senza pesate: toglila dalla coda invece di annullare l'aggiunta.»** Dalla partita sono uscite le altre pesate e restano solo quelle aggiunte. Se la partita non serve, toglila dalla [Coda](/manuale/funzioni/conferimento/coda/#togliere-una-partita-dalla-coda).

## Vedi anche

- [Coda](/manuale/funzioni/conferimento/coda/)
- [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/)
- [Utenti e ruoli](/manuale/amministrazione/utenti/)

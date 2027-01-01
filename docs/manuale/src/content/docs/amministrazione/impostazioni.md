---
title: Impostazioni del frantoio
description: Nome, logo e colori, tara delle cassette, capienza, tempi e rese previste della molitura, prezzi di riserva, coda, partite e archivio, conservazione dei movimenti, vista pubblica, dati legali e fiscali del frantoio, numerazione da un altro programma, serie dei soci.
sidebar:
  order: 3
---
<!-- uc: UC-ACC-04 -->


La pagina **Impostazioni** ha due parti. Le **Preferenze personali** valgono per ogni utente e sono descritte in [Interfaccia](/manuale/per-iniziare/interfaccia/). Questa pagina descrive le altre sezioni, che valgono per tutto il frantoio e che vedono e modificano solo gli amministratori: **Superuser** e **Amministratore**.

Dal menu, in **Sistema**, apri **Impostazioni**. La pagina è `/settings`.

<!-- screenshot: settings-operative | /settings | admin | Sezioni del frantoio nella pagina Impostazioni -->

![Sezioni del frantoio nella pagina Impostazioni](../../../assets/screenshot/settings-operative.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet, Mulettista, Visualizzatore |
|---|---|---|---|---|
| Preferenze personali | sì | sì | sì | sì |
| Vedere e modificare le sezioni del frantoio | sì | sì | no | no |

L'ufficio non vede le sezioni del frantoio, e il server rifiuta le sue modifiche con "Permessi insufficienti per questa operazione." La bilancia, i canali email e SMS e l'SSO sono in [Configurazione](/manuale/amministrazione/configurazione/), riservata al superuser.

## Come salvare

Ogni riquadro ha il suo pulsante: **Salva il marchio** per nome, logo e colori, **Salva** per le pesate, **Salva impostazioni operative** per molitura, prezzi, coda e vista pubblica, poi i pulsanti dei dati del frantoio. Un riquadro salva solo i propri campi.

Il pulsante resta disattivato finché i valori non sono stati caricati dal server: così un caricamento non riuscito non sovrascrive i valori salvati con quelli vuoti. Il riquadro **Marchio del frantoio** mostra un caricamento finché non ha letto i valori, e non compare se la lettura non riesce. Dopo il salvataggio l'ultima azione si può annullare con il pulsante **Annulla ultima azione** della barra in alto, che dice **Ripristina le impostazioni delle pesate** o **Ripristina le impostazioni operative** e rimette i valori letti prima della modifica.

Un campo numerico lasciato vuoto viene rifiutato: non diventa 0. Se il server rifiuta un valore delle impostazioni operative, il motivo compare sotto il campo e in testa al riquadro compare "Alcuni valori non sono validi: correggi i campi segnati.". Finché non lo correggi, nessun campo del riquadro viene salvato.

## Marchio del frantoio

Nome, logo e colori del frantoio. Nome e logo compaiono nella barra in alto, nella pagina di accesso, nelle viste pubbliche e nella dashboard; i colori sono accenti dell'interfaccia. Nome, logo e colori danno anche l'aspetto alle email ai clienti (vedi [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/#email-con-il-marchio-del-frantoio)). È la stessa sezione della scheda **Marchio** del superuser, descritta campo per campo in [Configurazione](/manuale/amministrazione/configurazione/#marchio).

1. Scrivi il **Nome del frantoio**.
2. In **Logo del frantoio** scegli un'immagine PNG, JPEG, WebP o GIF, al massimo 2 MB e 4096 pixel per lato. Per togliere il logo attuale premi **Rimuovi logo**.
3. In **Colori** scrivi, se vuoi, i colori del frantoio nel formato `#rrggbb`: sono accenti, le superfici restano neutre (vedi [Configurazione](/manuale/amministrazione/configurazione/#marchio)). Un campo vuoto tiene il colore predefinito. Controlla l'**Anteprima**.
4. Premi **Salva il marchio**. Compare "Marchio del frantoio aggiornato." e la barra si aggiorna subito.

## Pesate e tara

Tara delle pesate che arrivano con il solo lordo, per esempio dalla bilancia o a mano. Il muletto di norma manda la propria tara (0 se non l'ha misurata) e allora la tara dei cassoni non si applica; si applica solo se nella sua riga manca del tutto il campo della tara. Ogni cassone pesa la tara indicata. Se il numero di cassoni non è dato, fino al limite si conta un cassone; oltre, il lordo diviso il limite, arrotondato per eccesso.

| Campo | Predefinito | Effetto |
|---|---|---|
| **Tara per cassone** | 5,500 kg | La tara di un cassone. Tara della pesata = tara per cassone × numero di cassoni. |
| **Peso massimo per un cassone** | 150,000 kg | Il limite che decide quanti cassoni contare quando il numero non è indicato. |

Esempio: lordo 420 kg, nessun numero di cassoni. 420 / 150 = 2,8, quindi 3 cassoni; tara 3 × 5,5 = 16,5 kg; netto 403,5 kg.

I valori nuovi valgono per le pesate registrate dopo il salvataggio: le pesate già registrate non cambiano. Il muletto e l'ufficio li leggono anche per l'anteprima della pesata manuale. Il glossario della pesata è in [Pesate](/manuale/funzioni/conferimento/pesate/).

## Molitura e tempi attesi

Valori di base per le stime della coda (tempo di attesa sulla TV e sul QR) e per la capienza. I tre
tempi attesi valgono finché il programma non ha almeno 3 misure: dopo, le stime usano la media
delle ultime 20 (vedi [Dashboard](/manuale/funzioni/controllo/dashboard/#previsioni-operative)).
Ognuno dei tre tempi è di almeno 1 minuto: un valore più basso è rifiutato sotto il campo.

| Campo | Predefinito | Effetto |
|---|---|---|
| **Giorni di scadenza della molitura** | 4 | Scadenza della partita, contata dalla prima pesata validata. Nei suggerimenti della coda la partita oltre la scadenza è segnata. 0 = nessuna scadenza. |
| **Moliture contemporanee** | 1 | Quante partite possono essere **In molitura** insieme. Oltre, l'avvio è rifiutato con "Capacità di molitura raggiunta". Minimo 1. |
| **Durata di una molitura** | 50,0 min | Base delle stime di avvio e di fine molitura, finché non ci sono almeno 3 moliture concluse. |
| **Pesata → coda** | 15,0 min | Tempo atteso tra la pesata e l'ingresso in coda, mostrato nella dashboard finché non ci sono almeno 3 partite misurate. |
| **Coda → molitura** | 25,0 min | Tempo atteso tra l'ingresso in coda e l'avvio, mostrato nella dashboard finché non ci sono almeno 3 moliture avviate. |
| **Kg moliti all'ora** | 0,00 kg/h | Ritmo atteso dell'impianto. La scheda **Operatività** delle [Statistiche](/manuale/funzioni/controllo/statistiche/#la-scheda-operatività) lo mostra accanto ai kg all'ora reali. Non entra nelle stime della coda. |
| **Kg moliti al giorno** | 0,00 kg/giorno | Come sopra, per giorno. |
| **Densità dell'olio** | 0,9160 kg/L | Conversione tra kg e litri dell'olio, tra 0,8500 e 0,9500. Vale per le registrazioni successive: le moliture già registrate tengono la densità con cui sono state registrate. |
| **Resa attesa** | vuoto | Percentuale di olio sulle olive. Sotto questo valore la partita mostra «Resa sotto l'attesa». Vuoto: nessun avviso. |
| **Resa minima prevista** | 8,00 % | Sotto questa resa la registrazione dell'olio avvisa, senza bloccarla. Da 0 a 100, con due decimali, non oltre la massima. Vuoto: nessun limite. |
| **Resa massima prevista** | 30,00 % | Sopra questa resa la registrazione dell'olio avvisa, senza bloccarla. Da 0 a 100, con due decimali, non sotto la minima. Vuoto: nessun limite. |

Il SIAN usa i kg: i litri sono un dato di comodo calcolato con la densità. Il valore 0,916 è quello della guida SIAN.

La resa è il rapporto tra kg di olio e kg di olive, per cento. Le due rese previste valgono per ogni
registrazione dell'olio: completamento, **Avanza…** e **Modifica litri**. L'avviso dice la resa
della partita e il limite superato, per esempio **Resa …, sotto la minima prevista (…): controlla
l'olio registrato.**, e serve a scoprire un errore di battitura (vedi
[Molitura](/manuale/funzioni/molitura/molitura/#quantità-densità-e-resa)).

Una resa minima più alta della massima non si salva: sotto **Resa minima prevista** compare «Il
minimo della resa non può superare il massimo.», e in testa al riquadro "Alcuni valori non sono
validi: correggi i campi segnati.".

## Prezzi

| Campo | Predefinito | Effetto |
|---|---|---|
| **Prezzo socio** | 0,00 €/kg | Prezzo di molitura di riserva per i clienti soci. |
| **Prezzo non socio** | 0,00 €/kg | Prezzo di molitura di riserva per gli altri clienti. |

Il prezzo della molitura viene dal [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/): questi due valori si usano solo quando nel giorno della pesata non c'è un listino in vigore con una voce di molitura attiva. Con i valori predefiniti quelle pesate hanno la molitura a 0,00 € e il programma non lo segnala. Il prezzo si propone quando la pesata viene registrata, anche quelle della bilancia e del muletto, e si ricalcola quando cambia il cliente e alla validazione, finché nessuno lo scrive a mano (vedi [Pesate](/manuale/funzioni/conferimento/pesate/#regole-e-controlli)).

## Coda, archivio e storico

Le partite ritirate da oltre 2 giorni, contati dalla loro ultima modifica, finiscono nell'archivio
della coda. Le partite pronte restano sulla bacheca finché non sono ritirate.

| Campo | Predefinito | Effetto |
|---|---|---|
| **Accoda automaticamente le pesate validate** | spento | Le pesate validate entrano in coda da sole, nell'ordine di validazione, nella partita che decide il campo seguente. Spento: le mette in coda l'operatore. |
| **Pesate successive dello stesso cliente** | **Nella partita dello stesso giorno, da sole** | Cosa succede a una pesata quando il cliente ha già una partita in coda. Le tre scelte sono spiegate sotto la tabella. |
| **Archivio: criterio** | **Ultimi N giorni** | Come limitare l'archivio della coda: **Ultimi N giorni** o **Ultime N partite**. |
| **Giorni di archivio da mostrare** o **Partite archiviate da mostrare** | 30 | Il valore N del criterio. 0: l'archivio è vuoto. |
| **Conservazione degli eventi tecnici** | 400 giorni | Dopo quanti giorni si cancellano gli eventi tecnici del [Registro attività](/manuale/funzioni/controllo/registro-attivita/): spostamenti della coda, link pubblici delle ricevute, prenotazioni online, richieste di invio degli avvisi. Gli spostamenti della coda che registrano l'olio di una molitura, al completamento o con **Avanza…**, non si cancellano. Gli altri eventi non si cancellano mai in automatico: solo il tecnico, a mano, quelli di almeno 10 anni solari interi prima (vedi [Registro attività](/manuale/funzioni/controllo/registro-attivita/#cancellare-gli-eventi-normativi-più-vecchi)). 0 = conserva tutto. |

**Pesate successive dello stesso cliente** vale per **Inserisci in coda** nella pagina Pesate,
per **Accoda** nella coda e per l'accodamento automatico:

- **Nella partita dello stesso giorno, da sole**: l'accodamento automatico mette le pesate nella
  partita in coda del cliente con una pesata dello stesso giorno, se c'è, altrimenti in una partita
  nuova. **Accoda** e **Inserisci in coda** chiedono all'operatore la partita, con quella dello
  stesso giorno già scelta;
- **Chiedi all'operatore (l'accodamento automatico crea una partita nuova)**: **Accoda** e
  **Inserisci in coda** chiedono la partita, e nessuno, nemmeno il **Tablet** o il **Mulettista**,
  trova niente di già scelto; l'accodamento automatico crea sempre una partita nuova;
- **Sempre in una partita nuova**: ogni pesata accodata fa una partita nuova, senza domande.

Quali partite possono ricevere una pesata (stessa provenienza, stessa campagna, prima della
molitura) è in [Pesate](/manuale/funzioni/conferimento/pesate/#regole-e-controlli). Il cambio vale
per le pesate accodate dopo il salvataggio: le partite già formate non cambiano.

Ogni notte alle 3:15 il programma cancella gli eventi tecnici più vecchi del numero di giorni indicato. Gli eventi che servono a dimostrare un obbligo di legge sono normativi e restano, qualunque sia il valore (li cancella solo il tecnico, a mano, dopo almeno 10 anni solari interi): registro SIAN, pesate eliminate, incassi e documenti, regole e soglie, utenti. L'elenco delle due classi è in [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione).

## Vista pubblica

Comportamento della schermata pubblica mostrata sulle TV. La schermata è descritta in [Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/).

| Campo | Predefinito | Effetto |
|---|---|---|
| **Rotazione automatica degli ordini pronti** | acceso | La schermata pubblica passa da sola tra le pagine dei clienti pronti al ritiro. |
| **Massimo di clienti pronti per schermata** | 12 | Da 1 a 100. È un massimo: la griglia si adatta per tenere i QR leggibili dalla TV. |
| **Intervallo di rotazione** | 15 s | Da 1 a 300 secondi tra una pagina e la successiva. |

## Dati del frantoio (mittente dei DDT)

Le generalità del frantoio stampate sui documenti di trasporto. Senza **Ragione sociale**, **Sede legale** e **Partita IVA** il programma non emette DDT e lo dice con "Mancano: ... Senza questi dati non si emettono DDT.".

| Campo | Note |
|---|---|
| **Ragione sociale** | Obbligatorio per i DDT. |
| **Sede legale** | Obbligatorio per i DDT. Testo libero, per le stampe. |
| **Indirizzo dello stabilimento** | Il luogo di partenza della merce, se diverso dalla sede. |
| **Partita IVA** | Obbligatorio per i DDT. 11 cifre. |
| **Codice fiscale** | Se diverso dalla partita IVA: 16 caratteri o 11 cifre. |

Salva con **Salva i dati del frantoio**. I DDT già emessi conservano i dati del giorno dell'emissione. **Ragione sociale**, **Indirizzo dello stabilimento** e **Partita IVA** compaiono anche in fondo alle email ai clienti (vedi [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/#email-con-il-marchio-del-frantoio)). Vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/).

## Dati del frantoio per la fattura elettronica

Il frantoio come cedente della FatturaPA. Oltre a ragione sociale e partita IVA del riquadro precedente servono il regime fiscale e la sede. Finché manca qualcosa compare "Per emettere fatture elettroniche mancano: ...".

| Gruppo | Campi |
|---|---|
| Regime | **Regime fiscale**: il codice RF della tabella in vigore, `RF` seguito da due cifre (RF01 ordinario). |
| **Sede** | **Indirizzo**, **Numero civico**, **CAP** (cinque cifre), **Comune**, **Provincia** (due lettere), **Nazione** (codice ISO di due lettere; il valore predefinito è IT). È la sede nei campi del tracciato; la sede legale scritta per esteso resta per le stampe. |
| **Iscrizione al REA** | Per le società iscritte: **Ufficio (provincia)**, **Numero REA**, **Capitale sociale**, **Socio** (**Socio unico** o **Più soci**), **Stato di liquidazione**. Con ufficio e numero lo stato di liquidazione è obbligatorio. |
| **Pagamenti e recapito** | **IBAN**, stampato nelle fatture pagate con bonifico; **Codice destinatario del frantoio** (7 caratteri, serve anche per le autofatture) e **PEC del frantoio**, con cui il frantoio riceve le fatture. |

Salva con **Salva i dati per la fattura elettronica**. Le regole della fatturazione sono in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).

### Numerazione da un altro programma

In fondo al riquadro, **Numerazione da un altro programma** decide da dove continuano i numeri delle fatture e dei DDT e il progressivo dei file per lo SdI. Serve quando nell'anno hai già emesso documenti con un altro programma: senza, la prima fattura di una serie nell'anno ha il numero 1.

1. Premi **Riprendi la numerazione** (serve la rete: senza, il pulsante è disattivato). Si apre il pannello **Numerazione da un altro programma**.
2. In **Progressivo dei file per lo SdI** premi **Imposta l'ultimo progressivo** e scrivi quello dell'ultimo file inviato con l'altro programma. Il progressivo va solo avanti.
3. In **Ultimo documento di una serie** scegli **Serie** e **Anno**, premi **Indica l'ultimo documento** e scrivi numero e data dell'ultimo documento dell'altro programma. Si indica solo prima del primo documento della serie in quell'anno.

Ogni modifica chiede un **Motivo**, da 10 a 300 caratteri, e si conferma con **Salva**. I passi completi e le regole sono in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/#riprendere-la-numerazione-da-un-altro-programma).

### Serie dei soci (AS)

Sotto la numerazione, la sezione **Serie dei soci (AS)** attiva o disattiva la serie in cui si numerano le fatture emesse per conto dei soci della cooperativa. La vedono solo gli amministratori, e solo se il programma ha la serie AS.

1. Spunta **Serie attiva** per attivarla, oppure togli la spunta per disattivarla (serve la rete: senza, la casella è disattivata).
2. Nella conferma leggi l'avviso: per l'attivazione "Una serie unica per tutti i soci va verificata con il commercialista.", per la disattivazione "Con la serie disattivata le fatture per conto dei soci non si creano.".
3. Scrivi il **Motivo**, da 10 a 200 caratteri, e premi **Attiva la serie** oppure **Disattiva la serie**.

Il link **Apri la serie dei soci** porta qui (`/settings#einvoice-member-series`). Compare nei rifiuti della serie disattivata della pagina **Soci** e nell'avviso del pagamento a un socio in **Acquisti**, solo a chi vede la serie: gli amministratori. I passi completi sono in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/#attivare-o-disattivare-la-serie-dei-soci).

## Regole e controlli

- Ogni salvataggio del marchio, delle impostazioni operative e dei dati del frantoio scrive nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) l'evento delle impostazioni modificate con i soli nomi dei campi cambiati, mai i valori.
- Il salvataggio di **Pesate e tara** scrive un evento con i campi cambiati e i valori prima e dopo. Nel registro compare come **Impostazioni delle pesate modificate**, senza i valori.
- La numerazione da un altro programma scrive eventi propri: **Progressivo d'invio allo SdI impostato** e **Punto di partenza della numerazione impostato**, anche per i DDT.
- L'attivazione e la disattivazione della serie dei soci scrivono **Serie delle fatture dei soci attivata o disattivata**, con il motivo. Come gli altri eventi della cooperativa, lo vedono solo gli amministratori.
- Le impostazioni non si modificano senza rete.
- Le regole che decidono avvisi, conferme e blocchi delle singole funzioni non sono qui: sono nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

## Problemi frequenti

**Il pulsante di salvataggio è disattivato.** I valori non sono stati caricati: c'è un errore in cima al riquadro. Ricarica la pagina. Nei due riquadri dei dati del frantoio il pulsante resta disattivato anche finché non cambi un campo.

**Il riquadro Marchio del frantoio non c'è, e in cima alle impostazioni operative c'è un errore, per esempio "Impossibile caricare le impostazioni operative.".** Il programma non è riuscito a leggere le impostazioni del frantoio, e senza quelle non mostra il marchio e non salva le impostazioni operative. Premi **Riprova** sotto l'errore.

**Una partita non parte e compare "Capacità di molitura raggiunta".** Ci sono già tante partite **In molitura** quante **Moliture contemporanee**. Completa una molitura o alza il valore.

**Dopo aver cambiato la tara le pesate di ieri hanno ancora il netto vecchio.** È voluto: la tara si calcola quando la pesata viene registrata.

**Il DDT non si emette.** Mancano ragione sociale, sede legale o partita IVA del frantoio.

## Vedi anche

- [Interfaccia](/manuale/per-iniziare/interfaccia/): preferenze personali e notifiche
- [Configurazione](/manuale/amministrazione/configurazione/): bilancia, SSO, canali email e SMS
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Coda](/manuale/funzioni/conferimento/coda/)

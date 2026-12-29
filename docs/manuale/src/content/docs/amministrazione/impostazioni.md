---
title: Impostazioni del frantoio
description: Nome, logo e colori, tara delle cassette, capienza e tempi della molitura, prezzi di riserva, coda e archivio, conservazione dei movimenti, vista pubblica, dati legali e fiscali del frantoio, numerazione da un altro programma.
sidebar:
  order: 3
---
<!-- uc: UC-ACC-04 -->


La pagina **Impostazioni** ha due parti. Le **Preferenze personali** valgono per ogni utente e sono descritte in [Interfaccia](/manuale/per-iniziare/interfaccia/). Questa pagina descrive le altre sezioni, che valgono per tutto il frantoio e che vedono e modificano solo gli amministratori: **Superuser** e **Amministratore**.

Dal menu, in **Sistema**, apri **Impostazioni**. La pagina è `/settings`.

<!-- screenshot: settings-operative | /settings | admin | Sezioni del frantoio nella pagina Impostazioni -->

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet, Mulettista, Visualizzatore |
|---|---|---|---|---|
| Preferenze personali | sì | sì | sì | sì |
| Vedere e modificare le sezioni del frantoio | sì | sì | no | no |

L'ufficio non vede le sezioni del frantoio, e il server rifiuta le sue modifiche con "Solo gli amministratori possono gestire le impostazioni operative.". La bilancia, i canali email e SMS e l'SSO sono in [Configurazione](/manuale/amministrazione/configurazione/), riservata al superuser.

## Come salvare

Ogni riquadro ha il suo pulsante: **Salva branding** per nome, logo e colori, **Salva** per le pesate, **Salva impostazioni operative** per molitura, prezzi, coda e vista pubblica, poi i pulsanti dei dati del frantoio. Un riquadro salva solo i propri campi.

Il pulsante resta disattivato finché i valori non sono stati caricati dal server: così un caricamento non riuscito non sovrascrive i valori salvati con quelli vuoti. Dopo il salvataggio l'ultima azione si può annullare con **Ripristina le impostazioni delle pesate** o **Ripristina le impostazioni operative**, che rimettono i valori letti prima della modifica.

Un campo numerico lasciato vuoto viene rifiutato: non diventa 0. Se il server rifiuta un valore delle impostazioni operative, il motivo compare sotto il campo e in testa al riquadro compare "Alcuni valori non sono validi: correggi i campi segnati.". Finché non lo correggi, nessun campo del riquadro viene salvato.

## Branding del frantoio

Nome, logo e colori del frantoio. Nome e logo compaiono nella barra in alto, nella pagina di accesso, nelle viste pubbliche e nella dashboard; i colori valgono per tutta l'interfaccia. È la stessa sezione della scheda **Branding** del superuser, descritta campo per campo in [Configurazione](/manuale/amministrazione/configurazione/#branding).

1. Scrivi il **Nome del frantoio**.
2. In **Logo del frantoio** scegli un'immagine PNG, JPEG, WebP o GIF, al massimo 2 MB. Per togliere il logo attuale premi **Rimuovi logo**.
3. In **Colori** scrivi, se vuoi, i colori del frantoio nel formato `#rrggbb`. Un campo vuoto tiene il colore predefinito. Controlla l'**Anteprima**.
4. Premi **Salva branding**. Compare "Branding del frantoio aggiornato." e la barra si aggiorna subito.

## Pesate e tara

Tara delle pesate che arrivano con il solo lordo, per esempio dalla bilancia o a mano. Il muletto di norma manda la propria tara (0 se non l'ha misurata) e allora la tara dei cassoni non si applica; si applica solo se nella sua riga manca del tutto il campo della tara. Ogni cassone pesa la tara indicata. Se il numero di cassoni non è dato, fino al limite si conta un cassone; oltre, il lordo diviso il limite, arrotondato per eccesso.

| Campo | Default | Effetto |
|---|---|---|
| **Tara per cassone** | 5,500 kg | La tara di un cassone. Tara della pesata = tara per cassone × numero di cassoni. |
| **Peso massimo per un cassone** | 150,000 kg | Il limite che decide quanti cassoni contare quando il numero non è indicato. |

Esempio: lordo 420 kg, nessun numero di cassoni. 420 / 150 = 2,8, quindi 3 cassoni; tara 3 × 5,5 = 16,5 kg; netto 403,5 kg.

I valori nuovi valgono per le pesate registrate dopo il salvataggio: le pesate già registrate non cambiano. Il muletto e l'ufficio li leggono anche per l'anteprima della pesata manuale. Il glossario della pesata è in [Pesate](/manuale/funzioni/conferimento/pesate/).

## Molitura e tempi attesi

Valori di base per le stime della coda (tempo di attesa sulla TV e sul QR) e per la capienza.

| Campo | Default | Effetto |
|---|---|---|
| **Giorni di scadenza della molitura** | 4 | Scadenza della partita, contata dalla prima pesata validata. Nei suggerimenti della coda la partita oltre la scadenza è segnata. 0 = nessuna scadenza. |
| **Moliture contemporanee** | 1 | Quante partite possono essere **In molitura** insieme. Oltre, l'avvio è rifiutato con "Capacità di molitura raggiunta". Minimo 1. |
| **Durata di una molitura** | 50,0 min | Base delle stime di fine molitura. |
| **Pesata → coda** | 15,0 min | Tempo atteso tra la pesata e l'ingresso in coda, per le stime. |
| **Coda → molitura** | 25,0 min | Tempo atteso tra l'ingresso in coda e l'avvio, per le stime. |
| **Kg moliti all'ora** | 0,00 kg/h | Ritmo atteso dell'impianto. La scheda **Operatività** delle [Statistiche](/manuale/funzioni/controllo/statistiche/#la-scheda-operatività) lo mostra accanto ai kg all'ora reali. Non entra nelle stime della coda. |
| **Kg moliti al giorno** | 0,00 kg/giorno | Come sopra, per giorno. |
| **Densità dell'olio** | 0,9160 kg/L | Conversione tra kg e litri dell'olio, tra 0,8500 e 0,9500. Vale per le registrazioni successive: le moliture già registrate tengono la densità con cui sono state registrate. |
| **Resa attesa** | vuoto | Percentuale di olio sulle olive. Sotto questo valore la partita mostra «Resa sotto l'attesa». Vuoto: nessun avviso. |

Il SIAN usa i kg: i litri sono un dato di comodo calcolato con la densità. Il valore 0,916 è quello della guida SIAN.

## Prezzi

| Campo | Default | Effetto |
|---|---|---|
| **Prezzo socio** | 0,00 €/kg | Prezzo di molitura di riserva per i clienti soci. |
| **Prezzo non socio** | 0,00 €/kg | Prezzo di molitura di riserva per gli altri clienti. |

Il prezzo della molitura viene dal [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/): questi due valori si usano solo quando nel giorno della pesata non c'è un listino in vigore con una voce di molitura attiva. Con i valori di default quelle pesate hanno la molitura a 0,00 € e il programma non lo segnala. Il prezzo si fissa quando la pesata viene registrata, anche quelle della bilancia e del muletto, e alla validazione solo se la pesata è ancora senza prezzo: cambiare il cliente non lo ricalcola (vedi [Pesate](/manuale/funzioni/conferimento/pesate/)).

## Coda, archivio e storico

Le partite pronte o ritirate da oltre 2 giorni finiscono nell'archivio della coda.

| Campo | Default | Effetto |
|---|---|---|
| **Accoda automaticamente le pesate validate** | spento | Le pesate validate entrano in coda da sole, nell'ordine di validazione. Spento: le mette in coda l'operatore. |
| **Archivio: criterio** | **Ultimi N giorni** | Come limitare l'archivio della coda: **Ultimi N giorni** o **Ultime N partite**. |
| **Giorni di archivio da mostrare** o **Partite archiviate da mostrare** | 30 | Il valore N del criterio. 0: l'archivio è vuoto. |
| **Conservazione dello storico azioni** | 30 giorni | Dopo quanti giorni gli eventi del [Registro attività](/manuale/funzioni/controllo/registro-attivita/) vengono cancellati, tutti. 0 = conserva tutto. |

:::danger
La conservazione cancella tutti gli eventi più vecchi del numero di giorni indicato, compresi quelli che servono a dimostrare un obbligo di legge: il programma non li distingue. Ogni notte alle 3:15 li elimina. Restano, perché hanno una tabella propria, le correzioni dell'olio, gli incassi stornati, le conferme SIAN attuali con chi le ha date, rettifiche, invii ed esiti. Si perdono invece le modifiche delle bozze SIAN con il motivo, gli avvisi accettati alla conferma e il motivo del ritardo con l'attestazione AGEA, le conferme ritirate, gli scaricamenti del file SIAN, le pesate eliminate con il numero della ricevuta, la storia di regole e soglie e i cambi di ruolo. Prima di lasciare il valore di 30 giorni decidi con il consulente per quanto tempo devi poter dire chi ha fatto cosa, oppure scrivi 0. Vedi [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione).
:::

## Vista pubblica

Comportamento della schermata pubblica mostrata sulle TV. La schermata è descritta in [Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/).

| Campo | Default | Effetto |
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

Salva con **Salva i dati del frantoio**. I DDT già emessi conservano i dati del giorno dell'emissione. Vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/).

## Dati del frantoio per la fattura elettronica

Il frantoio come cedente della FatturaPA. Oltre a ragione sociale e partita IVA del riquadro precedente servono il regime fiscale e la sede. Finché manca qualcosa compare "Per emettere fatture elettroniche mancano: ...".

| Gruppo | Campi |
|---|---|
| Regime | **Regime fiscale**: il codice RF della tabella in vigore, `RF` seguito da due cifre (RF01 ordinario). |
| **Sede** | **Indirizzo**, **Numero civico**, **CAP** (cinque cifre), **Comune**, **Provincia** (due lettere), **Nazione** (codice ISO di due lettere, default IT). È la sede nei campi del tracciato; la sede legale scritta per esteso resta per le stampe. |
| **Iscrizione al REA** | Per le società iscritte: **Ufficio (provincia)**, **Numero REA**, **Capitale sociale**, **Socio** (**Socio unico** o **Più soci**), **Stato di liquidazione**. Con ufficio e numero lo stato di liquidazione è obbligatorio. |
| **Pagamenti e recapito** | **IBAN**, stampato nelle fatture pagate con bonifico; **Codice destinatario del frantoio** (7 caratteri, serve anche per le autofatture) e **PEC del frantoio**, con cui il frantoio riceve le fatture. |

Salva con **Salva i dati per la fattura elettronica**. Le regole della fatturazione sono in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).

### Numerazione da un altro programma

In fondo al riquadro, **Numerazione da un altro programma** decide da dove continuano i numeri delle fatture e dei DDT e il progressivo dei file per lo SdI. Serve quando nell'anno hai già emesso documenti con un altro programma: senza, la prima fattura di una serie nell'anno ha il numero 1.

1. Premi **Riprendi la numerazione** (serve la rete: senza, il pulsante è disattivato). Si apre il pannello **Numerazione da un altro programma**.
2. In **Progressivo dei file per lo SdI** premi **Imposta l'ultimo progressivo** e scrivi quello dell'ultimo file inviato con l'altro programma. Il progressivo va solo avanti.
3. In **Ultimo documento di una serie** scegli **Serie** e **Anno**, premi **Indica l'ultimo documento** e scrivi numero e data dell'ultimo documento dell'altro programma. Si indica solo prima del primo documento della serie in quell'anno.

Ogni modifica chiede un **Motivo**, da 10 a 300 caratteri, e si conferma con **Salva**. I passi completi e le regole sono in [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/#riprendere-la-numerazione-da-un-altro-programma).

## Regole e controlli

- Ogni salvataggio del branding, delle impostazioni operative e dei dati del frantoio scrive nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) l'evento delle impostazioni modificate con i soli nomi dei campi cambiati, mai i valori.
- La numerazione da un altro programma scrive eventi propri: **Progressivo d'invio allo SdI impostato** e **Punto di partenza della numerazione delle fatture impostato**, anche per i DDT.
- Le impostazioni non si modificano senza rete.
- Le regole che decidono avvisi, conferme e blocchi delle singole funzioni non sono qui: sono nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

<!-- DA VERIFICARE: il salvataggio di Pesate e tara (PATCH /weighing-settings/, apps/backend/oilmill/views/settings_dashboard.py WeighingSettingsView) non scrive alcun evento nel Registro attività; segnalato come possibile mancanza. -->

## Problemi frequenti

**Il pulsante di salvataggio è disattivato.** I valori non sono stati caricati: c'è un errore in cima al riquadro. Ricarica la pagina. Nei due riquadri dei dati del frantoio il pulsante resta disattivato anche finché non cambi un campo.

**Una partita non parte e compare "Capacità di molitura raggiunta".** Ci sono già tante partite **In molitura** quante **Moliture contemporanee**. Completa una molitura o alza il valore.

**Dopo aver cambiato la tara le pesate di ieri hanno ancora il netto vecchio.** È voluto: la tara si calcola quando la pesata viene registrata.

**Il DDT non si emette.** Mancano ragione sociale, sede legale o partita IVA del frantoio.

## Vedi anche

- [Interfaccia](/manuale/per-iniziare/interfaccia/): preferenze personali e notifiche
- [Configurazione](/manuale/amministrazione/configurazione/): bilancia, SSO, canali email e SMS
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Coda](/manuale/funzioni/conferimento/coda/)

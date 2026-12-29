---
title: Schermi pubblici
description: La TV della coda, la pagina della pesata aperta dal QR, lo sblocco del nome e l'area cliente con il PIN; cosa vede il cliente e quali dati non compaiono mai.
sidebar:
  order: 6
---
<!-- uc: UC-MOL-03, UC-COM-01 -->


I clienti seguono la lavorazione delle loro olive senza account, da quattro schermi:

- la **Vista pubblica**, sulla TV della sala;
- la pagina della pesata, che si apre inquadrando il QR della ricevuta o della TV;
- lo sblocco del nome, che mostra il nome completo a chi conosce la data di nascita del cliente;
- l'**Area cliente**, che si apre con il PIN stampato sulla copia cliente della ricevuta.

Questa pagina serve a chi accende la TV e a chi spiega ai clienti cosa vedono. Le pagine pubbliche
della prenotazione sono in [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/#la-prenotazione-online-dei-clienti).
Dal menu, in **Lavorazione**, apri **Vista pubblica** per vedere la TV come la vedono i clienti.

<!-- screenshot: public-queue-tv | /public_queue | anonimo | La Vista Pubblica sulla TV con le partite in molitura e pronte e i loro QR -->

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Vista pubblica** (anche senza accesso, sulla TV) | sì | sì | sì | sì | sì | sì |
| **Rigenera link pubblico** di una pesata | sì | sì | sì | — | — | — |
| Cambiare rotazione e numero di clienti della **Vista pubblica** | sì | sì | — | — | — | — |
| Cambiare **Durata di una molitura** e **Moliture contemporanee**, da cui vengono i tempi stimati | sì | sì | — | — | — | — |

Il cliente, senza account:

- apre la **Vista pubblica** e la pagina della pesata dal QR;
- vede il proprio nome completo se conosce la data di nascita registrata nella sua scheda;
- apre l'**Area cliente** con il PIN della sua copia cliente.

## La Vista Pubblica sulla TV

### Cosa mostra

- Il nome e il logo del frantoio, l'orologio con i secondi e la data.
- I conteggi: **Partite**, **In attesa**, **In molitura**, **Pronte per il ritiro** e **Prossimo
  avvio**, cioè fra quanti minuti si stima che parta la prossima molitura.
- **Molitura e ritiro**: una scheda per ogni partita in molitura e per ogni partita pronta, con il
  numero (**#12**), lo stato (**In molitura** o **Pronte**), il **Cliente** con il nome mascherato,
  il **Codice cliente**, i kg di **Olive**, la **Fine prevista** per quelle in molitura, l'ora
  **Pronta alle** per quelle pronte, e il QR. Se le schede non stanno in una schermata, le pagine
  ruotano da sole (**Pagina N/M**, **cambio tra N s**); si va avanti e indietro anche con
  **Pagina precedente** e **Pagina successiva** o con le frecce della tastiera.
- **Stato della molitura**: le partite **In molitura** con i kg e **Avviata alle**, e le partite
  **Pronte** con kg, litri di olio e **pronta dalle**, dalla prima finita.

Le partite ancora in coda non hanno una scheda: la TV le conta in **In attesa**. La loro posizione
e l'inizio stimato il cliente li vede dalla pagina del QR della sua ricevuta. Le partite del
frantoio compaiono come **Conto proprio**, senza QR. Senza partite in molitura o pronte la TV
mostra **Nessuna partita in molitura o pronta**.

Il nome è sempre mascherato con le iniziali: «Cliente Prova» diventa «C\*\*\* P\*\*\*».

### I tempi stimati

I tempi vengono dalla **Durata di una molitura** e dalle **Moliture contemporanee** delle
[Impostazioni](/manuale/amministrazione/impostazioni/), sezione **Molitura e tempi attesi**. Ogni
partita in coda prende la prima linea che si libera e la tiene per una durata. Una molitura che
dura più o meno del previsto sposta le stime di tutte quelle dopo: sono indicazioni, non
appuntamenti.

### Accendere la TV

1. Su un computer dell'ufficio apri **Vista pubblica** dal menu e copia l'indirizzo dal browser.
2. Sulla TV, o sul computer collegato alla TV, apri quell'indirizzo senza entrare con un
   utente: la Vista Pubblica non chiede l'accesso.
3. Metti il browser a schermo intero.

La pagina è nella lingua scelta su quel dispositivo o, se manca, in quella del browser. Per
fissarla aggiungi all'indirizzo `?lang=it` o `?lang=en`.
Dove il browser lo permette, la pagina tiene acceso lo schermo.

Come rendere la TV raggiungibile e far puntare i QR all'indirizzo giusto, anche fuori dalla rete
del frantoio, è spiegato in [Coda pubblica](/manuale/installazione/coda-pubblica/).
Rotazione automatica, **Massimo di clienti pronti per schermata** e **Intervallo di rotazione**
(valori iniziali: rotazione accesa, 12 clienti, 15 secondi) sono nelle
[Impostazioni](/manuale/amministrazione/impostazioni/), sezione **Vista pubblica**.

:::caution
Non lasciare sulla TV una sessione aperta con un utente: dalla vista a schermo intero si
raggiungono il menu e le altre pagine del ruolo.
:::

### Rimettere la TV in funzione

La TV legge i dati ogni 30 secondi. Conserva sul dispositivo una copia mascherata dell'ultima coda,
così riparte anche se il server non risponde. Non mostra mai come attuali dati vecchi:

- **Dati non aggiornati da N min** (o **Dati non aggiornati**, nel primo minuto): la TV mostra gli
  ultimi dati che ha. Compare quando l'ultima lettura non è riuscita, quando i dati vengono dalla
  copia del dispositivo, o quando l'ultima lettura riuscita ha più di 60 secondi. Si aggiorna da
  sola quando il server torna a rispondere.
- **Coda non disponibile** con **Il server non risponde: nuovo tentativo ogni 30 secondi.**: la TV
  non ha ancora dati. Aspetta, oppure controlla la rete della TV.
- Premi **Aggiorna** per un nuovo tentativo subito.
- Se non basta, ricarica la pagina del browser, poi spegni e riaccendi il browser della TV.
- Se la TV mostra la pagina di accesso, l'indirizzo è sbagliato: riaprilo come in
  [Accendere la TV](#accendere-la-tv).
- Se i QR si aprono sul telefono ma non trovano la pagina, l'indirizzo pubblico del frantoio non è
  configurato: chiama chi ha installato il programma.

## La pagina della pesata dal QR

Il cliente inquadra il QR con il telefono e apre la **Scheda pubblica della pesata**. Il QR della
ricevuta apre la sua pesata; il QR della TV apre la prima pesata della partita.

La pagina mostra:

- **Pesata** con il numero e lo **Stato**: **Da validare** o **Validata** finché la pesata non è in
  coda, poi lo stato della partita (**In attesa**, **In molitura**, **Pronto**, **Ritirato**);
- **Numero in coda**, cioè il numero della partita;
- **Netto** e **Tara**;
- il **Cliente** mascherato, oppure **Non associato**;
- in **Dettagli**: **Data e ora**, **Fonte**, **Codice cliente** e, mentre la partita è in coda,
  **Inizio stimato** e **Fine prevista**;
- **Mostra il nome del cliente**, per lo sblocco del nome;
- l'**Area cliente**, con il campo del PIN.

Il link vale finché l'olio non è ritirato, poi altri 30 giorni. Per una pesata che non entra in
nessuna partita vale 60 giorni. Un link scaduto o rigenerato dall'ufficio dà «Link scaduto o
revocato».

## Mostrare il nome del cliente

Il QR compare anche sulla TV, quindi chiunque in sala può aprire la pagina. Per questo il nome
completo si vede solo con la data di nascita.

1. Nella pagina della pesata il cliente preme **Mostra il nome del cliente**.
2. Nella pagina **Sblocco nome pubblico** scrive la **Data di nascita** completa.
3. Preme **Verifica e sblocca**. Se la data è quella della scheda del cliente compare **Nome:** con
   il nome completo.

Il nome compare solo sul telefono di chi lo ha chiesto, mai sulla TV. Se la scheda del cliente non
ha la data di nascita, la risposta è «Dati cliente non disponibili»: l'ufficio la aggiunge in
[Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/). Ogni sblocco riuscito resta registrato
nel [Registro attività](/manuale/funzioni/controllo/movimenti/).

## L'Area cliente con il PIN

L'**Area cliente** mostra al cliente tutta la sua partita.

1. Nella pagina della pesata il cliente scrive il **PIN della ricevuta**: 6 cifre, stampato
   sulla copia cliente della ricevuta.
2. Preme **Apri l'area cliente**.

L'area mostra:

- **Partita n. N – campagna AAAA/AA** e i passaggi **Conferito**, **In coda**, **In molitura**,
  **Pronto**, **Ritirato**, con **Inizio previsto** e **Fine prevista** mentre la partita aspetta
  o è in molitura;
- l'**Olio**: **Olio in kg**, **Olio in litri**, **Resa** e la data di fine molitura;
- le **Pesate** della partita: data e ora, lordo, cassette, tara, netto, provenienza (cultivar,
  BIO, DOP/IGP, data di raccolta) e stato;
- gli **Addebiti**, **Provvisori** o **Definitivi**, con il totale e l'IVA;
- la **Consegna**: data, **Molenda (olio trattenuto)**, **Olio restituito**, **Importo in
  denaro**, **Restituito** o **In deposito** con l'olio in deposito;
- **Scarica la ricevuta**: una copia con il nome mascherato e senza PIN.

L'area si aggiorna da sola ogni minuto mentre la partita aspetta o è in molitura. L'accesso dura 30
minuti in quella scheda del browser; poi compare **Sessione terminata: inserisci il PIN
dell'ultima ricevuta.** e il cliente riscrive il PIN. **Esci** chiude l'accesso subito.

Le partite conto proprio del frantoio non hanno area cliente.

<!-- screenshot: public-portal | /public/weighing | anonimo | Area cliente aperta con il PIN: stato della partita, olio, pesate e addebiti -->

## Cosa non compare mai

Sulla TV, sulla pagina del QR, nello sblocco e nell'area cliente non compaiono mai:

- codice fiscale, partita IVA, telefono, email e indirizzo del cliente;
- il nome completo, salvo con lo sblocco della data di nascita e solo sul telefono del cliente;
- le particelle catastali;
- nell'area cliente: crediti, pagamenti, documenti fiscali, fascicolo aziendale, correzioni
  dell'olio e botti;
- i dati delle prenotazioni.

La copia che la TV conserva sul dispositivo contiene solo i dati già mascherati. Il PIN non resta
mai sul telefono del cliente né nel programma: il programma ne conserva solo un'impronta, il
telefono tiene solo un accesso valido 30 minuti.

## Regole e controlli

**Tentativi errati.** Data di nascita e PIN contano sugli stessi contatori della pesata:

- ogni 5 tentativi errati il link si blocca per un'ora: «Troppi tentativi: riprova più tardi.»
  nello sblocco del nome, **PIN non corretto. Troppi tentativi: l'accesso è bloccato per un'ora.**
  nell'area cliente;
- dopo 15 tentativi errati in tutto, sblocco e area cliente non funzionano più: «Sblocco non più
  disponibile per questo ticket: rivolgiti all'ufficio.» e **Accesso bloccato per questa ricevuta:
  rivolgiti all'ufficio per una nuova ricevuta.**;
- un tentativo riuscito non azzera i contatori: li azzerano solo una nuova copia cliente (nuovo
  PIN) o la rigenerazione del link.

Il QR della TV è lo stesso link della ricevuta della prima pesata della partita, con gli stessi
contatori. Chiunque in sala lo inquadri e sbagli il PIN o la data di nascita consuma i tentativi di
quella ricevuta e può bloccare l'accesso del cliente.

A ogni blocco l'ufficio riceve la notifica **Link di una ricevuta bloccato** e rimedia con
[Rigenera link pubblico](/manuale/funzioni/conferimento/ricevute-e-provenienza/#rigenerare-il-link-pubblico)
e una nuova copia cliente.

**Richieste dallo stesso dispositivo.** Oltre un certo numero di tentativi al minuto dallo stesso
dispositivo il programma risponde **Troppe richieste da questo dispositivo: riprova tra un
minuto.**

**Un PIN alla volta.** Ogni copia cliente stampata ha un nuovo PIN e il precedente smette di
funzionare. La copia frantoio non cambia il PIN.

## Cosa dire ai clienti

- «Inquadri il QR della ricevuta: vede lo stato della sua pesata e quando parte la molitura.»
- «Il PIN sulla ricevuta apre la sua area: olio, pesate, addebiti e consegna.»
- «Sulla TV il nome è mascherato: per vederlo intero serve la sua data di nascita, e compare solo
  sul suo telefono.»
- «Se ha perso la ricevuta o il PIN non funziona, gliene stampiamo una nuova.»
- «I tempi sulla TV sono stime: dipendono da quanto durano le moliture prima della sua.»

## Problemi frequenti

**Il cliente non vede la sua partita sulla TV.** La partita è ancora in coda: la TV mostra solo le
partite in molitura e pronte. Il cliente vede posizione e tempi dal QR della sua ricevuta.

**«Link scaduto o revocato».** L'olio è stato ritirato da più di 30 giorni, oppure l'ufficio ha
rigenerato il link. Stampa una nuova copia cliente.

**«Questa pesata non ha ancora un PIN: chiedi la ricevuta all'ufficio.»** Non è mai stata stampata
una copia cliente, oppure il link è stato rigenerato dopo. Stampa la copia cliente.

**«PIN non corretto».** Il cliente ha una ricevuta vecchia, ristampata dopo. Controlla che usi
l'ultima copia cliente.

**Il PIN giusto non funziona dal QR della TV o dal link del messaggio «olio pronto».** Ogni PIN vale
solo sul link della sua pesata. La TV e il messaggio «olio pronto» aprono la prima pesata della
partita: il PIN stampato sulla ricevuta di una pesata successiva lì è sbagliato, e i tentativi
falliti contano sulla ricevuta della prima pesata. Il cliente inquadri il QR della ricevuta che
porta quel PIN: l'area cliente mostra comunque tutta la partita.

**La TV mostra tra le «Pronte» una partita che in coda non c'è più.** La partita è pronta da più di
due giorni senza ritiro ed è finita nell'**Archivio** della coda, mentre la TV la mostra finché non è
ritirata. Vedi [Coda](/manuale/funzioni/conferimento/coda/#la-bacheca).

**La TV mostra «Dati non aggiornati».** Vedi [Rimettere la TV in funzione](#rimettere-la-tv-in-funzione).

## Vedi anche

- [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Coda pubblica](/manuale/installazione/coda-pubblica/)
- [Impostazioni](/manuale/amministrazione/impostazioni/)
- [Clienti e schermi pubblici](/manuale/ruoli/clienti/)

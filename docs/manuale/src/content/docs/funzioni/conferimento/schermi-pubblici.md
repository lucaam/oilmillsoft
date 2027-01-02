---
title: Schermi pubblici
description: La TV della coda e la pagina della partita dal suo QR, la pagina della pesata dal QR della ricevuta, lo sblocco del nome e l'area cliente con il PIN; cosa vede il cliente e quali dati non compaiono mai.
sidebar:
  order: 6
---
<!-- uc: UC-MOL-03, UC-COM-01 -->


I clienti seguono la lavorazione delle loro olive senza account, da cinque schermi:

- la **Vista pubblica**, sulla TV della sala;
- la pagina della partita, che si apre inquadrando il QR della TV;
- la pagina della pesata, che si apre inquadrando il QR della ricevuta;
- lo sblocco del nome, che mostra il nome completo a chi conosce la data di nascita del cliente;
- l'**Area cliente**, che si apre con il PIN stampato sulla copia cliente della ricevuta.

Questa pagina serve a chi accende la TV e a chi spiega ai clienti cosa vedono. Le pagine pubbliche
della prenotazione sono in [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/#la-prenotazione-online-dei-clienti).
Dal menu, in **Lavorazione**, apri **Vista pubblica** per vedere la TV come la vedono i clienti.

<!-- screenshot: public-queue-tv | /public_queue | anonimo | La Vista Pubblica sulla TV con le partite in molitura e pronte e i loro QR -->

![La Vista Pubblica sulla TV con le partite in molitura e pronte e i loro QR](../../../../assets/screenshot/public-queue-tv.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Vista pubblica** (anche senza accesso, sulla TV) | sì | sì | sì | sì | sì | sì |
| **Rigenera link pubblico** di una pesata | sì | sì | sì | — | — | — |
| Cambiare rotazione e numero di clienti della **Vista pubblica** | sì | sì | — | — | — | — |
| Cambiare **Durata di una molitura** e **Moliture contemporanee**, da cui vengono i tempi stimati | sì | sì | — | — | — | — |

Il cliente, senza account:

- apre la **Vista pubblica** e, dal QR della TV, la pagina della sua partita;
- apre la pagina della pesata dal QR della ricevuta;
- vede il proprio nome completo se conosce la data di nascita registrata nella sua scheda;
- apre l'**Area cliente** con il PIN della sua copia cliente.

## La Vista Pubblica sulla TV

### Cosa mostra

- Il nome e il logo del frantoio, l'orologio con i secondi e la data.
- I conteggi: **Partite**, **In attesa**, **In molitura**, **Pronte per il ritiro** e **Prossimo
  avvio**, cioè fra quanti minuti si stima che parta la prossima molitura.
- **Molitura e ritiro**: una scheda per ogni partita in molitura e per ogni partita pronta, con il
  numero (**#12**), lo stato (**In molitura** o **Pronte**), il **Cliente** con il nome mascherato,
  il **Codice cliente**, i kg di **Olive**, in **Fine prevista** l'ora di fine stimata per quelle
  in molitura (**A momenti** quando quell'ora è passata), l'ora **Pronta alle** per quelle pronte,
  e il QR della partita. Se le schede non stanno in una schermata, le pagine ruotano da sole
  (**Pagina N/M**, **cambio tra N s**); si va avanti e indietro anche con **Pagina precedente** e
  **Pagina successiva** o con le frecce della tastiera.
- **Stato della molitura**: le partite **In molitura** con i kg, **Avviata alle** e la fine
  stimata (**Fine prevista alle …**, oppure **Fine prevista a momenti**), e le partite **Pronte**
  con kg, litri di olio e **pronta dalle**, dalla prima finita.

Sulla TV **Molitura e ritiro** e **Stato della molitura** stanno affiancati. Aperta su un telefono,
la vista li mette in una colonna sola, uno sotto l'altro, e la pagina scorre.

Le partite ancora in coda non hanno una scheda: la TV le conta in **In attesa**. La loro posizione
e l'inizio stimato il cliente li vede dalla pagina del QR della sua ricevuta. Le partite del
frantoio compaiono come **Conto proprio**, senza QR. Senza partite in molitura o pronte la TV
mostra **Nessuna partita in molitura o pronta**.

Il nome è sempre mascherato con le iniziali: «Cliente Prova» diventa «C\*\*\* P\*\*\*».

### I tempi stimati

I tempi vengono dalla durata di una molitura e dalle **Moliture contemporanee** delle
[Impostazioni](/manuale/amministrazione/impostazioni/), sezione **Molitura e tempi attesi**. La
durata è la media delle ultime 20 moliture concluse, quando ce ne sono almeno 3; prima vale la
**Durata di una molitura** delle impostazioni.

- Ogni partita in coda prende il primo posto che si libera tra le moliture contemporanee e lo tiene
  per una durata.
- Una partita in molitura finisce, nella stima, una durata dopo la sua ora di avvio.
- Se la molitura dura di più, la TV scrive **A momenti** nella scheda e **Fine prevista a
  momenti** in **Stato della molitura**, finché la partita non è completata. Anche la pagina della
  pesata e l'area cliente scrivono **A momenti** come **Fine prevista**, mai un'ora già passata.

Una molitura che dura più o meno del previsto sposta le stime di tutte quelle dopo: sono
indicazioni, non appuntamenti. La TV mostra anche **Avviata alle** in **Stato della molitura**.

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

## La pagina della partita dal QR della TV

Il cliente inquadra con il telefono il QR di una scheda della TV e apre la pagina della sua partita.
La pagina non chiede né PIN né data di nascita. Mostra:

- il nome e il logo del frantoio;
- il numero della partita (**#12**) con la campagna, per esempio «Partita della campagna 2026/27»;
- lo stato: **In molitura** o **Pronta**, oppure **In coda** se la partita torna in coda;
- i kg di **Olive**;
- il **Cliente**: codice cliente e nome mascherato, come sulla TV;
- mentre la partita è in coda, **Attesa stimata**, **Inizio molitura previsto** e **Fine
  molitura prevista**.

Per una partita in molitura la pagina non mostra attesa né inizio: mostra solo **Fine molitura
prevista** (vedi [I tempi stimati](#i-tempi-stimati)). Per una partita pronta non mostra orari.

La pagina si aggiorna da sola ogni 30 secondi.

Dal QR della TV non si aprono lo sblocco del nome né l'**Area cliente**: per quelli serve il QR
della ricevuta.

- **La partita non è più in coda**: l'olio è stato ritirato. Il QR della TV smette di funzionare al
  ritiro; i dettagli restano nella pagina della pesata, dal QR della ricevuta.
- **Link non valido**: l'indirizzo non è quello di un QR della TV. Il cliente inquadri di nuovo il
  QR sullo schermo.
- **Impossibile leggere la partita.** con **Riprova**: il server non ha risposto alla prima
  lettura. Il cliente prema **Riprova**.
- **Dati non aggiornati: ultima lettura alle …**: una lettura successiva non è riuscita. La pagina
  resta con i dati dell'ultima lettura riuscita, fatta all'ora indicata. L'avviso sparisce alla
  prima lettura che riesce: la pagina riprova da sola ogni 30 secondi.

<!-- screenshot: public-partita-qr-tv | /public/partita?t=11:XeMyXf93GQqB47JbydJjlcNASI62GGgpZ3hUar5KqXM | anonimo | La pagina della partita aperta dal QR della TV: numero, stato, kg e cliente mascherato -->

![La pagina della partita aperta dal QR della TV: numero, stato, kg e cliente mascherato](../../../../assets/screenshot/public-partita-qr-tv.png)

## La pagina della pesata dal QR della ricevuta

Il cliente inquadra con il telefono il QR della ricevuta e apre la **Scheda pubblica della pesata**
di quella pesata. La stessa pagina si apre dal link del messaggio «olio pronto», che porta alla
pesata dell'ultima copia cliente stampata per la partita, o alla prima pesata se non ne è stata
stampata nessuna.

La pagina mostra:

- lo **Stato**: **Da validare** o **Validata** finché la pesata non è in coda, poi lo stato della
  partita (**In attesa**, **In molitura**, **Pronto**, **Ritirato**). Il numero della pesata non
  compare;
- **Numero in coda**, cioè il numero della partita;
- **Netto di questa pesata** e **Tara di questa pesata**: i pesi di questa pesata, non dell'intera
  partita;
- il **Cliente** mascherato, oppure **Non associato**;
- in **Dettagli**: **Data e ora** e **Codice cliente**. Mentre la partita è in coda,
  anche **Inizio stimato** e **Fine prevista**. Mentre è in molitura, **In molitura** con l'ora in
  cui la molitura è partita («dalle …») e **Fine prevista**;
- **Mostra il nome del cliente**, per lo sblocco del nome;
- l'**Area cliente**, con il campo del PIN.

Se la pagina non si legge compare l'errore con **Riprova**, tranne per un link che non esiste,
scaduto o revocato.

Il link vale finché l'olio non è ritirato, poi altri 30 giorni. Per una pesata che non entra in
nessuna partita vale 60 giorni. Un link scaduto dà «Link scaduto o revocato». Il QR di una copia
superata, perché l'ufficio ha rigenerato il link o la pesata è passata a un altro cliente, dà «Link
non trovato.».

## Mostrare il nome del cliente

Nella pagina della pesata il nome è mascherato. Il nome completo si vede solo con la data di
nascita.

1. Nella pagina della pesata il cliente preme **Mostra il nome del cliente**.
2. Nella pagina **Sblocco nome pubblico** scrive la **Data di nascita** completa.
3. Preme **Verifica e sblocca**. Se la data è quella della scheda del cliente compare **Nome:** con
   il nome completo.

Il nome compare solo sul telefono di chi lo ha chiesto, mai sulla TV. Se la scheda del cliente non
ha la data di nascita, la risposta è «Dati cliente non disponibili»: l'ufficio la aggiunge in
[Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/). Ogni sblocco riuscito resta registrato
nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione) per i giorni
di **Conservazione degli eventi tecnici** (il valore predefinito è 400).

## L'Area cliente con il PIN

L'**Area cliente** mostra al cliente tutta la sua partita.

1. Nella pagina della pesata, aperta dal QR della ricevuta, il cliente scrive il **PIN della
   ricevuta**: 6 cifre, stampato sulla copia cliente della ricevuta.
2. Preme **Apri l'area cliente**.

L'area mostra:

- **Partita n. N – campagna AAAA/AA** e i passaggi **Conferito**, **In coda**, **In molitura**,
  **Pronto**, **Ritirato**. Mentre la partita è in coda, sotto i passaggi compaiono **Inizio
  previsto** e **Fine prevista**. Mentre è in molitura, **In molitura** con l'ora in cui la molitura
  è partita («dalle …») e **Fine prevista**;
- l'**Olio**: **Olio in kg**, **Olio in litri**, **Resa** e la data di fine molitura;
- le **Pesate** della partita: data e ora, lordo, cassoni, tara, netto, provenienza (cultivar,
  BIO, DOP/IGP, data di raccolta) e stato;
- gli **Addebiti**, **Provvisori** o **Definitivi**, con il totale e l'IVA;
- la **Consegna**: data, **Molenda (olio trattenuto)**, **Olio restituito**, **Importo in
  denaro**, **Restituito** o **In deposito** con l'olio in deposito;
- **Scarica la ricevuta**: una copia con il nome mascherato e senza PIN.

L'area si aggiorna da sola ogni minuto mentre la partita aspetta o è in molitura. L'accesso dura 30
minuti in quella scheda del browser; poi compare **Sessione terminata: inserisci il PIN
dell'ultima ricevuta.** e il cliente riscrive il PIN. **Esci** chiude l'accesso subito.

Le partite conto proprio del frantoio non hanno area cliente.

<!-- screenshot: public-portal | /public/weighing?t=ManualeAreaCliente2026 | anonimo | Area cliente aperta con il PIN: stato della partita, olio, pesate e addebiti -->

![Area cliente aperta con il PIN: stato della partita, olio, pesate e addebiti](../../../../assets/screenshot/public-portal.png)

## Cosa non compare mai

Sulla TV, sulle pagine aperte dai QR, nello sblocco e nell'area cliente non compaiono mai:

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
  disponibile per questa ricevuta: rivolgiti all'ufficio.» e **Accesso bloccato per questa ricevuta:
  rivolgiti all'ufficio per una nuova ricevuta.**;
- un tentativo riuscito non azzera i contatori: li azzerano solo una nuova copia cliente (nuovo
  PIN) o la rigenerazione del link.

I tentativi si fanno solo dalla pagina della pesata, cioè dal QR della ricevuta o dal link del
messaggio «olio pronto». La pagina della partita aperta dal QR della TV non chiede né PIN né data di
nascita: chi la inquadra in sala non consuma i tentativi di nessun cliente.

A ogni blocco l'ufficio riceve la notifica **Link di una ricevuta bloccato** e rimedia con
[Rigenera link pubblico](/manuale/funzioni/conferimento/ricevute-e-provenienza/#rigenerare-il-link-pubblico)
e una nuova copia cliente.

**Richieste dallo stesso dispositivo.** Sblocco del nome e PIN accettano insieme, per impostazione
predefinita, 10 tentativi al minuto dallo stesso indirizzo di rete. Contano anche i tentativi con un
link inesistente o scaduto. Oltre, la risposta dice quanto aspettare: «Troppe
richieste: riprova tra … secondi.». Se il server non indica l'attesa, nell'area cliente compare
**Troppe richieste da questo dispositivo: riprova tra un minuto.**

**Un PIN alla volta.** Ogni copia cliente stampata ha un nuovo PIN e il precedente smette di
funzionare. La copia frantoio non cambia il PIN.

**Il QR della TV è della partita.** Vale finché l'olio non è ritirato. Non dipende dalle ricevute:
**Rigenera link pubblico** e una nuova copia cliente non lo cambiano.

## Cosa dire ai clienti

- «Inquadri il QR della ricevuta: vede lo stato della sua pesata e quando parte la molitura.»
- «Il QR sulla TV mostra solo stato e kg della sua partita: per l'area cliente serve il QR della
  ricevuta, con il PIN.»
- «Il PIN sulla ricevuta apre la sua area: olio, pesate, addebiti e consegna.»
- «Sulla TV il nome è mascherato: per vederlo intero serve la sua data di nascita, e compare solo
  sul suo telefono.»
- «Se ha perso la ricevuta o il PIN non funziona, gliene stampiamo una nuova.»
- «I tempi sulla TV sono stime: dipendono da quanto durano le moliture prima della sua.»

## Problemi frequenti

**Il cliente non vede la sua partita sulla TV.** La partita è ancora in coda: la TV mostra solo le
partite in molitura e pronte. Il cliente vede posizione e tempi dal QR della sua ricevuta.

**«Link scaduto o revocato».** L'olio è stato ritirato da più di 30 giorni, oppure la pesata non è
entrata in nessuna partita entro 60 giorni. Stampa una nuova copia cliente.

**«Link non trovato.»** Il cliente usa una copia superata: l'ufficio ha rigenerato il link, oppure
la pesata è passata a un altro cliente. Stampa una nuova copia cliente.

**«Questa pesata non ha ancora un PIN: chiedi la ricevuta all'ufficio.»** Non è mai stata stampata
una copia cliente, oppure il link è stato rigenerato dopo. Stampa la copia cliente.

**«PIN non corretto».** Il cliente ha una ricevuta vecchia, ristampata dopo. Controlla che usi
l'ultima copia cliente.

**Il PIN giusto non funziona dal link del messaggio «olio pronto».** Ogni PIN vale solo sul link
della sua pesata. Il messaggio «olio pronto» apre la pesata dell'ultima copia cliente stampata al
momento dell'invio: il PIN di una ricevuta stampata prima, per un'altra pesata della partita, lì è
sbagliato, e i tentativi falliti contano su quella pesata. Il cliente inquadri il QR della
ricevuta che porta il suo PIN: l'area cliente mostra comunque tutta la partita.

**Dal QR della TV il cliente non trova il campo del PIN.** Il QR della TV apre solo la pagina della
partita. Per l'area cliente il cliente inquadri il QR della sua ricevuta.

**«La partita non è più in coda».** Compare dal QR della TV dopo il ritiro dell'olio. Il cliente
usi il QR della ricevuta, che vale ancora 30 giorni dal ritiro.

**Sulla TV una partita in molitura dice «A momenti».** La molitura dura più della stima: l'ora di
fine prevista è passata e la partita non è ancora completata. La fine vera è quella del
completamento, che fa passare la partita tra le **Pronte**. Nella pagina della pesata e nell'area
cliente, intanto, la **Fine prevista** dice **A momenti**.

**La TV mostra «Dati non aggiornati».** Vedi [Rimettere la TV in funzione](#rimettere-la-tv-in-funzione).

## Vedi anche

- [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Coda pubblica](/manuale/installazione/coda-pubblica/)
- [Impostazioni](/manuale/amministrazione/impostazioni/)
- [Clienti e schermi pubblici](/manuale/ruoli/clienti/)

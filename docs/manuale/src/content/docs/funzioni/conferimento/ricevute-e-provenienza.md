---
title: Ricevute e provenienza
description: Stampare la ricevuta di conferimento con QR e PIN, rigenerare il link del QR, registrare cultivar, raccolta, BIO, DOP/IGP e particelle, e il DDT del cliente.
sidebar:
  order: 2
---
<!-- uc: UC-CON-03, UC-CON-04 -->


Dopo la pesata il cliente riceve una ricevuta di conferimento: un documento non fiscale con il
QR della lavorazione e il PIN della sua area cliente. Sulla stessa pesata si registrano la
provenienza delle olive e il documento di trasporto con cui il cliente le ha portate. Tutto si fa
dalla pagina **Pesate**, dal menu della riga o dalla scheda della pesata. Dal menu, in **Lavorazione**, apri
**Pesate**.

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Stampare e ristampare la **Ricevuta** (copia cliente o frantoio) | sì | sì | sì | — | sì | — |
| **Rigenera link pubblico** del QR | sì | sì | sì | — | — | — |
| **Provenienza** di una pesata non validata | sì | sì | sì | — | sì | — |
| **Provenienza** di una pesata validata, con la partita non ancora in molitura | sì | sì | sì | — | — | — |
| **Provenienza** dopo l'avvio della molitura | sì | sì | — | — | — | — |
| Aggiungere, rinominare, disattivare ed eliminare le cultivar | sì | sì | — | — | — | — |

Il **DDT del cliente** segue le stesse regole della provenienza: chi registra le pesate fino alla
validazione, il personale d'ufficio fino all'avvio della molitura, poi solo gli amministratori. Il
pulsante compare solo a chi in quel momento può cambiarlo; agli altri il DDT già registrato compare
in sola lettura nella scheda della pesata (vedi [Il DDT del cliente](#il-ddt-del-cliente)).

Ricevuta, provenienza e DDT richiedono la rete.

## Stampare la ricevuta di conferimento

1. Nel menu della pesata scegli **Ricevuta**. La pesata deve avere un cliente.
2. In **Formato** scegli **Termica 80 mm**, **Termica 58 mm** o **A4**.
3. In **Copia** scegli:
   - **Copia cliente (con PIN)**: da dare al cliente;
   - **Copia frantoio (senza PIN)**: da archiviare, con lo spazio per la firma del conferente.
4. Premi **Stampa ricevuta**. Il PDF si apre per la stampa.
5. Per la copia cliente, il riquadro **Ricevuta n. N – campagna AAAA/AA** mostra anche il **PIN**:
   è lo stesso stampato sulla ricevuta (**PIN:**). Resta a video finché non chiudi la finestra.

Formato e **Apri la ricevuta dopo ogni pesata manuale** restano memorizzati su questo dispositivo.
Con quest'ultima scelta attiva, dopo una pesata manuale la finestra della ricevuta si apre da
sola; altrimenti compare **Pesata registrata: vuoi la ricevuta?** con **Stampa ricevuta**.

La ricevuta è nella lingua del cliente indicata nella sua scheda (italiano o inglese).

<!-- screenshot: weighings-ricevuta | /weighings | office | Finestra della ricevuta con formato, copia e PIN dopo la stampa -->

![Finestra della ricevuta con formato, copia e PIN dopo la stampa](../../../../assets/screenshot/weighings-ricevuta.png)

## Cosa c'è sulla ricevuta

- logo e nome del frantoio;
- il titolo «Ricevuta di conferimento olive n. N – campagna AAAA/AA» e la copia («Copia cliente» o
  «Copia frantoio»);
- data e ora della pesata, numero e nome del cliente;
- lordo, cassoni, tara, netto, fonte (bilancia, muletto, manuale) e stato (validata o da
  validare);
- per le pesate della bilancia, l'«ID alibi» della pesa;
- il numero della partita, se la pesata è già in coda;
- la provenienza: cultivar, data e metodo di raccolta, biologico, certificazione;
- il QR con la scritta «Inquadra il QR per seguire la lavorazione.»;
- sulla copia cliente il riquadro del PIN; sulla copia frantoio la riga «Firma del conferente»;
- la scritta «Documento non fiscale».

## Ristampare la ricevuta

Per una ricevuta persa riapri **Ricevuta** e premi **Stampa ricevuta**. Nella stessa finestra,
dopo una stampa, il pulsante diventa **Ristampa**.

- Il numero della ricevuta resta lo stesso.
- Ogni copia cliente genera un nuovo PIN: il PIN della stampa precedente smette di
  funzionare e i tentativi errati sul portale ripartono da zero.
- La copia frantoio non cambia il PIN: **Copia frantoio: il PIN del cliente non cambia.**

:::tip
Stampa prima la copia frantoio e per ultima la copia cliente. Se ristampi la copia cliente dopo
averla consegnata, il PIN sulla carta del cliente non vale più.
:::

## Rigenerare il link pubblico

Il QR della ricevuta apre la pagina pubblica della pesata. Se chi ha la ricevuta, o il link del
messaggio «olio pronto», sbaglia più volte la data di nascita o il PIN, il link si blocca e il
cliente non entra più. L'ufficio riceve la notifica **Link di una ricevuta bloccato**. Dopo un
cambio di cliente non serve rigenerare: il programma riemette il link da solo (vedi
[Pesate](/manuale/funzioni/conferimento/pesate/#dopo-un-cambio-di-cliente-con-la-ricevuta-già-stampata)).

Il QR della TV è un altro link: apre solo la pagina della partita, senza PIN né data di nascita, e
non blocca mai la ricevuta. La rigenerazione non lo cambia.

1. Nel menu della pesata scegli **Rigenera link pubblico**. Si apre la conferma **Rigenera link
   pubblico**: "Nuovo QR: il vecchio smette di funzionare e il PIN viene cancellato. Ristampa la
   copia per il cliente per darne uno nuovo."
2. Premi **Rigenera link pubblico** per confermare, oppure **Annulla** per lasciare il link com'è.
   Dopo la conferma compare **Link pubblico rigenerato**.
3. Stampa una nuova **Copia cliente (con PIN)** e dalla al cliente.

Dopo la rigenerazione il vecchio QR non funziona più, lo sblocco del nome riparte da zero e la
pesata resta senza PIN: il cliente non entra nella sua area finché non stampi la nuova copia
cliente, che porta il nuovo QR e un nuovo PIN. Cosa vede il cliente dal QR è spiegato in
[Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/).

## Registrare la provenienza

La provenienza dice da dove vengono le olive e come sono state raccolte. Serve alla
tracciabilità, a molire separatamente le olive biologiche e quelle DOP o IGP, alle statistiche per
cultivar e alla ricevuta.

1. Nel menu della pesata scegli **Provenienza**. L'etichetta **Da indicare** segnala le pesate
   senza provenienza; altrimenti l'azione mostra **BIO**, **DOP**/**IGP** e la cultivar.
   Dopo una pesata manuale la finestra si apre da sola.
2. In **Cultivar** scegli la varietà: scrivi le prime lettere per cercarla. Se manca, un
   amministratore la scrive per intero e sceglie **Aggiungi la cultivar «nome»**.
3. Compila **Data di raccolta** e **Metodo di raccolta**: **A mano**, **Meccanica**, **Da terra**
   o **Non indicato**.
4. Accendi **Biologico (BIO)** solo per olive certificate biologiche.
5. In **DOP / IGP** scegli **DOP**, **IGP** o **Nessuna**. Con una certificazione scrivi la
   **Denominazione**, per esempio «Terra di Bari».
6. Aggiungi le particelle (vedi sotto).
7. Premi **Salva provenienza**.

Se il programma trova qualcosa da controllare, lo elenca in **Da controllare** senza impedire il
salvataggio. Quando la pesata non è più modificabile per il tuo ruolo, la finestra si apre in sola
lettura con il motivo.

### Le particelle catastali

Ogni pesata può avere fino a 20 particelle: **Comune** (dall'elenco ISTAT), **Sezione** se c'è,
**Foglio** e **Particella**.

1. Premi **Aggiungi particella** e compila la riga.
2. In **Particelle già usate dal cliente** il programma propone le particelle delle pesate
   precedenti dello stesso cliente: toccane una per aggiungerla. Se non riesce a leggerle, sotto
   le particelle compare "Le particelle già usate dal cliente non si leggono ora: inseriscile a
   mano.": compila le righe a mano.
3. Per togliere una riga usa **Togli la particella**.

Le particelle non compaiono sulla ricevuta, sulla TV, sul portale del cliente né nelle notifiche.

### Gestire l'elenco delle cultivar

Gli amministratori correggono l'elenco delle cultivar dalla finestra della provenienza.

1. Nella finestra **Provenienza della pesata** premi **Gestisci le cultivar**. Si apre
   **Cultivar** con tutte le cultivar del frantoio.
2. Per cambiare il nome di una cultivar correggi il **Nome** e premi **Salva il nome**. Sotto la
   riga compare un messaggio con i pulsanti per rispondere, diverso secondo che la cultivar sia già
   usata o no.
3. Per una cultivar che nessuna pesata e nessun contratto d'acquisto usano, compare "«…» non è
   usata da pesate o contratti: rinominarla non cambia nient'altro." Scegli una delle tre risposte:
   - **Rinomina**, per correggere il nome. Compare **Cultivar rinominata: …**;
   - **Crea nuova e disattiva questa**, per una cultivar diversa (vedi sotto);
   - **Annulla**, per lasciare tutto com'è. Il programma non salva niente.
4. Per una cultivar già usata da una pesata o da un contratto d'acquisto il nome non si cambia, e
   compare "«…» è già usata da pesate o contratti: il nome non si cambia. Crea una cultivar nuova
   e disattiva questa." Scegli una delle due risposte:
   - **Crea nuova e disattiva questa**: il programma aggiunge una cultivar con il nuovo nome e
     toglie la spunta da quella di prima. Compare **Cultivar creata: …. La precedente è
     disattivata.** Le pesate già registrate tengono la cultivar di prima. Se la nuova nasce ma la
     vecchia non si disattiva, sotto la riga compare "Creata «…», ma «…» è ancora attiva:
     disattivala tu (…).": togli tu la spunta come al passo 5;
   - **Annulla**, per lasciare tutto com'è.
5. Per toglierla dalle scelte togli la spunta da **Attiva: si può scegliere sulle pesate**. La
   cultivar resta sulle pesate che l'hanno; nella loro provenienza compare come **…
   (disattivata)**.
6. Per eliminarla premi **Elimina** e conferma **Eliminare «…»?** con **Elimina**. Il pulsante c'è
   solo sulle cultivar che nessuna pesata e nessun contratto d'acquisto usano.
7. Premi **Chiudi**.

Finché il messaggio è aperto il **Nome** non si modifica. Ogni modifica aggiorna subito il campo
**Cultivar** della provenienza che hai aperto.

Il nome di una cultivar già usata da una pesata o da un contratto d'acquisto non cambia più: lo
leggono le pesate, le ricevute ristampate, l'area del cliente e le statistiche per cultivar. Due
cultivar non possono avere lo stesso nome, nemmeno con maiuscole diverse. Le modifiche
richiedono la rete e restano nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/).

## Il DDT del cliente

Se il cliente porta le olive con un documento di trasporto, se ne registrano numero e data sulla
pesata.

1. Nel menu della pesata scegli **DDT del cliente** (o **DDT del cliente: …** con il numero, se
   c'è già). Si apre **DDT del cliente, pesata n. N**.
2. Scrivi il **Numero del documento** (al massimo 40 caratteri) e la **Data del documento**.
3. Premi **Salva**.

Se la data è più di tre giorni prima della pesata, il documento si salva ma la finestra resta
aperta con l'avviso **Il documento precede la pesata di N giorni: verificane la data.** Premi
**Chiudi** dopo averla controllata.

Quando il tuo ruolo non può più cambiare il DDT, per esempio il **Mulettista** dopo la validazione o
l'**Ufficio** con la partita in molitura, il menu della pesata non offre **DDT del cliente**. Apri la
pesata con **Apri la pesata**: nella scheda **DDT del cliente** riporta numero e data, in sola
lettura. Per correggerlo chiedi a chi ha il ruolo per farlo.

## Annullare l'ultima operazione

Il pulsante **Annulla ultima azione** della barra in alto riporta indietro l'ultimo salvataggio della provenienza
(**Ripristina la provenienza della pesata N**) e del DDT del cliente (**Ripristina il DDT della
pesata n. N**), se nessuno ha cambiato la pesata nel frattempo. La stampa della ricevuta e la rigenerazione del link non si annullano: il numero resta
assegnato e il PIN è già sulla carta.

## Regole e controlli

**Ricevuta.**

- È un documento non fiscale.
- Il numero si assegna alla prima stampa ed è progressivo nella campagna SIAN della data della
  pesata: una pesata del 30 giugno stampata il 1° luglio resta nella campagna precedente. La
  partita invece prende la campagna del giorno in cui nasce: la stessa pesata messa in partita il
  1° luglio ha la ricevuta della campagna precedente e la partita della nuova (vedi
  [Campagna](/manuale/amministrazione/campagna/)).
- I numeri possono avere buchi: se una pesata viene eliminata, la sua ricevuta sparisce con lei e
  il numero resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/), con i
  dati della pesata eliminata. Il registro non cancella mai l'eliminazione di una pesata.
- Se la stampa non riesce, il numero non si consuma e il PIN non cambia.
- Per una pesata conto proprio (olive del frantoio) si stampa solo la copia frantoio: il PIN apre
  l'area cliente, che quelle olive non hanno.

**PIN.** È di sei cifre e generato a caso. Il programma ne conserva solo un'impronta, mai il PIN
in chiaro: chi lo perde riceve una nuova copia cliente, con un nuovo PIN.

**Cambio di cliente.** Quando una pesata passa a un altro cliente il programma riemette il suo
link: il QR e il PIN della copia già stampata non funzionano più, così il vecchio cliente non vede
la partita del nuovo. Se la pesata aveva già una ricevuta compare **Cliente cambiato: il QR della
ricevuta già stampata non funziona più.** con **Ristampa la copia per il cliente**: stampa una
nuova copia cliente (vedi
[Pesate](/manuale/funzioni/conferimento/pesate/#dopo-un-cambio-di-cliente-con-la-ricevuta-già-stampata)).

**Durata del link.** Il link del QR vale finché l'olio non è ritirato e poi altri 30 giorni. Una
pesata che non entra in nessuna partita lo ha valido 60 giorni. Stampando una ricevuta con il link
scaduto, il programma ne crea uno nuovo.

**Chi modifica la provenienza.** Chi registra le pesate, **Mulettista** compreso, finché la pesata
non è validata. Dopo, il personale d'ufficio, finché la partita non entra in molitura. Dalla
molitura in poi solo gli amministratori, e ogni modifica resta nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/) con i dati prima e dopo. I messaggi sono
**Pesata validata: la provenienza la corregge l'ufficio.** e **La partita è già in molitura: la
provenienza la corregge un amministratore.**

**Biologico e DOP/IGP fanno partite separate.** Olive biologiche e convenzionali non si moliscono
nella stessa partita, né olive DOP o IGP con altre. Anche le denominazioni contano. Maiuscole e
spazi non contano: «Terra di Bari» e «terra di  bari» sono la stessa denominazione. Due nomi diversi,
come «Terra di Bari» e «Terra Bari», fanno invece due partite. Se la
pesata è in una partita ancora in coda e la nuova provenienza la renderebbe diversa dalle altre
pesate della partita, il salvataggio è rifiutato: togli prima la partita dalla coda. Le olive in
conversione al biologico non sono BIO: lascia spento **Biologico (BIO)**. La provenienza serve alla
tracciabilità degli alimenti (Reg. CE 178/2002).

**Avvisi della provenienza** (non bloccano il salvataggio):

- **Molti disciplinari DOP/IGP escludono le olive raccolte da terra.** Con una certificazione e
  il metodo **Da terra**;
- **Olive raccolte più di 2 giorni prima della pesata: verifica i tempi del disciplinare.**;
- **La data di raccolta è successiva alla pesata.**

I tempi e i metodi ammessi sono quelli del disciplinare di ogni denominazione: il programma li
segnala, non li decide.

**DDT del cliente.** La data non può essere futura, non può essere più vecchia di un anno e non
può essere dopo il giorno della pesata. Una data richiede il numero. Per l'olio d'oliva alimentare
non c'è un documento di accompagnamento obbligatorio in generale. Il DDT riporta data, cedente,
cessionario, eventuale vettore e natura e quantità dei beni, e per chi ha partita IVA prova che le
olive consegnate per la lavorazione non sono state vendute (DPR 472/1996 art. 1). Nel
[registro SIAN](/manuale/funzioni/sian/registro/) ogni movimento riporta il documento
giustificativo, se esiste.

## Problemi frequenti

**La voce Ricevuta non c'è.** La pesata non ha un cliente, oppure è ancora salvata solo sul
dispositivo. Associa il cliente e attendi che la pesata sia inviata.

**Il cliente dice che il PIN non funziona.** Probabilmente la copia cliente è stata ristampata
dopo, oppure la pesata è passata a un altro cliente. Stampa una nuova copia cliente e
consegnagliela.

**«Accesso bloccato per questa ricevuta» sul telefono del cliente.** Troppi tentativi errati sul
link. **Rigenera link pubblico** e stampa una nuova copia cliente.

**La provenienza si apre in sola lettura.** La pesata è validata o la sua partita è in molitura:
la modifica passa all'ufficio o a un amministratore.

**Impossibile caricare la provenienza** con **Riprova**, al posto del modulo. Il programma non è
riuscito a leggere la provenienza della pesata o l'elenco delle cultivar, per esempio per la rete.
Finché la lettura non riesce il modulo non compare, così non scegli da un elenco delle cultivar
vuoto. Premi **Riprova**.

**"Le particelle già usate dal cliente non si leggono ora: inseriscile a mano."** Il programma non
è riuscito a leggere le particelle delle pesate precedenti del cliente, per esempio per la rete. Il
resto della finestra funziona: aggiungi le particelle con **Aggiungi particella** e salva. Alla
prossima apertura della finestra il programma prova di nuovo a leggerle.

**"«…» è già usata da pesate o contratti: disattivala invece di eliminarla."** Mentre l'elenco era
aperto, la cultivar è finita sulla provenienza di una pesata o in un contratto d'acquisto. Togli la
spunta da **Attiva: si può scegliere sulle pesate** invece di eliminarla.

**"«…» è già usata da pesate o contratti: il nome non si cambia. Crea una cultivar nuova e disattiva
questa."** La cultivar è sulla provenienza di una pesata o in un contratto d'acquisto, e il suo nome
non cambia più. Se il messaggio compare dopo **Rinomina**, la cultivar è stata usata mentre l'elenco
era aperto. Scegli **Crea nuova e disattiva questa**: le pesate già registrate tengono il nome di
prima.

**«Esiste già una cultivar con questo nome.»** Il nome è già nell'elenco, forse con maiuscole
diverse. Usa la cultivar che c'è, oppure scegli un altro nome.

**«La pesata è in una partita con olive di provenienza diversa…».** Togli la partita dalla coda,
correggi la provenienza e riaccoda dai suggerimenti: le pesate di provenienza diversa formano
partite separate.

## Vedi anche

- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)

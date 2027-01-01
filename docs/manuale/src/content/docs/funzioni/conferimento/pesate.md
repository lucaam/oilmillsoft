---
title: Pesate
description: Registrare le pesate delle olive a mano o dalla bilancia e dal muletto, assegnarle al cliente, correggerne i pesi, validarle e metterle in coda.
sidebar:
  order: 1
---
<!-- uc: UC-CON-01, UC-CON-02 -->


Ogni conferimento di olive è una pesata: lordo, tara e netto, con il cliente e il momento in cui
è stata fatta. Le pesate arrivano dalla bilancia, dal muletto o si registrano a mano; l'ufficio
le assegna al cliente, le valida e le mette in una [partita](/manuale/riferimento/glossario/)
della coda. La pagina la usano il personale d'ufficio e il **Mulettista**.
Dal menu, in **Lavorazione**, apri **Pesate**.

<!-- screenshot: weighings-elenco | /weighings | office | Elenco delle pesate di oggi con i filtri Da validare, Senza cliente, Validate, In coda -->

![Elenco delle pesate di oggi con i filtri Da validare, Senza cliente, Validate, In coda](../../../../assets/screenshot/weighings-elenco.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Pesate** | sì | sì | sì | — | sì | — |
| Registrare una pesata a mano (**Nuova pesata**) | sì | sì | sì | — | sì | — |
| Associare o cambiare il cliente, anche con **Nuovo cliente rapido** | sì | sì | sì | — | sì | — |
| Correggere i pesi di una pesata non validata (**Correggi i pesi**) | sì | sì | sì | — | sì | — |
| Correggere i pesi di una pesata validata | sì | sì | — | — | — | — |
| Validare una pesata | sì | sì | sì | — | sì | — |
| Mettere in coda e scegliere la partita (**Inserisci in coda**) | sì | sì | sì | — | sì, solo in rete | — |
| Togliere dalla coda la partita della pesata (**Togli dalla coda**) | sì | sì | sì | — | — | — |
| Vedere il prezzo e modificarlo su una pesata non validata, anche con **Torna al prezzo del listino** | sì | sì | sì | — | — | — |
| Modificare il prezzo di una pesata validata, anche con **Torna al prezzo del listino** | sì | sì | — | — | — | — |
| Annullare una validazione entro 15 minuti | sì | sì | sì | — | — | — |
| Annullare una validazione dopo 15 minuti | sì | sì | — | — | — | — |
| Eliminare una pesata non validata | sì | sì | sì | — | — | — |
| Eliminare una pesata validata | sì | sì | — | — | — | — |

Ricevuta, provenienza, DDT del cliente e link del QR hanno regole proprie: vedi
[Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/).

Il **Mulettista** non vede la colonna **Prezzo/kg** né il prezzo nella scheda della pesata. Del
cliente vede solo numero, nome, comune e provincia, e nel selettore non lo cerca per codice fiscale,
partita IVA o telefono (vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/#chi-può-fare-cosa)).

## L'elenco delle pesate

L'elenco si aggiorna da solo: quando arriva una pesata dalla bilancia o dal muletto, quando un
altro dispositivo ne cambia una e comunque ogni 30 secondi. **Aggiorna** lo ricarica subito.

- **Periodo**: **Oggi** (all'apertura), **7 giorni** (oggi e i sei giorni prima) o **Tutte**.
  L'elenco mostra al massimo 1000 pesate; oltre, compare **Mostrate le ultime 1000 di N:
  restringi il periodo o cerca.** Se nel periodo non ci sono pesate, **Mostra tutte** passa a
  **Tutte**.
- **Cerca per cliente o numero**: cerca sul server per numero e nome del cliente e per fonte,
  anche nelle pesate fuori dal periodo caricato.
- Filtri rapidi, con il conteggio: **Da validare**, **Senza cliente**, **Validate**, **In coda**.
- Filtri **Fonte** (**Manuale**, **Bilancia**, **Muletto**, **Importazione**) e **Tipo di
  movimento** (**Entrata**, **Uscita**).
- Colonne: **Cliente** con il numero della pesata (**Pesata #N**), **Data / ora**, **Netto (kg)**,
  **Tara (kg)**, **Fonte**, **Prezzo/kg** con l'importo, **Stato**. Con **Colonne** mostri anche
  **Lordo (kg)**, **Numero di cassoni** e **Tipo di movimento**. In modalità touch, su uno schermo
  largo meno di 1440 px, anche **Tara (kg)** e **Fonte** partono nascoste, perché le azioni della
  riga non coprano lo **Stato**: le mostri con **Colonne**.

Con il nome del cliente il personale d'ufficio vede gli avvisi del cliente che contano adesso:
il credito da incassare e il fascicolo aziendale, per esempio **Fascicolo richiesto** (vedi
[Autoconsumo](/manuale/funzioni/sian/autoconsumo/)). Gli avvisi solo informativi, come **Profilo
da completare**, non sono sulla riga: sono nella scheda della pesata.

Una pesata del muletto con un codice cliente che non è in anagrafica mostra, con **Senza
cliente**, il codice letto: **Il muletto ha letto il codice N, che non è in anagrafica**.

La colonna **Stato** dice a che punto è la pesata:

| Stato | Significato |
|---|---|
| **Senza cliente** | La pesata non ha ancora un cliente: va associata prima di validarla. |
| **Da validare** | Ha un cliente, non è ancora validata. |
| **Validata** | Confermata dall'operatore indicato con **da …** e il nome utente. È la pesata che si fattura. |
| **Validazione in attesa** | Validata su questo dispositivo senza rete: parte appena il server risponde. |

Con lo stato compare la partita, se la pesata è in coda: **Partita n. N · …**, con il numero e lo
stato della partita.

Ogni riga ha un'azione principale, che dipende dallo stato: **Associa cliente**, poi **Valida**,
poi **Inserisci in coda**. Le altre azioni sono nel menu della riga e nella scheda della pesata.

## La scheda della pesata

Apri la scheda con **Apri la pesata** nel menu della riga, oppure toccando il nome del cliente.
La scheda **Pesata #N** mostra:

- **Cliente**, **Data / ora**, **Fonte**, **Tipo di movimento**, **Partita** (numero e stato, oppure
  **Non in coda**), chi ha validato e quando, il numero della **Ricevuta** e, quando il tuo ruolo non
  può più cambiarlo, il **DDT del cliente** con numero e data, in sola lettura;
- per una pesata del muletto senza cliente, il **Codice letto dal muletto**;
- i pesi: **Peso lordo**, **Tara (kg)**, **Numero di cassoni**, **Netto (kg)**, con **Correggi i
  pesi** per chi può correggerli;
- tutti gli avvisi del cliente, anche quelli informativi come **Profilo da completare**;
- per il personale d'ufficio, il riquadro **Conto della consegna**: olive del cliente o del
  frantoio, da scegliere prima della validazione (vedi
  [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)). Per un socio della cooperativa il
  riquadro dice cosa diventerà la consegna alla validazione, e in **Consegna del socio** scegli
  **Conferimento** o **Servizio** (vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/#scegliere-conferimento-o-servizio-per-una-pesata));
- per il personale d'ufficio il prezzo, con **Prezzo al kg**, **Totale**, **Motivo** e **Salva
  prezzo**. Sotto il prezzo la scheda dice da dove viene: **Dal listino del cliente** oppure
  **Scritto a mano**, e con un prezzo scritto a mano offre **Torna al prezzo del listino**;
- le azioni della riga come pulsanti: quella principale, poi **Cambia cliente**, **Togli dalla
  coda**, **Annulla validazione**, **Rigenera link pubblico**, **Elimina**, **Ricevuta**,
  **Provenienza** e **DDT del cliente**, secondo lo stato della pesata e il tuo ruolo.

## Registrare una pesata a mano

Serve quando la pesata non arriva da un dispositivo: bilancia ferma, olive pesate con una pesa
diversa, correzione di una pesata eliminata.

1. Premi **Nuova pesata**. Si apre **Nuova pesata manuale**.
2. In **Cliente** cerca il cliente per numero o nome. Il cliente è obbligatorio.
3. Scrivi il **Peso lordo** in kg. La nota sotto il campo ricorda il limite: **Al massimo 3 decimali.**
4. Controlla **Data e ora**: è il momento della pesata, proposto adesso. Cambialo se registri una
   pesata fatta prima.
5. In **Calcolo della tara** scegli come si calcola la tara:
   - **Dai cassoni**: il **Numero di cassoni** si propone da solo dal lordo
     (**Automatico (N)**). Correggilo se hai contato i cassoni, scrivendolo o con i pulsanti
     − e +. La **Tara calcolata** si aggiorna;
   - **A mano**: scrivi la **Tara manuale** e, se è diversa da quella che il
     programma calcolerebbe dai cassoni, spunta **Confermo la tara manuale**.
6. Controlla il **Peso netto stimato**.
7. Lascia **Tipo di movimento** su **Entrata**. **Uscita** resta scritto sulla pesata e si può
   usare come filtro dell'elenco, ma il programma tratta la pesata come le altre: entra in partita
   e nei kg allo stesso modo.
8. Premi **Registra pesata**. Compare **Pesata N registrata** con il numero assegnato.

Se un campo manca o è sbagliato, la pesata non parte: ogni campo con un problema lo dice sotto di
sé, per esempio **Il cliente è obbligatorio.** o **Il peso lordo ha troppi decimali: al massimo 3.**,
e il cursore va sul primo. Correggi i campi e premi di nuovo **Registra pesata**.

Subito dopo, se il tuo ruolo può farlo, si apre la scheda **Provenienza della pesata** e poi la
proposta di stampare la ricevuta: vedi
[Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/).

Dalla **Vista tablet** il pulsante **Nuova pesata** di un cliente apre questa stessa
scheda con il cliente già scelto: vedi [Vista tablet](/manuale/funzioni/conferimento/vista-tablet/).

## Le pesate dalla bilancia e dal muletto

Le pesate della bilancia e del muletto Extrim K54 entrano nell'elenco da sole, con **Fonte**
**Bilancia** o **Muletto**. Chi ha attivato la notifica **Nuova pesata** nelle preferenze la
riceve anche come avviso. Come si collegano i dispositivi è spiegato in
[Bilancia](/manuale/installazione/bilancia/) e [Muletto](/manuale/installazione/muletto/).

Cosa arriva:

- **Lordo**: il peso letto dal dispositivo. Per il muletto è il valore che il terminale chiama
  "netto": il programma lo tratta come lordo.
- **Tara**: quella misurata dal dispositivo. La bilancia, se non ne misura una, lascia calcolare
  la tara dai cassoni come per la pesata manuale. Il muletto di norma manda la sua tara: se
  non l'ha misurata manda 0 e il netto è uguale al lordo. Solo se nella riga del muletto manca
  del tutto il campo della tara, il programma la calcola dai cassoni.
- **Cliente**: la bilancia non lo manda, quindi la pesata arriva **Senza cliente**. Il muletto
  manda il codice digitato sul terminale: se corrisponde al numero di un cliente la pesata arriva
  già associata, altrimenti arriva **Senza cliente** e la riga mostra il codice letto.

Se la tara del dispositivo è sbagliata, correggila con **Correggi i pesi** (vedi
[Correggere i pesi](#correggere-i-pesi)). Il lordo resta quello pesato.

## Associare il cliente

1. Sulla riga premi **Associa cliente** (oppure **Cambia cliente** dal menu, se il cliente
   c'è già). Se il muletto ha letto un codice che non è in anagrafica, la finestra lo riporta.
2. Scegli il modo:
   - **Cliente in anagrafica**: cerca il cliente per numero o nome e premi **Associa cliente**;
   - **Nuovo cliente rapido**: scrivi solo **Nome** e **Cognome** e premi **Crea e associa**. Il
     programma crea il cliente con il numero successivo; l'ufficio completa la scheda dopo dalla
     pagina [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/), dove il cliente risulta da
     correggere.
3. Compare **Cliente N associato**.

Se la pesata ha un prezzo scritto a mano diverso dal listino del nuovo cliente, il personale
d'ufficio vede anche l'avviso **Prezzo scritto a mano mantenuto**: **La pesata … resta a …, il
listino del cliente dice ….** e **Dal dettaglio puoi tornare al prezzo del listino.** Il prezzo
non cambia da solo: se deve seguire il listino del nuovo cliente, segui
[Tornare al prezzo del listino](#tornare-al-prezzo-del-listino).

Se per la pesata era scelta una **Consegna del socio** (**Conferimento** o **Servizio**, anche
con **Conto terzi** salvato per un socio), il cambio di cliente cancella la scelta. Una pesata con
**Conferimento** torna **Conto terzi**. Per il nuovo cliente vale il suo impegno o la regola della
cooperativa: il riquadro **Conto della consegna** dice cosa diventerà la consegna alla validazione
(vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/#scegliere-conferimento-o-servizio-per-una-pesata)).

Il cliente si cambia solo finché la pesata non è validata e non è in una partita. Per cambiarlo
dopo, annulla prima la validazione o togli la partita dalla coda.

### Dopo un cambio di cliente con la ricevuta già stampata

Quando una pesata passa a un altro cliente, il programma riemette da solo il link della sua
ricevuta. Il QR e il PIN della copia già stampata non funzionano più: non aprono né l'area del
vecchio cliente né quella del nuovo. Non serve **Rigenera link pubblico**: stampa subito una nuova
copia cliente.

Se la pesata aveva già una ricevuta, dopo il cambio compare l'avviso **Cliente cambiato: il QR
della ricevuta già stampata non funziona più.** L'avviso resta finché non lo chiudi.

1. Nell'avviso premi **Ristampa la copia per il cliente**, oppure nel menu della pesata scegli
   **Ricevuta**.
2. In **Copia** scegli **Copia cliente (con PIN)**.
3. Premi **Stampa ricevuta** e consegna la nuova copia al cliente giusto. Porta il QR nuovo e un
   nuovo PIN.

Lo può fare anche il **Mulettista**. Vedi
[Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/#stampare-la-ricevuta-di-conferimento).

## Correggere i pesi

Si corregge la tara: il netto segue, lordo meno tara. Il lordo è quello pesato e non cambia.

1. Apri la scheda della pesata.
2. Nei pesi della scheda premi **Correggi i pesi**.
3. Scrivi la **Tara (kg)** giusta, fino a tre decimali e minore del lordo. **Netto dopo la
   correzione** mostra il nuovo netto.
4. Se vuoi, scrivi il **Motivo** della correzione, al massimo 300 caratteri: **Facoltativo: resta
   nel registro attività.** Non scrivere dati personali, per esempio il nome del cliente.
5. Premi **Salva i pesi**. Compare **Pesi corretti** e la scheda mostra i nuovi pesi.

Una pesata senza lordo, importata dal vecchio programma, chiede invece il **Netto (kg)**: la tara
diventa la differenza.

Chi registra le pesate, **Mulettista** compreso, corregge una pesata non ancora validata. Una
pesata validata la correggono solo gli amministratori. In tutti e due i casi la correzione è
possibile solo finché la partita della pesata è in coda: dalla molitura in poi il pulsante non
c'è. Se la pesata è in una partita in coda, i kg di olive della partita si aggiornano. La
correzione richiede la rete.

## Validare una pesata

Validare vuol dire confermare che peso e cliente sono giusti: la pesata validata è quella che si
mette in coda e si fattura.

1. Controlla cliente, netto e, per il personale d'ufficio, il prezzo.
2. Premi **Valida** sulla riga.

Per validarne più di una, seleziona le righe e premi **Valida selezionate**: il programma valida
una pesata dopo l'altra e salta quelle che non sono da validare.

Alla validazione:

- il prezzo preso dal [listino](/manuale/funzioni/clienti-e-pagamenti/listino/) si aggiorna con
  il listino in vigore il giorno della pesata, da socio o da non socio. Un prezzo salvato a mano
  resta quello: se è diverso dal listino, dopo **Valida** il personale d'ufficio vede l'avviso
  **Prezzo scritto a mano mantenuto** (vedi [Regole e controlli](#regole-e-controlli)). Con
  **Valida selezionate** l'avviso è uno solo per tutte le pesate: **La pesata … resta con il
  prezzo scritto a mano, diverso dal listino del cliente.** oppure **Le pesate … restano con il
  prezzo scritto a mano, diverso dal listino del cliente.**, con i numeri delle pesate;
- se nelle [Impostazioni](/manuale/amministrazione/impostazioni/) è attiva **Accoda
  automaticamente le pesate validate**, la pesata entra subito in coda, senza domande: nella
  partita che decide **Pesate successive dello stesso cliente**, altrimenti in una partita nuova
  (vedi [Regole e controlli](#regole-e-controlli)). Dopo **Valida** compare **Pesata … validata e
  accodata nella partita n. …** oppure, se è entrata in una partita che c'era già, **Pesata … validata e aggiunta
  alla partita n. …**. Dopo **Valida selezionate** compare un solo messaggio con i numeri delle
  partite: **Partite in coda: n. …**, oppure **Partita in coda: n. …** se la partita è una sola.
  Al personale d'ufficio il messaggio dice anche **Ogni inserimento in coda si annulla dal Registro
  attività.**: dopo **Valida selezionate** il pulsante **Annulla ultima azione** della barra in alto non toglie
  le pesate dalla coda (vedi [Annullare un evento della
  coda](/manuale/funzioni/controllo/registro-attivita/#annullare-un-evento-della-coda));
- per un socio della cooperativa, o per una pesata segnata conto proprio nel riquadro **Conto
  della consegna** della scheda, la validazione fa nascere anche il conferimento o l'acquisto:
  vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/) e
  [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

## Mettere una pesata in coda

1. Sulla riga di una pesata validata, oppure nella sua scheda, premi **Inserisci in coda**.
2. Se si apre la finestra **In quale partita va la pesata N?**, in **Partita** scegli dove va:
   - **Aggiungi alla partita n. N**: la pesata entra in una partita del cliente già in coda. Sotto
     ogni partita la finestra ne dice lo stato e se ha pesate dello stesso giorno, per esempio
     **In coda · pesate dello stesso giorno** oppure **In coda · pesate di un altro giorno**;
   - **Crea una partita nuova**: **Una partita a sé, molita separatamente.**
3. Conferma con il pulsante della finestra, che ripete la scelta: **Aggiungi alla partita n. N**
   oppure **Crea una partita nuova**.

<!-- screenshot: weighings-scelta-partita | /weighings | office | La finestra In quale partita va la pesata, con la partita dello stesso giorno già scelta -->

![La finestra In quale partita va la pesata, con la partita dello stesso giorno già scelta](../../../../assets/screenshot/weighings-scelta-partita.png)

Compare **Pesata inserita in coda** se è nata una partita nuova, in fondo alla coda, oppure
**Pesata aggiunta alla partita n. N** se la pesata è entrata in una partita che c'era già. Con lo
stato della pesata appare la partita: **Partita n. N · …**.

Una partita che riceve la pesata tiene il suo numero e il suo posto in coda. I suoi kg di olive
crescono del netto della pesata, e la scadenza si ricalcola dalla sua prima pesata validata.

Quando si apre la finestra:

- si apre solo se il cliente ha in coda una partita che può ricevere la pesata (le condizioni sono
  in [Regole e controlli](#regole-e-controlli)). Altrimenti la pesata entra subito in una partita
  nuova. Fa eccezione l'elenco letto dal dispositivo, senza rete: vedi [Senza rete](#senza-rete);
- le partite con pesate dello stesso giorno vengono per prime, e la prima è già scelta. Se
  nessuna ha pesate dello stesso giorno, niente è già scelto: la finestra dice **Scegli dove
  accodare la pesata.** e il pulsante di conferma resta disattivato finché non scegli;
- se nelle [Impostazioni](/manuale/amministrazione/impostazioni/) **Pesate successive dello
  stesso cliente** è su **Chiedi all'operatore (l'accodamento automatico crea una partita
  nuova)**, niente è mai già scelto, né per il personale d'ufficio né per il **Mulettista**;
- con **Sempre in una partita nuova** la finestra non si apre: ogni pesata fa una partita nuova,
  tranne con l'elenco letto dal dispositivo.

**Annulla**, nella finestra, la chiude senza mettere in coda la pesata.

Per togliere da una partita una sola pesata, annulla la sua validazione (vedi
[Annullare una validazione](#annullare-una-validazione)): **Togli dalla coda** toglie invece tutta
la partita.

Il **Mulettista** usa **Inserisci in coda** solo con la rete: senza, il pulsante è disattivato e
riporta il motivo.

## Togliere una partita dalla coda

**Togli dalla coda**, nel menu di una pesata in coda, toglie dalla coda tutta la partita di cui fa
parte la pesata, non la sola pesata.

1. Nel menu della riga scegli **Togli dalla coda**.
2. Conferma in **Togliere la partita n. N dalla coda?**: la partita esce dalla coda e le sue pesate
   tornano tra i suggerimenti della coda.

Si può solo finché la partita è in coda e non è ancora in molitura. Le altre condizioni sono in
[Coda](/manuale/funzioni/conferimento/coda/#togliere-una-partita-dalla-coda).

## Annullare una validazione

1. Nel menu della riga scegli **Annulla validazione**.
2. Se la pesata è in una partita, conferma: la pesata esce dalla partita e una partita rimasta
   senza pesate viene tolta dalla coda.

La pesata torna **Da validare**: ora si può correggere il cliente o eliminarla.

L'**Ufficio** può annullare una validazione entro 15 minuti da quando è stata fatta; dopo serve
un amministratore. Una pesata la cui partita è già in molitura non si annulla.

Per una pesata del conto proprio l'annullamento storna anche l'assunzione di olive, con i suoi
limiti, con gli stessi messaggi della pagina **Acquisti**:

- con il prezzo approvato, "Il prezzo dell'assunzione è approvato: un amministratore ne revoca
  l'approvazione, poi si storna."; gli amministratori leggono "Il prezzo dell'assunzione è
  approvato: revoca prima l'approvazione, poi stornala.";
- con dei pagamenti, "L'assunzione ha pagamenti: storna prima i pagamenti.";
- per un conferimento in un piano di liquidazione approvato, "Il conferimento è in un piano di
  liquidazione approvato: non si storna più.";
- per un conferimento di un socio con acconti nella campagna, "Il socio ha acconti nella campagna:
  chiedi a un amministratore di stornarli (Soci › Liquidazioni)."; gli amministratori leggono "Il
  socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto
  pagato prima i suoi pagamenti.".

Vedi [Acquisti di olive](/manuale/funzioni/conto-proprio/acquisti-di-olive/#stornare-unassunzione).

## Modificare il prezzo

Il prezzo al kg della pesata viene dal listino. Si cambia per un accordo particolare con il
cliente. Un prezzo salvato a mano non segue più il listino: resta quello anche quando cambi il
cliente o validi la pesata.

1. Apri la scheda della pesata: con **Apri la pesata**, con **Modifica prezzo** nel menu, oppure
   toccando il prezzo nella colonna **Prezzo/kg**. Una pesata senza prezzo mostra nella colonna
   **Imposta prezzo**: toccalo.
2. Scrivi il **Prezzo al kg** (fino a quattro decimali), oppure il **Totale** in euro (fino a due
   decimali): l'altro campo si aggiorna da solo.
3. Se vuoi, scrivi il **Motivo**, al massimo 300 caratteri: **Facoltativo: resta nel registro
   attività.** Non scrivere dati personali.
4. Premi **Salva prezzo**. Compare **Prezzo salvato**.

Sotto **Prezzo al kg** compare da dove viene il prezzo salvato: **Dal listino del cliente** oppure
**Scritto a mano**. Appena cambi il prezzo nel campo compare **Scritto a mano**: dopo **Salva
prezzo** la pesata tiene quel prezzo e non segue più il listino. Una pesata senza prezzo non ha la
dicitura.

Su una pesata validata il prezzo lo modifica solo un amministratore: gli altri lo vedono in sola
lettura, con sotto da dove viene e la nota **Pesata validata: il prezzo lo modifica un
amministratore.**

## Tornare al prezzo del listino

Un prezzo scritto a mano si riporta al listino del cliente, quello in vigore il giorno della
pesata, da socio o da non socio. Lo fa chi può modificare il prezzo della pesata: il personale
d'ufficio su una pesata non validata, solo un amministratore su una pesata validata.

1. Apri la scheda della pesata. Sotto il prezzo c'è **Scritto a mano**.
2. Se vuoi, scrivi il **Motivo**.
3. Premi **Torna al prezzo del listino**.

Compare **Pesata …: prezzo del listino …** con il nuovo prezzo al kg, e sotto il prezzo la scheda
dice **Dal listino del cliente**. Su una pesata non ancora validata il prezzo torna a seguire il
cliente e il listino, alla validazione e a un cambio di cliente (vedi
[Regole e controlli](#regole-e-controlli)). Ottieni lo stesso risultato svuotando **Prezzo al kg** e
premendo **Salva prezzo**.

Il pulsante c'è solo per un prezzo **Scritto a mano**, finché non cambi il prezzo nel campo, e
solo con la rete. Non c'è per le olive del frantoio (conto proprio), che non pagano la molitura.
Subito dopo puoi tornare al prezzo scritto a mano con **Annulla ultima azione**, nella barra in
alto (**Rimetti alla pesata … il prezzo scritto a mano …**).

## Eliminare una pesata

1. Nel menu della riga scegli **Elimina**, oppure seleziona più righe e premi **Elimina
   selezionate**.
2. Conferma.

Una pesata validata la eliminano solo gli amministratori. Una pesata in una partita già in
molitura non si elimina. L'eliminazione non si annulla. Resta registrata nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/), e il registro delle operazioni conserva i
dati della pesata eliminata: pesi, cliente, provenienza e numero della sua ricevuta.

:::caution
Eliminare una pesata è definitivo. Se la pesata ha avuto una ricevuta, il suo numero resta un
buco nella numerazione delle ricevute della campagna.
:::

## Annullare l'ultima operazione

Il pulsante **Annulla ultima azione** della barra in alto (sul telefono **Annulla**) annulla
l'ultima operazione che il server ha accettato. Come funziona in generale è spiegato in
[Muoversi nel programma](/manuale/per-iniziare/interfaccia/#annullare-lultima-azione). Sulle pesate:

| Operazione | Cosa fa il pulsante | Chi lo vede |
|---|---|---|
| Pesata manuale registrata | **Elimina la pesata N** | personale d'ufficio |
| Pesata validata | **Annulla la validazione della pesata N** (entro i 15 minuti per l'**Ufficio**) | personale d'ufficio |
| Pesata validata ed entrata in coda con l'accodamento automatico | **Togli dalla coda la partita n. N** oppure **Togli dalla partita n. N**, come per una pesata messa in coda | personale d'ufficio |
| Validazione annullata | **Valida di nuovo la pesata N** | personale d'ufficio |
| Pesata messa in coda in una partita nuova | **Togli dalla coda la partita n. N**: toglie la partita, finché è in coda | personale d'ufficio |
| Pesata aggiunta a una partita già in coda | **Togli dalla partita n. N**: toglie dalla partita solo questa pesata, che torna libera; la partita resta in coda con le altre | personale d'ufficio |
| Partita tolta dalla coda | **Rimetti in coda la partita n. N** | personale d'ufficio |
| Prezzo riportato al listino | **Rimetti alla pesata … il prezzo scritto a mano …**, se nessuno ha cambiato la pesata nel frattempo | chi ha riportato il prezzo |

Dopo l'annullamento compare **Azione annullata**. Una pesata aggiunta a una partita già in coda
non si toglie più così quando la partita è già in molitura o ha gli addebiti chiusi, né quando
nella partita è rimasta solo lei.
L'aggiunta si annulla anche dopo, dal
[Registro attività](/manuale/funzioni/controllo/registro-attivita/#annullare-un-evento-della-coda).

Non si annullano l'eliminazione, un prezzo scritto e salvato con **Salva prezzo**, la correzione
dei pesi e il cambio di cliente. Il **Mulettista** non ha l'annullamento delle proprie pesate, validazioni e messe in
coda: se sbaglia, chiede all'ufficio.

## Senza rete

Senza rete si possono registrare una pesata manuale, associare il cliente (anche con **Nuovo
cliente rapido**), validare e, per il personale d'ufficio, mettere in coda: l'operazione resta sul
dispositivo e parte quando il server risponde. Le righe lo mostrano:

- una pesata registrata senza rete compare come **Pesata P-— (numero alla sincronizzazione)**;
- l'etichetta **In attesa di invio** segna le operazioni ancora sul dispositivo;
- **Da risolvere** e **Non inviata** segnalano un conflitto o un rifiuto del server: l'azione
  della riga diventa **Risolvi il conflitto** oppure **Operazioni in attesa**.

Prezzi, correzione dei pesi, eliminazioni, **Annulla validazione**, **Togli dalla coda** e il link
del QR richiedono la rete: senza, il pulsante è disattivato e dice perché. Tutto il resto è in
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/).

Le pesate salvate sul dispositivo non conservano le partite del cliente. Quando l'elenco viene dal
dispositivo, per il personale d'ufficio **Inserisci in coda** apre sempre la finestra **In quale
partita va la pesata N?** con **Senza rete la partita la decide il server secondo le Impostazioni.**

1. In **Partita** lascia **Secondo le Impostazioni**, già scelta, oppure scegli **Crea una partita
   nuova**.
2. Conferma con **Inserisci in coda** oppure con **Crea una partita nuova**.

L'operazione resta sul dispositivo e parte quando il server risponde. Con **Secondo le
Impostazioni** la pesata va dove decide **Pesate successive dello stesso cliente**; con **Crea una
partita nuova** fa una partita a sé.

## Regole e controlli

**Lordo − tara = netto.** Il netto deve essere maggiore di zero, alla registrazione e nella
correzione dei pesi: il programma rifiuta una tara uguale o superiore al lordo. In **Correggi i
pesi** una tara oltre il lordo è segnalata sotto il campo con **La tara non può superare il peso
lordo.**; una tara uguale al lordo è rifiutata al salvataggio con «Il netto deve essere maggiore di
zero.». I kg hanno sempre tre decimali (il grammo).

**Tara dai cassoni.** Con **Dai cassoni** in **Calcolo della tara**:

- tara = **Tara per cassone** × numero di cassoni;
- se non indichi il numero, il programma usa il lordo diviso per il **Peso massimo per un
  cassone**, arrotondato all'intero superiore, con un minimo di 1;
- i cassoni sono al massimo 999.

I due valori sono nelle [Impostazioni](/manuale/amministrazione/impostazioni/), sezione **Pesate
e tara**; i valori iniziali sono 5,500 kg e 150 kg. Esempio con i valori iniziali: lordo 412,500
kg → 412,5 / 150 = 2,75 → 3 cassoni → tara 16,500 kg → netto 396,000 kg. Se le impostazioni non
si leggono, l'anteprima usa i valori iniziali e lo dice (**Tara per cassone non disponibile:
l'anteprima usa i valori predefiniti.**): la tara vera la calcola comunque il server.

**Tara manuale.** Una tara scritta a mano diversa da quella dei cassoni chiede la conferma
**Confermo la tara manuale**: così un errore di battitura non passa inosservato. Con la tara
manuale il numero di cassoni non si registra.

**Correggere tara e netto.** La correzione cambia tara e netto, mai il lordo né il numero di cassoni. Si salva
solo se nessuno ha cambiato la pesata nel frattempo: altrimenti compare **Il dato è stato
modificato da un altro dispositivo.** e la scheda mostra i pesi del server. Non si corregge una
pesata la cui partita è in molitura o oltre, né una pesata con gli addebiti della partita chiusi.

**Prezzo.** Il prezzo al kg ha quattro decimali, perché i listini sono spesso al quintale: 13,50
€/q.le è 0,1350 €/kg. Dal totale il programma ricava il prezzo con quattro decimali,
arrotondando a metà per eccesso: 55,35 € su 410 kg danno 0,1350 €/kg. Il prezzo si salva solo con
la rete e solo se nessuno ha cambiato la pesata nel frattempo: altrimenti compare **Il dato è
stato modificato da un altro dispositivo.** con **Il prezzo mostrato ora è quello del server:
controllalo e salva di nuovo se serve.**

**Prezzo dal listino.** Il prezzo proposto è quello del listino del giorno della pesata, da socio o
da non socio. Finché nessuno lo scrive a mano, il prezzo segue il cliente e il listino:

- alla registrazione la pesata prende il prezzo del suo cliente. Una pesata della bilancia arriva
  senza cliente e prende il prezzo da non socio;
- quando associ o cambi il cliente, il prezzo si ricalcola per il nuovo cliente;
- alla validazione il prezzo si ricalcola con il listino in vigore il giorno della pesata. Da quel
  momento non si ricalcola più da solo.

Con la [cooperativa](/manuale/funzioni/conto-proprio/cooperativa/) attiva, il prezzo da socio vale
per chi è socio attivo nel libro soci il giorno della pesata.

**Prezzo scritto a mano.** Un prezzo salvato con **Salva prezzo** resta quello: non cambia quando
associ un altro cliente, né alla validazione, anche se il listino del cliente è diverso. Vale anche
per un prezzo salvato uguale a quello del listino. Quando il prezzo scritto a mano è diverso dal
listino, il personale d'ufficio vede **Prezzo scritto a mano mantenuto**, con il prezzo della
pesata e quello del listino del cliente: dopo un cambio di cliente, dopo **Valida** e, in un solo
avviso, dopo **Valida selezionate**. L'avviso dice anche cosa fare: **Dal dettaglio puoi tornare al
prezzo del listino.** a chi può cambiare il prezzo, **Per tornare al prezzo del listino chiedi a un
amministratore.** all'**Ufficio** dopo la validazione. Per le operazioni fatte senza rete e inviate
dopo dal dispositivo l'avviso non compare: controlla il prezzo nella scheda della pesata. Nella
scheda un prezzo scritto a mano ha sotto **Scritto a mano**, anche se è uguale a quello del
listino. Per farlo seguire di nuovo il listino usa **Torna al prezzo del listino** (vedi
[Tornare al prezzo del listino](#tornare-al-prezzo-del-listino)).

**Pesata validata.** È la base degli addebiti: per questo solo un amministratore ne cambia pesi e
prezzo o la elimina, e l'**Ufficio** ne annulla la validazione solo nei primi 15 minuti. Ogni
modifica resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) con i valori prima e dopo.

**Il motivo di una correzione.** Il **Motivo** di **Correggi i pesi** e del prezzo è facoltativo, al
massimo 300 caratteri: il campo non ne accetta di più. Il motivo resta nell'evento della modifica,
nel registro delle attività, insieme ai valori prima e dopo. La pagina **Registro attività** mostra
la modifica con i campi cambiati e, sotto, "Motivo: …".

**Le partite che ricevono una pesata.** Una pesata validata entra solo in una partita del suo
cliente che rispetta tutte queste condizioni:

- è ancora in coda, non in molitura;
- ha già delle pesate: una partita inserita a mano, senza pesate, non ne riceve;
- ha olive della stessa provenienza: biologico o no, DOP, IGP o nessuna, stessa denominazione
  (maiuscole e spazi non contano);
- è della stessa campagna SIAN della pesata;
- non ha gli addebiti chiusi e non ha righe nel [registro SIAN](/manuale/funzioni/sian/registro/).

Sono le partite che propone la finestra di **Inserisci in coda**. Una partita ha «pesate dello
stesso giorno» se una sua pesata è dello stesso giorno della pesata da accodare, secondo l'ora
italiana. Se nessuna partita rispetta le condizioni, nasce una partita nuova.

**Pesate successive dello stesso cliente.** Questa impostazione delle
[Impostazioni](/manuale/amministrazione/impostazioni/#coda-archivio-e-storico) decide cosa
succede quando il cliente ha già una partita in coda. Il valore iniziale è il primo:

| Valore | **Inserisci in coda** | **Accoda** nella coda e accodamento automatico |
|---|---|---|
| **Nella partita dello stesso giorno, da sole** | chiede la partita, con quella dello stesso giorno già scelta | le pesate entrano nella prima partita in coda che ha una pesata dello stesso giorno di ognuna; se non c'è, partita nuova |
| **Chiedi all'operatore (l'accodamento automatico crea una partita nuova)** | chiede la partita, senza niente di già scelto per il personale d'ufficio | partita nuova |
| **Sempre in una partita nuova** | partita nuova, senza chiedere | partita nuova |

Le pesate che entrano nella stessa partita si moliscono insieme: la scadenza della partita si
ricalcola dalla sua prima pesata validata.

**Pesata in una partita.** Finché la partita è in coda, la pesata si può invalidare o eliminare:
esce dalla partita, e una partita rimasta vuota si toglie dalla coda. Non succede se la partita
ha già addebiti registrati o se il cliente ha già ricevuto avvisi per quella partita: il
programma lo rifiuta per non perdere quelle righe. Quando la partita è in molitura o oltre, la
pesata non cambia più. Con gli addebiti della partita chiusi non cambiano pesi, prezzo e
cliente: prima un amministratore deve riaprirli (vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)).

**Doppioni dei dispositivi.** Ogni pesata della bilancia o del muletto ha un riferimento unico
del dispositivo. Se il dispositivo la rimanda, per esempio dopo un'interruzione della rete, il
programma la riconosce e non crea una seconda pesata. Se arriva lo stesso riferimento con pesi
diversi, la pesata registrata non cambia e nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/) compare **Pesata in conflitto
all'importazione**: controllala con chi gestisce il dispositivo. Succede anche quando il
dispositivo rimanda una pesata di cui hai già corretto i pesi: la pesata corretta resta com'è.

## Problemi frequenti

**La pesata della bilancia non ha cliente.** È normale: la bilancia non manda il cliente.
Associalo con **Associa cliente**.

**La pesata del muletto ha netto uguale al lordo.** Il muletto non ha registrato la tara.
Correggila con **Correggi i pesi** nella scheda della pesata.

**La pesata del muletto è senza cliente e mostra un codice.** Il codice digitato sul terminale
non corrisponde a nessun cliente. Associa il cliente giusto con **Associa cliente**, oppure crealo
con **Nuovo cliente rapido**.

**Non trovo una pesata di ieri.** Il periodo è su **Oggi**. Scegli **7 giorni** o **Tutte**,
oppure cercala con **Cerca per cliente o numero**.

**Correggi i pesi non c'è.** La pesata è validata e il tuo ruolo non è un amministratore, oppure
la sua partita è già in molitura, oppure la pesata ha operazioni ancora da inviare dal
dispositivo.

**«Annullare una validazione dopo 15 minuti spetta a un amministratore.»** Sono passati più di 15
minuti dalla validazione. Chiedi a un amministratore.

**«La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente.»** Togli la
partita dalla coda con **Togli dalla coda**, cambia il cliente e rimetti la pesata in coda.

**«La pesata è in una partita già in molitura: non si può più modificare.»** La partita è partita.
Una correzione dei dati dopo la molitura passa dall'amministratore.

**La pesata è entrata in una partita che c'era già.** Nella finestra era scelta **Aggiungi alla
partita n. N**, oppure la pesata è entrata in coda con l'accodamento automatico e l'impostazione
**Nella partita dello stesso giorno, da sole** (vedi [Regole e controlli](#regole-e-controlli)). Se
la volevi in una partita a sé, premi **Annulla ultima azione** (**Togli dalla partita n. N**), poi rimettila in coda
con **Inserisci in coda** e **Crea una partita nuova**. Il **Mulettista** non ha l'annullamento:
chiede all'ufficio.

**La finestra «In quale partita va la pesata N?» non si apre.** Il cliente non ha in coda una
partita che può ricevere la pesata: è già in molitura, ha olive di provenienza diversa, è di
un'altra campagna, è inserita a mano, ha gli addebiti chiusi o righe nel registro SIAN. Oppure
l'impostazione è **Sempre in una partita nuova**. La pesata entra in una partita nuova.

**La partita scelta non riceve più la pesata.** Tra l'apertura della finestra e la conferma la
partita è entrata in molitura, o non può più ricevere pesate. Il **Mulettista** legge, per esempio,
**La partita n. N è già in molitura: accoda le pesate in una partita nuova.** Anche il personale
d'ufficio legge il rifiuto; se la partita nel frattempo ha cambiato stato per mano di un collega si
apre invece la finestra del conflitto (vedi
[Risolvere un conflitto](/manuale/per-iniziare/senza-rete/#risolvere-un-conflitto)). La pesata resta
fuori dalla coda: premi di nuovo **Inserisci in coda** e scegli **Crea una partita nuova**.

**«La partita è già in molitura: le pesate aggiunte restano.»** Hai premuto **Annulla ultima
azione** dopo che la partita è entrata in molitura. La pesata resta nella partita.

**«Le pesate aggiunte non sono più nella partita: non c'è niente da annullare.»** Nel frattempo la
pesata è uscita dalla partita, per esempio con **Annulla validazione**. Controlla la partita nella
[Coda](/manuale/funzioni/conferimento/coda/).

**«La partita resterebbe senza pesate: toglila dalla coda invece di annullare l'aggiunta.»** Nel
frattempo sono uscite dalla partita le altre pesate, e resta solo quella aggiunta. Se la partita
non serve, toglila con **Togli dalla coda** (vedi
[Togliere una partita dalla coda](#togliere-una-partita-dalla-coda)).

**«Il netto deve essere maggiore di zero.»** In **Correggi i pesi** la tara è uguale al lordo.
Scrivi la tara giusta. Se la pesata non doveva esserci, eliminala (vedi
[Eliminare una pesata](#eliminare-una-pesata)).

**Dopo il cambio di cliente, o dopo Valida, compare «Prezzo scritto a mano mantenuto».** Il prezzo
era stato salvato a mano e non segue più il listino. L'avviso riporta il prezzo del listino del
cliente: se è quello giusto, apri la scheda della pesata e premi **Torna al prezzo del listino**.
Dopo **Valida** il prezzo lo cambia solo un amministratore: l'**Ufficio** annulla prima la
validazione, entro 15 minuti, oppure chiede a un amministratore.

**Il pulsante è disattivato e dice che manca la rete.** L'operazione richiede il server. Riprova
quando la rete torna.

## Vedi anche

- [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Vista tablet](/manuale/funzioni/conferimento/vista-tablet/)
- [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
- [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)
- [Guida del Mulettista](/manuale/ruoli/mulettista/) e [Guida dell'Ufficio](/manuale/ruoli/ufficio/)

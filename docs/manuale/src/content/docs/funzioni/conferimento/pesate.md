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

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire **Pesate** | sì | sì | sì | — | sì | — |
| Registrare una pesata a mano (**Nuova pesata**) | sì | sì | sì | — | sì | — |
| Associare o cambiare il cliente, anche con **Nuovo cliente rapido** | sì | sì | sì | — | sì | — |
| Correggere i pesi di una pesata non validata (**Correggi i pesi**) | sì | sì | sì | — | sì | — |
| Correggere i pesi di una pesata validata | sì | sì | — | — | — | — |
| Validare una pesata | sì | sì | sì | — | sì | — |
| Mettere in coda dalla riga (**Inserisci in coda**) | sì | sì | sì | — | sì, solo in rete | — |
| Togliere dalla coda la partita della pesata (**Togli dalla coda**) | sì | sì | sì | — | — | — |
| Vedere il prezzo e modificarlo su una pesata non validata | sì | sì | sì | — | — | — |
| Modificare il prezzo di una pesata validata | sì | sì | — | — | — | — |
| Annullare una validazione entro 15 minuti | sì | sì | sì | — | — | — |
| Annullare una validazione dopo 15 minuti | sì | sì | — | — | — | — |
| Eliminare una pesata non validata | sì | sì | sì | — | — | — |
| Eliminare una pesata validata | sì | sì | — | — | — | — |

Ricevuta, provenienza, DDT del cliente e link del QR hanno regole proprie: vedi
[Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/).

Il **Mulettista** non vede la colonna **Prezzo/kg** né il prezzo nella scheda della pesata.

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
- Colonne: **Cliente** con il numero della pesata (**Pesata #**), **Data / ora**, **Netto (kg)**,
  **Tara (kg)**, **Fonte**, **Prezzo/kg** con l'importo, **Stato**. Con **Colonne** mostri anche
  **Lordo (kg)**, **Numero di cassoni** e **Tipo di movimento**.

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

Con lo stato compare la partita, se la pesata è in coda: **Partita #** con il numero e lo stato
della partita.

Ogni riga ha un'azione principale, che dipende dallo stato: **Associa cliente**, poi **Valida**,
poi **Inserisci in coda**. Le altre azioni sono nel menu della riga e nella scheda della pesata.

## La scheda della pesata

Apri la scheda con **Apri la pesata** nel menu della riga, oppure toccando il nome del cliente.
La scheda **Pesata #N** mostra:

- **Cliente**, **Data / ora**, **Fonte**, **Tipo di movimento**, **Partita** (numero e stato, oppure
  **Non in coda**), chi ha validato e quando, il numero della **Ricevuta**;
- per una pesata del muletto senza cliente, il **Codice letto dal muletto**;
- i pesi: **Peso lordo**, **Tara (kg)**, **Numero di cassoni**, **Netto (kg)**, con **Correggi i
  pesi** per chi può correggerli;
- tutti gli avvisi del cliente, anche quelli informativi come **Profilo da completare**;
- per il personale d'ufficio, il riquadro **Conto della consegna**: olive del cliente o del
  frantoio, da scegliere prima della validazione (vedi
  [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)). Per un socio della cooperativa il
  riquadro dice cosa diventerà la consegna alla validazione, e in **Consegna del socio** scegli
  **Conferimento** o **Servizio** (vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/#scegliere-conferimento-o-servizio-per-una-pesata));
- per il personale d'ufficio il prezzo, con **Prezzo al kg**, **Totale** e **Salva prezzo**;
- le azioni della riga come pulsanti: quella principale, poi **Cambia cliente**, **Togli dalla
  coda**, **Annulla validazione**, **Rigenera link pubblico**, **Elimina**, **Ricevuta**,
  **Provenienza** e **DDT del cliente**, secondo lo stato della pesata e il tuo ruolo.

## Registrare una pesata a mano

Serve quando la pesata non arriva da un dispositivo: bilancia ferma, olive pesate con una pesa
diversa, correzione di una pesata eliminata.

1. Premi **Nuova pesata**. Si apre **Nuova pesata manuale**.
2. In **Cliente** cerca il cliente per numero o nome. Il cliente è obbligatorio.
3. Scrivi il **Peso lordo** in kg, fino a tre decimali.
4. Controlla **Data e ora**: è il momento della pesata, proposto adesso. Cambialo se registri una
   pesata fatta prima.
5. In **Calcolo della tara** scegli come si calcola la tara:
   - **Calcola la tara dai cassoni**: il **Numero di cassoni** si propone da solo dal lordo
     (**Automatico (N)**). Correggilo se hai contato i cassoni, scrivendolo o con i pulsanti
     − e +. La **Tara calcolata** si aggiorna;
   - **Inserisci la tara a mano**: scrivi la **Tara manuale** e, se è diversa da quella che il
     programma calcolerebbe dai cassoni, spunta **Confermo la tara manuale**.
6. Controlla il **Peso netto stimato**.
7. Lascia **Tipo di movimento** su **Entrata**, salvo indicazione diversa dell'ufficio.
   <!-- DA VERIFICARE: il significato operativo di "Uscita" (movement_type 2). Nel codice il valore si registra e si filtra, ma nessun calcolo lo tratta diversamente (grep di movement_type in apps/backend/oilmill/services/): una pesata in uscita entra in partita e nei kg come le altre. -->
8. Premi **Registra pesata**. Compare **Pesata N registrata** con il numero assegnato.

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

Il cliente si cambia solo finché la pesata non è validata e non è in una partita. Per cambiarlo
dopo, annulla prima la validazione o togli la partita dalla coda.

### Dopo un cambio di cliente con la ricevuta già stampata

Se la pesata aveva già una ricevuta stampata e passa a un altro cliente, la copia stampata va
sostituita: il suo QR e il suo PIN aprirebbero l'area del nuovo cliente.

Se compare il messaggio **Cliente cambiato: il QR della ricevuta già stampata non funziona più.**,
il programma ha già riemesso il link: QR e PIN della copia stampata non funzionano più. Il messaggio
resta finché non lo chiudi.

1. Premi **Ristampa la copia per il cliente**. Si apre la finestra della ricevuta con
   **Copia cliente (con PIN)**.
2. Premi **Stampa ricevuta** e consegna la nuova copia al cliente giusto.

Lo può fare anche il **Mulettista**: la ristampa porta già il link nuovo.

Se il messaggio non compare, il link non è stato riemesso e la copia stampata funziona ancora.

1. Nel menu della pesata scegli **Rigenera link pubblico**. Compare **Link pubblico rigenerato**.
   Lo fa il personale d'ufficio: il **Mulettista** chiede all'ufficio.
2. Stampa di nuovo la ricevuta, con **Copia cliente (con PIN)**, e consegnala al cliente giusto.

Rispetta l'ordine: la rigenerazione annulla anche il PIN, quindi una copia stampata prima di
rigenerare non si apre più. Vedi
[Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/#rigenerare-il-link-pubblico).

<!-- DA VERIFICARE: il messaggio compare solo con public_link_reissued nella risposta (refactor/web-ui-int f3e0212), che arriva con refactor/be-money (22cca4a). Quando be-money è in release, togliere il caso "Se il messaggio non compare". -->

## Correggere i pesi

Si corregge la tara: il netto segue, lordo meno tara. Il lordo è quello pesato e non cambia.

1. Apri la scheda della pesata.
2. Nei pesi della scheda premi **Correggi i pesi**.
3. Scrivi la **Tara (kg)** giusta, fino a tre decimali. **Netto dopo la correzione** mostra il
   nuovo netto.
4. Premi **Salva i pesi**. Compare **Pesi corretti** e la scheda mostra i nuovi pesi.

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

- il prezzo della pesata resta quello che ha; solo una pesata ancora senza prezzo prende quello
  del [listino](/manuale/funzioni/clienti-e-pagamenti/listino/) in vigore il giorno della pesata
  (vedi [Regole e controlli](#regole-e-controlli));
- se nelle [Impostazioni](/manuale/amministrazione/impostazioni/) è attiva **Accoda
  automaticamente le pesate validate**, la pesata entra subito in coda come partita a sé;
- per un socio della cooperativa, o per una pesata segnata conto proprio nel riquadro **Conto
  della consegna** della scheda, la validazione fa nascere anche il conferimento o l'acquisto:
  vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/) e
  [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

## Mettere una pesata in coda

Sulla riga di una pesata validata premi **Inserisci in coda**. Compare **Pesata inserita in coda**
e con lo stato appare la partita.

:::caution
**Inserisci in coda** crea una partita con questa sola pesata. Se il cliente ha portato più
carichi da molire insieme, validali tutti e forma la partita dalla
[Coda](/manuale/funzioni/conferimento/coda/#formare-una-partita) con **Aggiungi partita**:
**Accoda** mette nella partita tutte le pesate validate del cliente.
:::

Il **Mulettista** usa **Inserisci in coda** solo con la rete: senza, il pulsante è disattivato e
riporta il motivo.

## Togliere una partita dalla coda

**Togli dalla coda**, nel menu di una pesata in coda, toglie dalla coda tutta la partita di cui fa
parte la pesata, non la sola pesata.

1. Nel menu della riga scegli **Togli dalla coda**.
2. Conferma in **Togliere la partita #N dalla coda?**: la partita esce dalla coda e le sue pesate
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

## Modificare il prezzo

Il prezzo al kg della pesata viene dal listino. Si cambia per un accordo particolare con il
cliente.

1. Apri la scheda della pesata: con **Apri la pesata**, con **Modifica prezzo** nel menu, oppure
   toccando il prezzo nella colonna **Prezzo/kg**. Una pesata senza prezzo mostra nella colonna
   **Imposta prezzo**: toccalo.
2. Scrivi il **Prezzo al kg** (fino a quattro decimali), oppure il **Totale** in euro (fino a due
   decimali): l'altro campo si aggiorna da solo.
3. Premi **Salva prezzo**. Compare **Prezzo salvato**.

Su una pesata validata il prezzo lo modifica solo un amministratore: gli altri lo vedono in sola
lettura con la nota **Pesata validata: il prezzo lo modifica un amministratore.**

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

Il pulsante **Annulla** annulla l'ultima operazione che il server ha
accettato. Come funziona in generale è spiegato in
[Muoversi nel programma](/manuale/per-iniziare/interfaccia/). Sulle pesate:

| Operazione | Cosa fa **Annulla** | Chi lo vede |
|---|---|---|
| Pesata manuale registrata | **Elimina la pesata N** | personale d'ufficio |
| Pesata validata | **Annulla validazione pesata N** (entro i 15 minuti per l'**Ufficio**) | personale d'ufficio |
| Validazione annullata | **Valida di nuovo la pesata N** | personale d'ufficio |
| Pesata messa in coda | **Togli dalla coda la partita #N** | personale d'ufficio |
| Partita tolta dalla coda | **Rimetti in coda la partita #N** | personale d'ufficio |

Non si annullano l'eliminazione, il cambio di prezzo, la correzione dei pesi e il cambio di
cliente. Il **Mulettista** non ha l'annullamento delle proprie pesate e validazioni: se sbaglia,
chiede all'ufficio.

## Senza rete

Senza rete si possono registrare una pesata manuale, associare il cliente (anche con **Nuovo
cliente rapido**) e validare: l'operazione resta sul dispositivo e parte quando il server
risponde. Le righe lo mostrano:

- una pesata registrata senza rete compare come **Pesata P-— (numero alla sincronizzazione)**;
- l'etichetta **In attesa di invio** segna le operazioni ancora sul dispositivo;
- **Da risolvere** e **Non inviata** segnalano un conflitto o un rifiuto del server: l'azione
  della riga diventa **Risolvi il conflitto** oppure **Operazioni in attesa**.

Prezzi, correzione dei pesi, eliminazioni, **Annulla validazione**, **Togli dalla coda** e il link
del QR richiedono la rete: senza, il pulsante è disattivato e dice perché. Tutto il resto è in
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/).

## Regole e controlli

**Lordo − tara = netto.** Alla registrazione il netto deve essere maggiore di zero: il programma
rifiuta una pesata con la tara uguale o superiore al lordo. Nella correzione dei pesi la tara va
da 0 al lordo. I kg hanno sempre tre decimali (il grammo).

**Tara dai cassoni.** Con **Calcola la tara dai cassoni**:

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

Il prezzo proposto è quello del listino del giorno della pesata, da socio o da non socio. Il
programma lo assegna quando la pesata viene registrata. Prima di validare controlla nella colonna
**Prezzo/kg** che sia quello giusto per il cliente, soprattutto per le pesate della bilancia e
del muletto associate a un cliente dopo l'arrivo.
<!-- DA VERIFICARE: oggi il prezzo non segue il cliente. services/ingest.py:99 prezza la pesata del dispositivo con il cliente del record (None per la bilancia: prezzo da non socio, services/pricing.py:251 e :255); services/weighings.py:295-319 (assign_customer) cambia il cliente senza ricalcolare; services/weighings.py:347 (validate) assegna il listino solo se il prezzo è vuoto. Un socio pesato in bilancia resta a prezzo da non socio finché l'ufficio non lo corregge a mano. Segnalato come probabile bug: quando sarà corretto, aggiornare questo paragrafo. -->

:::caution
Associare o cambiare il cliente di una pesata non ricalcola il suo prezzo. Se il cliente è socio e
la pesata mostra il prezzo da non socio, correggilo con **Modifica prezzo** prima di validare.
:::

**Pesata validata.** È la base degli addebiti: per questo solo un amministratore ne cambia pesi e
prezzo o la elimina, e l'**Ufficio** ne annulla la validazione solo nei primi 15 minuti. Ogni
modifica resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) con i valori prima e dopo.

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

**Il pulsante è disattivato e dice che manca la rete.** L'operazione richiede il server. Riprova
quando la rete torna.

## Vedi anche

- [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Vista tablet](/manuale/funzioni/conferimento/vista-tablet/)
- [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
- [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)
- [Guida del Mulettista](/manuale/ruoli/mulettista/) e [Guida dell'Ufficio](/manuale/ruoli/ufficio/)

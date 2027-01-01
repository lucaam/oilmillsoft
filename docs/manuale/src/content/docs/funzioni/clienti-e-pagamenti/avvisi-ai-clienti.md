---
title: Avvisi ai clienti
description: L'avviso «olio pronto» e il riepilogo di pagamento per email e SMS, con consenso, opposizione, esiti e regole di privacy.
sidebar:
  order: 4
---
<!-- uc: UC-COM-02, UC-PAG-04 -->


Il programma manda ai clienti due messaggi, per email o per SMS:

- l'avviso «olio pronto», quando la partita è molita e l'olio si può ritirare;
- il riepilogo di pagamento, con gli importi da saldare.

Partono solo quando l'ufficio li chiede: non c'è nessun invio automatico. Il testo viene dai
[modelli di notifica](/manuale/amministrazione/modelli-di-notifica/), che un amministratore scrive
per ogni canale e lingua; l'ufficio sceglie solo a chi e su quale canale. L'avviso «olio pronto»
parte dalla coda (dal menu, in **Lavorazione**, apri **Coda**), il riepilogo dai crediti (dal menu, in **Clienti e vendite**, apri **Crediti aperti**).

I messaggi delle prenotazioni (codice, conferma, promemoria, annullamento) partono da soli verso il
recapito di chi prenota: sono in [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/).

Un'email arriva con il logo e i colori del frantoio e, in fondo, ragione sociale, indirizzo e
partita IVA del frantoio; l'avviso «olio pronto» ha il pulsante «Vedi la tua partita» con il link
della partita e, sotto, la riga che ricorda il PIN della ricevuta per vedere olio, addebiti e
ricevuta. Insieme parte la stessa email in testo semplice. Come è fatta, e da dove prende
logo e dati, è in [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/#email-con-il-marchio-del-frantoio).

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Inviare l'avviso «olio pronto», a una partita o a tutte le pronte | sì | sì | sì | — | — | — |
| Inviare un riepilogo di pagamento, a un cliente o a più clienti | sì | sì | sì | — | — | — |
| Vedere i riepiloghi inviati di una partita | sì | sì | sì | — | — | — |
| Registrare consenso, lingua e opposizione ai riepiloghi del cliente | sì | sì | sì | — | — | — |
| Scrivere i testi dei modelli | sì | sì | — | — | — | — |
| Cambiare le regole dei riepiloghi (intervallo, consenso) | sì | sì | — | — | — | — |
| Abilitare i canali email e SMS ([Configurazione](/manuale/amministrazione/configurazione/)) | sì | — | — | — | — | — |

Il **Tablet**, il **Mulettista** e il **Visualizzatore** non vedono né avvisi né riepiloghi, e non
sanno se una partita è da pagare.

## Cosa serve per inviare

Per ogni canale il programma controlla, in quest'ordine:

1. un modello attivo per il messaggio e il canale, nella lingua del cliente; se manca, quello in
   italiano;
2. il consenso del cliente per quel canale: sempre per l'avviso «olio pronto», per il riepilogo
   solo se la regola lo chiede (vedi [Regole e controlli](#regole-e-controlli));
3. il recapito: l'**Email** per l'email, il **Cellulare** per l'SMS (il telefono fisso non vale);
4. il canale abilitato in [Configurazione](/manuale/amministrazione/configurazione/), con il server
   di posta o il servizio SMS impostati.

Se un controllo fallisce l'avviso non parte e resta **saltato**, con il motivo. Consenso, lingua e
recapiti si registrano nella scheda del [cliente](/manuale/funzioni/clienti-e-pagamenti/clienti/#registrare-il-consenso-agli-avvisi).

## Avvisare un cliente che l'olio è pronto

1. Dal menu, in **Lavorazione**, apri **Coda** e trova la partita, nello stato **Completato** o **Ritirato**.
2. Sulla scheda premi **Avvisa il cliente via email** oppure **Avvisa il cliente via SMS**. Se un
   pulsante è disattivato, il suo suggerimento dice perché (per esempio "Il cliente non ha dato il
   consenso per questo canale").
3. Conferma con **Invia**. Compare "Email in invio" o "SMS in invio".
4. Il distintivo sulla scheda mostra il canale e l'esito dell'ultimo avviso: **in invio**, poi
   **inviato**, **non inviato** o **saltato**. Per un avviso non inviato o saltato, accanto al
   distintivo una riga dice il motivo, per esempio "Manca il recapito del cliente per questo
   canale".

<!-- screenshot: notice-queue-card | /queue | office | Scheda di una partita completata con i pulsanti di avviso e l'esito -->

![Scheda di una partita completata con i pulsanti di avviso e l'esito](../../../../assets/screenshot/notice-queue-card.png)

## Avvisare tutti i clienti con olio pronto

1. Dal menu, in **Lavorazione**, apri **Coda** e premi **Avvisa i pronti**.
2. La finestra **Avvisa tutti i clienti con olio pronto** dice quante partite completate non hanno
   ancora un avviso inviato o in invio. Scegli i canali.
3. Premi **Avvisa**. Il riepilogo dice quante partite, quanti avvisi sono in invio e quanti saltati,
   con i motivi.

Entrano solo le partite **Completato** del conto terzi senza un avviso già inviato o in invio. Due
invii in blocco nello stesso momento non mandano mai due avvisi alla stessa partita.

## Inviare un riepilogo di pagamento

1. Dal menu, in **Clienti e vendite**, apri **Crediti aperti**.
2. Sulla riga del cliente premi **Invia riepilogo**. Lo stesso pulsante è nella scheda
   **Contabilità** del cliente. Il pulsante è lo stesso anche quando il cliente ha più crediti
   aperti: il riepilogo li comprende tutti.
3. Nella finestra **Riepilogo di pagamento al cliente** scegli i **Canali**.
4. Leggi l'**Anteprima**: è il messaggio che parte, nella lingua del cliente. Con più canali scegli
   quale vedere in **Anteprima del canale**. Sotto c'è l'ultimo incasso registrato, oppure "Nessun
   incasso registrato": controlla che il cliente non abbia già pagato.
5. Se compare **Da verificare prima di inviare**, leggi gli avvisi (per esempio un SMS lungo che
   verrà diviso in più messaggi).
6. Premi **Invia**. Il risultato dice quanti riepiloghi sono in invio, oppure "Nessun riepilogo
   inviato" con i motivi.

Se il cliente ha più crediti aperti parte un solo messaggio, sul credito più scaduto, con il totale
da saldare: gli altri crediti compaiono nel risultato come "Riepilogo già inviato al cliente di
recente". Il riepilogo funziona solo con la rete e non si annulla: un messaggio inviato non torna
indietro.

Il messaggio contiene il nome del frantoio, numero di partita e campagna, l'importo da saldare,
la scadenza, il totale aperto del cliente al netto degli acconti non ancora imputati, il numero di
partite aperte e i modi di pagamento.
L'oggetto è neutro: non dice mai "sollecito".

## Inviare il riepilogo a più clienti

1. Dal menu, in **Clienti e vendite**, apri **Crediti aperti**.
2. Seleziona le righe dei clienti a cui mandare il riepilogo.
3. Premi **Prepara il riepilogo**: il pulsante riporta il numero delle righe selezionate. Compare
   **Invia riepilogo ai selezionati (N)**, con il numero dei crediti aperti di quei clienti.
4. Premi **Invia riepilogo ai selezionati (N)**. Si apre **Riepilogo di pagamento: N crediti**.
5. Scegli i **Canali** e leggi l'**Anteprima**: è quella del primo credito.
6. Premi **Invia**. Il risultato dice quanti riepiloghi sono in invio, con i motivi di quelli non
   partiti.

Se cambi la selezione dopo il passo 3, premi di nuovo **Prepara il riepilogo**: il pulsante del
passo 4 conta i crediti della selezione di quel momento.

Anche qui parte un solo messaggio per cliente, sul suo credito più scaduto.

<!-- screenshot: credits-riepilogo-multiplo | /credits | office | Una riga selezionata in Crediti aperti con il pulsante Invia riepilogo ai selezionati -->

![Una riga selezionata in Crediti aperti con il pulsante Invia riepilogo ai selezionati](../../../../assets/screenshot/credits-riepilogo-multiplo.png)

## Vedere i riepiloghi inviati di una partita

1. Apri la scheda **Contabilità** del cliente, oppure la sua riga in **Crediti aperti** con
   **Mostra crediti e incassi**.
2. Nella tabella **Crediti**, sulla riga della partita, premi **Riepiloghi inviati**. Si apre
   **Riepiloghi della partita N**.
3. Leggi **Quando**, **Canale**, **Esito** (vedi [Gli esiti](#gli-esiti)), con il motivo se il
   riepilogo non è partito, e **Inviato da**.

L'elenco parte dal più recente e mostra al massimo gli ultimi 100 riepiloghi. Non mostra mai il
testo né il recapito. Un credito rifiutato prima dei canali (per esempio per un riepilogo recente)
non lascia nessuna riga. Se la partita non ne ha, compare "Nessun riepilogo inviato per questa
partita.".

## Gli esiti

| Esito | Significato |
|---|---|
| **in invio** | accettato e in coda di invio |
| **inviato** | il server di posta o il servizio SMS lo ha preso |
| **non inviato** | l'invio è fallito: server email non raggiungibile o invio rifiutato, servizio SMS che rifiuta o non risponde, coda di invio non raggiungibile, oppure "Avviso perso per strada (nessun esito in 15 minuti)" |
| **saltato** | un controllo non è passato: nessun modello attivo, nessun consenso, nessun recapito, canale non abilitato, partita non ancora molita |

Un riepilogo può anche essere rifiutato prima dei canali:

| Motivo | Perché |
|---|---|
| Nessun importo da saldare | il credito è saldato o annullato |
| Riepilogo già inviato al cliente di recente | è passato meno dell'intervallo minimo dall'ultimo |
| Incasso registrato nelle ultime 24 ore: verificare prima di inviare | il cliente potrebbe aver appena pagato |
| Il cliente si è opposto ai riepiloghi di pagamento | l'opposizione è registrata nella sua scheda |
| Gli acconti del cliente coprono il debito: imputali alle partite invece di inviare il riepilogo | gli acconti non ancora imputati coprono tutto quello che il cliente deve |
| Il testo propone il contante oltre la soglia di legge | il modello nomina il contante e il totale aperto è pari o sopra il limite |

Questi motivi compaiono già nell'anteprima, in **Da verificare prima di inviare**; "Nessun importo
da saldare" compare invece come **Anteprima non disponibile**. Se premi **Invia** lo stesso, quel
credito non parte: il risultato elenca il motivo con il numero dei crediti e, se non parte nessun
riepilogo, dice "Nessun riepilogo inviato". Quando gli acconti coprono il debito, imputali alle
partite (vedi
[Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#imputare-un-acconto)).

**"Esito incerto: controlla lo storico prima di riprovare"** o **"Esito non noto: controlla lo
stato dell'avviso prima di ripremere"**: la rete si è interrotta durante l'invio. Premere di nuovo
ripete la stessa richiesta, quindi il cliente non riceve due messaggi. Lo storico di un riepilogo è
in **Riepiloghi inviati** (vedi [Vedere i riepiloghi inviati di una partita](#vedere-i-riepiloghi-inviati-di-una-partita)).

## Regole e controlli

**Nessun invio automatico.** Avvisi e riepiloghi partono solo a mano. Per i riepiloghi la scelta
ha cinque ragioni, dalla specifica dei pagamenti: incassi in contanti, POS e olio si registrano a
mano e spesso in ritardo, quindi un invio automatico raggiungerebbe chi ha già pagato; tra imprese
la mora decorre senza intimazione (D.Lgs. 231/2002 art. 4 c. 1), quindi l'automatismo non aggiunge
nulla; soci con pagamento a fine campagna e dilazioni concordate hanno saldi aperti legittimi;
gli avvisi al cliente erano già solo manuali; in un frantoio di paese il sollecito è una scelta
dell'ufficio.

**Consenso all'avviso «olio pronto».** Parte spento per ogni cliente e l'avviso parte solo sui
canali con il consenso. Per un avviso di servizio la base giuridica potrebbe essere il contratto e
non il consenso: è una domanda aperta al consulente privacy. Il consenso registra comunque la
preferenza di contatto del cliente.

**Consenso ai riepiloghi.** Con le regole predefinite i riepiloghi non chiedono il consenso: si basano
sull'esecuzione del contratto (GDPR art. 6 par. 1 lett. b) o sul legittimo interesse (lett. f),
con l'informativa dell'art. 13; per il recupero crediti il provvedimento del Garante del 30/11/2005
richiede l'informativa, non il consenso. La base giuridica dei riepiloghi a chi non ha dato il
consenso agli avvisi resta una domanda aperta al consulente privacy. Un amministratore può
accendere **Richiedi il consenso del cliente per i riepiloghi di pagamento**: allora partono solo
sui canali con il consenso.

**Opposizione.** Se il cliente si oppone ai riepiloghi, l'ufficio lo registra nella sua scheda e
nessun riepilogo parte più, su nessun canale (vedi
[Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/#registrare-lopposizione-ai-riepiloghi-di-pagamento)).

**Esattezza.** Un riepilogo è rifiutato se il cliente ha un incasso registrato nelle ultime 24 ore,
e l'anteprima mostra sempre l'ultimo incasso (GDPR art. 5 par. 1 lett. d). Allo stesso cliente non
parte un secondo riepilogo prima dell'**Intervallo minimo tra due riepiloghi allo stesso cliente**:
il valore predefinito è 7 giorni, da 1 a 365.

**Riservatezza.** Il riepilogo va solo al recapito del cliente, senza copie ad altri. L'oggetto non
rivela il debito. L'impaginazione dell'email aggiunge solo i dati del frantoio. Lo stato dei
pagamenti non compare mai su TV, tablet o notifiche. Il registro delle attività tiene canale ed
esito, mai il recapito né il testo.

**Contante.** Quando il totale aperto del cliente è pari o superiore al limite del contante (5.000
€, D.Lgs. 231/2007 art. 49, una [soglia normativa](/manuale/amministrazione/soglie-normative/)), i
modi di pagamento del messaggio non propongono il contante. Un modello modificato che lo nomina lo
stesso fa saltare il riepilogo. Gli importi sono IVA inclusa.

**Lunghezza degli SMS.** Un SMS oltre 480 caratteri non è un errore: parte diviso in più messaggi, e
anteprima e modello lo segnalano.

**Link nei messaggi.** L'avviso «olio pronto» contiene il link della ricevuta dell'ultima copia
cliente stampata per la partita, quella con il PIN che il cliente ha in mano; se non ne è stata
stampata nessuna, il link della prima pesata. Il link si apre con il PIN di quella copia: il PIN di
una ricevuta stampata prima, per un'altra pesata, vale solo dal QR della sua ricevuta (vedi
[Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/#problemi-frequenti)). Se
l'indirizzo pubblico del frantoio (`OILMILL_PUBLIC_BASE_URL`) non è configurato, il modello avvisa
che il link potrebbe non aprirsi dal telefono del cliente (vedi
[Variabili](/manuale/riferimento/variabili/)).

Le due regole dei riepiloghi sono in [Regole amministrative](/manuale/amministrazione/regole-amministrative/),
sezione **Notifiche**.

## Problemi frequenti

**Il pulsante SMS è disattivato.** Il suggerimento dice il motivo. Di solito manca il consenso agli
avvisi via SMS o il cellulare: registrali nella scheda del cliente.

**"Canale non abilitato in Configurazione".** Il canale è spento o senza server di posta o
servizio SMS. Lo abilita un superuser in [Configurazione](/manuale/amministrazione/configurazione/#notifiche-cliente).

**"Nessun template attivo per questo canale".** Manca il modello attivo in italiano per quel
messaggio e canale. Lo attiva un amministratore in [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/).

**L'avviso resta "in invio" e poi diventa "non inviato".** Accanto al distintivo compare "Avviso
perso per strada (nessun esito in 15 minuti)": dopo 15 minuti senza esito l'avviso è considerato
perso e non parte più in ritardo. Controlla che il servizio di invio sia attivo, poi riprova.

**"Riepilogo già inviato al cliente di recente".** Aspetta l'intervallo minimo, oppure chiama il
cliente.

## Vedi anche

- [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)
- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)
- [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/)
- [Coda](/manuale/funzioni/conferimento/coda/)

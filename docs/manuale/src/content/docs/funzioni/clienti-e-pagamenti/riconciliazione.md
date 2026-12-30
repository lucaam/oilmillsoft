---
title: Riconciliazione
description: Il confronto per partita di olive, olio, SIAN, dovuto, incassato e certificato, e i punti aperti da risolvere o chiudere con un motivo.
sidebar:
  order: 6
---
<!-- uc: UC-PAG-06 -->


La riconciliazione mette uno accanto all'altro, per ogni partita molita, quello che dovrebbe
tornare: olive e olio misurati, olio registrato nel SIAN, importo dovuto, incassato e certificato
dai documenti fiscali. Ogni differenza diventa un punto aperto, finché un'azione non la risolve
o qualcuno non lo chiude scrivendo il motivo.

Il programma non corregge niente da solo e non lega il SIAN ai documenti fiscali: mostra le
differenze, e l'ufficio le sistema. Dal menu, in **Amministrazione**, apri **Riconciliazione**.

<!-- screenshot: reconciliation-partite | /reconciliation | office | Riconciliazione per partita con i punti aperti -->

![Riconciliazione per partita con i punti aperti](../../../../assets/screenshot/reconciliation-partite.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere la riconciliazione e i punti aperti, esportare il CSV | sì | sì | sì | — | — | — |
| Usare le azioni proposte (collegare documenti, registrarli) | sì | sì | sì | — | — | — |
| Stornare un incasso o un documento, confermare un documento "altro" | sì | sì | — | — | — | — |
| Creare la bozza SIAN di una partita | sì | sì | — | — | — | — |
| Segnare una partita come registrata a mano nel SIAN | sì | sì | regola | — | — | — |
| Chiudere un punto con un motivo (non un **Incasso senza documento**) | sì | sì | regola | — | — | — |
| Ricalcolare subito i punti (**Ricalcola ora**) | sì | sì | — | — | — | — |
| Decidere chi chiude i punti e cosa blocca la consegna | sì | sì | — | — | — | — |

"Regola" vuol dire che lo decide un amministratore nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/): per impostazione
predefinita solo gli amministratori. La chiusura dei punti segue **Chi chiude i punti** (sezione **Crediti e incassi**);
la registrazione a mano nel SIAN segue la regola di conferma del registro SIAN.

## La scheda Per partita

1. Dal menu, in **Amministrazione**, apri **Riconciliazione**. Si apre la scheda **Per partita**, sulla **Campagna corrente**.
2. Scegli un'altra campagna, accendi **Solo con punti aperti**, filtra per tipo di punto o cerca con
   **Cerca partita o cliente**.

Ogni riga è una partita con la molitura completata nella campagna:

| Colonna | Cosa mostra |
|---|---|
| **Partita**, **Cliente**, **Molitura** | numero e campagna, cliente, data della molitura |
| **Olive**, **Olio** | kg misurati; **corretto** se l'olio ha avuto una correzione applicata |
| **SIAN** | i kg registrati nel [registro SIAN](/manuale/funzioni/sian/registro/) e lo stato dell'ultima registrazione, oppure **Nessuna riga**; **Registro** apre la riga nel registro |
| **Dovuto** | il credito della partita; **stima** se il credito non c'è ancora e vale il totale degli addebiti |
| **Incassato** | gli incassi imputati e non stornati |
| **Da certificare** | il totale della consegna, contanti più il valore della **Molenda** |
| **Certificato** | quanto coprono i documenti fiscali collegati; "manca …" se non coprono tutto |
| **Ritardo (gg)** | i giorni tra l'incasso e il documento emesso dopo |
| **Punti aperti** | i punti della partita, con la gravità |

**Molitura**, **Olive**, **Da certificare** e **Ritardo (gg)** all'inizio non si vedono: aggiungile
da **Colonne**. Il programma ricorda la scelta su quel dispositivo.

Tutti gli importi sono IVA inclusa. **Esporta CSV** scarica le righe filtrate, ritardo compreso, per
il commercialista.

L'elenco mostra 25 partite per pagina. Se si accorcia mentre lo guardi, per esempio con **Solo con
punti aperti** quando i punti di una partita si risolvono, e la pagina non esiste più, il programma
mostra la prima pagina.

## La scheda Punti aperti

1. Apri la scheda **Punti aperti**.
2. Filtra per **Stato** (**Aperti**, **Risolti**, **Chiusi**, **Tutti**), per tipo di punto, oppure
   con **Aperti da più di giorni**.
3. Leggi **Punto**, **Cliente**, **Oggetto** (l'incasso, il documento o la partita), **Da** (da
   quanti giorni è aperto) e la gravità: **Avviso**, **Alta** o **Blocca la consegna**. La colonna
   **Stato** all'inizio non si vede: aggiungila da **Colonne**.
4. Premi l'azione proposta sulla riga. Quando la causa sparisce, il punto diventa **Risolti** da
   solo.

Anche qui l'elenco mostra 25 punti per pagina, e torna alla prima pagina quando quella che guardi
non esiste più, per esempio dopo aver chiuso l'ultimo punto dell'ultima pagina.

<!-- screenshot: reconciliation-items | /reconciliation?tab=items | office | Punti aperti con le azioni proposte -->

![Punti aperti con le azioni proposte](../../../../assets/screenshot/reconciliation-items.png)

## Cosa controlla e come si risolve

| Punto | Quando si apre | Azioni proposte |
|---|---|---|
| **Incasso senza documento** | un incasso non stornato senza documento fiscale, con il documento stornato, o con un documento "altro" ancora da confermare | **Collega documento**, **Registra documento**, **Storna incasso**, **Conferma documento** (per un documento "altro"). Non si chiude con un motivo |
| **Documento con importo diverso dagli incassi** | gli incassi collegati a un documento superano il suo importo | **Apri documento**, **Storna documento**, **Chiudi** |
| **Documento senza riscontro** | un documento senza incassi né crediti collegati dopo 7 giorni dalla sua data, oppure collegato solo a crediti annullati o a vendite stornate | **Collega a una partita**, **Collega a un incasso**, **Storna documento**, **Chiudi** |
| **Molitura non certificata** | dal giorno dopo la consegna, i documenti collegati alla partita coprono meno del valore della molenda più gli incassi | **Documento della partita**, **Chiudi** |
| **Molitura senza registrazione SIAN** | una molitura con olio, dalla data **Inizio del registro**, senza una registrazione SIAN non annullata | **Crea bozza SIAN**, **Apri riga SIAN**, **Registrata a mano**, **Chiudi** |
| **SIAN diverso dall'olio misurato** | l'olio inviato al SIAN è diverso dai kg della molitura, per esempio dopo una correzione non ancora inviata | **Crea bozza SIAN**, **Apri riga SIAN**, **Registrata a mano**, **Chiudi** |
| **Vendita senza documento** | una vendita di sottoprodotti senza documento fiscale | **Collega documento**, **Chiudi** |
| **Pagamento elettronico RT diverso dal POS** | la parte elettronica di uno scontrino è diversa dagli incassi POS registrati con lui | **Apri documento**, **Chiudi** |
| **Vendita al banco senza documento commerciale** | una vendita al banco confermata senza lo scontrino | **Apri le vendite del banco**, **Chiudi** |
| **Chiusura del registratore diversa dai documenti** | la chiusura giornaliera non corrisponde agli scontrini del registratore e del giorno | **Apri la chiusura del banco**, **Chiudi** |
| **Vendita al banco non riscossa** | una vendita al banco confermata con una parte **Non riscosso**; resta aperto finché qualcuno non lo chiude, e si risolve se la vendita viene annullata | **Apri le vendite del banco**, **Chiudi** quando hai incassato |
| **Acque stoccate oltre il limite** | le acque di vegetazione di un contenitore sono stoccate oltre il limite delle regole della regione, mai più di 30 giorni (L. 574/1996 art. 6) | **Apri le acque di vegetazione**, **Chiudi** |

**Apri documento** apre il documento con l'importo, quanto ne coprono gli incassi collegati e quanto
è collegato ai crediti. Sotto elenca **Incassi**, le **Vendite di sottoprodotti** e le **Vendite al
banco** che paga, se ce ne sono, e i **Crediti**. Ogni vendita al banco riporta numero, giorno e
importo ("Vendita n. … · … · …"), con lo stato tra parentesi se non è confermata (per esempio
**Annullata**).

**Apri le vendite del banco** apre la scheda **Vendite** del
[Banco](/manuale/funzioni/vendite/banco/#consultare-le-vendite-del-giorno) sul giorno della vendita
del punto.

Ogni riga mostra solo le azioni che il tuo ruolo può usare. Un documento che non certifica niente
(un annullo o un reso del registratore, una nota di credito, un'autofattura) non offre i
collegamenti; una fattura elettronica dello SdI si corregge solo con la nota di credito, dalle
[fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).

I documenti fiscali, i collegamenti e gli storni sono spiegati in
[Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/); le registrazioni SIAN nel
[registro SIAN](/manuale/funzioni/sian/registro/); banco, sottoprodotti e acque nelle loro pagine
([Banco](/manuale/funzioni/vendite/banco/), [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/),
[Sansa e acque](/manuale/funzioni/sottoprodotti/sansa-e-acque/)).

### Esempio: lo scontrino non è uscito

1. Al ritiro registri l'incasso in contanti con **Documento da emettere** e il motivo (vedi
   [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#registrare-un-incasso)).
   Si apre **Incasso senza documento**.
2. Il giorno dopo emetti lo scontrino. In **Punti aperti** premi **Collega documento** sul punto,
   oppure **Collega documento** sull'incasso nella scheda **Contabilità** del cliente.
3. Il punto passa a **Risolti** da solo. Nella scheda **Per partita** la colonna **Ritardo (gg)**
   mostra il ritardo dello scontrino.

## Chiudere un punto

Chiudi solo un punto che non richiede azioni: per esempio un documento senza riscontro che è
giusto così. Un **Incasso senza documento** non ha **Chiudi**: si risolve solo con il documento o
con lo storno dell'incasso (vedi [Regole e controlli](#regole-e-controlli)).

1. In **Punti aperti** premi **Chiudi** sulla riga. Si apre **Chiudi il punto «…»**, con il nome del
   punto. Sotto il titolo compare "Chiudi solo un punto che non richiede azioni: resta chiuso anche
   alle scansioni successive."; per una **Vendita al banco non riscossa** compare invece "Chiudilo
   quando l'importo è incassato: non si chiude da solo e resta chiuso anche alle scansioni
   successive.".
2. Scrivi il **Motivo**, da 10 a 200 caratteri, senza dati personali.
3. Premi **Chiudi**. Compare "Punto chiuso".

Un punto chiuso resta chiuso anche alle scansioni successive. Se la stessa condizione ricompare dopo
che il punto si era risolto da solo, si apre un punto nuovo. Chi chiude, quando e con quale motivo
resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/).

:::caution
Un punto chiuso a mano non si riapre più per lo stesso oggetto: se la differenza ricompare, nessun
punto la segnala. Chiudi un punto solo quando sai che la differenza è giusta così.
:::

## Ricalcolare i punti

I punti si aggiornano da soli a ogni incasso, documento, consegna o registrazione SIAN, e ogni
mattina alle 6:45 il programma ricontrolla la campagna corrente e la precedente. Un amministratore
può forzare il ricalcolo con **Ricalcola ora**: il messaggio dice quanti punti sono nuovi, quanti
risolti e quanti restano aperti.

## Regole e controlli

**Nessun legame tra SIAN e scontrini.** Per decisione del titolare i documenti fiscali e il SIAN si
riconciliano, ma nessuna regola li lega: i controlli fiscali non leggono il SIAN e quelli SIAN non
leggono incassi e documenti. Uno scontrino dimenticato si sistema con lo scontrino; la
registrazione SIAN si sistema dal registro.

**Incassi senza documento.** Non sono mai una categoria normale. Per decisione del titolare restano
punti aperti finché non si collega o si registra il documento, o non si storna l'incasso: nessuno li
chiude con un motivo. Se il documento collegato viene stornato, il punto si apre di nuovo. Un
incasso POS senza documento ha
gravità **Alta**: dal 2026 il POS è collegato al registratore telematico, quindi l'Agenzia delle
Entrate lo vede subito.

**Molitura da certificare per intero.** La molenda è una permuta (DPR 633/72 artt. 11, 13 c. 2
lett. d e 6 c. 3): l'importo da certificare è il totale della consegna, contanti più il valore
dell'olio, non solo la parte in denaro. Il punto **Molitura non certificata** si apre dopo i giorni
della regola **Giorni dopo la consegna prima di segnalare una molitura non certificata** (il valore
predefinito è 1: dal giorno dopo, quando l'ufficio ha avuto la giornata per registrare i documenti; 0:
subito).

**L'unico blocco: la consegna.** Per ogni tipo di punto un amministratore sceglie **Avviso** o
**Blocca la consegna**. Con **Blocca la consegna** un punto aperto di quel tipo impedisce di
registrare la [consegna](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/#registrare-la-consegna)
delle partite dello stesso cliente. Nessuna regola può bloccare o condizionare la registrazione SIAN
in base ai documenti fiscali, né il contrario.

**Promemoria.** Ogni mattina alle 7:30 il personale d'ufficio riceve la notifica "Punti da
riconciliare" con il numero dei punti aperti da più di 3 giorni (regola **Promemoria dei punti
aperti (giorni)**). Vedi [Dashboard](/manuale/funzioni/controllo/dashboard/#avvisi-per-lufficio).

**Documento senza riscontro.** Si apre dopo 7 giorni dalla data del documento (regola **Giorni
prima di «documento senza riscontro»**), per dare il tempo di collegare l'incasso.

**Il non riscosso del banco non è un credito.** La parte **Non riscosso** di una vendita al banco
non entra in **Crediti aperti**: la segue solo il suo punto, **Vendita al banco non riscossa**, di
gravità predefinita **Avviso**. Nella colonna **Oggetto** compare la vendita con numero, giorno e
importo non riscosso: "Vendita al banco n. … del …, non riscossi …". Il programma non registra il
pagamento successivo: il punto resta aperto finché non lo chiudi con un motivo. Il punto si filtra per
tipo come gli altri, e nella sezione **Crediti e incassi** delle regole può anche bloccare la
consegna. Vedi [Banco](/manuale/funzioni/vendite/banco/#pagamento-e-contante).

Le regole citate sono in [Regole amministrative](/manuale/amministrazione/regole-amministrative/),
sezione **Crediti e incassi**.

## Problemi frequenti

**Una molitura senza registrazione SIAN non ha il punto.** Il controllo parte dalla data
**Inizio del registro** delle regole del registro SIAN: le moliture precedenti non sono controllate.

**Il punto resta aperto dopo aver collegato lo scontrino.** Controlla che l'importo del documento
copra l'incasso e che il documento non sia stornato. Un documento "altro" con sottotipo "Altro"
certifica solo dopo la conferma di un amministratore (**Conferma documento**).

**Non vedo il pulsante Chiudi.** Per regola chiudono i punti solo gli amministratori. Un **Incasso
senza documento** non lo ha per nessuno: collega o registra il documento, oppure storna l'incasso.

**"Questo punto si chiude solo risolvendolo: collega o registra il documento dell'incasso, oppure
storna l'incasso."** Il punto è un **Incasso senza documento**, che non si chiude con un motivo.
L'elenco si ricarica e la riga perde **Chiudi**. Usa **Collega documento** o **Registra
documento**; se l'incasso è sbagliato, un amministratore lo storna con **Storna incasso**.

**"Impossibile caricare il documento."** Con **Apri documento** il programma non è riuscito a leggere
il documento, di solito per la rete. Premi **Riprova** nel riquadro dell'errore.

**"Impossibile caricare la riconciliazione."** L'elenco non si è caricato: non vuol dire che non ci
sono partite o punti. Controlla la rete e ricarica la pagina.

**"Ci sono punti di riconciliazione aperti su questa partita: chiudili prima della consegna."** Il
cliente ha un punto aperto di un tipo impostato su **Blocca la consegna**. Il messaggio dice «su
questa partita», ma il blocco vale per tutti i punti aperti del cliente, anche di altre partite, di
incassi o di documenti. Cerca in **Punti aperti** i punti del cliente, risolvili o chiudili, poi
registra la consegna.

## Vedi anche

- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)
- [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

---
title: Pagamenti e crediti
description: I crediti delle partite, la registrazione degli incassi con il documento fiscale, il limite al contante, gli storni, le scadenze e il ritiro con saldo aperto.
sidebar:
  order: 5
---
<!-- uc: UC-PAG-03, UC-PAG-08, UC-PAG-04 -->


Ogni partita consegnata o ritirata ha il suo credito: quello che il cliente deve, IVA inclusa.
L'ufficio registra gli incassi (contanti, POS, bonifico, assegno) e per ognuno indica il documento
fiscale. Il programma tiene il residuo, le scadenze e gli acconti, e segnala i limiti di legge.

Dal menu, in **Clienti e vendite**, apri **Crediti aperti**. La pagina ha due schede: **Crediti**, descritta qui, e **Documenti
fiscali**, descritta in [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/). Gli
stessi dati del singolo cliente sono nella scheda **Contabilità** della sua
[anagrafica](/manuale/funzioni/clienti-e-pagamenti/clienti/).

<!-- screenshot: credits-elenco | /credits | office | Crediti aperti con i totali e gli incassi di oggi -->

![Crediti aperti con i totali e gli incassi di oggi](../../../../assets/screenshot/credits-elenco.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere crediti, incassi, totali e il distintivo del credito | sì | sì | sì | — | — | — |
| Registrare un incasso, imputare un acconto | sì | sì | sì | — | — | — |
| Togliere un'imputazione | sì | sì | sì | — | — | — |
| Collegare il documento fiscale emesso dopo, o un documento già registrato a una partita | sì | sì | sì | — | — | — |
| Scollegare un documento da una partita | sì | sì | sì | — | — | — |
| Inviare un riepilogo di pagamento, vedere i riepiloghi inviati | sì | sì | sì | — | — | — |
| Impostare termini di pagamento e regime IVA del cliente | sì | sì | sì | — | — | — |
| Esportare il CSV dei crediti | sì | sì | sì | — | — | — |
| Stornare un incasso | sì | sì | — | — | — | — |
| Concordare una scadenza | sì | sì | — | — | — | — |
| Cambiare le regole dei crediti | sì | sì | — | — | — | — |

Importi e crediti restano in ufficio: il **Tablet**, il **Mulettista** e il **Visualizzatore** non
li vedono mai. Al ritiro il tablet vede solo "saldo da regolare in ufficio", senza importo. Gli
incassi si registrano solo con la rete.

## Quando nasce un credito

- **Alla consegna dell'olio** (vedi [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/#registrare-la-consegna)):
  il credito è la parte da pagare in denaro, IVA inclusa. Se la molenda copre tutto, non c'è
  credito. Il programma vi imputa da solo gli acconti del cliente (vedi
  [Imputare un acconto](#imputare-un-acconto)).
- **Al ritiro senza consegna** (il tablet segna **Ritirato**): il credito è **provvisorio** e vale il
  totale degli addebiti. Segue gli addebiti quando si chiudono o si riaprono, e diventa definitivo
  quando l'ufficio registra la consegna.
- Prima della consegna o del ritiro non c'è credito: il totale degli addebiti è solo una stima.

Il residuo è l'importo meno gli incassi imputati e non stornati. A residuo zero il credito diventa
**Saldato**. Un credito non scade con la campagna: quelli delle campagne passate restano aperti e
visibili. Le partite del conto proprio del frantoio non hanno credito.

## Leggere la pagina Crediti aperti

In testa:

| Riquadro | Cosa conta |
|---|---|
| **Residuo totale** | i residui dei crediti filtrati |
| **Scaduto totale** | la parte già scaduta |
| **Clienti con scaduto** | quanti clienti hanno almeno un credito scaduto |
| **Incassi di oggi** | gli incassi con data di oggi, per metodo, con quanti sono "senza documento" |

Tutti gli importi sono IVA inclusa. La tabella ha una riga per cliente: **Cliente**, con il
distintivo **Socio** per i soci, **Addebitato**, **Incassato**, **Residuo**, **Scadenza più
vecchia** con il distintivo "Scaduto da N gg" e **Avvisi** (per esempio "Senza documento" con il
numero di incassi). Le colonne **Tipo** (**Persona**, **Impresa**, **Non classificato**), **Partite
aperte**, **Acconti** non ancora imputati e **Ultimo incasso** sono nascoste: per mostrarle premi
**Colonne**. Un cliente è **Impresa** se ha la partita IVA.

Premi **Mostra crediti e incassi** sulla riga per vedere i crediti e gli incassi del cliente. Sono
gli stessi della scheda **Contabilità** del cliente, con le stesse azioni; mancano solo i termini di
pagamento.

Per restringere l'elenco usa **Stato** (**Con residuo**, la scelta predefinita, **Solo scaduti**, **Non
scaduti**, **Tutti**), **Campagna**, **Soci**, **Tipo**, **Ritardo ≥ giorni**, **Residuo minimo**,
**Senza documento fiscale** e **Cerca per numero o nome**. **Esporta CSV** scarica l'elenco filtrato
in un file che Excel apre in colonne.

I filtri restano nell'indirizzo della pagina, tranne la ricerca, che può contenere nomi: se ricarichi
la pagina, o apri lo stesso indirizzo, ritrovi lo stesso elenco. L'avviso **Crediti scaduti** e il
conteggio **Crediti scaduti: N** del centro notifiche (vedi
[Dashboard](/manuale/funzioni/controllo/dashboard/#avvisi-per-lufficio)) aprono la pagina con
**Stato** su **Solo scaduti**.

Il distintivo del credito ("Aperto" oppure "Scaduto da N gg", con il residuo nel suggerimento)
compare anche accanto al cliente nelle [pesate](/manuale/funzioni/conferimento/pesate/), sulle schede
della [coda](/manuale/funzioni/conferimento/coda/) e nel titolo della scheda cliente.

## Registrare un incasso

Puoi partire da tre punti:

- **Crediti aperti**: **Registra incasso** sulla riga del cliente;
- scheda **Contabilità** del cliente: **Registra incasso**;
- **Coda**: **Registra incasso** sulla scheda di una partita **Ritirato**, quando il cliente
  ha un residuo. L'imputazione è già su quella partita e l'importo proposto è il suo residuo.

1. Nella finestra **Registra incasso** leggi il **Residuo del cliente**.
2. Scegli il **Metodo**: **Contanti**, **POS**, **Bonifico**, **Assegno** o **Altro**.
3. Controlla la **Data dell'incasso** (il programma propone oggi; non nel futuro) e scrivi l'**Importo**, con
   al massimo due decimali.
4. In **Riferimento** scrivi, se c'è, il CRO o TRN del bonifico, l'autorizzazione POS o il numero
   dell'assegno.
5. In **Imputazione** scegli **Automatica, dai crediti più vecchi**, oppure **Per partita** e scrivi
   quanto va a ogni partita. Quello che non imputi resta come acconto.
6. In **Documento fiscale** scegli:
   - **Documento commerciale** (lo scontrino del registratore telematico): **Numero**, **Data**,
     **Matricola del registratore** e, se diverso dall'incasso, **Importo del documento**;
   - **Fattura**: **Numero**, **Data** e **Importo del documento**, obbligatorio;
   - **Collega documento esistente**: scegli il **Documento** già registrato per quel cliente;
   - **Documento da emettere**: scrivi il **Motivo per cui il documento è da emettere**, almeno 10
     caratteri. Si apre un punto di riconciliazione.
7. Se serve, scrivi le **Note** e premi **Registra**. Compare "Incasso di … registrato".

<!-- screenshot: payment-flyout | /credits | office | Registrazione di un incasso con il documento commerciale -->

![Registrazione di un incasso con il documento commerciale](../../../../assets/screenshot/payment-flyout.png)

Se le partite pagate hanno una molenda ancora da certificare, la finestra lo dice: lo scontrino
della consegna la comprende, quindi indica l'importo totale del documento (vedi
[Regole e controlli](#regole-e-controlli)).

Un incasso registrato senza documento mostra "Senza documento fiscale: è aperto un punto di
riconciliazione.". Quando lo scontrino o la fattura sono pronti, premi **Collega documento**
sull'incasso nella scheda **Contabilità**: il punto si chiude da solo. I dettagli sui documenti sono
in [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/).

Nella tabella **Crediti** della scheda **Contabilità**, la colonna **Documenti** elenca i documenti
collegati a ogni partita. Da lì **Collega un documento** collega alla partita un documento già
registrato, e un documento collegato alla partita sbagliata si scollega: vedi
[Collegare un documento a una partita](/manuale/funzioni/vendite/documenti-fiscali/#collegare-un-documento-a-una-partita)
e [Scollegare un documento da una partita](/manuale/funzioni/vendite/documenti-fiscali/#scollegare-un-documento-da-una-partita).
Il pulsante **Riepiloghi inviati** di ogni credito mostra i riepiloghi di pagamento mandati per
quella partita: vedi [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/#vedere-i-riepiloghi-inviati-di-una-partita).

### Imputare un acconto

Un acconto è un incasso, o la sua parte, non ancora legato a una partita o a una vendita di olio
sfuso: per esempio quello versato alla consegna delle olive. Sull'incasso compare il distintivo
"acconto …" con l'importo. Quando la partita ha il suo credito:

1. Apri la scheda **Contabilità** del cliente.
2. Sull'incasso con l'acconto premi **Imputa acconto**. Si apre **Imputa l'acconto di …**.
3. In **Partita** controlla la partita proposta: è quella con la scadenza più vecchia. Per
   imputare a un'altra partita scegline un'altra dall'elenco, che riporta per ognuna campagna,
   residuo e scadenza.
4. In **Importo da imputare** il programma propone il minore tra quanto resta dell'incasso e il
   residuo della partita. Lascialo, oppure scrivi un importo più basso.
5. Premi **Imputa acconto**. Compare "Acconto imputato".

Se il cliente ha anche vendite di olio sfuso ancora da incassare, il campo del passo 3 si chiama
**Partita o vendita di sfuso** e l'elenco ha due gruppi, **Partite** e **Vendite di sfuso**. Ogni
vendita riporta numero, giorno della consegna e residuo. Scegli la vendita per imputarle l'acconto:
l'importo proposto è il minore tra quanto resta dell'incasso e il residuo della vendita (vedi
[Incassare una vendita](/manuale/funzioni/conto-proprio/olio-sfuso/#incassare-una-vendita)).

Se resta una parte dell'acconto, l'incasso tiene il distintivo "acconto …" con il resto: ripeti i
passi per un'altra partita o vendita. **Imputa acconto** compare su ogni incasso con una parte non
imputata; se il cliente non ha né partite aperte né vendite di sfuso da incassare, la finestra dice
«Nessuna partita aperta e nessuna vendita di sfuso da incassare.» e non si può confermare.

Alla consegna dell'olio il programma imputa da solo al credito della consegna gli acconti del
cliente non ancora imputati, dal più vecchio, fino al residuo. Un acconto in contanti si imputa
solo se i contanti imputati alla partita restano sotto il limite del contante; altrimenti resta
acconto. Al ritiro senza consegna no: il credito provvisorio resta aperto per intero e l'acconto si
imputa alla consegna, così un ritiro segnato per errore si può ancora annullare.

Un acconto che resta non imputato, per esempio un incasso lasciato come acconto dopo la consegna,
lo imputi tu con i passi qui sopra. Finché non lo imputi il credito resta aperto per intero e può
risultare scaduto. I riepiloghi di pagamento contano invece il totale al netto degli acconti, e non
partono se gli acconti coprono tutto il debito (vedi
[Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/#gli-esiti)).

### Togliere un'imputazione

Se un incasso è imputato alla partita sbagliata, togli l'imputazione: l'importo torna all'incasso
come acconto.

1. Apri la scheda **Contabilità** del cliente.
2. Nella tabella **Incassi**, colonna **Imputazioni**, trova la partita e premi **Togli
   l'imputazione** accanto al suo importo.
3. Il programma chiede "Togliere … dalla partita …?". Conferma con **Togli l'imputazione**. Compare
   "Imputazione tolta".

Il credito della partita torna aperto per l'importo tolto e l'incasso mostra il distintivo
"acconto …". Per imputarlo alla partita giusta premi **Imputa acconto** e scegli la partita (vedi
[Imputare un acconto](#imputare-un-acconto)): l'incasso non va stornato.

L'imputazione di un incasso stornato non si toglie. Serve la rete.

## Stornare un incasso

Solo gli amministratori. Un incasso non si cancella e non si modifica: si storna e, se serve, se ne
registra uno nuovo.

1. Apri la scheda **Contabilità** del cliente e premi **Storna** sull'incasso.
2. In **Tipo di storno** scegli:
   - **Errore di inserimento**: l'incasso non c'è mai stato o è stato scritto male;
   - **Annullamento fiscale**: l'operazione è stata annullata anche fiscalmente. Scrivi **Numero del
     documento rettificativo** e **Data del documento rettificativo**: l'annullo o il reso del
     registratore telematico, oppure la nota di variazione (DPR 633/72 art. 26). La data non può
     precedere l'incasso.
3. Scrivi il **Motivo**, almeno 3 caratteri, e conferma con **Storna**.

Le imputazioni dell'incasso vengono rilasciate e i suoi crediti tornano aperti. L'incasso resta
nell'elenco con il distintivo **stornato** e il tipo di storno.

## Concordare una scadenza

Solo gli amministratori, per una dilazione accordata al cliente.

1. Apri la scheda **Contabilità** del cliente e premi **Concorda scadenza** sul credito.
2. Scrivi la nuova data in **Scadenza** e la **Nota dell'accordo** (almeno 3 caratteri), poi premi
   **Concorda scadenza**. Compare "Scadenza concordata". Senza la data la finestra dice
   «Indica la nuova scadenza.».

Una scadenza concordata non si ricalcola più da sola. Se era scaduta, il credito torna non scaduto
fino alla nuova data.

## Termini di pagamento e regime IVA del cliente

Nella scheda **Contabilità** del cliente (non nella riga espansa di **Crediti aperti**) c'è il
riquadro **Termini di pagamento e regime IVA**:

1. In **Giorni di pagamento** scrivi i giorni concessi a questo cliente, da 0 a 365. Vuoto: valgono
   le regole generali.
2. Per un'impresa con più di 60 giorni scrivi il **Riferimento all'accordo scritto**.
3. Scegli il **Regime IVA**: **Non indicato**, **Privato**, **Regime ordinario**, **Produttore
   agricolo esonerato**, **Regime forfettario** o **Produttore agricolo in regime speciale**. È solo
   un'informazione: il programma non calcola l'IVA da qui, ma la usa per gli avvisi (per esempio
   l'autofattura della molenda) e per rifiutare la vendita di olio sfuso a un **Privato** (vedi
   [Olio sfuso](/manuale/funzioni/conto-proprio/olio-sfuso/#regole-e-controlli)).
4. Premi **Salva i termini**.

## Ritiro con saldo aperto

Quando una partita passa a **Ritirato** e il cliente ha ancora qualcosa da pagare (al netto degli
acconti):

- l'ufficio vede **Ritiro della partita … con saldo aperto**, con **Da incassare**, l'importo di
  questa partita (una stima dagli addebiti, se il credito non c'è ancora), le **Altre partite del
  cliente** e gli **Acconti già versati, da imputare**. Premi **Ritira comunque** per proseguire, poi
  registra l'incasso quando avviene;
- il tablet vede "Partita …: saldo da regolare in ufficio.", senza importi.

Per decisione del titolare il saldo aperto è solo un avviso e non blocca il ritiro. Un
amministratore può scegliere **Blocca il tablet** nella regola **Ritiro con saldo aperto**: allora
il tablet non segna più ritirata una partita con saldo aperto e il cliente passa dall'ufficio.

## Regole e controlli

**Limite al contante.** È vietato incassare in contanti, tra soggetti diversi, una somma
complessivamente pari o superiore a 5.000 €: al massimo 4.999,99 €. Il divieto vale anche per più
pagamenti inferiori alla soglia che appaiono frazionati ad arte. Vale per ogni operazione, per
privati, imprese e soci (D.Lgs. 231/2007 art. 49 c. 1 e c. 3-bis). Il programma:

- rifiuta un incasso in contanti pari o superiore al limite: "Contanti non ammessi da … in su: usa
  il POS o il bonifico.";
- rifiuta l'incasso se i contanti imputati alla stessa partita arriverebbero al limite;
- se i contanti dello stesso cliente su altre partite, nelle vendite di sottoprodotti e al banco,
  nei 7 giorni prima o dopo la data dell'incasso, arrivano al limite, chiede una conferma con una
  nota. In **Conferma richiesta** compare il periodo contato: "Contanti dello stesso cliente dal …
  al …: …, la soglia è …. Un pagamento frazionato ad arte resta vietato.". Scrivi la nota e premi
  **Confermo e salvo** solo dopo aver verificato che non si tratta di un pagamento frazionato. La
  finestra di 7 giorni è la regola **Finestra dei contanti frazionati (giorni)**.

Il limite è una [soglia normativa](/manuale/amministrazione/soglie-normative/) (`CASH_LIMIT`):
vale quella in vigore alla data dell'incasso. Se manca, il programma rifiuta gli incassi in contanti
con "Soglia normativa mancante: avvisa l'amministratore.". Le sanzioni non sono indicate perché non
verificate.

:::danger
Un incasso in contanti oltre il limite è vietato anche se diviso in più incassi o su più partite.
La conferma del frazionamento sospetto resta nel registro delle attività con la nota.
:::

**Carte e POS.** Chi presta servizi deve accettare almeno una carta di debito e una di credito (DL
179/2012 art. 15 c. 4 e 4-bis): il metodo **POS** è sempre disponibile.

**Documento fiscale di ogni incasso.** La molitura è una prestazione di servizi che si considera
effettuata al pagamento, anche per un acconto: ogni incasso va documentato (DPR 633/72 art. 6 c.
3-4; dal 1/1/2027 TU IVA, D.Lgs. 10/2026, art. 24). La fattura va emessa entro 12 giorni, oppure
come fattura differita entro il 15 del mese successivo per i servizi resi nello stesso mese allo
stesso cliente (DPR 633/72 art. 21 c. 4). Per questo, con la regola **Documento fiscale
dell'incasso** su **Obbligatorio** (il valore predefinito), un incasso senza documento e senza motivo è
rifiutato. Con **Avviso** l'incasso si salva lo stesso. In entrambi i casi un incasso senza
documento apre il punto "Incasso senza documento" in
[Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/): non è mai una categoria
normale, è un punto da risolvere. Un incasso POS senza documento ha gravità alta, perché dal 2026 il
POS è collegato al registratore telematico (D.Lgs. 127/2015 art. 2 c. 3, come modificato dalla
L. 207/2024 art. 1 c. 77).

**Niente incassi in olio.** Il pagamento in olio si registra con la
[molenda alla consegna](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/), che muove l'olio
nelle botti e nel registro SIAN. Come incasso è rifiutato.

**Importi IVA inclusa.** Quello che un credito deve, un incasso paga e un documento certifica è
sempre l'importo con l'IVA, anche quando il [listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
è IVA esclusa.

**Molenda da certificare.** L'importo da certificare di una partita è il totale della consegna:
contanti più il valore della molenda. Il documento di un incasso copre anche il valore della molenda
quando il suo importo lo consente.

**Scadenze.** La scadenza si conta dalla consegna, o dal ritiro senza consegna. Per un'impresa si
conta dalla data della prima fattura collegata al credito, come approssimazione del ricevimento
della fattura. I giorni, nell'ordine:

1. i **Giorni di pagamento** del cliente;
2. per i soci, la regola **Scadenza dei soci**: **A fine campagna** (il 30/6, il valore predefinito), oppure
   dopo N giorni o come gli altri clienti;
3. per le imprese i **Giorni per le imprese** (il valore predefinito è 30);
4. per i privati i **Giorni per i privati** (il valore predefinito è 0: saldo al ritiro).

Tra imprese il termine di legge è di 30 giorni dal ricevimento della fattura; oltre i 60 giorni
servono un patto espresso e una prova scritta, e gli interessi di mora decorrono dal giorno dopo la
scadenza senza bisogno di sollecito (D.Lgs. 231/2002 art. 4 c. 1-3). Il programma rifiuta più di 60
giorni per un'impresa senza il **Riferimento all'accordo scritto**. Gli interessi non si calcolano.
Il termine per i privati è una prassi, non una norma: il saldo al ritiro dell'olio.

**Rifiuti delle imputazioni.** Un'imputazione non supera mai il residuo del credito né l'importo
dell'incasso. Se gli addebiti di una partita scendono sotto quanto già imputato, l'eccedenza torna
all'incasso come acconto.

**Le regole dei crediti.** Le sceglie un amministratore in
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), sezione **Crediti e
incassi**:

| Regola | Predefinito | Cosa decide |
|---|---|---|
| **Giorni per le imprese** | 30 | la scadenza dei clienti con partita IVA |
| **Giorni per i privati** | 0 | la scadenza dei privati (0: al ritiro) |
| **Scadenza dei soci** e **Giorni per i soci** | **A fine campagna** | la scadenza dei soci |
| **Ritiro con saldo aperto** | **Solo avviso** | se il tablet può ritirare una partita con saldo aperto |
| **Finestra dei contanti frazionati (giorni)** | 7 | i giorni del controllo sui contanti frazionati |
| **Documento fiscale dell'incasso** | **Obbligatorio** | se un incasso senza documento né motivo si salva |
| **Prezzi del listino** | **IVA inclusa** | come si leggono i prezzi del [listino](/manuale/funzioni/clienti-e-pagamenti/listino/) |

Le altre regole della sezione riguardano la
[riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/#regole-e-controlli).

## Problemi frequenti

**"Indica il documento fiscale dell'incasso, oppure il motivo per cui è ancora da emettere."** La
regola chiede il documento. Scegli il tipo e compila numero e data, oppure **Documento da emettere**
con il motivo.

**"Esiste già un documento con lo stesso tipo, matricola, numero e data."** Il documento è già
registrato: scegli **Collega documento esistente**.

**"Il pagamento in olio si registra con la molenda alla consegna."** Usa la consegna della partita,
non l'incasso.

**"Oltre 60 giorni tra imprese serve il riferimento all'accordo scritto."** Scrivi il riferimento
all'accordo nei termini del cliente, oppure riduci i giorni.

**Un incasso è sbagliato.** Chiedi a un amministratore di stornarlo con **Errore di inserimento** e
registra quello giusto.

**Un incasso è imputato alla partita sbagliata.** L'incasso è giusto, l'imputazione no. Toglila con
**Togli l'imputazione** (vedi [Togliere un'imputazione](#togliere-unimputazione)), poi premi
**Imputa acconto** e scegli la partita giusta.

**Il credito di una partita ritirata è "provvisorio".** La partita è stata ritirata senza
consegna. Registra la consegna dalla coda: il credito diventa definitivo.

**Un credito risulta aperto, o scaduto, anche se il cliente aveva versato un acconto.** L'acconto non
è stato imputato. Il programma lo imputa in automatico soltanto alla consegna, e mai un acconto in
contanti che porterebbe i contanti della partita al limite. Apri la scheda **Contabilità** del cliente, premi
**Imputa acconto** e scegli quella partita (vedi [Imputare un acconto](#imputare-un-acconto)).

**"Al massimo …: quanto resta dell'incasso e del residuo della partita."** L'importo supera la
parte non imputata dell'incasso o il residuo della partita scelta. Scrivi un importo più basso. Per
una vendita di sfuso il messaggio dice "Al massimo …: quanto resta dell'incasso e del residuo della
vendita."

**"Impossibile leggere le vendite di sfuso del cliente: si imputa solo alle partite."** Il
programma non è riuscito a leggere le vendite di sfuso del cliente: l'elenco propone solo le
partite. Chiudi la finestra e riapri **Imputa acconto**.

## Vedi anche

- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
- [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)
- [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
- [Soglie normative](/manuale/amministrazione/soglie-normative/)

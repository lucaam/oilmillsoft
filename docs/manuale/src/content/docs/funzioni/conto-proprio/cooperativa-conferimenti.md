---
title: Conferimenti, impegni e prevalenza
description: Le olive conferite dai soci nella campagna, gli impegni di conferimento e la prevalenza mutualistica dell'esercizio.
sidebar:
  order: 12
---
<!-- uc: UC-COO-02, UC-COO-04 -->


Il [conferimento](/manuale/riferimento/glossario/) è la consegna con cui le olive del socio diventano della cooperativa. La scheda **Conferimenti** elenca quelli della campagna scelta; per gli amministratori mostra anche gli impegni di conferimento dei soci e la prevalenza mutualistica dell'esercizio sociale.

Dal menu, in **Amministrazione**, apri **Soci**, poi la scheda **Conferimenti**, e scegli la **Campagna**. Le funzioni della cooperativa devono essere accese: vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

<!-- screenshot: cooperative-conferimenti | /cooperative?tab=contributions | admin | I conferimenti della campagna con la prevalenza e gli impegni dei soci -->

![I conferimenti della campagna con la prevalenza e gli impegni dei soci](../../../../assets/screenshot/cooperative-conferimenti.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Vedere i conferimenti della campagna | sì | sì | sì |
| Registrare un conferimento da una pesata convalidata | sì | sì | sì |
| Vedere il valore liquidato di ogni conferimento (**Liquidato**) | sì | sì | no |
| Vedere la prevalenza mutualistica | sì | sì | no |
| Vedere, registrare e modificare gli impegni di conferimento | sì | sì | no |
| Revocare l'approvazione di un conferimento senza pagamenti (in **Acquisti**) | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina.

## Come nasce un conferimento

Nella maggior parte dei casi non serve fare nulla in questa scheda: il conferimento nasce dalla pesata.

1. Registra la [pesata](/manuale/funzioni/conferimento/pesate/) del socio come quella di ogni cliente.
2. Prima della convalida controlla la sezione **Conto della consegna** della pesata: deve dire "Socio n. …: alla convalida sarà un conferimento (A1).". Se dice servizio o acquisto, in **Consegna del socio** scegli **Conferimento** (vedi [Scegliere conferimento o servizio per una pesata](/manuale/funzioni/conto-proprio/cooperativa/#scegliere-conferimento-o-servizio-per-una-pesata)).
3. Convalida la pesata. Le olive diventano del frantoio (conto proprio) e nasce l'assunzione di tipo **Conferimento del socio**, con la sua riga A1 nel [registro SIAN](/manuale/funzioni/sian/registro/) intestata al socio.
4. Metti la pesata in una partita del frantoio e molila come le altre olive proprie: alla molitura il registro riceve il B3. Partite proprie e molitura sono descritte in [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

Il conferimento compare nella scheda **Conferimenti** con **Consegna**, **Socio**, **Olive** in kg, **Ricevuta** e **Partita** (**Da molire** finché non è in una partita).

## Registrare un conferimento da una pesata convalidata

Serve quando la pesata di un socio attivo è stata convalidata in conto proprio ma come acquisto, per esempio perché la consegna predefinita era il servizio.

1. Nella scheda **Conferimenti**, in **Pesata conto proprio**, scrivi il numero della pesata (quello di "Pesata n. …").
2. Premi **Registra il conferimento**. Compare "Conferimento di … registrato."

Il programma trasforma l'acquisto in conferimento solo se non è ancora valorizzato, pagato, fatturato o collegato a un documento del fornitore. Altrimenti risponde **L'acquisto è già valorizzato, pagato o fatturato.**: stornalo in [Acquisti](/manuale/funzioni/conto-proprio/acquisti/) e registra di nuovo il conferimento.

## Confermare gli avvisi di un conferimento

La colonna **Avvisi** mostra le conferme ancora da dare, per esempio **Fascicolo aziendale del socio da verificare.** o "Il socio n. … è sovventore: il conferimento è da verificare."

Gli avvisi si confermano con un motivo sull'assunzione, in **Acquisti**, scheda **Assunzioni** (**Conferma gli avvisi**): vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

## Stornare un conferimento

Un conferimento si storna come assunzione, in **Acquisti**, scheda **Assunzioni**: la sua riga A1 si annulla. Valgono i blocchi di ogni assunzione: non si storna se la pesata è in una partita in coda (toglila prima dalla partita), se le olive sono già state molite, se ha pagamenti o se è in una fattura. Per un conferimento il programma lo rifiuta anche in due casi:

- il conferimento è in un piano di liquidazione approvato: "Il conferimento è in un piano di liquidazione approvato: non si storna più.";
- il socio ha acconti non stornati nella campagna, pagati o no: "Il socio ha acconti nella campagna: chiedi a un amministratore di stornarli (Soci › Liquidazioni).". Gli amministratori leggono "Il socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto pagato prima i suoi pagamenti.".

Nel secondo caso un amministratore storna prima gli acconti del socio in [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/#stornare-un-acconto): di un acconto pagato storna prima i pagamenti (vedi [Stornare un pagamento](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/#stornare-un-pagamento)). Poi storni il conferimento.

Un conferimento con il prezzo **Approvata**, approvato con una versione precedente del programma, non ha **Storna**. Un amministratore lo apre in **Acquisti**, scheda **Assunzioni**, e preme **Revoca l'approvazione**: si può finché il conferimento non ha pagamenti e non è in un documento. La finestra dice "Il conferimento torna da valorizzare, senza la valorizzazione: lo prende il piano di liquidazione. Non si revoca un conferimento pagato o in un documento." L'amministratore scrive il motivo, da 10 a 200 caratteri, e preme di nuovo **Revoca l'approvazione**. Il conferimento torna **Da valorizzare** senza la sua valorizzazione, come ogni conferimento: lo prende il piano di liquidazione, oppure lo storni (vedi [Revocare l'approvazione](/manuale/funzioni/conto-proprio/acquisti-di-olive/#revocare-lapprovazione)).

Anche l'invalidazione della pesata storna il conferimento, con gli stessi blocchi e gli stessi messaggi, secondo il ruolo. Controlla in [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/) se il piano della campagna è approvato o se il socio ha acconti.

:::caution
Oggi un conferimento entrato in un piano approvato non si corregge più: non si storna e nessuna rettifica lo esclude. Controlla kg e socio prima di approvare il piano.
:::

## Impegni di conferimento

Un impegno dice, per un socio e una campagna, quanto il socio prevede di conferire e come consegna. Se ne registra uno per socio e campagna.

1. Nel riquadro **Impegni di conferimento** premi **Nuovo impegno**.
2. Scegli il **Socio** tra quelli attivi.
3. Se vuoi, indica gli **Ettari** e i **Kg attesi**.
4. Scegli l'**Obbligo** dello statuto: **Tutta la produzione** oppure **Una quota**.
5. Scegli la **Consegna**: **Come le regole** (vale la regola **Consegna predefinita del socio**), **Conferimento** o **Servizio**.
6. Premi **Salva**.

L'elenco mostra per ogni impegno **Kg conferiti** e, se mancano kg rispetto ai **Kg attesi**, l'avviso "Mancano … kg rispetto all'impegno."

La **Consegna** dell'impegno decide cosa diventano le pesate del socio nella campagna, quando sulla pesata non c'è una scelta (**Consegna del socio**, oppure **Conto terzi** salvato): è il modo di far molire in servizio un socio per tutta la campagna quando la consegna predefinita è il conferimento, o il contrario.

Un secondo impegno per lo stesso socio e la stessa campagna è rifiutato con "Il socio ha già un impegno per la campagna.": modifica quello che c'è.

### Modificare un impegno

1. Nel riquadro **Impegni di conferimento**, nella riga del socio, premi **Modifica** (la matita). Si apre **Impegno del socio n. …**.
2. Cambia **Ettari**, **Kg attesi**, **Obbligo** o **Consegna**. Il socio e la campagna non cambiano.
3. Premi **Salva**. Il pulsante resta spento finché non cambi almeno un campo.

Il programma salva solo i campi che hai cambiato. La finestra si chiude e la riga mostra i nuovi valori.

La nuova **Consegna** vale per le pesate del socio senza una scelta propria, convalidate da quel momento: le pesate già convalidate restano conferimenti o servizi come prima.

## Leggere la prevalenza mutualistica

Il riquadro **Prevalenza mutualistica** riguarda l'esercizio sociale che contiene l'inizio della campagna scelta ("Esercizio dal … al …"), secondo la regola **Mese di inizio dell'esercizio sociale**.

| Dato | Come si calcola |
|---|---|
| **Per quantità** | kg conferiti dai soci / (kg conferiti + kg di olive acquistate da terzi + kg di produzione propria) |
| **Per valore** | valore dei conferimenti nei piani approvati / (quel valore + valore degli acquisti di olive e di olio sfuso) |
| **Conferiti dai soci**, **Acquistati da terzi**, **Produzione propria** | i kg di olive dell'esercizio per tipo di assunzione |
| **Servizi ai soci** | imponibile delle partite conto terzi dei soci con addebiti chiusi / imponibile di tutte le partite conto terzi |
| **Media ponderata** | (valore dei conferimenti + servizi ai soci) / (valore acquisito + tutti i servizi), quando ci sono sia beni sia servizi |

Sotto la **Soglia di prevalenza** compare "Prevalenza al … %, sotto la soglia del … % (solo informativa)." Il confronto si fa:

- sulla media ponderata, quando c'è;
- altrimenti sui beni, solo se sia la quantità sia il valore sono sotto la soglia;
- altrimenti sui soli servizi.

Il valore dei conferimenti c'è solo dopo l'approvazione del piano di liquidazione: prima, la prevalenza per valore resta vuota.

## Regole e controlli

- **Chi conferisce.** Conferisce solo un socio del libro attivo alla data della consegna. Per un non socio il programma risponde **Non è un socio: la consegna si registra come acquisto.**; per un socio uscito **Il socio non è attivo alla data.** (specifica WH-C, §2.2 punto 1).
- **Registro SIAN.** Ogni conferimento è un A1 con il socio come controparte, poi il B3 della partita propria (guida rapida SIAN al registro olio v6, p. 63). Il servizio resta T0A/T0B.
- **Fascicolo aziendale.** Per il conferimento il fascicolo del socio serve sempre: chi conferisce non produce olio per il proprio autoconsumo, quindi non vale l'esenzione dei 350 kg (L. 9/2013 art. 16). Senza fascicolo valido nella campagna il conferimento chiede una conferma con motivo; non blocca.
- **Prevalenza.** La prevalenza delle cooperative agricole è negli artt. 2512-2513 del codice civile (prodotti conferiti dai soci oltre il 50 % per quantità o valore), che la specifica non ha riletto: il calcolo è solo informativo e non blocca nulla. Se e come contare produzione propria, servizi ed esercizio è una domanda al commercialista.
- **Il conferimento si paga con la liquidazione.** Il piano di liquidazione conta tutti i conferimenti della campagna. In **Acquisti**, scheda **Assunzioni**, un conferimento non si valorizza e non si approva: il dettaglio dice "Il conferimento del socio si valorizza e si paga con la liquidazione della Cooperativa." e offre solo la conferma degli avvisi e **Storna**; su un conferimento approvato con una versione precedente del programma, al posto di **Storna**, gli amministratori vedono **Revoca l'approvazione** (vedi [Stornare un conferimento](#stornare-un-conferimento)). Il conferimento non diventa mai una scadenza del fornitore e non si paga dalla scheda **Pagamenti** di **Acquisti**. Così il socio non viene pagato due volte.
- **Impegni e termini.** Lo scostamento dall'impegno è solo un avviso. Il D.Lgs. 198/2021 (art. 4 lett. g) esclude dal divieto di rifiutare la conferma scritta i prodotti consegnati dal socio alla propria cooperativa, se lo statuto ha effetti analoghi; per i termini di pagamento non prevede eccezioni per le cooperative (vedi [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/)).

## Problemi frequenti

**"La pesata è conto terzi: un servizio, non un conferimento."** La pesata è stata convalidata come servizio conto terzi. Il programma non la trasforma in conferimento.

**"La pesata non è validata."** Convalida prima la pesata; di solito il conferimento nasce da solo alla convalida.

**La prevalenza per valore è vuota.** Il piano di liquidazione della campagna non è ancora approvato.

**La pesata di un socio sta per diventare un servizio, ma doveva essere un conferimento.** Sulla pesata è stato scelto **Servizio** o salvato **Conto terzi**, oppure l'impegno del socio o la regola **Consegna predefinita del socio** dice **Servizio**. Prima della convalida, nella sezione **Conto della consegna**, in **Consegna del socio** scegli **Conferimento**. Se il socio conferisce per tutta la campagna, un amministratore registra o modifica il suo impegno con la **Consegna** su **Conferimento** (vedi [Modificare un impegno](#modificare-un-impegno)). Per una pesata già convalidata chiedi all'amministratore.

## Vedi anche

- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/): conferimento o servizio, regole
- [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/)
- [Acquisti](/manuale/funzioni/conto-proprio/acquisti/): assunzioni, partite proprie, molitura con B3
- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)

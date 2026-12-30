---
title: Controlli del registro
description: Cosa verifica il programma su ogni riga SIAN prima della conferma e dell'invio, blocchi e avvisi, con le fonti.
sidebar:
  order: 2
---
<!-- uc: UC-SIA-06 -->


Prima di confermare una riga del [registro SIAN](/manuale/funzioni/sian/registro/) il programma
esegue una serie di controlli. Li vedi in tre momenti:

- quando premi **Verifica** nella scheda **Da rivedere** o nella riga;
- quando premi **Conferma**: i controlli girano di nuovo sulle righe selezionate, insieme;
- quando generi il file: alcuni controlli si ripetono all'esportazione.

Ogni controllo è un **Blocco** o un **Avviso**:

- un **Blocco** esclude la riga dalla conferma o dal file finché non la correggi;
- un **Avviso** si accetta con una spunta nella conferma. L'accettazione resta nello storico
  della riga con il tuo nome: il
  [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione) non la cancella
  mai in automatico.

<!-- screenshot: sian-controlli-riga | /sian_registry?tab=drafts&ticket_id=8 | admin | I controlli di una bozza con un blocco e alcuni avvisi -->

![I controlli di una bozza con un blocco e alcuni avvisi](../../../../assets/screenshot/sian-controlli-riga.png)

## Chi può fare cosa

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Eseguire i controlli (**Verifica**) | Sì | Sì | Sì |
| Accettare gli avvisi alla conferma | Sì | Sì | Secondo la regola **Chi conferma** |
| Cambiare la gravità dei controlli configurabili | Sì | Sì | No |

## Leggere i controlli di una riga

1. Apri la riga del registro. La sezione **Controlli** elenca i controlli dell'ultima verifica. Se
   compare "Controlli non ancora eseguiti: premi «Verifica».", premi **Verifica**.
2. Leggi i controlli non superati, in testa: ognuno ha la gravità (**Blocco** o **Avviso**), il nome,
   il messaggio del programma e i dettagli, per esempio i kg mancanti o i giorni di ritardo.
3. Per sapere cosa verifica un controllo, passa con il mouse sopra l'icona **Cosa verifica il
   controllo** accanto al nome: la spiegazione compare in un riquadro.
4. Se il controllo ha il pulsante che lo risolve, premilo: **Imposta il codice soggetto**, **Usa il
   codice ...**, **Apri le botti** oppure **Apri la coda**.

Sotto, **Controlli superati: N** elenca i controlli passati. La stessa icona compare accanto a ogni
avviso da accettare nella finestra di conferma. La spiegazione nell'icona è breve e senza le fonti:
le fonti di ogni controllo sono nelle tabelle di questa pagina.

## Controlli fissi

Sono controlli di integrità: non si configurano.

| Controllo | Gravità | Cosa verifica |
|---|---|---|
| **Codice dell'operazione valido** | Blocco | Il codice esiste ed è valido alla data dell'operazione. Una riga senza codice ha bisogno che tu lo scelga. Per l'olio DOP/IGP alcuni codici non si usano (T16, M2, TL1, TL2, SS e altri: guida SIAN v6 §11.2) |
| **Campagna della data** | Blocco | La campagna SIAN (1/7-30/6) è quella della data dell'operazione |
| **Data non futura** | Blocco | La data dell'operazione non è successiva a oggi: un'operazione si registra dal giorno in cui avviene. La S0 settimanale del banco ha la data della domenica della sua settimana |
| **Unità coerenti** | Blocco | Lo sfuso va in kg senza litri, il T9 in litri, il TL in entrambi; il T0A non ha botte. S1-S5, S7, S8, S10, C0-C3 e C5 vanno in kg con la botte oppure in litri con il lotto (guida SIAN v6 p. 61). La sansa va in kg con un codice G o TG |
| **Quantità maggiori di zero** | Blocco | Kg o litri maggiori di zero. Un annullamento porta le quantità della riga originale |
| **Lotto e DDT collegati** | Blocco | Il TL ha il suo lotto; il T9 ha il lotto e un DDT emesso |
| **Sorgente invariata** | Blocco, all'esportazione | Il contenuto confermato coincide con il fatto di oggi. Se il fatto è cambiato, la riga va confermata di nuovo |
| **Riga originale acquisita** | Blocco, all'esportazione | Una rettifica o un annullamento si esporta solo quando la riga che corregge è acquisita dal SIAN con il suo numero: importa prima l'esito della riga originale |
| **Da rivedere dopo una modifica** | Avviso | La riga è cambiata dopo una conferma: rivedila e accetta l'avviso per confermarla |

## Controlli configurabili

La gravità predefinita è nella tabella. Gli amministratori la cambiano in **Blocco** o **Avviso**
nelle [Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Registro
SIAN**, sezione **Controlli**.

| Controllo | Predefinito | Cosa verifica |
|---|---|---|
| **Giacenza del registro non negativa** | Blocco | La giacenza del registro per botte, proprietario e categoria non scende sotto zero, applicando le righe in ordine di data. Vale anche per la sansa, giorno per giorno |
| **Giacenza di olive non negativa** | Blocco | Le olive del frantoio nel registro non scendono sotto zero: un B3, B0, A9-A13 o A15 si conferma dopo, o insieme, ai carichi di olive (A1, A2, A3, AP) |
| **Categoria coerente** | Blocco | Ogni riga ha una categoria; uno scarico ha la categoria della giacenza che scarica; un cambio di categoria richiede il suo codice (T10/T11 per l'olio dei clienti, O0/O1 per quello del frantoio) o un travaso; una classificazione (T10, O0) parte dall'olio in attesa di classificazione |
| **Origine indicata** | Blocco | L'origine (macro-area SIAN) c'è per l'extravergine, il vergine e l'olio in attesa di classificazione, mai per il lampante. Per un DOP/IGP l'origine è 12, 13 o 14 con la denominazione; le macro-aree 2, 4, 6, 8 e da 10 a 14 vogliono l'origine specifica. Vale anche a fine travaso o cambio (guida SIAN v6 §7.6, p. 55) |
| **Quadratura TL/T9** | Blocco | I litri restituiti con i T9 di un lotto non superano i litri confezionati del suo TL |
| **CUAA del soggetto** | Blocco | Il cliente conto terzi ha un CUAA effettivo (CUAA, codice fiscale o partita IVA). Una G3 o G4 della sansa ha il codice soggetto SIAN della ditta. Le controparti del conto proprio (A1-A3, C0-C2, S1-S3, S5) hanno il codice soggetto |
| **Codice SIAN della botte** | Blocco | La botte, e quella di destinazione, ha il codice SIAN dove il codice dell'operazione la richiede |
| **Correzioni dell'olio della partita** | Blocco | Sulla partita non c'è una correzione dell'olio in attesa della seconda conferma. Si ripete all'esportazione. Se non è superato, il controllo dice "Si conferma o si annulla dalla partita nella coda." e ha **Apri la coda** |
| **Documento giustificativo** | Secondo il codice | Il documento con il numero, oppure **Vedasi note** con le note. Blocco per il T9 e il C9; avviso per T6, C4, T0A, T0B, per le uscite di sansa con documento di trasporto e per gli acquisti e le vendite del conto proprio. Il T6 della molenda vuole nelle note il riferimento alla fattura d'acquisto (guida SIAN v6 p. 82) |
| **Campi DOP/IGP** | Avviso | Una partita DOP/IGP ha i suoi campi: data e ora della raccolta e della molitura, annata; per il confezionato capacità e serie dei contrassegni; il certificato una volta certificata (guida SIAN v6 §11.2). Quali siano obbligatori dipende dal disciplinare: per questo è un avviso |
| **Bozze più vecchie non inviate** | Avviso | Ci sono bozze più vecchie non inviate per la stessa botte e lo stesso proprietario: il registro va tenuto in ordine cronologico (DM 23/12/2013 art. 5 c. 4) |
| **Ordine cronologico** | Avviso | Ci sono righe già inviate più recenti per la stessa botte e lo stesso proprietario |
| **Termine di registrazione** | Avviso | Il termine è scaduto: la registrazione è tardiva. Si conferma con un motivo |
| **Densità nell'intervallo** | Avviso | Per l'olio misurato in litri la densità resta tra 0,9000 e 0,9300 |
| **Codice non verificato** | Avviso | Il codice non è ancora verificato sulla specifica SIAN in vigore: accettalo solo se sei sicuro della mappatura |
| **Fascicolo aziendale** | Avviso | Il produttore di una T0A o T0B non ha il fascicolo aziendale per la campagna |
| **Codice dello stabilimento** | Avviso | Il codice dello stabilimento è nelle regole SIAN. Con un tracciato ufficiale diventa sempre un blocco |

## Regole e controlli

- **Il fascicolo è un avviso, non un blocco.** Non registrare sarebbe un'omessa registrazione,
  quindi la riga resta dovuta. La L. 9/2013 art. 16 c. 3 sanziona però il frantoio che annota
  olive od olio di un produttore senza fascicolo: verifica il fascicolo prima di inviare. Vedi
  [Autoconsumo](/manuale/funzioni/sian/autoconsumo/).
- **La registrazione tardiva.** Per accettare l'avviso **Termine di registrazione** scegli il
  **Motivo della registrazione tardiva**: **Malfunzionamento del SIAN attestato da AGEA** oppure
  **Altro motivo**, con una **Spiegazione** da 10 a 300 caratteri. Un malfunzionamento attestato
  da AGEA esclude la responsabilità (guida SIAN v6 §7.1). Motivo e spiegazione restano nel
  [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione), che non li
  cancella mai in automatico. Il programma registra solo il motivo: conserva a parte
  l'attestazione di AGEA.
- **Le righe si controllano insieme.** Il controllo della giacenza legge le righe già inviate più
  quelle che stai confermando. Un T6 confermato da solo mentre la sua T0B è ancora in bozza è
  bloccato: il SIAN lo scarterebbe. Confermali insieme.
- **Codici tutti da verificare.** Finché l'ICQRF non conferma la mappatura, tutti i codici sono
  **Da verificare** e ogni conferma porta l'avviso **Codice non verificato**. Il Superuser segna un
  codice come verificato nella scheda **Codici** (vedi [Codici e anagrafiche](/manuale/funzioni/sian/codici/)).
- **Nessun controllo sulla cassa.** Nessun controllo legge incassi, documenti fiscali o punti di
  riconciliazione fiscale.

## Problemi frequenti

**Blocco "CUAA del soggetto": "Il cliente non ha CUAA, codice fiscale o partita IVA".** Completa i
dati fiscali nella scheda del cliente (vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)),
poi premi di nuovo **Verifica**.

**Blocco "Codice SIAN della botte": "La botte non ha il codice SIAN".** Premi **Apri le botti** e
indica il codice SIAN della botte (vedi [Botti](/manuale/funzioni/molitura/botti/)).

**Blocco "Codice dell'operazione valido": "Scegli il codice dell'operazione".** La riga ha il badge
**Codice da scegliere**. Scegli il **Codice dell'operazione** nei campi modificabili, oppure premi
**Usa il codice ...** per il codice suggerito, e salva con il motivo.

**Blocco "Correzioni dell'olio della partita": "Una correzione dell'olio della partita è in attesa
di approvazione."** Sulla partita c'è una correzione dell'olio in attesa della seconda conferma.
Premi **Apri la coda**: sulla card della partita un secondo utente conferma o respinge la
correzione, oppure chi l'ha chiesta la annulla (vedi
[Molitura](/manuale/funzioni/molitura/molitura/#confermare-o-respingere-una-correzione)). Poi premi
di nuovo **Verifica** e conferma la riga, oppure genera di nuovo il file.

**Avviso "Documento giustificativo" sul T6 della molenda: "Nelle note manca il riferimento alla
fattura d'acquisto dell'olio ceduto".** Scrivi nelle **Note** numero e data della fattura
d'acquisto dell'olio della molenda.

## Vedi anche

- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Invio ed esiti](/manuale/funzioni/sian/invio/)
- [Classificazione e certificazione](/manuale/funzioni/sian/classificazione/)
- [Soglie normative](/manuale/amministrazione/soglie-normative/)

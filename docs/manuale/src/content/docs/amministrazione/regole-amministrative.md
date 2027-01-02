---
title: Regole amministrative
description: Le regole del frantoio per sezione (tetti, avvisi, conferme, blocchi, termini) e chi, tra amministratori e ufficio, può fare le operazioni delicate.
sidebar:
  order: 4
---
<!-- uc: UC-CTR-04 -->


La pagina **Regole amministrative** raccoglie le regole che l'ufficio applica: tetti, politiche, ruoli e termini. Per ogni area del programma decidi se una situazione dà un avviso, chiede una conferma con un motivo o blocca l'operazione, e chi può fare le operazioni delicate. La usano gli amministratori: **Superuser** e **Amministratore**.

Dal menu, in **Sistema**, apri **Regole amministrative**. La pagina è `/admin_policies`.

<!-- screenshot: admin-policies-conformita | /admin_policies | admin | La scheda Conformità con le soglie di legge -->

![La scheda Conformità con le soglie di legge](../../../assets/screenshot/admin-policies-conformita.png)

Le regole sono divise in schede, una per area: **Conformità**, **Giacenze**, **Crediti e incassi**, **Notifiche**, **Confezionamento**, **Registro SIAN**, **Sottoprodotti**, **Qualità**, **Spandimento**, **Fatturazione elettronica**, **HACCP**, **Conto proprio**, **Cooperativa**, **Prenotazioni**, **Etichette**, **Banco**. Questa pagina descrive ogni scheda e i suoi valori iniziali; come la regola cambia il lavoro di ogni giorno è spiegato nella pagina della funzione, indicata in ogni sezione.

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Altri ruoli |
|---|---|---|---|---|
| Aprire la pagina **Regole amministrative** | sì | sì | no | no |
| Modificare e salvare una scheda | sì | sì | no | no |
| Aggiungere una versione di una soglia di legge (scheda **Conformità**) | sì | sì | no | no |
| Correggere una versione di una soglia non ancora in vigore | sì | no | no | no |

L'ufficio non apre la pagina, ma il programma legge le regole per lui: per esempio il tablet riceve la destinazione proposta a fine molitura. Le soglie di legge sono descritte in [Soglie normative](/manuale/amministrazione/soglie-normative/).

## Modificare una scheda

1. Apri la scheda dell'area.
2. Cambia i valori. Sotto i campi c'è la spiegazione della regola e, dove serve, la norma.
3. Salva con il pulsante della scheda (**Salva le regole** o **Salva**). Compare "Regole salvate.", oppure l'errore accanto al campo sbagliato.

Ogni scheda mostra chi l'ha modificata per ultimo e quando, per esempio "Ultima modifica ... di ...", oppure solo "Ultima modifica ..." se l'autore non è noto. Finché nessuno l'ha toccata compare "Valori predefiniti, mai modificati".

La nuova regola vale dalla richiesta successiva, per tutti. Ogni salvataggio scrive nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) l'evento **Regole amministrative modificate** con la sezione e i valori prima e dopo. È l'unica storia delle regole, e il Registro attività non la cancella mai in automatico (vedi [Conservazione](/manuale/funzioni/controllo/registro-attivita/#conservazione)).

:::note
Una regola del frantoio può essere più prudente della legge, mai meno. Per esempio il tetto di autoconsumo può abbassare la soglia di legge, non alzarla. I valori di legge sono le [Soglie normative](/manuale/amministrazione/soglie-normative/).
:::

## I ruoli configurabili

Per impostazione predefinita sei operazioni sono degli amministratori. Il titolare può allargarle al personale d'ufficio: è sempre una scelta tra due gruppi, mai un singolo utente.

| Scheda | Campo | Operazioni | Predefinito | Alternativa |
|---|---|---|---|---|
| **Conformità** | **Chi corregge** | Chiedere, approvare e rifiutare una correzione dell'olio misurato | **Amministratori** | **Ufficio** |
| **Giacenze** | **Possono rettificare** | Perdite, giacenze iniziali e storni dei movimenti: botti, lotti di confezionamento, sottoprodotti, sansa, acque di vegetazione, ordinanze ed eventi di spandimento, magazzino del prodotto finito, compresi omaggi e rotture delle confezioni. Fa eccezione la misura delle acque di una molitura: il personale d'ufficio la storna finché la molitura non è in un'operazione SIAN confermata, e solo dopo serve questa regola (vedi [Stornare un movimento delle acque](/manuale/funzioni/sottoprodotti/sansa-e-acque/#stornare-un-movimento-delle-acque)) | **Solo gli amministratori** | **Anche l'ufficio** |
| **Crediti e incassi** | **Chi chiude i punti** | Chiudere i punti aperti della riconciliazione | **Amministratori** | **Ufficio** |
| **Registro SIAN** | **Chi conferma** | Confermare, ritirare la conferma, scartare, rettificare le registrazioni, registrarne una a mano, generare e scaricare il file, registrare caricamento ed esito | **Amministratori** | **Amministratori e ufficio** |
| **Conto proprio** | **Chi storna un pagamento a un fornitore** | Stornare un pagamento a un fornitore | **Amministratori** | **Ufficio e amministratori** |
| **Banco** | **Chi annulla e registra i resi** | Annullare una vendita al banco, registrare un reso, rimettere in vendita, annullare una chiusura giornaliera | **Amministratori** | **Ufficio e amministratori** |

Dopo il salvataggio il server applica subito il nuovo gruppo, a ogni richiesta. Nella tua scheda i pulsanti si aggiornano da soli. Gli altri utenti non ricevono nessun avviso: chi aveva già il programma aperto vede i pulsanti di prima finché non ricarica la pagina del browser o non rientra. Nel frattempo, se prova un'operazione che non gli è più permessa, il server la rifiuta con l'errore dei permessi insufficienti.

## Conformità

Tetto di autoconsumo, avvio della molitura senza fascicolo, resa prudente della previsione e correzione dell'olio. Funzione: [Autoconsumo](/manuale/funzioni/sian/autoconsumo/) e [Molitura](/manuale/funzioni/molitura/molitura/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Tetto del frantoio** | vuoto | Il fascicolo aziendale serve oltre 350 kg di olio per produttore e campagna (L. 9/2013). Il tetto del frantoio può solo abbassare questa soglia. Vuoto = soglia di legge. |
| **Preavviso** | 0,80 | Frazione della soglia da cui avvisare, da 0,50 a 0,99. |
| **Oltre la soglia, all'avvio della molitura** | **Chiedi un motivo, che resta nel Registro attività** | Oppure **Avvisa e lascia partire** o **Blocca**. Vale anche per la molenda di un produttore senza fascicolo. |
| **Modalità** (resa prudente) | **Dallo storico (la resa più alta)** | Oppure **Valore manuale**. La resa prudente serve solo alla previsione e non va mai al SIAN. |
| **Resa manuale** | vuoto | Usata quando manca lo storico, o sempre con la modalità manuale. Il controllo all'avvio della molitura non usa mai una resa più bassa dello storico; se la scrivi più bassa, il salvataggio avvisa «Resa sotto lo storico». |
| **Resa di ripiego** | 20,00 % | Usata quando mancano sia lo storico sia la resa manuale. |
| **Pesate di fine campagna precedente** | 30 giorni | Le pesate validate non ancora in partita degli ultimi giorni della campagna precedente entrano nella previsione. 0: nessuna. |
| **Resa della campagna** | vuoto | Una resa prudente per la singola campagna, con il suo pulsante di salvataggio. Prevale sullo storico e sulla resa manuale; la resa indicata sulla posizione del singolo cliente prevale su tutte. |
| **Chi corregge** | **Amministratori** | Vedi [I ruoli configurabili](#i-ruoli-configurabili). |
| **Seconda conferma oltre lo scostamento** | 2,00 % | Oltre questo scostamento dall'olio misurato serve la conferma di un secondo utente (quattro occhi). Vuoto = mai; 0 = sempre. |
| **Blocco della modifica libera** | **Al completamento della molitura** | Dopo il completamento l'olio cambia solo con la correzione formale (motivo, storico, quattro occhi). Oppure **Alla consegna**. |

Nella stessa scheda c'è il riquadro **Soglie di legge**, descritto in [Soglie normative](/manuale/amministrazione/soglie-normative/). In testa al riquadro le percentuali di compensazione ancora senza valore compaiono come **Da impostare**, con **Imposta il valore**: vedi [Impostare una percentuale di compensazione](/manuale/amministrazione/soglie-normative/#impostare-una-percentuale-di-compensazione).

## Giacenze

Le regole del deposito: la destinazione proposta a fine molitura, le botti con più proprietari, chi rettifica le giacenze. Funzione: [Botti](/manuale/funzioni/molitura/botti/) e [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Destinazione predefinita** | **Restituzione immediata (T0A)** | La scelta proposta in "Completa" e in "Avanza"; l'operatore può cambiarla. Oppure **In deposito (T0B)**. |
| **Botti con più proprietari** | **Avvisa** | Oppure **Blocca**: una botte non riceve olio di un secondo proprietario. |
| **Botti con olio di provenienza diversa (BIO, DOP/IGP)** | **Chiedi conferma** | Oppure **Avvisa soltanto**. |
| **La molenda va sempre in una botte del frantoio** | acceso | Acceso, la molenda chiede una botte: senza, non avrebbe né movimento di giacenza né registrazione SIAN. |
| **Frantoio in zona senza banda larga (7 giorni)** (guida SIAN §7.3) | spento | Acceso, il termine di registrazione SIAN passa da 6 a 7 giorni. Oltre il termine la registrazione è tardiva e chiede un motivo. |
| **Possono rettificare** | **Solo gli amministratori** | Vedi [I ruoli configurabili](#i-ruoli-configurabili). |

## Crediti e incassi

Termini di pagamento, documento di ogni incasso, ritiro con saldo aperto, IVA del listino e riconciliazione. Funzione: [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/) e [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Giorni per le imprese** | 30 | Termine di pagamento delle imprese, dalla prima fattura collegata (D.Lgs. 231/2002). |
| **Giorni per i privati** | 0 | Termine dei privati, dalla consegna o dal ritiro. |
| **Scadenza dei soci** | **A fine campagna** | Oppure **Come gli altri clienti** o **Dopo N giorni**. |
| **Giorni per i soci** | vuoto | Il valore N di **Dopo N giorni**. |
| **Ritiro con saldo aperto** | **Solo avviso** | Oppure **Blocca il tablet**: il tablet non segna ritirata una partita con un residuo; l'ufficio sì, con l'avviso. |
| **Finestra dei contanti frazionati (giorni)** | 7 | Più incassi, vendite di sottoprodotti e vendite al banco in contanti dello stesso cliente in questi giorni, prima e dopo il giorno dell'operazione, che raggiungono il limite del contante chiedono una conferma con una nota. Gli avvisi dell'incasso, del banco e dei sottoprodotti dicono il periodo contato, «dal … al …». |
| **Documento fiscale dell'incasso** | **Obbligatorio** | Oppure **Avviso**. Un incasso senza documento apre comunque il punto «Incasso senza documento». |
| **Prezzi del listino** | **IVA inclusa** | Oppure **IVA esclusa**: crediti, incassi e documenti usano il lordo con l'aliquota di ogni voce. Il cambio vale dalle partite i cui addebiti cambiano o si chiudono dopo. |
| **Chi chiude i punti** | **Amministratori** | Vedi [I ruoli configurabili](#i-ruoli-configurabili). |
| Un campo per tipo di punto aperto | **Avviso** | Per i tipi elencati puoi scegliere **Blocca la consegna**. È l'unico blocco configurabile: nessuna regola lega la registrazione SIAN ai documenti fiscali. |
| **Promemoria dei punti aperti (giorni)** | 3 | |
| **Giorni prima di «documento senza riscontro»** | 7 | |
| **Giorni dopo la consegna prima di segnalare una molitura non certificata** | 1 | 0: subito. |

La scheda mostra anche l'aliquota IVA predefinita in vigore, una soglia di legge: 4 %, da confermare col commercialista.

## Notifiche

Riepiloghi di pagamento ai clienti, notifiche push e riepilogo del mattino. Funzione: [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/) e [Notifiche](/manuale/per-iniziare/notifiche/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Intervallo minimo tra due riepiloghi allo stesso cliente** | 7 giorni | Un secondo riepilogo prima di questo intervallo viene rifiutato. |
| **Richiedi il consenso del cliente per i riepiloghi di pagamento** | spento | Spento: i riepiloghi si basano sul contratto (da confermare con il consulente privacy). Acceso: si inviano solo sui canali con il consenso. |
| **Notifiche push** | acceso | L'interruttore generale delle notifiche push. Spento, nessun dispositivo riceve notifiche push: né quelle di pesate e partite né quelle dell'ufficio. Vedi [Spegnere le notifiche push](#spegnere-le-notifiche-push). |
| **Notifiche push degli eventi dell'ufficio** | spento | Solo agli utenti dell'ufficio che hanno scelto l'evento, con un testo generico: mai nomi né importi. Vale solo con **Notifiche push** acceso: con l'interruttore generale spento la casella è disattivata. |
| **Riepilogo del mattino (7:30)** | acceso | Crediti scaduti, correzioni in attesa da più di un giorno, punti aperti e scadenze SIAN: solo i conteggi. |

### Spegnere le notifiche push

1. Apri la scheda **Notifiche**.
2. Togli la spunta a **Notifiche push**. Sotto la casella leggi "Spente: nessun dispositivo riceve notifiche push.". La casella **Notifiche push degli eventi dell'ufficio** si disattiva, ma tiene la sua spunta.
3. Premi **Salva le regole**. Compare **Regole delle notifiche salvate**.

Da quel momento il server non manda notifiche push a nessun dispositivo. Le notifiche degli eventi avvenuti con l'interruttore spento non partono nemmeno dopo. Le notifiche dentro il programma, nel **Centro notifiche**, continuano ad arrivare.

Sui dispositivi la scheda **Notifiche su questo dispositivo** dice **Le notifiche push non sono attive sul server.** e non ha pulsanti: né **Attiva**, né **Invia prova**, né **Disattiva**.

I dispositivi restano iscritti. Per riaccendere le notifiche rimetti la spunta a **Notifiche push** e premi **Salva le regole**: i dispositivi che le avevano attive le ricevono di nuovo, senza che gli utenti facciano niente. **Notifiche push degli eventi dell'ufficio** torna a valere con la spunta che aveva.

Ogni cambio va nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) come **Regole amministrative modificate**, con il valore prima e dopo.

## Confezionamento

Formato del lotto, limiti del confezionato, densità del TL e chiusura delle richieste. Funzione: [Confezionamento](/manuale/funzioni/prodotto/confezionamento/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Formato del lotto** | `L{yy}-{nnnn}` | Il lotto inizia con la L e contiene l'anno (`{yy}` o `{yyyy}`) e il progressivo dell'anno (`{n}` o `{nnnn}`). Senza l'anno i lotti si ripeterebbero l'anno dopo. La scheda mostra l'anteprima del prossimo lotto. |
| **Limite ordinario** | 5,00 L | Una confezione è confezionato fino a questi litri (guida SIAN §7.5). |
| **Limite per la ristorazione** | 25,00 L | Lo stesso per i formati destinati alla ristorazione. |
| **Densità minima** e **Densità massima** | 0,9000 e 0,9300 | Kg scaricati diviso litri ottenuti: fuori intervallo è solo un avviso. |
| **Chiudi la richiesta al DDT che azzera l'ultimo lotto** | acceso | |
| **Proponi le confezioni etichettate (TL)** | acceso | Spento: confezionato senza etichetta (TL1), con il cartello del lotto. |

## Registro SIAN

Chi conferma le registrazioni, i quattro occhi, le scadenze, la tolleranza dell'olio misurato, i controlli e l'esportazione. Nessuna registrazione parte senza la conferma di chi ha il permesso della regola **Chi conferma** (per impostazione predefinita gli amministratori). Funzione: [Registro SIAN](/manuale/funzioni/sian/registro/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Chi conferma** | **Amministratori** | Vedi [I ruoli configurabili](#i-ruoli-configurabili). |
| **Quattro occhi su ogni riga: un secondo utente conferma** | spento | Acceso, una riga confermata o registrata a mano attende la conferma di un secondo utente diverso. Acceso, lo spegne solo il Superuser. |
| **Quattro occhi sulle rettifiche di righe già inviate** | acceso | Acceso, una rettifica di una riga già inviata, anche registrata a mano, attende un secondo utente. Lo spegne solo il Superuser. |
| **Giorni di preavviso** | 2 | Da 0 a 30: le righe che scadono entro questi giorni sono «in scadenza». Il termine di registrazione è quello della soglia di legge (6 giorni, o 7 senza banda larga). |
| **Inizio del registro** | vuoto | Nessuna bozza per i fatti precedenti. Vuoto: tutti. |
| **Tolleranza** (riquadro **Olio misurato**) | 0 % | Da 0 a 100, al massimo 2 decimali. Dopo una correzione dell'olio la riga del registro mostra **misurato ≠ registrato** se lo scostamento dall'olio misurato supera la tolleranza. Con 0 ogni correzione mostra il segnale. Serve solo a segnalare: non blocca la conferma né il file. Vedi [Olio misurato e olio registrato](/manuale/funzioni/sian/registro/#olio-misurato-e-olio-registrato). |
| Controlli | per controllo | I controlli di integrità sono fissi; gli altri si configurano come blocco o avviso. |
| **Formato del file** | **CSV per la revisione e l'inserimento a mano**, segnato **Provvisorio** | Il formato provvisorio, finché non arriva il tracciato ufficiale. Nella scheda **Invii ed esiti** compare con il codice `provisional_csv_v0`. |
| **Codice dello stabilimento** | vuoto | Lettere, cifre, `-` `/` `_`; al massimo 20. |
| **CUAA del frantoio** | vuoto | 16 caratteri (codice fiscale) o 11 cifre (partita IVA). Nel Registro attività resta solo «impostato». |
| **Origine predefinita** | 1 | La macro-area SIAN dell'olio senza provenienza indicata (1: Italia). Nel confezionamento dei lotti dei clienti e dei lotti del frantoio è l'origine proposta per il lotto di una botte senza certificazione DOP/IGP, salvo che sia 12, 13 o 14: allora il modulo propone la prima delle altre origini (vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/#biologico-e-dopigp) e [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#confezionare-lolio-del-frantoio)). Il programma non dà mai in silenzio un'origine 12, 13 o 14 a un lotto di una botte senza certificazione: se il modulo era aperto quando hai cambiato l'origine predefinita, la registrazione del lotto è rifiutata e chiede di scegliere l'origine; la registrazione successiva invia quella scelta. |

<!-- DA VERIFICARE: scelta provvisoria (services/bottling.py:827-831, 400 origin_required): un'origine predefinita DOP/IGP su una botte senza certificazione non si applica e il lotto chiede l'origine. Da confermare con il titolare. -->

I codici delle operazioni SIAN non sono in questa scheda: li modifica solo il superuser dalla pagina del [Registro SIAN](/manuale/funzioni/sian/registro/).

## Sottoprodotti

Due riquadri, **Sottoprodotti** e **Sansa**. Funzione: [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/) e [Sansa e acque](/manuale/funzioni/sottoprodotti/sansa-e-acque/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Vendita di un articolo da verificare** | **Conferma dell'ufficio** | La vendita di un articolo non ancora verificato come sottoprodotto (art. 184-bis D.Lgs. 152/2006). Oppure **Avviso** o **Blocco**: con il blocco l'articolo si vende solo dopo la classificazione. |
| **Percentuale di sansa dichiarata al SIAN** | vuoto | Dall'anagrafica SIAN dello stabilimento (guida SIAN v6 §6.2.6). Nessun valore predefinito: senza, le bozze della sansa non sono coerenti. |
| **A chi resta la sansa del conto terzi** | al frantoio | La prassi, da confermare. Una partita può dire altrimenti. Se la sansa del conto terzi si registra con i codici G o TG è una domanda aperta all'ICQRF. |
| **Valore della sansa** | vuoto | In €/t, facoltativo: le partite che lasciano al frantoio sansa per più del 5 % del corrispettivo mostrano un avviso informativo (DPR 633/72 art. 11; vedi [Sansa e acque](/manuale/funzioni/sottoprodotti/sansa-e-acque/#lavviso-sul-valore-della-sansa)). Mai un blocco. |

## Qualità

Le analisi su cui si basa una classificazione, i controlli su laboratorio e panel, il suggerimento «a freddo» sulle bozze T0A/T0B, la dichiarazione del frantoio e la conservazione dei rapporti di prova. Funzione: [Qualità](/manuale/funzioni/molitura/qualita/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Extra vergine e vergine senza analisi** | **Blocca** | Oppure **Chiedi una conferma** con un motivo. |
| **Lampante senza analisi** | **Chiedi una conferma** | Declassare non è un rischio di frode: di norma è sufficiente una conferma. |
| **Campione della botte precedente a un carico** | **Blocca** | Il campione deve rappresentare l'olio dopo l'ultimo carico nella botte, di qualsiasi proprietario. |
| **Campione della partita in una botte con altri carichi** | **Chiedi una conferma** | Campione rappresentativo (Reg. UE 2022/2105 art. 5 par. 2). |
| **Parametro chimico mancante nell'analisi** | **Chiedi una conferma** | Un valore fuori limite è sempre un rifiuto. |
| **Età massima dell'analisi (giorni)** | 60 | Oltre questa età dal prelievo è un avviso; vuoto: mai. |
| **Laboratorio non accreditato** | **Chiedi una conferma** | ISO/IEC 17025 (ACCREDIA). Oppure **Solo avviso**. |
| **Panel non riconosciuto** | **Chiedi una conferma** | Comitati di assaggio riconosciuti. Oppure **Solo avviso**. |
| **Menzione «a freddo» sulle bozze** | **Suggerita** | La bozza delle moliture idonee la riceve; l'ufficio può sempre toglierla. Oppure **Mai dal sistema**. |
| **Punti di misura che contano** | nessuno | Le letture che devono restare sotto i 27 °C; nessuno spuntato: tutte le letture della molitura. |
| **Anni di conservazione** | 5 | Dei rapporti di prova, dalla fine della campagna (da verificare). Non cancella nulla e non dà avvisi: quanto è oltre il termine lo conta il riquadro **Documenti oltre la conservazione**. |
| **Dichiarazione a freddo presentata il**, **Riferimento della dichiarazione**, **Dichiarazione ritirata il** | vuoti | La «Dichiarazione a freddo» del frantoio sul Portale dell'olio (DM 8077/2009 art. 8). Dal giorno del ritiro nessuna molitura è idonea. |

### Documenti oltre la conservazione

Sotto le regole della scheda c'è il riquadro **Documenti oltre la conservazione**.

- La prima riga dà la data limite, oggi meno gli **Anni di conservazione**: per esempio "Campagne
  finite da oltre 5 anni (prima del …):".
- Sotto ci sono tre conteggi: i campioni delle campagne finite prima di quella data, le loro analisi
  e i rapporti di prova allegati a quelle analisi.
- Se non c'è nulla compare **Nessun campione né analisi oltre il periodo di conservazione.**

Sono solo numeri: il riquadro non elenca i documenti e non li cancella, e lo dice con **Il gestionale
non cancella nulla in automatico.** Dopo ogni salvataggio della scheda i conteggi si rileggono con
gli anni nuovi. Se la lettura non riesce compare **Impossibile leggere il riepilogo della
conservazione.**: premi **Riprova**.

<!-- screenshot: admin-policies-qualita-conservazione | /admin_policies?tab=quality | admin | Il riquadro Documenti oltre la conservazione sotto le regole della qualità -->

![Il riquadro Documenti oltre la conservazione sotto le regole della qualità](../../../assets/screenshot/admin-policies-qualita-conservazione.png)

## Spandimento

La regione le cui regole valgono per lo spandimento delle acque di vegetazione e delle sanse umide (L. 574/1996) e l'avviso sullo stoccaggio. Funzione: [Spandimento](/manuale/funzioni/sottoprodotti/spandimento/) e [Sansa e acque](/manuale/funzioni/sottoprodotti/sansa-e-acque/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Regione** | **Nessuna (spandimento disattivato)** | Oppure **Nazionale** (L. 574/1996) o una regione con le sue regole. Senza regione lo spandimento è disattivato. |
| **Avviso sulle acque stoccate dopo (giorni)** | 25 | Oltre il limite di stoccaggio delle regole della regione, mai più di 30 giorni, si apre il punto di riconciliazione **Acque stoccate oltre il limite**. |

Sotto c'è l'elenco **Regole per regione**, con ogni versione delle regole: **Regole**, **In vigore dal**, **Limite delle acque** e **Limite delle sanse umide** in m³/ha all'anno, **Preavviso**, **Anno**, **Verificate** e **Note**.

### Aggiungere una versione delle regole regionali

Quando una regione cambia le sue regole, un amministratore aggiunge una versione con la data da cui vale. La versione in vigore finisce il giorno prima della nuova. Una versione salvata non si modifica e non si cancella.

1. In **Regole per regione** premi **Nuova versione**. Si apre **Nuova versione delle regole**, con i valori dell'ultima versione della regione scelta.
2. In **Regione** scegli la regione: l'elenco propone per nome quelle che hanno già regole, per esempio **Nazionale** (L. 574/1996) e **Campania**, e sotto il campo compare il nome della regione scelta. Scegliendone una il modulo riparte dalla sua ultima versione. Il campo contiene il codice della regione: per una regione nuova scrivi un codice nuovo, al massimo 32 caratteri; finché il programma non ha un nome per quel codice, l'elenco lo mostra così com'è.
3. Indica la data **In vigore dal**, dopo l'inizio dell'ultima versione della stessa regione.
4. Scrivi il **Nome** delle regole.
5. Indica **Preavviso al sindaco (giorni)** e **Stoccaggio massimo delle acque (giorni)**, da 0 a 366.
6. In **Limiti** indica i m³/ha all'anno: **Acque, ciclo tradizionale**, **Acque, ciclo continuo**, **Acque, ciclo misto**, **Sanse umide, ciclo tradizionale** e **Sanse umide, ciclo continuo**. Un limite vuoto vuol dire nessun limite: lo spandimento di quel materiale da quell'impianto è rifiutato.
7. Scegli l'**Anno di spandimento**: **Qualsiasi 365 giorni**, oppure **Da un giorno fisso** con il **Giorno d'inizio** e il **Mese d'inizio**.
8. In **Fonte** scrivi la **Norma o delibera** e l'**Indirizzo della fonte**, che inizia con `http://` o `https://`. Le **Note** sono facoltative.
9. Se la data **In vigore dal** è passata, scrivi il **Motivo**, almeno 10 caratteri.
10. Premi **Salva la versione**. Compare "Regole «…» in vigore dal …" e l'elenco si aggiorna.

**Salva la versione** resta disattivato finché mancano la regione, la data, il nome, i giorni, la fonte o il suo indirizzo, il giorno e il mese d'inizio dell'anno fisso, o il motivo per una data passata.

Le regole di una regione nuova valgono dopo che l'hai scelta in **Regione** e hai salvato la scheda. Ogni versione nuova nasce non verificata: **Verificate** dice **No** e, quando è in vigore, la scheda **Spandimento** dei Sottoprodotti mostra "Regole da verificare con il consulente ambientale.".

Il programma applica comunque le [Soglie normative](/manuale/amministrazione/soglie-normative/) nazionali: il preavviso non scende sotto quello di legge, lo stoccaggio non lo supera e i limiti delle acque non superano quelli di legge.

Il programma rifiuta la versione quando:
- la data non è dopo l'inizio dell'ultima versione della regione: "La nuova versione deve iniziare dopo l'ultima della regione (dal …).";
- l'indirizzo della fonte non inizia con `http://` o `https://`: il messaggio compare sotto **Indirizzo della fonte**;
- i giorni non sono tra 0 e 366, o giorno e mese d'inizio dell'anno non formano una data.

## Fatturazione elettronica

Come si inviano fatture e corrispettivi, quanto si conservano i file e chi paga il bollo. Funzione: [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) e [Banco](/manuale/funzioni/vendite/banco/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Adattatore della fattura elettronica** | `manual_xml_v1` | Il file XML si scarica e si carica a mano sullo SdI. |
| **Adattatore del registratore telematico** | `manual` | L'operatore riporta i dati del documento stampato dal registratore. |
| **Anni di conservazione dei file** | 10 | Art. 39 DPR 633/72 e art. 2220 c.c. La conservazione a norma resta esterna al programma. |
| **Addebita il bollo al cliente** | spento | Con una riga «Rimborso imposta di bollo» N1. Da confermare con il commercialista. |

## HACCP

Conservazione dei registri, promemoria delle scadenze e soglie della sala di stoccaggio. Funzione: [HACCP](/manuale/funzioni/sottoprodotti/haccp/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Conservazione dei registri (anni)** | 5 | Un minimo (Reg. CE 852/2004 art. 5): nulla si cancella da solo. Da verificare con il consulente o con l'ASL. |
| **Promemoria prima della scadenza (giorni)** | 30 | I documenti che scadono entro questi giorni arrivano nelle notifiche dell'ufficio. |
| **Sala: temperatura minima** e **Sala: temperatura massima** | vuoti | Soglie del frantoio, non di legge. Vuoto: nessun controllo. |
| **Registri attivi e frequenze** | per registro | Un registro attivo senza attività entro la frequenza mostra un avviso. Disattivare un registro obbligatorio chiede una conferma. |

Il riquadro **Conservazione** conta cosa è oltre il periodo: è solo un conteggio, il programma non cancella nulla in automatico.

## Conto proprio

Le regole per le olive e l'olio che il frantoio acquista e vende. Funzione: [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Partite conto proprio** | **Un solo fornitore per partita** | La resa è del singolo fornitore. Oppure **Cumulative**: niente prezzi a resa o a qualità. |
| **Codici della molitura conto proprio** | **B3 (olive e olio insieme)** | Oppure **B0 poi B1 o B2**. Per l'olio DOP/IGP sempre B3 (guida SIAN v6 p. 64). |
| **Righe A1** | **Un A1 per pesata** | Oppure **Un A1 al giorno per fornitore** (guida SIAN v6 p. 63). |
| **Consegna senza contratto scritto** | **Conferma con motivo** | D.Lgs. 198/2021 art. 3. Oppure **Avviso** o **Blocco** della convalida. |
| **Olive deperibili** | acceso | Sì: pagamento entro 30 giorni; no: 60 (da verificare con il consulente). |
| **Vendita di olio in attesa di classificazione** | **Blocco** | Unica scelta: l'olio in attesa di classificazione non si pone in commercio (guida SIAN v6 p. 56). |
| **Fattura della vendita di sfuso** | **Chiedi** | Oppure **Fattura immediata (TD01)** entro 12 giorni o **Fattura differita (TD24)** con i DDT del mese. |
| **Autofattura differita mensile** | **No** | Fisso su **No**: il campo non si cambia e dice «Non ancora disponibile.». Da verificare con il commercialista quando arriverà. |
| **ALI-COMP nelle fatture** | **No** | Per il frantoio in regime speciale: da verificare. |
| **Avviso di scadenza (giorni prima)** | 5 | Da 1 a 60 giorni, per i pagamenti ai fornitori. |
| **Chi storna un pagamento a un fornitore** | **Amministratori** | Vedi [I ruoli configurabili](#i-ruoli-configurabili). |

## Cooperativa

Le funzioni della cooperativa sono spente per impostazione predefinita. Accese, la pagina **Soci** mostra libro soci, conferimenti, liquidazioni e ristorni. Funzione: [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Funzioni della cooperativa** | **Spente** | |
| **Consegna predefinita del socio** | **Conferimento** | Le olive diventano della cooperativa. Oppure **Servizio (conto terzi)**: molitura al prezzo socio. Si cambia sulla singola pesata. |
| **Valore nominale della quota**, **Capitale minimo del socio**, **Capitale massimo del socio** | vuoti | Dallo statuto; nessun valore di legge precaricato. Fuori dai limiti serve una conferma. |
| **Rapporto massimo degli acconti** | 0,80 | Quota del valore stimato oltre la quale un acconto chiede una conferma. |
| **Fattura del conferimento** | **La cooperativa per conto del socio** | Art. 34 c. 7 DPR 633/72 (dal 2027 art. 133 c. 6 TU IVA). Oppure **La emette il socio**. |
| **Ritenuta sui ristorni a capitale** | **No** | Ritenuta facoltativa sulla parte a capitale dei soci persone fisiche. La percentuale non si scrive qui: è la [soglia normativa](/manuale/amministrazione/soglie-normative/) in vigore oggi. Su **No** sotto il campo compare «Facoltativa, sulla parte a capitale dei soci persone fisiche: accesa, mostra l'aliquota in vigore.». Appena scegli **Sì**, anche prima di salvare, il programma legge l'aliquota e la mostra con la sua fonte, per esempio «Aliquota 12,50 % dal …: DL 63/2002 art. 6 c. 2 (verificato)», con il link **Fonte** se la soglia lo indica. Senza una soglia in vigore compare «L'aliquota della ritenuta non è nelle soglie normative.»; se la lettura non riesce, sotto il campo compare «Impossibile leggere l'aliquota della ritenuta in vigore.» con **Riprova**, che la legge di nuovo. |
| **Soglia di prevalenza** | 0,50 | Sotto questo rapporto tra conferimenti dei soci e prodotti acquisiti compare un avviso. |
| **IVA del prezzo deliberato** | **Imponibile, IVA in aggiunta** | Oppure **IVA compresa**. Da verificare con il commercialista. |
| **Regime IVA della cooperativa** | **Non indicato** | Finché non è indicato si applica la compensazione, con un avviso. |
| **Mese di inizio dell'esercizio sociale** | 7 | Il giorno 1 del mese: il periodo della prevalenza e della nota sulla deduzione dei ristorni. |

## Prenotazioni

La prenotazione online è spenta per impostazione predefinita. Funzione: [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Prenotazione online** | **Spenta** | Si accende dopo aver pubblicato l'informativa sulla privacy. Spenta, le pagine pubbliche della prenotazione non rispondono. |
| **Conferma** | **Codice al contatto** | Con il codice serve un canale SMS o email attivo; senza, conferma l'ufficio. Oppure **Ufficio** o **Automatica**. |
| **Quota della capienza offerta alle prenotazioni** | 0,80 | Il resto resta a chi arriva senza prenotare. |
| **Finestra prenotabile (giorni)** | 14 | |
| **Preavviso minimo (ore)** | 12 | Quante ore prima della fascia oraria si chiude la prenotazione online. |
| **Annullamento dal link fino a (ore prima)** | 6 | Dopo, il cliente annulla solo contattando il frantoio. |
| **Assenze dopo cui conferma l'ufficio** | 2 | Contate nella campagna con lo stesso contatto. |
| **Priorità in coda** | **Ordine di arrivo** | Oppure **Ordine delle fasce orarie**: la partita prenotata passa davanti a chi è arrivato dopo l'inizio della sua fascia. |
| **Sovraprenotazione ammessa** | 1,00 | Mai oltre la capienza; l'ufficio la supera solo con un motivo. |
| **Conservazione (giorni dopo la fascia oraria)** | 90 | Dopo, le prenotazioni non diventate partita perdono nome e contatto; restano stato e kg. |

## Etichette

TMC proposta, suo avviso, etichetta dei lotti conto terzi. Nessun testo di legge è precaricato. Funzione: [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **TMC proposta** | 18 mesi | Mesi dalla data di confezionamento: prassi, non un limite di legge. |
| **Avviso oltre** | 24 mesi | Una TMC più lunga dà un avviso, mai un blocco (la L. 9/2013 non fissa un massimo). |
| **Lotti conto terzi** | **Solo lotto, campagna e TMC** | Oppure **Etichetta completa**. Domanda aperta all'ICQRF: chi è il responsabile dell'etichetta. |
| **Altezza minima delle cifre della quantità** | vuoto | Solo un avviso, da 0,50 a 20,00 mm. I minimi della L. 690/1978 dipendono dalla quantità nominale e non sono verificati: inseriscili con il consulente. |

## Banco

Il documento del registratore, il periodo della S0, i resi e chi annulla una vendita. Funzione: [Banco](/manuale/funzioni/vendite/banco/).

| Campo | Predefinito | Cosa decide |
|---|---|---|
| **Vendita senza documento del registratore** | **Punto di riconciliazione di severità alta** | Una vendita confermata con il documento ancora da emettere apre un punto di riconciliazione. Oppure **Solo un avviso**. |
| **Periodo della S0** | **Settimanale per lotto** | Guida SIAN v6 p. 53. Oppure **Giornaliera per lotto** o **Per singola vendita**. |
| **Il reso torna subito in vendita** | spento | Spento: il reso va in quarantena (rimessa in vendita da verificare con l'ICQRF). |
| **Chi annulla e registra i resi** | **Amministratori** | Vedi [I ruoli configurabili](#i-ruoli-configurabili). |

Lo sfuso non si vende al consumatore finale (Reg. UE 2022/2104 art. 4): non è una regola configurabile. Non lo sono nemmeno i blocchi sui lotti in attesa di classificazione e sui lotti diventati lampante, che non si vendono né al banco né con un DDT e non si regalano (vedi [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#regole-e-controlli)).

:::note
Non ancora disponibile: la sezione dell'integrazione con gli impianti (letture dai PLC, sola lettura) esiste nel server ma non ha ancora una scheda.
:::

## Problemi frequenti

**Un pulsante dell'ufficio non compare dopo aver allargato un ruolo.** L'utente deve ricaricare la pagina.

**Il salvataggio risponde con un errore su un campo.** Il valore è fuori dai limiti indicati sotto il campo, o ha troppi decimali. Gli altri campi della scheda non sono stati salvati.

**Non trovo dove cambiare il limite del contante o il termine SIAN.** Sono valori di legge: vedi [Soglie normative](/manuale/amministrazione/soglie-normative/).

## Vedi anche

- [Soglie normative](/manuale/amministrazione/soglie-normative/)
- [Permessi per ruolo](/manuale/riferimento/permessi/)
- [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/)

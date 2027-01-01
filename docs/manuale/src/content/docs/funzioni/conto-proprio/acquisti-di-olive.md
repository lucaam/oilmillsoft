---
title: Acquisti di olive
description: Pesate conto proprio, assunzioni di olive con la riga A1, partite e moliture del frantoio, valorizzazione e approvazione del prezzo.
sidebar:
  order: 2
---
<!-- uc: UC-PRP-01, UC-PRP-02 -->


Quando il frantoio compra olive, o lavora quelle dei suoi oliveti, le olive diventano sue alla convalida della pesata. Il programma registra un'**assunzione** di olive con la sua riga del registro SIAN. Poi le olive vanno in una partita del frantoio e si moliscono in una botte del frantoio. Le olive comprate si pagano al prezzo approvato.

Dal menu, in **Amministrazione**, apri **Acquisti** e scegli la scheda **Assunzioni** o **Partite conto proprio**. Il conto della pesata si sceglie invece nella pagina **Pesate**.

## Chi può fare cosa

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Scegliere il conto di una pesata e l'ora del commerciante | sì | sì | sì |
| Confermare gli avvisi, cambiare il contratto, registrare o stornare un'assunzione | sì | sì | sì |
| Creare una partita conto proprio o aggiungere olive a una partita in coda | sì | sì | sì |
| Valorizzare un'assunzione di tipo **Acquisto** | sì | sì | sì |
| Approvare il prezzo di un **Acquisto** | sì | sì | no |
| Revocare l'approvazione di un'assunzione senza pagamenti | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina. Il mulettista registra la pesata, ma il conto lo sceglie l'ufficio, prima della convalida.

## Il percorso delle olive acquistate

1. Registra la pesata e scegli il conto **Conto proprio** prima di convalidarla.
2. Convalida la pesata: nasce l'assunzione, con la riga A1 (A2, A3 o AP) in bozza nel registro SIAN e la ricevuta di pesata numerata.
3. Conferma gli avvisi dell'assunzione, se ne chiede la conferma (per esempio la consegna senza contratto scritto).
4. Metti le olive in una partita conto proprio e molila dalla coda, in una botte del frantoio (riga B3).
5. Valorizza l'assunzione: il programma calcola l'importo dal contratto e dalla resa.
6. Un amministratore approva il prezzo.
7. Registra la fattura del fornitore, oppure emetti l'autofattura se il fornitore è un produttore agricolo esonerato.
8. Paga il fornitore entro la scadenza di legge.

I passi da 5 a 8 valgono solo per un **Acquisto**. Le **Olive proprie** non si pagano; il **Conferimento del socio** si paga con la [liquidazione](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/) della cooperativa.

I passi 7 e 8 sono in [Contratti, documenti e pagamenti dei fornitori](/manuale/funzioni/conto-proprio/fornitori/).

## Segnare una pesata come conto proprio

1. Dal menu, in **Lavorazione**, apri **Pesate** e apri la pesata non ancora convalidata.
2. Nella sezione **Conto della consegna**, in **Le olive sono**, scegli **Conto proprio**.
3. Se il fornitore è un commerciante di olive, compila **Acquisto del commerciante dagli olivicoltori** con data e ora del suo primo acquisto.
4. Premi **Salva il conto**. Il programma conferma "Pesata n. …: conto proprio".
5. Convalida la pesata come al solito (vedi [Pesate](/manuale/funzioni/conferimento/pesate/)).

Alla convalida nasce l'assunzione:

- con un cliente sulla pesata, è un **Acquisto** da quel fornitore;
- senza cliente, sono **Olive proprie** del frantoio (codice AP);
- con la cooperativa accesa e un socio attivo, può diventare un **Conferimento del socio**: prima della convalida la sezione dice che cosa diventerà, e in **Consegna del socio** scegli **Conferimento** o **Servizio** (vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/#scegliere-conferimento-o-servizio-per-una-pesata)).

Il programma numera subito la ricevuta di pesata: è il documento della riga A1 quando il fornitore non ha consegnato un DDT. Si stampa la copia del frantoio; la copia del cliente con il PIN non esiste per le olive del frantoio (vedi [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/)).

:::caution
Il conto si sceglie solo prima della convalida e fuori da una partita. Dopo la convalida la sezione dice "La pesata è convalidata: il conto non cambia più."; in una partita dice "La pesata è in una partita: toglila dalla coda per cambiare il conto."
:::

<!-- screenshot: weighing-conto-proprio | /weighings | office | La sezione Conto della consegna di una pesata non convalidata -->

![La sezione Conto della consegna di una pesata non convalidata](../../../../assets/screenshot/weighing-conto-proprio.png)

## Le assunzioni di olive

La scheda **Assunzioni** elenca le olive delle pesate conto proprio. Per ogni assunzione vedi consegna, fornitore, chilogrammi, contratto, partita, stato della valorizzazione, importo e stato della scadenza.

Le colonne **Contratto** e **Partita** sono nascoste per impostazione predefinita: mostrale con **Colonne**. La partita compare con il suo numero nella campagna, per esempio "n. 8", come nel dettaglio; un'assunzione che non è in una partita mostra **Non in partita**.

Lo stato della valorizzazione è uno di questi:

- **Da valorizzare**: le olive non hanno ancora un prezzo;
- **Valorizzata**: c'è un importo, ma non è ancora approvato;
- **Approvata**: l'importo è congelato; si può pagare e autofatturare.

Un **Conferimento del socio** e le **Olive proprie** restano **Da valorizzare**: non si valorizzano qui (vedi [Valorizzare un'assunzione](#valorizzare-unassunzione)).

Il filtro **Valorizzazione** mostra un solo stato. **Mostra anche gli stornati** aggiunge le assunzioni stornate. Accanto allo stato possono comparire **Da confermare** (avvisi in attesa) e **Documento mancante** (manca la fattura del fornitore).

Premi **Apri** su una riga per vedere l'assunzione: fornitore, tipo, consegna, olive, pesata e numero della ricevuta, partita, contratto, avvisi, valorizzazione e scadenza.

<!-- screenshot: purchases-assunzioni | /purchases?tab=intakes | admin | Le assunzioni di olive con lo stato della valorizzazione -->

![Le assunzioni di olive con lo stato della valorizzazione](../../../../assets/screenshot/purchases-assunzioni.png)

### Confermare gli avvisi di un'assunzione

Alcuni avvisi chiedono una conferma prima della valorizzazione: la consegna senza contratto scritto (con la regola **Conferma con motivo**) e il fornitore senza fascicolo aziendale valido per la campagna.

1. Apri l'assunzione. Il riquadro **Avvisi da confermare prima della valorizzazione** elenca gli avvisi.
2. Scrivi il **Motivo della conferma**, da 10 a 200 caratteri, senza dati personali.
3. Premi **Conferma gli avvisi**.

L'assunzione mostra poi "Avvisi confermati:" con il motivo. Finché un avviso non è confermato, la valorizzazione risponde "Conferma gli avvisi per proseguire."

### Cambiare il contratto o l'ora del commerciante

Il programma collega da solo l'assunzione al contratto di olive del fornitore in vigore il giorno della consegna. Un contratto di meno di 12 mesi senza il motivo della deroga vale fino alla fine di legge, anche dopo la **Fine** scritta (vedi [Contratti](/manuale/funzioni/conto-proprio/fornitori/#registrare-un-contratto)). Puoi cambiarlo finché il prezzo non è approvato. Contratto e ora del commerciante si cambiano solo su un'assunzione di tipo **Acquisto**: un **Conferimento del socio** e le **Olive proprie** non hanno contratto.

1. Apri l'assunzione.
2. In **Contratto** scegli un altro contratto del fornitore, oppure **Senza contratto**.
3. Premi **Salva contratto**.

Per un commerciante di olive compila **Acquisto del commerciante** e premi **Salva l'ora**.

Dopo ogni modifica il programma ricalcola gli avvisi; una valorizzazione non ancora approvata torna **Da valorizzare**.

### Registrare l'assunzione di una pesata già convalidata

Serve quando un'assunzione è stata stornata e la pesata conto proprio resta convalidata.

1. Nella scheda **Assunzioni**, in **Pesata n.**, scrivi il numero della pesata.
2. In **Tipo** lascia **Dal fornitore**, oppure scegli **Acquisto** o **Olive proprie**.
3. Premi **Registra assunzione**.

La pesata deve essere conto proprio e convalidata. **Olive proprie** vale solo per una pesata senza cliente.

## Mettere le olive in una partita conto proprio

La scheda **Partite conto proprio** mostra due elenchi:

- **Partite conto proprio attive**: le partite del frantoio, con stato, olive, numero di pesate, botte e data di creazione. **Vai alla coda** apre la coda;
- **Assunzioni non in partita**: le olive assunte che aspettano una partita, con fornitore, chilogrammi e provenienza (biologico, DOP/IGP).

### Creare una partita

1. In **Assunzioni non in partita** seleziona le assunzioni da molire insieme.
2. Premi **Crea partita conto proprio**.

Il programma crea la partita in coda, senza cliente, e risponde "Partita n. … creata (…)", con i kg di olive. Per tornare indietro usa **Annulla ultima azione**, nella barra in alto, subito dopo, come per una partita messa in coda: l'azione da annullare è "Annulla l'inserimento della partita n. …" (vedi [Interfaccia](/manuale/per-iniziare/interfaccia/)).

### Aggiungere olive a una partita in coda

1. In **Partita in coda** scegli la partita.
2. Seleziona le assunzioni da aggiungere.
3. Premi **Aggiungi alla partita**.

Si aggiungono olive solo a una partita ancora in coda.

:::note
Con la regola **Un solo fornitore per partita** una partita conto proprio raccoglie le olive di un solo fornitore. Una partita non mescola mai olive biologiche e convenzionali, né olive DOP/IGP con altre. Il nome della denominazione si confronta senza badare a maiuscole e spazi: «Terra di Bari» e «terra di  BARI» sono la stessa DOP.
:::

<!-- screenshot: purchases-partite | /purchases?tab=partite | office | Le partite conto proprio e le assunzioni ancora da mettere in partita -->

![Le partite conto proprio e le assunzioni ancora da mettere in partita](../../../../assets/screenshot/purchases-partite.png)

## Molire una partita conto proprio

La partita conto proprio si molisce dalla coda come le altre (vedi [Coda](/manuale/funzioni/conferimento/coda/) e [Molitura](/manuale/funzioni/molitura/molitura/)). Alla fine:

1. Scegli la **Botte del frantoio** in cui va l'olio. È obbligatoria: senza botte il programma risponde "Scegli la botte del frantoio."
2. Completa la molitura.

Il programma carica l'olio nella botte come olio del frantoio e prepara la bozza della riga B3 (olive e olio insieme), con categoria "in attesa di classificazione". Con la regola **B0 poi B1 o B2** prepara invece B0 e B2; l'olio DOP/IGP usa sempre il B3. Non ci sono consegna, molenda, addebiti né crediti.

Una botte riservata all'olio dei clienti accetta l'olio del frantoio con l'avviso "La botte è riservata all'olio dei clienti.": scegli un'altra botte se non è voluto. Se la molitura si riapre, il carico nella botte si storna.

## Valorizzare un'assunzione

La valorizzazione calcola quanto il frantoio deve al fornitore. Il modo del prezzo viene dal contratto; senza contratto il prezzo è a chilo di olive e lo scrivi tu.

Si valorizzano solo le assunzioni di tipo **Acquisto**. Per le altre il dettaglio non ha **Valorizza** né **Approva il prezzo**, e dice come si pagano:

- **Conferimento del socio**: "Il conferimento del socio si valorizza e si paga con la liquidazione della Cooperativa." Il valore lo calcola il piano di [liquidazione](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/);
- **Olive proprie**: "Le olive proprie non si valorizzano né si pagano."

Su queste assunzioni restano la conferma degli avvisi e **Storna**. Se una di loro risulta **Approvata**, perché approvata con una versione precedente del programma, al posto di **Storna** gli amministratori vedono **Revoca l'approvazione** (vedi [Revocare l'approvazione](#revocare-lapprovazione)). Non compaiono tra le scadenze dei fornitori e non si pagano dalla scheda **Pagamenti**.

| Modo del prezzo | Come si calcola | Esempio: 1.000,00 kg di olive, 180,00 kg di olio, resa 18,00 % |
|---|---|---|
| **€/kg di olive** | kg di olive × prezzo | 1.000,00 × 0,8000 = 800,00 € |
| **€/kg per punto di resa** | kg di olive × punti di resa × prezzo | 1.000,00 × 18,00 × 0,0500 = 900,00 € |
| **€/kg di olio** | kg di olio attribuito × prezzo | 180,00 × 7,0000 = 1.260,00 € |
| **€/kg di olio per categoria** | kg di olio attribuito × prezzo della categoria proposta dall'analisi | vergine a 7,0000: 1.260,00 € |
| **Da determinare** | kg di olive × prezzo fissato dopo | il prezzo base del contratto, oppure quello che scrivi |

Alla base si aggiungono le maggiorazioni del contratto: **Biologico** se la pesata è biologica, **DOP/IGP** se la pesata è certificata, **Cultivar** se la cultivar della pesata è quella della maggiorazione. Ogni maggiorazione è una riga in più in **Righe del prezzo**.

La **Resa** del prezzo può essere:

- **Resa industriale della partita**: olio della molitura diviso olive della partita, con 2 decimali. Esiste solo se la partita è di un solo fornitore;
- **Resa di laboratorio**: la scrivi tu, in percentuale;
- **Resa convenzionale del contratto**: quella pattuita nel contratto.

Passi:

1. Apri un'assunzione di tipo **Acquisto** dalla scheda **Assunzioni**.
2. In **Resa** lascia **Quella del contratto**, oppure scegli un'altra resa. Con la resa di laboratorio compila **Resa di laboratorio**.
3. Compila **Prezzo** solo senza contratto o con un prezzo da determinare.
4. Con il prezzo a qualità puoi indicare **Analisi n.**; senza, il programma usa l'ultima analisi dei campioni della partita.
5. Premi **Valorizza**.

L'assunzione passa a **Valorizzata** e mostra **Righe del prezzo**, **Importo** e **Importo stabilito il**. Il giorno in cui l'importo è stabilito (la consegna, la molitura, l'analisi o la fissazione del prezzo) fa partire il termine di pagamento.

<!-- screenshot: purchases-valorizzazione | /purchases?tab=intakes | admin | La valorizzazione di un'assunzione con le righe del prezzo -->

![La valorizzazione di un'assunzione con le righe del prezzo](../../../../assets/screenshot/purchases-valorizzazione.png)

## Approvare il prezzo

Solo gli amministratori approvano.

1. Apri un'assunzione **Valorizzata**.
2. Controlla righe e importo.
3. Premi **Approva il prezzo**.

L'assunzione passa ad **Approvata**. Da questo momento compare nelle scadenze dei fornitori, si può pagare e si può autofatturare. L'importo non cambia più.

### Revocare l'approvazione

Solo gli amministratori revocano. **Revoca l'approvazione** compare su ogni assunzione **Approvata** senza pagamenti e fuori da autofatture e documenti del fornitore, di qualunque tipo: anche su un **Conferimento del socio** approvato con una versione precedente del programma, quando i conferimenti si valorizzavano ancora qui.

1. Apri l'assunzione **Approvata**.
2. Premi **Revoca l'approvazione**. Si apre **Revoca l'approvazione dell'assunzione #…**, che ricorda cosa succede:
   - su un **Conferimento del socio**: "Il conferimento torna da valorizzare, senza la valorizzazione: lo prende il piano di liquidazione. Non si revoca un conferimento pagato o in un documento.";
   - sulle **Olive proprie**: "Le olive proprie tornano da valorizzare, senza la valorizzazione: si valorizzano solo gli acquisti. Non si revoca un'assunzione pagata o in un documento.";
   - su un **Acquisto**: "La valorizzazione torna modificabile. Non si revoca un'assunzione pagata, autofatturata o in un documento del fornitore.".
3. Scrivi il motivo, da 10 a 200 caratteri.
4. Premi **Revoca l'approvazione**. Compare "Approvazione dell'assunzione #… revocata".

Un **Acquisto** torna **Valorizzata**: si valorizza di nuovo, e **Storna** torna disponibile (vedi [Stornare un'assunzione](#stornare-unassunzione)). Le **Olive proprie** tornano invece **Da valorizzare** e perdono la valorizzazione, come un conferimento: non si valorizzano più, e **Storna** torna disponibile. Un **Conferimento del socio** torna **Da valorizzare** e perde la valorizzazione: lo liquida la cooperativa con il piano di liquidazione (vedi [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/)).

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 71): un conferimento con l'approvazione revocata torna da valorizzare e lo prende il piano di liquidazione (39c5328c). -->

Il programma non revoca l'approvazione di un'assunzione:

- pagata: **Revoca l'approvazione** non compare. Se il pagamento è stato registrato mentre il dettaglio era aperto, la finestra dice "L'assunzione ha pagamenti: storna prima i pagamenti." Storna il pagamento (vedi [Stornare un pagamento](/manuale/funzioni/conto-proprio/fornitori/#stornare-un-pagamento));
- in un'autofattura o in un documento del fornitore: **Revoca l'approvazione** non compare. Se il documento è stato registrato mentre il dettaglio era aperto, la finestra dice "L'assunzione è in un'autofattura o in un documento del fornitore: elimina la bozza, annulla l'autofattura scartata dallo SdI o annulla il documento del fornitore. Un'autofattura emessa non si rettifica nel programma." Elimina la bozza dell'autofattura (vedi [Correggere una bozza](/manuale/funzioni/vendite/fatture-elettroniche/#correggere-una-bozza)), fai annullare a un amministratore l'autofattura scartata dallo SdI con **Annulla dopo lo scarto** (vedi [Correggere una fattura scartata](/manuale/funzioni/vendite/fatture-elettroniche/#correggere-una-fattura-scartata)), oppure annulla il documento del fornitore (vedi [Annullare un documento](/manuale/funzioni/conto-proprio/fornitori/#annullare-un-documento)).

## Stornare un'assunzione

1. Apri l'assunzione. Se è **Approvata**, fai prima revocare l'approvazione a un amministratore (vedi [Revocare l'approvazione](#revocare-lapprovazione)): **Storna** c'è solo per un'assunzione con il prezzo non approvato.
2. Premi **Storna**.
3. Scrivi il motivo (da 10 a 200 caratteri) e conferma.

La riga A1 si annulla: se era già stata inviata al SIAN, il registro prepara la riga di annullamento con i chilogrammi originali. Il programma rifiuta lo storno se:

- le olive sono in una partita ancora in coda: "Le olive sono in una partita in coda: toglile dalla partita prima.";
- le olive sono già state molite: "Le olive sono già state molite (B3): l'assunzione non si storna.";
- l'assunzione ha pagamenti: "L'assunzione ha pagamenti: storna prima i pagamenti.";
- il prezzo è approvato, per esempio perché un amministratore l'ha approvato mentre il dettaglio era aperto. L'**Ufficio** legge "Il prezzo dell'assunzione è approvato: un amministratore ne revoca l'approvazione, poi si storna."; gli amministratori "Il prezzo dell'assunzione è approvato: revoca prima l'approvazione, poi stornala.";
- l'assunzione è in un'autofattura o in un documento del fornitore: "L'assunzione è in un'autofattura o in un documento del fornitore: elimina la bozza, annulla l'autofattura scartata dallo SdI o annulla il documento del fornitore. Un'autofattura emessa non si rettifica nel programma." (vedi [Revocare l'approvazione](#revocare-lapprovazione));
- per un **Conferimento del socio**, il conferimento è in un piano di liquidazione approvato ("Il conferimento è in un piano di liquidazione approvato: non si storna più.") o il socio ha acconti non stornati nella campagna ("Il socio ha acconti nella campagna: chiedi a un amministratore di stornarli (Soci › Liquidazioni)."; agli amministratori "Il socio ha acconti nella campagna: storna prima gli acconti (Soci › Liquidazioni), e di un acconto pagato prima i suoi pagamenti."). Vedi [Stornare un conferimento](/manuale/funzioni/conto-proprio/cooperativa-conferimenti/#stornare-un-conferimento).

Invalidare la pesata storna anche la sua assunzione, con gli stessi limiti: nella pagina **Pesate** l'invalidazione è rifiutata con gli stessi messaggi, secondo il ruolo. Per un'assunzione con il prezzo approvato fai revocare l'approvazione a un amministratore (vedi [Revocare l'approvazione](#revocare-lapprovazione)), poi invalida la pesata.

## Regole e controlli

- **Contratto scritto** (D.Lgs. 198/2021 art. 3): la cessione di prodotti agricoli richiede un contratto scritto prima della consegna. Senza contratto vale la regola **Consegna senza contratto scritto**: avviso, conferma con motivo (il valore predefinito) o blocco della convalida. Il valore predefinito non è il blocco perché per l'acquisto "al cancello" la forma scritta è da verificare con il consulente. Altri avvisi, solo informativi: il contratto non era firmato alla consegna, la quantità massima del contratto è superata.
- **Fascicolo aziendale**: un fornitore senza fascicolo valido nella campagna dà un avviso da confermare. Chi vende olive non gode dell'esonero dell'autoconsumo. Vedi [Autoconsumo](/manuale/funzioni/sian/autoconsumo/).
- **Commerciante di olive** (DM MASAF 18/9/2024 art. 1 c. 2): il commerciante consegna al frantoio entro 6 ore dal suo primo acquisto dagli olivicoltori, contate dall'ora successiva. Una consegna in ritardo dà l'avviso "Consegna dopo … ore dall'acquisto del commerciante"; un'ora mancante dà "Manca l'ora di acquisto del commerciante di olive." Non è mai un blocco: l'obbligo è del commerciante. Il flag **Commerciante di olive** si imposta nella scheda del cliente (vedi [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)).
- **Codice della riga** (guida SIAN v6 p. 62-63): A1 per un fornitore italiano, A2 per uno di un altro Stato UE, A3 per uno di un Paese terzo, secondo il **Paese** del cliente; AP per le olive proprie. Con **Un A1 al giorno per fornitore** le pesate dello stesso giorno fanno una sola riga, con i numeri delle ricevute ("da 12 a 14", oppure "12/13/15").
- **Documento della riga A1**: il DDT del fornitore registrato sulla pesata; senza DDT, la ricevuta di pesata del frantoio. Che la ricevuta basti è una domanda aperta all'ICQRF. La fattura o l'autofattura arrivano dopo.
- **Olive DOP/IGP** (guida SIAN v6 pp. 64 e 106): l'ora di presa in carico va nelle note della riga; la molitura usa sempre il B3.
- **Giacenza delle olive**: nel registro SIAN il controllo **Giacenza di olive non negativa** blocca la conferma di un B3 o di un B0 che porterebbe sotto zero le olive del frantoio caricate prima (A1, A2, A3, AP), per biologico e certificazione.
- **Resa del prezzo e resa del registro**: la resa usata per il prezzo non cambia mai l'olio della molitura né la riga B3. Una resa diversa da quella del registro dà l'avviso "La resa del prezzo (…) è diversa da quella del registro (…)". Una resa lontana più di 5 punti da quella attesa dalle [impostazioni](/manuale/amministrazione/impostazioni/) dà un avviso informativo.
- **Partite cumulative**: con più fornitori nella stessa partita la resa del singolo fornitore non esiste: i prezzi a resa, a olio o a qualità rispondono "La partita è cumulativa: la resa del singolo fornitore non esiste."
- **Correggere una pesata convalidata**: se la pesata conto proprio cambia (netto, data, provenienza, DDT del fornitore), l'assunzione riprende i nuovi dati, ricalcola gli avvisi e torna **Da valorizzare**; la riga A1 segue. Se il contratto dell'assunzione non copre la nuova data, il programma collega quello in vigore quel giorno. Il programma rifiuta la modifica se l'assunzione è approvata, pagata o fatturata.

## Problemi frequenti

**"La resa non c'è ancora: le olive non sono state molite con olio, o manca la resa indicata."**
Il prezzo dipende dalla resa e la partita non è ancora completata con l'olio. Valorizza dopo la molitura, oppure usa la resa di laboratorio.

**"Il prezzo a qualità richiede l'analisi dell'olio della partita."**
Registra l'analisi del campione della partita (vedi [Qualità](/manuale/funzioni/molitura/qualita/)), oppure indica il numero di un'analisi in **Analisi n.**

**"Il contratto non ha il prezzo per questa valorizzazione."**
Il contratto non ha un prezzo valido il giorno della consegna, o per quella categoria. Chiedi a un amministratore di aggiungerlo (vedi [Fornitori](/manuale/funzioni/conto-proprio/fornitori/#aggiungere-un-prezzo)).

**"Una partita conto proprio raccoglie le olive di un solo fornitore."**
Hai selezionato assunzioni di fornitori diversi con la regola **Un solo fornitore per partita**. Crea una partita per fornitore.

**"Manca il contratto scritto con il fornitore: la regola del frantoio lo richiede."**
La regola è **Blocco**: la pesata non si convalida senza un contratto in vigore il giorno della consegna. Fai registrare il contratto, oppure fai cambiare la regola a un amministratore.

**"Permessi insufficienti per questa operazione."**
Il server ha rifiutato l'operazione al tuo ruolo, per esempio l'approvazione del prezzo o la sua revoca da parte di chi non è amministratore. La pagina mostra il messaggio del server così com'è. Chiedi l'operazione a un amministratore.

**"Si valorizzano e si pagano solo le olive acquistate."**
L'assunzione non è un **Acquisto**: è un **Conferimento del socio** o sono **Olive proprie**. Succede se l'assunzione diventa un conferimento dalla pagina **Soci** mentre la scheda **Assunzioni** è aperta: l'elenco può mostrare ancora il tipo di prima. Ricarica la pagina e riapri l'assunzione: il dettaglio dice come si paga.

## Vedi anche

- [Acquisti (conto proprio)](/manuale/funzioni/conto-proprio/acquisti/)
- [Contratti, documenti e pagamenti dei fornitori](/manuale/funzioni/conto-proprio/fornitori/)
- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/)

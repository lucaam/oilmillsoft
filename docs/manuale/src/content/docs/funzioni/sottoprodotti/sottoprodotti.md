---
title: Sottoprodotti
description: La pagina dei sottoprodotti e il nocciolino in sacchi, con articoli, giacenza, vendite con il documento fiscale, storni e riepilogo.
sidebar:
  order: 1
---
<!-- uc: UC-SOT-01 -->


Dalla molitura restano la sansa, le acque di vegetazione e, se il frantoio lo separa, il
[nocciolino](/manuale/riferimento/glossario/). La pagina **Sottoprodotti** li raccoglie in sette schede:

- **Giacenza**, **Vendite**, **Articoli**, **Riepilogo**: il nocciolino e gli altri sottoprodotti
  solidi in sacchi, descritti in questa pagina;
- **Sansa** e **Acque di vegetazione**: i loro registri, in
  [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/);
- **Spandimento**: il piano di spandimento delle acque e delle sanse umide, in
  [Spandimento](/manuale/funzioni/sottoprodotti/spandimento/).

Il nocciolino in sacchi ha i suoi articoli, la sua giacenza e le sue vendite, sempre pagate al
momento e collegate a un documento fiscale. Non entra nel registro SIAN. Dal menu, in **Cantina e produzione**, apri
**Sottoprodotti**.

La pagina serve al personale d'ufficio; articoli, classificazione e annullo delle vendite sono
degli amministratori.

<!-- screenshot: sottoprodotti-giacenza | /byproducts?tab=stock | office | La giacenza del nocciolino in sacchi e kg -->

![La giacenza del nocciolino in sacchi e kg](../../../../assets/screenshot/sottoprodotti-giacenza.png)

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere giacenza, movimenti, vendite, articoli e riepilogo | Sì | Sì | Sì |
| Registrare una produzione di sacchi | Sì | Sì | Sì |
| Registrare una vendita, collegare dopo il suo documento fiscale | Sì | Sì | Sì |
| Rettificare la giacenza, stornare un movimento | Sì | Sì | Secondo la regola |
| Stornare una vendita | Sì | Sì | No |
| Creare e modificare gli articoli, classificarli | Sì | Sì | No |
| Cambiare la regola sulla vendita di un articolo da verificare | Sì | Sì | No |

"Secondo la regola": la regola **Possono rettificare** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Giacenze**.
Il valore predefinito è **Solo gli amministratori**; con **Anche l'ufficio** rettifica anche il ruolo
Ufficio.

## Prima di iniziare: articolo e prezzo

Un amministratore crea l'articolo nella scheda **Articoli**, poi il suo prezzo nel
[listino](/manuale/funzioni/clienti-e-pagamenti/listino/), con il tipo **Sottoprodotto**. Ogni
voce di listino di un sottoprodotto ha la sua aliquota IVA: senza, la vendita è rifiutata. Il
programma non propone un'aliquota: va decisa con il commercialista.

### Creare un articolo

1. Nella scheda **Articoli** premi **Nuovo articolo**.
2. Scrivi il **Codice** e il **Nome**, per esempio "Nocciolino sacco 20 kg".
3. Scegli il **Tipo**: **Nocciolino** oppure **Altro sottoprodotto solido**.
4. Indica il **Peso del sacco** in kg, al massimo con 3 decimali.
5. Lascia spuntato **Attivo**.
6. Lascia la **Classificazione** su **Da verificare** finché non hai verificato le condizioni di
   legge (vedi sotto).
7. Premi **Salva**. Compare "Articolo ... salvato."

Codice e peso del sacco non cambiano più dopo il primo movimento ("Non cambia: l'articolo ha
movimenti."). Per un articolo non più in uso premi **Modifica** e togli la spunta da **Attivo**:
la colonna **Attivo** mostra **No** e l'articolo non si vende più.

:::note
Sansa e acque di vegetazione non si gestiscono come articoli: hanno i loro codici SIAN (G e TG) e,
per lo spandimento, la comunicazione al sindaco con il preavviso delle regole regionali, mai meno
di 30 giorni (L. 574/1996 art. 3). Un articolo di tipo **Altro sottoprodotto solido** con il nome
di sansa o acque è rifiutato.
:::

### Classificare un articolo

1. Nella scheda **Articoli** premi **Modifica** sull'articolo.
2. Scegli la **Classificazione**:
   - **Sottoprodotto verificato**, dopo aver verificato le condizioni dell'art. 184-bis e la voce
     dell'Allegato X;
   - **Rifiuto**, se non è un sottoprodotto: l'articolo non si vende più;
   - **Da verificare**, finché la verifica non è fatta.
3. Scrivi la **Nota (scheda tecnica o parere)**: il campo compare quando cambi la
   classificazione. Servono almeno 10 caratteri, con il riferimento alla scheda tecnica o al
   parere del consulente.
4. Premi **Salva**.

L'articolo mostra "Classificato da ... il ..." con la nota. Finché un articolo attivo è **Da
verificare**, le schede del nocciolino mostrano l'avviso "Prima di venderlo come combustibile
verifica che sia un sottoprodotto (art. 184-bis)." con la riga "Da verificare: ...", che elenca i
codici degli articoli.

## Registrare la produzione

1. Nella scheda **Giacenza**, sull'articolo, premi **Produzione**. Si apre **Movimento di ...**.
2. Indica i **Sacchi**, un numero intero. Il programma ricorda il peso di un sacco e mostra i kg.
3. Se la produzione è di un giorno passato, cambia la **Data**.
4. Il **Motivo** è facoltativo.
5. Premi **Registra**. Compare "Movimento registrato."

La giacenza mostra i sacchi e i kg di ogni articolo attivo. La tabella **Movimenti** mostra i
movimenti dell'articolo scelto in **Articolo**: **Produzione**, **Vendita**, **Rettifica in
entrata**, **Rettifica in uscita**, **Storno**.

## Rettificare la giacenza

Se la conta dei sacchi non torna con la giacenza:

1. Nella scheda **Giacenza** premi **Rettifica** sull'articolo. Si apre **Movimento di ...**, con
   **Rettifica in uscita** già scelta.
2. In **Movimento** lascia **Rettifica in uscita** oppure scegli **Rettifica in entrata**.
3. Indica i **Sacchi** e, se serve, la **Data**.
4. Scrivi il **Motivo**, almeno 10 caratteri.
5. Premi **Registra**.

La giacenza non scende mai sotto zero: una rettifica in uscita oltre la giacenza è rifiutata con
"Giacenza insufficiente: disponibili ... sacchi."

## Stornare un movimento

I movimenti non si modificano né si cancellano: un errore si storna.

1. Nella tabella **Movimenti** premi **Storna** sul movimento sbagliato. Si apre **Storno del
   movimento**.
2. Leggi il riepilogo: "... di ... sacchi di ...: lo storno registra il movimento opposto."
3. Scrivi il **Motivo**, almeno 10 caratteri, e conferma con **Storna**. Compare "Movimento
   stornato."

Il movimento resta, segnato **Stornato**, e nasce lo **Storno** opposto. Uno storno non si storna:
registra un nuovo movimento. I movimenti di una vendita si stornano stornando la vendita.

## Registrare una vendita

La vendita è pagata al momento: la vendita a credito non è prevista.

1. Nella scheda **Vendite** premi **Nuova vendita**.
2. Scegli il **Cliente**, se c'è. Senza cliente vale il prezzo non soci; un cliente socio paga il
   prezzo soci.
3. Scegli l'**Articolo** e indica i **Sacchi**. L'elenco mostra solo gli articoli attivi e non
   classificati **Rifiuto**. Il programma mostra il prezzo a sacco del listino in vigore alla data
   della vendita, l'IVA, il totale e di cui IVA.
4. Controlla la **Data della vendita**.
5. Scegli il **Metodo**: **Contanti**, **POS**, **Bonifico**, **Assegno** o **Altro**. Il
   **Riferimento** è facoltativo.
6. Nel **Documento fiscale** scegli:
   - **Documento commerciale**, emesso dal registratore telematico, con matricola, numero e data;
   - **Fattura**, solo con il cliente indicato;
   - **Collega documento esistente**, un documento già registrato;
   - **Documento da emettere**, con il **Motivo per cui il documento è da emettere**.
7. Premi **Registra la vendita**.

Compare "Vendita di ... registrata." I sacchi escono dalla giacenza. Se il documento è da
emettere compare anche "Senza documento fiscale: resta un punto aperto in Riconciliazione."
Nell'elenco le vendite senza cliente compaiono come **Cliente di passaggio**; gli importi sono IVA
inclusa.

Il programma può chiedere una conferma prima di salvare, in **Conferma la vendita**:

- l'articolo è **Da verificare** e la regola chiede la conferma dell'ufficio;
- il cliente ha altri contanti nei giorni vicini alla vendita e, con questa, raggiunge il limite del
  contante: compare "I contanti dello stesso cliente dal … al … raggiungono la soglia (… su …):
  possibile frazionamento, conferma con una nota.". Le date sono il primo e l'ultimo giorno della
  finestra intorno alla data della vendita. Scrivi una nota e premi **Conferma e registra**.

<!-- screenshot: sottoprodotti-vendita | /byproducts?tab=sales | office | La nuova vendita di nocciolino con prezzo, IVA e documento fiscale -->

![La nuova vendita di nocciolino con prezzo, IVA e documento fiscale](../../../../assets/screenshot/sottoprodotti-vendita.png)

### Collegare il documento dopo la vendita

1. Nella scheda **Vendite** attiva **Solo senza documento** per vedere le vendite con il badge
   **Documento da emettere**.
2. Premi **Collega documento** sulla vendita. Si apre **Documento fiscale della vendita**.
3. Indica il documento emesso, nuovo o esistente.
4. Premi **Collega**. Compare "Documento collegato."

Il punto della [riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/) si
chiude. Lo stesso collegamento si fa dalla pagina della riconciliazione.

### Stornare una vendita

Lo fanno gli amministratori, per una vendita sbagliata.

1. Nella scheda **Vendite** premi **Storna** sulla vendita.
2. Leggi "Vendita del ... di ...: i sacchi tornano in giacenza, il documento fiscale resta."
3. Scrivi il **Motivo dello storno**, almeno 3 caratteri, e conferma con **Storna**.

La vendita compare **Stornata** e i sacchi tornano in giacenza. Il documento fiscale collegato
resta: se non ha altro, apre un punto in riconciliazione. Per annullarlo segui
[Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/).

## Il riepilogo delle vendite

La scheda **Riepilogo** mostra i sacchi e i kg di nocciolino venduti per periodo, contando solo
le vendite non stornate. Serve per un'eventuale registrazione manuale, se l'ICQRF la richiederà.

1. Indica **Dal** e **Al**. Il programma propone la campagna in corso fino a oggi.
2. In **Raggruppa** scegli **Per mese** o **Per giorno**.
3. In **Tipo** lascia **Nocciolino**, oppure scegli **Altro sottoprodotto solido** o **Tutti**.

La riga del totale riporta "Dal ... al ...: ... sacchi, ... kg, ...".

## Regole e controlli

- **Sottoprodotto o rifiuto.** Il nocciolino è un sottoprodotto solo se valgono tutte le
  condizioni dell'art. 184-bis c. 1 del D.Lgs. 152/2006: nasce da un processo che non ha come
  scopo primario quel prodotto; il suo utilizzo è certo; si usa direttamente, senza trattamenti
  diversi dalla normale pratica industriale; l'utilizzo è legale. Il DM 264/2016 indica come
  provarle (scheda tecnica, dichiarazione di conformità). Altrimenti è un rifiuto.
- Come combustibile deve rientrare tra le biomasse dell'Allegato X alla parte V del D.Lgs.
  152/2006 (parte II, sezione 4). La voce va verificata con il consulente ambientale.
- La vendita di un articolo da verificare segue la regola **Vendita di un articolo da
  verificare** delle Regole amministrative, scheda **Sottoprodotti**: **Avviso**, **Conferma
  dell'ufficio** (predefinita) o **Blocco**. Un articolo classificato **Rifiuto** non si vende mai.
- **Il documento fiscale.** Fattura alle imprese, documento commerciale del registratore
  telematico ai privati (D.Lgs. 127/2015 art. 2). Una fattura richiede il cliente: per un cliente
  di passaggio usa il documento commerciale. Con la regola **Documento fiscale dell'incasso** su
  **Obbligatorio** (valore predefinito, scheda **Crediti e incassi** delle Regole amministrative) una vendita
  senza documento richiede il motivo per cui è da emettere.
- **L'IVA.** L'aliquota del nocciolino non è verificata: non si presume il 10 % per analogia con
  la legna né il 22 % per analogia con il pellet. Ogni voce di listino ha la sua aliquota, decisa
  con il commercialista. Gli importi della vendita sono IVA inclusa e ogni riga conserva la sua
  aliquota.
- **Il contante.** Un pagamento in contanti da 5.000 € in su è rifiutato (D.Lgs. 231/2007 art.
  49), controllato sull'importo lordo. Per un cliente noto il programma somma anche i suoi
  incassi, le sue vendite di sottoprodotti e le sue vendite al banco in contanti nei giorni prima e
  dopo la data della vendita (il valore predefinito è 7, regola **Finestra dei contanti frazionati (giorni)**):
  se insieme raggiungono il limite chiede una conferma con nota, perché il limite vale "anche
  frazionato".
- **Il prezzo.** Viene dal listino in vigore alla data della vendita. Senza una voce per
  l'articolo la vendita è rifiutata ("Nessun prezzo di listino per questo articolo alla data della
  vendita.").
- **Il registro SIAN.** Il nocciolino non entra nel registro: la guida SIAN non ha codici per il
  nocciolino. Se la separazione e la vendita del nocciolino siano un movimento di sansa è una
  domanda aperta all'ICQRF.
- **Senza rete.** Produzioni, vendite e storni richiedono la connessione al server.

## Problemi frequenti

**"La voce del listino non ha la sua aliquota IVA."** Un amministratore indica l'aliquota sulla
voce del sottoprodotto nel [listino](/manuale/funzioni/clienti-e-pagamenti/listino/).

**"Vendita bloccata: l'articolo non è verificato come sottoprodotto."** La regola è **Blocco** e
l'articolo è **Da verificare**. Un amministratore lo classifica, oppure cambia la regola.

**"Contanti non ammessi da ... in su: usa un altro metodo."** L'importo lordo raggiunge il limite
del contante. Scegli **POS**, **Bonifico** o **Assegno**.

**"Una fattura richiede il cliente: indicalo nella vendita."** Hai scelto **Fattura** senza
cliente. Indica il cliente oppure usa il documento commerciale.

**"I movimenti di una vendita si stornano stornando la vendita."** Il movimento è di una vendita:
chiedi a un amministratore di stornare la vendita.

**La scheda Giacenza dice "Nessun articolo".** Nessun articolo è stato creato. Un amministratore
lo crea nella scheda **Articoli**, poi il suo prezzo nel listino.

## Vedi anche

- [Sansa e acque di vegetazione](/manuale/funzioni/sottoprodotti/sansa-e-acque/)
- [Spandimento](/manuale/funzioni/sottoprodotti/spandimento/)
- [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
- [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)

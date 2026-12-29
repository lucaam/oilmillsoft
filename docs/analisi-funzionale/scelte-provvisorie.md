<!-- Generato da strumenti/fascicolo.mjs --riepiloghi: non modificare a mano, si riscrive. -->

# Scelte provvisorie da confermare

Sono le cose che il programma fa in un certo modo perché qualcuno ha dovuto decidere prima di poterle chiedere al titolare: gli sviluppatori (le scelte 1-28 di `piano-ripresa.md` §4), il parere di rilascio, o un pacchetto di correzioni. Ciascuna ha una domanda nel fascicolo del titolare. Se la risposta è «va bene», la regola perde la dicitura «scelta provvisoria»; altrimenti diventa una modifica (vedi [README](README.md#dalla-revisione-alla-modifica)).

## Nei casi d'uso (71)

| Regola | Che cosa fa oggi il programma | Domanda (per chi) |
|---|---|---|
| [UC-CLI-02](casi-uso/clienti/UC-CLI-02-unire-clienti.md)/R26 | QR e PIN delle ricevute già stampate per il doppione continuano a funzionare: la scheda pubblica e l'area cliente mostrano il numero del cliente tenuto. | D9 (Titolare, Ufficio) |
| [UC-CON-02](casi-uso/conferimento/UC-CON-02-validare-correggere-pesata.md)/R16 | Con le funzioni della cooperativa accese, la pesata di un socio attivo senza una scelta esplicita segue la «Consegna del socio di default»: con «Conferimento» diventa conto proprio alla validazione. Le funzioni sono spente all'inizio. | D6 (Titolare) |
| [UC-CON-06](casi-uso/conferimento/UC-CON-06-prenotazione-online.md)/R1 | All'inizio la prenotazione online è spenta: la pagina dice «La prenotazione online non è attiva: contatta il frantoio.» | D1 (Titolare) |
| [UC-CON-06](casi-uso/conferimento/UC-CON-06-prenotazione-online.md)/R13 | «Conferma» su «Codice al contatto» (all'inizio): parte un codice di 6 cifre per SMS, se c'è il telefono e l'SMS è attivo, altrimenti per email. | D2 (Titolare) |
| [UC-CON-06](casi-uso/conferimento/UC-CON-06-prenotazione-online.md)/R16 | Oltre 300 codici al giorno in tutto, o 6 per lo stesso recapito, non parte nessun codice: conferma l'ufficio. | D5 (Titolare) |
| [UC-CON-06](casi-uso/conferimento/UC-CON-06-prenotazione-online.md)/R22 | In «Automatica», un recapito con 2 o più assenze vede «Confermata» come gli altri, ma la prenotazione resta trattenuta per l'ufficio, che la conferma o la annulla; i suoi kg occupano lo slot. | D3 (Titolare) |
| [UC-PRP-01](casi-uso/conto-proprio/UC-PRP-01-acquistare-olive.md)/R6 | Senza contratto compare «Nessun contratto scritto con il fornitore per questa consegna (D.Lgs. 198/2021 art. 3).» e va confermato con un motivo prima di valorizzare. | D2 (Titolare) |
| [UC-PRP-01](casi-uso/conto-proprio/UC-PRP-01-acquistare-olive.md)/R35 | Riga SIAN: A1 per un fornitore italiano, A2 dell'Unione Europea, A3 extra UE; AP per le olive proprie. Una riga per pesata. | D4 (Amministrazione) |
| [UC-PRP-02](casi-uso/conto-proprio/UC-PRP-02-molitura-conto-proprio.md)/R3 | Una partita del frantoio raccoglie le olive di **un solo fornitore**: «Una partita conto proprio raccoglie le olive di un solo fornitore.» | D1 (Titolare, Molitura) |
| [UC-PRP-02](casi-uso/conto-proprio/UC-PRP-02-molitura-conto-proprio.md)/R15 | Riga SIAN di default: un B3 con olive, olio, botte e categoria «in attesa di classificazione». | D2 (Amministrazione) |
| [UC-PRP-04](casi-uso/conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)/R4 | L'olio «in attesa di classificazione» non si vende: «L'olio della botte è in attesa di classificazione: non si vende (guida SIAN v6 p. 56).» Non c'è conferma che lo permetta. | D9 (Titolare) |
| [UC-PRP-04](casi-uso/conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)/R12 | In una «Vendita» l'acquirente e il «Destinatario diverso» non possono essere consumatori finali: un cliente con «Regime IVA» «Privato» o senza partita IVA è rifiutato, sotto il suo campo, con «È un consumatore finale: l'olio sfuso non gli si vende.». Non esce olio e non nasce nessuna riga SIAN. Deposito presso terzi e altra sede non hanno questo controllo. | D2 (Titolare) |
| [UC-PRP-04](casi-uso/conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)/R13 | Al «Banco» invece lo sfuso non si vende mai al consumatore finale: «Lo sfuso non si vende al consumatore finale (Reg. UE 2022/2104 art. 4).» | D9 (Titolare) |
| [UC-PRP-04](casi-uso/conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)/R29 | Un acquirente, o un «Destinatario diverso», con partita IVA ma senza «Codice soggetto SIAN» nella scheda chiede una conferma con motivo: «L'acquirente non risulta un operatore dell'olio: conferma che lo rivende o lo confeziona.» Il sistema non la chiede per un operatore dell'olio senza codice SIAN, ma la scheda del cliente non ha la voce per segnarlo. | D2 (Titolare), D7 (Ufficio, Amministrazione) |
| [UC-PRP-04](casi-uso/conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)/R30 | Per un acquirente fuori dall'Italia, nell'Unione Europea o extra UE, la fattura suggerita è «Fattura esterna (emessa fuori dal gestionale)», senza le scadenze TD01 e TD24: «Emessa la fattura, registrala in Documenti fiscali › Nuovo documento.» Il DDT resta il documento delle righe S2 o S3. | D6 (Amministrazione) |
| [UC-PRP-04](casi-uso/conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)/R31 | Le uscite di sfuso verso un'altra sede del frantoio (S4) o in deposito presso terzi (S5) non controllano se il destinatario è un consumatore finale: l'olio resta del frantoio, non è una vendita. | D8 (Titolare) |
| [UC-CTR-04](casi-uso/controllo/UC-CTR-04-regole-soglie.md)/R16 | Una nuova versione di una soglia la aggiungono il Titolare e l'Amministrazione. | D1 (Titolare), D4 (Titolare, Amministrazione) |
| [UC-COO-01](casi-uso/cooperativa/UC-COO-01-libro-soci.md)/R1 | Le funzioni della cooperativa sono spente di default: ogni registrazione è rifiutata con «Le funzioni della cooperativa sono spente (Regole amministrative, Cooperativa).» | D1 (Titolare) |
| [UC-COO-03](casi-uso/cooperativa/UC-COO-03-liquidazione.md)/R20 | Prezzo deliberato «Imponibile, IVA in aggiunta»: al socio spetta valore × (1 + aliquota). | D3 (Titolare) |
| [UC-COO-03](casi-uso/cooperativa/UC-COO-03-liquidazione.md)/R23 | Con il «Regime IVA della cooperativa» «Non indicato» si applica la compensazione al socio in regime speciale, con un avviso. | D9 (Titolare, Amministrazione) |
| [UC-COO-03](casi-uso/cooperativa/UC-COO-03-liquidazione.md)/R26 | Ogni pagamento a un socio, con «La cooperativa per conto del socio», crea la bozza TD01 serie AS: totale = pagamento, IVA scorporata. | D4 (Amministrazione) |
| [UC-COO-04](casi-uso/cooperativa/UC-COO-04-ristorni-prevalenza.md)/R16 | La ritenuta si toglie dalla parte a capitale: le quote del socio crescono del netto, che il riparto mostra in «A capitale, netto». La parte in denaro si paga intera. | D3 (Titolare, Amministrazione) |
| [UC-COO-04](casi-uso/cooperativa/UC-COO-04-ristorni-prevalenza.md)/R23 | Prevalenza: il periodo è l'esercizio sociale, dal giorno 1 del mese indicato per dodici mesi (con 7: dal 1/7 al 30/6). | D5 (Titolare) |
| [UC-FIS-01](casi-uso/fatture/UC-FIS-01-fattura-elettronica.md)/R3 | Serie predefinite: A per le fatture immediate e le note di credito, D per le fatture differite, AF per le autofatture, AS per le fatture per conto dei soci. | D2 (Amministrazione) |
| [UC-FIS-01](casi-uso/fatture/UC-FIS-01-fattura-elettronica.md)/R8 | La data predefinita della fattura immediata delle partite è il giorno dell'ultimo incasso delle partite; anche la consegna dell'olio della molenda conta come incasso. Senza incassi è il giorno della consegna dell'olio, altrimenti quello della fine della molitura. | D1 (Amministrazione) |
| [UC-FIS-01](casi-uso/fatture/UC-FIS-01-fattura-elettronica.md)/R9 | Se l'ultima fattura della serie ha una data più tarda, la data predefinita diventa quella, con l'avviso «Datata come l'ultima fattura della serie…». Vale anche per l'ultima fattura dichiarata del programma usato prima (R48). La causale riporta allora le date degli incassi. | D1 (Amministrazione) |
| [UC-FIS-02](casi-uso/fatture/UC-FIS-02-documento-commerciale-rt.md)/R1 | Il gestionale non stampa e non trasmette nulla: l'operatore riporta i dati del documento stampato dal registratore. | D1 (Titolare) |
| [UC-MOL-04](casi-uso/molitura/UC-MOL-04-registrare-molitura.md)/R22 | Con «Blocco della modifica libera» = «Al completamento della molitura», una partita completata con olio non accetta più «Modifica litri» né «Riapri molitura»: l'olio cambia solo con la correzione (vedi [UC-MOL-05](UC-MOL-05-correggere-olio.md)). | D4 (Titolare) |
| [UC-MOL-05](casi-uso/molitura/UC-MOL-05-correggere-olio.md)/R24 | La correzione è l'unica via per cambiare l'olio dopo il completamento, finché vale «Blocco della modifica libera» = «Al completamento della molitura». | D5 (Titolare, Molitura) |
| [UC-MOL-06](casi-uso/molitura/UC-MOL-06-campagna-numerazione.md)/R14 | I lotti del confezionato si numerano per anno solare del confezionamento, con il «Formato del lotto» «L{yy}-{nnnn}»: un lotto del gennaio 2027 è «L27-0001» anche se la campagna è la 2026/27. | D2 (Titolare) |
| [UC-OLI-01](casi-uso/olio/UC-OLI-01-consegnare-olio.md)/R17 | Alla restituzione immediata il sistema non prepara un DDT. | D5 (Titolare, Ufficio) |
| [UC-OLI-02](casi-uso/olio/UC-OLI-02-molenda.md)/R12 | Senza una botte del frantoio la consegna con molenda è rifiutata: «Le regole richiedono una botte del frantoio per la molenda.» Con l'impostazione spenta resta l'avviso da confermare «Molenda senza botte». | D2 (Titolare, Ufficio) |
| [UC-OLI-04](casi-uso/olio/UC-OLI-04-autoconsumo-fascicolo.md)/R12 | Un cliente senza profilo nella campagna, con fascicolo «Presente» o «Verificato» nella campagna precedente, risulta «Da riconfermare» e conta come fascicolo valido. Vale per una sola campagna. | D1 (Titolare, Amministrazione) |
| [UC-PAG-01](casi-uso/pagamenti/UC-PAG-01-listino.md)/R13 | All'inizio i prezzi del listino sono IVA inclusa: sono gli importi che il cliente paga. Con «IVA esclusa», crediti, incassi e portale aggiungono l'IVA di ogni voce. | D1 (Titolare) |
| [UC-PAG-01](casi-uso/pagamenti/UC-PAG-01-listino.md)/R14 | Una voce senza «Aliquota IVA» usa l'aliquota di default, oggi il 4 %. | D2 (Titolare, Amministrazione) |
| [UC-PAG-01](casi-uso/pagamenti/UC-PAG-01-listino.md)/R18 | Una voce «Sottoprodotto» deve indicare l'articolo e una propria aliquota IVA: quella di default, dell'olio, non vale. Senza aliquota: «Indica l'aliquota IVA della voce: per sottoprodotti e prodotti finiti non vale quella di default.» | D10 (Titolare, Amministrazione) |
| [UC-PAG-01](casi-uso/pagamenti/UC-PAG-01-listino.md)/R23 | Su un listino in uso le voci dei sottoprodotti e del prodotto finito si aggiungono, si cambiano e si eliminano ancora: «Nuova voce» offre solo questi due tipi, e «Modifica» compare solo su queste voci. | D4 (Titolare) |
| [UC-PRO-01](casi-uso/prodotto/UC-PRO-01-confezionamento.md)/R20 | L'olio in attesa di classificazione si confeziona solo dopo la conferma «Confermo il confezionamento dell'olio in attesa di classificazione». | D3 (Titolare) |
| [UC-PRO-01](casi-uso/prodotto/UC-PRO-01-confezionamento.md)/R23 | Le confezioni sono etichettate (TL) se non si dice altrimenti; spento, sono senza etichetta (TL1). Vale per i lotti dei clienti: il modulo dei lotti del frantoio parte sempre da etichettato. | D2 (Titolare, Ufficio) |
| [UC-PRO-01](casi-uso/prodotto/UC-PRO-01-confezionamento.md)/R32 | Il lotto segue il «Formato del lotto», all'inizio L{yy}-{nnnn}: L, l'anno a due cifre, un trattino e il progressivo a quattro cifre (L26-0007). | D1 (Titolare) |
| [UC-PRO-02](casi-uso/prodotto/UC-PRO-02-ddt.md)/R37 | Le restituzioni immediate di olio senza deposito non hanno DDT, e la causale proposta parla sempre di «conto deposito». | D3 (Titolare) |
| [UC-PRO-02](casi-uso/prodotto/UC-PRO-02-ddt.md)/R39 | Un lotto del frantoio «in attesa di classificazione» non va in un DDT di vendita: «Il lotto … è in attesa di classificazione: non si vende né si regala finché non è classificato.» Il numero del DDT non si consuma. Le altre categorie non si controllano: un lotto diventato lampante con la classificazione ([UC-PRO-01](UC-PRO-01-confezionamento.md) R21) si vende con il DDT. | D7 (Titolare) |
| [UC-PRO-03](casi-uso/prodotto/UC-PRO-03-etichette.md)/R8 | Il programma non contiene nessuna dicitura di legge: senza un testo attivo per la categoria del lotto e per la sua origine, l'etichetta completa non si stampa. | D4 (Titolare) |
| [UC-PRO-03](casi-uso/prodotto/UC-PRO-03-etichette.md)/R28 | Il biologico richiede il codice dell'organismo di controllo e il logo UE caricato (immagine PNG o JPEG). Il logo si stampa alto 9 mm con il codice e il luogo di coltivazione preso dall'origine («Agricoltura Italia», «Agricoltura UE», …). | D8 (Titolare) |
| [UC-PRO-03](casi-uso/prodotto/UC-PRO-03-etichette.md)/R31 | Con l'acidità si stampano i valori massimi previsti alla TMC di tutti e cinque i parametri, scritti per il lotto. Ne manca uno: la stampa è rifiutata. | D7 (Titolare) |
| [UC-PRO-03](casi-uso/prodotto/UC-PRO-03-etichette.md)/R45 | La TMC proposta è il giorno del confezionamento più 18 mesi, solo nel confezionamento dell'olio del frantoio. Nel confezionamento per un cliente il campo è vuoto e facoltativo. | D1 (Titolare), D2 (Titolare, Ufficio) |
| [UC-PRO-04](casi-uso/prodotto/UC-PRO-04-magazzino-confezionato.md)/R3 | La TMC è proposta a 18 mesi dal giorno del confezionamento; si può cambiare o cancellare. | D10 (Titolare) |
| [UC-PRO-04](casi-uso/prodotto/UC-PRO-04-magazzino-confezionato.md)/R4 | Il modulo propone sempre «Etichettato (L)», anche se nelle regole del confezionamento la proposta è spenta. | D1 (Titolare) |
| [UC-PRO-04](casi-uso/prodotto/UC-PRO-04-magazzino-confezionato.md)/R5 | Un olio DOP/IGP non si confeziona senza etichetta (L1). | D1 (Titolare) |
| [UC-PRO-04](casi-uso/prodotto/UC-PRO-04-magazzino-confezionato.md)/R6 | Un lotto «In attesa di classificazione» si registra solo dopo «Conferma e registra». | D11 (Titolare) |
| [UC-PRO-04](casi-uso/prodotto/UC-PRO-04-magazzino-confezionato.md)/R18 | Un lotto «in attesa di classificazione» non si vende (né al banco né con DDT) e non si regala: «Il lotto … è in attesa di classificazione: non si vende né si regala finché non è classificato.» Esce come punto vendita aziendale, rottura e svuotamento, e rientra come reso. La riga del lotto è segnata «In attesa di classificazione» e il modulo dei movimenti non offre «Omaggio» né «Vendita con DDT». | D3 (Titolare), D11 (Titolare) |
| [UC-PRO-05](casi-uso/prodotto/UC-PRO-05-vendita-banco.md)/R2 | Lo sfuso non si vende mai al consumatore: «Lo sfuso non si vende al consumatore finale (Reg. UE 2022/2104 art. 4).» | D10 (Titolare, Banco) |
| [UC-PRO-05](casi-uso/prodotto/UC-PRO-05-vendita-banco.md)/R3 | Un lotto in attesa di classificazione non si vende mai, neppure con una conferma, e non compare tra i prodotti; l'olio lampante neppure. Quando l'olio della sua botte viene classificato extra vergine o vergine, il lotto prende la categoria e si vende ([UC-PRO-01](UC-PRO-01-confezionamento.md) R21). | D10 (Titolare, Banco) |
| [UC-PRO-05](casi-uso/prodotto/UC-PRO-05-vendita-banco.md)/R26 | S0 settimanale per lotto (da lunedì a domenica): data la domenica, da registrare entro il sabato dopo. In alternativa una S0 per giorno e lotto, o per ogni vendita. | D2 (Amministrazione) |
| [UC-QUA-01](casi-uso/qualita/UC-QUA-01-analisi-classificazione.md)/R34 | Un parametro chimico della categoria non riportato chiede una conferma con un motivo; con «Blocca» è rifiutato. | D3 (Titolare) |
| [UC-QUA-01](casi-uso/qualita/UC-QUA-01-analisi-classificazione.md)/R36 | Un campione di partita, se nella botte c'era altro olio o sono arrivati altri carichi, chiede una conferma con un motivo; con «Blocca» è rifiutato. | D4 (Titolare), D5 (Titolare) |
| [UC-QUA-02](casi-uso/qualita/UC-QUA-02-estratto-a-freddo.md)/R4 | I punti di misura sono «Pasta in gramola», «Ingresso decanter», «Pressa», «Acqua di processo». Se «Punti di misura che contano» è vuoto, contano tutte le letture, acqua di processo compresa. | D4 (Titolare, Molitura) |
| [UC-SIA-01](casi-uso/sian/UC-SIA-01-bozze-dagli-eventi.md)/R12 | La molenda va sempre in una botte del frantoio: senza botte la consegna non si registra. | D5 (Titolare) |
| [UC-SIA-01](casi-uso/sian/UC-SIA-01-bozze-dagli-eventi.md)/R23 | Conto proprio: si crea una riga A1 per ogni pesata. | D6 (Titolare, Amministrazione) |
| [UC-SIA-01](casi-uso/sian/UC-SIA-01-bozze-dagli-eventi.md)/R24 | Conto proprio: la molitura crea un B3 (olive e olio insieme), oppure B0 più B2 se così è impostato; l'olio DOP/IGP ha sempre B3 ([UC-PRP-02](../conto-proprio/UC-PRP-02-molitura-conto-proprio.md)). | D6 (Titolare, Amministrazione) |
| [UC-SIA-01](casi-uso/sian/UC-SIA-01-bozze-dagli-eventi.md)/R27 | Banco: l'olio confezionato del frantoio venduto al banco crea una S0 per lotto e per settimana, datata la domenica ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). | D7 (Titolare, Amministrazione) |
| [UC-SIA-02](casi-uso/sian/UC-SIA-02-rivedere-confermare.md)/R3 | Dopo il completamento della molitura l'olio non si modifica più liberamente, solo con la correzione dell'olio. | D3 (Titolare) |
| [UC-SIA-03](casi-uso/sian/UC-SIA-03-classificare-olio.md)/R18 | L'olio «in attesa di classificazione» non si vende: né sfuso, né al banco, né con un DDT di vendita, né come omaggio. Per un lotto del frantoio il sistema risponde «Il lotto … è in attesa di classificazione: non si vende né si regala finché non è classificato.» | D4 (Titolare) |
| [UC-SIA-03](casi-uso/sian/UC-SIA-03-classificare-olio.md)/R19 | Confezionare olio «in attesa di classificazione» chiede una conferma ([UC-PRO-01](../prodotto/UC-PRO-01-confezionamento.md)). | D4 (Titolare) |
| [UC-SIA-03](casi-uso/sian/UC-SIA-03-classificare-olio.md)/R28 | Un lotto del frantoio «in attesa» si può comunque passare a un punto vendita, rompere, svuotare in botte o ricevere come reso: nel «Magazzino» sono le sole uscite offerte. | D4 (Titolare) |
| [UC-SIA-06](casi-uso/sian/UC-SIA-06-controlli.md)/R21 | «Campi DOP/IGP»: una riga DOP/IGP ha i suoi campi (raccolta, molitura, annata; per il confezionato capacità e contrassegni; il certificato dopo la certificazione). | D3 (Titolare) |
| [UC-SOT-01](casi-uso/sottoprodotti/UC-SOT-01-nocciolino.md)/R17 | Ogni voce di listino del nocciolino ha la sua aliquota IVA, senza un'aliquota di partenza: una voce senza aliquota non si salva e non si vende («La voce del listino non ha la sua aliquota IVA»). | D4 (Amministrazione) |
| [UC-SOT-01](casi-uso/sottoprodotti/UC-SOT-01-nocciolino.md)/R32 | Su un listino già usato da addebiti chiusi molitura e servizi non si cambiano più, ma il prezzo del nocciolino sì: la voce «Sottoprodotto» si aggiunge, si cambia e si toglie anche lì. La pagina lo dice: «Sottoprodotti e prodotti finiti restano modificabili.» | D7 (Amministrazione) |
| [UC-SOT-02](casi-uso/sottoprodotti/UC-SOT-02-sansa.md)/R21 | La bozza della sansa del cliente nasce senza codice (TG3 o TG9 suggeriti): il codice lo sceglie l'amministratore prima di confermarla. | D5 (Amministrazione) |
| [UC-SOT-03](casi-uso/sottoprodotti/UC-SOT-03-acque-vegetazione.md)/R26 | Calo, misura, travaso e uscita come rifiuto li registra anche l'ufficio. La «Giacenza iniziale» la registra solo chi può rettificare, come quella della sansa: per gli altri non compare tra i tipi di movimento. | D7 (Titolare) |
| [UC-SOT-04](casi-uso/sottoprodotti/UC-SOT-04-spandimento.md)/R17 | Senza relazione tecnica allegata il sistema chiede «Confermo l'invio senza la relazione tecnica allegata» prima di segnarla inviata. | D2 (Titolare, Amministrazione) |

## Nelle impostazioni (26)

| ID | Impostazione | Valore iniziale | Casi d'uso |
|---|---|---|---|
| AUT9 | «Blocco della modifica libera» | «Al completamento della molitura» · scelta provvisoria (n. 2) | UC-MOL-04, UC-MOL-05 |
| GIA4 | «La molenda va sempre in una botte del frantoio» | Sì · scelta provvisoria (n. 3) | UC-OLI-02, UC-OLI-01 |
| CRE12 | «Prezzi del listino» | «IVA inclusa» · scelta provvisoria (n. 1) | UC-PAG-01, UC-PAG-02, UC-PAG-03, UC-FIS-01, UC-PRO-05, UC-SOT-01 |
| CNF1 | «Formato del lotto» | «L{yy}-{nnnn}», per esempio L26-0001 per il primo lotto del 2026 · scelta provvisoria (n. 6) | UC-PRO-01, UC-QUA-03 |
| CNF7 | «Confezioni etichettate per default (TL)» | Sì · scelta provvisoria (n. 7) | UC-PRO-01, UC-PRO-03 |
| QUA12 | «Parametro chimico mancante nell'analisi» | «Chiedi una conferma» · scelta provvisoria (n. 14) | UC-QUA-01 |
| QUA13 | «Campione della partita in una botte con altri carichi» | «Chiedi una conferma» · scelta provvisoria (n. 15) | UC-QUA-01 |
| QUA14 | «Punti di misura che contano» | nessuno spuntato: contano tutte le letture · scelta provvisoria (n. 16) | UC-QUA-02 |
| FAT2 | «Adattatore del registratore telematico» | manuale: l'operatore riporta i dati del documento stampato · scelta provvisoria (n. 12 e n. 27) | UC-FIS-02, UC-PRO-05 |
| PRP1 | «Partite conto proprio» | «Un solo fornitore per partita» · scelta provvisoria (n. 21) | UC-PRP-02, UC-MOL-01 |
| PRP2 | «Codici della molitura conto proprio» | «B3 (olive e olio insieme)» · scelta provvisoria (n. 21) | UC-PRP-02, UC-SIA-01 |
| PRP3 | «Righe A1» | «Un A1 per pesata» · scelta provvisoria (n. 21) | UC-PRP-01, UC-SIA-01 |
| PRP4 | «Consegna senza contratto scritto» | «Conferma con motivo» · scelta provvisoria (n. 21) | UC-PRP-01 |
| PRP6 | «Vendita di olio in attesa di classificazione» | «Blocco» · scelta provvisoria (n. 22) | UC-PRP-04 |
| COO1 | «Funzioni della cooperativa» | «Spente» · scelta provvisoria (n. 24) | UC-COO-01, UC-COO-02, UC-COO-03, UC-COO-04 |
| COO7 | «Fattura del conferimento» | «La cooperativa per conto del socio» · scelta provvisoria (n. 24) | UC-COO-03 |
| COO10 | «IVA del prezzo deliberato» | «Imponibile, IVA in aggiunta» · scelta provvisoria (n. 24) | UC-COO-03 |
| COO11 | «Regime IVA della cooperativa» | «Non indicato» · scelta provvisoria (n. 24) | UC-COO-03 |
| COO12 | «Mese di inizio dell'esercizio sociale» | 7 (luglio, come la campagna) · scelta provvisoria (n. 24) | UC-COO-04, UC-COO-03 |
| PRE1 | «Prenotazione online» | «Spenta» · scelta provvisoria (n. 25) | UC-CON-05 |
| PRE2 | «Conferma» | «Codice al contatto» · scelta provvisoria (n. 25) | UC-CON-05 |
| ETI1 | «TMC proposta» | 18 mesi dal confezionamento · scelta provvisoria (n. 26) | UC-PRO-03, UC-PRO-01 |
| BAN2 | «Periodo della S0» | «Settimanale per lotto» · scelta provvisoria (n. 27) | UC-PRO-05, UC-SIA-01 |
| MOL10 | (non presente nell'interfaccia) resa minima dell'avviso | 8 % · scelta provvisoria (parere di rilascio) | UC-MOL-04 |
| MOL11 | (non presente nell'interfaccia) resa massima dell'avviso | 30 % · scelta provvisoria (parere di rilascio) | UC-MOL-04 |
| ARC5 | (non presente nell'interfaccia) come le pesate entrano in una partita | «Stesso giorno» · scelta provvisoria (parere di rilascio §1) | UC-MOL-01, UC-CON-02 |

## Nelle correzioni in arrivo (3)

Scelte già prese per correzioni non ancora nel rilascio: la regola si scriverà quando il codice entra.

| Domanda | Testo | Per chi |
|---|---|---|
| [UC-FIS-02](casi-uso/fatture/UC-FIS-02-documento-commerciale-rt.md)/D7 | Con la correzione in arrivo, dai «Documenti fiscali» il documento di una vendita al banco si potrà solo stornare per un errore di registrazione: la vendita tornerà «documento da registrare», e l'annullo fiscale si farà solo dal banco. Va bene, o anche l'errore di registrazione va corretto solo dal banco? | Amministrazione, Titolare |
| [UC-PRO-01](casi-uso/prodotto/UC-PRO-01-confezionamento.md)/D12 | Con la correzione in arrivo, se l'origine di un lotto manca varrà l'origine predefinita delle Regole solo se la botte la giustifica: un'origine DOP/IGP su una botte non certificata sarà rifiutata. Confermi? | Titolare |
| [UC-SIA-03](casi-uso/sian/UC-SIA-03-classificare-olio.md)/D8 | I lotti confezionati prima dell'ultimo carico della botte non prendono da soli la categoria della classificazione (X6); con la correzione in arrivo la classificazione li segnalerà con un avviso. Come vanno classificati: con un'analisi propria, con la categoria della botte di allora, o in un altro modo? | Titolare, Amministrazione |

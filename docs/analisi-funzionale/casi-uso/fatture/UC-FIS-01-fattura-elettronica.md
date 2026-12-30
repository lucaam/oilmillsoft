---
id: UC-FIS-01
titolo: Emettere una fattura elettronica
area: Fatture elettroniche e registratore telematico
attori: [Ufficio, Amministrazione]
revisori: [Amministrazione]
stato: da revisionare
versione: 6
aggiornato: 2026-12-30
codice: 8b5bf8ac
---

# UC-FIS-01 · Emettere una fattura elettronica

## In breve
Il gestionale prepara la fattura elettronica di ciò che il frantoio fattura: partite molite, vendite di sottoprodotti, olio sfuso, righe scritte a mano, autofatture. La fattura nasce come **bozza senza numero**; quando è giusta si genera: prende il numero della serie e il file XML.

Il gestionale **non invia nulla** allo SdI: l'ufficio scarica il file e lo carica a mano sul portale Fatture e Corrispettivi dell'Agenzia delle Entrate o su quello dell'intermediario. Ricevute, scarti, note di credito e copia di cortesia sono in [UC-FIS-03](UC-FIS-03-ricevute-note-credito.md).

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): prepara le bozze, genera, scarica e segna come inviate le fatture, tranne quelle per conto dei soci.
- **Amministratori**: fatturano una partita già certificata da un altro documento; cambiano le regole della fatturazione; seguono le fatture per conto dei soci (serie AS) e ne attivano o disattivano la serie (R54); dichiarano da quale numero continua la numerazione del programma usato prima.
- Tablet della molitura, mulettista e utenti in sola lettura non vedono la pagina «Fatture elettroniche».
- Fattura immediata entro 12 giorni dall'incasso; fattura differita entro il 15 del mese dopo.

## Prima di iniziare
- I dati fiscali del frantoio sono completi: ragione sociale, partita IVA, regime fiscale, sede (indirizzo, CAP, comune, provincia), in Impostazioni › «Dati del frantoio per la fattura elettronica» ([UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md)).
- I dati del cliente sono completi, nella sua scheda › «Fattura elettronica»: nome o ragione sociale, codice fiscale o partita IVA, indirizzo, CAP, comune, provincia, e il codice destinatario o la PEC.
- Per le partite: gli addebiti sono chiusi ([UC-PAG-02](../pagamenti/UC-PAG-02-addebiti-partita.md)) e ogni voce del listino diversa dalla molitura ha la sua aliquota IVA ([UC-PAG-01](../pagamenti/UC-PAG-01-listino.md)).

## Come si svolge
1. L'ufficio apre «Fatture elettroniche» e sceglie «Nuova fattura».
2. In «Che cosa fatturi» sceglie l'origine: «Partite», «Vendita sottoprodotti», «Libera», «Autofattura molenda», «Vendita di sfuso» o «Autofattura acquisti».
3. Sceglie il cliente e che cosa fatturargli. Le partite già in un'altra fattura sono segnate, con il collegamento a quella fattura.
4. Sceglie il tipo, «Fattura» (immediata) o «Fattura differita», e se vuole la data, la serie, la modalità e la scadenza di pagamento e la «Causale». Data e serie vuote prendono i valori predefiniti.
5. Con «Crea la bozza» il sistema calcola righe, riepilogo IVA, bollo e mostra gli avvisi.
6. Sulla bozza si possono cambiare l'intestazione e le descrizioni delle righe. Se gli addebiti della partita sono cambiati, «Aggiorna dall'origine» rifà le righe. «Ricontrolla» ripete i controlli.
7. «Genera la fattura» chiede conferma: la fattura prende il numero e il file, e da quel momento non si modifica più. L'opzione «Collega gli incassi delle partite» è accesa.
8. L'ufficio scarica il file con «Scarica XML», oppure ne sceglie più di uno nell'elenco e usa «Scarica ZIP», e lo carica sul portale.
9. Poi sceglie «Segna come inviata», con l'«Identificativo SdI» mostrato dal portale se lo ha.
10. Quando arriva la ricevuta dello SdI la importa ([UC-FIS-03](UC-FIS-03-ricevute-note-credito.md)).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Partite di più giorni dello stesso mese | Si sceglie «Fattura differita»: va nella serie D e porta nella causale numero e data di ogni partita. |
| V2 | Vendita di sansa o nocciolino | Origine «Vendita sottoprodotti»: una vendita del cliente ancora senza documento fiscale, con le aliquote fissate nella vendita. |
| V3 | Vendita di olio sfuso del frantoio | Origine «Vendita di sfuso»: fattura immediata, o differita con il DDT di ogni vendita ([UC-PRP-04](../conto-proprio/UC-PRP-04-vendere-olio-sfuso.md)). |
| V4 | Una fattura che non viene da un'altra pagina | Origine «Libera»: l'ufficio scrive le righe, con aliquota per riga e, per una differita di beni, il DDT di ogni riga. |
| V5 | Olio della molenda ceduto da un produttore agricolo esonerato | «Autofattura molenda»: il frantoio emette la fattura al posto del produttore, sempre immediata, nella serie AF ([UC-OLI-02](../olio/UC-OLI-02-molenda.md)). |
| V6 | Olive o olio comprati da un produttore esonerato | «Autofattura acquisti», nella serie AF ([UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md)). Propone solo gli acquisti: mai i conferimenti dei soci né le olive proprie. |
| V7 | Pagamento a un socio della cooperativa | La fattura per conto del socio nasce dal pagamento, nella serie AS ([UC-COO-03](../cooperativa/UC-COO-03-liquidazione.md)), solo se quella serie è attiva (R53). La vedono solo gli amministratori (R46). |
| V8 | Il cliente del banco chiede la fattura | La bozza nasce dal banco e rimanda al documento commerciale ([UC-FIS-02](UC-FIS-02-documento-commerciale-rt.md), [UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)). Nell'elenco ha l'origine «Vendita al banco» (R52). |
| V9 | La partita è già certificata da un altro documento (per esempio importato dal gestionale precedente) | Solo un amministratore può emettere comunque la fattura, scrivendo il «Motivo per emettere comunque la fattura». |
| V10 | Cliente privato senza codice destinatario né PEC | La fattura va al codice 0000000 e bisogna consegnargli la copia di cortesia ([UC-FIS-03](UC-FIS-03-ricevute-note-credito.md)). |
| V11 | Nell'anno il frantoio ha già emesso fatture con un altro programma | Prima della prima fattura della serie, un amministratore dichiara l'ultimo numero e la sua data in Impostazioni › «Dati del frantoio per la fattura elettronica» › «Riprendi la numerazione» (R48). |
| V12 | Cliente estero | La fattura non si genera: si fa con il programma del commercialista o dell'intermediario e si registra in «Documenti fiscali» (R34). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Una bozza non ha numero: eliminarla con «Elimina la bozza» non lascia buchi nella numerazione. | Automatico |
| R2 | Il numero si assegna alla generazione: progressivo per serie e per anno, l'anno della data della fattura. Se la generazione fallisce il numero non si consuma. | Calcolo |
| R3 | Serie predefinite: A per le fatture immediate e le note di credito, D per le fatture differite, AF per le autofatture, AS per le fatture per conto dei soci. | Calcolo · scelta provvisoria |
| R4 | Cambiando il tipo, la serie predefinita segue il nuovo tipo; una serie scelta a mano resta. | Calcolo |
| R5 | Dal gestionale non si creano le serie e non se ne cambia nulla, salvo l'attivazione della serie AS (R54): si sceglie solo tra quelle attive che numerano quel tipo di documento. | Blocco · cambiata il 30/12/2026 |
| R6 | La data della fattura non può essere futura. | Blocco |
| R7 | In una serie la data non può precedere quella dell'ultima fattura dello stesso anno: l'ultima numerata nel gestionale o, se non ce ne sono ancora, l'ultima dichiarata del programma usato prima (R48). Il messaggio è «La data precede quella dell'ultima fattura della serie (…): scegli una data da quel giorno in poi, o un'altra serie.» | Blocco · cambiata il 29/12/2026 |
| R8 | La data predefinita della fattura immediata delle partite è il giorno dell'ultimo incasso delle partite; anche la consegna dell'olio della molenda conta come incasso. Senza incassi è il giorno della consegna dell'olio, altrimenti quello della fine della molitura. | Calcolo · scelta provvisoria |
| R9 | Se l'ultima fattura della serie ha una data più tarda, la data predefinita diventa quella, con l'avviso «Datata come l'ultima fattura della serie…». Vale anche per l'ultima fattura dichiarata del programma usato prima (R48). La causale riporta allora le date degli incassi. | Avviso · scelta provvisoria · cambiata il 29/12/2026 |
| R10 | La data predefinita si calcola quando si crea la bozza e non si aggiorna da sola: se intanto si genera una fattura della serie con una data più tarda, la bozza si blocca per R7 e la data va corretta a mano. | Blocco |
| R11 | La data predefinita della fattura differita è il giorno dell'ultima operazione fatturata (partita o DDT), mai dopo oggi. | Calcolo |
| R12 | Una fattura differita riguarda solo operazioni del mese della sua data: un'operazione di un altro mese blocca la generazione. | Blocco |
| R13 | In una fattura differita ogni riga di beni (tutto ciò che non è il servizio di una partita) deve indicare il suo DDT. | Blocco |
| R14 | Le altre fatture (righe libere, sottoprodotti, sfuso immediata, banco, autofatture) con la data vuota prendono il giorno della generazione. | Calcolo |
| R15 | Una fattura immediata di partite generata oltre 12 giorni dopo il primo incasso (o dopo la data della fattura, se è prima) mostra «Fattura in ritardo: … giorni dall'effettuazione …». Si può generare lo stesso. | Avviso |
| R16 | Per le fatture immediate di sottoprodotti, sfuso, banco, righe libere e per l'autofattura della molenda i 12 giorni si contano dalla data della fattura, non dalla vendita o dalla consegna: con la data vuota (il giorno della generazione) l'avviso non compare mai. | Avviso |
| R17 | Una fattura differita generata dopo il 15 del mese successivo alla sua data mostra «Fattura differita in ritardo: il termine era il …». | Avviso |
| R18 | Si fatturano solo partite dalla molitura in poi e con gli addebiti chiusi: «Chiudi gli addebiti della partita prima di fatturarla.» | Blocco |
| R19 | Le partite di una fattura sono di un solo cliente; al massimo 200 partite o 200 righe per fattura. | Blocco |
| R20 | Una partita già in un'altra fattura, anche in bozza, non si fattura di nuovo, finché quella non è annullata dopo uno scarto o stornata da una nota di credito consegnata. Vale anche per le vendite. | Blocco |
| R21 | Una partita già certificata da un altro documento fiscale si fattura solo da un amministratore, con un motivo di almeno 10 caratteri. | Permesso |
| R22 | Una partita del conto proprio non si fattura: «Una partita conto proprio non si fattura al cliente.» | Blocco |
| R23 | Le righe delle partite hanno gli importi IVA inclusa del riepilogo della partita, molenda compresa per il suo valore: la causale dice che il corrispettivo è regolato in parte con olio (permuta). Le righe a zero non entrano. | Calcolo |
| R24 | Con gli importi IVA inclusa l'IVA si scorpora per aliquota: imponibile = lordo × 100 ÷ (100 + aliquota), al centesimo; IVA = lordo − imponibile. Il totale della fattura è quanto paga il cliente. | Calcolo |
| R25 | L'aliquota predefinita (4 %) vale solo per la molitura: un'altra voce delle partite senza aliquota blocca la fattura. | Blocco |
| R26 | Una voce delle partite ad aliquota zero blocca la fattura: per le partite non si può indicare la natura IVA. | Blocco |
| R27 | Nelle righe libere i prezzi sono IVA inclusa o esclusa come i «Prezzi del listino»; ogni riga ha la sua aliquota; la natura IVA (N1…N7) si indica solo, e sempre, con l'aliquota zero. | Calcolo · configurabile |
| R28 | Se le righe con natura N1, N2.1, N2.2, N3.5 o N4 superano 77,47 €, la fattura porta il bollo virtuale di 2,00 €, con l'avviso «Imposta di bollo virtuale di 2,00 €». | Calcolo |
| R29 | Con «Addebita il bollo al cliente» acceso la fattura ha in più la riga «Rimborso imposta di bollo» di 2,00 €, natura N1. | Calcolo · configurabile |
| R30 | Le autofatture non hanno mai il bollo. | Calcolo |
| R31 | Se mancano dati del cliente la fattura non si genera: «Dati del cliente incompleti: mancano …». Il CAP ha 5 cifre, la provincia 2 lettere. | Blocco |
| R32 | Il codice destinatario ha 7 caratteri, lettere maiuscole e cifre. Senza codice si usa la PEC; senza entrambi la fattura va al codice 0000000. | Blocco |
| R33 | Una partita IVA o un codice fiscale con la cifra di controllo sbagliata dà solo un avviso. | Avviso |
| R34 | Le fatture a clienti esteri e alla pubblica amministrazione non si generano. Per un cliente estero il messaggio indica l'altra strada: «I clienti esteri non sono gestiti qui: registra la fattura come documento esterno in Documenti fiscali.» Per la pubblica amministrazione: «Le fatture alla pubblica amministrazione non sono gestite.» | Blocco · cambiata il 29/12/2026 |
| R35 | Se mancano dati fiscali del frantoio nessuna fattura si genera: «Mancano dati fiscali del frantoio nelle impostazioni: …». | Blocco |
| R36 | Sulla bozza righe e cliente si cambiano solo nelle fatture libere; nelle altre le righe vengono dall'origine e si rifanno con «Aggiorna dall'origine». | Blocco |
| R37 | Una fattura generata non si modifica più: si annulla con una nota di credito, o si corregge e si reinvia dopo uno scarto. | Blocco |
| R38 | Alla generazione il file viene controllato secondo le regole dello SdI in vigore quel giorno (versione 1.2.3 fino al 10/1/2027, 1.2.4 dall'11/1/2027): se non le rispetta la fattura non si genera. Il controllo usa una copia delle regole scritta nel programma, non il file ufficiale dello SdI. | Blocco |
| R39 | Alla generazione nasce il documento fiscale della fattura, collegato alle sue partite. Con «Collega gli incassi delle partite» acceso documenta anche gli incassi senza documento ripartiti solo su quelle partite. | Automatico |
| R40 | Una fattura generata o inviata non certifica ancora nulla: certifica partite e incassi solo quando lo SdI la consegna o la mette a disposizione. | Automatico |
| R41 | Finché una partita è in una fattura, anche in bozza, i suoi addebiti non si riaprono: prima si elimina la bozza o si storna la fattura. | Blocco |
| R42 | Si segna come inviata solo una fattura generata e non ancora inviata. L'identificativo SdI è facoltativo: lettere e cifre, fino a 40. | Blocco |
| R43 | Un archivio ZIP contiene al massimo 500 fatture, già generate. | Blocco |
| R44 | Si emettono solo fatture immediate, fatture differite e note di credito: non le fatture d'acconto. | Blocco |
| R45 | Per una vendita di sottoprodotti si può scegliere «Fattura differita», ma la generazione si blocca sempre per R13: le righe della vendita non portano il DDT. | Blocco |
| R46 | Le fatture per conto dei soci, cioè quelle nate dal pagamento a un socio, qualunque sia la loro serie, le vedono e le gestiscono solo gli amministratori, come libro soci e liquidazioni. Per l'ufficio non esistono: non compaiono nell'elenco e i filtri non gli propongono né la serie AS né l'origine «Per conto del socio»; la serie AS non è tra le serie e non ha un numero di partenza (R48); non sono negli archivi ZIP né tra i «Documenti fiscali», e un incasso o una vendita di sottoprodotti che ne indica il documento riceve «Documento fiscale non trovato.»; non si possono sostituire ([UC-FIS-03](UC-FIS-03-ricevute-note-credito.md) R36); i loro eventi non sono nel «Registro attività»; la loro ricevuta dello SdI non si importa («Nessuna fattura generata con il file …»). Non è un'impostazione. | Permesso · scelta provvisoria · cambiata il 29/12/2026 |
| R47 | Ogni serie riparte da 1 a ogni anno: senza un numero di partenza (R48) la prima fattura della serie nel gestionale è la numero 1 dell'anno. | Calcolo · cambiata il 29/12/2026 |
| R48 | Per ogni serie e anno un amministratore può dichiarare l'ultimo numero e la data della fattura emessa con il programma usato prima, con un motivo da 10 a 300 caratteri. La data è di quell'anno e non è futura. Si fa in Impostazioni › «Dati del frantoio per la fattura elettronica» › «Riprendi la numerazione» › «Ultimo documento di una serie», per l'anno precedente, quello in corso o il successivo; con «0» la serie riparte da 1. | Permesso · cambiata il 29/12/2026 |
| R49 | Con il numero di partenza la prima fattura del gestionale prende il numero successivo: dichiarata la 57, la prima è la 58. | Calcolo |
| R50 | Il numero di partenza si cambia solo finché la serie non ha fatture numerate in quell'anno; dopo: «La serie ha già fatture emesse nell'anno: il suo punto di partenza non si cambia più.» | Blocco |
| R51 | Il progressivo del nome dei file per lo SdI un amministratore lo può portare avanti, con un motivo, per proseguire quello del programma usato prima. Non torna mai indietro: «Il progressivo di invio non torna indietro: indicane uno dopo …» Si fa nella stessa pagina di R48, in «Progressivo dei file per lo SdI», che mostra anche il nome del prossimo file. | Blocco · cambiata il 29/12/2026 |
| R52 | Nell'elenco e nella scheda la fattura chiesta da una vendita al banco ha l'origine «Vendita al banco», e il filtro «Origine» permette di cercarle. | Registro |
| R53 | La serie AS numera solo le fatture per conto dei soci: non è mai proposta per un'altra fattura, neppure a un amministratore, e sceglierla è rifiutato («La serie dei soci numera solo le fatture per conto dei soci: scegli un'altra serie.»). La bozza di una fattura per conto del socio propone solo la serie AS. Se la serie AS non è attiva, la fattura per conto del socio non nasce: il pagamento al socio si registra con un avviso, e la fattura è rifiutata («La serie dei soci (AS) non è attiva: va attivata tra le serie delle fatture elettroniche.»). | Blocco · scelta provvisoria · cambiata il 30/12/2026 |
| R54 | La serie AS la attiva o la disattiva solo un amministratore (chi vede le liquidazioni dei soci), con un motivo da 10 a 200 caratteri; all'inizio è attiva. Le altre serie non si attivano né si disattivano: «Da qui si attiva solo la serie dei soci (AS).» Oggi nessuna pagina offre questo comando. | Permesso |

## Esempio
**Scorporo** (R24). Partita n. 57 con addebiti chiusi: molitura 312,00 € al 4 %, lavaggio 24,40 € al 22 %.

| Aliquota | Lordo | Imponibile | IVA |
|---|---|---|---|
| 4 % | 312,00 € | 312,00 × 100 ÷ 104 = 300,00 € | 12,00 € |
| 22 % | 24,40 € | 24,40 × 100 ÷ 122 = 20,00 € | 4,40 € |
| Totale | 336,40 € | 320,00 € | 16,40 € |

**Data** (R8, R9, R15). La partita è pagata in contanti il 3/12 e l'olio della molenda è consegnato il 5/12. L'ultima fattura della serie A è la A/41 del 10/12. La bozza creata il 12/12 prende la data 10/12, con l'avviso; la causale dice «Date di effettuazione delle operazioni: 03/12/2026, 05/12/2026». Generata il 16/12, mostra «Fattura in ritardo: 13 giorni dall'effettuazione della partita 57 del 03/12/26, il termine è 12.»

**Bollo** (R28, R29). Una riga libera con natura N2.2 di 77,47 €: nessun bollo. Di 77,48 €: bollo virtuale 2,00 €. Con «Addebita il bollo al cliente» acceso il totale diventa 79,48 €.

**Numero di partenza** (R48, R49, R7). Il frantoio passa al gestionale ad aprile 2027. Con il programma di prima l'ultima fattura immediata è la 57 del 28/3/2027. Prima di generare la prima fattura, un amministratore dichiara per la serie A del 2027 il numero 57 del 28/3/2027. La prima fattura generata è la A/58 e non può avere una data prima del 28/3/2027.

## Che cosa resta registrato
- La fattura con tipo, serie, numero, data, cliente, righe, riepilogo IVA, bollo, stato e chi l'ha creata e generata.
- Il file XML di ogni generazione, con la sua impronta, conservato nel gestionale.
- Il documento fiscale della fattura, visibile tra i documenti fiscali ([UC-PAG-05](../pagamenti/UC-PAG-05-documenti-fiscali.md)), con le partite e gli incassi collegati.
- Nel «Registro attività»: creazione, modifiche ed eliminazione della bozza, generazione, invio, archivi ZIP scaricati, il motivo di chi emette comunque una fattura già certificata.
- Nel «Registro attività», con il motivo: «Punto di partenza della numerazione impostato» (R48) e «Progressivo d'invio allo SdI impostato» (R51).
- Nel «Registro attività», con il motivo e lo stato prima e dopo: l'attivazione o la disattivazione della serie AS (R54).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Adattatore della fattura elettronica» (Regole amministrative › Fatturazione elettronica) | manual_xml_v1 | Il file si scarica e si carica a mano: non ce n'è un altro |
| «Addebita il bollo al cliente» (Regole amministrative › Fatturazione elettronica) | spento | R29 |
| «Prezzi del listino» (Regole amministrative › Crediti e incassi) | IVA inclusa | Righe libere (R27) |
| «Fattura della vendita di sfuso» (Regole amministrative › Conto proprio) | Chiedi | Tipo proposto per lo sfuso (V3) |
| «ALI-COMP nelle fatture» (Regole amministrative › Conto proprio) | No | Fatture dello sfuso per il frantoio in regime speciale |
| «Autofattura differita mensile» (Regole amministrative › Conto proprio) | No | Resta «No» e non si cambia («Non ancora disponibile.»): le autofatture sono sempre immediate |
| Soglie di legge (Regole amministrative › Conformità › «Soglie di legge») | 12 giorni; il 15 del mese; 77,47 €; 2,00 €; aliquota 4 % | R15, R17, R28, R25 |

## Casi d'uso collegati
- [UC-FIS-03 · Ricevute dello SdI, scarti e note di credito](UC-FIS-03-ricevute-note-credito.md): il seguito della fattura generata.
- [UC-FIS-02 · Documenti commerciali del registratore telematico](UC-FIS-02-documento-commerciale-rt.md): l'alternativa alla fattura per i privati e il banco.
- [UC-PAG-02 · Addebiti della partita](../pagamenti/UC-PAG-02-addebiti-partita.md) e [UC-PAG-03 · Incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md): che cosa si fattura e che cosa si collega.
- [UC-PAG-06 · Riconciliare](../pagamenti/UC-PAG-06-riconciliazione.md): le partite non certificate.
- [UC-PRO-02 · Emettere un DDT](../prodotto/UC-PRO-02-ddt.md): il DDT che serve alla fattura differita di beni.
- [UC-CTR-05 · Archivio dei documenti](../controllo/UC-CTR-05-archivio-documenti.md): dove stanno i file.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Oggi la fattura di una partita la datate al giorno dell'incasso o al giorno in cui la preparate? Va bene che, se c'è già una fattura con data più tarda, il sistema usi quella data? | Amministrazione | È una scelta provvisoria (R8, R9), da confermare anche con il commercialista. |
| D2 | Va bene una serie D separata per le fatture differite, o usate un'altra numerazione? Vi servono altre serie? | Amministrazione | Le serie sono fisse (R3, R5): una nuova serie oggi la aggiunge solo chi sviluppa. |
| D3 | Fatturate sansa o nocciolino con fattura differita e DDT a fine mese? | Amministrazione | Oggi la differita di una vendita di sottoprodotti non si genera mai (R45). |
| D4 | Avete servizi delle partite senza IVA (esenti o fuori campo) da mettere in fattura? | Amministrazione | Una voce ad aliquota zero blocca la fattura delle partite (R26). |
| D5 | Volete l'avviso di ritardo anche per le fatture di sottoprodotti, sfuso, banco e righe libere? | Amministrazione | Oggi l'avviso c'è solo per le partite (R15, R16). |
| D6 | Fatturate acconti prima della molitura o del ritiro? | Amministrazione, Titolare | Le fatture d'acconto non si emettono (R44). |
| D7 | Il bollo di 2 € lo addebitate al cliente o lo paga il frantoio? | Amministrazione | Oggi lo paga il frantoio (R29 spento). |
| D8 | Avete clienti esteri o enti pubblici a cui fatturare? Per un cliente estero va bene fare la fattura con il programma del commercialista o dell'intermediario e registrarla poi in «Documenti fiscali»? | Ufficio, Amministrazione | Il gestionale non le genera e per i clienti esteri il messaggio indica questa strada (R34). |
| D9 | Il programma ora fa così: l'impostazione «Autofattura differita mensile» resta «No» e non si può accendere («Non ancora disponibile.»). Va bene? Vi serve l'autofattura mensile (differita) per i produttori esonerati? | Amministrazione | Prima si poteva accendere, ma non faceva nulla. |
| D10 | Il programma ora fa così (R46): le fatture per conto dei soci le vedono solo gli amministratori, e l'ufficio non le trova né tra le fatture né tra i documenti fiscali. Va bene? | Titolare | La modifica ha scelto la soluzione più riservata, la stessa delle liquidazioni dei soci. |
| D11 | Il programma ora fa così (R48-R51): prima della prima fattura dell'anno, un amministratore dichiara per ogni serie l'ultimo numero e la data del programma usato prima, e può portare avanti il progressivo dei file. Va bene? Avrete già emesso fatture nello stesso anno con un altro programma, per esempio Fatture in Cloud? | Titolare, Amministrazione | Senza il numero di partenza i numeri si ripeterebbero (R47). |
| D12 | Vi basta che le fatture dei soci seguano chi vede le liquidazioni, o vi serve poterle affidare a qualcuno dell'ufficio senza fargli vedere le liquidazioni? | Titolare | Non c'è un'impostazione separata per queste fatture (R46). |
| D13 | Il programma ora fa così (R46, R53): le fatture per conto dei soci si nascondono a chi non vede le liquidazioni per la loro origine, qualunque serie, anche tra i documenti fiscali e nel «Registro attività»; la serie AS numera solo quelle e, se non è attiva, la fattura del socio non nasce e il pagamento resta con un avviso. Va bene? | Titolare, Amministrazione | È una scelta provvisoria. Prima contava la serie: senza la serie AS la fattura del socio finiva in un'altra serie, visibile all'ufficio, e un'autofattura nella serie AS spariva per chi l'aveva fatta. |
| D14 | Il programma ora fa così (R54): la serie AS la attiva o la disattiva un amministratore, con un motivo, ma oggi nessuna pagina offre il comando, e il messaggio che compare quando è spenta dice di attivarla «tra le serie delle fatture elettroniche». Chi deve attivarla, e dopo quale verifica con il commercialista? Dove vi aspettate di trovare il comando? | Titolare, Amministrazione | La serie dei soci è attiva all'inizio, ma la sua descrizione dice «da verificare» con il commercialista; spenta, la fattura per conto del socio non nasce (R53). |

<!-- tecnico -->
## Riferimenti tecnici
- Bozze: `apps/backend/oilmill/services/einvoicing/drafts.py` (`create`, `update`, `refresh`, `delete`; `_partita_lines`, `_free_lines`, `_sale_lines`, `_bulk_sale_lines`, `_purchase_lines` (candidati di `_purchase_candidates` solo `OliveIntake.KIND_PURCHASE`, 31eb1180), `_retail_sale_lines`, `_self_invoice_line`; `default_date`, `default_immediate_date`, `default_deferred_date`, `date_after_effettuazione`; `series_for`, `default_series`; `check_partite_free`, `live_invoices`; `apply_amounts`). `MAX_LINES = 200`.
- Generazione e invio: `services/einvoicing/issue.py` (`checks`, `generate`, `mark_sent`, `export_zip`, `_term_start`, `deferred_deadline`, `date_before_previous`, `_create_fiscal_document`, `_link`); importi `amounts.py` (`scorporo`, `reprice`, `allocate`, `stamp_duty_base`); parti `parties.py` (`customer_party`, `mill_party`, `channel`, `is_public_administration`: codice di 6 caratteri); schema `tables.schema_for` (`SCHEMA_124_FROM = 2027-01-11`), validazione `schema.py`; adattatore `manual.py` (`manual_xml_v1`), file `IT<IdCodice>_<progressivo base 36>.xml` (`fatturapa.file_name`).
- Viste: `apps/backend/oilmill/views/einvoicing.py` (`/api/v1/einvoices/…`, `_actions`, `fields_require(ADMINS, "override_reason")`); capability `einvoice.issue` (STAFF), `einvoice.void` (ADMINS), `einvoicing.policy` (ADMINS); UI `einvoice.override` (ADMINS).
- Serie: `EInvoiceSeries` (migrazioni 0093 A e AF, 0108 D, 0122 AS, attiva per default); `GET /einvoices/series/` e, solo per la AS, `PATCH /einvoices/series/AS/` `{is_active, reason}` (e3f4054f: `SeriesDetailView`, `views/einvoicing.py:574`, `capability(cooperative.settlement)`; `drafts.set_series_active` riga 178, motivo `reason_text` 10-200, audit `cooperative.member_series_changed` con `before`/`after`; un'altra serie 409 `series_not_editable`; risposta `_series_body`, riga 555). Nessuna pagina chiama la PATCH (X11).
- Numero di partenza (f86b32a): `services/einvoicing/starts.py` (`series_start`, `set_series_start` riga 67, `last_declared`, `progressive`, `set_progressive`; `REASON_MAX_LENGTH = 300`, `MAX_START_NUMBER`; serie `DDT` per i DDT), `Counter.start_number`, `start_date`, `start_reason`, `start_set_by`, `start_set_at` (migrazione 0135); `numbering.allocate` non scende sotto `start_number` (`services/numbering.py:32`), `drafts.last_of_series` (`drafts.py:1074`) per `date_before_previous` e `default_immediate_date`. Viste `NumberingStartView`, `ProgressiveView` (`views/einvoicing.py:669-702`, `GET/PUT /api/v1/numbering/start/` e `/numbering/progressive/`, `einvoicing.policy` ADMINS, lettura STAFF). Codici 400 `invalid_series`, `invalid_year`, `invalid_number`, `start_date_outside_year`, `invalid_progressive`, `progressive_not_increasing`; 409 `series_in_use`. Audit `einvoice.series_start_set`, `einvoice.progressive_set`. UI (dbd2bf1a): `features/einvoicing/NumberingDrawer.jsx` (`REASON_MAX = 300`, progressivo `^[0-9A-Z]{5}$`, numero fino a 7 cifre, anni precedente, corrente e successivo, serie attive di `GET /einvoices/series/` più `DDT_SERIES`), aperto da «Riprendi la numerazione» in `MillEInvoiceDataPanel.jsx` solo con `einvoicing.policy` e in rete (`OnlineOnly`, 7e6c68c6); testi `einvoicing.numbering.*`, senza «fatture» per la serie DDT (e42aa5a3).
- Serie AS (e72d7a4, 9f05bcd): una sola regola, `einvoicing.common.sees_member_invoices` (riga 32, cc065eeb: `source` `member_settlement`, qualunque serie, con `cooperative.settlement`, ADMINS, `permissions.py:99`). `views/einvoicing.visible(user)` (riga 255) esclude `SOURCE_MEMBER_SETTLEMENT` in elenco, dettaglio, azioni, XML, ZIP e ricevute (404 `not_found`, 404 `receipt_einvoice_not_found`, 400 `invalid_id`); `supplier_payment_id` con `fields_require(CAPABILITIES["cooperative.settlement"])`; `drafts.publish` manda `einvoice.updated` solo ai gruppi per utente dei titolari. Documenti fiscali: `views/credits.visible_documents` (riga 597) con `einvoicing.common.visible_fiscal_documents` (riga 38); `credits._existing_document` e `byproducts._existing_document` rispondono 400 `document_not_found` per un documento nascosto, collegamenti, storno e conferma 404 `not_found` (5f42aa1c). `starts._series` dà 400 `invalid_series` per la AS a chi non vede le fatture dei soci (5f42aa1c). Audit: `services/audit.visible_events` nasconde gli eventi della fattura, del suo documento e del pagamento al socio (d54ca920). Serie riservata: `drafts.series_for` (riga 155) 400 `member_series_reserved {field: series}` fuori da `member_settlement` e la AS mai predefinita (b67d5a1f); `cooperative_settlement._invoice_body` 409 `member_series_missing {series}` senza la AS attiva (riga 1006; il testo del server dice da e3f4054f che un amministratore la attiva tra le serie delle fatture elettroniche), avviso `member_invoice_not_created {reason: member_series_missing}` sul pagamento (riga 1074, cc065eeb). `SeriesView` (`views/einvoicing.py:567`) toglie la AS senza `cooperative.settlement` e marca `member_settlement` (6ea73e46, b67d5a1f). UI (800b1373): `seriesForSource` (`einvoicingApi.js:65`) legge `member_settlement` della serie, e `NewEInvoiceFlyout.jsx:184` e `EInvoiceFlyout.jsx:374` offrono la AS solo alla fattura `member_settlement`, e a lei solo la AS; `MEMBER_SERIES` non c'è più; testo `einvoicing.codes.member_series_reserved`. `member_series_missing` si legge in `cooperative.errors.member_series_missing` (21df1790), anche nell'avviso del pagamento (`cooperativeModel.js:65`). Filtri (7bd69222, 3facdec7, 800b1373): `EInvoicesList.jsx` toglie `MEMBER_SOURCES` dall'«Origine» (riga 42) senza `cooperative.settlement`; le serie del filtro sono quelle che il server dà.
- Cliente estero (603bf0b): `issue.FOREIGN_CUSTOMER` (`issue.py:47`), errore `foreign_customer_not_supported` in `_parties`, prima dei contatori; UI `einvoicing.codes.foreign_customer_not_supported`.
- Soglie: `INVOICE_ISSUE_DAYS` 12, `DEFERRED_INVOICE_DAY` 15, `BOLLO_THRESHOLD` 77.47, `BOLLO_AMOUNT` 2.00 (migrazione 0093), `DEFAULT_VAT_RATE` 4; nature con bollo N1, N2.1, N2.2, N4 (0101) e N3.5 (0109), `verified=False`.
- Policy: `einvoice_adapter`, `bollo_charged_to_customer` (sezione `einvoicing`); `bulk_sale_invoice_mode`, `einvoice_ali_comp`, `self_invoice_deferred` (sezione `own_account`; solo `off` da 5b5361a, migrazioni 0141 e 0142, 400 `invalid_policy` su `on`); `price_list_vat_mode` (sezione `credits`).
- UI: `apps/web-ui/src/pages/EInvoicesPage.jsx`, `features/einvoicing/NewEInvoiceFlyout.jsx`, `EInvoiceFlyout.jsx` (badge dell'origine, riga 402), `EInvoicesList.jsx` (filtro «Origine» da `LIST_SOURCES`, riga 185; pagine del server sulla `DataTable` condivisa, 2ce12dd9; le fatture scelte per lo ZIP sono quelle della pagina mostrata, con la `selection` della `DataTable`, c29a59c8, e cambiando pagina la scelta si azzera), `FreeLinesEditor.jsx`, `EInvoicingPolicyPanel.jsx`, `MillEInvoiceDataPanel.jsx`, `CustomerEInvoicePanel.jsx`; `einvoicingApi.js` (`SOURCES`, `MEMBER_SOURCES`, `seriesForSource`, `RETAIL_SOURCES`, `LIST_SOURCES` righe 57-68, 48dab3de); `features/purchases/OwnAccountPolicyPanel.jsx` mostra `self_invoice_deferred` fisso a `off` (`FIXED`, riga 18, 55e16089); etichette `einvoicing.*` (`einvoicing.sources.retail_sale` «Vendita al banco»).
- Test: `apps/backend/oilmill/tests/test_einvoicing.py`, `test_einvoicing_invariants.py` (F-2, F-3), `test_einvoicing.py`, `test_einvoicing_ui_gaps.py`, `test_numbering_start.py`; E2E `tests/e2e/einvoices.spec.js`.
- Specifiche: `docs/specs/parere-ondata-g.md` §3 (WG-F); scelte provvisorie 1, 18, 19 in `docs/piano-ripresa.md` §4; punto aperto «data di default» in §6. Domande per il commercialista (piano §7): data della TD01 (Circ. 14/E/2019), serie D, acconti TD02, bollo N3.5, aliquote dei servizi.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R45 | La UI offre «Fattura differita» per una vendita di sottoprodotti, ma `_sale_lines` non mette il DDT e le righe non sono modificabili: `deferred_requires_ddt` sempre (il test F-3 lo conferma). La specifica (§3.2) prevede la TD24 con i DDT per sansa e nocciolino. | Collegare il DDT della vendita alle righe, oppure non offrire TD24 per `byproduct_sale`; da decidere con D3. |
| X2 | R26 | `PriceListItem` non ha la natura IVA: una voce a 0 % blocca la fattura delle partite con `vat_nature_required` senza rimedio. | Aggiungere la natura alla voce di listino, se D4 dice che servono voci esenti. |
| X3 | R16 | `_term_start` usa la data della fattura quando non ci sono partite (e per ogni `self_invoice`): `invoice_late` non scatta per sottoprodotti, sfuso, banco, libere e autofattura molenda datate al giorno della generazione, anche se la vendita è di mesi prima. | Usare la data della vendita o della consegna come effettuazione; da decidere con D5. |
| X4 | Impostazioni | `self_invoice_deferred` è nella sezione `own_account` e nella UI, ma nessun servizio lo legge; `create` rifiuta una autofattura che non sia TD01. **Risolta in 5b5361a il 29/12/2026** (interfaccia 55e16089): l'impostazione resta solo «No», il server rifiuta «Sì» e la pagina mostra il campo bloccato con «Non ancora disponibile.». Scarto: il campo resta visibile, la funzione non c'è; da confermare con D9. | Toglierlo dalla UI o implementarlo; da decidere con D9. |
| X5 | R10 | La data predefinita non si ricalcola (né con `refresh` né alla generazione): punto aperto di `piano-ripresa` §6. | Ricalcolarla alla generazione se è ancora quella predefinita. |
| X6 | V8 | La fonte `retail_sale` non ha l'etichetta in `einvoicing.sources` (il badge mostra «retail_sale») e manca dal filtro «Origine» (`LIST_SOURCES`). **Risolta in 48dab3de il 29/12/2026**: chiave it/en «Vendita al banco» e `RETAIL_SOURCES` nel filtro (`einvoicingApi.js:58-60`; R52). | Aggiungere chiave it/en e la fonte al filtro. |
| X7 | R46 | `EInvoicesView` e il dettaglio (`views/einvoicing.py`, `capability("einvoice.issue", read=STAFF)`, `_queryset` senza filtri) servono anche le fatture `member_settlement` della serie AS all'ufficio, mentre `cooperative.members` e `cooperative.settlement` sono ADMINS (WH-C ha già ristretto i pagamenti dei soci con `has_capability`). **Risolta in e72d7a4 e 9f05bcd il 29/12/2026** (i documenti fiscali in 5b2488e): R46. Scarto rispetto al parere di rilascio (PR 9): non c'è la politica `member_invoice_roles`, vale `cooperative.settlement`; da confermare con D10 e D12. | Filtrare la fonte `member_settlement` per chi non ha `cooperative.settlement`; da decidere con D10. |
| X8 | R38 | `services/einvoicing/schema.py` valida a mano la parte dello schema FPR12 che il pacchetto scrive: gli XSD ufficiali non sono inclusi (diritti del sito) e il test che li usa (`test_the_generated_file_passes_the_official_xsd` in `tests/test_einvoice_migrations.py`, non `tests/test_einvoice_xsd.py` come dice la docstring) si salta senza `OILMILL_FATTURAPA_XSD_DIR`, e prova solo la 1.2.3. **Risolta in ce4aa596 il 29/12/2026** per il codice: `schema.py` non cita più file di test. La validazione a mano e il test facoltativo con gli XSD ufficiali sono una scelta, perché gli XSD non si possono ridistribuire. La prova con gli XSD ufficiali prima della prima fattura è nella checklist di avvio, `docs/go-live.md` §1.1 punto 9 (48621125); oggi copre la 1.2.3. **Risolta in 2d8945ee il 30/12/2026**: il test (`test_the_generated_file_passes_the_official_xsd`, parametri 1.2.3 e 1.2.4) valida il file di una bozza del 10/1/2027 con `Schema_VFPR12_v1.2.3.xsd` e uno dell'11/1/2027 con `Schema_VFPR12_v1.2.4.xsd` (`tables.schema_for`); resta saltato senza `OILMILL_FATTURAPA_XSD_DIR`, e la checklist di avvio (`docs/go-live.md` §1.1 punto 9) chiede tutti e due gli XSD. | Fatto: `docs/go-live.md` §1.1 punto 9. Resta da estendere il test alla 1.2.4 (seguiti del backend). |
| X9 | R47, D11 | `numbering.allocate(series_key(...), floor=...)` (`services/einvoicing/issue.py:690`) prende il minimo solo dalle fatture del gestionale; `CounterAdmin` (`admin.py:78`) è in sola lettura e non c'è un'API per il numero di partenza. Al passaggio a metà anno da un altro programma i numeri si ripetono. Lo stesso vale per il progressivo dei file (`issue.py:521`). **In parte risolta in f86b32a il 29/12/2026**: numero e data di partenza per serie e anno, solo ADMINS, con motivo e audit, solo prima del primo documento (R48-R50, `services/einvoicing/starts.py:67`, `services/numbering.py:32`); il progressivo dei file solo in avanti (R51). Resta che nessuna pagina li offre: esistono solo `PUT /api/v1/numbering/start/` e `/numbering/progressive/`. Da confermare con D11. **Risolta in dbd2bf1a il 29/12/2026**: «Riprendi la numerazione» nelle Impostazioni (R48, R51, V11). | Numero di partenza per serie e anno, solo ADMINS, con motivo, audit e solo prima del primo documento (parere di rilascio §7), oppure una serie nuova: da decidere con D11. |
| X10 | R46 | Dopo e72d7a44 il filtro «Origine» offre a tutti «Per conto del socio» (`MEMBER_SOURCES` in `LIST_SOURCES`, `apps/web-ui/src/features/einvoicing/einvoicingApi.js:60`, usato in `EInvoicesList.jsx:153`) e il filtro della serie offre la AS (`SeriesView`, `views/einvoicing.py:539-550`, non filtra per `cooperative.settlement`): per l'ufficio danno sempre un elenco vuoto. **Risolta in 7bd69222 e 3facdec7 il 29/12/2026**: R46. Il filtro è della pagina: `SeriesView` dà ancora la AS a tutto lo STAFF. **Risolta in 6ea73e46 il 29/12/2026**: `SeriesView` toglie la AS a chi non ha `cooperative.settlement` (R46). | Togliere origine e serie dei soci dai filtri di chi non ha `cooperative.settlement`. |
| X11 | R53, R54, D14 | e3f4054f rende attivabile la serie AS solo con `PATCH /api/v1/einvoices/series/AS/` (`views/einvoicing.py:574`): nessuna pagina la chiama (`einvoicingApi.js` ha solo `loadSeries`, riga 87), mentre il rifiuto `member_series_missing` dice di attivarla «tra le serie delle fatture elettroniche» (`locales/it/cooperative.json:475`, `services/cooperative_settlement.py:1006`), che nessuna pagina mostra. L'evento `cooperative.member_series_changed` non ha l'etichetta in `audit.types` (`locales/it/audit.json`): il «Registro attività» mostra il codice (`AuditPage.jsx:120`, `defaultValue: eventType`). Nato con e3f4054f. L'etichetta del «Registro attività» c'è da d2631352; resta aperto il resto (nessuna pagina). | Un comando per attivare la serie AS, con il motivo, dove l'amministratore vede le serie o le liquidazioni dei soci, solo con `cooperative.settlement`; la chiave `audit.types.cooperative_member_series_changed` in it ed en; da decidere con D14. |

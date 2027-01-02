---
titolo: Regole configurabili
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# Regole configurabili

Questa pagina elenca **ogni impostazione** che cambia il comportamento del gestionale, con il valore che ha un'installazione nuova. Serve al titolare e all'amministrazione per confermare i valori uno per uno: per ogni riga rispondete «Giusta» se il valore va bene per il vostro frantoio, «Da cambiare» con il valore che volete.

**Come si legge**
- Ogni impostazione ha un codice (per esempio AUT1) che non cambia mai: usatelo quando chiedete una modifica.
- «Valore iniziale» è il valore con cui parte il programma finché nessuno lo cambia. Il valore in uso da voi si vede nella pagina indicata nel titolo del gruppo.
- «scelta provvisoria (n. …)» indica un valore scelto dagli sviluppatori in attesa della vostra conferma; il numero è quello dell'elenco delle scelte da confermare.
- «Casi d'uso» sono i lavori del frantoio che cambiano con l'impostazione (vedi l'[indice](indice.md)).

**Dove si cambiano e chi le cambia**
- **«Regole amministrative»** (menu): una scheda per gruppo. La pagina la aprono e la cambiano solo il Titolare e l'Amministrazione: l'ufficio non la vede (vedi N17). Ogni modifica salvata resta nel «Registro attività» con la scheda, le impostazioni cambiate, il valore prima e dopo. Fa eccezione il «CUAA del frantoio» (SIA7), di cui resta solo «impostato».
- **«Impostazioni»** (menu): pesate e tara, molitura e tempi, prezzi di riserva, coda e archivio, vista pubblica, dati del frantoio. Questi gruppi li vedono e li cambiano solo il Titolare e l'Amministrazione; gli altri utenti vedono solo le proprie preferenze.
- **«Configurazione»** (menu, solo il Titolare): nome e logo del frantoio, canali email e SMS, accesso con un account esterno (SSO). Nella stessa pagina c'è il collegamento della bilancia, descritto in [UC-ACC-05](casi-uso/accesso/UC-ACC-05-dispositivi.md).
- Le **soglie di legge** (per esempio i 350 kg dell'autoconsumo, il limite dei contanti, il termine SIAN di 6 giorni) non sono qui: hanno una data di validità e si gestiscono come descritto in [UC-CTR-04](casi-uso/controllo/UC-CTR-04-regole-soglie.md). Una regola del frantoio può essere più severa della legge, mai più larga.

**Codici dei gruppi**

| Sigla | Gruppo | Dove si trova |
|---|---|---|
| AUT | Conformità: autoconsumo e correzione dell'olio | Regole amministrative › «Conformità» |
| GIA | Giacenze e destinazione dell'olio | Regole amministrative › «Giacenze» |
| CRE | Crediti, incassi e riconciliazione | Regole amministrative › «Crediti e incassi» |
| NOT | Notifiche all'ufficio e riepiloghi ai clienti | Regole amministrative › «Notifiche» |
| CNF | Confezionamento | Regole amministrative › «Confezionamento» |
| SIA | Registro SIAN | Regole amministrative › «Registro SIAN» |
| SIC | Controlli del registro SIAN (dettaglio di SIA4) | Regole amministrative › «Registro SIAN» › «Controlli» |
| SOT | Sottoprodotti e sansa | Regole amministrative › «Sottoprodotti» |
| QUA | Qualità | Regole amministrative › «Qualità» |
| SPA | Spandimento | Regole amministrative › «Spandimento» |
| FAT | Fatturazione elettronica | Regole amministrative › «Fatturazione elettronica» |
| HAC | HACCP | Regole amministrative › «HACCP» |
| PRP | Conto proprio | Regole amministrative › «Conto proprio» |
| COO | Cooperativa | Regole amministrative › «Cooperativa» |
| PRE | Prenotazione online | Regole amministrative › «Prenotazioni» |
| ETI | Etichette e prodotto finito | Regole amministrative › «Etichette» |
| BAN | Vendita al banco | Regole amministrative › «Banco» |
| IMP | Integrazione con gli impianti | nessuna scheda (non visibile) |
| PES | Pesate e tara | Impostazioni › «Pesate e tara» |
| MOL | Molitura e tempi attesi | Impostazioni › «Molitura e tempi attesi» |
| PRZ | Prezzi di riserva della molitura | Impostazioni › «Prezzi» |
| ARC | Coda, archivio e storico | Impostazioni › «Coda, archivio e storico» |
| CDA | Vista pubblica della coda | Impostazioni › «Vista pubblica» |
| FRA | Dati del frantoio per i DDT | Impostazioni › «Dati del frantoio (mittente dei DDT)» |
| FEL | Dati del frantoio per la fattura elettronica | Impostazioni › «Dati del frantoio per la fattura elettronica» |
| MAR | Nome e logo | Impostazioni › «Marchio del frantoio» (anche Configurazione › «Marchio») |
| CAN | Canali email e SMS verso i clienti | Configurazione › «Email (SMTP)» e «SMS» |
| ACC | Accesso con account esterno (SSO) | Configurazione › «Impostazioni SSO / OAuth» e «Regole di accesso SSO» |

## Conformità: autoconsumo e correzione dell'olio (AUT)
Regole amministrative › «Conformità», riquadro «Conformità e olio». Nella stessa scheda ci sono la «Resa della campagna» (una per campagna, non una regola generale) e le soglie di legge.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| AUT1 | «Tetto del frantoio» | vuoto: vale la soglia di legge (oggi 350 kg di olio per produttore e campagna) | un numero di kg maggiore di zero, mai sopra la soglia di legge | Abbassa la quantità di olio oltre la quale il cliente deve avere il fascicolo aziendale | UC-OLI-04, UC-MOL-02 |
| AUT2 | «Preavviso» | 0,80 (si avvisa dall'80 % del tetto) | da 0,50 a 0,99 | Da quale parte del tetto il cliente compare come vicino al limite | UC-OLI-04 |
| AUT3 | «Oltre la soglia, all'avvio della molitura» | «Chiedi un motivo, che resta nel Registro attività» | «Avvisa e lascia partire», «Chiedi un motivo, che resta nel Registro attività», «Blocca» | Che cosa succede quando si avvia la molitura di un cliente senza fascicolo che con l'olio previsto supera il tetto, o che non tiene l'olio solo per sé; e, alla consegna, quando un cliente senza fascicolo paga in olio, qualunque sia la quantità | UC-OLI-04, UC-MOL-02, UC-OLI-02 |
| AUT4 | «Modalità» (resa prudente) | «Dallo storico (la resa più alta)» | «Dallo storico (la resa più alta)», «Valore manuale» | Come si stima l'olio che daranno le olive non ancora molite, per la previsione dell'autoconsumo | UC-OLI-04 |
| AUT5 | «Resa manuale» | vuoto | da più di 0 a 60 % | La resa usata con la modalità manuale, o quando manca lo storico | UC-OLI-04 |
| AUT6 | «Resa di ripiego» | 20 % | da più di 0 a 60 % | La resa usata quando mancano sia lo storico sia la resa manuale | UC-OLI-04 |
| AUT7 | «Chi corregge» | «Amministratori» | «Amministratori», «Ufficio» | Chi può correggere l'olio misurato di una molitura già completata | UC-MOL-05 |
| AUT8 | «Seconda conferma oltre lo scostamento» | 2 % | vuoto (mai), da 0 (sempre) a 100 % | Oltre questa differenza tra l'olio registrato e quello corretto, la correzione vale solo dopo la conferma di un secondo utente | UC-MOL-05 |
| AUT9 | «Blocco della modifica libera» | «Al completamento della molitura» · decisa dall'integratore il 30/12/2026 (n. 2) | «Alla consegna», «Al completamento della molitura» | Da quando l'olio di una molitura non si cambia più liberamente, ma solo con la correzione formale (motivo, storico, seconda conferma) | UC-MOL-04, UC-MOL-05 |
| AUT10 | «Pesate di fine campagna precedente» | 30 giorni | da 0 (nessuna) a 120 giorni | Le pesate validate e non ancora in partita degli ultimi giorni della campagna precedente contano nella previsione della campagna nuova | UC-OLI-04 |

## Giacenze e destinazione dell'olio (GIA)
Regole amministrative › «Giacenze». Il tablet della molitura legge solo GIA1.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| GIA1 | «Destinazione predefinita» | «Restituzione immediata (T0A)» | «Restituzione immediata (T0A)», «In deposito (T0B)» | La scelta proposta quando si completa la molitura: olio consegnato subito o messo in una botte. L'operatore può cambiarla | UC-MOL-04, UC-OLI-01, UC-OLI-03 |
| GIA2 | «Botti con più proprietari» | «Avvisa» | «Avvisa», «Blocca» | Che cosa succede quando in una botte con l'olio di un cliente si carica l'olio di un altro | UC-OLI-03, UC-OLI-02 |
| GIA3 | «Possono rettificare» | «Solo gli amministratori» | «Solo gli amministratori», «Anche l'ufficio» | Chi registra perdite e giacenze iniziali e storna i movimenti di botti e sottoprodotti, chi storna un confezionamento senza DDT, e da 3215ee6c chi registra rotture e omaggi del prodotto confezionato (scelta 91 del piano di ripresa) | UC-OLI-03, UC-SOT-01, UC-SOT-02, UC-SOT-03, UC-PRO-01, UC-PRO-04 |
| GIA4 | «La molenda va sempre in una botte del frantoio» | Sì · decisa dall'integratore il 30/12/2026 (n. 3) | Sì, No | Acceso: la consegna con molenda si registra solo se l'olio della molenda va in una botte del frantoio. Spento: senza botte resta solo un avviso | UC-OLI-02, UC-OLI-01 |
| GIA5 | «Botti con olio di provenienza diversa (BIO, DOP/IGP)» | «Chiedi conferma» | «Chiedi conferma», «Avvisa soltanto» | Che cosa succede quando in una botte si carica olio di provenienza diversa da quello che contiene (biologico, DOP/IGP, convenzionale) | UC-OLI-03 |
| GIA6 | «Frantoio in zona senza banda larga (7 giorni, guida SIAN §7.3)» | No (termine di 6 giorni) | Sì, No | Acceso: il termine per registrare le operazioni al SIAN passa da 6 a 7 giorni | UC-SIA-05, UC-SIA-01 |

## Crediti, incassi e riconciliazione (CRE)
Regole amministrative › «Crediti e incassi».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| CRE1 | «Giorni per le imprese» | 30 giorni | da 0 a 60 giorni (il massimo di legge senza un accordo scritto) | Entro quanti giorni deve pagare un cliente impresa, dalla prima fattura collegata | UC-PAG-03, UC-PAG-04 |
| CRE2 | «Giorni per i privati» | 0 giorni (si paga al ritiro) | da 0 a 365 giorni | Entro quanti giorni deve pagare un privato, dalla consegna o dal ritiro | UC-PAG-03, UC-PAG-04 |
| CRE3 | «Scadenza dei soci» | «A fine campagna» | «Come gli altri clienti», «Dopo N giorni», «A fine campagna» | Quando scade il pagamento della molitura per i soci | UC-PAG-03, UC-PAG-04 |
| CRE4 | «Giorni per i soci» | vuoto | da 0 a 365 giorni; obbligatorio con «Dopo N giorni» | I giorni della scelta «Dopo N giorni» di CRE3 | UC-PAG-03 |
| CRE5 | «Ritiro con saldo aperto» | «Solo avviso» | «Solo avviso», «Blocca il tablet» | Se il cliente deve ancora pagare: l'ufficio riceve sempre solo un avviso; con «Blocca il tablet» il tablet della molitura non registra il ritiro e il cliente va in ufficio | UC-OLI-01, UC-PAG-03 |
| CRE6 | «Finestra dei contanti frazionati (giorni)» | 7 giorni | da 1 a 60 giorni | I contanti dello stesso cliente in questi giorni si sommano: se arrivano al limite di legge dei contanti si chiede una conferma con una nota | UC-PAG-03, UC-SOT-01, UC-PRO-05 |
| CRE7 | «Documento fiscale dell'incasso» | «Obbligatorio» | «Obbligatorio», «Avviso» | Obbligatorio: ogni incasso chiede il documento fiscale, oppure il motivo per cui è ancora da emettere. Avviso: si può salvare senza | UC-PAG-03, UC-PAG-05, UC-SOT-01 |
| CRE8 | «Chi chiude i punti» | «Amministratori» | «Amministratori», «Ufficio» | Chi chiude i punti aperti della riconciliazione | UC-PAG-06 |
| CRE9 | «Riconciliazione»: una scelta per ciascuno degli 11 tipi di punto aperto | «Avviso» per tutti | «Avviso», «Blocca la consegna» | Con «Blocca la consegna» un punto aperto di quel tipo, per il cliente, impedisce di registrare la consegna dell'olio. I tipi: «Incasso senza documento», «Documento con importo diverso dagli incassi», «Documento senza riscontro», «Pagamento elettronico RT diverso dal POS», «Molitura non certificata», «Molitura senza registrazione SIAN», «SIAN diverso dall'olio misurato», «Vendita senza documento», «Acque stoccate oltre 30 giorni», «Vendita al banco senza documento commerciale», «Chiusura del registratore diversa dai documenti» | UC-PAG-06, UC-OLI-01 |
| CRE10 | «Promemoria dei punti aperti (giorni)» | 3 giorni | da 0 a 365 giorni | I punti aperti da più di questi giorni entrano nel riepilogo del mattino all'ufficio | UC-PAG-06, UC-COM-03 |
| CRE11 | «Giorni prima di «documento senza riscontro»» | 7 giorni | da 0 a 365 giorni | Dopo quanti giorni un documento fiscale non collegato a un incasso o a un addebito diventa un punto aperto | UC-PAG-06, UC-PRP-05 |
| CRE12 | «Prezzi del listino» | «IVA inclusa» · scelta provvisoria (n. 1) | «IVA inclusa», «IVA esclusa» (solo con un'aliquota di default in vigore, oggi 4 %) | Se i prezzi del listino comprendono l'IVA. Con «IVA esclusa» crediti, incassi e documenti usano il lordo con l'aliquota di ogni voce. Vale per gli addebiti che cambiano o si chiudono dopo la modifica | UC-PAG-01, UC-PAG-02, UC-PAG-03, UC-FIS-01, UC-PRO-05, UC-SOT-01 |
| CRE13 | «Giorni dopo la consegna prima di segnalare una molitura non certificata» | 1 giorno (dal giorno dopo la consegna) | da 0 (subito) a 365 giorni | Dopo quanti giorni dalla consegna si apre il punto «Molitura non certificata», se quanto pagato (in olio o in contanti) non è coperto da documenti fiscali | UC-PAG-06, UC-OLI-01, UC-OLI-02 |

## Notifiche all'ufficio e riepiloghi ai clienti (NOT)
Regole amministrative › «Notifiche».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| NOT1 | «Intervallo minimo tra due riepiloghi allo stesso cliente» | 7 giorni | da 1 a 365 giorni | Un secondo riepilogo di pagamento allo stesso cliente prima di questi giorni viene rifiutato | UC-PAG-04, UC-COM-02 |
| NOT2 | «Richiedi il consenso del cliente per i riepiloghi di pagamento» | No | Sì, No | Spento: i riepiloghi di pagamento si inviano anche a chi non ha dato il consenso alle notifiche (da confermare con il consulente privacy). Acceso: solo sui canali con il consenso | UC-PAG-04, UC-COM-02, UC-CLI-04 |
| NOT3 | «Notifiche push degli eventi dell'ufficio» | No | Sì, No | Acceso: gli utenti dell'ufficio ricevono sul dispositivo una notifica per gli eventi che hanno scelto, con un testo generico, mai nomi né importi | UC-COM-03 |
| NOT4 | «Riepilogo del mattino (7:30)» | Sì | Sì, No | Ogni mattina alle 7:30 l'ufficio riceve i conteggi di crediti scaduti, correzioni in attesa, punti aperti, scadenze SIAN e documenti HACCP | UC-COM-03 |
| NOT5 | «Notifiche push» | Sì | Sì, No | Spente: nessun dispositivo riceve notifiche push, né dell'ufficio né della coda (dal 30/12/2026) | UC-COM-03 |

## Confezionamento (CNF)
Regole amministrative › «Confezionamento».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| CNF1 | «Formato del lotto» | «L{yy}-{nnnn}», per esempio L26-0001 per il primo lotto del 2026 · decisa dall'integratore il 30/12/2026 (n. 6) | inizia con L; contiene l'anno ({yy} o {yyyy}) e una volta il progressivo ({n}…{nnnn}); solo lettere maiuscole, cifre, - e /; il lotto non supera 20 caratteri | Come si scrive il lotto di ogni confezionamento. Il progressivo riparte ogni anno solare | UC-PRO-01, UC-QUA-03 |
| CNF2 | «Limite ordinario» | 5 litri | da più di 0 a 1000 litri | Fino a quanti litri una confezione conta come confezionato | UC-PRO-01 |
| CNF3 | «Limite per la ristorazione» | 25 litri | non meno del limite ordinario, fino a 1000 litri | Lo stesso limite per i formati destinati alla ristorazione | UC-PRO-01 |
| CNF4 | «Densità minima» | 0,9000 kg/L | più di 0, quattro decimali | Sotto questa densità (kg scaricati diviso litri ottenuti) il confezionamento mostra un avviso | UC-PRO-01 |
| CNF5 | «Densità massima» | 0,9300 kg/L | sopra la densità minima | Sopra questa densità lo stesso avviso | UC-PRO-01 |
| CNF6 | «Chiudi la richiesta al DDT che azzera l'ultimo lotto» | Sì | Sì, No | Acceso: la richiesta di confezionamento si chiude da sola quando un DDT restituisce tutto l'ultimo lotto | UC-PRO-01, UC-PRO-02 |
| CNF7 | «Proponi le confezioni etichettate (TL)» | Sì · decisa dall'integratore il 30/12/2026 (n. 7) | Sì, No | Acceso: un nuovo confezionamento è proposto etichettato. Spento: senza etichetta, con il cartello del lotto, mai per i lotti DOP/IGP | UC-PRO-01, UC-PRO-03 |

## Registro SIAN (SIA)
Regole amministrative › «Registro SIAN». Nessuna registrazione parte senza la conferma dell'amministrazione.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| SIA1 | «Chi conferma» | «Amministratori» | «Amministratori», «Amministratori e ufficio» | Chi conferma, ritira, scarta, rettifica ed esporta le registrazioni SIAN | UC-SIA-02, UC-SIA-04, UC-PAG-06 |
| SIA2 | «Quattro occhi su ogni riga: un secondo utente conferma» | No | Sì, No | Acceso: ogni registrazione va confermata da due utenti diversi, anche quella fatta a mano. Lo spegne solo un superuser; un amministratore lo può solo accendere (scelta 94 del piano di ripresa) | UC-SIA-02, UC-SIA-04 |
| SIA3 | «Giorni di preavviso» | 2 giorni | da 0 a 30 giorni | Le registrazioni che scadono entro questi giorni compaiono «in scadenza» | UC-SIA-05 |
| SIA4 | «Controlli» | vedi la tabella SIC qui sotto | «Blocco», «Avviso» per ciascuno dei 17 controlli configurabili | Se una riga che non supera il controllo non si può confermare (blocco) o si conferma dopo aver visto l'avviso | UC-SIA-02 |
| SIA5 | «Formato del file» | il formato provvisorio, non ufficiale | oggi solo quello | Il formato del file da caricare sul portale SIAN. Quello ufficiale arriverà con il tracciato del SIAN | UC-SIA-04 |
| SIA6 | «Codice dello stabilimento» | vuoto | lettere, cifre, - / e trattino basso, al massimo 20 | Il codice del frantoio nel file SIAN. Se manca è un avviso (un blocco con un formato ufficiale) | UC-SIA-04, UC-SIA-02 |
| SIA7 | «CUAA del frantoio» | vuoto | 16 caratteri (codice fiscale) o 11 cifre (partita IVA) | Il codice del frantoio come tenutario del registro. Nel «Registro attività» resta solo «impostato» | UC-SIA-04 |
| SIA8 | «Inizio del registro» | vuoto: tutti i fatti | una data | Per i fatti precedenti a questa data non nasce nessuna bozza SIAN | UC-SIA-01, UC-PAG-06, UC-SOT-02 |
| SIA9 | «Origine predefinita» | «Macro-area 1» (Italia) | macro-aree da 1 a 14 | La provenienza dell'olio nelle bozze quando nessuno l'ha indicata | UC-SIA-01, UC-PRO-01, UC-PRP-04 |
| SIA10 | «Quattro occhi sulle rettifiche di righe già inviate» | Sì | Sì, No | Acceso: la rettifica di una riga già inviata va confermata da un secondo utente. Lo spegne solo un superuser; un amministratore lo può solo accendere (scelta 94 del piano di ripresa) | UC-SIA-04 |
| SIA11 | Tolleranza tra olio misurato e registrato (senza un campo nella scheda) | 0,00 % | da 0 a 100 %, al massimo 2 decimali | Oltre questo scostamento tra l'olio misurato al completamento e quello registrato dopo una correzione, la riga SIAN sarebbe segnata «misurato ≠ registrato». Con 0 ogni correzione è oltre. Oggi nessuna pagina mostra il segnale né permette di cambiare il valore (vedi N18) | UC-SIA-02 |

**Controlli del registro SIAN (dettaglio di SIA4).** Nove controlli sono fissi e non si configurano: «Codice dell'operazione valido», «Campagna della data», «Data non futura», «Unità coerenti», «Quantità maggiori di zero», «Lotto e DDT collegati», «Sorgente invariata», «Riga originale acquisita» (tutti blocchi) e «Da rivedere dopo una modifica» (avviso). Gli altri:

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| SIC1 | «Giacenza del registro non negativa» | «Blocco» | «Blocco», «Avviso» | La giacenza di una botte per proprietario e categoria non scende mai sotto zero | UC-SIA-02, UC-OLI-03 |
| SIC2 | «Giacenza di olive non negativa» | «Blocco» | «Blocco», «Avviso» | Le olive del frantoio nel registro non scendono mai sotto zero | UC-SIA-02, UC-PRP-02 |
| SIC3 | «Categoria coerente» | «Blocco» | «Blocco», «Avviso» | Ogni riga ha una categoria coerente con l'olio in giacenza e con i cambi di categoria registrati | UC-SIA-02, UC-SIA-03 |
| SIC4 | «Origine indicata» | «Blocco» | «Blocco», «Avviso» | L'origine è indicata per l'extra vergine, il vergine e l'olio in attesa di classificazione | UC-SIA-02 |
| SIC5 | «Quadratura TL/T9» | «Blocco» | «Blocco», «Avviso» | I litri restituiti di un lotto non superano quelli confezionati | UC-SIA-02, UC-PRO-01 |
| SIC6 | «CUAA del soggetto» | «Blocco» | «Blocco», «Avviso» | Una riga conto terzi ha il CUAA del cliente | UC-SIA-02 |
| SIC7 | «Codice SIAN della botte» | «Blocco» | «Blocco», «Avviso» | La botte ha il suo codice SIAN quando l'operazione lo richiede | UC-SIA-02, UC-OLI-03 |
| SIC8 | «Correzioni dell'olio della partita» | «Blocco» | «Blocco», «Avviso» | La partita non ha una correzione dell'olio in attesa della seconda conferma | UC-SIA-02, UC-MOL-05 |
| SIC9 | «Documento giustificativo» | «Secondo il codice»: blocco per T9 e C9, avviso per le altre operazioni con documento | «Blocco», «Avviso» | L'operazione indica il documento con il numero | UC-SIA-02 |
| SIC10 | «Campi DOP/IGP» | «Avviso» | «Blocco», «Avviso» | Una riga DOP/IGP ha i campi propri (date di raccolta e molitura, annata, serie dei contrassegni) | UC-SIA-02 |
| SIC11 | «Bozze più vecchie non inviate» | «Avviso» | «Blocco», «Avviso» | Ci sono bozze più vecchie non inviate per la stessa botte e lo stesso proprietario | UC-SIA-02 |
| SIC12 | «Ordine cronologico» | «Avviso» | «Blocco», «Avviso» | È già stata inviata una riga più recente per la stessa botte e lo stesso proprietario | UC-SIA-02 |
| SIC13 | «Termine di registrazione» | «Avviso» | «Blocco», «Avviso» | La registrazione è oltre il termine: si conferma con un motivo | UC-SIA-02, UC-SIA-05 |
| SIC14 | «Densità nell'intervallo» | «Avviso» | «Blocco», «Avviso» | L'olio misurato in litri, o un lotto, ha una densità tra 0,9000 e 0,9300 | UC-SIA-02 |
| SIC15 | «Codice non verificato» | «Avviso» | «Blocco», «Avviso» | Il codice dell'operazione non è ancora stato verificato sulle specifiche in vigore | UC-SIA-02 |
| SIC16 | «Fascicolo aziendale» | «Avviso» | «Blocco», «Avviso» | Il produttore di una consegna o di un deposito non ha il fascicolo per la campagna | UC-SIA-02, UC-OLI-04 |
| SIC17 | «Codice dello stabilimento» | «Avviso» (sempre blocco con un formato ufficiale) | «Blocco», «Avviso» | Il frantoio ha indicato il codice dello stabilimento (SIA6) | UC-SIA-02, UC-SIA-04 |

## Sottoprodotti e sansa (SOT)
Regole amministrative › «Sottoprodotti», riquadri «Sottoprodotti» e «Sansa».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| SOT1 | «Vendita di un articolo da verificare» | «Conferma dell'ufficio» | «Avviso», «Conferma dell'ufficio», «Blocco» | Che cosa succede alla vendita di un sottoprodotto non ancora verificato come tale; con il blocco si vende solo dopo la classificazione | UC-SOT-01, UC-PRO-05 |
| SOT2 | «Percentuale di sansa dichiarata al SIAN» | vuoto: nessun valore proposto | da 0,01 a 100 % | La percentuale di sansa sulla molitura, copiata dall'anagrafica SIAN dello stabilimento. Senza, le registrazioni della sansa non sono coerenti | UC-SOT-02, UC-SIA-01 |
| SOT3 | «A chi resta la sansa del conto terzi» | «frantoio» | «frantoio», «cliente» | Di chi è la sansa di una molitura conto terzi, se la partita non dice altro | UC-SOT-02, UC-MOL-04 |
| SOT4 | «Valore della sansa» | vuoto: nessun avviso | da 0 € a tonnellata in su | Con un valore, un avviso quando la sansa lasciata al frantoio supera il 5 % del prezzo della molitura. Mai un blocco | UC-SOT-02, UC-PAG-02 |

## Qualità (QUA)
Regole amministrative › «Qualità».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| QUA1 | «Extra vergine e vergine senza analisi» | «Blocca» | «Blocca», «Chiedi una conferma» | Che cosa succede quando si classifica un olio extra vergine o vergine senza un'analisi | UC-QUA-01, UC-SIA-03 |
| QUA2 | «Lampante senza analisi» | «Chiedi una conferma» | «Blocca», «Chiedi una conferma» | Lo stesso per la classificazione in lampante (declassare non è un rischio di frode) | UC-QUA-01, UC-SIA-03 |
| QUA3 | «Campione della botte precedente a un carico» | «Blocca» | «Blocca», «Chiedi una conferma» | Che cosa succede quando il campione è stato preso prima dell'ultimo carico nella botte, di qualsiasi proprietario | UC-QUA-01 |
| QUA4 | «Età massima dell'analisi (giorni)» | 60 giorni | vuoto (mai), da 1 a 730 giorni | Oltre questa età dal prelievo, la classificazione mostra un avviso | UC-QUA-01 |
| QUA5 | «Laboratorio non accreditato» | «Chiedi una conferma» | «Solo avviso», «Chiedi una conferma» | Che cosa succede con un'analisi di un laboratorio senza accreditamento | UC-QUA-01 |
| QUA6 | «Panel non riconosciuto» | «Chiedi una conferma» | «Solo avviso», «Chiedi una conferma» | Lo stesso per un comitato di assaggio non riconosciuto | UC-QUA-01 |
| QUA7 | «Menzione «a freddo» sulle bozze» | «Suggerita» | «Suggerita», «Mai dal sistema» | Suggerita: le registrazioni delle moliture idonee ricevono la menzione «a freddo», che l'ufficio può togliere | UC-QUA-02, UC-SIA-01 |
| QUA8 | «Anni di conservazione» | 5 anni dalla fine della campagna | da 1 a 30 anni | Quanto si conservano i rapporti di prova (da verificare) | UC-QUA-01, UC-CTR-05 |
| QUA9 | «Dichiarazione a freddo presentata il» | vuoto | una data non futura | Da quando il frantoio ha presentato la dichiarazione «a freddo»: senza, nessuna molitura è idonea | UC-QUA-02 |
| QUA10 | «Riferimento della dichiarazione» | vuoto | testo libero | Il numero o il protocollo della dichiarazione sul Portale dell'olio | UC-QUA-02 |
| QUA11 | «Dichiarazione ritirata il» | vuoto | una data non precedente alla presentazione | Dal giorno del ritiro nessuna molitura è idonea | UC-QUA-02 |
| QUA12 | «Parametro chimico mancante nell'analisi» | «Chiedi una conferma» · scelta provvisoria (n. 14) | «Blocca», «Chiedi una conferma» | Che cosa succede se l'analisi non riporta un parametro richiesto dalla categoria. Un valore fuori limite blocca sempre | UC-QUA-01 |
| QUA13 | «Campione della partita in una botte con altri carichi» | «Chiedi una conferma» · scelta provvisoria (n. 15) | «Blocca», «Chiedi una conferma» | Che cosa succede quando il campione di una partita deve classificare una botte che contiene anche altro olio | UC-QUA-01 |
| QUA14 | «Punti di misura che contano» | nessuno spuntato: contano tutte le letture · scelta provvisoria (n. 16) | «Pasta in gramola», «Ingresso decanter», «Pressa», «Acqua di processo» | Quali temperature devono restare sotto i 27 °C perché la molitura sia «a freddo» | UC-QUA-02 |

## Spandimento (SPA)
Regole amministrative › «Spandimento». Le regole di ogni regione (limiti per ettaro) le aggiorna il Titolare.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| SPA1 | «Regione» | «Nessuna (spandimento disattivato)» | «Nazionale», «Campania» (le regioni con regole caricate) | Quali limiti valgono per lo spandimento di acque di vegetazione e sanse umide. Senza regione lo spandimento è spento | UC-SOT-04, UC-SOT-03 |
| SPA2 | «Avviso sulle acque stoccate dopo (giorni)» | 25 giorni | da 1 a 365 giorni | Dopo questi giorni di stoccaggio delle acque compare un avviso. Oltre i 30 giorni di legge si apre un punto della riconciliazione | UC-SOT-03, UC-PAG-06 |

## Fatturazione elettronica (FAT)
Regole amministrative › «Fatturazione elettronica».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| FAT1 | «Adattatore della fattura elettronica» | il file XML si scarica e si carica a mano sullo SdI | oggi solo questo | Come le fatture arrivano allo SdI: finché non si sceglie un intermediario, a mano | UC-FIS-01 |
| FAT2 | «Adattatore del registratore telematico» | manuale: l'operatore riporta i dati del documento stampato · scelta provvisoria (n. 12 e n. 27) | oggi solo questo | Come il gestionale riceve i documenti commerciali del registratore: a mano, finché non si conosce il modello | UC-FIS-02, UC-PRO-05 |
| FAT3 | «Anni di conservazione dei file» | 10 anni | da 1 a 30 anni | Quanto il gestionale conserva i file delle fatture. La conservazione a norma resta esterna | UC-FIS-01, UC-CTR-05 |
| FAT4 | «Addebita il bollo al cliente» | No | Sì, No | Acceso: la fattura senza IVA sopra 77,47 € aggiunge la riga «Rimborso imposta di bollo» (da confermare con il commercialista) | UC-FIS-01 |

## HACCP (HAC)
Regole amministrative › «HACCP». Nella stessa scheda ci sono i «Registri attivi e frequenze», uno per registro.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| HAC1 | «Conservazione dei registri (anni)» | 5 anni | da 1 a 30 anni | Il periodo minimo di conservazione dei registri: nulla si cancella da solo, la pagina conta solo ciò che lo supera | UC-QUA-04, UC-CTR-05 |
| HAC2 | «Promemoria prima della scadenza (giorni)» | 30 giorni | da 1 a 365 giorni | I documenti che scadono entro questi giorni arrivano nelle notifiche dell'ufficio | UC-QUA-04, UC-COM-03 |
| HAC3 | «Sala: temperatura minima» | vuoto: nessun controllo | da −30 a 60 °C, un decimale, sotto la massima | Una lettura della sala di stoccaggio sotto questo valore è una non conformità | UC-QUA-04 |
| HAC4 | «Sala: temperatura massima» | vuoto: nessun controllo | da −30 a 60 °C, un decimale | Una lettura sopra questo valore è una non conformità | UC-QUA-04 |

## Conto proprio (PRP)
Regole amministrative › «Conto proprio».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| PRP1 | «Partite conto proprio» | «Un solo fornitore per partita» · decisa dall'integratore il 30/12/2026 (n. 21) | «Un solo fornitore per partita», «Cumulative» | Una partita del frantoio raccoglie le olive di un solo fornitore (la resa è sua) o di più fornitori (niente prezzi a resa o a qualità) | UC-PRP-02, UC-MOL-01 |
| PRP2 | «Codici della molitura conto proprio» | «B3 (olive e olio insieme)» · decisa dall'integratore il 30/12/2026 (n. 21) | «B3 (olive e olio insieme)», «B0 poi B1 o B2» | Con quali operazioni SIAN si registra la molitura delle olive del frantoio. Per l'olio DOP/IGP sempre B3 | UC-PRP-02, UC-SIA-01 |
| PRP3 | «Righe A1» | «Un A1 per pesata» · decisa dall'integratore il 30/12/2026 (n. 21) | «Un A1 per pesata», «Un A1 al giorno per fornitore» | Quante righe SIAN nascono dagli acquisti di olive | UC-PRP-01, UC-SIA-01 |
| PRP4 | «Consegna senza contratto scritto» | «Conferma con motivo» · decisa dall'integratore il 30/12/2026 (n. 21) | «Avviso», «Conferma con motivo», «Blocco» | Che cosa succede alla convalida di olive comprate senza contratto scritto | UC-PRP-01 |
| PRP5 | «Olive deperibili» | Sì | Sì, No | Sì: i fornitori si pagano entro 30 giorni; No: entro 60 (da verificare) | UC-PRP-05 |
| PRP6 | «Vendita di olio in attesa di classificazione» | «Blocco» · decisa dall'integratore il 30/12/2026 (n. 22) | solo «Blocco» | L'olio in attesa di classificazione non si vende sfuso | UC-PRP-04 |
| PRP7 | «Fattura della vendita di sfuso» | «Chiedi» | «Chiedi», «Fattura immediata (TD01)», «Fattura differita (TD24)» | La fattura proposta per una vendita di olio sfuso: chiedere ogni volta, immediata entro 12 giorni o differita con i DDT del mese | UC-PRP-04, UC-FIS-01 |
| PRP8 | «Autofattura differita mensile» | No | solo No | Non si può accendere: il programma rifiuta «Sì» finché non saprà preparare le autofatture mensili per i fornitori esonerati (dal 29/12/2026, commit 5b5361aa; vedi N2) | UC-PRP-05 |
| PRP9 | «ALI-COMP nelle fatture» | No | Sì, No | Acceso: le righe delle fatture riportano la dicitura del regime speciale (da verificare) | UC-FIS-01, UC-PRP-05 |
| PRP10 | «Avviso di scadenza (giorni prima)» | 5 giorni | da 1 a 60 giorni | Un pagamento a un fornitore che scade entro questi giorni compare «in scadenza» | UC-PRP-05 |
| PRP11 | «Chi storna un pagamento a un fornitore» | «Amministratori» | «Amministratori», «Ufficio e amministratori» | Chi può annullare un pagamento a un fornitore | UC-PRP-05 |

## Cooperativa (COO)
Regole amministrative › «Cooperativa».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| COO1 | «Funzioni della cooperativa» | «Spente» · scelta provvisoria (n. 24) | «Spente», «Accese» | Accese: la pagina dei soci mostra libro soci, conferimenti, liquidazioni e ristorni | UC-COO-01, UC-COO-02, UC-COO-03, UC-COO-04 |
| COO2 | «Consegna predefinita del socio» | «Conferimento» | «Conferimento», «Servizio (conto terzi)» | Che cosa diventa la consegna di un socio se la pesata non dice altro: olive della cooperativa, o molitura conto terzi al prezzo da socio | UC-COO-02, UC-CON-01 |
| COO3 | «Valore nominale della quota» | vuoto | da 0,01 € in su, non sopra il massimo | Il valore della quota dallo statuto | UC-COO-01 |
| COO4 | «Capitale minimo del socio» | vuoto | da 0 € in su, non sopra il massimo | Sotto questo capitale serve una conferma | UC-COO-01 |
| COO5 | «Capitale massimo del socio» | vuoto | da 0,01 € in su | Sopra questo capitale serve una conferma | UC-COO-01 |
| COO6 | «Rapporto massimo degli acconti» | 0,80 (80 % del valore stimato) | da 0,01 a 1,00 | Un acconto oltre questa parte del valore stimato chiede una conferma | UC-COO-03 |
| COO7 | «Fattura del conferimento» | «La cooperativa per conto del socio» · scelta provvisoria (n. 24) | «La cooperativa per conto del socio», «La emette il socio» | Chi emette la fattura del conferimento a ogni versamento del prezzo | UC-COO-03 |
| COO8 | «Ritenuta sui ristorni a capitale» | No | Sì, No | Acceso: ritenuta del 12,50 % sulla parte a capitale dei soci persone fisiche | UC-COO-04 |
| COO9 | «Soglia di prevalenza» | 0,50 (50 %) | da 0,01 a 1,00 | Sotto questo rapporto tra conferimenti dei soci e prodotti acquisiti compare un avviso | UC-COO-04 |
| COO10 | «IVA del prezzo deliberato» | «Imponibile, IVA in aggiunta» · scelta provvisoria (n. 24) | «Imponibile, IVA in aggiunta», «IVA compresa» | Se al prezzo di liquidazione deliberato si aggiunge l'IVA o se la comprende (da verificare con il commercialista) | UC-COO-03 |
| COO11 | «Regime IVA della cooperativa» | «Non indicato» · scelta provvisoria (n. 24) | «Non indicato», «Regime speciale», «Regime ordinario» | Se la compensazione IVA del socio vale; «Non indicato» la applica con un avviso | UC-COO-03 |
| COO12 | «Mese di inizio dell'esercizio sociale» | 7 (luglio, come la campagna) · scelta provvisoria (n. 24) | da 1 a 12, il giorno 1 | Il periodo della prevalenza e della nota sulla deduzione dei ristorni | UC-COO-04, UC-COO-03 |

## Prenotazione online (PRE)
Regole amministrative › «Prenotazioni».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| PRE1 | «Prenotazione online» | «Spenta» · decisa dall'integratore il 30/12/2026 (n. 25) | «Spenta», «Accesa» (solo dopo aver pubblicato l'informativa sulla privacy della prenotazione) | Accesa: la pagina pubblica accetta richieste nelle fasce orarie dei calendari | UC-CON-05 |
| PRE2 | «Conferma» | «Codice al contatto» · decisa dall'integratore il 30/12/2026 (n. 25) | «Codice al contatto», «Ufficio», «Automatica» | Come si conferma una prenotazione. Senza un canale SMS o email attivo il codice non parte e conferma l'ufficio | UC-CON-05 |
| PRE3 | «Quota della capienza offerta alle prenotazioni» | 0,80 (80 %) | da 0,01 a 1,00 | La parte della capienza di una linea prenotabile online; il resto resta a chi arriva senza prenotare | UC-CON-05 |
| PRE4 | «Finestra prenotabile (giorni)» | 14 giorni | da 1 a 365 giorni | Quanti giorni avanti si può prenotare | UC-CON-05 |
| PRE5 | «Preavviso minimo (ore)» | 12 ore | da 0 a 720 ore | Quante ore prima della fascia oraria si chiude la prenotazione online | UC-CON-05 |
| PRE6 | «Annullamento dal link fino a (ore prima)» | 6 ore | da 0 a 720 ore | Dopo, il cliente annulla solo contattando il frantoio | UC-CON-05 |
| PRE7 | «Assenze dopo cui conferma l'ufficio» | 2 assenze | da 1 a 50 | Dopo queste assenze nella campagna con lo stesso contatto, le sue prenotazioni le conferma l'ufficio | UC-CON-05 |
| PRE8 | «Priorità in coda» | «Ordine di arrivo» | «Ordine di arrivo», «Ordine delle fasce orarie» | Con l'ordine delle fasce orarie la partita prenotata passa davanti a chi è arrivato dopo l'inizio della sua fascia oraria, e le partite che sorpassa scendono di un posto | UC-CON-05, UC-MOL-02 |
| PRE9 | «Sovraprenotazione ammessa» | 1,00 (mai oltre la capienza) | da 1,00 a 2,00 | Fino a quanto i kg confermati possono superare la capienza di una fascia oraria; l'ufficio la supera solo con un motivo | UC-CON-05 |
| PRE10 | «Conservazione (giorni dopo la fascia oraria)» | 90 giorni | da 1 a 3650 giorni | Dopo, le prenotazioni non diventate partita perdono nome e contatto; restano stato e kg | UC-CON-05, UC-CLI-04 |

## Etichette e prodotto finito (ETI)
Regole amministrative › «Etichette». Nessun testo di legge è precaricato.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| ETI1 | «TMC proposta» | 18 mesi dal confezionamento · decisa dall'integratore il 30/12/2026 (n. 26) | da 1 a 120 mesi | Il termine minimo di conservazione proposto in etichetta (prassi, non un limite di legge) | UC-PRO-03, UC-PRO-01 |
| ETI2 | «Avviso oltre» | 24 mesi | non meno della TMC proposta, fino a 120 mesi | Una TMC più lunga dà un avviso, mai un blocco | UC-PRO-03, UC-PRO-01 |
| ETI3 | «Lotti conto terzi» | «Solo lotto, campagna e TMC» | «Solo lotto, campagna e TMC», «Etichetta completa» | Che cosa stampa l'etichetta di un lotto di olio di un cliente | UC-PRO-03 |
| ETI4 | «Altezza minima delle cifre della quantità» | vuoto: nessun controllo | da 0,50 a 20,00 mm | Sotto questa altezza delle cifre della quantità, un avviso | UC-PRO-03 |

## Vendita al banco (BAN)
Regole amministrative › «Banco».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| BAN1 | «Vendita senza documento del registratore» | «Punto di riconciliazione di severità alta» | «Punto di riconciliazione di severità alta», «Solo un avviso» | Che peso ha una vendita confermata senza il documento commerciale del registratore | UC-PRO-05, UC-PAG-06 |
| BAN2 | «Periodo della S0» | «Settimanale per lotto» · scelta provvisoria (n. 27) | «Settimanale per lotto», «Giornaliera per lotto», «Per singola vendita» | Ogni quanto le vendite al banco diventano una registrazione SIAN | UC-PRO-05, UC-SIA-01 |
| BAN3 | «Il reso torna subito in vendita» | No (il reso va in quarantena) | Sì, No | Acceso: la merce resa da un consumatore torna subito vendibile (da verificare con l'ICQRF) | UC-PRO-05, UC-PRO-04 |
| BAN4 | «Chi annulla e registra i resi» | «Amministratori» | «Amministratori», «Ufficio e amministratori» | Chi annulla una vendita, registra un reso e rimette in vendita | UC-PRO-05 |

## Integrazione con gli impianti (IMP, non visibile nell'interfaccia)
Queste impostazioni esistono ma **non hanno una scheda**: oggi non si possono cambiare dalle «Regole amministrative», e nessuna funzione le usa, perché il collegamento con gli impianti non è ancora realizzato (è facoltativo).

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| IMP1 | (non presente nell'interfaccia) lettura dagli impianti | No | Sì, No | Accenderebbe la lettura dei dati dagli impianti | nessuno (funzione non realizzata) |
| IMP2 | (non presente nell'interfaccia) intervallo delle temperature | 60 secondi | da 10 a 3600 secondi | Al massimo una lettura di temperatura della molitura ogni tanti secondi | nessuno (funzione non realizzata) |
| IMP3 | (non presente nell'interfaccia) conservazione dei dati grezzi | 30 giorni | da 1 a 365 giorni | Dopo, resterebbero solo i riepiloghi | nessuno (funzione non realizzata) |
| IMP4 | (non presente nell'interfaccia) differenza con il contatore dell'olio | 5 % | da 0,01 a 100 % | Oltre questa differenza tra il contatore e l'olio registrato, un avviso | nessuno (funzione non realizzata) |

## Pesate e tara (PES)
Impostazioni › «Pesate e tara». Solo Titolare e Amministrazione.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| PES1 | «Tara per cassone» | 5,5 kg | un numero di kg con tre decimali | La tara di ogni cassone, tolta dal lordo quando la tara non è indicata | UC-CON-01, UC-CON-02 |
| PES2 | «Peso massimo per un cassone» | 150 kg | un numero di kg con tre decimali | Fino a questo lordo si conta un cassone; oltre, il lordo diviso questo peso, arrotondato per eccesso | UC-CON-01, UC-CON-02 |

## Molitura e tempi attesi (MOL)
Impostazioni › «Molitura e tempi attesi». Solo Titolare e Amministrazione.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| MOL1 | «Giorni di scadenza della molitura» | 4 giorni | da 0 in su (0: nessuna scadenza) | La data entro cui molire una partita, contata dalla prima pesata validata | UC-MOL-01, UC-MOL-02 |
| MOL2 | «Moliture contemporanee» | 1 | da 1 in su | Quante partite possono essere in molitura nello stesso momento: oltre, l'avvio è rifiutato con «Capacità di molitura raggiunta» | UC-MOL-02, UC-CTR-01 |
| MOL3 | «Durata di una molitura» | 50 minuti | da 1 minuto in su; con almeno 3 operazioni misurate vale la media delle ultime 20 | Il tempo usato per stimare l'attesa sulla vista pubblica e sul portale | UC-MOL-03, UC-COM-01, UC-CTR-01 |
| MOL4 | «Pesata → coda» | 15 minuti | da 1 minuto in su; con almeno 3 operazioni misurate vale la media delle ultime 20 | Il tempo stimato tra la pesata e l'ingresso in coda | UC-MOL-03, UC-CTR-01 |
| MOL5 | «Coda → molitura» | 25 minuti | da 1 minuto in su; con almeno 3 operazioni misurate vale la media delle ultime 20 | Il tempo stimato tra la coda e l'avvio della molitura | UC-MOL-03, UC-CTR-01 |
| MOL6 | «Kg moliti all'ora» | 0 | da 0 in su | Oggi nessuna pagina lo usa (vedi N4) | UC-CTR-01 |
| MOL7 | «Kg moliti al giorno» | 0 | da 0 in su | Oggi nessuna pagina lo usa (vedi N4) | UC-CTR-01 |
| MOL8 | «Densità dell'olio» | 0,9160 kg/L | da 0,8500 a 0,9500 | Converte in kg i litri registrati da ora in poi; le moliture già registrate tengono la loro densità | UC-MOL-04, UC-OLI-03, UC-SIA-01 |
| MOL9 | «Resa attesa» | vuoto: nessun avviso | da 0 a 100 % | Sotto questa resa la partita mostra «Resa sotto l'attesa»; nel conto proprio una resa lontana più di 5 punti dà un'informazione | UC-MOL-04, UC-PRP-02 |
| MOL10 | «Resa minima prevista» | 8 % · decisa dall'integratore il 30/12/2026 (n. 30) | da 0 a 100 %, vuoto = nessun limite | Sotto questa resa la registrazione dell'olio avvisa, senza bloccarla | UC-MOL-04 |
| MOL11 | «Resa massima prevista» | 30 % · decisa dall'integratore il 30/12/2026 (n. 30) | da 0 a 100 %, vuoto = nessun limite | Sopra questa resa la registrazione dell'olio avvisa, senza bloccarla | UC-MOL-04 |

## Prezzi di riserva della molitura (PRZ)
Impostazioni › «Prezzi». I prezzi veri della molitura sono nel listino ([UC-PAG-01](casi-uso/pagamenti/UC-PAG-01-listino.md)).

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| PRZ1 | «Prezzo socio» | 0 €/kg | da 0 in su, due decimali | Il prezzo al kg per un socio quando nel giorno della pesata non c'è un listino in vigore con una voce di molitura attiva | UC-PAG-01, UC-CON-01, UC-PAG-07 |
| PRZ2 | «Prezzo non socio» | 0 €/kg | da 0 in su, due decimali | Lo stesso per chi non è socio, e per le pesate arrivate senza cliente | UC-PAG-01, UC-CON-01, UC-PAG-07 |

## Coda, archivio e storico (ARC)
Impostazioni › «Coda, archivio e storico».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| ARC1 | «Accoda automaticamente le pesate validate» | No | Sì, No | Acceso: una pesata validata entra in coda da sola, nell'ordine di validazione | UC-CON-02, UC-MOL-01 |
| ARC2 | «Archivio: criterio» | «Ultimi N giorni» | «Ultimi N giorni», «Ultime N partite» | Quali partite chiuse mostra l'archivio della coda | UC-MOL-02 |
| ARC3 | «Giorni di archivio da mostrare» (o «Partite archiviate da mostrare») | 30 | da 0 in su | Quanti giorni, o quante partite, mostra l'archivio | UC-MOL-02 |
| ARC4 | «Conservazione degli eventi tecnici» | 400 giorni (un'installazione che aveva 30 giorni passa a 400) | 0 (conserva tutto) o un numero di giorni | Ogni notte alle 3:15 il sistema **cancella** le sole voci **tecniche** del «Registro attività» più vecchie di questi giorni: i movimenti della coda, i link pubblici e il portale del cliente, le singole prenotazioni online, le richieste dell'avviso «olio pronto», il riepilogo giornaliero all'ufficio. Tutte le altre voci non si cancellano mai (vedi N1) | UC-CTR-03 |
| ARC5 | «Pesate successive dello stesso cliente» | «Nella partita dello stesso giorno, da sole» · decisa dall'integratore il 30/12/2026 (n. 29) | «Nella partita dello stesso giorno, da sole», «Chiedi all'operatore (l'accodamento automatico crea una partita nuova)», «Sempre in una partita nuova» | «Stesso giorno»: «Inserisci in coda» propone di aggiungere la pesata alla partita dello stesso cliente già in coda, e l'accodamento automatico la aggiunge solo se la partita ha una pesata dello stesso giorno. «Chiedi»: la pagina chiede sempre. «Mai»: ogni pesata fa una partita nuova. | UC-MOL-01, UC-CON-02 |

## Vista pubblica della coda (CDA)
Impostazioni › «Vista pubblica».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| CDA1 | «Rotazione automatica degli ordini pronti» | Sì | Sì, No | La schermata sul televisore passa da sola tra le pagine dei clienti pronti al ritiro | UC-MOL-03 |
| CDA2 | «Massimo di clienti pronti per schermata» | 12 | da 1 a 100 | Quanti clienti pronti per pagina, con i QR leggibili dal televisore | UC-MOL-03 |
| CDA3 | «Intervallo di rotazione» | 15 secondi | da 1 a 300 secondi | Ogni quanto cambia pagina | UC-MOL-03 |

## Dati del frantoio per i DDT (FRA)
Impostazioni › «Dati del frantoio (mittente dei DDT)». Sono dati, non regole: vanno controllati. Senza ragione sociale, sede legale e partita IVA il DDT non si emette.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| FRA1 | «Ragione sociale» | vuoto | testo | Il nome legale del frantoio su DDT, etichette, fatture e comunicazioni di spandimento | UC-ACC-04, UC-PRO-02, UC-PRO-03, UC-FIS-01, UC-SOT-04 |
| FRA2 | «Sede legale» | vuoto | testo | La sede stampata sui documenti | UC-ACC-04, UC-PRO-02 |
| FRA3 | «Indirizzo dello stabilimento» | vuoto | testo | Il luogo di partenza della merce, se diverso dalla sede; compare anche nelle etichette e nelle comunicazioni di spandimento | UC-ACC-04, UC-PRO-02, UC-PRO-03, UC-SOT-04 |
| FRA4 | «Partita IVA» | vuoto | 11 cifre | La partita IVA del frantoio sui documenti | UC-ACC-04, UC-PRO-02, UC-FIS-01 |
| FRA5 | «Codice fiscale» | vuoto | 16 caratteri o 11 cifre, se diverso dalla partita IVA | Il codice fiscale del frantoio sui documenti | UC-ACC-04, UC-PRO-02, UC-FIS-01 |

## Dati del frantoio per la fattura elettronica (FEL)
Impostazioni › «Dati del frantoio per la fattura elettronica». Senza regime fiscale e sede completa non si emettono fatture elettroniche.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| FEL1 | «Regime fiscale» | vuoto | un codice RF della tabella in vigore (RF01: ordinario) | Il regime fiscale del frantoio nella fattura | UC-ACC-04, UC-FIS-01 |
| FEL2 | «Indirizzo» (sede) | vuoto | al massimo 60 caratteri | La via della sede nella fattura | UC-ACC-04, UC-FIS-01 |
| FEL3 | «Numero civico» | vuoto | al massimo 8 caratteri | Il civico della sede | UC-ACC-04, UC-FIS-01 |
| FEL4 | «CAP» | vuoto | cinque cifre | Il CAP della sede | UC-ACC-04, UC-FIS-01 |
| FEL5 | «Comune» | vuoto | testo | Il comune della sede | UC-ACC-04, UC-FIS-01 |
| FEL6 | «Provincia» | vuoto | sigla di 2 lettere | La provincia della sede | UC-ACC-04, UC-FIS-01 |
| FEL7 | «Nazione» | IT | codice di 2 lettere | La nazione della sede | UC-ACC-04, UC-FIS-01 |
| FEL8 | «Ufficio (provincia)» (REA) | vuoto | sigla di 2 lettere | La provincia dell'iscrizione al REA, per le società | UC-ACC-04, UC-FIS-01 |
| FEL9 | «Numero REA» | vuoto | testo | Il numero di iscrizione al REA | UC-ACC-04, UC-FIS-01 |
| FEL10 | «Capitale sociale» | vuoto | da 0 € in su | Il capitale sociale nella fattura | UC-ACC-04, UC-FIS-01 |
| FEL11 | «Socio» | non indicato | «Socio unico», «Più soci» | Il numero di soci della società nella fattura | UC-ACC-04, UC-FIS-01 |
| FEL12 | «Stato di liquidazione» | non indicato | «Non in liquidazione», «In liquidazione»; obbligatorio con ufficio e numero REA | Lo stato di liquidazione nella fattura | UC-ACC-04, UC-FIS-01 |
| FEL13 | «IBAN» | vuoto | un IBAN valido | Stampato nelle fatture pagate con bonifico | UC-ACC-04, UC-FIS-01 |
| FEL14 | «Codice destinatario del frantoio» | vuoto | 7 caratteri | Il codice con cui il frantoio riceve le fatture; serve anche per le autofatture | UC-ACC-04, UC-FIS-01, UC-PRP-05 |
| FEL15 | «PEC del frantoio» | vuoto | un indirizzo email | La PEC con cui il frantoio riceve le fatture | UC-ACC-04, UC-FIS-01 |

## Nome e logo (MAR)
Impostazioni › «Marchio del frantoio», per gli amministratori; il Titolare lo trova anche in Configurazione › «Marchio».

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| MAR1 | «Nome del frantoio» | «OilMill» | testo, al massimo 120 caratteri | Il nome nella barra in alto, nella pagina di accesso, sulla vista pubblica, sulle ricevute e sui documenti | UC-ACC-04, UC-MOL-03, UC-CON-04 |
| MAR2 | «Logo del frantoio» | nessuno | immagine PNG, JPEG, WebP o GIF, al massimo 2 MB e 4096 pixel per lato | Il logo nella barra in alto, nelle viste pubbliche e nella dashboard | UC-ACC-04, UC-MOL-03 |

## Canali email e SMS verso i clienti (CAN)
Configurazione › «Email (SMTP)» e «SMS». Solo il Titolare. La password dell'email e il token degli SMS si scrivono qui ma non si rileggono mai: in questa pagina non sono riportati.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| CAN1 | «Abilita email» | No | Sì, No | Acceso: l'ufficio può inviare avvisi e riepiloghi per email | UC-COM-02, UC-PAG-04, UC-CON-05 |
| CAN2 | «Host» | vuoto | indirizzo del server di posta | Il server da cui partono le email | UC-COM-02 |
| CAN3 | «Porta» | 587 | un numero di porta | La porta del server di posta | UC-COM-02 |
| CAN4 | «Utente» | vuoto | testo | L'utente con cui il gestionale accede al server di posta | UC-COM-02 |
| CAN5 | «Usa TLS» | Sì | Sì, No | Il collegamento al server di posta è cifrato | UC-COM-02 |
| CAN6 | «Email del mittente» | vuoto | un indirizzo email | L'indirizzo da cui il cliente vede arrivare le email | UC-COM-02 |
| CAN7 | «Abilita SMS» | No | Sì, No | Acceso: l'ufficio può inviare avvisi per SMS, e la prenotazione può mandare il codice di conferma | UC-COM-02, UC-CON-05 |
| CAN8 | «URL del webhook» | vuoto | un indirizzo internet | Il servizio esterno che spedisce gli SMS | UC-COM-02 |
| CAN9 | «Mittente» (SMS) | vuoto | testo | Il nome o il numero con cui arrivano gli SMS | UC-COM-02 |

## Accesso con account esterno (ACC)
Configurazione › «Impostazioni SSO / OAuth» e «Regole di accesso SSO». Solo il Titolare. Oggi l'accesso esterno è spento (decisione già presa). Il «Client secret» non è riportato.

| ID | Impostazione | Valore iniziale | Valori possibili | Che cosa cambia | Casi d'uso |
|---|---|---|---|---|---|
| ACC1 | «Abilita l'accesso SSO / OAuth» | No | Sì, No | Acceso: si entra anche con l'account di un servizio esterno | UC-ACC-01 |
| ACC2 | «Issuer del provider (URL)» | vuoto | un indirizzo internet sicuro e semplice: senza parametri, frammento, credenziali o spazi | Il servizio esterno che riconosce le persone; la sua configurazione si legge solo a quell'indirizzo | UC-ACC-01 |
| ACC3 | «Client ID» | vuoto | testo | Il nome con cui il gestionale è registrato presso il servizio esterno | UC-ACC-01 |
| ACC4 | «URL di callback» | vuoto: l'indirizzo in uso | un indirizzo internet | L'indirizzo a cui il servizio esterno rimanda dopo l'accesso | UC-ACC-01 |
| ACC5 | «Pagina dopo l'accesso» | la pagina iniziale | una pagina del gestionale | Dove arriva la persona dopo l'accesso | UC-ACC-01 |
| ACC6 | «Claim dei gruppi» | «groups» | testo | Dove il servizio esterno indica i gruppi della persona | UC-ACC-01, UC-ACC-02 |
| ACC7 | «Scope» | «openid email profile groups» | testo | Quali informazioni sulla persona si chiedono al servizio esterno | UC-ACC-01 |
| ACC8 | «Mappa gruppi → ruoli» | vuota | per ogni ruolo, i gruppi del servizio esterno | Quale ruolo riceve chi appartiene a un gruppo; si aggiorna a ogni accesso, con più gruppi vale il ruolo più alto | UC-ACC-01, UC-ACC-02 |
| ACC9 | «Ruolo di chi non è in nessun gruppo mappato» | «Nessuno: accesso negato» | «Nessuno: accesso negato», «Visualizzatore», «Mulettista», «Tablet», «Ufficio»; mai amministratore o Titolare | Il ruolo di chi entra senza un gruppo riconosciuto | UC-ACC-01, UC-ACC-02 |
| ACC10 | «Consenti l'accesso locale (utente e password) quando l'SSO è attivo» | Sì | Sì, No | Spento: con l'accesso esterno attivo non si entra più con utente e password | UC-ACC-01 |
| ACC11 | «Crea automaticamente i nuovi utenti SSO (con il ruolo dei loro gruppi)» | Sì | Sì, No | Acceso: chi entra per la prima volta dal servizio esterno riceve un utente da solo | UC-ACC-01, UC-ACC-02 |

## Cose da sapere
Comportamenti trovati leggendo il programma che il titolare deve conoscere prima di confermare i valori.

| ID | Che cosa | Perché conta |
|---|---|---|
| N1 | «Conservazione degli eventi tecnici» (ARC4) vale solo per le voci tecniche, un elenco fisso (vedi [UC-CTR-03](casi-uso/controllo/UC-CTR-03-registro-attivita.md) R18). Le modifiche a queste regole, le correzioni dell'olio, le conferme SIAN, le pesate eliminate e gli annullamenti non si cancellano mai, qualunque sia il valore. Un utente che compare in queste voci non si elimina: si disattiva. | Prima si cancellava tutto dopo 30 giorni. Ora il registro dimostra chi ha fatto che cosa anche anni dopo; un tipo di voce nuovo si conserva finché qualcuno non lo mette tra quelli tecnici. |
| N2 | «Autofattura differita mensile» (PRP8) si può accendere, ma nessuna funzione la legge: oggi non cambia nulla. | Chi la accende crede di avere l'autofattura mensile, che invece non viene preparata. |
| N3 | Le impostazioni dell'integrazione con gli impianti (IMP1-IMP4) non hanno una scheda e nessuna funzione le usa. | Non vanno confermate ora: servono solo se si farà il collegamento con gli impianti. |
| N4 | «Kg moliti all'ora» e «Kg moliti al giorno» (MOL6, MOL7) si salvano ma nessuna pagina li mostra né li usa nelle stime. | Si possono lasciare a 0; se volete una stima basata sui kg l'informazione va chiesta. |
| N5 | I tempi attesi (MOL3-MOL5: 50, 15 e 25 minuti) sostituiscono sempre le medie misurate: le stime dell'attesa usano i tempi veri del frantoio solo se il valore è 0. | Se i tempi reali sono diversi, il televisore e il portale mostrano attese sbagliate per tutta la campagna. |
| N6 | L'intervallo della densità del confezionamento (CNF4, CNF5) si può cambiare, ma il controllo SIAN «Densità nell'intervallo» (SIC14) usa sempre 0,9000-0,9300. | Cambiando l'intervallo, il confezionamento e il registro SIAN danno avvisi diversi sullo stesso lotto. |
| N7 | Le modifiche a «Tara per cassone» e «Peso massimo per un cassone» (PES1, PES2) non restano nel «Registro attività», e il programma non controlla che siano maggiori di zero. | Una tara cambiata cambia il netto di tutte le pesate successive senza traccia di chi l'ha cambiata (regola R21 di [UC-CON-01](casi-uso/conferimento/UC-CON-01-registrare-pesata.md)). |
| N8 | Con i «Prezzi» di riserva a 0 €/kg (PRZ1, PRZ2), le pesate di un giorno senza un listino in vigore hanno prezzo zero. Nei «Ricavi di oggi» una pesata senza prezzo proprio prende il prezzo di riserva anche quando c'è un listino (succede solo per pesate senza prezzo, per esempio importate: da verificare). | Prima di iniziare la campagna serve un listino in vigore, oppure prezzi di riserva veri. |
| N9 | «Moliture contemporanee» (MOL2) vale 1: finché una partita è in molitura, l'avvio di un'altra è rifiutato. | Con più linee o più moliture insieme il valore va alzato. |
| N10 | Tra i punti che possono bloccare la consegna (CRE9) ci sono anche «Molitura senza registrazione SIAN» e «SIAN diverso dall'olio misurato». | Bloccandoli, la consegna dell'olio dipende dal registro SIAN: oggi è una scelta possibile, non attiva. |
| N11 | La descrizione della scheda «Banco» parla ancora dello «sfuso al consumatore», ma quell'impostazione è stata tolta: la vendita di sfuso a un consumatore è sempre rifiutata. | Il testo della scheda è da correggere; la regola non è più configurabile. |
| N12 | I limiti della prenotazione online sui codici (300 al giorno, 6 al giorno per contatto) e le 3 prenotazioni attive per contatto sono fissi: non si cambiano dalle «Regole amministrative». | Se servono valori diversi vanno chiesti a chi installa il programma. |
| N13 | Se l'accesso esterno è impostato da chi installa il programma, le impostazioni ACC1-ACC11 si riscrivono a ogni avvio e la pagina le mostra come gestite dall'ambiente. | Una modifica fatta dalla pagina può sparire al riavvio successivo. |
| N14 | Nome e logo (MAR1, MAR2) li cambiano gli amministratori, nel riquadro «Marchio del frantoio» di «Impostazioni»; il Titolare anche da «Configurazione», che mostra lo stesso riquadro. | Vedi UC-ACC-04 R17. |
| N15 | Le scelte provvisorie n. 4, 5, 8, 9, 10, 11, 13, 17, 18, 19, 20, 23 e 28 non sono impostazioni: si confermano nei casi d'uso che le descrivono. | Qui sono marcate solo le scelte che hanno un'impostazione. |
| N16 | «Possono rettificare» (GIA3) vale per la giacenza iniziale e lo storno della sansa e per lo storno delle acque di vegetazione, ma **non** per la giacenza iniziale e le perdite delle acque di vegetazione: quelle le registra chiunque lavori in ufficio. | Con «Solo gli amministratori» ci si aspetta che anche le rettifiche delle acque siano riservate. |
| N17 | La pagina «Regole amministrative» la vedono solo il Titolare e l'Amministrazione. L'ufficio non può consultare le regole che applica ogni giorno (per esempio il ritiro con saldo aperto o le regole del banco), anche se il programma gliele lascerebbe leggere. | Chi lavora al banco o alla consegna non sa quale regola lo sta fermando. |
| N18 | La tolleranza tra olio misurato e registrato (SIA11) esiste e il programma calcola il segnale «misurato ≠ registrato», ma la scheda «Registro SIAN» non ha il campo e nessuna pagina mostra il segnale. | Finché la scheda non avrà il campo, il valore resta 0,00 % e si cambia solo con un intervento tecnico. |

<!-- tecnico -->
## Riferimenti tecnici

- Modello: `AdminPolicy` in `apps/backend/oilmill/models.py` (`SECTIONS` con 17 sezioni e 123 campi, `ROLE_FIELDS`, `RETIRED_FIELDS = ("retail_bulk_sale",)`, `CheckConstraint` dei limiti); `AppConfiguration` e `WeighingConfiguration` nello stesso file.
- Sezioni servite dai pacchetti: `compliance` (`services/compliance.update_policy`, `clean_policy`), `stock` (`views/stock.StockPolicyView`), `credits` (`views/credits._validate_policy`), `notifications` (`views/reminders.NotificationsPolicyView`, lettura anche `OFFICE`), `bottling` (`services/bottling.validate_policy`), `sian` (`services/sian/review.update_policy`, CUAA mascherato nell'audit). Le altre con `views/policy_sections.section_view` e `services/policy_sections` (`validate`, `SECTION_CHECKS`, audit `policy.changed`).
- Endpoint: `GET` (STAFF) e `PATCH` (ADMINS) `/api/v1/admin-policy/<section>/`; `/api/v1/app-settings/` (`views/settings_dashboard.AppSettingsView`: GET pubblico ridotto, PATCH ADMINS, campi `oidc_*` e `notification_*` solo superuser, audit `settings.changed` con i soli nomi dei campi); `/api/v1/weighing-settings/` (`WeighingSettingsView`: lettura INTAKE, PATCH ADMINS, **senza audit**, nessun validatore di positività in `WeighingConfigurationSerializer`).
- UI: `apps/web-ui/src/pages/AdminPoliciesPage.jsx` (16 schede; `plant` senza pannello), `SettingsPage.jsx` (sezioni del frantoio solo `superuser`/`admin`), `features/bottling/MillLegalDataPanel.jsx`, `features/einvoicing/MillEInvoiceDataPanel.jsx`, `AdminPage.jsx` («Configurazione», route solo `superuser`).
- N1: `oilmill/audit_retention.py` (`TECHNICAL_EVENT_TYPES`, `retention_class`, `within_retention`, `purge_expired_audit_events` solo sugli eventi `technical`), `AuditEvent.retention_class` (`db_default` `regulatory`), task `purge-audit-events` (`config/settings.py`, crontab 03:15), default `audit_history_days=400` (migrazioni `0137`-`0138`: il 30 diventa 400); utenti con storico: `services/audit.refuse_deleting_history` (409 `user_has_regulatory_history`). Commit ce8cc93. N18: `AdminPolicy.sian_measured_tolerance_percent` (commit 7ffc18f, migrazione `0139`), assente da `features/sian/SianPolicyPanel.jsx` (`FIELDS`, righe 19-20); `measured` di `services/sian/bodies.line_body` non letto dalla UI. N2: `self_invoice_deferred` non letto da nessun modulo fuori da `models.py`. N5: `services/insights.py` righe 73-75 (`config or actual`). N6: `services/sian/checks.DENSITY_MIN/DENSITY_MAX` costanti contro `bottling_density_min/max`. N8: `services/pricing._config_price`, `services/analytics.default_price`. N9: `services/queue.py` `capacity_full`. N12: `BOOKING_VERIFICATIONS_PER_DAY`, `BOOKING_VERIFICATIONS_PER_CONTACT_PER_DAY` (variabili d'ambiente `OILMILL_BOOKING_*`), `services/booking.ACTIVE_PER_CONTACT = 3`. N13: `AppConfigurationSerializer.sso_managed_by_env`, `manage.py configure_sso`.
- Controlli SIAN: `services/sian/checks.CHECKS` (9 fissi, 17 configurabili, `establishment_code` blocco con adattatore ufficiale).
- Soglie di legge citate: `FASCICOLO_SELF_USE_MAX` 350 kg, `CASH_LIMIT` 5000 €, `SIAN_REG_DAYS` 6, `SIAN_REG_DAYS_NO_BROADBAND` 7, `B2B_TERMS_AGREEMENT_OVER` 60, `DEFAULT_VAT_RATE` 4 % (migrazioni `0061`, `0072`, `0077`).

| ID | Campo | Sezione tecnica | Letto da |
|---|---|---|---|
| AUT1 | `AdminPolicy.self_use_cap_kg` | compliance | `services/compliance.py` |
| AUT2 | `AdminPolicy.self_use_prewarning_ratio` | compliance | `services/compliance.py` |
| AUT3 | `AdminPolicy.self_use_policy` | compliance | `services/compliance.guard_milling_start`, `services/molenda.py` |
| AUT4 | `AdminPolicy.forecast_yield_mode` | compliance | `services/compliance.py` |
| AUT5 | `AdminPolicy.forecast_yield_percent` | compliance | `services/compliance.py` |
| AUT6 | `AdminPolicy.forecast_yield_fallback_percent` | compliance | `services/compliance.py` |
| AUT7 | `AdminPolicy.oil_correction_roles` | compliance | `services/compliance.py`, `permissions.policy_roles` |
| AUT8 | `AdminPolicy.oil_correction_four_eyes_percent` | compliance | `services/compliance.py` |
| AUT9 | `AdminPolicy.oil_edit_lock` | compliance | `services/compliance.oil_edit_allowed` |
| AUT10 | `AdminPolicy.self_use_previous_weighings_days` | compliance | `services/compliance.py` |
| GIA1 | `AdminPolicy.default_milling_destination` | stock | `services/stock.py` |
| GIA2 | `AdminPolicy.multi_owner_tank_policy` | stock | `services/stock.py`, `services/molenda.py` |
| GIA3 | `AdminPolicy.stock_adjustment_roles` | stock | `services/stock.py`, `byproducts.py`, `pomace.py`, `vegetation_water.py`, `bottling.py` |
| GIA4 | `AdminPolicy.molenda_tank_required` | stock | `services/molenda.py` (`molenda_tank_required`, `molenda_without_tank`) |
| GIA5 | `AdminPolicy.mixed_origin_tank_policy` | stock | `services/stock.py` |
| GIA6 | `AdminPolicy.sian_no_broadband` | stock | `services/thresholds.py`, `services/sian/register.py` |
| CRE1 | `AdminPolicy.payment_terms_b2b_days` | credits | `services/credits.py` |
| CRE2 | `AdminPolicy.payment_terms_private_days` | credits | `services/credits.py` |
| CRE3 | `AdminPolicy.member_due_rule` | credits | `services/credits.py` |
| CRE4 | `AdminPolicy.member_payment_terms_days` | credits | `services/credits.py` |
| CRE5 | `AdminPolicy.pickup_open_balance_policy` | credits | `services/credits.py` (`open_balance`) |
| CRE6 | `AdminPolicy.cash_split_window_days` | credits | `services/credits.py`, `retail.py`, `byproducts.py` |
| CRE7 | `AdminPolicy.payment_document_policy` | credits | `services/credits.py`, `byproducts.py` |
| CRE8 | `AdminPolicy.reconciliation_close_roles` | credits | `views/reconciliation.py` |
| CRE9 | `AdminPolicy.reconciliation_item_policies` | credits | `services/reconciliation.severity_for`, `delivery_blockers` |
| CRE10 | `AdminPolicy.reconciliation_reminder_days` | credits | `services/staff_alerts.py` |
| CRE11 | `AdminPolicy.document_unmatched_grace_days` | credits | `services/reconciliation.py`, `purchases.py` |
| CRE12 | `AdminPolicy.price_list_vat_mode` | credits | `services/pricing.py`, `retail.py`, `byproducts.py`, `einvoicing/drafts.py` |
| CRE13 | `AdminPolicy.milling_certification_grace_days` | credits | `services/reconciliation.py` |
| NOT1 | `AdminPolicy.reminder_min_interval_days` | notifications | `services/notices.py` |
| NOT2 | `AdminPolicy.reminder_requires_consent` | notifications | `services/notices.py` |
| NOT3 | `AdminPolicy.push_staff_events` | notifications | `services/staff_alerts.py` |
| NOT4 | `AdminPolicy.staff_digest_enabled` | notifications | `services/staff_alerts.daily_digest` |
| NOT5 | `AdminPolicy.push_enabled` | notifications | `push_notifications.py` (b2954aa7, migrazione 0157) |
| CNF1 | `AdminPolicy.lot_format` | bottling | `services/bottling.py` |
| CNF2 | `AdminPolicy.packaged_max_liters` | bottling | `services/bottling.py` |
| CNF3 | `AdminPolicy.packaged_max_liters_catering` | bottling | `services/bottling.py` |
| CNF4 | `AdminPolicy.bottling_density_min` | bottling | `services/bottling.py` |
| CNF5 | `AdminPolicy.bottling_density_max` | bottling | `services/bottling.py` |
| CNF6 | `AdminPolicy.bottling_autoclose` | bottling | `services/bottling.py` |
| CNF7 | `AdminPolicy.bottling_default_labelled` | bottling | `services/bottling.py` |
| SIA1 | `AdminPolicy.sian_confirm_roles` | sian | `services/sian/review.py`, `services/reconciliation.py` |
| SIA2 | `AdminPolicy.sian_four_eyes` | sian | `services/sian/review.py` |
| SIA3 | `AdminPolicy.sian_due_warning_days` | sian | `services/sian/review.due_filter` |
| SIA4 | `AdminPolicy.sian_check_policies` | sian | `services/sian/checks.severity` |
| SIA5 | `AdminPolicy.sian_export_adapter` | sian | `services/sian/submissions.py`, `adapters` |
| SIA6 | `AdminPolicy.sian_establishment_code` | sian | `services/sian/checks.py`, `adapters/provisional_csv_v0.py` |
| SIA7 | `AdminPolicy.sian_operator_cuaa` | sian | `services/sian/review.py` |
| SIA8 | `AdminPolicy.sian_registry_start_date` | sian | `services/sian/sources.py`, `reconciliation_sian.py`, `pomace.py` |
| SIA9 | `AdminPolicy.sian_default_origin_code` | sian | `services/sian/sources.py`, `bulk_oil.py`, `bottling.py` |
| SIA10 | `AdminPolicy.sian_rettifica_four_eyes` | sian | `services/sian/review.py` |
| SIA11 | `AdminPolicy.sian_measured_tolerance_percent` | sian (nessun campo in `SianPolicyPanel.jsx`) | `services/sian/bodies.measured_body`, `views/sian._context`; validazione `services/sian/review._percent` |
| SIC1-SIC17 | chiavi di `sian_check_policies`: `stock_non_negative`, `olive_stock_non_negative`, `category_consistent`, `origin_required`, `tl_t9_balance`, `subject_code`, `tank_code`, `pending_correction`, `document_required`, `dop_fields_required`, `older_drafts_pending`, `chronological_order`, `deadline`, `density_range`, `code_unverified`, `fascicolo`, `establishment_code` | sian | `services/sian/checks.CHECKS` |
| SOT1 | `AdminPolicy.byproduct_unverified_sale` | byproducts | `services/byproducts.py`, `retail.py` |
| SOT2 | `AdminPolicy.sian_pomace_percent` | byproducts | `services/pomace.py` |
| SOT3 | `AdminPolicy.pomace_ownership_default` | byproducts | `services/pomace.py` |
| SOT4 | `AdminPolicy.pomace_value_per_tonne` | byproducts | `services/pomace.py` |
| SPA1 | `AdminPolicy.spreading_region` | spreading | `services/spreading.py`, `vegetation_water.py` |
| SPA2 | `AdminPolicy.av_storage_warning_days` | spreading | `services/vegetation_water.py` |
| QUA1 | `AdminPolicy.classification_analysis_required` | quality | `services/quality.py` |
| QUA2 | `AdminPolicy.classification_analysis_required_lampante` | quality | `services/quality.py` |
| QUA3 | `AdminPolicy.analysis_sample_after_last_load` | quality | `services/quality.py` |
| QUA4 | `AdminPolicy.analysis_max_age_days` | quality | `services/quality.py` |
| QUA5 | `AdminPolicy.lab_accreditation_check` | quality | `services/quality.py` |
| QUA6 | `AdminPolicy.panel_recognition_check` | quality | `services/quality.py` |
| QUA7 | `AdminPolicy.cold_flag_mode` | quality | `services/quality_cold.py` |
| QUA8 | `AdminPolicy.quality_document_retention_years` | quality | `services/archive.py` |
| QUA9 | `AdminPolicy.cold_declaration_submitted_on` | quality | `services/quality_cold.py` |
| QUA10 | `AdminPolicy.cold_declaration_ref` | quality | `services/quality_cold.py` |
| QUA11 | `AdminPolicy.cold_declaration_withdrawn_on` | quality | `services/quality_cold.py` |
| QUA12 | `AdminPolicy.analysis_parameters_required` | quality | `services/quality.py` |
| QUA13 | `AdminPolicy.analysis_representativeness` | quality | `services/quality.py` |
| QUA14 | `AdminPolicy.cold_temperature_points` | quality | `services/quality_cold.py` (`LIST_FIELDS`) |
| FAT1 | `AdminPolicy.einvoice_adapter` | einvoicing | `services/einvoicing/issue.py` |
| FAT2 | `AdminPolicy.rt_adapter` | einvoicing | `services/einvoicing/rt.py` |
| FAT3 | `AdminPolicy.einvoice_retention_years` | einvoicing | `services/archive.py`, `einvoicing/issue.py` |
| FAT4 | `AdminPolicy.bollo_charged_to_customer` | einvoicing | `services/einvoicing/drafts.py` |
| HAC1 | `AdminPolicy.haccp_retention_years` | haccp | `services/haccp.py`, `archive.py` |
| HAC2 | `AdminPolicy.haccp_expiry_warning_days` | haccp | `services/haccp.py` |
| HAC3 | `AdminPolicy.haccp_storage_min_celsius` | haccp | `services/haccp.py` |
| HAC4 | `AdminPolicy.haccp_storage_max_celsius` | haccp | `services/haccp.py` |
| PRP1 | `AdminPolicy.own_milling_pooling` | own_account | `services/purchases.py`, `queue.py`, `partita.py` |
| PRP2 | `AdminPolicy.own_milling_codes` | own_account | `services/purchases.py`, `sian/sources.py` |
| PRP3 | `AdminPolicy.a1_aggregation` | own_account | `services/purchases.py`, `sian/sources.py` |
| PRP4 | `AdminPolicy.purchase_contract_required` | own_account | `services/purchases.py` |
| PRP5 | `AdminPolicy.perishable_olives` | own_account | `services/purchases.py` |
| PRP6 | `AdminPolicy.bulk_sale_unclassified` | own_account | `services/bulk_oil.py` |
| PRP7 | `AdminPolicy.bulk_sale_invoice_mode` | own_account | `services/bulk_oil.py`, `einvoicing/drafts.py` |
| PRP8 | `AdminPolicy.self_invoice_deferred` | own_account | nessuno (N2); il PATCH rifiuta `true` con 400 `invalid_policy` (5b5361aa, migrazioni 0144-0145) |
| PRP9 | `AdminPolicy.einvoice_ali_comp` | own_account | `services/einvoicing/drafts.py` |
| PRP10 | `AdminPolicy.supplier_payment_due_warning_days` | own_account | `services/purchases.py` |
| PRP11 | `AdminPolicy.supplier_payment_void_roles` | own_account | `services/purchases.py`, `permissions.policy_roles` |
| COO1 | `AdminPolicy.cooperative_mode` | cooperative | `services/cooperative.py` |
| COO2 | `AdminPolicy.member_delivery_default` | cooperative | `services/cooperative.py` |
| COO3 | `AdminPolicy.share_nominal_value` | cooperative | `services/cooperative.py` |
| COO4 | `AdminPolicy.share_value_min` | cooperative | `services/cooperative.py` |
| COO5 | `AdminPolicy.share_value_max` | cooperative | `services/cooperative.py` |
| COO6 | `AdminPolicy.advance_max_ratio` | cooperative | `services/cooperative_settlement.py` |
| COO7 | `AdminPolicy.member_invoice_mode` | cooperative | `services/cooperative_settlement.py` |
| COO8 | `AdminPolicy.ristorno_withholding` | cooperative | `services/cooperative_settlement.py` |
| COO9 | `AdminPolicy.prevalence_warning_ratio` | cooperative | `services/cooperative.py` |
| COO10 | `AdminPolicy.member_price_vat_mode` | cooperative | `services/cooperative_settlement.py` |
| COO11 | `AdminPolicy.cooperative_vat_regime` | cooperative | `services/cooperative_settlement.py` |
| COO12 | `AdminPolicy.social_year_start_month` | cooperative | `services/cooperative.py`, `cooperative_settlement.py` |
| PRE1 | `AdminPolicy.booking_enabled` | booking | `services/booking.py` (`_booking_checks`: informativa pubblicata) |
| PRE2 | `AdminPolicy.booking_confirmation` | booking | `services/booking.py` |
| PRE3 | `AdminPolicy.booking_capacity_ratio` | booking | `services/booking.py` |
| PRE4 | `AdminPolicy.booking_window_days` | booking | `services/booking.py` |
| PRE5 | `AdminPolicy.booking_cutoff_hours` | booking | `services/booking.py` |
| PRE6 | `AdminPolicy.booking_cancel_cutoff_hours` | booking | `services/booking.py` |
| PRE7 | `AdminPolicy.booking_no_show_limit` | booking | `services/booking.py` |
| PRE8 | `AdminPolicy.booking_queue_priority` | booking | `services/booking.py`, `queue.py` |
| PRE9 | `AdminPolicy.booking_overbooking_ratio` | booking | `services/booking.py` |
| PRE10 | `AdminPolicy.booking_retention_days` | booking | `services/booking.py` |
| ETI1 | `AdminPolicy.tmc_default_months` | labels | `services/bottling.py` |
| ETI2 | `AdminPolicy.tmc_warning_months` | labels | `services/bottling.py` |
| ETI3 | `AdminPolicy.third_party_label_mode` | labels | `services/labels.py` |
| ETI4 | `AdminPolicy.label_quantity_min_digit_mm` | labels | `services/labels.py` |
| BAN1 | `AdminPolicy.retail_require_rt_document` | retail | `services/retail.py`, `reconciliation.severity_for` |
| BAN2 | `AdminPolicy.retail_s0_period` | retail | `services/retail.py`, `sian/sources.py` |
| BAN3 | `AdminPolicy.retail_return_restock` | retail | `services/retail.py` |
| BAN4 | `AdminPolicy.retail_void_roles` | retail | `services/retail.py`, `permissions.policy_roles` |
| IMP1 | `AdminPolicy.plant_ingest_enabled` | plant | solo `views/plant.py` (sezione segnaposto di WH-I) |
| IMP2 | `AdminPolicy.plant_temperature_interval_seconds` | plant | solo `views/plant.py` |
| IMP3 | `AdminPolicy.plant_sample_retention_days` | plant | solo `views/plant.py` |
| IMP4 | `AdminPolicy.plant_oil_mismatch_percent` | plant | solo `views/plant.py` |
| PES1 | `WeighingConfiguration.box_tare_kg` | weighing-settings | `WeighingConfiguration.calculate_tare` |
| PES2 | `WeighingConfiguration.single_box_weight_limit_kg` | weighing-settings | `WeighingConfiguration.box_count_for` |
| MOL1 | `AppConfiguration.milling_due_days` | app-settings | `services/queue.due_date_after`, `views/queue.py` |
| MOL2 | `AppConfiguration.milling_capacity` | app-settings | `services/queue.lock_capacity`, `services/insights.py` |
| MOL3 | `AppConfiguration.expected_milling_minutes` | app-settings | `services/insights.py` |
| MOL4 | `AppConfiguration.expected_weighing_to_queue_minutes` | app-settings | `services/insights.py` |
| MOL5 | `AppConfiguration.expected_queue_to_milling_minutes` | app-settings | `services/insights.py` |
| MOL6 | `AppConfiguration.expected_kg_per_hour` | app-settings | `services/insights.py` (solo restituito, la UI non lo legge) |
| MOL7 | `AppConfiguration.expected_kg_per_day` | app-settings | `services/insights.py` (solo restituito, la UI non lo legge) |
| MOL8 | `AppConfiguration.oil_density_kg_per_l` | app-settings | `services/oil.py`, `stock.py`, `tanks.py`, `molenda.py`, `compliance.py`, `sian/sources.py` |
| MOL9 | `AppConfiguration.expected_yield_percent` | app-settings | tablet (dati pubblici a QUEUE_OPERATORS), `services/purchases.py` (`yield_out_of_range`) |
| MOL10 | `AppConfiguration.yield_warning_min_percent` | app-settings (Impostazioni › Molitura e tempi attesi) | `services/oil.py:156` |
| MOL11 | `AppConfiguration.yield_warning_max_percent` | app-settings (Impostazioni › Molitura e tempi attesi) | `services/oil.py:156` |
| PRZ1 | `AppConfiguration.member_price_per_kg` | app-settings | `services/pricing._config_price`, `services/analytics.default_price` |
| PRZ2 | `AppConfiguration.non_member_price_per_kg` | app-settings | `services/pricing._config_price`, `services/analytics.default_price` |
| ARC1 | `AppConfiguration.auto_enqueue_validated_weighings` | app-settings | `views/weighings.py` (validate) |
| ARC2 | `AppConfiguration.archived_view_mode` | app-settings | `views/queue.py` |
| ARC3 | `AppConfiguration.archived_view_limit` | app-settings | `views/queue.py` |
| ARC4 | `AppConfiguration.audit_history_days` (`default=400`, solo `AuditEvent.retention_class=technical`) | app-settings | `oilmill/audit_retention.py` (`TECHNICAL_EVENT_TYPES`, `within_retention`), task `purge_audit_events`, `views/weighings.AuditEventsView`, `views/queue.py` (cronologia) |
| ARC5 | `AppConfiguration.partita_join_mode` | app-settings (Impostazioni › Coda, archivio e storico) | `services/queue._join_mode`, `views/weighings.py` |
| CDA1 | `AppConfiguration.public_queue_carousel_enabled` | app-settings | UI vista pubblica |
| CDA2 | `AppConfiguration.public_queue_max_cards_per_page` | app-settings | UI vista pubblica (1-100 solo lato UI) |
| CDA3 | `AppConfiguration.public_queue_carousel_seconds` | app-settings | UI vista pubblica (1-300 solo lato UI) |
| FRA1 | `AppConfiguration.legal_name` | app-settings | `services/delivery_notes.py`, `labels.py`, `spreading.py`, `einvoicing/parties.py` |
| FRA2 | `AppConfiguration.registered_office` | app-settings | `services/delivery_notes.py` |
| FRA3 | `AppConfiguration.plant_address` | app-settings | `services/delivery_notes.py`, `labels.py`, `spreading.py` |
| FRA4 | `AppConfiguration.vat_number` | app-settings | `services/delivery_notes.py`, `einvoicing` |
| FRA5 | `AppConfiguration.tax_code` | app-settings | `services/delivery_notes.py`, `einvoicing` |
| FEL1 | `AppConfiguration.fiscal_regime_code` | app-settings | `services/einvoicing/parties.py` (`mill_fiscal_data_missing`) |
| FEL2 | `AppConfiguration.seat_address` | app-settings | `services/einvoicing` |
| FEL3 | `AppConfiguration.seat_street_number` | app-settings | `services/einvoicing` |
| FEL4 | `AppConfiguration.seat_postal_code` | app-settings | `services/einvoicing` |
| FEL5 | `AppConfiguration.seat_city` | app-settings | `services/einvoicing` |
| FEL6 | `AppConfiguration.seat_province` | app-settings | `services/einvoicing` |
| FEL7 | `AppConfiguration.seat_country_code` | app-settings | `services/einvoicing` |
| FEL8 | `AppConfiguration.rea_office` | app-settings | `services/einvoicing` |
| FEL9 | `AppConfiguration.rea_number` | app-settings | `services/einvoicing` |
| FEL10 | `AppConfiguration.share_capital` | app-settings | `services/einvoicing` |
| FEL11 | `AppConfiguration.sole_shareholder` | app-settings | `services/einvoicing` |
| FEL12 | `AppConfiguration.liquidation_status` | app-settings | `services/einvoicing` |
| FEL13 | `AppConfiguration.iban` | app-settings | `services/einvoicing` |
| FEL14 | `AppConfiguration.sdi_recipient_code` | app-settings | `services/einvoicing` |
| FEL15 | `AppConfiguration.pec` | app-settings | `services/einvoicing` |
| MAR1 | `AppConfiguration.mill_name` | app-settings | `public_payloads.py`, `services/pdf.py`, `receipts.py`, `notices.py`, `delivery_notes.py`, `labels.py` |
| MAR2 | `AppConfiguration.mill_logo` | app-settings | `AppSettingsView` (dati pubblici); controlli `AppConfigurationSerializer.validate_mill_logo` e `services/images.check_size` (`MAX_SIDE` 4096) |
| CAN1 | `AppConfiguration.notification_email_enabled` | app-settings (superuser) | `services/notices.py` |
| CAN2 | `AppConfiguration.notification_smtp_host` | app-settings (superuser) | `services/notices.py` |
| CAN3 | `AppConfiguration.notification_smtp_port` | app-settings (superuser) | `services/notices.py` |
| CAN4 | `AppConfiguration.notification_smtp_username` | app-settings (superuser) | `services/notices.py` |
| CAN5 | `AppConfiguration.notification_smtp_use_tls` | app-settings (superuser) | `services/notices.py` |
| CAN6 | `AppConfiguration.notification_from_email` | app-settings (superuser) | `services/notices.py` |
| CAN7 | `AppConfiguration.notification_sms_enabled` | app-settings (superuser) | `services/notices.py` (anche `services/booking.channel_status`) |
| CAN8 | `AppConfiguration.notification_sms_webhook_url` | app-settings (superuser) | `services/notices.py` |
| CAN9 | `AppConfiguration.notification_sms_sender` | app-settings (superuser) | `services/notices.py` |
| ACC1 | `AppConfiguration.oidc_enabled` | app-settings (superuser) | `services/sso.py` (con `OILMILL_OIDC_ENABLED`) |
| ACC2 | `AppConfiguration.oidc_provider_url` | app-settings (superuser) | `services/sso.py` |
| ACC3 | `AppConfiguration.oidc_client_id` | app-settings (superuser) | `services/sso.py` |
| ACC4 | `AppConfiguration.oidc_callback_url` | app-settings (superuser) | `services/sso.py` |
| ACC5 | `AppConfiguration.oidc_login_redirect_url` | app-settings (superuser) | `services/sso.py` |
| ACC6 | `AppConfiguration.oidc_group_attribute` | app-settings (superuser) | `services/sso.py` |
| ACC7 | `AppConfiguration.oidc_scopes` | app-settings (superuser) | `services/sso.py` |
| ACC8 | `AppConfiguration.oidc_role_map` | app-settings (superuser) | `services/sso.py` |
| ACC9 | `AppConfiguration.oidc_default_role` | app-settings (superuser) | `services/sso.py` |
| ACC10 | `AppConfiguration.oidc_allow_local_login` | app-settings (superuser) | `services/sso.py` |
| ACC11 | `AppConfiguration.oidc_auto_create_users` | app-settings (superuser) | `services/sso.py` |

Esclusi perché segreti (scrivibili, mai restituiti, `APP_SECRET_FIELDS`): `oidc_client_secret`, `notification_smtp_password`, `notification_sms_auth_token`. Esclusa `retail_bulk_sale` (`RETIRED_FIELDS`, fuori da `SECTIONS`). Non elencate perché non sono regole generali: `Campaign.forecast_yield_percent` («Resa della campagna»), i registri HACCP con frequenza, gli insiemi di regole dello spandimento per regione (`SpreadingRuleSet`, superuser), la configurazione della bilancia (`ScaleConfiguration`, UC-ACC-05) e le preferenze personali di «Impostazioni».

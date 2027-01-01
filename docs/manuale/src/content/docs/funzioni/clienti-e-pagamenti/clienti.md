---
title: Clienti
description: Creare e correggere l'anagrafica dei clienti e unire i doppioni, con i consensi agli avvisi, il codice soggetto SIAN e l'opposizione ai riepiloghi di pagamento.
sidebar:
  order: 1
---
<!-- uc: UC-CLI-01, UC-CLI-02, UC-CLI-04 -->


L'anagrafica dei clienti che portano olive al frantoio. Pesate, partite, crediti e documenti
fiscali rimandano tutti a un cliente: un dato sbagliato qui finisce nella ricevuta, nella fattura
e nel [registro SIAN](/manuale/funzioni/sian/registro/). La usa il personale d'ufficio.
Dal menu, in **Clienti e vendite**, apri **Clienti**.

<!-- screenshot: customers-elenco | /customers | office | Elenco dei clienti con i filtri sulla qualità dei dati -->

![Elenco dei clienti con i filtri sulla qualità dei dati](../../../../assets/screenshot/customers-elenco.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Aprire la pagina **Clienti** | sì | sì | sì | — | — | — |
| Cercare un cliente nei selettori di pesate e coda | sì | sì | sì | sì | sì | — |
| Creare un cliente al volo, con solo nome e cognome, mentre si assegna una pesata | sì | sì | sì | — | sì | — |
| Creare, modificare ed eliminare un cliente | sì | sì | sì | — | — | — |
| Salvare un cliente senza rete, su questo dispositivo | sì | sì | sì | — | — | — |
| Registrare il consenso agli avvisi e la lingua dei messaggi | sì | sì | sì | — | — | — |
| Registrare l'opposizione ai riepiloghi di pagamento | sì | sì | sì | — | — | — |
| Impostare il codice soggetto SIAN | sì | sì | sì | — | — | — |
| Segnare **Commerciante di olive** e **Operatore dell'olio** | sì | sì | sì | — | — | — |
| Vedere la scheda **Contabilità** (crediti e incassi del cliente) | sì | sì | sì | — | — | — |
| Unire un cliente doppio in quello da tenere | sì | sì | — | — | — | — |

Il **Tablet** e il **Mulettista** vedono del cliente solo numero, nome, comune e provincia: nei
selettori, nella [Vista tablet](/manuale/funzioni/conferimento/vista-tablet/) e dentro pesate e
partite. Nei selettori cercano per numero, nome, comune o badge, mai per codice fiscale, partita
IVA o telefono. Codice fiscale, partita IVA, telefoni, email, indirizzo, data di nascita, stato di
socio, consensi, qualità dei dati, codice SIAN, **Commerciante di olive**, **Operatore dell'olio**,
dati della fattura elettronica, crediti e regime IVA li vede solo il personale d'ufficio.

## Cercare un cliente

1. Dal menu, in **Clienti e vendite**, apri **Clienti**. L'elenco si carica intero e si aggiorna da solo quando un altro
   ufficio, la pesa o questo dispositivo cambiano un cliente.
2. Scrivi nel campo **Cerca clienti** una parte del nome, del numero cliente o di un altro dato. La
   ricerca guarda anche le colonne nascoste, come **Codice fiscale** e **Partita IVA**.
3. Restringi l'elenco con i filtri **Socio**, **Conferitore** e **Provincia**, o con uno dei filtri
   sulla qualità dei dati (vedi [Trovare i dati da correggere](#trovare-i-dati-da-correggere)).

Per un'impresa, cioè un cliente con partita IVA o con un codice fiscale di 11 cifre, la colonna
**Cognome / Ragione sociale** mostra la ragione sociale, e l'ordinamento per quella colonna segue
la ragione sociale.

Alcune colonne sono nascoste: **Ragione sociale**, **Codice fiscale**, **Partita IVA**,
**Toponimo**, **Via**, **Civico**, **CAP**, **Provincia**, **Badge**, **Conferitore**, **Socio** e
**Creato il**. Per mostrarle premi **Colonne** e scegli quelle che ti servono. Filtri, ordinamento e
pagina restano nell'indirizzo della pagina; il testo cercato no, perché può contenere dati
personali.

## Creare un cliente

1. Dal menu, in **Clienti e vendite**, apri **Clienti** e premi **Nuovo cliente**.
2. In **Anagrafica** lascia vuoto **Numero cliente**: il programma assegna il successivo e te lo
   mostra sotto il campo. Scrivi un numero solo se devi riprendere quello di un vecchio archivio
   (lettere, cifre, `.`, `-` e `_`, al massimo 32 caratteri).
3. Compila **Cognome / Ragione sociale** e, per una persona, **Nome**. Per un'impresa con partita
   IVA il nome non serve: in **Cognome / Ragione sociale** va la ragione sociale.
4. In **Dati fiscali (almeno uno)** scrivi **Codice fiscale**, **Partita IVA** o entrambi. Il
   programma toglie spazi e simboli e mette le lettere in maiuscolo.
5. In **Contatti (almeno uno tra telefono e cellulare)** scrivi almeno un numero. Il
   **Cellulare** serve per gli SMS, l'**Email** per i messaggi di posta.
6. In **Indirizzo postale** scegli il **Paese ISO**. Per l'Italia puoi scrivere in **Cerca
   indirizzo** almeno 5 caratteri (per esempio la via e il comune, "Via dell'Esempio 1, Comune di
   Prova") e scegliere la proposta: via, civico, comune, provincia e CAP si compilano da soli. La
   ricerca parte 1 secondo dopo che hai smesso di scrivere. Se il servizio degli indirizzi è
   occupato, il programma riprova da solo una volta dopo 1 secondo. Se il servizio non risponde o
   non è disponibile, il campo resta e sotto compare il motivo: scrivi l'indirizzo nei suoi campi.
   Se il tecnico ha spento i suggerimenti, il campo **Cerca indirizzo** sparisce al primo tentativo:
   scrivi l'indirizzo nei suoi campi.
7. Se non usi la ricerca, compila **Tipo via**, **Nome via** e **Numero civico**, oppure spunta
   **Senza numero civico (SNC)**. In **Comune / Città** scrivi almeno due lettere e scegli il
   comune: **Provincia ISTAT** e **Codice comune** si compilano dal comune.
8. Compila **Residenza anagrafica** solo se è diversa dall'indirizzo postale.
9. In **Dati aggiuntivi** indica, se servono, **Badge**, **Conferitore** e **Socio**. Con le
   funzioni della cooperativa accese **Socio** non si cambia da qui: sotto l'interruttore compare
   "Con la cooperativa attiva lo stato di socio si cambia dal libro soci." (vedi
   [Libro soci e quote](/manuale/funzioni/conto-proprio/cooperativa-soci/)). Accendi
   **Commerciante di olive** per chi compra olive dai produttori e le conferisce. Spunta
   **Operatore dell'olio** per un'impresa che rivende o confeziona olio ma non ha il codice soggetto
   SIAN: sotto la casella compare "Può comprare olio sfuso anche senza codice SIAN.". Vedi
   [Regole e controlli](#regole-e-controlli).
10. Premi **Salva cliente**. Compare il messaggio "Cliente creato" con il numero assegnato.

Il pulsante **Annulla ultima azione** della barra in alto (vedi
[Annullare l'ultima azione](/manuale/per-iniziare/interfaccia/#annullare-lultima-azione)) elimina il
cliente appena creato, finché nessuno lo ha usato.

:::caution
Il numero automatico riparte dal più alto tra i numeri già usati, letto dalla prima sequenza di
cifre di ogni numero. Un numero scritto a mano come «C-2026-7» vale 2026: il cliente creato dopo
riceve 2027. Da quando il programma ha assegnato quel numero la numerazione non torna più indietro,
nemmeno se correggi o elimini il cliente «C-2026-7». Nei numeri scritti a mano non mettere anni o
altri codici: la prima sequenza di cifre deve essere il numero progressivo del cliente.
:::

:::note
Chi registra le pesate, anche il **Mulettista**, può creare un cliente al volo con solo nome e
cognome mentre assegna una pesata (vedi [Pesate](/manuale/funzioni/conferimento/pesate/)). Quel
cliente non ha né dati fiscali né indirizzo: compare in **Da correggere** finché l'ufficio non lo
completa.
:::

## Modificare un cliente

1. Trova il cliente e premi **Modifica** sulla sua riga. Si apre la scheda **Modifica cliente**
   con il numero del cliente.
2. Correggi i campi e premi **Salva cliente**. Compare "Cliente aggiornato".

Su un computer con il mouse puoi anche correggere un singolo campo direttamente nella cella della
tabella (cognome, nome, codice fiscale, partita IVA, via, civico, CAP, telefono, cellulare,
email): conferma con il segno di spunta. Un valore che le regole rifiutano lascia la cella aperta
con il motivo sotto. La ragione sociale di un'impresa non si corregge nella cella: correggila con
**Modifica**.

Se un cliente ha solo il nome completo, senza cognome e nome separati, la scheda **Modifica
cliente** si apre con quel nome in **Cognome / Ragione sociale**.

Il programma invia solo i campi che hai cambiato. Se nel frattempo un altro ufficio ha cambiato lo
stesso cliente, un campo toccato solo da te passa da solo; uno cambiato da entrambi apre la
finestra del conflitto (vedi [Clienti modificati senza rete](#clienti-creati-o-modificati-senza-rete)).
**Annulla ultima azione**, nella barra in alto, rimette i valori di prima, solo se nessuno ha
cambiato il cliente dopo di te.

### Le schede della scheda cliente

Su un cliente esistente la scheda ha più schede. Ognuna ha il suo salvataggio:

| Scheda | Cosa contiene | Dove è spiegata |
|---|---|---|
| **Anagrafica** | i dati del modulo, il consenso agli avvisi, l'opposizione ai riepiloghi, il codice soggetto SIAN | questa pagina |
| **Contabilità** | crediti, incassi, termini di pagamento e regime IVA del cliente | [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/) |
| **Conformità** | destinazione dell'olio e fascicolo aziendale della campagna | [Autoconsumo](/manuale/funzioni/sian/autoconsumo/) |
| **Conto deposito** | l'olio del cliente rimasto nelle botti del frantoio | [Botti](/manuale/funzioni/molitura/botti/) |
| **Fattura elettronica** | codice destinatario, PEC e regime fiscale per la FatturaPA | [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/) |

Mentre una scheda diversa da **Anagrafica** è aperta, il modulo resta com'era ma il pulsante
**Salva cliente** non si vede: torna su **Anagrafica** per salvarlo.

## Registrare il consenso agli avvisi

Il consenso decide se il cliente riceve l'avviso «olio pronto» per email o SMS. Parte spento per
ogni cliente, finché l'ufficio non lo registra.

1. Apri il cliente con **Modifica**.
2. Nel riquadro **Avvisi al cliente** accendi **Avvisi via email**, **Avvisi via SMS** o
   entrambi, secondo quello che il cliente ha chiesto.
3. Scegli la **Lingua dei messaggi**: **Italiano** o **Inglese**.
4. Premi **Salva consenso**. Sotto compare la data dell'ultima modifica.

Il consenso ha un salvataggio suo: **Salva cliente** non lo salva. Come e quando partono gli avvisi
è in [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/).

## Registrare l'opposizione ai riepiloghi di pagamento

Se il cliente dice di non volere riepiloghi degli importi da pagare, registralo subito.

1. Apri il cliente con **Modifica**.
2. Nel riquadro **Riepiloghi di pagamento** accendi **Il cliente si oppone ai riepiloghi di
   pagamento**. Il salvataggio è immediato.

Finché l'interruttore è acceso, il programma rifiuta ogni riepilogo di pagamento a quel cliente,
su qualsiasi canale, anche se era già in coda di invio. Per revocare l'opposizione spegni
l'interruttore.

## Impostare il codice soggetto SIAN

Il codice con cui il cliente è registrato nell'anagrafica SIAN (ANAGFCTO). Serve alle
registrazioni del [registro SIAN](/manuale/funzioni/sian/registro/) che lo richiedono e alla vendita
di olio sfuso: un acquirente con il codice non chiede la conferma "L'acquirente non risulta un
operatore dell'olio: conferma che lo rivende o lo confeziona." (vedi
[Olio sfuso](/manuale/funzioni/conto-proprio/olio-sfuso/#regole-e-controlli)). Per un'impresa
dell'olio senza codice, spunta invece **Operatore dell'olio** nel modulo del cliente (vedi
[Creare un cliente](#creare-un-cliente)).

1. Apri il cliente con **Modifica**.
2. Nel riquadro **Codice soggetto SIAN** scrivi il codice in **Codice soggetto**: lettere e cifre,
   al massimo 20.
3. Premi **Salva il codice**. Per toglierlo, svuota il campo e salva.

Lo stesso campo compare anche nel dettaglio di una riga del registro SIAN che segnala il codice
mancante.

## Trovare i dati da correggere

I filtri sopra la tabella contano i clienti con dati mancanti:

| Filtro | Clienti mostrati |
|---|---|
| **Senza CF/P.IVA** | senza codice fiscale e senza partita IVA |
| **Senza cellulare** | senza cellulare |
| **Senza email** | senza email |
| **Da correggere** | con almeno un dato da correggere: i problemi del riquadro **Da correggere** nella tabella sotto |

Per sapere cosa manca a un cliente:

1. Premi **Da correggere**. L'elenco mostra solo i clienti con almeno un dato da correggere.
2. Premi **Modifica** sulla riga del cliente.
3. Leggi i riquadri in testa alla scheda **Anagrafica**: **Da correggere** elenca i dati sbagliati
   o che mancano per i documenti (per esempio «codice fiscale non valido»), **Da completare** i
   contatti che mancano soltanto (email e cellulare).
4. Correggi i campi e premi **Salva cliente**.

<!-- screenshot: customers-da-correggere | /customers | office | I riquadri Da correggere e Da completare nella scheda di un cliente con dati mancanti -->

![I riquadri Da correggere e Da completare nella scheda di un cliente con dati mancanti](../../../../assets/screenshot/customers-da-correggere.png)

Quando i dati sono a posto, i riquadri non compaiono più e il cliente esce da **Da correggere**. I
riquadri leggono i dati salvati: cambiano dopo il salvataggio, non mentre scrivi.

| Nel riquadro | Riquadro | Quando compare |
|---|---|---|
| **codice fiscale o partita IVA** | **Da correggere** | mancano sia il codice fiscale sia la partita IVA |
| **indirizzo** | **Da correggere** | manca la via |
| **codice fiscale non valido** | **Da correggere** | per l'Italia, il codice di una persona non ha lettere e cifre al loro posto (per esempio la lettera del mese) o il carattere di controllo non torna; quello di 11 cifre di una società non ha la cifra di controllo giusta |
| **partita IVA non valida** | **Da correggere** | per l'Italia, la cifra di controllo non torna |
| **nome e cognome non corrispondono al codice fiscale** | **Da correggere** | per una persona, le lettere di cognome e nome, o la data di nascita se indicata, non corrispondono al codice fiscale |
| **nome**, **cognome** | **Da correggere** | per una persona manca il nome o il cognome |
| **ragione sociale** | **Da correggere** | per un'impresa (con partita IVA, o con un codice fiscale di 11 cifre) manca la ragione sociale |
| **cellulare non valido**, **email non valida**, **telefono non valido** | **Da correggere** | il numero o l'indirizzo hanno un formato non valido |
| **cellulare**, **email** | **Da completare** | mancano |

Un cliente a cui mancano solo l'email o il cellulare non è **Da correggere**: lo trovi con i filtri
**Senza email** e **Senza cellulare**, e nella sua scheda compare solo il riquadro **Da
completare**.

## Clienti creati o modificati senza rete

Il personale d'ufficio può creare e correggere clienti anche quando la rete manca (vedi
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

- La scheda mostra "Sei offline: il cliente viene salvato su questo dispositivo (al massimo 24
  ore) e inviato appena torna la rete."
- Il dispositivo conserva solo i campi compilati o cambiati, per al massimo 24 ore. Passate le 24
  ore senza rete, l'operazione viene eliminata.
- Un cliente nuovo compare in cima all'elenco senza numero ("#— (numero alla
  sincronizzazione)"): il numero arriva quando il server lo accetta.
- Senza rete non puoi eliminare né unire un cliente, il campo **Cerca indirizzo** non compare e la
  ricerca dei comuni non funziona: il comune resta quello scritto.
- L'interruttore **Socio** è bloccato e sotto compare "Si cambia con la rete: con la cooperativa
  attiva lo decide il libro soci.". Cambialo quando torna la rete.

Sulla riga del cliente compare lo stato dell'invio:

| Stato | Significato | Cosa fare |
|---|---|---|
| **In attesa di invio** | la modifica è su questo dispositivo | niente: parte quando torna la rete |
| **Da risolvere** | il cliente è cambiato nel frattempo sugli stessi campi | premi **Risolvi** |
| **Non accettato** | il server ha rifiutato i dati | premi **Correggi**, sistema i campi e salva |

### Risolvere un conflitto

1. Premi **Risolvi** sulla riga. Si apre la finestra del conflitto.
2. I campi cambiati solo da te sono già uniti e sono elencati in testa. La tabella mostra i campi
   cambiati da entrambi, con le colonne **Campo**, **Tuo valore**, **Server** e **Scelta**.
3. Per ogni campo scegli **Mio** o **Server**, poi premi **Conferma la scelta**. Per tenere tutti
   i valori del server scegli **Server** su ogni riga.

## Eliminare un cliente

1. Premi **Elimina** (l'icona del cestino) sulla riga, oppure seleziona più righe e premi **Elimina
   selezionati**. In modalità touch e sul telefono **Elimina** sta nel menu della riga (**Altre
   azioni**, il pulsante ⋯).
2. Conferma.

L'eliminazione non si annulla e funziona solo con la rete. Un cliente con pesate, partite o altri
documenti non si elimina: il programma risponde "Il cliente ha registrazioni collegate e non si può
eliminare: …." con l'elenco di cosa lo usa, per esempio "crediti, pesate". Se è un doppione, fallo
unire al cliente da tenere (vedi [Unire un cliente doppio](#unire-un-cliente-doppio)).

## Unire un cliente doppio

Se lo stesso cliente ha due schede, un amministratore sposta le consegne del doppione sulla scheda
da tenere ed elimina il doppione. Serve la rete: senza, il pulsante resta disattivato.

1. Trova il cliente da tenere e premi **Modifica** sulla sua riga.
2. Nella scheda **Anagrafica** premi **Unisci un doppione…**, in basso accanto ad **Annulla**. Si
   apre la finestra **Unisci un doppione a …**, con il numero del cliente da tenere, e la frase "Le
   pesate, le partite, tutti i crediti, i profili di conformità e le prenotazioni del doppione
   passano a …; poi il doppione viene eliminato.".
3. In **Doppione da unire** cerca il doppione per numero, nome o codice fiscale e sceglilo. Il
   programma controlla il doppione senza cambiare nulla e sotto **Da … passano a …** elenca quello
   che passerebbe, per esempio "3 pesate" e "1 partita".
4. Se compare **Non si può unire**, il doppione ha documenti o registrazioni a suo nome e il
   pulsante di conferma resta disattivato: vedi [Regole e controlli](#regole-e-controlli).
5. Se compare **Dati solo nel doppione**, la finestra elenca i dati anagrafici che ha solo il
   doppione, per esempio **Codice fiscale** o **PEC**. Premi **Annulla**, copia quei dati nella
   scheda da tenere e salvala, poi riapri l'unione: con il doppione quei dati vengono eliminati.
6. Premi **Unisci ed elimina …**, con il numero del doppione. Compare "… unito a …", la scheda si
   chiude e l'elenco si aggiorna.

<!-- screenshot: customers-unisci-doppione | /customers | admin | La finestra Unisci un doppione con quello che passa al cliente da tenere -->

![La finestra Unisci un doppione con quello che passa al cliente da tenere](../../../../assets/screenshot/customers-unisci-doppione.png)

Passano al cliente da tenere le pesate, le partite, tutti i crediti delle partite (aperti, saldati o
annullati), i profili di conformità e le prenotazioni del doppione. Se il doppione si era opposto ai
riepiloghi di pagamento, l'opposizione passa al cliente da tenere. Il resto della scheda da tenere
resta com'è: anagrafica, consenso agli avvisi, codice soggetto SIAN, **Commerciante di olive** e
**Operatore dell'olio** del doppione non passano.

L'unione resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) con chi
l'ha fatta. Il registro tiene i numeri dei due clienti e quante pesate, partite, crediti, profili e
prenotazioni sono passati, mai i dati anagrafici.

:::caution
L'unione non si annulla: il doppione viene eliminato. Prima di confermare controlla di aver scelto
in **Doppione da unire** la scheda giusta.
:::

## Regole e controlli

Al salvataggio il programma rifiuta il modulo, con il motivo sotto il campo, e porta il cursore sul
primo campo in errore, anche quando a rifiutare è il server. Il modulo è rifiutato quando:

- il **Numero cliente** scritto a mano è già di un altro cliente: "Numero cliente già usato da un
  altro cliente: scegline un altro.";

- manca **Cognome / Ragione sociale**, oppure manca **Nome** e non c'è una partita IVA;
- mancano sia il codice fiscale sia la partita IVA;
- per l'Italia il codice fiscale non ha 16 caratteri (persona) o 11 cifre (società o ente), o la
  partita IVA non ha 11 cifre. Per un paese estero l'identificativo fiscale arriva a 20 caratteri e
  la partita IVA estera va scritta con il prefisso del paese;
- mancano sia il telefono sia il cellulare, o un numero non ha da 8 a 15 cifre;
- l'email non ha un formato valido;
- la data di nascita è nel futuro o prima del 1900;
- manca la via, o manca il civico senza la spunta **Senza numero civico (SNC)**;
- per l'Italia il CAP non ha 5 cifre; per l'estero la sigla di provincia o stato non ha 2 o 3
  lettere;
- **Conferitore** non è S, N o Y;
- con le funzioni della cooperativa accese, il modulo cambia **Socio**: "Con la cooperativa attiva
  lo stato di socio si cambia dal libro soci.". Lo stesso valore di prima passa.

**Lo stato di socio.** Con la cooperativa accesa **Socio** lo accende l'ammissione nel
[libro soci](/manuale/funzioni/conto-proprio/cooperativa-soci/) e lo spegne l'uscita. Con la
cooperativa spenta lo segna l'ufficio dalla scheda del cliente: serve per il prezzo dei soci del
[listino](/manuale/funzioni/clienti-e-pagamenti/listino/).

**Caratteri di controllo.** Al salvataggio il programma controlla solo la lunghezza del codice
fiscale e della partita IVA. Un codice fiscale con lettere e cifre fuori posto o con il carattere di
controllo sbagliato non blocca: il cliente finisce in **Da correggere**.

**Doppioni.** Il programma non impedisce due clienti con lo stesso codice fiscale o la stessa
partita IVA. Prima di creare un cliente cercalo per codice fiscale o partita IVA in **Cerca
clienti**. Se un doppione c'è già, un amministratore lo unisce alla scheda da tenere (vedi
[Unire un cliente doppio](#unire-un-cliente-doppio)). Un cliente creato senza rete non diventa due
clienti se la risposta del server si perde: l'invio ripetuto viene riconosciuto.

**Cosa blocca l'unione.** Passano al cliente da tenere solo le consegne e quello che le segue prima
di un documento: pesate, partite, tutti i crediti delle partite, profili di conformità e
prenotazioni. Ogni
altra registrazione a nome del doppione riporta il cliente di quel giorno e blocca l'unione, per
esempio operazioni SIAN, documenti fiscali, fatture elettroniche, incassi, DDT, movimenti di botte,
libro soci, vendite e acquisti. La finestra le elenca in **Non si può unire**: "Il doppione non si
può unire, perché ha a suo nome: …". Blocca anche un profilo di conformità della stessa campagna
presente in tutti e due i clienti. Se una di queste registrazioni arriva mentre la finestra è
aperta, la conferma viene rifiutata e **Non si può unire** compare con l'elenco aggiornato. Un
doppione che non si può unire resta in anagrafica: usa per il lavoro nuovo la scheda da tenere.

**Commerciante di olive.** Per chi compra olive dai produttori e le conferisce, ogni consegna
richiede l'ora del primo acquisto dai produttori: le olive vanno conferite entro sei ore (DM MASAF
18/9/2024).

**Operatore dell'olio.** Nella vendita di olio sfuso un acquirente con la partita IVA ma senza codice
soggetto SIAN chiede una conferma con il motivo. Con **Operatore dell'olio** spuntato la conferma non
serve, come con il codice soggetto SIAN. La casella non toglie il controllo sul consumatore finale:
a un cliente senza partita IVA o con il regime IVA **Privato** l'olio sfuso non si vende comunque
(vedi [Olio sfuso](/manuale/funzioni/conto-proprio/olio-sfuso/#regole-e-controlli)).

**Richieste sui dati personali.** Il programma non anonimizza un cliente con storico e non esporta
i dati di un cliente: una richiesta di accesso o di cancellazione si gestisce fuori dal programma,
con il consulente privacy. Si elimina solo un cliente senza pesate, partite né documenti.

**Registro delle modifiche.** Ogni creazione, modifica, eliminazione e unione resta nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/) con chi l'ha fatta. Della modifica il registro
tiene i nomi dei campi cambiati, mai i valori.

## Problemi frequenti

**"Il cliente ha registrazioni collegate e non si può eliminare: …."** Il cliente ha pesate,
partite o documenti, elencati nel messaggio. Lascialo in anagrafica. Se è un doppione, fallo unire
da un amministratore al cliente da tenere (vedi [Unire un cliente doppio](#unire-un-cliente-doppio)).

**"Il doppione non si può unire, perché ha a suo nome: …."** Il doppione ha registrazioni che
restano sue, elencate nel messaggio (vedi [Regole e controlli](#regole-e-controlli)). Lascia le due
schede e usa per il lavoro nuovo quella da tenere.

**"Scegli un cliente diverso da questo."** In **Doppione da unire** hai scelto il cliente che stai
tenendo. Scegli l'altra scheda.

**Il pulsante per unire un doppione non c'è.** **Unisci un doppione…** compare solo agli
amministratori, nella scheda **Anagrafica** di un cliente esistente. Se hai aperto un'altra scheda,
come **Contabilità**, torna su **Anagrafica**.

**La numerazione automatica ha fatto un salto in avanti.** Qualcuno ha scritto a mano un numero
cliente con un anno o un codice (per esempio «C-2026-7»): il numero automatico riparte da quelle
cifre. Il salto non si annulla (vedi [Creare un cliente](#creare-un-cliente)).

**"Il cliente … è cambiato nel frattempo: scegli i valori da tenere."** Un altro ufficio ha
salvato lo stesso cliente mentre lo modificavi. Si apre da sola la finestra del conflitto: scegli
campo per campo.

**"Sei offline: il tuo ruolo non può salvare clienti su questo dispositivo."** Senza rete solo il
personale d'ufficio salva clienti. Aspetta la rete.

**Il cliente è in "Da correggere" ma i dati sembrano giusti.** Apri il cliente con **Modifica** e
leggi il riquadro **Da correggere**: dice cosa va corretto. Un caso che non si vede a occhio è il
codice fiscale che non corrisponde a cognome, nome o data di nascita (**nome e cognome non
corrispondono al codice fiscale**). Vedi [Trovare i dati da correggere](#trovare-i-dati-da-correggere).

**La ricerca del comune non propone nulla.** Senza rete non funziona; con la rete scrivi almeno due
lettere. Per un paese estero il comune si scrive a mano in **Città**.

**"Il servizio degli indirizzi non risponde: scrivi l'indirizzo a mano."** Il messaggio compare
sotto **Cerca indirizzo**: il servizio esterno che propone gli indirizzi non ha risposto. Compila
**Tipo via**, **Nome via**, **Numero civico** e **Comune / Città** nei loro campi.

**"Il servizio degli indirizzi non è disponibile ora: scrivi l'indirizzo a mano."** Il messaggio
compare sotto **Cerca indirizzo** quando il server non riesce a contare le ricerche di indirizzi:
senza quel conteggio non interroga il servizio esterno. Il campo resta e alla prossima modifica del
testo il programma cerca di nuovo. Intanto compila **Tipo via**, **Nome via**, **Numero civico** e
**Comune / Città** nei loro campi, e avvisa il tecnico: la causa e il rimedio sono in
[Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/#redis).

**Cerca indirizzo non propone nulla.** Scrivi almeno 5 caratteri e smetti di scrivere per 1
secondo. Il programma fa al massimo una ricerca di indirizzi al secondo per tutta
l'installazione: se dopo il nuovo tentativo il servizio è ancora occupato, non compare nulla.
Scrivi o cancella un carattere per cercare di nuovo, oppure compila l'indirizzo nei suoi campi.

## Vedi anche

- [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/)
- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)
- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)

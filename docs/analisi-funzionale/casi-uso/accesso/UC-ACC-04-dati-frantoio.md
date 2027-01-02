---
id: UC-ACC-04
titolo: Impostare i dati del frantoio
area: Accesso, ruoli e funzionamento senza rete
attori: [Titolare, Amministrazione]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 12
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-ACC-04 · Impostare i dati del frantoio

## In breve
Prima di lavorare il gestionale deve conoscere il frantoio: chi è (ragione sociale, partita IVA, sede), come si presenta (nome, logo e colori) e come lavora (tara dei cassoni, tempi di molitura, densità dell'olio, archivio).

Questi dati finiscono su ricevute, DDT, fatture elettroniche, etichette e sul televisore della coda. Qui si descrive anche il **primo avvio**, quando si crea il primo utente. Le «Regole amministrative» sono in [UC-CTR-04](../controllo/UC-CTR-04-regole-soglie.md).

## Chi lo fa e quando
- **Titolare** (superuser): crea il primo utente all'installazione; imposta i canali email e SMS per avvisare i clienti.
- **Titolare e Amministrazione** (amministratori): nome, logo e colori del frantoio, dati del frantoio, dati per la fattura elettronica, impostazioni delle pesate e della molitura, nella pagina «Impostazioni».
- **Tutti**: le «Preferenze personali» della stessa pagina (schermo intero e notifiche da ricevere, vedi [UC-COM-03](../comunicazione/UC-COM-03-notifiche-ufficio.md)).
- All'installazione, prima della campagna, e quando cambia qualcosa (nuovo IBAN, nuova linea, nuovi cassoni).

## Prima di iniziare
- Il gestionale è installato e il server è acceso.
- Per il primo avvio: chi installa deve poter leggere il registro tecnico del server, dove compare il codice di configurazione.

## Come si svolge

**Primo avvio**
1. Si apre il gestionale: la pagina di accesso mostra «Primo avvio: crea il primo utente, che sarà il superuser.».
2. Si scrivono il «Codice di configurazione», nome e cognome (facoltativi), nome utente e password.
3. Si preme «Crea il primo utente»: il sistema crea il superuser e lo fa entrare.

**Dati del frantoio**
1. Un amministratore apre «Impostazioni».
2. Nel riquadro «Dati del frantoio (mittente dei DDT)» scrive «Ragione sociale», «Sede legale», «Indirizzo dello stabilimento», «Partita IVA», «Codice fiscale» e preme «Salva i dati del frantoio». Finché manca uno dei tre dati obbligatori, il riquadro mostra «Mancano: … Senza questi dati non si emettono DDT.».
3. Nel riquadro «Dati del frantoio per la fattura elettronica» scrive regime fiscale, sede (indirizzo, civico, CAP, comune, provincia, nazione), REA, IBAN, codice destinatario e PEC, e preme «Salva i dati per la fattura elettronica».

**Nome, logo e colori**
1. Un amministratore apre «Impostazioni», riquadro «Marchio del frantoio». Il superuser trova lo stesso riquadro anche in «Configurazione», scheda «Marchio».
2. Scrive il «Nome del frantoio», carica il «Logo del frantoio» (o lo toglie con «Rimuovi logo»).
3. In «Colori» può cambiare «Primario», «Secondario», «Sfondo della pagina di accesso», «Evidenza» e «Testo»; l'«Anteprima» mostra il risultato. Un campo vuoto tiene il colore predefinito.
4. Preme «Salva il marchio».
5. Ognuno, dal proprio menu, può accendere il «Tema scuro».

**Impostazioni operative**
1. Un amministratore apre «Impostazioni» e compila le sezioni «Pesate e tara», «Molitura e tempi attesi», «Prezzi», «Coda, archivio e storico», «Vista pubblica».
2. Salva con «Salva» (tara) o «Salva impostazioni operative» (il resto).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il primo utente non si può creare dalla pagina (codice perso, server senza interfaccia) | Chi gestisce il server crea il superuser con un comando sul server. |
| V2 | Si sbaglia un salvataggio delle impostazioni | Subito dopo si può premere «Ripristina le impostazioni delle pesate» o «Ripristina le impostazioni operative». |
| V3 | L'unico superuser ha perso la password | Il primo avvio non si riapre (R9): se nessun altro superuser può reimpostarla, la si cambia dal server (vedi [UC-ACC-02](UC-ACC-02-utenti-ruoli.md)). |
| V4 | Canali per avvisare i clienti | Il superuser imposta «Email (SMTP)» e «SMS» nella scheda «Notifiche cliente» della pagina «Configurazione» (vedi [UC-COM-02](../comunicazione/UC-COM-02-avvisi-cliente.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Finché nessuna persona ha un account, la pagina di accesso propone il primo avvio. Gli account della bilancia e del muletto non contano. | Automatico |
| R2 | Il «Codice di configurazione» ha 12 caratteri in tre gruppi di quattro (per esempio 3F9A-1C0B-7E2D). Il server lo scrive nel suo registro tecnico a ogni avvio, solo finché non esiste nessun account. | Automatico |
| R3 | Il codice è sempre lo stesso a ogni riavvio; cambia solo se cambia la chiave segreta dell'installazione. | Automatico |
| R4 | Nel codice maiuscole, minuscole, spazi e trattini non contano. | Calcolo |
| R5 | Con un codice sbagliato l'utente non si crea e compare «Codice di configurazione non valido: …», con l'indicazione di cercarlo nel registro tecnico del server all'avvio, senza più il comando per leggerlo. | Blocco · cambiata il 29/12/2026 |
| R6 | Nome utente e password sono obbligatori; nome e cognome no. | Blocco |
| R7 | La password deve avere almeno 8 caratteri, non somigliare al nome utente o al nome, non essere una password comune e non essere di sole cifre. | Blocco |
| R8 | Il primo utente è sempre un superuser ed entra subito nel gestionale. | Automatico |
| R9 | Appena esiste l'account di una persona, anche disattivato, il primo avvio si chiude: compare «Il primo account esiste già: accedi con le tue credenziali.». | Blocco · cambiata il 29/12/2026 |
| R10 | Se due persone inviano il primo avvio nello stesso momento, diventa superuser solo la prima. | Blocco |
| R11 | Dallo stesso computer si fanno al massimo 10 tentativi al minuto, contando insieme primo avvio e accesso. | Blocco |
| R12 | Il «Nome del frantoio» iniziale è «OilMill»: finché nessuno lo cambia, ricevute, documenti e televisore riportano «OilMill». | Automatico |
| R13 | Nome e logo compaiono nella pagina di accesso, nella barra in alto, sul televisore, sul tablet, nella pagina del cliente dal QR, nella prenotazione online, negli avvisi ai clienti e in testa a ricevute, DDT, copie di cortesia delle fatture, cartelli di botte e lotto, prospetti di liquidazione e comunicazioni di spandimento. | Automatico · cambiata il 29/12/2026 |
| R14 | Il logo deve essere PNG, JPEG, WebP o GIF; un altro formato (anche SVG) è rifiutato con «Formato logo non ammesso: usare PNG, JPEG, WebP o GIF.». | Blocco |
| R15 | Il logo non può superare 2 MB: «Logo troppo grande (massimo 2 MB).». | Blocco |
| R16 | Un logo che non si riesce a leggere non blocca nessun documento: il documento si stampa senza logo. Lo stesso per un logo caricato prima del limite di R60 e più grande di 4096 pixel per lato. | Automatico · cambiata il 31/12/2026 |
| R17 | Nome, logo e colori li cambiano gli amministratori, nel riquadro «Marchio del frantoio» di «Impostazioni»; il superuser anche dalla scheda «Marchio» di «Configurazione», che è lo stesso riquadro. | Permesso · cambiata il 29/12/2026 |
| R18 | I cinque colori dell'interfaccia («Primario», «Secondario», «Sfondo della pagina di accesso», «Evidenza», «Testo») partono da quelli predefiniti (terracotta, verde oliva, beige, pesca, marrone) e sono solo accenti: pagine, barre e riquadri restano di un grigio chiaro neutro, uguale per ogni frantoio. Il primario colora l'azione principale di ogni pagina o finestra, i collegamenti e la pagina attiva del menu, scurito quanto serve perché si legga bene sul bianco (la terracotta diventa #8e4c14); l'evidenza colora la riga selezionata; lo sfondo solo il riquadro della pagina di accesso; il testo vale se si legge bene sulla pagina, altrimenti resta un grigio scuro. Un colore cambiato vale per tutti, su ogni dispositivo, anche nella pagina di accesso e sul televisore; svuotando il campo torna quello predefinito. | Automatico · configurabile · cambiata il 30/12/2026 |
| R19 | Il «Tema scuro» vale solo per il dispositivo su cui lo si accende, non per la persona. | Automatico |
| R20 | Dati del frantoio e dati per la fattura elettronica li cambiano solo gli amministratori, e la pagina «Impostazioni» li mostra solo a loro. Il sistema li manda comunque anche ai computer dell'ufficio, che non li vedono nella pagina. | Permesso |
| R21 | La «Partita IVA» del frantoio deve avere 11 cifre: «Partita IVA non valida: servono 11 cifre.». La cifra di controllo non viene verificata. | Blocco |
| R22 | Il «Codice fiscale» del frantoio deve avere 16 caratteri (persona) o 11 cifre (società). Il carattere di controllo non viene verificato. | Blocco |
| R23 | Senza «Ragione sociale», «Sede legale» e «Partita IVA» non si emette nessun DDT: «Mancano i dati del frantoio (mittente) nelle impostazioni.». | Blocco |
| R24 | Senza «Indirizzo dello stabilimento» il DDT si emette con una segnalazione, e l'etichetta riporta la sede legale con un avviso. | Avviso |
| R25 | Una fattura elettronica non si genera senza ragione sociale, partita IVA, «Regime fiscale» e sede completa (indirizzo, CAP, comune e, in Italia, provincia): «Mancano dati fiscali del frantoio nelle impostazioni.». | Blocco |
| R26 | Se si indicano ufficio e numero REA, la fattura elettronica richiede anche lo «Stato di liquidazione». | Blocco |
| R27 | Regime fiscale (RF e due cifre, per esempio RF01), CAP (5 cifre), provincia e nazione (2 lettere), codice destinatario (7 caratteri) e PEC hanno un formato fisso: un valore diverso non si salva. | Blocco |
| R28 | L'IBAN si salva solo se la sua cifra di controllo è giusta; uno italiano deve avere 27 caratteri. Con la forma o la lunghezza sbagliata compare «IBAN non valido.», con la cifra di controllo sbagliata «IBAN non valido: le cifre di controllo non tornano.». | Blocco |
| R29 | In IBAN, codice destinatario, regime, provincia e nazione il sistema toglie gli spazi e mette le maiuscole da solo. | Automatico |
| R30 | Sulle etichette il frantoio compare come «Confezionato da <ragione sociale>, <stabilimento o sede legale>». Senza ragione sociale l'etichetta non si stampa. | Calcolo |
| R31 | Un DDT già emesso tiene i dati del frantoio del giorno in cui è stato emesso: cambiarli dopo non lo modifica. | Registro |
| R32 | Ragione sociale, partita IVA, indirizzi e IBAN non compaiono mai sulle pagine senza accesso (televisore, pagina del cliente, prenotazione): lì ci sono solo nome e logo. | Automatico |
| R33 | Le sezioni del frantoio di «Impostazioni» le vedono e le salvano solo gli amministratori. L'ufficio, la molitura, il mulettista e la sola lettura vedono solo le «Preferenze personali». | Permesso |
| R34 | Il mulettista legge la tara dei cassoni (gli serve per l'anteprima della pesata a mano) ma non la cambia. | Permesso |
| R35 | Una nuova «Tara per cassone» o un nuovo «Peso massimo per un cassone» vale solo per le pesate registrate dopo. | Calcolo |
| R36 | La «Densità dell'olio» deve stare tra 0,8500 e 0,9500 kg/L. | Blocco |
| R37 | Con una «Resa attesa», una partita che rende meno mostra «Resa sotto l'attesa». Vuoto: nessun avviso. | Avviso · configurabile |
| R38 | La scadenza della molitura di una partita è la data della prima pesata validata più i «Giorni di scadenza della molitura». 0 = nessuna scadenza. | Calcolo · configurabile |
| R39 | Non possono essere in molitura più partite di «Moliture contemporanee»: oltre compare «Capacità di molitura raggiunta (1).». | Blocco · configurabile |
| R40 | Le attese mostrate su televisore e QR usano, per ogni tempo («Durata di una molitura», «Pesata → coda», «Coda → molitura»), la media delle ultime 20 operazioni misurate, appena ce ne sono almeno 3. Prima valgono i tempi scritti qui, così come sono. Un tempo sotto 1 minuto non si salva: il motivo compare sotto il campo. Un tempo 0, salvato quando questo limite non c'era, con l'aggiornamento del programma diventa il valore iniziale (50, 15 e 25 minuti). | Calcolo · configurabile · cambiata il 30/12/2026 |
| R41 | «Kg moliti all'ora» e «Kg moliti al giorno» non cambiano nessuna stima: compaiono solo nelle «Statistiche», come «Attesi: … /h, … al giorno» accanto ai kg all'ora misurati. | Calcolo · cambiata il 29/12/2026 |
| R42 | «Prezzo socio» e «Prezzo non socio» si usano solo quando nel giorno della pesata non c'è un listino in vigore con una voce di molitura attiva. Se c'è, vale il listino. | Calcolo |
| R43 | Dove va una pesata successiva di un cliente che ha una partita ancora in coda lo decide «Pesate successive dello stesso cliente». Con «Nella partita dello stesso giorno, da sole» (la scelta iniziale) il sistema propone la partita in coda che ha già una sua pesata dello stesso giorno, altrimenti una partita nuova. Con «Chiedi all'operatore» chi accoda sceglie senza una proposta. Con «Sempre in una partita nuova» la pesata non si aggiunge mai a una partita già in coda. Con «Accoda automaticamente le pesate validate» acceso ogni pesata validata entra in coda da sola: nella partita dello stesso giorno solo con la scelta iniziale, altrimenti in una partita nuova (vedi [UC-MOL-01](../molitura/UC-MOL-01-formare-partita.md)). | Automatico · configurabile · cambiata il 29/12/2026 |
| R44 | Una partita ritirata, non più modificata da 2 giorni, passa nell'archivio della coda; una partita pronta resta nella coda finché non viene ritirata. L'archivio mostra le partite degli ultimi N giorni, oppure le ultime N partite («Archivio: criterio»). | Calcolo · configurabile · cambiata il 29/12/2026 |
| R45 | Ogni notte alle 3:15 il sistema cancella dal «Registro attività» le sole voci tecniche (movimenti della coda, link pubblici e portale, prenotazioni online, richieste dell'avviso «olio pronto», riepilogo del mattino) più vecchie della «Conservazione degli eventi tecnici» (400 giorni). 0 = le conserva tutte. Un movimento della coda che scrive l'olio di una molitura non è una voce tecnica e resta. Le altre voci, comprese le modifiche di queste impostazioni e lo storico SIAN, non si cancellano mai da sole: le può cancellare solo chi gestisce il server, a mano, e solo se più vecchie di almeno 10 anni solari interi ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R17, R18). | Automatico · configurabile · cambiata il 29/12/2026 |
| R46 | Sul televisore i clienti pronti al ritiro ruotano a pagine di «Massimo di clienti pronti per schermata», una ogni «Intervallo di rotazione». | Calcolo · configurabile |
| R47 | Un numero lasciato vuoto nelle impostazioni operative non si salva (non diventa 0). Fanno eccezione la «Resa attesa», la «Resa minima prevista» e la «Resa massima prevista»: vuote vogliono dire nessun avviso o nessun limite. Sopra il modulo compare «Alcuni valori non sono validi: correggi i campi segnati.» e il motivo compare sotto il campo. | Blocco · cambiata il 29/12/2026 |
| R48 | «Salva impostazioni operative» salva tutte le sezioni insieme: se due amministratori salvano quasi insieme, l'ultimo sovrascrive anche i campi che non ha toccato. | Calcolo |
| R49 | I canali «Email (SMTP)» e «SMS» li cambia solo il superuser. All'inizio sono spenti. | Permesso |
| R50 | Password SMTP e token SMS non si rileggono mai: la pagina mostra «•••••••• (impostato)», e un campo lasciato vuoto conserva il valore salvato. | Automatico |
| R51 | Nelle «Preferenze personali», lo «Schermo intero automatico sulle viste tablet e pubblica» parte acceso per molitura, mulettista e sola lettura, spento per ufficio e amministratori. Ognuno lo cambia per sé. | Automatico |
| R52 | Ogni modifica di nome, logo, colori, dati del frantoio e impostazioni operative scrive nel «Registro attività» chi l'ha fatta e quali campi ha cambiato, mai i valori. | Registro · cambiata il 29/12/2026 |
| R53 | Ogni modifica della «Tara per cassone» e del «Peso massimo per un cassone» resta nel «Registro attività» con chi l'ha fatta, il valore di prima e quello di dopo. Un salvataggio che non cambia niente non scrive nulla. | Registro · cambiata il 29/12/2026 |
| R54 | Una nuova «Densità dell'olio» vale per le moliture registrate dopo: quelle già registrate tengono la loro. | Calcolo |
| R55 | Un colore si scrive nella forma #rrggbb (per esempio #a95a18): un'altra forma non si salva, «Colore non valido: usa il formato #rrggbb.». | Blocco |
| R56 | Se il «Primario» scelto non si legge bene sul bianco, sotto i colori compare «Per la leggibilità i pulsanti usano il primario scurito, #…» con il colore usato davvero (R18). Se somiglia al colore di uno stato (errore, conferma, avviso, informazione), compare «Il primario somiglia al colore di …: un'azione si confonde con lo stato. Scegline uno di tinta diversa.». In tutti e due i casi il colore si salva lo stesso. | Avviso · cambiata il 30/12/2026 |
| R57 | «Resa minima prevista» e «Resa massima prevista» (all'inizio 8 % e 30 %) sono le rese fuori dalle quali la registrazione dell'olio avvisa, senza bloccarla (vedi [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md)). Un campo vuoto toglie il limite da quel lato. | Avviso · configurabile · cambiata il 29/12/2026 |
| R58 | La «Resa minima prevista» non può superare la «Resa massima prevista»: sotto la «Resa minima prevista» compare «Il minimo della resa non può superare il massimo.» e niente si salva. | Blocco |
| R59 | Mentre si salvano le impostazioni delle pesate o quelle operative, «Annulla ultima azione» non offre più l'operazione di prima: «Ripristina le impostazioni delle pesate» o «Ripristina le impostazioni operative» compare con la risposta (V2). Se il salvataggio non riesce, torna quello di prima. | Automatico |
| R60 | Il logo non può superare 4096 pixel di larghezza o di altezza: «L'immagine è troppo grande: al massimo 4096 pixel per lato.». Non si salva niente, e compare solo questo messaggio anche se un altro campo è sbagliato. | Blocco |
| R61 | Finché le impostazioni non si leggono, il riquadro «Marchio del frantoio» (in «Impostazioni» e in «Configurazione») non mostra il modulo, e se la lettura non riesce mostra l'errore con «Riprova»: un salvataggio non rimette mai il nome «OilMill» dei valori iniziali. | Blocco · cambiata il 01/01/2027 |

## Esempio
Quali dati del frantoio usa ogni documento:

| Documento | Dati usati | Se mancano |
|---|---|---|
| Ricevuta di conferimento | «Nome del frantoio», logo | Si stampa con «OilMill» e senza logo |
| DDT | Ragione sociale, sede legale, partita IVA; stabilimento | Non si emette (R23); senza stabilimento solo una segnalazione (R24) |
| Fattura elettronica | Ragione sociale, partita IVA, codice fiscale se diverso, regime, sede; REA, IBAN, codice destinatario e PEC se indicati | Non si genera (R25, R26) |
| Etichetta | Ragione sociale, stabilimento o sede legale | Non si stampa (R30) |

Scadenza (R38): prima pesata validata il 10/11 alle 9:30, «Giorni di scadenza della molitura» 4 → scadenza il 14/11 alle 9:30.

## Che cosa resta registrato
- Nel «Registro attività», senza scadenza: la creazione del primo utente e ogni modifica di nome, logo, dati del frantoio, impostazioni operative e canali, con l'elenco dei campi cambiati (R52, R45); le modifiche della tara anche con i valori di prima e di dopo (R53), nella riga «Impostazioni delle pesate modificate».
- Nei DDT emessi: i dati del frantoio del momento (R31).
- Nelle moliture: la densità usata (R54).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Tara per cassone», «Peso massimo per un cassone» (Impostazioni › Pesate e tara) | 5,5 kg; 150 kg | Tara delle pesate (R35, [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md)) |
| «Giorni di scadenza della molitura» (Impostazioni › Molitura e tempi attesi) | 4 | R38 |
| «Moliture contemporanee» (idem) | 1 | R39 |
| «Durata di una molitura», «Pesata → coda», «Coda → molitura» (idem) | 50, 15, 25 min | Valgono finché non ci sono 3 operazioni misurate; almeno 1 minuto (R40) |
| «Kg moliti all'ora», «Kg moliti al giorno» (idem) | 0 | Solo il testo «Attesi» delle «Statistiche» (R41) |
| «Densità dell'olio» (idem) | 0,9160 kg/L | R36, R54 |
| «Resa attesa» (idem) | vuoto | R37 |
| «Resa minima prevista», «Resa massima prevista» (idem) | 8 %, 30 % | R57, R58 |
| «Prezzo socio», «Prezzo non socio» (Impostazioni › Prezzi) | 0,00 €/kg | R42 |
| «Accoda automaticamente le pesate validate» (Impostazioni › Coda, archivio e storico) | spento | R43 |
| «Pesate successive dello stesso cliente» (idem) | «Nella partita dello stesso giorno, da sole» | R43 |
| «Archivio: criterio» e numero (idem) | «Ultimi N giorni», 30 | R44 |
| «Conservazione degli eventi tecnici» (idem) | 400 giorni (un'installazione che aveva 30 giorni passa a 400) | R45 |
| «Rotazione automatica degli ordini pronti» (Impostazioni › Vista pubblica) | acceso | R46 |
| «Massimo di clienti pronti per schermata», «Intervallo di rotazione» (idem) | 12; 15 s | R46 |
| «Nome del frantoio» (Impostazioni › Marchio del frantoio; Configurazione › Marchio) | «OilMill» | R12, R13 |
| «Colori»: «Primario», «Secondario», «Sfondo della pagina di accesso», «Evidenza», «Testo» (idem) | vuoti: i colori predefiniti | R18, R55, R56 |
| «Abilita email», «Abilita SMS» (Configurazione › Notifiche cliente) | spenti | R49 |

## Casi d'uso collegati
- [UC-ACC-01 · Accedere al gestionale](UC-ACC-01-accedere.md): accesso, limiti dei tentativi, scheda «Impostazioni SSO».
- [UC-ACC-02 · Gestire utenti e ruoli](UC-ACC-02-utenti-ruoli.md): gli utenti dopo il primo.
- [UC-ACC-05 · Collegare e controllare i dispositivi](UC-ACC-05-dispositivi.md): scheda «Configurazione bilancia».
- [UC-CTR-04 · Regole amministrative e soglie di legge](../controllo/UC-CTR-04-regole-soglie.md): le altre impostazioni.
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): che cosa si conserva (R45).
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md) e [UC-MOL-03 · Mostrare la coda ai clienti](../molitura/UC-MOL-03-coda-pubblica.md): capacità, scadenza, attese, televisore.
- [UC-MOL-04 · Registrare la molitura](../molitura/UC-MOL-04-registrare-molitura.md): densità e resa attesa.
- [UC-PAG-01 · Gestire il listino](../pagamenti/UC-PAG-01-listino.md): i prezzi che contano davvero (R42).
- [UC-PRO-02 · Emettere un DDT](../prodotto/UC-PRO-02-ddt.md), [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md), [UC-PRO-03 · Etichette](../prodotto/UC-PRO-03-etichette.md): dove servono i dati del frantoio.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): le notifiche delle preferenze personali.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Il programma ora conserva per sempre il «Registro attività», tranne le voci tecniche, che si cancellano dopo 400 giorni (R45): va bene? | Titolare | Prima si cancellava tutto dopo 30 giorni, compresa la storia delle registrazioni SIAN (chi le ha confermate e perché). |
| D2 | Nel registro basta sapere quali impostazioni sono cambiate, o volete anche il valore di prima e di dopo (per esempio la densità)? Il programma ora registra la tara con il valore di prima e di dopo (R53): va bene? | Titolare, Amministrazione | Per le altre impostazioni si scrive solo il nome del campo (R52); prima la tara non si scriveva affatto. |
| D3 | Volete che il sistema controlli la cifra di controllo della partita IVA e del codice fiscale del frantoio, come fa per i clienti? | Amministrazione | Un errore di battitura finirebbe su tutti i DDT e le fatture (R21, R22). |
| D4 | Il programma ora fa così: nome, logo e colori li cambia anche l'Amministrazione, in «Impostazioni», come i dati legali (R17). Va bene? | Titolare | Decisa dal titolare il 28/12/2026 per i colori (piano di ripresa §4.1) e dall'integratore il 30/12/2026 per nome e logo: si può sempre cambiare. Prima nome e logo li cambiava solo il superuser, da un'altra pagina. |
| D5 | «Prezzo socio» e «Prezzo non socio» delle Impostazioni servono ancora, visto che vale il listino? Se non c'è un listino in vigore, che prezzo deve prendere la pesata? | Titolare, Amministrazione | La pagina dice «Prezzo predefinito delle pesate secondo il tipo di cliente.», ma conta solo senza listino (R42), e all'inizio vale 0,00. |
| D6 | Il programma ora fa così: per le attese sul televisore usa la media delle ultime 20 operazioni misurate, appena ce ne sono 3, e i tempi scritti nelle Impostazioni solo prima (R40). Va bene? | Titolare, Molitura | Decisa dall'integratore il 30/12/2026 (scelta 32 del piano di ripresa): il titolare può cambiarla. Prima valevano sempre i tempi scritti, salvo scrivere 0. |
| D7 | «Kg moliti all'ora» e «Kg moliti al giorno» vi servono? Per che cosa? | Titolare | Oggi non hanno effetto (R41). |
| D8 | Sulla ricevuta di conferimento basta il nome del frantoio, o volete anche ragione sociale e partita IVA? | Titolare | Oggi la ricevuta riporta solo nome e logo (R13). |
| D9 | Il programma ora fa così: in «Impostazioni» si sceglie dove vanno le pesate successive di un cliente con una partita in coda («Pesate successive dello stesso cliente», R43) e tra quali rese l'olio non dà avviso («Resa minima prevista» e «Resa massima prevista», R57, R58). Va bene? Le tre scelte e i valori iniziali (stesso giorno, 8 % e 30 %) sono quelli giusti per voi? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelte 29 e 30 del piano di ripresa): il titolare può cambiarla. Prima restavano «stesso giorno» e 8-30 %, e la pagina non le mostrava. |

<!-- tecnico -->
## Riferimenti tecnici
- Primo avvio: `bootstrap_first_user` in `apps/backend/oilmill/views/auth.py` (`POST /api/v1/auth/bootstrap-first-user/`, `LoginRateThrottle` = `OILMILL_THROTTLE_LOGIN` 10/min per IP, condiviso col login; lock su `AppConfiguration` con `select_for_update`); `services/accounts.py` (`people()` esclude gli utenti con `DeviceToken`; `first_run_setup_code()` = HMAC di `SECRET_KEY`; `setup_code_matches`); comando `first_run_setup` lanciato all'avvio da `docker-compose.yml` e `docker-compose.prod.yml`; alternativa `createsuperuser` (`docs/go-live.md` punto 4). Password: `AUTH_PASSWORD_VALIDATORS` in `config/settings.py` (min 8). Il primo utente ha anche `is_staff` e `is_superuser` (admin Django). UI: `LoginPage.jsx` (`hasUsers` da `/auth/state/`).
- Impostazioni: `AppSettingsView` in `views/settings_dashboard.py` (`GET` pubblico ridotto: nome, logo, `oidc_enabled`, carosello; densità e resa ai `QUEUE_OPERATORS`; ADMINS e anche `office` ricevono l'intero `AppConfigurationSerializer`, segreti esclusi, `settings_dashboard.py:347-348`; dal commit c775b630 `partita_join_mode` anche a `QUEUE_OPERATORS` e `INTAKE`; `PATCH` ADMINS, campi `oidc_*`/`notification_*` solo superuser con `fields_require(SUPERUSER, prefixes=…)` dal commit b6e8b53; audit `settings.changed` con i soli nomi). `WeighingSettingsView` (`roles_required(*ADMINS, read=INTAKE)`; dal commit f2c46692 audit `settings.weighing_changed` con `fields` e `before`/`after`, solo se qualcosa cambia, etichetta `audit.types.settings_weighing_changed` dal commit d9d398c8; nessun minimo lato server). Primo avvio solo JSON (415 `unsupported_media_type` per un corpo urlencoded o multipart, commit 1a0330d5). Primo avvio: testi di `bootstrap_closed` e `invalid_setup_code` (`views/auth.py`, commit 73c01c30).
- Modelli: `AppConfiguration` e `WeighingConfiguration` in `models.py` (default citati sopra; validatori `validate_iban`, `fiscal_regime_code_validator`, `sdi_recipient_code_validator`, `rea_office_validator`, `country_validator`; densità 0,85-0,95). Serializer `AppConfigurationSerializer` (`validate_vat_number`, `validate_tax_code`, `validate_mill_logo` con `LOGO_MAX_BYTES` e firme dei file e, per R60, `services/images.check_size` (`MAX_SIDE = 4096`, letto dall'intestazione senza decodificare l'immagine; 400 `image_too_large` con `field` e `max_side`, introdotto nella vista dal commit 9a74fd41 e spostato nel serializer dal commit f3b9d26b: è un `DomainError`, quindi risponde da solo anche se un altro campo della stessa PATCH è sbagliato; testo `offline.codes.image_too_large` per chi non usa l'italiano), `APP_SECRET_FIELDS` in sola scrittura, `MILL_EINVOICE_FIELDS`; dal commit 11a5724c `validate` rifiuta un minimo della resa sopra il massimo, anche contro il valore salvato, con l'errore sul campo inviato; dal commit ee895ff3 `min_value=1` sui tre `expected_*_minutes`). Il logo caricato si legge da `/media/`, che in produzione serve nginx dal volume `media` (`apps/web-ui/nginx/default.conf`); dal commit 4aa20db0 Django lo serve solo con `DEBUG` (`config/urls.py`, `static()`).
- Uso dei dati: `services/delivery_notes.py` (`REQUIRED_MILL_FIELDS`, 409 `mill_data_missing`, `plant_address_missing`, snapshot); `services/einvoicing/parties.mill_party` e `issue.py` (409 `mill_fiscal_data_missing`); `services/labels._fbo_lines` (`fbo`, `fbo_plant_address_missing`); `services/pdf.mill_header`/`logo_data` (dal commit f3b9d26b un logo salvato oltre `images.MAX_SIDE` non si decodifica: il documento esce senza logo e il log ha un warning, R16); `services/receipts.py`; `public_payloads.portal_branding`.
- Operative: `services/queue.lock_capacity` (`capacity_full`), `due_date_after`; `views/queue.ARCHIVE_AFTER_DAYS = 2` (dal commit a9aa12ae l'archivio contiene solo le `collected`); `services/insights.build_operations_insights` (`_estimate`: media delle ultime `MEASURED_RECENT=20` misure quando sono almeno `MEASURED_MIN=3`, altrimenti il valore configurato, e 15/25/50 solo se manca; `kpis.estimates_source`, commit d3b10a10; dal commit ee895ff3 anche le medie misurate e `measured_counts`, con `window`, leggono le stesse ultime 20, e uno 0 configurato non diventa più 50; dal commit 3d1f73f3 uno 0 configurato vale di nuovo come mancante, con 15/25/50, e la migrazione dati `0152_expected_durations_zero_default` riscrive con quei valori gli 0 salvati prima di `min_value=1`, R40); auto-accodamento con `services/queue._automatic_partita` (solo `same_day`) e `AppConfiguration.partita_join_mode` (`same_day` di default, `ask`, `never`; migrazione 0144, commit ab5a4531; `joinable_partite` vuote con `never`); soglie `yield_warning_min_percent` 8.00 e `yield_warning_max_percent` 30.00 (migrazione 0145, commit 7df3b499); dal commit 532bbbce `SettingsPage.jsx` li mostra (`settings-partita-join-mode` con `JOIN_MODES`, `settings-yield-warning-min`/`-max` in `OPTIONAL_DECIMAL_FIELDS`, vuoti inviati come `null`); `expected_kg_per_hour`/`_per_day` letti da `StatsPage.jsx` (commit 89aedbd9); `services/pricing.default_milling_price`/`_config_price` (descrizione della sezione `settings.prices_description`, «predefinito» al posto di «di default» dal commit e7979156); `services/analytics.default_price`; `audit_retention.py` (solo gli eventi di `TECHNICAL_EVENT_TYPES` scadono; `settings.changed` è `regulatory`) e `CELERY_BEAT_SCHEDULE["purge-audit-events"]` (03:15); `audit_history_days` `default=400` (`models.py:1212`, migrazioni `0137`-`0138`, commit ce8cc93); `audit_retention.retention_class` tiene regolatori anche gli eventi tecnici con `oil_kg`, `oil_liters` o `oil_yield` (commit 02382ace, migrazione 0148; i `queue.advance` già scritti con l'olio dalla migrazione 0153, commit f67d99d0); pulizia manuale dei regolatori `manage.py purge_regulatory_audit --older-than-years N` (N ≥ 10 anni solari interi, audit `audit.regulatory_purged`, commit df7d0430, `docs/go-live.md` §5).
- UI: `pages/SettingsPage.jsx` (sezioni del frantoio con `can(user, 'settings.operational')`, commit 1ed35bf9; i due salvataggi con l'annullamento `settings.undo_weighing` e `settings.undo_operational` dentro `withUndo` dal commit b60c8748, R59; errori per campo `fieldErrorsOf`, 7e2e2089; `audit_history_days` iniziale 400 e testi «Conservazione degli eventi tecnici», commit 78abb9f8), `pages/settings/BrandingSection.jsx` (nome, logo e colori, in «Impostazioni» e nella scheda `branding` di `AdminPage.jsx`, commit dc804757 e 3e9f9c57; dal commit 9dcf6e8d l'anteprima sulle superfici neutre e, al posto dell'avviso di contrasto sotto 4,5:1 (`contrast_low`), `branding-primary-adjusted` con `admin.branding.primary_adjusted` quando il primario scelto viene scurito; dal commit e32892aa `branding-primary-status` con `admin.branding.primary_status` se `statusLookalikes` trova uno stato con la tinta entro 15°, e l'etichetta `admin.branding.color.background` «Sfondo della pagina di accesso»; R18, R56), `features/bottling/MillLegalDataPanel.jsx`, `features/einvoicing/MillEInvoiceDataPanel.jsx`, `pages/AdminPage.jsx` (titolo `nav.admin` = «Configurazione» dal commit 24b01e21; schede `branding`, `scale`, `sso`, `notifications`); `routes.jsx` (`settings` per tutti, `admin` solo `superuser`); capability `settings.operational` (ADMINS); palette `DEFAULT_BRAND_COLORS` in `ui/theme.js`, sostituita colore per colore da `brand_colors` di `/app-settings/` (`hooks/useBranding.js`, `main.jsx`); preferenze personali (R51) con `PATCH /api/v1/me/` (`views/profile_public.current_user`: dal commit 6e8c1216 400 `invalid_boolean`, «Indica vero o falso.» dal commit 40d71018, per uno schermo intero che non è vero o falso); `UserProfile.auto_close_fullscreen_views` vuoto segue il ruolo (`get_auto_close_fullscreen_views`), e dal commit c6a6025a anche un profilo creato al primo uso da `services/profiles._get_or_create_profile` lo lascia vuoto, invece di fissarlo al valore del visualizzatore; dal commit 9dcf6e8d superfici fisse `NEUTRAL` (pagina #f6f5f2, barre `CHROME` #fcfbf9, riquadri bianchi), `actionColor` (il primario scurito fino a 6,5:1 sul bianco), `selectionTint` (l'evidenza sulla riga selezionata), `readableText` (il testo del frantoio solo con 7:1 sulla pagina), `--app-brand-surface` (lo sfondo, usato solo da `LoginPage.jsx`); tema scuro in `lib/uiPreferences.js` (localStorage).
- Colori (commit 5e7e26a1): `AppConfiguration.brand_color_primary`, `_secondary`, `_background`, `_highlight`, `_text` (`db_default=""`, migrazione `0134_app_brand_colors`), `AppConfiguration.brand_colors()` nel GET pubblico e in quello degli ADMINS; `BrandColorField` in `serializers.py` (`#rrggbb`, salvato in minuscolo); PATCH degli ADMINS con audit `settings.changed`.
- Test: `apps/backend/oilmill/tests/test_first_run.py`, `test_settings_audit.py`, `test_weighing_settings.py` (audit della tara), `test_roles_devices.py`, `test_permissions.py`, `test_audit_retention.py`, `test_delivery_notes.py`, `test_pdf.py`; E2E `tests/e2e/first-run.spec.js`, `first-run-real.spec.js`, `settings.spec.js`, `admin-page.spec.js`, `branding-qr.spec.js`.
- Specifiche: `docs/specs/amministrazione-parere-ondata-f.md` (F0-1, dati legali), `docs/specs/parere-ondata-g.md` §3.3 (G0-6, dati FatturaPA), `docs/specs/fase-2-funzioni-competitor.md` (F1, densità e resa). La conservazione del registro riguarda anche il consulente privacy (`docs/piano-ripresa.md` §7); `docs/audit/2026-11-stato-progetto.md` S11 l'aveva già segnalata.
- Da a7c7fd67 (#108) la scheda marchio di `AdminPage` e il riquadro del marchio di `SettingsPage` non mostrano il modulo senza la lettura (R61; `settings-operational-error` con «Riprova»); da 0e5beb48 (#111) anche l'errore delle impostazioni delle pesate offre «Riprova» finché la lettura non riesce (`settings-weighing-error` con «Riprova», `SettingsPage.jsx:356`).
- Da c8750247 (#115) una PATCH delle impostazioni con un corpo che non è un oggetto dà 400 `invalid_body`, non più 500.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R45 | `audit_history_days` vale 30 di default: ogni notte si cancellano tutti gli `AuditEvent` più vecchi, anche quelli che `services/sian/bodies.py` usa per la storia delle righe SIAN e gli stessi `settings.changed`. L'invariante "ogni mutazione scrive un AuditEvent" vale così solo per 30 giorni. **Risolta in ce8cc93 il 29/12/2026**: la pulizia cancella solo gli eventi tecnici (coda, link pubblici e portale, prenotazioni, richiesta dell'avviso «olio pronto», riepilogo del mattino), dopo 400 giorni; `settings.changed`, gli eventi SIAN, fiscali e dei permessi non scadono mai. | Default 0 (conserva tutto), oppure escludere dalla cancellazione gli eventi SIAN, fiscali e di permessi. Da decidere con D1. |
| X2 | R53 | `WeighingSettingsView.patch` non scrive nessun audit, anche se la tara cambia il netto di tutte le pesate successive. Il server accetta anche una tara negativa o un peso massimo 0: li ferma solo il browser. **In parte risolta in f2c46692 il 29/12/2026**: la modifica scrive `settings.weighing_changed` con i valori di prima e di dopo (R53). Restano i validatori lato server, e il «Registro attività» mostra il codice dell'evento (nessuna etichetta in `locales/it/audit.json`, `AuditPage.jsx:118`). **In parte risolta in d9d398c8 il 29/12/2026**: il «Registro attività» mostra «Impostazioni delle pesate modificate» e il filtro per tipo lo offre; restano i validatori lato server. | Audit `weighing_settings.changed` con valori prima e dopo; validatori `box_tare_kg >= 0` e `single_box_weight_limit_kg > 0`. D2. |
| X3 | R21, R22 | Partita IVA e codice fiscale del frantoio: si controlla solo il formato. `customer_quality.is_valid_vat_number` e `is_valid_tax_code` esistono già. | Usarli in `AppConfigurationSerializer` come blocco, o almeno come avviso. D3. |
| X4 | R17 | La scheda «Branding» sta nella pagina solo superuser (`routes.jsx` `admin`), mentre il server accetta `mill_name` e `mill_logo` anche dagli ADMINS. **Risolta in dc804757 il 29/12/2026** con la prima opzione: il riquadro del branding è anche in «Impostazioni» per gli ADMINS, e resta nella scheda del superuser. Da confermare con D4. | Allineare: spostare il branding in «Impostazioni» (ADMINS) o restringere il server. D4. |
| X5 | R42 | I prezzi delle Impostazioni sono descritti come «Prezzo applicato di default», ma valgono solo senza listino. Hanno 2 decimali (il listino 4). `analytics.default_price` (ricavi di una pesata senza prezzo) li usa ignorando il listino, a differenza di `pricing.default_milling_price`. **In parte risolta in 7d3e33c5 il 29/12/2026**: i ricavi di una pesata senza prezzo usano prima il listino del suo giorno, come gli addebiti. Restano la descrizione «Prezzo applicato di default alle pesate» e i 2 decimali. **Ancora aperta il 30/12/2026**: dal commit e7979156 la descrizione dice «Prezzo predefinito delle pesate secondo il tipo di cliente.» (`locales/it/settings.json:36`), che come prima non dice che il prezzo conta solo senza listino; restano anche i 2 decimali. | Togliere i campi o usare `default_milling_price` anche in `analytics`; rinominare la sezione. D5. |
| X6 | R40 | `insights` usa `config.expected_* or valore_misurato`: con i default (15/25/50) i tempi misurati non si usano mai. La pagina parla di «Valori di base per le stime». **Risolta in d3b10a10 il 29/12/2026**, come nella proposta: con almeno 3 operazioni misurate vale la media delle ultime 20, prima il valore scritto (R40). Da confermare con D6. | Usare i tempi misurati quando ci sono abbastanza moliture, il valore scritto come riserva. D6. |
| X7 | R41 | `expected_kg_per_hour` e `expected_kg_per_day` sono restituiti nei KPI, ma nessuna pagina li legge. **In parte risolta in 89aedbd9** (già prima di 0e683540; trovato nell'aggiornamento del 29/12/2026): le «Statistiche» li mostrano accanto ai kg all'ora misurati (R41). Restano senza effetto sulle stime. | Toglierli o usarli nelle stime. D7. |
| X8 | R48 | `AppConfiguration` non ha versione né `If-Match`: il form operativo invia tutti i campi e l'ultimo salvataggio vince. | Inviare solo i campi cambiati, come fanno già i riquadri dei dati legali. |
| X9 | R18 | Colori fissi in `theme/oilmillEuiTheme.js`. Il rifacimento dell'interfaccia in corso su un altro branch prevede una palette configurabile dagli amministratori. Non è in questo codice. **Risolta in 5e7e26a1 e 3e9f9c57 il 29/12/2026**: cinque colori configurabili dagli ADMINS (R18, R55, R56). | Aggiornare R18 quando il rifacimento arriva su `main`. |
| X10 | R17, R20 | `SettingsPage.jsx` decide chi vede la sezione operativa con la lista `['superuser', 'admin']` invece di `can(user, 'settings.operational')`, che `MillLegalDataPanel` e `MillEInvoiceDataPanel` usano già. Oggi le due cose coincidono; cambiando la capability la pagina non la seguirebbe. Il salvataggio dei dati del frantoio (`AppSettingsView.patch`) scrive l'audit `settings.changed` con i nomi dei campi; non lo scrivono «Pesate e tara» (X2) e la «Configurazione bilancia» ([UC-ACC-05](UC-ACC-05-dispositivi.md) X7). **Risolta in 1ed35bf9 il 29/12/2026**: la pagina usa `can(user, 'settings.operational')` (`SettingsPage.jsx:116` al commit a7df9405). X2 e UC-ACC-05 X7 restano aperte. | Usare `can(user, 'settings.operational')`. |
| X11 | R45 | Trovata nell'aggiornamento del 29/12/2026. Il server cancella solo gli eventi tecnici (ce8cc93), ma la pagina chiama ancora il campo «Conservazione dello storico azioni» con l'aiuto «0 = conserva tutto.» (`locales/it/settings.json:48-49`), e prima del caricamento mostra 30 (`SettingsPage.jsx:30`) invece dei 400 del server. Il commit c8f53b1d aveva il testo giusto («Conservazione degli eventi tecnici»), ma be79f103 l'ha tolto in attesa del backend, che nel rilascio c'è già. **Risolta in 78abb9f8 il 29/12/2026**, come nella proposta: il campo si chiama «Conservazione degli eventi tecnici», l'aiuto dice «Solo gli eventi tecnici: quelli da conservare per legge restano. 0 = conserva tutto.» e prima del caricamento la pagina mostra 400 (R45). | Riprendere i testi di c8f53b1d e il valore 400. |
| X12 | R57 | Trovata nell'aggiornamento del 29/12/2026. OPS-A ha aggiunto ad `AppConfiguration` `partita_join_mode` (ab5a4531) e `yield_warning_min_percent`/`yield_warning_max_percent` (7df3b499), scrivibili dagli ADMINS con `PATCH /app-settings/`, ma `SettingsPage.jsx` non li mostra (nessuna occorrenza in `apps/web-ui/src`) e non sono nel pannello tecnico: per il frantoio restano «stesso giorno» e 8-30 %. **Risolta in 532bbbce il 29/12/2026** (lettura per coda e pesate in c775b630, limiti che non si incrociano in 11a5724c), come nella proposta: «Pesate successive dello stesso cliente» in «Coda, archivio e storico», «Resa minima prevista» e «Resa massima prevista» in «Molitura e tempi attesi» (R43, R57, R58). Da confermare con D9. | Aggiungerli alle sezioni «Coda, archivio e storico» e «Molitura e tempi attesi»; da decidere con D9. |

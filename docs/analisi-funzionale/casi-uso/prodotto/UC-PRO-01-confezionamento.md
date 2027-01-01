---
id: UC-PRO-01
titolo: Confezionare l'olio su richiesta del cliente
area: Confezionamento, etichette e vendita
attori: [Ufficio, Amministrazione]
revisori: [Ufficio, Amministrazione, Titolare]
stato: da revisionare
versione: 10
aggiornato: 2026-12-31
codice: 26fd266a
---

# UC-PRO-01 · Confezionare l'olio su richiesta del cliente

## In breve
Il cliente ha olio in deposito in una botte del frantoio e chiede di averlo in latte o bottiglie. L'ufficio registra la **richiesta** (quali formati e quante confezioni), poi il **confezionamento**: i kg scaricati dalla botte, le confezioni ottenute e un **lotto** unico. Le confezioni tornano al cliente con un DDT ([UC-PRO-02](UC-PRO-02-ddt.md)). La richiesta si chiude quando tutti i litri confezionati sono stati restituiti.

Nel registro SIAN il confezionamento è un TL (con etichetta) o un TL1 (senza etichetta); l'etichettatura successiva è un TL2.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): registra richieste, confezionamenti ed etichettature, chiude e annulla le richieste.
- **Amministrazione**: gestisce i formati e le regole del confezionamento; all'inizio è la sola che può stornare un confezionamento.
- Quando il cliente chiede il confezionato, di solito dopo la molitura e durante tutto l'anno.

## Prima di iniziare
- Il cliente ha olio in deposito in una botte ([UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)).
- I formati sono a catalogo in «Confezionamento» › «Formati». All'inizio: latta 5 L e 3 L, bottiglia 1 L, 0,75 L, 0,5 L e 0,25 L.
- Il «Formato del lotto» nelle Regole amministrative è valido.
- Per restituire con il DDT servono i dati del frantoio ([UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md)).

## Come si svolge
1. Dal «Conto deposito» del cliente si sceglie «Confeziona», oppure da «Confezionamento» › «Richieste» si sceglie «Nuova richiesta».
2. Si indicano formati e confezioni; il sistema mostra i «Litri attesi». Si può indicare una «Botte preferita». Con «Registra la richiesta» la richiesta è «Aperta».
3. A confezionamento fatto si apre la richiesta e si sceglie «Registra confezionamento».
4. Si sceglie la botte tra quelle con olio del cliente, si scrivono i «Kg di sfuso scaricati» e le «Confezioni ottenute» per formato (proposte dalla richiesta).
5. Si controllano data, «Categoria dell'olio» (proposta dal registro SIAN), «Origine dell'olio» e «Confezioni etichettate (TL)». Se servono, si scrivono «Da consumarsi preferibilmente entro» e «Campagna di raccolta».
6. Il sistema mostra «Litri ottenuti» e «Densità implicita». Con «Registra il confezionamento» assegna il lotto, per esempio «Lotto assegnato: L26-0007».
7. Se le confezioni sono senza etichetta si stampa il «Cartello del lotto»; quando vengono etichettate si registra «Etichettato il…».
8. Si restituiscono le confezioni con «Emetti DDT» ([UC-PRO-02](UC-PRO-02-ddt.md)). Quando l'ultimo lotto è a zero la richiesta si chiude da sola.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | La richiesta si confeziona in più volte | Ogni confezionamento ha il suo lotto e il suo saldo; la richiesta si chiude quando tutti sono a zero. |
| V2 | Confezioni senza etichetta (TL1) | Finché le confezioni sono in frantoio serve il «Cartello del lotto»; dopo l'etichettatura si registra «Etichettato il…» (TL2). |
| V3 | Olio «in attesa di classificazione» | Si salva solo spuntando «Confermo il confezionamento dell'olio in attesa di classificazione». |
| V4 | Botte con solo olio DOP/IGP | Il lotto è sempre etichettato, con l'origine «atto a divenire DOP/IGP» e la denominazione. |
| V5 | Botte con olio di provenienze diverse | Il lotto non è né biologico né DOP/IGP; il sistema lo segnala. |
| V6 | Confezionamento registrato più di 6 giorni dopo | Serve il «Motivo del ritardo»; il SIAN lo vede come registrazione tardiva. |
| V7 | Confezionamento sbagliato | Con «Storna il confezionamento» e un motivo lo sfuso torna nella botte, finché nessun DDT emesso contiene il lotto. |
| V8 | Il cliente rinuncia prima del confezionamento | «Annulla la richiesta» con un motivo: non si muove olio. |
| V9 | Olio del frantoio | Il lotto va nel magazzino del confezionato, senza richiesta ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Una richiesta è di un solo cliente: formati con il numero di confezioni, ogni formato una volta sola. | Blocco |
| R2 | Litri attesi = somma di confezioni × capacità del formato. | Calcolo |
| R3 | Se il cliente non ha olio in deposito la richiesta si registra lo stesso, con l'avviso «Il cliente non ha olio in deposito: la giacenza si verifica al confezionamento.» | Avviso |
| R4 | Formati e confezioni di una richiesta si cambiano solo finché non ha nessun confezionamento, neppure stornato. | Blocco |
| R5 | Una richiesta senza confezionamenti, o con tutti i confezionamenti stornati, si annulla con un motivo da 10 a 200 caratteri. | Blocco |
| R6 | Un formato è «confezionato» fino a 5 litri, o fino a 25 litri se è «Per la ristorazione». Un formato più grande è rifiutato nel catalogo, nelle richieste e nei confezionamenti. | Blocco · configurabile |
| R7 | Solo gli amministratori creano, modificano ed eliminano i formati; l'ufficio li vede. | Permesso |
| R8 | Un formato già usato non si elimina e non cambia codice, tipo, capacità e uso per la ristorazione: si disattiva o si rinomina. | Blocco |
| R9 | Il codice del formato ha da 1 a 16 caratteri tra lettere maiuscole, cifre, «-» e «_»; le minuscole diventano maiuscole. | Blocco |
| R10 | La capacità è di almeno 0,01 litri, con al massimo 3 decimali. | Blocco |
| R11 | Un formato disattivato non si usa in nuove richieste e confezionamenti: «Il formato non è più attivo.» | Blocco |
| R12 | Un confezionamento ha un solo cliente, una sola botte e un solo giorno, e dà un solo lotto. | Automatico |
| R13 | Il modulo propone solo le botti con olio del cliente. Se nella botte il cliente non ha abbastanza olio il sistema rifiuta: «Giacenza insufficiente». | Blocco |
| R14 | Una botte ritirata non si usa: «La botte è ritirata.» | Blocco |
| R15 | Litri ottenuti = somma di confezioni × capacità, al centesimo. Non si calcolano mai dai kg. | Calcolo |
| R16 | Densità implicita = kg scaricati ÷ litri ottenuti, a 4 decimali. Fuori da 0,9000-0,9300 è solo un avviso: si registra lo stesso. | Avviso · configurabile |
| R17 | Se kg e confezioni danno una densità di 10 o più il sistema rifiuta: «Quantità non valida.» | Blocco |
| R18 | La categoria è obbligatoria: extra vergine, vergine o in attesa di classificazione. L'olio lampante è rifiutato: «L'olio lampante non si confeziona per la vendita al dettaglio.» | Blocco |
| R19 | Scelta la botte, il modulo propone la categoria che il registro SIAN ha per l'olio del cliente in quella botte (la più presente, se sono più d'una) e la scrive sotto il campo: «Nel registro SIAN: …». Se il registro non la dice, o dice lampante, propone «Olio extra vergine di oliva». L'ufficio la può cambiare: il sistema non confronta la categoria scelta con quella del registro, e la differenza emerge solo nei controlli del registro SIAN («Lo scarico non ha la categoria della giacenza che scarica.»). | Calcolo · cambiata il 29/12/2026 |
| R20 | L'olio in attesa di classificazione si confeziona solo dopo la conferma «Confermo il confezionamento dell'olio in attesa di classificazione». | Conferma · decisa dall'integratore il 30/12/2026 |
| R21 | Quando l'olio «in attesa di classificazione» di una botte viene classificato ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md)), i lotti non stornati dello stesso proprietario, confezionati da quella botte dopo il suo ultimo carico e fino al giorno della classificazione, prendono la nuova categoria, anche «Olio lampante». Lo storno della classificazione riporta «in attesa» i lotti che quella classificazione aveva cambiato. I lotti «in attesa» confezionati prima dell'ultimo carico restano «in attesa»: la classificazione li segnala con un avviso («Un lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.»). Se il proprietario non ha più olio nella botte, la classificazione è rifiutata («Il proprietario non ha olio in questa botte in quella data.») e i suoi lotti restano «in attesa»: il messaggio aggiunge quanti sono, contando tutti i suoi lotti «in attesa» della botte fino a quel giorno, anche quelli confezionati dopo l'ultimo carico («I 2 lotti imbottigliati con il suo olio restano in attesa di classificazione.»). I DDT già emessi restano come erano. | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R22 | La data è oggi se non si cambia; non può essere futura né più vecchia di un anno. Oltre 6 giorni dal fatto serve un motivo da 10 a 200 caratteri e resta l'avviso di registrazione tardiva. | Blocco |
| R23 | Le confezioni sono etichettate (TL) se non si dice altrimenti; spento, sono senza etichetta (TL1). Vale per i lotti dei clienti: il modulo dei lotti del frantoio parte sempre da etichettato. | Calcolo · configurabile · decisa dall'integratore il 30/12/2026 |
| R24 | Un olio DOP/IGP non si confeziona senza etichetta: «Un olio … non si confeziona senza etichetta (TL1)». | Blocco |
| R25 | Un lotto DOP/IGP prende l'origine 13 «atto a divenire DOP/IGP» con la denominazione; prende la 12 «DOP/IGP» se l'olio della botte è stato certificato dopo il suo ultimo carico. | Calcolo |
| R26 | Ogni altro lotto prende l'«Origine dell'olio» scelta nel modulo: è proposta quella predefinita delle regole, all'inizio «1 - Italia», e si sceglie tra le origini da 1 a 11. Le origini DOP/IGP (12, 13, 14) non si scelgono mai: per una botte DOP/IGP il campo non c'è. Se l'origine predefinita delle regole è una DOP/IGP, per una botte che non lo è il modulo propone la prima delle altre, «1 - Italia». Il programma non assegna mai in silenzio un'origine DOP/IGP a un lotto che non lo è: senza un'origine scelta rifiuta il confezionamento con «Scegli l'origine del lotto: quella predefinita delle regole (DOP/IGP) non vale per questa botte.», sotto il campo. Vale anche per i lotti del frantoio ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md)). | Calcolo · configurabile · scelta provvisoria · cambiata il 29/12/2026 |
| R27 | Da una botte con olio di provenienze diverse il lotto non è mai biologico né DOP/IGP, con l'avviso «Botte con olio di provenienza mista…». | Avviso |
| R28 | Il lotto è biologico, o DOP/IGP, quando tutto l'olio della botte lo è. | Calcolo |
| R29 | Il lotto conserva lo stato «estratto a freddo» che l'olio della botte aveva subito prima dello scarico ([UC-QUA-02](../qualita/UC-QUA-02-estratto-a-freddo.md)). | Automatico |
| R30 | Il termine «Da consumarsi preferibilmente entro» è facoltativo e il modulo non propone una data. Deve essere dopo il giorno del confezionamento; oltre 24 mesi è solo un avviso. | Blocco |
| R31 | La «Campagna di raccolta» è facoltativa, nella forma AAAA/AAAA con anni consecutivi (2026/2027). Il sistema non la confronta con l'olio della botte. | Blocco |
| R32 | Il lotto segue il «Formato del lotto», all'inizio L{yy}-{nnnn}: L, l'anno a due cifre, un trattino e il progressivo a quattro cifre (L26-0007). | Calcolo · configurabile · decisa dall'integratore il 30/12/2026 |
| R33 | Il progressivo riparte da 1 ogni 1° gennaio, non a ogni campagna; l'anno è quello della data del confezionamento. | Calcolo |
| R34 | Lotti dei clienti e lotti del frantoio usano la stessa numerazione. | Automatico |
| R35 | Un numero di lotto non si riusa mai, nemmeno dopo uno storno. | Automatico |
| R36 | Il «Formato del lotto» inizia con L, contiene l'anno e una volta il progressivo, oltre a questi solo lettere maiuscole, cifre, «-» e «/»; il lotto stampato non supera 20 caratteri. | Blocco |
| R37 | Il «Cartello del lotto» riporta lotto, designazione, origine, data, proprietario («Cliente n. …»), termine e campagna se indicati, e per ogni formato le confezioni prodotte e in giacenza. | Automatico |
| R38 | La pagina offre il cartello per ogni lotto senza etichetta non stornato finché ha confezioni da restituire: per un lotto già restituito per intero non lo offre più. | Automatico · cambiata il 29/12/2026 |
| R39 | «Etichettato il…» non può essere futuro né precedere il confezionamento; oltre 6 giorni serve un motivo. Dopo, il cartello non serve più. | Blocco |
| R40 | L'etichettatura non si registra se il lotto è già stato restituito per intero: «Il lotto è già stato restituito per intero: non resta nulla da etichettare.» | Blocco |
| R41 | Saldo del lotto per formato = confezioni prodotte − confezioni nei DDT emessi. In litri: litri del lotto − litri nei DDT emessi. | Calcolo |
| R42 | La richiesta si chiude da sola all'emissione del DDT che azzera l'ultimo lotto. | Automatico · configurabile |
| R43 | «Chiudi la richiesta» riesce solo se tutti i lotti sono a zero: «Ci sono litri da restituire: …» | Blocco |
| R44 | Una richiesta con confezionamenti non si annulla, si chiude; una senza confezionamenti non si chiude, si annulla. | Blocco |
| R45 | Annullare un DDT riapre la richiesta che aveva chiuso. | Automatico |
| R46 | Il sistema non confronta confezioni richieste e confezionate: si possono confezionare più o meno confezioni, o altri formati. | Calcolo |
| R47 | Il confezionamento non si addebita da solo: la «Voce del listino» del formato è solo un suggerimento per l'addebito a mano. | Automatico |
| R48 | Lo storno chiede un motivo da 10 a 200 caratteri e riesce solo se nessun DDT emesso contiene il lotto: «Il lotto è in un DDT emesso: annulla prima il DDT.» Lo sfuso torna nella botte. | Blocco |
| R49 | Lo storno lo fa chi è indicato in «Possono rettificare»: all'inizio solo gli amministratori. | Permesso · configurabile |
| R50 | Richieste, confezionamenti, etichettature, chiusure e annullamenti li fanno ufficio e amministratori; tablet della molitura, mulettista e sola lettura no. | Permesso |
| R51 | Lo storno di una classificazione non riporta «in attesa» i lotti che il programma non sa collegare a lei: quelli riclassificati prima del 29/12/2026 senza un riscontro certo nel «Registro attività» ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md) R34). Se tra i lotti della botte e del proprietario passati da «in attesa» alla sua categoria dopo la registrazione della classificazione ce n'è qualcuno così, lo storno li nomina con il codice del lotto, per esempio «I lotti L26-0001 e L26-0002 non tornano in attesa di classificazione: controllane la categoria.»; da quattro in su nomina i primi due e dice quanti sono gli altri. Il «Registro attività» li nomina allo stesso modo ([UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md) R35, R36). Nessun lotto cambia da solo. Vale anche per i lotti del frantoio. | Avviso · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |

## Esempio
Il cliente n. 123 chiede 30 latte da 5 L: litri attesi 30 × 5 = 150,00 L. Dalla botte S1 si scaricano 137,50 kg e si ottengono 30 latte: litri ottenuti 150,00, densità 137,50 ÷ 150,00 = 0,9167 (nell'intervallo). È il settimo lotto del 2026: L26-0007. Con un DDT di 20 latte restano 10 latte, 50,00 L; con un secondo DDT di 10 latte il lotto è a zero e la richiesta si chiude da sola.

## Che cosa resta registrato
- La richiesta con formati, confezioni, botte preferita, stato, chi l'ha chiusa o annullata e il motivo.
- Il lotto con botte, kg, litri, densità, categoria, biologico, DOP/IGP, origine, termine, campagna, «estratto a freddo», data ed eventuale etichettatura.
- Nel registro SIAN la bozza del TL o del TL1, poi del TL2 ([UC-SIA-01](../sian/UC-SIA-01-bozze-dagli-eventi.md)).
- Nel «Registro attività»: richieste, confezionamenti con l'eventuale ritardo e motivo, etichettature, storni, chiusure, annullamenti, modifiche dei formati e delle regole, e il cambio di categoria dei lotti alla classificazione e al suo storno (R21), come «Lotto confezionato riclassificato».

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Formato del lotto» (Regole amministrative › Confezionamento) | L{yy}-{nnnn} | Il codice del lotto (R32, R36) |
| «Limite ordinario» e «Limite per la ristorazione» (Regole amministrative › Confezionamento) | 5 L e 25 L | Fino a quanto un formato è confezionato (R6) |
| «Densità minima» e «Densità massima» (Regole amministrative › Confezionamento) | 0,9000 e 0,9300 | L'avviso sulla densità (R16) |
| «Chiudi la richiesta al DDT che azzera l'ultimo lotto» (Regole amministrative › Confezionamento) | acceso | La chiusura automatica (R42) |
| «Proponi le confezioni etichettate (TL)» (Regole amministrative › Confezionamento) | acceso | TL o TL1 proposto (R23) |
| «Possono rettificare» (Regole amministrative › Giacenze) | Solo gli amministratori | Chi storna un confezionamento (R49) |
| Origine predefinita (Regole amministrative › Registro SIAN) | 1, Italia | L'origine dei lotti non DOP/IGP (R26) |

## Casi d'uso collegati
- [UC-PRO-02 · Emettere un DDT](UC-PRO-02-ddt.md): la restituzione delle confezioni.
- [UC-PRO-03 · Preparare e stampare le etichette](UC-PRO-03-etichette.md): l'etichetta del lotto.
- [UC-PRO-04 · Gestire il magazzino del confezionato](UC-PRO-04-magazzino-confezionato.md): i lotti dell'olio del frantoio.
- [UC-OLI-03 · Gestire botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md): il deposito da cui si scarica.
- [UC-QUA-01 · Campioni, analisi e classificazione](../qualita/UC-QUA-01-analisi-classificazione.md) e [UC-SIA-03 · Classificare l'olio per il SIAN](../sian/UC-SIA-03-classificare-olio.md): la categoria dell'olio.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Va bene un lotto con l'anno e il progressivo (L26-0007), che riparte ogni 1° gennaio? Usate già un altro formato? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 6 del piano di ripresa): il titolare può cambiarla. Senza l'anno il lotto si ripeterebbe. |
| D2 | Etichettate voi le confezioni al momento del confezionamento, o a volte restano senza etichetta con il cartello? | Titolare, Ufficio | Oggi si propone sempre l'etichettato (R23): la proposta è decisa dall'integratore il 30/12/2026 (scelta 7 del piano di ripresa). |
| D3 | Il programma ora fa così (R21): quando arriva la classificazione dell'olio della botte, i lotti confezionati «in attesa» prendono la nuova categoria, anche lampante, e lo storno della classificazione li riporta «in attesa». Va bene? Che cosa fate di un lotto la cui botte risulta lampante? | Titolare | Decisa dall'integratore il 30/12/2026 (scelte 10, 50 e 51 del piano di ripresa): il titolare può cambiarla. Prima la categoria del lotto non cambiava più. Per confezionare olio in attesa basta una conferma (R20), e l'olio lampante non si confeziona (R18); un lotto diventato lampante resta in frantoio: non si vende, non si regala e non va al punto vendita aziendale ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md) R40). |
| D4 | Confezionate olio DOP o IGP? Anche quello non ancora certificato («atto a divenire»)? Usate i collarini? | Titolare | Oggi l'olio «atto a divenire» si confeziona (R25); i dati DOP mancanti sono solo un avviso. |
| D5 | Il programma ora fa così (R19): il modulo propone la categoria che il registro SIAN ha per l'olio del cliente nella botte. Va bene? Una categoria diversa da quella del registro va impedita, o almeno fatta confermare? | Ufficio, Titolare | Oggi la si può cambiare senza nessun controllo: l'errore emerge solo nel registro SIAN, a confezioni già fatte. |
| D6 | Se si confezionano più o meno confezioni di quelle richieste, il sistema deve avvisare? | Ufficio | Oggi non confronta (R46). |
| D7 | Il confezionamento si fa pagare al cliente? Con quale prezzo per formato? | Titolare | Oggi non si addebita da solo (R47). |
| D8 | Il termine «Da consumarsi preferibilmente entro» va proposto anche per i clienti, per esempio a 18 mesi? | Ufficio, Titolare | Decisa dall'integratore il 30/12/2026 (scelta 26 del piano di ripresa): il titolare può cambiarla. Oggi resta vuoto (R30), e senza termine l'etichetta non si stampa ([UC-PRO-03](UC-PRO-03-etichette.md)). |
| D9 | Dopo lo storno di un confezionamento sbagliato, volete poter correggere i formati della richiesta invece di annullarla e rifarla? | Ufficio | Oggi uno storno blocca le modifiche (R4), ma permette di annullare (R5). |
| D10 | Il programma ora fa così (R38): la pagina non offre più il cartello di un lotto già restituito per intero. Va bene? | Ufficio | Prima si stampava lo stesso, con zero confezioni in giacenza. |
| D11 | Il programma ora fa così (R26): nel confezionamento si sceglie l'«Origine dell'olio», proposta dalle regole (all'inizio «1 - Italia»). Va bene? Confezionate per i clienti olio che non è tutto italiano? | Ufficio, Titolare | Prima ogni lotto prendeva l'origine delle regole, senza scelta. |
| D12 | Il programma ora fa così (R26): se l'origine predefinita delle regole è DOP/IGP e la botte non lo è, il modulo propone un'altra origine e, senza un'origine scelta, il confezionamento è rifiutato: un'origine DOP/IGP non va mai in silenzio su una botte non certificata. Va bene? | Titolare | È una scelta provvisoria. Vale anche per i lotti del frantoio ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md)). È un dato del frantoio (piano di ripresa §8.2, n. 12). |
| D13 | Stessa scelta di [UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md) D8 (lotti che la classificazione non raggiunge; qui R21): rispondete lì. | Titolare | Una sola domanda per scelta, per non avere risposte diverse sulla stessa cosa. |
| D14 | Stesse scelte di [UC-SIA-03](../sian/UC-SIA-03-classificare-olio.md) D10 e D11 (lotti che lo storno della classificazione lascia nella loro categoria, e come li nomina; qui R51): rispondete lì. | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 con la domanda a cui rimanda: il titolare può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/bottling.py` (`create_order`, `update_order` con `order_has_runs` su `order.runs.exists()`, `cancel_order` su `reversed_at__isnull=True`, `record_run` → `_record_lot`, `parse_category`, `unclassified_confirmation`, `lot_provenance`, `lot_origin`, `CERTIFIED_DOP_ORIGIN`, `_best_before`, `tmc_warnings`, `lot_format_problem`, `render_lot_code`, `numbering.allocate("lot:<yy>")`, `reverse_run`, `record_labelling`, `_nothing_to_label`, `sign_pdf`, `lot_balance`, `close_order`, `autoclose`, `reopen`). Riclassificazione (38d0e73, d55acaa3): `_pending_lots` (riga 1157: lotti `pending` non stornati della botte e del proprietario fino al giorno della classificazione, e l'ultimo `stock.LOAD_KINDS`), `reclassify_pending_lots` (riga 1181: solo quelli dopo l'ultimo carico; lock botte poi lotti; scrive `BottlingRun.reclassified_by`, migrazione 0150; i lotti riclassificati prima di 0150 lo ricevono dalla migrazione di dati 0154 (aba19252, c92552d3) solo se l'audit `bottling.lot_reclassified` più recente del lotto nomina botte, giorno e categorie e una sola classificazione non stornata, registrata prima dell'evento, combacia; gli altri restano senza collegamento, e lo storno non li riporta «in attesa»: da 27cd2bce `lots_not_restored` (riga 1238: i lotti vivi della botte e del proprietario con `category` uguale a `category_to`, senza `reclassified_by`, nominati da un `bottling.lot_reclassified` da `pending` dopo la classificazione) dà l'avviso `lots_not_restored {run_ids, lots}` dello storno (`classifications.reverse`, `services/sian/classifications.py:152`, `:162-163`, in `quality_warnings`; da 474db228 `lots` con `{id, lot_code}`, anche nell'audit `sian.classification_reversed`; 86c1fb0b lo tiene nel replay idempotente), mostrato dalla UI come `sian.classifications.lots_not_restored` (9bdf88dc) con i codici da `sianApi.lotCodesText` (1b32ef3b; nel «Registro attività» `audit.events.sian_classification_reversed_lots`), scelta provvisoria dell'integratore; audit `bottling.lot_reclassified` con `classification_id`, etichetta «Lotto confezionato riclassificato» da d9d398c8), chiamata da `services/sian/classifications.py:125` solo con `category_from` pending; accetta ogni categoria nota, anche `lampante`. `restore_pending_lots` (riga 1215) li riporta `pending` allo storno (`classifications.reverse`). `lots_left_pending` (riga 1170: quelli fino all'ultimo carico; con `oil_left=False` tutti i lotti `pending` del proprietario fino al giorno, 1f145b79) dà l'avviso `pending_lots_not_reclassified {run_ids}` della classificazione (`classifications.py:127-131`) e l'extra del 409 `no_stock` (`classifications.py:110-113`, con `oil_left=False`); la UI conta i lotti con `sian.classifications.pending_lots_left` nel toast della classificazione e con `sian.classifications.pending_lots_no_stock` nel rifiuto `no_stock` (`sianApi.pendingLotsLeft`, `noStock`, `sianApi.js:263`, `SianClassifyFlyout.jsx:121`, 80f923be, 2f6295fc). Riga SIAN del TL: `source.order_id` della richiesta (3c2492f5, `services/sian/bodies.py`). Formati: `_format_values` (regex `^[A-Z0-9_\-]+$`), `create_format` e `update_format` (409 `code_taken` per un codice già usato, da 6e8c1216; prima 400), `check_packaged`.
- Viste: `apps/backend/oilmill/views/bottling.py` (`/packaging-formats/` ADMINS con lettura STAFF; `/bottling/orders/…` STAFF; `/bottling/runs/{id}/reverse/` `policy_roles("stock_adjustment_roles")`; `run_payload.sign_available = live and unlabelled and not balance["zero"]` (riga 196, d66aa82; `sign_pdf` non guarda il saldo); `can_edit_lines = open and not own`; `/admin-policy/bottling/` ADMINS con lettura STAFF).
- Politica: sezione `bottling` di `AdminPolicy` (`lot_format`, `packaged_max_liters` 5.00, `packaged_max_liters_catering` 25.00, `bottling_density_min` 0.9000, `bottling_density_max` 0.9300, `bottling_autoclose` true, `bottling_default_labelled` true); `stock_adjustment_roles` admins; `sian_default_origin_code` "1"; `tmc_warning_months` 24. Termine SIAN: `stock.registration_moment` (`SIAN_REG_DAYS` 6, un anno al massimo, motivo 10-200).
- Controlli SIAN collegati: `services/sian/checks.py` `category_consistent` (blocco, «not_in_stock»), `tl_t9_balance` (blocco: il parere F §2, `docs/specs/amministrazione-parere-ondata-f.md:182`, lo cambia da avviso a blocco e prevale su §9.3 della specifica), `dop_fields_required` (avviso, scelta provvisoria 11), `density_range`.
- UI: `apps/web-ui/src/pages/BottlingPage.jsx`, `features/bottling/` (`OrderFormFlyout`, `OrderFlyout`, `RunFlyout` con la categoria proposta da `GET /quality/tanks/{id}/` (la `category` del proprietario, `RunFlyout.jsx:92-117`, 529b231a), `origin_code` scelto tra le `origin_codes` della politica senza 12-14 e inviato solo se diverso dal predefinito delle regole; con un predefinito 12-14 propone e invia la prima delle altre (`RunFlyout.jsx:131-154`, 358e51cf, 85b03bb3, ec0b74c7); mostra sotto il campo il 400 `origin_required {default_origin_code}` (ab48912f, `RunFlyout.jsx:326`; testo `bottling.errors.origin_required`), nell'errore del modulo senza il campo, e dopo quel rifiuto invia sempre l'origine scelta (`originAsked`, `RunFlyout.jsx:138`, `:157`, 761acfa0) che `lot_origin` (`services/bottling.py:817-832`, b1d92b35, 55010d4c) manda quando manca `origin_code` e il predefinito è 12-14 su una botte non certificata; un `origin_code` 12-14 esplicito resta `invalid_origin_code`; nessuna proposta del TMC; `LabelledModal`, `FormatsTab` con `code_help` «Lettere maiuscole, cifre, - e _, al massimo 16.» (5732bae8), `BottlingPolicyPanel`, `StockBottlingAction`). Etichette `bottling.*`.
- Test: `apps/backend/oilmill/tests/test_bottling.py`, `test_bottling_lock_order.py`, `migrations/test_bottling_sian_byproducts.py`; E2E `tests/e2e/bottling.spec.js`. La creazione di un lotto DOP non ha un E2E proprio (piano §6).
- Specifiche: `docs/specs/amministrazione-sian-pacchetti.md` §8 (ADM-3), `docs/specs/amministrazione-parere-ondata-f.md` §1 e §5; scelte provvisorie 6, 7, 10, 11 in `docs/piano-ripresa.md` §4. Domande esterne collegate (piano §7): TL di olio in attesa (ICQRF), campi DOP per TL e T9, TL o TL1 per l'olio di terzi.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R19 | `parse_category` accetta la categoria dichiarata senza guardare la classificazione della botte; il modulo parte da `evo`. Un TL extra vergine di olio in attesa passa e viene bloccato solo da `category_consistent` alla conferma SIAN, quando confezioni ed etichette esistono già. **In parte risolta in 529b231a il 29/12/2026**: il modulo propone la categoria del registro (R19). Resta che una categoria diversa non si rifiuta né si fa confermare; da decidere con D5. | Proporre la categoria della giacenza del cliente nella botte e rifiutare, o far confermare, una categoria diversa; da decidere con D5. |
| X2 | R21 | `BottlingRun.category` non viene mai aggiornata: un lotto confezionato «in attesa» resta tale anche dopo il T10, e i DDT lo descrivono «Olio in attesa di classificazione» (per i lotti del frantoio vedi UC-PRO-04 X2). Nel rilascio c'è solo il punto di aggancio (9620730a): `classifications.record` chiama `bottling.reclassify_pending_lots` (`services/sian/classifications.py:124`), che non fa nulla (`services/bottling.py:1392-1394`, `return []`). Il problema resta. **Risolta in 38d0e73 il 29/12/2026**: R21, da confermare con D3. La classificazione può portare il lotto anche a lampante, che R18 non confeziona mai: per la vendita vedi UC-PRO-02 X1. L'evento `bottling.lot_reclassified` non ha la sua etichetta nel «Registro attività». **Risolta in d9d398c8 il 29/12/2026** anche l'etichetta («Lotto confezionato riclassificato»). Con 9cf4f37c il lotto lampante non si vende né si regala (UC-PRO-04 R40); con d55acaa3 lo storno della classificazione riporta i lotti «in attesa» (R21, scelta provvisoria con D13; vedi X8). Con aba19252 e c92552d3 (migrazione 0154) anche i lotti riclassificati prima del collegamento (0150) tornano «in attesa» allo storno, dove la classificazione che li ha cambiati è certa. | Aggiornare la categoria del lotto alla classificazione dell'olio confezionato, o permetterne la correzione; da decidere con D3. |
| X3 | R4, R5 | `update_order` rifiuta le righe con `order.runs.exists()` (anche stornati), `cancel_order` guarda solo i lotti vivi: dopo lo storno dell'unico lotto la richiesta si annulla ma non si corregge. | Contare solo i lotti non stornati anche in `update_order` e in `can_edit_lines`; da decidere con D9. |
| X4 | R38 | `sign_available` e `sign_pdf` non guardano il saldo: il cartello si stampa con zero confezioni in giacenza, mentre la docstring della vista dice «while it is in stock». **Risolta in d66aa82 il 29/12/2026**: R38, da confermare con D10. Scarto: cambia solo `sign_available`; `sign_pdf` stampa ancora il cartello di un lotto a saldo zero se lo si chiede direttamente. | Rifiutare il cartello di un lotto a saldo zero; da decidere con D10. |
| X5 | R9 | La guida del modulo dice «Lettere maiuscole e cifre, al massimo 16», il server accetta anche «-» e «_». **Risolta in 5732bae8 il 29/12/2026**: la guida dice «Lettere maiuscole, cifre, - e _, al massimo 16.». | Allineare il testo `bottling.formats.code_help`. |
| X6 | R25, R26 | `RunFlyout` non invia mai `origin_code` (i lotti non DOP prendono sempre l'origine predefinita) e il titolo DOP dice sempre «origine 13», anche quando il server assegna la 12 per un olio già certificato. **In parte risolta in 358e51cf il 29/12/2026**: il modulo offre l'«Origine dell'olio» dei lotti non DOP/IGP (R26), da confermare con D11. Resta che il titolo DOP dice sempre «origine 13» (`bottling.run.dop_title`). Con 85b03bb3 ed ec0b74c7 il modulo non propone più un predefinito DOP/IGP delle regole a una botte che non lo è (R26). Resta il server: `lot_origin` (`services/bottling.py:827`) applica il predefinito senza controllarlo, quindi un lotto del frantoio (`StockTab.jsx`, nessun `origin_code`) prende un'origine 12-14 se le regole la indicano; il codice `origin_required` gestito da `RunFlyout.jsx:211` e `:331` (ab48912f) il confezionamento non lo manda mai. **In parte risolta in 55010d4c ed e2b52efa il 29/12/2026** (con b1d92b35 e bc33fccd): senza `origin_code` un predefinito 12-14 su una botte non certificata dà 400 `origin_required` (`services/bottling.py:828-831`, R26, scelta provvisoria con D12), e il modulo dei lotti del frantoio offre e invia l'origine come il confezionamento (`StockTab.jsx:133-154`), aspettando le regole prima di registrare. Resta il titolo DOP «origine 13» (`bottling.run.dop_title`). | Mostrare l'origine che il server assegnerà; valutare la scelta dell'origine nel modulo con D4. |
| X8 | R21, D13 | Un lotto «in attesa» che ha preso tutto l'olio del proprietario dopo l'ultimo carico non si riclassifica mai: la classificazione è rifiutata con `no_stock`, e l'extra `pending_lots_not_reclassified` di quel rifiuto nomina solo i lotti confezionati fino all'ultimo carico (`services/sian/classifications.py:110`, `bottling.lots_left_pending` riga 1173), non quello. Il messaggio di d55acaa3 dice che il `no_stock` li nomina. **Risolta in 1f145b79 il 30/12/2026**: senza olio da classificare il rifiuto nomina tutti i lotti «in attesa» del proprietario fino al giorno, anche quelli dopo l'ultimo carico (`lots_left_pending(..., oil_left=False)`, `services/sian/classifications.py:110`; R21). Il lotto resta «in attesa» finché nessuna classificazione lo raggiunge: da confermare con D13. Il testo che li conta dice «prima dell'ultimo carico» anche per questi (X9). | Nominare nel rifiuto anche i lotti dopo l'ultimo carico, o un modo per classificare il lotto; da decidere con D13. |
| X7 | R23 | `bottling_default_labelled` è letto solo da `RunFlyout`; il modulo dei lotti del frantoio (`features/labels/StockTab.jsx`) parte sempre da `labelled: true`. | Leggere la politica anche lì; da decidere con D2. |
| X9 | R21 | Dopo 1f145b79 il rifiuto `no_stock` nomina anche i lotti confezionati dopo l'ultimo carico, ma la pagina li conta con `sian.classifications.pending_lots_left` (`SianClassifyFlyout.jsx:121`, `locales/it/sian.json:764-765`, en uguale), che dice «imbottigliati prima dell'ultimo carico della botte»: per un lotto che ha preso tutto l'olio dopo l'ultimo carico il testo è sbagliato. Nato con 1f145b79 (testo di 80f923be). **Risolta in 2f6295fc il 30/12/2026**: il rifiuto `no_stock` ha un testo suo, «I N lotti imbottigliati con il suo olio restano in attesa di classificazione.» (`sian.classifications.pending_lots_no_stock`, `locales/it/sian.json:775-776`, en allineato; R21); l'avviso dopo una classificazione, che conta solo i lotti prima dell'ultimo carico, tiene il suo. | Un testo per il rifiuto `no_stock` che non parli dell'ultimo carico (per esempio «N lotti del proprietario restano in attesa di classificazione»), in it ed en. |

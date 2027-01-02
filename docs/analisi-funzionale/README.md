# Analisi funzionale di OilMillSoft

Questa cartella descrive **che cosa fa oggi il gestionale**, un lavoro del frantoio alla volta. Serve a due cose:
1. far **confermare o correggere** ogni regola alle persone che lavorano in frantoio;
2. partire dalle regole marcate **«Da cambiare»** per modificare il programma.

Il manuale d'uso (`docs/manuale/`) spiega *come si usa* il gestionale. Questa analisi spiega *che cosa fa e con quali regole*.

## Come è organizzata

| Documento | Che cosa contiene |
|---|---|
| [indice.md](indice.md) | Tutti i casi d'uso, divisi per area, con chi deve revisionarli |
| `casi-uso/<area>/UC-….md` | Un caso d'uso per file |
| [regole-configurabili.md](regole-configurabili.md) | Ogni impostazione delle «Regole amministrative», con il valore iniziale |
| [domande-aperte.md](domande-aperte.md) | Tutte le domande dei casi d'uso, raccolte per persona (generato) |
| [scelte-provvisorie.md](scelte-provvisorie.md) | Le scelte ancora provvisorie e quelle decise dall'integratore su delega del titolare, con la domanda collegata (generato) |
| [sintesi-differenze.md](sintesi-differenze.md) | I probabili errori più importanti, in ordine di gravità: da qui partono le decisioni e le correzioni |
| [differenze-trovate.md](differenze-trovate.md) | Per chi sviluppa: i probabili errori e le differenze dalle specifiche trovati durante l'analisi (generato) |
| [attori.md](attori.md) | Chi fa che cosa nel gestionale |
| [glossario.md](glossario.md) | Le parole del frantoio usate nei documenti |
| [modello-caso-uso.md](modello-caso-uso.md) | Il modello e le regole di scrittura, per chi scrive |
| `revisioni/` | Gli esiti delle revisioni consegnati dalle persone del frantoio |
| `strumenti/fascicolo.mjs` | Il programma che prepara i fascicoli di revisione |

Ogni caso d'uso ha un **ID** (per esempio `UC-CON-01`). Dentro, ogni regola, variante e domanda ha un suo numero: `R1`, `V1`, `D1`. Il riferimento completo è `UC-CON-01/R11`. Questi numeri **non cambiano mai**: sono il modo in cui una risposta arriva alla regola giusta.

## Come si legge un caso d'uso

- **In breve**, **Chi lo fa e quando**, **Come si svolge**: il lavoro, passo per passo.
- **Varianti**: le situazioni diverse dal solito (manca la rete, il cliente è un socio…).
- **Regole**: una riga per ogni cosa che il gestionale calcola, impedisce, segnala o fa da solo. La colonna «Tipo» dice di che regola si tratta:
  - **Blocco**: il gestionale non lo permette;
  - **Conferma**: chiede una conferma, poi lascia fare;
  - **Avviso**: segnala, ma lascia fare;
  - **Calcolo**: calcola un valore;
  - **Automatico**: lo fa da solo;
  - **Permesso**: chi può farlo;
  - **Registro**: che cosa resta scritto.

  «configurabile» vuol dire che si può cambiare dalle impostazioni, senza modificare il programma. «scelta provvisoria» vuol dire che l'abbiamo deciso noi in attesa della vostra conferma. «decisa dall'integratore» vuol dire che, su richiesta del titolare, l'ha decisa chi coordina lo sviluppo: il titolare può sempre cambiarla. «obbligo di legge» vuol dire che lo chiede una norma: non è una scelta.
- **Esempio**: un caso con i numeri.
- **Domande per il frantoio**: le cose che non sappiamo. La colonna «Per chi» dice a chi le chiediamo. Quelle che cominciano con «Decisa dall'integratore» hanno già una risposta: si scrive solo per cambiarla.
- La parte **Riferimenti tecnici**, in fondo, è per chi sviluppa: potete saltarla.

## Come si revisiona

La revisione si fa in **due giri**:
1. **Domande** (breve): solo le domande per il vostro ruolo, ciascuna con le regole a cui si riferisce. Sono le cose da decidere.
2. **Regole** (completo): tutti i casi d'uso del vostro ruolo, regola per regola.

**Per chi lavora in frantoio**
1. Ricevete i **fascicoli del vostro ruolo**: file da aprire con il browser (Chrome, Firefox, Edge), anche senza internet. Contengono solo i casi d'uso che vi riguardano. Si parte da `index.html`.
2. Per ogni regola scegliete **Giusta**, **Da cambiare** o **Non so**. Se è da cambiare, scrivete in poche parole come funziona da voi.
3. Rispondete alle domande evidenziate «per voi».
4. Premete **Scarica le risposte** e consegnate il file che si scarica. Le risposte restano salvate nel browser: potete chiudere e riprendere quando volete.

Preferite la carta? Premete **Stampa**: sul foglio escono le caselle da barrare e le righe per le note.

**Per chi prepara i fascicoli**
```bash
node docs/analisi-funzionale/strumenti/fascicolo.mjs              # tutti i fascicoli (domande e regole) in docs/analisi-funzionale/fascicoli/
node docs/analisi-funzionale/strumenti/fascicolo.mjs --ruolo Ufficio
node docs/analisi-funzionale/strumenti/fascicolo.mjs --controlla  # controlla modello, ID, collegamenti, termini tecnici
node docs/analisi-funzionale/strumenti/fascicolo.mjs --riepiloghi # riscrive indice.md, domande-aperte.md, differenze-trovate.md e scelte-provvisorie.md; si ferma su un collegamento rotto
```
Basta Node, senza installare nulla. I fascicoli sono generati e non si committano (`fascicoli/` è ignorata da git). Si distribuiscono copiando il file HTML, per esempio su una chiavetta o per email.

## Dalla revisione alla modifica

1. **Raccolta.** Il file di esiti di ogni persona va in `revisioni/` (vedi [revisioni/README.md](revisioni/README.md)).
2. **Esame.** Per ogni caso d'uso si guardano insieme le risposte:
   - tutte «Giusta» → il caso d'uso passa a `stato: confermato`;
   - una o più «Da cambiare» → `stato: da modificare`, e la regola riceve una nota con la richiesta e chi l'ha fatta.
3. **Decisione.** Il titolare decide le richieste in conflitto tra persone diverse e quelle che toccano la normativa (con il parere di `esperto-frantoio` o del consulente).
4. **Modifica.** Ogni modifica parte dal caso d'uso:
   - si riscrive prima la regola nel documento, con `versione` aumentata di 1;
   - poi si cambia il programma, con i test che verificano la regola nuova, **nello stesso commit** del documento;
   - il messaggio di commit cita la regola, per esempio `fix(weighings): prezzo da socio all'assegnazione del cliente (UC-CON-01/R20)`.
5. **Verifica.** Chi aveva chiesto la modifica riceve di nuovo il fascicolo della nuova versione.

**Stati di un caso d'uso**: `da revisionare` → `confermato` oppure `da modificare` → `in modifica` → `da revisionare` (nuova versione) → `confermato`.

## Come è stata fatta e quanto è affidabile

**Fonte.** I casi d'uso descrivono il **codice** del programma alla versione indicata nel campo `codice:`, non le specifiche né le intenzioni. Dal 29/12/2026 è il rilascio `release/produzione`, al commit finale 1c1ff7ee, con la nuova interfaccia, i pacchetti di correzione del backend e i loro seguiti. Dal 02/01/2027 tutti i casi d'uso descrivono `main` 8299aad4: dopo i checkpoint 10 e 11 dell'interfaccia, le decisioni del 30/12, la pulizia del backend e dell'interfaccia del 31/12, le correzioni e la revisione UX dell'1/1 e l'ondata del 2/1 (il registro SIAN, le novità delle versioni). La prima stesura del 28/12 descriveva 3d385a0. Dove il codice fa una cosa diversa da una specifica, da una decisione del titolare o da quello che la pagina promette, la differenza è scritta nella sezione tecnica, nella tabella «Differenze trovate».

**Scrittura.** Ogni area è stata scritta leggendo servizi, viste, permessi, impostazioni e pagine, partendo da un caso d'uso pilota ([UC-CON-01](casi-uso/conferimento/UC-CON-01-registrare-pesata.md)) e dal [modello](modello-caso-uso.md).

**Controllo incrociato.** La sessione che scrive il manuale d'uso ha raccolto, in modo indipendente, le proprie discrepanze tra codice, specifiche e permessi. Le due raccolte sono state confrontate punto per punto: dove non concordavano si è tornati al codice.

**Verifica indipendente.** Sei verificatori, diversi da chi aveva scritto, hanno ricontrollato nel codice circa **1.890 elementi**:
- tutte le differenze della sintesi e quelle gravi;
- tutte le scelte provvisorie;
- un campione di regole con numeri, permessi e blocchi;
- i messaggi citati.

| Esito della verifica | Quanti |
|---|---|
| Confermati senza modifiche | circa 1.827 (97 %) |
| Imprecisi e corretti (un messaggio citato con le parole del server invece di quelle della pagina, un dettaglio, un riferimento) | 63 (3,3 %) |
| Errori di sostanza (una regola che diceva una cosa diversa dal codice) | meno dell'1 % |
| Differenze smentite (il problema non esisteva) | 0 |

La verifica ha anche corretto un errore ripetuto in tutti i file sul nome della pagina del registro attività (a 3d385a0 «Movimenti»; nel rilascio di nuovo «Registro attività»). Ha aggiunto inoltre tre punti nuovi: la [sintesi](sintesi-differenze.md), punti 38 e 39, e una regola sull'eliminazione dei listini.

**Allineamento al rilascio (29/12/2026).** Dopo le correzioni del backend e il rifacimento dell'interfaccia, ogni caso d'uso è stato riletto sul rilascio:
- prima le correzioni elencate dall'integratore;
- poi i commit di correzione e di funzione delle altre sessioni, area per area: 189 fino a 0e683540, 127 fino a b5c45255 131 fino a 57dd78b2 63 fino a 8b5bf8ac 65 fino a e6775296, 25 fino a 1c1ff7ee, 35 su `main` fino a 66da5a92 (16 toccano il codice del programma) 31 fino a f64fee8f, la pulizia del 31/12, rilette da sei agenti, uno per gruppo di aree, 10 fino a 26fd266a, 6 fino a 30246f49, la revisione UX, e 21 fino a 8299aad4, l'ondata del 2/1, rilette da quattro agenti;
- infine, nel codice del rilascio, ogni differenza ancora aperta.

Le regole cambiate sono marcate «cambiata il 29/12/2026» e sono evidenziate nei fascicoli. Le correzioni diverse dalla proposta hanno una domanda di conferma.

**Decisioni del 30/12/2026.** Il titolare ha chiesto di risolvere le domande aperte nel modo migliore, e le ha decise l'integratore ([piano-ripresa §4.3](../piano-ripresa.md)). Nei casi d'uso:
- 78 regole e 15 impostazioni passano da «scelta provvisoria» a «decisa dall'integratore il 30/12/2026», e 10 regole, che applicano una norma, sono marcate «obbligo di legge» (31/12/2026);
- 118 domande cominciano con «Decisa dall'integratore…», 5 con «Decisa dal titolare…», per quello che aveva già deciso lui (§4.1), e 5 con «Obbligo di legge…»; una domanda decisa solo in parte resta aperta, e dice quale parte è decisa; due decisioni chiedono di cambiare il programma («correzione in arrivo»);
- restano provvisorie 25 regole e 11 impostazioni, che aspettano una domanda in pausa o un dato del frantoio (§8): la loro domanda dice dove aspetta.

Le domande già decise restano nei fascicoli, in fondo a ogni caso d'uso, e si riaprono solo se qualcuno vuole cambiarle.

**Difetti noti (2/1/2027).** Il parere di dominio sui limiti di novembre ([specs/limiti-novembre-pareri.md](../specs/limiti-novembre-pareri.md)) giudica cinque di quei limiti difetti reali, con la specifica per correggerli: le differenze che li descrivono portano «Difetto noto, parere del 2/1, §N» (UC-PAG-01, UC-SIA-03, UC-COO-03, UC-QUA-02). Gli altri limiti del parere restano limiti d'uso o funzioni mancanti.

**Limiti.**
- Nessuna regola è stata provata sul programma in funzione: sono tutte lette nel codice. Prima di correggere un errore serve un test che lo dimostri.
- Le regole non verificate nel campione hanno con buona probabilità lo stesso tasso di imprecisione, circa il 3 %. È uno dei motivi per cui serve la revisione del frantoio.
- Le domande per i consulenti esterni (commercialista, ICQRF, privacy, ambiente, HACCP) non sono nei fascicoli: sono in [piano-ripresa §7](../piano-ripresa.md).

## Allineamento con il programma

Il campo `codice:` nell'intestazione di ogni caso d'uso indica la versione del programma descritta (il commit). Chi cambia una regola nel codice aggiorna il caso d'uso nello stesso commit, come per i test.

L'interfaccia è in rifacimento: i casi d'uso nominano pagine e azioni, non la disposizione degli schermi, così restano validi anche dopo.

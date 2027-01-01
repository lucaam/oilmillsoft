---
id: UC-QUA-03
titolo: Lotti e cartello della botte
area: Qualità e HACCP
attori: [Ufficio, Amministrazione, Molitura]
revisori: [Ufficio, Molitura]
stato: da revisionare
versione: 8
aggiornato: 2026-12-31
codice: 26fd266a
---

# UC-QUA-03 · Lotti e cartello della botte

## In breve
In ogni botte l'olio di ciascun proprietario è una fila di carichi («lotti»), dal più vecchio al più recente. Da questa fila il gestionale calcola quanto olio è ancora «in attesa di classificazione», entro quando va classificato e a che punto è (campione, rapporto). Per ogni botte prepara il cartello da appendere al recipiente (art. 5-bis DM 23/12/2013) e avvisa quando va ristampato. Qui si descrivono anche le linee di lavorazione, che decidono le diciture «a freddo» e le stime dei sottoprodotti.

## Chi lo fa e quando
- **Sistema**: tiene la fila dei carichi e le scadenze a ogni movimento di botte.
- **Ufficio** (anche amministratori e titolare): consulta la scheda «Botti» della pagina «Qualità» e stampa i cartelli.
- **Molitura**: appende il cartello stampato alla botte.
- **Amministrazione o Titolare**: registra le linee nella scheda «Linee».
- Ogni giorno di campagna; il cartello dopo ogni classificazione, carico o travaso.

## Prima di iniziare
- Le botti sono in anagrafica con codice, codice SIAN e capacità (vedi [UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)).
- Le linee di lavorazione sono registrate con il loro sistema di estrazione.

## Come si svolge
1. L'ufficio apre «Qualità» › «Botti»: per ogni botte vede l'olio di ogni proprietario, la categoria, l'olio in attesa, la scadenza e lo stato della classificazione.
2. Con il filtro «Scadenze» vede le botti «In scadenza» o «Scadute».
3. Dopo una classificazione o un travaso la botte mostra «Cartello da aggiornare».
4. L'ufficio preme «Stampa cartello»: il sistema registra il contenuto e produce il PDF.
5. La molitura appende il nuovo cartello alla botte.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Olio di più proprietari nella stessa botte | Il cartello ha un riquadro per ogni proprietario. |
| V2 | Botte svuotata | Il cartello diventa «Botte vuota» e va ristampato. |
| V3 | Botte dismessa | Resta visibile finché ha olio o un cartello stampato. |
| V4 | Nuova linea o linea modificata | Solo un amministratore; dopo la «Dichiarazione a freddo» compare un avviso (vedi [UC-QUA-02](UC-QUA-02-estratto-a-freddo.md)). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Le linee le creano e modificano solo gli amministratori; l'ufficio le vede. Il tablet della molitura ne legge solo codice e nome, nella «Coda», per scegliere la linea di una molitura (R6). | Permesso · cambiata il 30/12/2026 |
| R2 | Il codice della linea ha lettere, cifre, «-» e «_», fino a 16 caratteri, è unico e non cambia. Il nome è obbligatorio. | Blocco |
| R3 | La linea ha sistema di estrazione («Pressa idraulica», «Centrifuga a due fasi», «a tre fasi», «a due fasi e mezzo», «Percolamento» o «Non indicato»), «Attiva», «Potenzialità (t in 8 ore)», «Acque di vegetazione (m³/t)», «Sansa umida (kg/kg)», note. | Registro |
| R4 | Una linea non si cancella: si disattiva. | Blocco |
| R5 | «Sansa umida (kg/kg)» si salva ma non entra in nessun calcolo. | Registro |
| R6 | Con più linee attive, la linea di una molitura la sceglie chi la avvia dalla «Coda», ufficio o tablet della molitura, con «Avvia molitura» o con «Avanza…». Una partita prenotata resta sulla linea della prenotazione, se è ancora attiva; con «Avanza…» la linea della molitura che si completa va alla prima delle altre partite avviate. Con una sola linea attiva vale quella; con più linee e «Non indicata» la molitura non ha una linea ([UC-QUA-02](UC-QUA-02-estratto-a-freddo.md) R6, R26). | Automatico · decisa dall'integratore il 30/12/2026 · cambiata il 30/12/2026 |
| R7 | Per ogni botte e proprietario l'olio è una fila di carichi: le uscite prendono sempre dal carico più vecchio. | Calcolo |
| R8 | Il carico di una molitura ha come giorno di produzione il completamento ed è «in attesa» finché la sua riga T0A/T0B dice «in attesa di classificazione». | Calcolo |
| R9 | Una classificazione da «in attesa» classifica i suoi kg partendo dal carico in attesa più vecchio. | Calcolo |
| R10 | Travasi e molenda presa da una botte T0B portano con sé giorno di produzione, stato e campagna dei carichi da cui vengono. | Calcolo |
| R11 | Una giacenza iniziale è in attesa, salvo che abbia una categoria registrata; un carico di cui non si conosce l'origine è in attesa. | Calcolo |
| R12 | La scadenza della classificazione viene dal carico in attesa più vecchio: prodotto da luglio a dicembre, entro il 10 gennaio; a gennaio, entro il 10 febbraio; da febbraio a giugno, entro 6 giorni. | Calcolo |
| R13 | Da 3 giorni prima della scadenza fino al giorno della scadenza compare «Classificazione in scadenza» (per il 10 gennaio dal 7 al 10); dal giorno dopo «Classificazione scaduta». Non si blocca nulla. | Avviso |
| R14 | Olio in attesa caricato su olio dello stesso proprietario già classificato dà «Olio in attesa su olio già classificato: serve una nuova analisi». | Avviso |
| R15 | Lo stato della classificazione guarda i campioni di quella botte e proprietario prelevati dopo il carico in attesa più vecchio: «Nessun campione», «Campione prelevato», «Campione inviato», «Rapporto ricevuto»; senza olio in attesa, «Classificato». | Calcolo |
| R16 | Il cartello mostra codice della botte, codice SIAN, capacità totale in litri (e kg) e la data; per ogni proprietario «Frantoio» o «Cliente n. …», mai il nome, con categoria, origine, biologico e indicazioni facoltative. | Calcolo |
| R17 | La categoria è quella del registro SIAN, bozze comprese: una classificazione appena registrata conta subito. | Calcolo |
| R18 | Per ogni proprietario il cartello mostra la categoria del suo olio. Se nella botte ha olio di più categorie, le mostra tutte, ciascuna con i suoi kg, compreso l'olio in attesa: per esempio «Olio extra vergine di oliva: 600,00 kg» e «Olio in attesa di classificazione: 400,00 kg». | Calcolo · cambiata il 29/12/2026 |
| R19 | Le indicazioni facoltative compaiono solo su extra vergine e vergine: la dicitura «a freddo» se la botte la ha, «Campagna di raccolta …» solo se tutto l'olio di quel proprietario viene da una sola campagna. | Calcolo |
| R20 | Una botte senza olio stampa «Botte vuota»; una categoria non nota stampa «Da determinare». | Calcolo |
| R21 | «Stampa cartello» registra il contenuto, chi l'ha stampato e quando. Il cartello è «Da aggiornare» appena cambia ciò che stampa (i dati della botte, un proprietario, una categoria, l'origine, il biologico, le indicazioni facoltative, la botte svuotata), finché non si ristampa. I kg contano solo per un proprietario con più categorie, perché solo allora il cartello li stampa: un carico o un travaso che cambia i kg di un proprietario con una sola categoria non rende il cartello da aggiornare. | Automatico · cambiata il 29/12/2026 |
| R22 | Una botte con olio e senza cartello mai stampato è «Da aggiornare». | Automatico |
| R23 | Vedere la scheda e stampare il cartello: ufficio e amministratori. Tablet della molitura, mulettista e sola lettura no. | Permesso |
| R24 | Con più categorie, le «Indicazioni facoltative» del proprietario (R19) seguono la categoria con più kg e si stampano una volta per tutto il suo riquadro, anche accanto all'olio in attesa. | Calcolo |

## Esempio
**Scadenze** (stessa botte e stesso proprietario)

| Carichi in attesa | Più vecchio | Scadenza | Stato l'8/1 | Stato l'11/1 |
|---|---|---|---|---|
| 20/12 e 5/1 | 20/12 | 10/1 | «in scadenza» (mancano 2 giorni) | «scaduta» |
| solo 5/1 | 5/1 | 10/2 | nessun avviso | nessun avviso |
| solo 3/2 | 3/2 | 9/2 | — | — |

**Cartello**: nella botte S1 il cliente n. 123 ha 600 kg classificati extra vergine e 400 kg ancora in attesa. Il cartello mostra per lui due righe di categoria, «Olio extra vergine di oliva: 600,00 kg» e «Olio in attesa di classificazione: 400,00 kg» (R18), e la scheda segnala «Olio in attesa su olio già classificato». Se la botte è «a freddo», l'indicazione segue l'extra vergine, la categoria con più kg (R24).

## Che cosa resta registrato
- Per ogni botte: il contenuto dell'ultimo cartello stampato, l'ora e chi l'ha stampato.
- Le linee con le modifiche e la data dell'ultimo cambio d'impianto.
- Nel «Registro attività»: stampe dei cartelli (botte, numero di proprietari, categorie), linee create e modificate.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| Linee di lavorazione (Qualità › «Linee») | «L1 · Linea 1», attiva, sistema non indicato | R3, R6 e le diciture «a freddo» |

## Casi d'uso collegati
- [UC-QUA-01 · Campioni, analisi e classificazione dell'olio](UC-QUA-01-analisi-classificazione.md): campioni e analisi dello stato della classificazione.
- [UC-QUA-02 · Dichiarare l'olio «estratto a freddo»](UC-QUA-02-estratto-a-freddo.md): la dicitura che il cartello riporta.
- [UC-SIA-03 · Classificare l'olio per il SIAN](../sian/UC-SIA-03-classificare-olio.md) e [UC-SIA-05 · Tenere sotto controllo le scadenze SIAN](../sian/UC-SIA-05-scadenze.md): classificazione e termine di registrazione.
- [UC-OLI-03 · Gestire botti e giacenze](../olio/UC-OLI-03-botti-giacenze.md): carichi, travasi e molenda.
- [UC-SOT-03 · Gestire le acque di vegetazione](../sottoprodotti/UC-SOT-03-acque-vegetazione.md): le stime che usano la linea.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quante linee avete, con che sistema di estrazione e che potenzialità? | Titolare | Decidono diciture «a freddo», acque e spandimento (R3). |
| D2 | Il programma ora fa così (R1, R6): con più linee attive chi avvia la molitura dalla «Coda», ufficio o tablet, sceglie la linea, anche con «Avanza…». Va bene? Per la partita prenotata che resta sulla linea della prenotazione rispondete a [UC-MOL-04](../molitura/UC-MOL-04-registrare-molitura.md) D9. | Molitura, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 68 del piano di ripresa): il titolare può cambiarla. La modifica ha risposto alla domanda precedente: ora anche il tablet sceglie la linea. La linea della partita prenotata si chiede una volta sola, in UC-MOL-04. |
| D3 | Il programma ora fa così (R18): se un cliente ha in botte olio classificato e olio in attesa, il cartello mostra tutte e due le categorie con i kg. Va bene? E le indicazioni facoltative, che seguono la categoria con più kg (R24), vanno stampate anche quando una parte è in attesa? | Titolare | La modifica ha risposto alla domanda precedente; le indicazioni valgono solo per extra vergine e vergine (R19). |
| D4 | Chi stampa e appende i cartelli? Li stampate a ogni classificazione o travaso? | Molitura, Ufficio | Il cartello è «Da aggiornare» a ogni cambio di ciò che stampa (R21). |
| D5 | Bastano 3 giorni di preavviso sulla scadenza della classificazione? | Amministrazione | Il preavviso è fisso (R13). |
| D6 | Sul cartello basta il numero del cliente? | Titolare | Oggi il nome non compare mai (R16). |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/quality_tanks.py` (`due_date`, `due_state` con `DUE_SOON_DAYS=3`, `feeding_tanks`, `lots_by_owner`, `_classify`, `owner_lots`, `_stage`, `_owner_view` (riga 214) con `category = sorted(present.items(), key=-kg)[0]` e `categories` per categoria, `_sign_owner` (riga 258) con `categories` (daab4d3), `_as_printed` (riga 272, commit 4ae21202: le `categories` di un proprietario contano solo se sono più di una), `tank_view` con `outdated = _as_printed(printed) != _as_printed(content)` (riga 307), `_categories` (riga 390: una riga «Categoria» con i kg per ciascuna quando sono più di una), `sign_content`, `tank_view`, `tank_views`, `visible`, `sign_pdf`, `print_sign`). Categorie da `services/sian/ledger.Simulation`; etichette in `apps/backend/oilmill/oil_categories.py`.
- Linee: `services/quality_cold.py` (`save_line`, `LINE_FIELDS`, `PLANT_FIELDS`, `line_warnings`); `ProcessingLine.for_batch` (`models.py:5311`); `MillingBatch.line` scritta da `services/queue._line` (commit 7a07237, dbfa16f; linea della prenotazione solo se attiva dal commit 402f2a1b) e da `queue.advance` (commit 13623d1c, ebef8fd7, b6798dd8; la UI chiede la linea dal commit eb99f2fb; vedi UC-QUA-02); il tablet le legge nella coda dal commit 43c5eedb (`useMillingLines` con `queue.manage`); linea `L1` seminata da `migrations/0089_g0_seed_line_cold_quality_limits.py`. `wet_pomace_kg_per_kg` non è letto da nessun servizio; `pomace.ESTIMATES` ha la sansa umida ma non è usata.
- Viste: `apps/backend/oilmill/views/quality.py` (`quality/tanks/` con `due_state` e `outdated`, `quality/tanks/{id}/`, `quality/tanks/{id}/sign/` POST, `processing-lines/` con `capability("quality.policy", read=QUEUE_OPERATORS)`: chi non è STAFF riceve solo `id`, `code`, `name`, commit d462fbad).
- UI: `apps/web-ui/src/features/quality/QualityTanksTab.jsx`, `LinesTab.jsx`.
- Test: `apps/backend/oilmill/tests/test_quality_tanks.py`; E2E `tests/e2e/quality.spec.js` (Q-16).
- Specifiche: `docs/specs/parere-ondata-g.md` §1.2 «Cartello del recipiente» e «Scadenzario della classificazione», §1.5 Q-16, Q-17; circolare ICQRF 0316321/2025.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R6 | `MillingBatch.line` non è mai assegnata (nessun servizio, vista o admin): con più linee attive le moliture non hanno linea, quindi niente «a freddo» né stima delle acque. **In parte risolta in 7a07237 e dbfa16f il 29/12/2026**: la molitura registra la linea della prenotazione, o quella indicata all'avvio o al completamento (R6). Resta che nessuna pagina la chiede: con più linee attive una molitura senza prenotazione è ancora senza linea ([UC-QUA-02](UC-QUA-02-estratto-a-freddo.md) X1). **In parte risolta in faffe590 il 29/12/2026**: la «Coda» la chiede all'ufficio all'avvio (R6); resta il tablet, che non la chiede ([UC-QUA-02](UC-QUA-02-estratto-a-freddo.md) X1). **In parte risolta in ebef8fd7 il 30/12/2026**: con «Avanza…» la prima partita avviata prende la linea della molitura che si completa (R6); il tablet resta senza scelta della linea ([UC-QUA-02](UC-QUA-02-estratto-a-freddo.md) X1). **Risolta in eb99f2fb il 30/12/2026**: anche il tablet sceglie la linea, con «Avanza…» da questo commit e con «Avvia molitura» dal commit 43c5eedb, già nel rilascio precedente (R1, R6). Senza linea resta solo la molitura avviata con «Non indicata»; la lettura a mano e l'unica linea attiva non scritta restano in [UC-QUA-02](UC-QUA-02-estratto-a-freddo.md) X1. | Far scegliere la linea all'avvio o al completamento della molitura; da decidere con D2. |
| X2 | R18 | Il cartello mostra per proprietario solo la categoria prevalente: l'olio in attesa o di altra categoria della stessa persona non compare, mentre l'art. 5-bis vuole la categoria del contenuto. **Risolta in daab4d3 il 29/12/2026**: R18. I cartelli stampati prima risultano «Da aggiornare» una volta, perché il contenuto registrato ha in più le categorie. Da confermare con D3. | Mostrare tutte le categorie con i kg (`categories` è già nella vista); da decidere con D3. |
| X3 | R5 | `ProcessingLine.wet_pomace_kg_per_kg` si salva e si mostra ma non è usato: la sansa si calcola solo con la percentuale SIAN. | Usarlo per una stima della sansa umida o togliere il campo dalla UI. |
| X4 | R13 | Il preavviso di 3 giorni è una costante, non un'impostazione. | Renderlo configurabile se D5 lo chiede. |
| X5 | R24 | Con le categorie per riga (daab4d3), «Indicazioni facoltative» resta una riga per proprietario calcolata sulla categoria prevalente (`_owner_view`, `mention = category in MENTION_CATEGORIES`, `services/quality_tanks.py:220`, ancora così a 57dd78b2: 4ae21202 cambia solo quando il cartello è da aggiornare): «Estratto a freddo» o «Campagna di raccolta …» si stampano anche accanto a «Olio in attesa di classificazione», mentre valgono solo per extra vergine e vergine (Reg. UE 2022/2104 art. 11). | Stampare le indicazioni solo accanto alle righe extra vergine e vergine, o non stamparle con olio in attesa; da decidere con D3. |

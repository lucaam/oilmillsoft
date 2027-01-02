---
id: UC-PRO-03
titolo: Preparare e stampare le etichette
area: Confezionamento, etichette e vendita
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 9
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-PRO-03 · Preparare e stampare le etichette

## In breve
Le bottiglie e le latte di olio confezionato escono con un'etichetta. Il gestionale compone l'etichetta dai dati dell'**articolo** (nome, formato, diciture scelte), dai **testi** di categoria e di origine scritti dal frantoio e dai dati del **lotto** (lotto, termine minimo di conservazione, campagna, «a freddo», biologico, DOP).

Le diciture facoltative si stampano solo se il lotto le giustifica: altrimenti la stampa è rifiutata. Ogni stampa resta congelata: la ristampa è identica alla prima.

## Chi lo fa e quando
- **Ufficio** (anche amministratori e titolare): prepara articoli, testi e modelli una volta, poi stampa le etichette a ogni confezionamento.
- **Amministrazione**: conferma i testi di categoria e di origine e imposta le regole delle etichette.
- Si lavora nella pagina «Prodotto finito», schede «Articoli», «Testi e modelli» e «Stampe».

## Prima di iniziare
- Il lotto esiste: confezionato per un cliente ([UC-PRO-01](UC-PRO-01-confezionamento.md)) o del frantoio ([UC-PRO-04](UC-PRO-04-magazzino-confezionato.md)).
- Il lotto ha il termine minimo di conservazione (TMC): si indica al confezionamento o, fino alla prima stampa, in «Nuova stampa» (R47).
- I dati del frantoio (ragione sociale, indirizzo dello stabilimento) sono compilati ([UC-ACC-04](../accesso/UC-ACC-04-dati-frantoio.md)).
- Il formato ha la sua «Etichetta ambientale» e, se è per la ristorazione, la «Chiusura antirabbocco» (pagina «Confezionamento», scheda «Formati», R50).

## Come si svolge
**Preparare (una volta)**
1. In «Testi e modelli» si scrive il testo di ogni categoria (extra vergine, vergine) e di ogni origine usata. Il programma non ne propone nessuno.
2. Un amministratore li rilegge e preme «Conferma»: diventano «Verificato».
3. Si crea un modello: misura dell'etichetta, «Foglio A4» o «Rotolo», per ogni campo il lato («Fronte» o «Retro») e il corpo del carattere.
4. In «Articoli» si crea un articolo per ogni prodotto: codice, nome, marchio, categoria, formato, conservazione, responsabile, diciture facoltative, dichiarazione nutrizionale, modello predefinito.

**Stampare**
1. In «Stampe» si sceglie «Nuova stampa», poi il lotto e l'articolo: il sistema propone il modello dell'articolo, che si può cambiare.
2. I «Dati del lotto …» mostrano la «TMC del lotto»: se manca, la si scrive e si preme «Salva i dati del lotto» (R47).
3. Si indicano le confezioni (vuoto: tutte quelle del formato nel lotto) e quelle «Di scorta».
4. Nel «Formato della TMC» si sceglie come scriverla: «entro il gg/mm/aaaa» o «entro fine mm/aaaa».
5. «Anteprima» mostra il fronte, il retro e gli avvisi. «Stampa», possibile solo dopo l'anteprima, congela l'etichetta e apre il PDF.
6. Dall'elenco delle stampe, «Ristampa» riproduce la stessa etichetta.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Lotto di un cliente, regola «Solo lotto, campagna e TMC» (iniziale) | Si stampa un'etichetta adesiva con solo il lotto, la campagna (se c'è) e la TMC. L'articolo non serve. |
| V2 | Lotto di un cliente, regola «Etichetta completa» | L'etichetta è come quella del frantoio; il responsabile può essere il cliente. |
| V3 | L'articolo dichiara l'acidità | Nei «Dati del lotto …» della stampa compaiono anche i «Valori massimi alla TMC», da compilare e salvare prima. |
| V4 | Modello già usato in una stampa | Modificarlo crea una nuova versione; la vecchia resta per le stampe fatte. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Un articolo ha sempre codice (fino a 32 tra lettere maiuscole, cifre, «-», «_», «.»), nome, categoria e formato. | Blocco |
| R2 | La categoria dell'articolo è extra vergine o vergine. Il lampante è rifiutato: «L'olio lampante non si confeziona per la vendita al dettaglio.» | Blocco |
| R3 | L'EAN è facoltativo; se c'è, ha 8, 12, 13 o 14 cifre con la cifra di controllo giusta. | Blocco |
| R4 | Il responsabile proposto è «Il frantoio». Le alternative sono «Il cliente» e «Confezionato dal frantoio per il cliente». | Calcolo |
| R5 | La dichiarazione nutrizionale non ha mai valori proposti: si scrivono i valori per 100 ml con la loro base, oppure si dichiara l'esenzione con il motivo, obbligatorio. | Blocco |
| R6 | Un articolo non si cancella: si disattiva. Un articolo non attivo non si stampa. | Blocco |
| R7 | Accanto all'articolo si vedono i suoi prezzi «prodotto finito» dei listini in vigore. | Calcolo |
| R8 | Il programma non contiene nessuna dicitura di legge: senza un testo attivo per la categoria del lotto e per la sua origine, l'etichetta completa non si stampa. | Blocco · decisa dall'integratore il 30/12/2026 |
| R9 | C'è un solo testo attivo per ogni categoria e per ogni origine. | Blocco |
| R10 | Un testo nuovo è «Da verificare». Solo un amministratore lo conferma. | Permesso |
| R11 | Cambiare un testo già confermato lo riporta a «Da verificare». | Automatico |
| R12 | Un testo «Da verificare» non ferma la stampa: compare l'avviso «Testi da verificare». | Avviso |
| R13 | Un modello misura da 10 a 200 mm di larghezza e da 10 a 287 mm di altezza, con un margine da 0 a 30 mm (proposti: foglio A4, 70 × 50 mm, margine 3 mm); su foglio A4 deve starci almeno un'etichetta. | Blocco |
| R14 | Nome, denominazione e quantità stanno sempre sul fronte. Il corpo di ogni campo va da 3 a 72 punti. | Blocco |
| R15 | Un modello già stampato non cambia: la modifica crea la versione successiva e gli articoli passano a quella. Nome e attivazione si cambiano senza nuova versione. | Automatico |
| R16 | Si stampa da un lotto non stornato. L'articolo deve avere un formato presente nel lotto e la stessa categoria del lotto. | Blocco |
| R17 | Un lotto «in attesa di classificazione» non ha l'etichetta completa: manca la categoria. La prende quando l'olio della sua botte viene classificato ([UC-PRO-01](UC-PRO-01-confezionamento.md) R21). | Blocco · cambiata il 29/12/2026 |
| R18 | Senza TMC del lotto, condizioni di conservazione o responsabile, la stampa è rifiutata con «Mancano dati obbligatori dell'etichetta: …». | Blocco |
| R19 | Con responsabile «Il frantoio» si stampa «Confezionato da» con la ragione sociale e l'indirizzo dello stabilimento. Senza quell'indirizzo si usa la sede legale, con un avviso. | Calcolo |
| R20 | Un lotto del frantoio non ha un cliente: un articolo con responsabile «Il cliente» o «per il cliente» non si stampa su quel lotto. | Blocco |
| R21 | Su un lotto di un cliente, il responsabile «cliente» dà l'avviso «Il responsabile dell'etichetta è il cliente: da verificare con l'ICQRF». | Avviso |
| R22 | La TMC si stampa «Da consumarsi preferibilmente entro il gg/mm/aaaa», oppure «… entro fine mm/aaaa», a scelta in ogni stampa. | Calcolo |
| R23 | Se il lotto ha la campagna di raccolta, prima della TMC si stampa «Campagna di raccolta 2026/2027». | Calcolo |
| R24 | La campagna di raccolta del lotto è quella scritta al confezionamento: il sistema controlla solo che siano due anni consecutivi, non che l'olio venga tutto da quella raccolta. | Calcolo |
| R25 | «Estratto a freddo» si stampa solo se il lotto ha la qualifica «a freddo», «Prima spremitura a freddo» se ha quella. Altrimenti: «Il lotto non ha la qualifica «a freddo».» | Blocco |
| R26 | La campagna come dicitura («Raccolta 2026/2027») si stampa solo se il lotto ha la campagna di raccolta. | Blocco |
| R27 | «Biologico» si stampa solo se il lotto è biologico, cioè se tutto l'olio della botte lo era. | Blocco |
| R28 | Il biologico richiede il codice dell'organismo di controllo e il logo UE caricato (immagine PNG o JPEG). Il logo si stampa alto 9 mm con il codice e il luogo di coltivazione preso dall'origine («Agricoltura Italia», «Agricoltura UE», …). | Blocco · decisa dall'integratore il 30/12/2026 |
| R29 | La denominazione DOP/IGP si stampa solo se la certificazione dell'olio è registrata dopo l'ultimo carico della botte e prima del confezionamento. Un olio «atto a divenire» è rifiutato. | Blocco |
| R30 | L'acidità si dichiara solo se c'è un'analisi del lotto, o della sua botte prima del confezionamento, con acidità, perossidi, cere, K232 e K270. | Blocco |
| R31 | Con l'acidità si stampano i valori massimi previsti alla TMC di tutti e cinque i parametri, scritti per il lotto. Ne manca uno: la stampa è rifiutata. | Blocco · decisa dall'integratore il 30/12/2026 |
| R32 | Un valore massimo alla TMC non può essere più basso del valore dell'analisi. | Blocco |
| R33 | I termini organolettici si stampano solo con un'analisi con il panel del lotto o della botte. Danno sempre l'avviso «l'allegato II non è verificato». | Blocco |
| R34 | L'origine sta sul fronte, con un corpo di almeno 6,22 punti (lettere minuscole alte 1,2 mm). Più piccola è ammessa solo se grande almeno quanto la denominazione sul fronte. | Blocco |
| R35 | Le altre diciture obbligatorie sotto i 6,22 punti danno solo un avviso. | Avviso |
| R36 | Le cifre della quantità più basse della soglia impostata danno un avviso. All'inizio la soglia è vuota: nessun controllo. | Avviso · configurabile |
| R37 | Solo avvisi: dichiarazione nutrizionale assente o esenzione dichiarata, etichetta ambientale del formato assente, formato per la ristorazione senza chiusura antirabbocco, testo che non entra nell'etichetta. | Avviso |
| R38 | Una TMC oltre 24 mesi dal confezionamento dà l'avviso «TMC a N mesi, oltre i 24 delle regole»; non blocca mai. | Avviso · configurabile |
| R39 | Lotto di un cliente: con «Solo lotto, campagna e TMC» si stampa solo il lotto, la campagna e la TMC, sul fronte; con «Etichetta completa» valgono le regole del frantoio. Anche l'etichetta di solo lotto richiede la TMC. | Calcolo · configurabile |
| R40 | Etichette da stampare = confezioni (iniziale: tutte quelle del formato nel lotto) + scorta (iniziale 0); al massimo 5000 per stampa. | Calcolo |
| R41 | Nel PDF il fronte e il retro sono due etichette separate, una dopo l'altra. | Calcolo |
| R42 | La stampa congela l'etichetta: la ristampa è identica anche se nel frattempo sono cambiati articolo, testi, modello o dati del lotto. | Automatico |
| R43 | La ristampa funziona anche se il lotto nel frattempo è stato stornato. | Automatico |
| R44 | Stampare le etichette di un lotto confezionato senza etichetta (L1, TL1) non registra l'etichettatura: va registrata a parte. | Automatico |
| R45 | La TMC proposta è il giorno del confezionamento più 18 mesi, solo nel confezionamento dell'olio del frantoio. Nel confezionamento per un cliente il campo è vuoto e facoltativo. | Calcolo · configurabile · decisa dall'integratore il 30/12/2026 |
| R46 | La TMC deve venire dopo il giorno del confezionamento: né prima, né lo stesso giorno. | Blocco |
| R47 | Dopo il confezionamento la TMC di un lotto si aggiunge o si cambia in «Nuova stampa»: scelto il lotto, i «Dati del lotto …» hanno la «TMC del lotto» («Si cambia fino alla prima stampa del lotto.») e «Salva i dati del lotto» la registra. Dopo la prima stampa il campo è in sola lettura, con «Stampata con le prime etichette del lotto: non cambia più.», e la TMC non si salva più. Se il lotto viene stampato mentre il campo è aperto, il salvataggio è rifiutato sotto il campo: «Il lotto … ha già etichette stampate: la TMC non cambia più.» Vale R46. Una TMC registrata non si cancella. | Blocco · cambiata il 30/12/2026 |
| R48 | Articoli, testi, modelli e stampe: ufficio e amministratori. Le regole delle etichette le cambiano solo gli amministratori. | Permesso |
| R49 | In «Nuova stampa», scelto l'articolo, il sistema propone il suo modello predefinito, se è ancora attivo. Un modello scelto a mano resta anche se poi si cambia articolo. | Calcolo · cambiata il 29/12/2026 |
| R50 | Nella scheda «Formati» un amministratore indica l'«Etichetta ambientale» (fino a 20 componenti, ognuno con «Componente» e «Codice del materiale» obbligatori e «Raccolta» facoltativa: si stampano in etichetta) e, per un formato per la ristorazione, la «Chiusura antirabbocco». Si cambiano anche su un formato già usato. Un componente senza nome o codice non si salva: «Ogni componente ha il nome e il codice del materiale.» Senza questi dati restano gli avvisi di R37. | Blocco · cambiata il 29/12/2026 |
| R51 | «Stampa» si usa solo dopo l'«Anteprima», anche premendo Invio in un campo. Cambiando lotto, articolo, modello, confezioni, scorta, forma della TMC o i valori massimi alla TMC, l'anteprima va rifatta. | Blocco |
| R52 | Nell'elenco dei formati, un formato per la ristorazione senza chiusura antirabbocco è segnato «Senza antirabbocco». | Avviso |
| R53 | Il logo biologico dell'articolo non supera i 4096 pixel per lato. Un'immagine più grande non si carica: «L'immagine è troppo grande: al massimo 4096 pixel per lato.» L'articolo resta senza logo. | Blocco |

## Esempio
**TMC** (regola iniziale 18 mesi): confezionato il 20/11/2026 → proposta 20/05/2028. Con la campagna 2026/2027 l'etichetta riporta «Campagna di raccolta 2026/2027» e «Da consumarsi preferibilmente entro il 20/05/2028», oppure «… entro fine 05/2028». Confezionato il 31/08/2026 → 29/02/2028 (il mese non ha il 31). Una TMC al 20/05/2029 (30 mesi) dà l'avviso.

**Acidità**: analisi del lotto con acidità 0,25 %, perossidi 8,0, cere 120, K232 1,90, K270 0,15. Massimi scritti per il lotto: 0,40 · 14,0 · 150 · 2,30 · 0,20. Si stampa: «Valori massimi previsti alla data del termine minimo di conservazione: acidità 0,40 %; numero di perossidi 14,0 meq O2/kg; cere 150 mg/kg; K232 2,30; K270 0,20». Un massimo di acidità di 0,20 è rifiutato (sotto 0,25).

**Quantità**: 120 bottiglie + 6 di scorta = 126 etichette. Modello 70 × 37 mm su A4 con margine 5 mm: 2 colonne × 7 righe = 14 riquadri per foglio. Con fronte e retro servono 252 riquadri, cioè 18 fogli.

## Che cosa resta registrato
- Ogni stampa: lotto, formato, articolo, versione del modello, confezioni, scorta, avvisi, chi l'ha fatta e quante volte è stato prodotto il PDF.
- Il contenuto esatto dell'etichetta stampata.
- Nel «Registro attività»: articoli, testi (con la conferma), modelli, valori massimi alla TMC e stampe, senza nomi di clienti.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «TMC proposta» (Regole amministrative › Etichette) | 18 mesi | TMC proposta per i lotti del frantoio (R45) |
| «Avviso oltre» (Regole amministrative › Etichette) | 24 mesi | Oltre, avviso sulla TMC (R38); non può essere inferiore alla TMC proposta |
| «Lotti conto terzi» (Regole amministrative › Etichette) | «Solo lotto, campagna e TMC» | Etichetta dei lotti dei clienti (R39) |
| «Altezza minima delle cifre della quantità» (Regole amministrative › Etichette) | vuota | Avviso sulle cifre della quantità (R36) |

## Casi d'uso collegati
- [UC-PRO-01 · Confezionare l'olio su richiesta del cliente](UC-PRO-01-confezionamento.md): crea il lotto con TMC e campagna.
- [UC-PRO-04 · Gestire il magazzino del confezionato](UC-PRO-04-magazzino-confezionato.md): i lotti del frantoio.
- [UC-QUA-01 · Campioni, analisi e classificazione dell'olio](../qualita/UC-QUA-01-analisi-classificazione.md): le analisi per acidità e panel.
- [UC-QUA-02 · Dichiarare l'olio «estratto a freddo»](../qualita/UC-QUA-02-estratto-a-freddo.md): la qualifica che il lotto eredita dalla botte.
- [UC-ACC-04 · Impostare i dati del frantoio](../accesso/UC-ACC-04-dati-frantoio.md): il responsabile in etichetta.
- [UC-PAG-01 · Gestire il listino](../pagamenti/UC-PAG-01-listino.md): i prezzi degli articoli.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | 18 mesi dal confezionamento sono la TMC giusta per il vostro olio? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 26 del piano di ripresa): il titolare può cambiarla. È una prassi, non un obbligo di legge (R45). |
| D2 | Il programma ora fa così (R47): la TMC di un lotto si aggiunge o si cambia in «Nuova stampa», fino alla prima stampa. Va bene? Volete anche che sia proposta e obbligatoria quando confezionate per un cliente? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 54 del piano di ripresa): il titolare può cambiarla. Nel confezionamento per un cliente oggi si può lasciare vuota (R45), e senza TMC il lotto non ha un'etichetta. Prima nessuna pagina permetteva di aggiungerla dopo. |
| D3 | Un testo «Da verificare» deve bloccare la stampa, o basta l'avviso? | Titolare | Oggi basta l'avviso (R12). |
| D4 | Chi scrive i testi di categoria e di origine, e chi li conferma? | Titolare | Il programma non ne propone nessuno (R8). |
| D5 | Volete che il sistema proponga la campagna di raccolta dalla botte e vi fermi se la botte ha olio di più campagne? | Titolare, Ufficio | Oggi vale quella scritta a mano (R24) e l'etichetta la dichiara (R23, R26). |
| D6 | Sull'olio dei clienti che etichetta mettete: solo lotto e TMC o completa? Chi ne risponde? | Titolare | Decide la regola «Lotti conto terzi» (R39). |
| D7 | Dichiarate l'acidità? Con quali valori massimi alla TMC? | Titolare | Senza i cinque massimi la stampa è rifiutata (R31). |
| D8 | Confezionate olio biologico o DOP? Avete il logo UE, l'organismo di controllo, i collarini? | Titolare | Senza questi dati le diciture sono rifiutate (R28, R29). È un dato del frantoio (piano di ripresa §8.2, n. 12). |
| D9 | Usate fogli A4 o rotoli? Fronte e retro sono due etichette separate o una sola etichetta piegata? | Ufficio | Oggi il PDF li stampa come due etichette separate (R41). |
| D10 | Quando stampate le etichette di un lotto L1, volete che il sistema registri anche l'etichettatura? | Ufficio, Amministrazione | Oggi sono due operazioni distinte (R44). |
| D11 | La ristampa di un lotto stornato va impedita? | Amministrazione | Oggi è possibile (R43). |
| D12 | Il programma ora fa così (R50): nella scheda «Formati» si indicano i componenti dell'etichetta ambientale e la chiusura antirabbocco dei formati per la ristorazione. Va bene? Le vostre confezioni li hanno? | Ufficio, Titolare | Prima questi dati non si potevano indicare e gli avvisi restavano sempre accesi. |
| D13 | Il programma ora fa così (R49): la stampa propone il modello dell'articolo. Va bene? | Ufficio | Prima il modello si sceglieva sempre a mano. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/labels.py` (`save_article`, `save_text`, `save_template`, `compose`, `_claims`, `acidity_lines`, `_organic_block`, `_fbo_lines`, `label_mode`, `create_print`, `print_pdf`, `render_pdf`, `attach_organic_logo` (`LOGO_EXTENSIONS` PNG e JPEG, poi `images.check_size` con `MAX_SIDE` 4096: 400 `image_too_large {field, max_side}` prima dell'archivio, 9a74fd41), `update_lot_data` con `best_before` tramite `_lot_best_before` (409 `lot_has_prints {run_id, lot_code}`, 400 `invalid_best_before`, `tmc_before_bottling`; dc2a6c2); `labels/lots/{id}/label-data/` risponde anche `best_before_editable` (`views/labels.py:181`, f677ac07), `legibility`). TMC: `services/bottling.py` (`_best_before`, `tmc_proposal`, `tmc_warnings`, `add_months`).
- Viste: `apps/backend/oilmill/views/labels.py` (`labels/articles/`, `labels/category-texts/`, `labels/origin-texts/`, `labels/templates/`, `labels/preview/`, `labels/prints/`, `labels/prints/{id}/pdf/`, `labels/lots/{id}/label-data/`, `labels/tmc-proposal/`, `admin-policy/labels/`). Validazione della sezione in `services/policy_sections.py` (`tmc_warning_months` ≥ `tmc_default_months`).
- Codici di errore: `code_taken` (409, articolo o modello con un codice già usato, da 6e8c1216), `label_text_exists` (409, un secondo testo attivo per lo stesso codice, da 40d71018), `invalid_logo`, `image_too_large` (R53), `label_data_missing {fields}`, `article_format_mismatch`, `article_category_mismatch`, `article_inactive`, `category_not_packageable`, `cold_claim_not_supported`, `vintage_claim_not_supported`, `organic_claim_not_supported`, `dop_claim_not_certified`, `acidity_claim_incomplete`, `tmc_max_below_analysis`, `organoleptic_claim_not_supported`, `origin_not_front`, `origin_text_too_small`, `threshold_missing`, `template_superseded`, `tmc_before_bottling`; avvisi `label_text_unverified`, `text_below_1169_minimum`, `quantity_digits_below_minimum`, `fbo_plant_address_missing`, `fbo_is_customer`, `tmc_long`, `label_overflow`, `nutrition_missing`, `environmental_label_missing`, `catering_closure_missing`.
- Leggibilità: soglia `LABEL_ORIGIN_MIN_X_HEIGHT_MM` 1,20 mm (migrazione `0112`), x-height di DejaVu Sans 0,5469 em → 6,22 pt (`test_e02_the_least_body_comes_from_the_font_x_height`). Corpi iniziali in `FIELDS` (origine 8,0 pt). `MAX_LABELS = 5000`; `ORGANIC_LOGO_HEIGHT_MM = 9.0`; `ORGANIC_PLACES` senza le origini 11 e 14.
- DOP: `dop_certified` → `services/sian/certifications.run_certification`; origine 12 o 13 fissata al confezionamento (`bottling.lot_origin`).
- UI: `apps/web-ui/src/pages/ProductsPage.jsx`, `features/labels/` (`ArticlesTab`, `TextsTab`, `PrintsTab` con `LotLabelDataPanel`, `LabelsPolicyPanel`). Il PrintFlyout (`PrintsTab.jsx`) carica i lotti da `/bottling/lots/?open=1`; in modalità `lot_only` non manda `format_id` (formato della prima riga del lotto); propone `article.template` se è tra i modelli attivi (`proposedTemplate`, `PrintsTab.jsx:183`, af5068cb); la stampa richiede l'anteprima, che ogni modifica azzera (d70957fb). `LotLabelDataPanel` (`PrintsTab.jsx:57`, b4f0c67e, 7f2092da) per ogni articolo: `best_before` («TMC del lotto»), più i massimi alla TMC se l'articolo dichiara l'acidità; da 761acfa0 legge `best_before_editable` (riga 77): con `false` il campo è `readOnly` con `labels.prints.best_before_locked` e `best_before` non si invia; il 409 `lot_has_prints` di una stampa nel frattempo resta sotto il campo (riga 95); un campo svuotato non si invia. Il formato di stampa si chiama «Formato della TMC» (`labels.prints.best_before_style`); dal commit 6d615de7 la sua tendina (`label-print-style`, `PrintsTab.jsx:291-298`) sta da sola, fuori dalla griglia di confezioni e scorte, così «entro il gg/mm/aaaa» non si taglia (test `labelData.test.jsx`). Campi `anti_refill_closure` ed `environmental_label` in `features/bottling/FormatsTab.jsx` (4b597d62; `bottling._environmental_label`, 120 caratteri per testo). Il RunFlyout del confezionamento per i clienti (`features/bottling/RunFlyout.jsx`) non usa `labels/tmc-proposal/`.
- Permessi: `labels.write`, `labels.print` (STAFF), `labels.policy` (ADMINS); `verified` solo ADMINS (`fields_require`).
- Test: `apps/backend/oilmill/tests/test_labels.py` (con `label_helpers.bomb_png` per R53); E2E `tests/e2e/products.spec.js` (WH-E-1, 2, 4, 5).
- Specifiche: `docs/specs/parere-ondata-h.md` §4 (E-01…E-11), `docs/specs/revisione-dominio-ondata-h.md` (A-2…A-5, M-7, B-9). Scelta provvisoria 26 in `docs/piano-ripresa.md` §4. Domande esterne (ICQRF, consulente etichettatura) in `parere-ondata-h.md` §4.6; punti aperti in `piano-ripresa.md` §6 «Ondata H, etichette e SIAN».

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R45, R47 | Il confezionamento per un cliente non propone la TMC e la accetta vuota; nessuna funzione la aggiunge dopo. Senza TMC `compose` rifiuta anche l'etichetta `lot_only`: l'unica via è stornare il TL (possibile solo senza DDT) e rifarlo. **In parte risolta in dc2a6c2 il 29/12/2026**: `labels/lots/{id}/label-data/` accetta `best_before` finché il lotto non ha stampe (R47). Resta che nessuna pagina lo invia (`TmcMaximaPanel` in `PrintsTab.jsx` manda solo i valori massimi; la UI ha solo il testo di `lot_has_prints`, 26b8a2b7) e che il RunFlyout non propone la TMC (R45). Da decidere con D2. **In parte risolta in b4f0c67e il 29/12/2026** (con 7f2092da e f677ac07): i «Dati del lotto …» di «Nuova stampa» inviano la TMC (R47). Resta che il RunFlyout non propone la TMC (R45, D2), e che la pagina non legge `best_before_editable`: dopo la prima stampa il campo resta modificabile e il rifiuto arriva solo al salvataggio. **In parte risolta in 761acfa0 il 30/12/2026**: la pagina legge `best_before_editable` e dopo la prima stampa il campo è in sola lettura (R47). Resta che il RunFlyout non propone la TMC (R45, D2; `RunFlyout.jsx` non chiama `labels/tmc-proposal/`). | Proporre la TMC nel RunFlyout e/o permettere di aggiungerla finché il lotto non ha stampe; da decidere con D2. |
| X2 | R24 | `_harvest` accetta qualunque coppia di anni consecutivi. `quality_tanks._owner_view` calcola già la campagna della botte (solo se tutti i lotti sono di una campagna), ma il confezionamento non la usa né la confronta: la dicitura «a 100 %» (L. 9/2013 art. 7 c. 3) si basa solo sul dato scritto. | Proporre la campagna dalla botte e chiedere conferma se diversa; da decidere con D5. |
| X3 | R43 | `print_pdf` rende lo snapshot senza guardare `reversed_at`: un lotto stornato si ristampa. | Rifiutare (409 `lot_reversed`) o avvisare alla ristampa; D11. |
| X4 | R44 | La stampa di un lotto TL1/L1 non registra il TL2/L2 (`record_labelling`): l'utente può credere di aver etichettato. | Proporre l'etichettatura dopo la stampa di un lotto non etichettato; D10. |
| X5 | R40 | Con `lot_only` il PrintFlyout non sceglie il formato: un lotto con più formati prende confezioni e formato dalla prima riga. | Mostrare il formato o sommare le confezioni di tutte le righe. |
| X6 | R49 | `labels._print_inputs` usa `article.template_id` se manca `template_id`, ma `PrintsTab.jsx` parte da `template_id: ''` (`hasNoInitialSelection`) e lo richiede per abilitare la stampa: il «modello predefinito» dell'articolo non serve a nulla. **Risolta in af5068cb il 29/12/2026**: R49, da confermare con D13. | Preselezionare il modello dell'articolo scelto. |
| X7 | R50 | `PackagingFormat.anti_refill_closure` ed `environmental_label` sono accettati da `bottling._format_values`, ma nessun componente della UI li invia (`FormatsTab.jsx` non ha i campi): `environmental_label_missing` esce a ogni stampa e `catering_closure_missing` a ogni stampa di un formato `for_catering`. **Risolta in 4b597d62 il 29/12/2026**: R50, R52; da confermare con D12. | Aggiungere i due campi alla scheda dei formati; da decidere con D12. |

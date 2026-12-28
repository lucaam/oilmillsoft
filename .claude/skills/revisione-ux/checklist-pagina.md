# Checklist UX e accessibilità per pagina

Una pagina della web-ui di OilMillSoft si valuta su tre viewport: desktop 1440×900, tablet 1280×800 touch, telefono 412×915. Le catture vengono da `cattura-pagine`. Ogni punto ha un riferimento:
- **N1-N10**: euristiche di Nielsen (nngroup.com/articles/ten-usability-heuristics);
- **WCAG x.y.z**: criteri WCAG 2.2 AA (w3.org/TR/WCAG22);
- **UI-n**: catalogo dello slop UI della ricerca (impeccable, modalità "Operate", e antislop-ui), adattato a un gestionale.

**Pagine non ancora migrate.** I componenti di `src/ui/` (`ErrorAlert`, `notify`, `DecimalInput`, `ReasonModal`) esistono solo nei checkout con la migrazione a Mantine. Su una pagina ancora in Elastic UI, oppure in un checkout senza `src/ui/`, B3, B4, C3 e C5 si valutano sul **comportamento**: errore visibile e azionabile, successo non fisso, quantità come stringhe it-IT, motivo con l'aiuto sulla privacy. Il componente usato non è un rilievo: è lavoro della migrazione. Annotalo come "da migrare", senza severità.

Le decisioni del titolare **non sono rilievi**:
- la palette (beige `#f8edd8`, pesca `#e0b873`, terracotta `#a95a18` primario, verde oliva `#9e9c5c` secondario, marrone `#362518` testo), configurabile dagli amministratori;
- il motivo delle foglie d'olivo, usato con misura (login, stati vuoti, TV);
- la mappa della navigazione per sezioni (Lavorazione, Clienti e vendite, Cantina e produzione, Amministrazione, Sistema).

Si segnala invece un uso che le contraddice: il motivo decorativo nelle pagine di lavoro, un colore scritto in un componente invece che dal tema.

## A. Gerarchia e struttura
- [ ] **A1** La pagina ha un titolo e al massimo **una riga** di descrizione. Gli spiegoni stanno nell'aiuto contestuale ("i", popover) o nel manuale. Niente citazioni di legge, pagine della guida SIAN o nomi di formati interni. (N8, regola della sessione UI)
- [ ] **A2** C'è **una sola azione primaria** visibile per vista (bottone pieno). Le altre sono secondarie o in un menu. La stessa azione ha la stessa etichetta in tutto il flusso (bottone "Registra", toast "Pesata registrata"). (N4, UI-11)
- [ ] **A3** Prima si vede ciò su cui l'operatore agisce (la coda, la pesata, la partita), non un guscio da dashboard con numeri decorativi. Le statistiche sono reali, con unità e periodo. (UI-1, UI-2)
- [ ] **A4** Nessuna "card soup": un pannello per sezione, niente pannelli annidati, niente griglie di card per contenuti che sono una tabella o una lista di definizioni. (UI-3)
- [ ] **A5** Spaziatura con gruppi stretti e separazioni ampie, più spazio sopra un titolo che sotto. Niente distanziatori messi a caso. (UI-12)
- [ ] **A6** Le schede, se ci sono, stanno nell'URL (`?tab=`): ricaricare la pagina riapre la stessa scheda.
- [ ] **A7** Nessuna decorazione da template: eyebrow maiuscoli sopra i titoli, "→" sui bottoni, emoji, strisce colorate sul lato, punti pulsanti, sfumature, ombre proprie. (UI-9)

## B. Stati
- [ ] **B1** **Caricamento**: skeleton nell'area che carica, con la forma dei dati veri. Niente spinner a tutta pagina; la tabella usa il suo stato di caricamento. Se l'attesa conta, il testo nomina l'operazione ("Lettura bilancia..."). (N1, UI-5)
- [ ] **B2** **Vuoto**: il messaggio distingue primo uso, nessun risultato con i filtri, permessi mancanti. Indica l'azione successiva. Il motivo delle foglie è ammesso qui. (UI-6)
- [ ] **B3** **Errore**: un errore API si vede con il componente condiviso (`ErrorAlert` di `src/ui/`). Dice cosa è fallito e come rimediare, senza codici come testo principale, e non sembra mai "nessun dato". (N9, WCAG 3.3.1, 3.3.3)
- [ ] **B4** **Successo**: toast (`notify`), non callout fisso. Il toast nomina la cosa fatta. (N1, WCAG 4.1.3: messaggio di stato senza spostare il focus)
- [ ] **B5** **Offline** e conflitti: l'indicatore di connessione è visibile e un invio in coda si distingue da un invio riuscito.
- [ ] **B6** **Permessi**: un'azione che il ruolo non può fare non compare o è disabilitata con il motivo, coerente con `src/capabilities.js`. Mai un bottone che porta a un 403. (N5)
- [ ] **B7** Nessun "controllo placebo": ogni bottone, filtro e ordinamento fa davvero quello che promette. Verificalo con un'azione nella cattura o con un E2E. (UI-7)

## C. Form e azioni
- [ ] **C1** Ogni campo ha un'etichetta sempre visibile, non solo un placeholder. L'aiuto spiega formato e unità ("kg, al massimo 3 decimali") e non ripete l'etichetta. (N6, WCAG 3.3.2)
- [ ] **C2** Errori di validazione sul campo, con il rimedio. Il primo campo in errore riceve il focus dopo il submit. (WCAG 3.3.1, 3.3.3)
- [ ] **C3** Quantità e importi in formato it-IT ("1.234,567 kg", "€ 12,50"), con l'unità nell'etichetta o nel valore. I campi di kg, litri, euro e percentuali usano `DecimalInput`. (N2)
- [ ] **C4** Le azioni distruttive confermano con oggetto e conseguenza ("Annullare la pesata 12? Non si potrà ripristinare."), focus su "Annulla". Le azioni reversibili preferiscono l'undo alla conferma. Mai "Sei sicuro?", mai "Sì/No/OK". (N3, N5)
- [ ] **C5** Un motivo obbligatorio usa `ReasonModal`, con l'aiuto "Non inserire dati personali". (Privacy, CLAUDE.md)
- [ ] **C6** Il submit è disabilitato durante l'invio: niente doppio invio. (N5)
- [ ] **C7** I dati già inseriti nello stesso processo sono precompilati o selezionabili. (WCAG 3.3.7)

## D. Tabelle e liste
- [ ] **D1** La prima colonna è un identificativo leggibile (numero di ticket, cliente), non un id tecnico. Le colonne sono del dominio e ordinate per importanza. (NN-T)
- [ ] **D2** Numeri allineati a destra, con cifre tabulari e unità nell'intestazione.
- [ ] **D3** Ricerca a testo libero, chip e filtri come controlli separati (la nuova DataTable: `{ text, chips, filters }`), con lo stato attivo visibile e un modo per azzerarli.
- [ ] **D4** L'azione principale di riga è visibile; il menu "⋯" solo per le secondarie.
- [ ] **D5** Il polling non riporta a pagina 1 e non perde la selezione.

## E. Tastiera e focus
- [ ] **E1** Tutto si usa da tastiera, nell'ordine visivo. Nessuna trappola: Esc chiude flyout e modali, e il focus torna all'elemento che li ha aperti. (WCAG 2.1.1, 2.1.2, 2.4.3)
- [ ] **E2** Il focus è sempre visibile. (WCAG 2.4.7)
- [ ] **E3** Header e barre sticky non coprono del tutto l'elemento a fuoco. (WCAG 2.4.11)
- [ ] **E4** Bottoni solo icona con un nome accessibile che dice l'azione ("Elimina pesata"). (WCAG 4.1.2)
- [ ] **E5** Sul tablet nessun `autoFocus` che apre la tastiera da solo.

## F. Contrasto e colore
- [ ] **F1** Testo con contrasto ≥ 4,5:1, testo grande ≥ 3:1, anche sul beige `#f8edd8` e sui bottoni terracotta. (WCAG 1.4.3)
- [ ] **F2** Bordi dei campi, icone di stato e focus con contrasto ≥ 3:1. (WCAG 1.4.11)
- [ ] **F3** Lo stato non è affidato solo al colore: c'è sempre il testo (badge con etichetta). (WCAG 1.4.1)

Per misurare il contrasto non bastano gli occhi. Calcolalo dai due colori con la formula della luminanza relativa di WCAG, prendendoli dal tema o dal DOM.

## G. Touch e telefono
- [ ] **G1** Bersagli di almeno **48 px** per i ruoli tablet e forklift (requisito del progetto, oltre i 24 px di WCAG 2.5.8). Vengono dalla variante touch del tema, mai da override per componente.
- [ ] **G2** Ogni drag ha un'alternativa a un solo tocco. (WCAG 2.5.7)
- [ ] **G3** Sul telefono le liste sono compatte: riga di 2-3 campi, dettaglio al tocco. Un'altezza oltre 3 schermate per una decina di righe è un rilievo (a `3d385a0` 13 pesate erano alte circa 5.000 px).
- [ ] **G4** Nessuno scroll orizzontale a 412 px, salvo una tabella con lo scroll dichiarato. Flyout e modali a tutto schermo. (WCAG 1.4.10)

## H. Testi
- [ ] **H1** Termini del glossario (`CLAUDE.md`): pesata, partita, molitura, campagna. Un termine per concetto, in `it` ed `en`. (N2, N4)
- [ ] **H2** Sentence case ("Nuova pesata"), imperativo nelle istruzioni, niente esclamativi né marketing ("facilmente", "in pochi clic").
- [ ] **H3** Niente "undefined", "NaN", "null", né codici HTTP a vista.
- [ ] **H4** Plurali con i18next (`count`), niente stringhe concatenate.
- [ ] **H5** Nessun dato personale nelle viste pubbliche (TV, portale, prenotazioni): né nome completo, né CF, né telefono. (CLAUDE.md, privacy)

## Severità
- **ALTO**: blocca un compito o esclude un utente. Esempi: azione non raggiungibile da tastiera o su tablet, errore che sembra "nessun dato", dato personale in una vista pubblica, contrasto del testo sotto 3:1, controllo placebo.
- **MEDIO**: rallenta o confonde. Esempi: due azioni primarie, stato vuoto generico, bersagli sotto i 48 px sul tablet, lista del telefono molto alta, copy prolissa.
- **BASSO**: cura. Esempi: spaziatura, decorazione, sentence case.

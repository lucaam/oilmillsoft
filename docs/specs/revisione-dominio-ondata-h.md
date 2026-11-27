# Revisione di dominio dell'ondata H, dopo l'implementazione

Revisione di `esperto-frantoio` del 26/11/2026. Copre il codice integrato su `fase-3/wave-h-int` a `7f8116a` (H0, WH-P, WH-B, WH-E, WH-R; WH-C escluso) rispetto al parere [parere-ondata-h.md](parere-ondata-h.md). Tre punti correggono il parere stesso: §4.2 punto 4 ed E-04 (A-5), §5.4 (M-5), §5.2 punto 9 (lo sfuso al consumatore) e P-13 (B-6).

Le correzioni sono nel giro `fase-3/h-fix-dom` (migrazioni `0131`-`0133`); B-5 e B-8 nel giro `fase-3/h-fix-be`.

## Fonti consultate il 26/11/2026

- Guida SIAN v6 (S-AGE-ABAA-C3-11001), pp. 53-57, 61-73, 81-83, 104-106: https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a
- DM MASAF 18/9/2024, artt. 1 e 3 e allegato 1 (copia stampata da gazzettaufficiale.it): https://saappianmonitorprod001.blob.core.windows.net/documentiprod/Decreti/5748.pdf
- Reg. (UE) 2022/2104, artt. 4-11: https://eur-lex.europa.eu/legal-content/IT/TXT/HTML/?uri=CELEX:32022R2104
- Reg. (UE) 2018/848, artt. 32-33: https://eur-lex.europa.eu/legal-content/IT/TXT/HTML/?uri=CELEX:32018R0848
- L. 690/1978, art. 6: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1978-10-25;690~art6

## BLOCCANTE

**B-1. Le S1/S2/S3 di un lotto del frantoio, in litri, non si possono confermare.**
- **Dove**:
  - `services/sian/sources.py` (`mill_lot_ddt_spec`) crea litri, lotto e nessuna botte;
  - il seme della `0111` dà a S1-S3 i kg e la botte obbligatoria;
  - `checks.py` (`unit_consistency`, fisso e bloccante, e `tank_code`) le rifiuta sempre.
- **Effetto**: la registrazione resta in bozza oltre i 6 giorni e diventa un'omessa registrazione (guida §7.1 p. 53).
- **Fonte**: la guida, a p. 72, non distingue sfuso e confezionato per S1-S3; a p. 61 vuole kg o litri "a seconda se … sfuso oppure … confezionato".
- **Correzione**:
  - un valore di unità "kg con botte oppure litri con lotto";
  - nuovo seme di S1-S5, S7, S8, S10, C0-C3, C5 e C7 con le descrizioni di p. 72;
  - i controlli accettano le due forme;
  - un test che conferma la riga.

## ALTO

**A-1. Lo svuotamento (X) carica la botte senza la provenienza del lotto.**
- **Dove**: `services/finished_goods.py`, `services/stock.py` (`KIND_EMPTYING_LOAD` non è tra `ORIGIN_KINDS` e `KEYED_KINDS`).
- **Effetto**: l'olio convenzionale svuotato in una botte biologica o DOP lascia la botte con quella qualifica, senza avviso di miscela né O1/N.
- **Fonte**: guida p. 71 (X "carico di olio sfuso (in kg) nel silos di destinazione") e p. 70 (O1).
- **Correzione**: il carico X porta `origin_keys` (biologico, certificazione, denominazione) e passa dal rilevamento delle miscele. La perdita del "a freddo" resta com'è, perché è prudente.

**A-2. La C9 non si può registrare.**
- **Dove**: `services/labels.py` (`dop_certified` cerca una C9 sulla botte); `services/sian/__init__.py` (`MANUAL_CODES` senza C9); `sources.py` (`run_provenance` dà 13 a ogni lotto DOP).
- **Effetto**: il DOP in etichetta è impossibile e l'olio certificato resta "atto a divenire".
- **Fonte**: guida pp. 70 e 104-105.
- **Correzione**:
  - la C9 come fatto, con botte, kg, numero e data del certificato, organismo;
  - dopo la C9 l'origine diventa 12 con la denominazione;
  - `dop_certified` vuole la C9 successiva all'ultimo carico della botte e precedente al confezionamento.

**A-3. Mancano le condizioni di conservazione, obbligatorie.**
- **Fonte**: Reg. 2022/2104 art. 5 par. 1 e art. 7.
- **Correzione**: `label_data_missing {fields:["storage"]}` e `storage` in `MANDATORY`. Nessun testo seminato.

**A-4. Etichetta biologica incompleta.**
- **Fonte**: Reg. 2018/848 art. 32:
  - par. 1 lett. b): logo UE obbligatorio sui preimballati;
  - par. 2: luogo di coltivazione nello stesso campo visivo.
- **Correzione**:
  - con `claim_organic` il file del logo è obbligatorio;
  - il luogo si ricava dall'origine del lotto: 1 → Italia o UE; 2, 3, 5, 6 → UE; 4, 7, 8 → non UE; 9, 10 → UE/non UE.

**A-5. L'acidità stampata è quella dell'analisi.**
- **Fonte**: Reg. 2022/2104 art. 10 lett. d): l'etichetta riporta il valore massimo previsto alla TMC, insieme ai massimi di perossidi, cere e UV, negli stessi caratteri e nello stesso campo visivo.
- **Correzione**: i quattro massimi alla TMC sono dati del lotto. Il 409 scatta se uno è inferiore al valore dell'analisi. Corregge il parere, §4.2 punto 4 ed E-04.

## MEDIO

- **M-1. Le miscele solo italiane prendono "3".** Se tutte le origini sono tra {1, 12, 13}, l'origine è "1". Fonti: guida p. 55; Reg. 2022/2104 art. 8 par. 3 e 6.
- **M-2. La C8 del reso al banco usa "vedi note" anche quando il documento di reso esiste.** Va usato il documento commerciale del reso; per un reso all'ingrosso, la controparte e il suo DDT. Fonte: guida p. 68.
- **M-3. Nel B3 DOP mancano data e ora di presa in carico.** Vanno nelle note, e lo stesso vale per T0A e T0B DOP. Fonte: guida p. 106.
- **M-4. Si può confermare una S0 datata a una domenica futura.** Serve il controllo fisso `operation_in_future`. Fonte: guida pp. 53 e 72.
- **M-5. L'olio "in attesa di classificazione" si vende con una conferma.** Al banco va sempre rifiutato con 409; per lo sfuso, `bulk_sale_unclassified` perde l'opzione `confirm`. Fonte: guida §7.7 p. 56; Reg. 2022/2104 art. 6. Corregge il parere, §5.4.
- **M-6. Il termine di 12 giorni dell'autofattura non è controllato.** Il termine parte dalla prima tra consegna, acquisto e pagamento, con l'avviso `self_invoice_late`, mai bloccante. Fonte: DPR 633/72 artt. 6 c. 1, 21 c. 4 e 34 c. 6. Il prezzo fissato dopo la consegna resta **(da verificare)**.
- **M-7. Manca il controllo sull'altezza delle cifre della quantità nominale.** Va aggiunta una soglia configurabile, solo come avviso. I minimi sono **non verificati**: L. 690/1978 art. 6 c. 2, Dir. 76/211/CEE allegato I punto 3.1.

## BASSO

- **B-2. Semi da aggiornare.**
  - Descrizioni: A16 "Cambio origine/qualifica olive" (p. 65), F "Filtrazione" (p. 69), Q "Separazione morchie" (p. 73), e S1-S3 e A10 come alle pp. 66 e 72.
  - La riga 2027 di `agri_exemption` (art. 133 c. 5) passa a `verified=True`.
- **B-3. L'origine specifica col codice ISO.** Va scritta col nome del paese in italiano (guida pp. 55-56). Il tracciato è **(da verificare)**.
- **B-4. S0 settimanale a cavallo del 30/6.** Andrebbe divisa al 30/6 **(da verificare)**: è una domanda all'ICQRF.
- **B-5. In modo `auto` la risposta pubblica rivela lo storico delle assenze.** Corretto nel giro `h-fix-be`.
- **B-6. Contratto sotto i 12 mesi senza motivo.** Oggi è un 400; diventa una conferma con la fine convenzionale a 12 mesi (art. 3 c. 4 D.Lgs. 198/2021). Corregge il parere, P-13.
- **B-7. Triangolazione: area dell'acquirente o del destinatario?** Resta **(da verificare)**: domanda all'ICQRF.
- **B-8. `PaymentAllocation.bulk_sale` assente.** Corretto nel giro `h-fix-be`.
- **B-9. Responsabile in etichetta.** Se manca l'indirizzo dello stabilimento serve un avviso. D.Lgs. 145/2017, **non riletto**.

## Deviazioni accettate

**H0**
- B1/B2/B3 con la botte.
- La chiave `batch:<id>:B1`.
- A16/F/Q: le descrizioni ora sono verificate (B-2).

**WH-P**
- Le conferme della pesata salvate sull'assunzione.
- `tank_reserved_mismatch` solo come avviso.
- B2 più O0 al posto di B1, a condizione di M-5.
- `olive_stock_non_negative` per biologico e certificazione.
- `sale:<riga>`, una riga per botte.
- Le origini 2 e 4 con l'origine specifica (correggere M-1 e B-3).
- Il "3" per le miscele UE (art. 8 par. 3 lett. b).
- `yield_out_of_range` a ±5 punti.
- La ricevuta numerata all'assunzione.
- I rinvii: `QualityGrid` e l'autofattura differita.

**WH-B**
- Le prenotazioni in attesa non occupano capienza.
- L'informativa è obbligatoria per accendere la prenotazione.
- Nessun link di gestione nei messaggi.
- `slot_order` best effort.
- Eccezione, non accettata: lo storico in `auto` (B-5).

**WH-E**
- S1-S3 in litri per lotto: giusto nella sostanza, ma il seme va corretto (B-1).
- `organoleptic_claim_not_supported` (art. 10 lett. c, metodo del Reg. 2022/2105).
- X senza il "a freddo".
- Non accettati: X senza provenienza (A-1) e la C9 cercata sulla botte (A-2).

**WH-R**
- Lo sfuso al consumatore resta rifiutato, ora **in modo definitivo**: il Reg. 2022/2104 art. 4 par. 1 impone imballaggi fino a 5 L con chiusura a perdere. Corregge il parere, §5.2 punto 9.
- `cash_limit` 409.
- La riattivazione con due movimenti.
- La bozza valida 120 minuti.
- I sottoprodotti non si rendono al banco.
- Il periodo della S0 congelato per riga, con la data alla domenica ISO.
- Il reso come C8 (il documento va corretto: M-2).
- `invoice_double_count_unverified`.
- Il lampante rifiutato.
- Non accettato: `sale_category_pending` come semplice conferma (M-5).

## Domande da aggiungere

- **ICQRF e AGEA**:
  - **Q-H-ICQRF-11**: S1/S2/S3 del confezionato in litri e lotto, senza silos: quali campi del tracciato?
  - **Q-H-ICQRF-12**: la C9 è per botte o per kg certificati? I lotti di olio certificato hanno origine 12?
  - **Q-H-ICQRF-13**: X di olio convenzionale in una botte biologica o DOP: O1, N, oppure il divieto?
  - **Q-H-ICQRF-14**: per la C8 del reso, il tipo di documento è "documento commerciale"?
  - **Q-H-ICQRF-15**: S0 settimanale a cavallo del cambio di campagna.
  - **Q-H-ICQRF-16**: l'origine specifica si scrive col nome del paese o con un codice?
  - **Q-H-ICQRF-17**: nella triangolazione l'area è quella dell'acquirente o del destinatario?
  - **Q-H-ICQRF-18**, anche per il MASAF: l'identificativo dell'impianto di condizionamento (Reg. 2022/2104 art. 9, Reg. 2022/2105 art. 6) è richiesto in Italia?
- **Commercialista**:
  - Autofattura con il prezzo fissato dopo la consegna: data, termine dei 12 giorni, prezzo provvisorio più variazione ex art. 26.
  - L'articolo del TU IVA che sostituisce l'art. 21.
  - Fattura chiesta dopo il documento commerciale: doppio conteggio nei corrispettivi.
- **Titolare**:
  - Vende olio confezionato proprio con DDT a negozi o ristoranti? Se sì, è la priorità di B-1.
  - Ha lotti biologici o DOP? Servono il file del logo UE, il codice dell'organismo di controllo e il certificato C9.
  - Usa la dicitura sull'acidità? Con quali massimi alla TMC?
- **Consulente privacy**:
  - La regola delle assenze va citata nell'informativa (artt. 13 c. 2 lett. f e 22 GDPR)?
  - L'HMAC del contatto conservato per la campagna.
  - Come riemettere il link di gestione a chi lo ha perso, identificando la persona.

---

# Cooperativa (WH-C), revisione dopo l'implementazione

`esperto-frantoio`, 27/11/2026, su `fase-3/wave-h-int` @ `4960a03`, rispetto a [parere-ondata-h.md](parere-ondata-h.md) §2.

Le correzioni sono nel giro `fase-3/h-fix-coop` (migrazioni `0123`-`0124`), con i rilievi della code review del pacchetto. Per B-1 la politica `member_price_vat_mode` (`net`, il default, o `gross`) resta **(da verificare con il commercialista)**; per B-3 si è scelto il rifiuto (`member_flat_rate_unsupported`).

## Fonti consultate il 27/11/2026

- DPR 633/72 art. 34, testo vigente fino al 31/12/2026: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1972-10-26;633~art34!vig=2026-11-27
- DL 63/2002 art. 6 c. 2: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legge:2002-04-15;63~art6!vig=2026-11-27
- Guida SIAN v6, pp. 62-64.
- Guida AdE alla fattura elettronica v1.10, pp. 7 e 40-42.
- **Non lette**: art. 266 D.Lgs. 117/2026 e artt. 2512-2513 c.c. (Normattiva ne mostra solo l'indice); C.M. 1/E/2013 (404).

## BLOCCANTE

**B-1. L'IVA della fattura per conto del socio non viene mai pagata.**
- **Dove**: `cooperative_settlement.py`. L'imponibile è uguale al versato, l'IVA si aggiunge e il dovuto al socio non la comprende. Il test esistente lo conferma: versati 1.500,00, fattura da 1.596,00, liquidazione "settled".
- **Correzione**:
  - il totale delle fatture è uguale ai versamenti e la somma degli imponibili è uguale al valore liquidato;
  - il prezzo deliberato è un imponibile (dovuto = valore × (1 + aliquota)) oppure un lordo con scorporo **(da verificare)**;
  - un test sull'uguaglianza.

## ALTO

- **A-1. Compensazione e regime della cooperativa.** La compensazione al socio in regime speciale vale solo se la cooperativa applica il regime speciale (art. 34 c. 1); altrimenti si usa l'aliquota del prodotto.
  - Nuova politica `cooperative_vat_regime`: `special`, `ordinary`, `unknown`.
  - Il socio esonerato resta sempre alla compensazione (c. 1 e 6).
- **A-2. Ristorno ai soci del servizio.** Oggi genera una TD01 "Conferimento di olive" per una cessione mai avvenuta.
  - Per la base `services` nessuna bozza: l'avviso `ristorno_service_credit_note` e la TD04 proposta a mano **(da verificare)**.
  - I ristorni misti si dividono per natura.
- **A-3. Ritenuta del 12,50 %.** Esiste già oggi: DL 63/2002 art. 6 c. 2, facoltativa, su delibera, per i soci persone fisiche, esclusi gli imprenditori dell'art. 65 c. 1 TUIR. L'olivicoltore con reddito agrario sembra incluso **(da verificare)**.
  - Seminare 12,50 dal 2021-01-01, verificata.
  - Flag per socio `withholding_eligible`.
  - Senza aliquota, `withholding=False`.

## MEDIO

- **M-1. ALI-COMP.** Va valorizzato sulle righe dei soci `agri_special`, indipendentemente da `einvoice_ali_comp` (guida AdE p. 41).
- **M-2. Il pagamento non si blocca.** Un dato non verificato non blocca un pagamento già avvenuto. Il pagamento si registra con l'avviso `member_invoice_not_created {code}`, e la fattura si crea dopo con un'azione dedicata. Il 409 resta sulla bozza.
- **M-3. Socio in regime ordinario.** L'effettuazione al pagamento è dubbia (art. 34 c. 11): avviso `member_ordinary_effettuazione_unverified`.
- **M-4. Prevalenza (artt. 2512-2513 c.c., non riletti).** Solo informazione:
  - includere la produzione propria nel totale;
  - avvisare solo se quantità **e** valore sono sotto la soglia;
  - aggiungere lo scambio dei servizi, con la media ponderata;
  - usare il periodo dell'esercizio sociale.
- **M-5. Acconto senza stima completa.** La stima si calcola sui conferimenti valutabili; senza stima basta la conferma `advance_without_estimate`.
- **M-6. Serie AS unica.** Valutare una serie per socio, oppure la conferma del commercialista (art. 34 c. 7; C.M. 1/E/2013 non verificata).
- **M-7. Ristorno imputato a capitale.** Nessuna fattura e nessun avviso: aggiungere `ristorno_capital_vat_unverified` e decidere come trattare la ritenuta sul capitale.

## BASSO

- **B-1. Nota di deduzione del ristorno.** Si sceglie per esercizio, non per data della delibera. Le norme transitorie del D.Lgs. 117/2026 non sono lette.
- **B-2. Fattura mancante.** `MEMBER_INVOICE_MISSING` va controllato su ogni versamento.
- **B-3. Socio forfettario.** Rifiutare, oppure usare N2.2 **(da verificare)**.
- **B-4. Socio esonerato.** La Causale cita anche il c. 6 (dal 2027 l'art. 133 c. 5).
- **B-5. Base `services`.** Il riparto usa l'imponibile, non il lordo.
- **B-6. Sovventore che conferisce.** Avviso `investor_contribution` (L. 59/1992 non riletta).

## Corretto e accettato

- **SIAN**: corretto.
  - Il conferimento è un A1, A2 o A3 con il socio come controparte (guida p. 63).
  - B3 per la partita propria.
  - Il servizio resta T0A/T0B.
- **Effettuazione e termine**:
  - l'effettuazione al versamento è corretta per esonerati e regime speciale;
  - i 12 giorni partono dal versamento.
- **Acconti**: la TD01 è accettata. La TD02 resta da verificare.
- **Deviazioni accettate**:
  - nessuna TD04 automatica, a condizione di A-2;
  - nessuna riammissione del socio uscito;
  - il sovventore non bloccato, con l'avviso di B-6;
  - gli avvisi FASCICOLO non bloccano il piano;
  - la scelta tra conferimento e servizio solo via API, purché la UI mostri prima della validazione, in sola lettura, la modalità che risulterà.

## Domande

- **Commercialista**:
  - regime IVA della cooperativa (A-1);
  - prezzo netto o lordo (B-1);
  - serie AS unica o per socio (M-6);
  - effettuazione per il socio ordinario (M-3);
  - ristorni: IVA, TD04 per il servizio, ritenuta per gli olivicoltori persone fisiche, richiamo per esercizio;
  - soci forfettari e senza partita IVA;
  - prevalenza (M-4).
- **ICQRF**:
  - A1 del conferimento con prezzo da determinare;
  - documento giustificativo dell'A1, cioè la bolla di conferimento (Q-H-ICQRF-2);
  - correzione da A1 a T0A per un conferimento validato al posto di un servizio.

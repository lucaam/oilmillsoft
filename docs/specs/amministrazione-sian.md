# Amministrazione e SIAN: analisi e specifica

## Fonti
- **Trascrizione dell'ufficio amministrativo** del frantoio, inviata dal titolare il 12/11/2026.
- **Verifica normativa** dell'agente `esperto-frantoio` sulle fonti ufficiali, consultate il 12/11/2026: elenco in fondo.
- **Mappatura del codice** sul branch `fase-2/integrazione` (6ddb54c).

Le fatture di molitura restano fuori perimetro: le emette già Fatture in Cloud.

## Sintesi
- **Richieste dell'ufficio:**
  - tre flussi: olio restituito a casa (T0A), olio stoccato in frantoio (T0B), confezionamento su richiesta;
  - un tetto per cliente al posto del file Excel aggiornato a mano ogni giorno;
  - il legame tra cassa e SIAN;
  - la vendita di nocciolino.
- **Cosa c'è oggi nel codice:**
  - l'olio misurato in kg e litri, con la densità usata (F1);
  - le campagne, con numerazione per campagna;
  - le botti, solo in litri.
- **Cosa è solo specificato:** soglie (WP-LIM), crediti e incassi (WP-PAG) e mappatura SIAN in [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md).
- **Cosa manca:** giacenze per proprietario, confezionamento, lotti, DDT, registro SIAN e vendita di nocciolino.
- **Proposta:** sei pacchetti (ADM-1…ADM-6). Il primo, in ordine di priorità, è il tetto di autoconsumo.
- **Due correzioni a ciò che crede l'ufficio, da condividere con loro:**
  - il codice T0A **non ha soglie di quantità**;
  - la soglia che conta riguarda il **fascicolo aziendale**: 350 kg di olio per produttore e per campagna. Non riguarda il registro (§1.2).

## Decisioni del titolare (12/11/2026)
- **Revisione umana.**
  - Ogni registrazione SIAN nasce come bozza.
  - L'amministrazione la seleziona, la rivede e la conferma prima di qualsiasi invio.
  - Non esiste un invio automatico.
- **Correzioni.**
  - L'amministratore deve poter correggere i valori che vanno al SIAN, resa compresa, se vengono rivisti o in caso di errori tecnici.
  - Deve esserci una doppia verifica.
- **Riconciliazione tra fisco e SIAN.**
  - Se per errore non si emette uno scontrino, si emette dopo e si allinea il SIAN a mano.
  - Tutto configurabile.

Come le traduce questa specifica: §3, §4.1 (correzioni), §4.4 (revisione) e §4.5 (riconciliazione).

**Pacchetti implementabili** (ondate E ed F: modello dati, API, UI, criteri, proprietà dei file): [amministrazione-sian-pacchetti.md](amministrazione-sian-pacchetti.md). Per l'implementazione prevale quel documento; le regole di dominio e le fonti restano qui.

---

## 1. Cosa dice la normativa

### 1.1 T0A e T0B
Fonte: guida SIAN v6, §8.13.1. Va riscontrata sul manuale vigente nel Portale dell'olio.
- **T0A**, "Carico olive e produzione olio con restituzione immediata":
  - una sola registrazione al posto di T1, T2 e T3;
  - nessun silos;
  - l'olio può uscire ancora non classificato.
- **T0B**, "Carico olive e produzione olio stoccato presso il frantoio":
  - sostituisce T1, T2 e T4;
  - il silos di destinazione è obbligatorio;
  - l'olio stoccato segue lo scadenzario di classificazione (circolare ICQRF 2025, regola R5).
- **Quando sono obbligatori.** Per l'olio "atto a divenire DOP/IGP"; negli altri casi sono un'alternativa a T1–T4. In [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md) §3 la riga che li descrive come operazioni solo DOP/IGP va corretta.
- **Registrazione per cliente.** Le operazioni conto terzi si registrano per singolo cliente, senza cumulare più clienti in una registrazione (§8.13).
- **Chi tiene il registro.** Il frantoio, cioè il contoterzista (DM 23/12/2013 art. 5 c. 1).
  - Il cliente non registra nulla se l'olio è per autoconsumo (art. 5 c. 2).
  - Tiene un registro se ritira lo sfuso per venderlo (guida, p. 14).
- **Termini.**
  - Entro il 6° giorno successivo all'operazione, festivi compresi.
  - In ordine cronologico e "coerenti alle azioni effettivamente svolte" (art. 5 c. 4).
- **Unità.** Lo sfuso in kg, il confezionato in litri (§8.17).
- **Campagna.** Dal 1/7 al 30/6, determinata dalla data dell'operazione.

### 1.2 Soglia di autoconsumo
- **La regola.** Il fascicolo aziendale non è richiesto a chi produce olio destinato **esclusivamente all'autoconsumo** fino a **350 kg di olio per campagna** (L. 9/2013 art. 16 c. 3-bis).
  - La soglia vale per produttore (CUAA), non per famiglia.
  - Conta anche l'olio molito in altri frantoi.
- **Il valore dell'ufficio.** I 230–250 kg citati non hanno una fonte. Potrebbero essere 250 L, cioè circa 229 kg, oppure un margine prudenziale. Va chiesto all'ufficio. I 200 kg del DM 2013 sono superati dalla legge.
- **Oltre la soglia, o se l'olio non è solo per autoconsumo.**
  - Il cliente costituisce il fascicolo tramite un CAA **prima della molitura**. Con il fascicolo il T0A vale per qualsiasi quantità.
  - Mettere l'olio in deposito (T0B) non cambia nulla: conta l'olio prodotto.
- **Sanzione.** Il frantoio che annota olive od olio di un produttore senza fascicolo rischia da 500 a 3.000 € (art. 16 c. 3).

### 1.3 Confezionamento conto terzi (flusso 3)
- **TL "Confezionamento ed etichettatura"**, oppure TL1 + TL2:
  - scarica dal silos lo sfuso del cliente in **kg**;
  - carica il confezionato nei **litri effettivamente ottenuti**, con il lotto;
  - il fattore 0,916 qui è vietato (§8.13.9, §8.17).
- **T9 "Restituzione a terzi di olio confezionato"**:
  - in litri, per lotto, con il DDT come giustificativo;
  - non si usa T6, che è per lo sfuso;
  - un generico "scarico olio" dopo TL rischia di scaricare due volte: va verificato cosa fa oggi l'ufficio.
- **Formati.** È "confezionato" l'unità fino a 5 L, o fino a 25 L per la ristorazione (§7.5). Le latte da 5 L vanno bene.
- **Lotto** (D.Lgs. 231/2017 art. 17):
  - lo stabilisce il confezionatore, è preceduto dalla lettera "L" ed è indelebile;
  - raggruppa unità prodotte in circostanze sostanzialmente identiche;
  - "lotto 1 2026" ripetuto per clienti diversi non identifica nulla: serve un lotto **unico** per confezionamento (es. `L26-0007`).
- **DDT** (DPR 472/1996 art. 1 c. 3):
  - **contenuto:** data, cedente, cessionario ed eventuale vettore, natura, qualità e quantità;
  - **obbligo:** per l'olio non c'è un obbligo generale, ma il DDT vince le presunzioni di cessione dei beni in conto lavorazione ed è il giustificativo del T9, quindi si emette sempre;
  - **numerazione e copie:** da verificare con il commercialista.

### 1.4 Resa e correzioni
- **Cosa si registra.** In registro va l'olio effettivamente ottenuto (art. 5 c. 4; §8.17). Non ho trovato tolleranze.
- **Le differenze reali.** Si registrano con un'operazione di perdita, TP1 per l'olio di terzi, con il motivo (§8.13.11).
- **Una resa tenuta più bassa per restare sotto la soglia non è lecita.** Registra meno olio di quello prodotto e aggira l'obbligo di fascicolo.
- **La previsione conforme.** Prima della molitura: olive pesate × una resa **prudente**, cioè alta e non bassa. Serve solo come avviso e non va mai al SIAN.

### 1.5 Certificazione fiscale
- **Ogni molitura pagata ha un documento.**
  - Fattura, oppure documento commerciale memorizzato e trasmesso dal registratore telematico (D.Lgs. 127/2015 art. 2; DPR 633/72 artt. 21–22).
  - Il metodo di pagamento è irrilevante.
- **Nessuna norma lega il documento fiscale al SIAN.** Sono due obblighi indipendenti.
- **Sanzioni** (D.Lgs. 471/1997 art. 6 c. 2-bis e art. 12 c. 2):
  - il 70 % dell'IVA per ogni operazione non certificata, con un minimo di 300 €;
  - dopo 4 violazioni, la sospensione dell'attività.
  - Dal 2027 la numerazione cambia (D.Lgs. 173/2024): da verificare.
- **Carte e POS.** Il frantoio deve accettare le carte. Dal 1/1/2026 il POS deve essere collegato al registratore telematico.

### 1.6 Nocciolino
- **Sottoprodotto o rifiuto.** È un sottoprodotto solo se valgono tutte le condizioni del D.Lgs. 152/2006 art. 184-bis. Come combustibile deve rientrare tra le biomasse dell'Allegato X alla Parte V (voce da verificare). Altrimenti è un rifiuto.
- **Registro.** Nella guida v6 non ha codici. Come registrare la separazione dalla sansa: da verificare con ICQRF.
- **Vendita.** Documento commerciale ai privati, fattura alle imprese. IVA e regime: da verificare con il commercialista.

### 1.7 Canali verso il SIAN
- **Portale.** Inserimento, modifica e cancellazione dei movimenti (§8.2–8.3).
- **Upload di file.**
  - File ANAGFCTO, ANAGSILO e OPERREGI, secondo la specifica S-AGE-ABAA-C3-11002 (§10.2).
  - Esito entro 180 minuti: Acquisito, Acquisito con errori, Respinto o In lavorazione.
  - L'upload "integra la tenuta on-line e non la sostituisce" (§10.1): servono verifiche e rettifiche, quindi la revisione umana è richiesta anche dalla guida.
- **Cooperazione applicativa** (servizi web per i software). Esiste, ma accreditamento, WSDL, ambiente di prova e credenziali vanno chiesti ad AGEA/SIAN: **non verificati**.

---

## 2. Copertura attuale (6ddb54c)
| Esigenza | Stato | Dove |
|---|---|---|
| Olio misurato (kg, L, densità, unità) | implementato | `MillingBatch` (`models.py`), `services/oil.py` |
| Totale olio per cliente e campagna; soglia con avviso | solo specificato | pagamenti §1.1 e §2.3 (WP-LIM); slot UI `features/compliance/*` vuoti |
| Resa attesa per la previsione | parziale | `AppConfiguration.expected_yield_percent`; la previsione non c'è |
| Posizione del cliente: fascicolo, CUAA, destinazione dell'olio | solo specificato | pagamenti §2.3 (`CustomerCampaignProfile`) |
| Botti | implementato, solo in litri | `StorageTank`/`TankMovement`: nessun proprietario, niente kg, cancellazioni fisiche, nessun controllo di capienza o di giacenza ≥ 0 |
| Giacenza per proprietario (conto deposito) | assente | — |
| Consegna e molenda | solo lo schema | `OilSettlement` (F6), view vuote |
| Formati, lotti, confezionamento, DDT | assente | il "Latta da 5 L" esiste solo come voce di prezzo, senza capacità |
| Registro SIAN | assente | lo stub `tasks.process_sian_outbox` è stato rimosso; nessun modello. Il registro lo progetta ADM-4 |
| Ricevuta di conferimento | solo lo schema | `DeliveryReceipt` (F4) |
| Incassi e documento fiscale | solo specificato | pagamenti §2.3 (WP-PAG: `Payment.fiscal_document_number`) |
| Fatture in Cloud | assente | — |
| Nocciolino | assente | nessun tipo di voce per i sottoprodotti, niente giacenza dei sacchi |
| Campagna | implementato | `Campaign`. I ticket però prendono la campagna corrente alla creazione, mentre l'olio va contato nella campagna della data di molitura (§6) |

---

## 3. Principi
1. **In SIAN va ciò che è avvenuto.** L'olio della registrazione è l'olio misurato. Una misura sbagliata si **corregge** (§4.1); una perdita reale è un'operazione di perdita.
2. **Bozza, poi revisione, conferma e invio.** Nulla parte senza una conferma nominativa. Dopo l'invio una riga non si modifica: si rettifica con una riga collegata.
3. **Fisco e SIAN restano indipendenti.** Nessuna regola decide l'uno in base all'altro. Una differenza, in un verso o nell'altro, è un punto aperto da risolvere (§4.5).
4. **Tutto è tracciato.** Ogni modifica ha l'attore, il motivo, il prima e il dopo nell'audit, come tutto il resto del gestionale.
5. **Configurabile.** Soglie, preavvisi, ruoli, doppia conferma e "avviso o blocco" hanno valori predefiniti e si cambiano dalle impostazioni, con audit.

---

## 4. Pacchetti proposti

### ADM-1. Posizione del cliente e tetto di autoconsumo (priorità)
Sostituisce il file Excel.
- **Dati.**
  - `CustomerCampaignProfile` (pagamenti §2.3): destinazione dell'olio (autoconsumo, vendita, mista), fascicolo (sì/no, con data), CUAA (di norma il codice fiscale) e olio dichiarato molito altrove in kg.
  - L'ufficio li raccoglie alla prima pesata della campagna (decisione P-5).
- **Totale per cliente e campagna.**
  - Somma dell'olio misurato (kg) delle moliture con data nella campagna, più l'olio dichiarato altrove.
  - La soglia predefinita è 350 kg (L. 9/2013) ed è configurabile, ad esempio per un margine prudenziale come quello che oggi usa l'ufficio.
- **Previsione prima della molitura.**
  - Kg di olive in coda × resa **prudente**.
  - La resa è configurabile per campagna e per cliente. Il default è la resa alta dello storico, con un valore manuale come alternativa.
  - Serve solo come avviso e non va mai al SIAN.
- **Comportamento.**
  - Preavviso al raggiungimento di una percentuale della soglia (default 80 %).
  - Oltre la soglia senza fascicolo il messaggio è "fascicolo richiesto prima della molitura".
  - La politica è configurabile:
    - **avviso**;
    - **blocco con conferma motivata**, registrata nell'audit (decisione P-4);
    - **blocco**.
- **Correzione dell'olio misurato (§4.1)**:
  - È riservata ai ruoli configurati, di default ADMINS.
  - Il motivo è obbligatorio. Si scrive il valore corretto, mentre l'originale resta nello storico e nell'audit.
  - Se lo scostamento supera una soglia configurabile serve una seconda conferma da un altro utente (quattro occhi).
  - Prima dell'invio la bozza SIAN si aggiorna; dopo l'invio si genera una rettifica.
- **Vista "Autoconsumo".**
  - Per ogni cliente: kg caricati, previsione, residuo e stato (verde, giallo, rosso).
  - Filtri ed export CSV.
  - È la stessa informazione del file Excel, aggiornata in tempo reale.
- **Criteri di accettazione:**
  - **soglia superata:** cliente senza fascicolo con 300,00 kg caricati; la previsione della nuova partita (90,00 kg) porta a 390,00 kg; con la politica "blocco con conferma" l'avvio della molitura chiede il motivo, e senza motivo risponde 409 `fascicolo_required`;
  - **correzione:** una correzione da 41,25 L a 39,80 L con motivo aggiorna il totale e la bozza SIAN; nell'audit restano prima, dopo e motivo;
  - **quattro occhi:** con una soglia del 2 % e una correzione del 3,5 %, la correzione resta in attesa finché non la conferma un secondo utente.

### ADM-2. Giacenze per proprietario (T0B) e botti
- **Movimenti delle botti.**
  - `TankMovement` riceve `owner` (null = frantoio), `kg` oltre ai litri, e il collegamento alla registrazione SIAN.
  - Niente più cancellazioni fisiche: un errore si storna con un movimento inverso e motivo.
- **Controlli.**
  - Lock sul silos con `select_for_update`.
  - La giacenza per proprietario e silos non scende mai sotto 0 (409 `stock_negative`).
  - Avviso "giacenza multipla" quando una botte contiene olio di più proprietari o origini (guida §8.13.6, T16).
- **Destinazione a fine molitura.**
  - T0A, restituzione immediata, oppure T0B, stoccaggio con botte obbligatoria.
  - Va su `MillingBatch.sian_mode` e `tank`.
- **Estratto del conto deposito per cliente:** carichi, confezionamenti, restituzioni e residuo.
- **Criterio di accettazione:** con 500,00 kg di A nella botte S1 (T0B), un TL da 501,00 kg dà 409 `stock_negative`.

### ADM-3. Confezionamento su richiesta, lotti e DDT
- **Formati a catalogo:**
  - capacità in litri e tipo (lattina, bottiglia);
  - flag "confezionato" fino a 5 L, o 25 L per la ristorazione; il limite è configurabile.
- **Richiesta del cliente.** Righe formato × numero, con i litri attesi; esempio: 30 latte da 5 L = 150 L.
- **Esecuzione (TL):**
  - kg di sfuso scaricati, misurati;
  - litri ottenuti, effettivi e mai calcolati;
  - lotto generato unico per confezionatore. Il formato è configurabile, default `L<AA>-<NNNN>` con numerazione per anno. Un lotto non si condivide mai tra proprietari, categorie o giornate.
- **DDT di restituzione (T9):**
  - **numerazione:** per anno;
  - **contenuto:** quello del DPR 472/1996, con la causale "restituzione olio di proprietà in conto deposito" e le righe formato, confezioni, litri e lotto;
  - **stampa:** PDF in due copie, frantoio e cliente, riusando il motore PDF di F4.
- **Quadratura.**
  - Litri T9 = litri TL per lotto.
  - La pratica si chiude solo a parità.
  - Avviso se la densità implicita (kg/L) esce da 0,90–0,93.
- **Criterio di accettazione:** TL `L26-0007` da 150,00 L e T9 da 150,00 L con il DDT 12/2026 danno giacenza confezionata 0 e pratica chiusa. Con un T9 da 149,00 L la pratica resta aperta, con 1,00 L residuo.

### ADM-4. Registro SIAN: bozze, revisione, invio
- **Modelli:**
  - `SianOperation`, una riga per registrazione;
  - `SianSubmission`, un invio o un file;
  - `SianOperationCode`, la tabella dei codici;
  - lo schema è in pagamenti §3, con la correzione su T0A e T0B.
- **Bozze.** Nascono dagli eventi del gestionale: T0A o T0B a fine molitura, TL, T9, T6, perdite TP1, rettifiche.
- **Stati:**
  1. bozza;
  2. confermata, con `approved_by`, `approved_at` e istantanea del contenuto;
  3. inviata;
  4. acquisita, acquisita con errori o respinta, con il numero operazione SIAN e la ricevuta.

  Dopo l'invio la riga è immutabile: una correzione è una nuova riga collegata (`corrects`) con il motivo.
- **Revisione:**
  - elenco ordinato per scadenza (6 giorni) e per data dell'operazione;
  - selezione multipla;
  - modifica dei campi con motivo;
  - conferma nominativa (ruoli configurabili, default ADMINS), con quattro occhi opzionali.
- **Controlli prima della conferma.** Ognuno è configurabile come bloccante o come avviso:
  - giacenza ≥ 0 per proprietario e silos;
  - quadratura TL/T9;
  - ordine cronologico e termine dei 6 giorni;
  - densità solo per lo sfuso misurato in litri;
  - lotto e DDT unici e collegati;
  - campagna dalla data dell'operazione (Europe/Rome);
  - fascicolo (ADM-1);
  - cliente con codice soggetto SIAN.
- **Invio, in due passi:**
  1. **File** nel tracciato OPERREGI, ANAGSILO e ANAGFCTO, da caricare sul portale. È il primo obiettivo e non richiede accreditamento. L'esito si importa per riga.
  2. **Cooperazione applicativa**, quando ci saranno accreditamento e credenziali.
- **Modifiche fatte direttamente sul portale.** Si riconciliano importando l'esito o un'estrazione del portale.
- **Scadenzario in dashboard.** Le registrazioni in scadenza entro 1–2 giorni (configurabile) e quelle scadute.

### ADM-5. Cassa e riconciliazione fiscale
- **Ogni incasso:**
  - ha il metodo (contanti, POS, bonifico) e il documento fiscale, cioè il documento commerciale con numero e data del registratore telematico, oppure la fattura di Fatture in Cloud;
  - si collega alla partita.
- **Vista di riconciliazione per partita:**
  - kg di olive molite e olio misurato;
  - olio registrato al SIAN, per stato;
  - importi incassati e importi certificati.
- **Punti aperti** generati dal sistema:
  - "molitura senza registrazione SIAN";
  - "incasso senza documento";
  - "documento senza incasso";
  - "SIAN diverso dall'olio misurato".
- **Azioni:**
  - collegare un documento emesso dopo; è il caso dello scontrino dimenticato, e come regolarizzarlo va chiesto al commercialista;
  - creare o allineare la bozza SIAN e inviarla;
  - chiudere il punto con un motivo.
- **Configurabile:** chi risolve, cosa avvisa e cosa blocca (per esempio la consegna dell'olio o la chiusura della campagna), promemoria.
- **Fuori:** nessuna regola che leghi la registrazione SIAN all'emissione del documento, e nessun incasso senza documento come categoria ordinaria. Le differenze restano visibili finché non si risolvono.
- **Dipendenza:** WP-PAG (crediti e incassi) di [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md), di cui questo pacchetto è l'estensione.

### ADM-6. Nocciolino
- Articolo a catalogo: sacco da 20 kg, con prezzo da listino (F3) e un tipo `by_product`.
- Giacenza dei sacchi: produzioni e carichi, vendite, rettifiche con motivo.
- Ogni vendita è collegata al suo documento fiscale.
- IVA e regime vanno chiesti al commercialista. Gli eventuali obblighi ambientali vanno verificati (§1.6).

### Funzioni aggiuntive utili (dopo i pacchetti)
- **Collegamento con Fatture in Cloud.** Con l'API ufficiale si importano e si collegano le fatture di molitura alla partita, senza doppio inserimento. Da valutare con il titolare.
- **Avviso al cliente vicino alla soglia**, per ricordargli il fascicolo prima della prossima consegna. Richiede il consenso alle notifiche (C-4).
- **Riconciliazione delle giacenze** tra gestionale e SIAN a fine mese e a fine campagna, con l'elenco delle differenze.
- **Stampa delle etichette e del cartello di lotto** per le confezioni non etichettate (guida §8.13.9).
- **Export per il commercialista:** incassi, documenti e partite per periodo.
- **Chiusura della campagna:** report di olive, olio, perdite e giacenze al 30/6, con passaggio delle giacenze aperte alla campagna successiva.

---

## 5. Fuori perimetro, con le alternative conformi
| Prassi descritta | Problema (fonte) | Cosa fa il gestionale |
|---|---|---|
| Resa "volutamente più bassa" per restare sotto la soglia | registra meno olio di quello prodotto (DM 23/12/2013 art. 5 c. 4) e aggira il fascicolo (L. 9/2013 art. 16) | registra l'olio misurato. Le correzioni sono motivate e tracciate (§4.1), le perdite si registrano con TP1. La previsione usa una resa prudente e serve solo come avviso |
| Parte della lavorazione non caricata in SIAN e pagata in contanti senza scontrino | omessa registrazione e omessa certificazione dei corrispettivi (D.Lgs. 127/2015 art. 2; D.Lgs. 471/1997 art. 6) | tutto registrato e tutto certificato. Le differenze sono punti aperti nella riconciliazione (§4.5) |
| T0A "solo fino a 230–250 kg" e oltre soglia "il registro" | T0A non ha soglie; oltre i 350 kg serve il fascicolo (L. 9/2013 art. 16 c. 3-bis) | soglia sul fascicolo, configurabile (§4.1) |
| Stesso lotto per clienti diversi | D.Lgs. 231/2017 art. 17 | lotto unico per confezionamento (§4.3) |
| "Scarico olio" generico dopo il confezionamento | è T9, in litri e per lotto (guida §8.13.11) | T9 collegato al DDT (§4.3) |

---

## 6. Correzioni ai documenti e al codice esistenti
- **Mappatura SIAN.** [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md) §3: la riga su T0A e T0B va corretta (§1.1).
- **Campagna dell'olio.** Va contato nella campagna della data di molitura. Oggi i ticket prendono `Campaign.current()` alla creazione (`models.py`).
- **Motivo ignorato.** L'avvio della molitura invia `override_reason` (`QueuePage.jsx`), ma il backend lo ignora (`views/queue.py`).
- **Densità.** È definita in tre punti: `services/oil.py`, `AppConfiguration` e la soglia proposta `OIL_DENSITY`. Va tenuta una sola fonte.
- **Latte.** "Latta da 5 L" è solo una voce di prezzo. I formati di ADM-3 avranno una capacità in litri.
- **Botti.** Movimenti con segno libero, cancellazioni fisiche, nessun proprietario (ADM-2).

---

## 7. Domande aperte
- **Titolare e ufficio:**
  - Quali codici usa oggi l'ufficio (T0A oppure T1–T3) e quale codice dopo il TL.
  - Da dove viene il valore di 230–250 kg.
  - Se il frantoio è un'impresa agricola o una cooperativa in regime art. 34.
  - Se l'olio si pesa o si misura in litri.
  - Credenziali SIAN, codice dello stabilimento e canale di invio.
  - Formato del lotto.
  - Se vuole il collegamento con Fatture in Cloud.
- **Commercialista:**
  - Per la molitura ai privati: fattura o documento commerciale (art. 22 n. 4).
  - IVA e regime del nocciolino.
  - Numerazione e copie del DDT di restituzione.
  - Come regolarizzare uno scontrino non emesso a suo tempo.
  - Numerazione delle sanzioni dal 2027.
- **ICQRF/AGEA:**
  - Data del T0A quando le olive arrivano un giorno e si moliscono in un altro.
  - Etichetta completa per l'olio restituito a un privato che lo consuma.
  - Confezioni oltre 5 L.
  - Nocciolino nel registro della sansa.
  - Tolleranze di misura.
  - Se una dichiarazione del cliente ("autoconsumo, ≤ 350 kg") tutela il frantoio.
  - Olive di una famiglia intestate a più componenti.
  - Codici vigenti dopo la guida v6 e requisiti della cooperazione applicativa.
  - Particelle nei comuni con catasto tavolare (Trentino-Alto Adige e parte del Friuli-Venezia Giulia): lì non c'è il foglio, mentre la provenienza di F2 lo rende obbligatorio (`fase-2-funzioni-competitor.md` §4 F2). Va chiarito quale riferimento catastale accettare (comune catastale e particella, senza foglio) prima di servire frantoi o conferenti di quelle zone.

---

## 8. Ordine e dipendenze
L'ordine deciso il 13/11/2026 (ondate E ed F, con le fondamenta E0 ed F0) è in [amministrazione-sian-pacchetti.md](amministrazione-sian-pacchetti.md) §0 e §14; la proposta qui sotto resta come motivazione.
- **Base.** L'ondata B è chiusa (6ddb54c) e lo stack di sviluppo è aggiornato.
- **Ordine proposto:**
  1. **ADM-1**, la priorità dell'ufficio. Assorbe la parte "soglie" di WP-LIM.
  2. **ADM-2** e la parte "bozze, revisione, export" di **ADM-4**. Le bozze T0A e T0B arrivano dalla molitura e la consegna di F6 aggiunge i movimenti di botte.
  3. **ADM-3**: confezionamento, lotti e DDT. Usa ADM-2 e il motore PDF di F4.
  4. **ADM-5**, che estende WP-PAG.
  5. **ADM-6**, che usa il listino di F3.
- **Rapporto con il piano di Fase 2.** Le ondate D ed E (F3, F4, F6, WP-LIM e WP-PAG) si sovrappongono a questi pacchetti. Conviene unirle: un'ondata "amministrazione" con ADM-1…ADM-6 al posto di WP-LIM e WP-PAG. L'ondata C (pagine: coda, pesate, clienti) resta indipendente.
- **Prima di ADM-4.**
  - Il tracciato S-AGE-ABAA-C3-11002 e le credenziali del frantoio.
  - Le risposte di ICQRF e del commercialista sui punti che toccano i dati.

## Fonti
Consultate il 12/11/2026.
- [Guida SIAN v6](https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a), 2/11/2015. Va riscontrata sul manuale vigente nel Portale dell'olio.
- [DM 23/12/2013, art. 5](https://www.gazzettaufficiale.it/atto/serie_generale/caricaArticolo?art.versione=1&art.idGruppo=0&art.flagTipoArticolo=0&art.codiceRedazionale=14A00759&art.idArticolo=5&art.idSottoArticolo=1&art.idSottoArticolo1=10&art.dataPubblicazioneGazzetta=2014-02-08&art.progressivo=0)
- [L. 9/2013, art. 16](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:2013-01-14;9~art16)
- [D.Lgs. 103/2016, art. 7](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2016-05-23;103~art7)
- [D.Lgs. 231/2017, art. 17](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2017-12-15;231~art17)
- [DPR 472/1996, art. 1](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1996-08-14;472~art1)
- [DPR 696/1996, art. 2](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1996-12-21;696~art2)
- [D.Lgs. 471/1997, art. 6](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:1997-12-18;471~art6!vig=2026-11-12) e [art. 12](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:1997-12-18;471~art12!vig=2026-11-12)
- [D.Lgs. 127/2015, art. 2](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2015-08-05;127~art2!vig=2026-11-12)
- [D.Lgs. 152/2006, art. 184-bis](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2006-04-03;152~art184bis!vig=2026-11-12)
- [Avviso SIAN sulla cooperazione applicativa](https://pre-esercizio.sian.it/portale/avvisi/registro-telematico-dell-olio-d-oliva-accesso-in-cooperazione-applicativa)
- [Annuncio MASAF sul DAO](https://www.masaf.gov.it/lollobrigida-olio-d-oliva-arriva-il-DAO), 9/10/2026: il termine di 3 giorni non è vigente finché non è pubblicato in Gazzetta Ufficiale.

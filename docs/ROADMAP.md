# Roadmap OilMillSoft

- **Aggiornata al**: 2026-11-11.
- **Fonti**: audit del codice ([audit/2026-11-stato-progetto.md](audit/2026-11-stato-progetto.md)) e ricerca su prodotti concorrenti e normativa (link primari in fondo).
- **Contesto operativo**: il frantoio svolge molitura conto terzi, conto proprio, cooperativa con soci, imbottigliamento e vendita, sottoprodotti e servizi accessori. Non esiste ancora un'installazione in produzione.

> I punti marcati **(da verificare)** richiedono conferma da un consulente fiscale o normativo prima dell'implementazione. Per le specifiche il ruolo di riferimento è l'agente `esperto-frantoio` (vedi `CLAUDE.md`).

---

## 1. Posizionamento

**Punti di forza da preservare** (rari nei concorrenti):
- schermo pubblico della coda con QR e mascheramento dei nomi;
- acquisizione diretta dai log del muletto Extrim K54 e dalla bilancia via TCP;
- web-native, eseguibile in sede, multi-ruolo con SSO;
- audit con undo.

**Lacune rispetto al mercato**: tutti i concorrenti italiani maturi offrono registro SIAN, documenti (DDT e fatture) e gestione conto deposito/molenda. Oggi OilMillSoft non ha nessuna di queste funzioni.

## 2. Prodotti concorrenti analizzati

| Prodotto (vendor) | Tipo | Punti salienti |
|---|---|---|
| Extravirgin (Nextfuture) | Desktop, MINI web | SIAN via web service con simulatore SIANCheck, conto deposito e molenda, catasto/UPO, imbottigliamento, sansa e reflui con schede di spandimento, fatture, DDT, autofatture, SDI e RT come add-on — <https://www.softwarefrantoio.it/> |
| appfrantoio (CLOUD3) | Web, portale clienti | prenotazione a slot per linea, lotto SIAN creato alla pesata, conto terzi/proprio/acquisto, export OPERREGI, documenti TD01-TD28, fatturazione di fine campagna — <https://www.appfrantoio.it/> |
| Ad Hoc Oil (su Zucchetti) | Browser, app piazzale | peso acquisito dalla bilancia, cassoni con barcode/RFID, prenotazione e notifiche WhatsApp ("olio pronto" con resa), campioni di laboratorio, MES (temperatura, resa), cartellini elettronici delle vasche, BI — <https://www.gestionale-frantoio.it/> |
| TeamSystem Oil | Cloud | bolletta di conferimento, console di molitura con proposta olio/sansa/acque, listini, registri con riconciliazione, cooperative con pagamento a tabelle di qualità, IoT — <https://www.teamsystem.com/aziende/oil/> |
| Frantolio (Sab Informatica) | Windows in rete | pianificazione con ricalcolo della coda, SMS al cambio di stato, cisterne con vincoli (varietà, bio), SIAN con avvisi di scadenza, SDI, DDT, corrispettivi su RT — <https://www.sabinformatica.it/frantoio> |
| IrideWEB (Iride) | Web in hosting | molitura singola o cumulativa, separazione proprio/terzi, app per le cisterne, bollini DOP/IGP, SIAN con simulazione, libro soci e liquidazioni — <https://softwareoleario.it/> |
| OLEARIO (Sistemi), OLEUM (DALT), Magoil, Teseo 7 Oil (Zucchetti), LINKWARE | ERP e verticali | magazzino normativo SIAN con quadratura, DOP/IGP/BIO, analisi e panel, HACCP, cooperative, BI |
| Coop Bilanciai SW-MILLING | Touch, pese | pese a ponte, cassoni numerati, cartellini di lotto, export verso il software SIAN |
| Spagna/Grecia (Toolagro, SB Almazara, e-Thesis Elaion) | ERP | classificazione per acidità, liquidazione in denaro o in natura ("maquila"), temperatura della pasta, perdite per fase, costo per litro |
| Produttori di macchinari | PLC | Mori-Tem PLC 4.0 (ricette, report), Alfa Laval (automazione). Nessun gestionale vero e proprio |

## 3. Obblighi normativi che il software deve supportare

| Obbligo | Riferimento | Implicazioni per il prodotto |
|---|---|---|
| Registro telematico degli oli (RTO) sul SIAN | DM 23/12/2013; Reg. UE 2022/2105 art. 5; guida AGEA v6 | Un registro per stabilimento. Nel conto terzi lo tiene il frantoio che esegue la molitura. Le quantità sono in **kg** (litri solo per il confezionato). Ogni movimento ha codice operazione, controparte (CF/CUAA), serbatoio o lotto, categoria, origine, flag bio/a freddo e documento giustificativo |
| Termini di registrazione | DM 23/12/2013 art. 5 c.4 | Entro il 6° giorno successivo, festivi compresi. Il decreto **DAO** annunciato il 9/10/2026 dovrebbe portare il termine a 3 giorni dalla campagna 2027/28 **(da verificare)**. Il termine va quindi configurabile |
| Canali verso il SIAN | guida AGEA v6 §10 | Portale; upload dei file **ANAGFCTO / ANAGSILO / OPERREGI** (specifica S-AGE-ABAA-C3-11002); web service in cooperazione applicativa (specifiche **da verificare**) |
| Campagna di commercializzazione SIAN | DM 2009/2013 | Dal 1/7 al 30/6. È distinta dalla "campagna di raccolta" che compare in etichetta |
| Classificazione dell'olio "in attesa" | Circ. ICQRF 0316321 del 10/07/2025 | Codice O0 con scadenze. Olio prodotto entro il 31/12: classificare entro il 10/1 e registrare entro il 16/1. Gennaio: 10/2 e 16/2. Dal 1/2: entro 6 giorni dalla molitura. Serve uno scadenzario con avvisi |
| Serbatoi | DM 23/12/2013 art. 5-bis; D.Lgs. 103/2016 art. 8 | Ogni recipiente censito con codice e capacità in kg, cartello con categoria e origine. Sanzioni da 500 a 3.000 € |
| Sansa nel registro | guida AGEA v6 §6.2.6, §8.12 | Percentuale di sansa dichiarata per stabilimento; uscite con codici G3/G4/G5/G9 |
| Commercianti di olive | L. 206/2023 art. 9; DM 18/09/2024 | Registrazione entro 6 ore dalla cessione da parte dell'olivicoltore; orario riportato nelle note. Serve per il conto proprio |
| Fascicolo aziendale dei produttori | L. 9/2013 art. 16 c. 3 e 3-bis (comma aggiunto dalla L. 154/2016); DM 10/11/2009 art. 7 | Il CUAA del produttore deve esistere prima della molitura. Esonero solo per l'olio destinato esclusivamente all'autoconsumo, fino a **350 kg per campagna** (il DM del 2013 e la guida SIAN dicono ancora 200 kg: prevale la legge). Il frantoio che registra olive o olio di un produttore senza fascicolo rischia 500–3.000 €. Vedi [docs/specs/fase-2-pagamenti-e-limiti.md](specs/fase-2-pagamenti-e-limiti.md) §1 |
| Estratto / prima spremitura a freddo | Reg. UE 2022/2104 art. 10; Reg. 2022/2105 art. 5(2) | Temperatura sotto i 27 °C. Comunicazione preventiva al SIAN. Il requisito si perde con le miscele. Servono registrazioni documentabili, anche automatiche |
| Etichettatura | Reg. UE 2022/2104; L. 9/2013; Reg. UE 1169/2011 | Origine obbligatoria; annata solo se l'olio è 100% di quella raccolta; campagna di raccolta in etichetta; lotto e TMC |
| Tracciabilità e igiene | Reg. CE 178/2002 art. 18; Reg. CE 852/2004 | Catena olive → olio → serbatoio → vendita (un passo indietro e uno avanti); piano HACCP |
| Fatturazione elettronica | normativa SdI; provv. AdE 8/3/2024 | Gli acquisti da produttori in esonero (art. 34 c.6 DPR 633/72) richiedono l'autofattura del cessionario. Per gli esonerati serve codice destinatario o PEC **(da verificare)**. Dal 1/1/2027 entra in vigore il testo unico IVA (D.Lgs. 10/2026), quindi i riferimenti normativi nei modelli vanno parametrizzati |
| Molenda e IVA sulla molitura | DPR 633/72 | Trattamento della molenda come permuta e aliquota del servizio **da verificare con il commercialista** |
| Corrispettivi | art. 2 D.Lgs. 127/2015; collegamento POS-RT (L. Bilancio 2025) | Documento commerciale tramite RT per privati e vendite al dettaglio. L'applicabilità alla molitura per privati è **da verificare** |
| Acque di vegetazione e sanse umide | L. 574/1996; DM 6/7/2005; norme regionali | Comunicazione al Sindaco almeno 30 giorni prima dello spandimento. Acque: 50 m³/ha/anno (impianto tradizionale) o 80 (continuo). Stoccaggio massimo 30 giorni. Dati catastali dei terreni |
| Sansa a biogas / rifiuti | decreto 7/8/2024 **(fonte secondaria)**; RENTRI | Dichiarazioni di sostenibilità per lotto; FIR digitale solo se la sansa è gestita come rifiuto |
| Bilance | Dir. 2014/31/UE; DM 93/2017 | Verificazione periodica; la fonte del peso è l'indicatore certificato, quindi va conservato l'ID alibi della pesata |
| Privacy | Reg. UE 2016/679 | Mascheramento nelle viste pubbliche, retention, nessun dato personale nei canali in tempo reale |
| Da monitorare | MASAF / AGEA | DAO (tracciamento digitale, 3 giorni) e DAOP provvisorio, previsto entro dicembre 2026 |

## 4. Fasi

### Fase 1 — Stabilizzazione (in corso)
È il piano in 24 step. In sintesi:
1. fondamenta: build, test, CI, E2E isolati;
2. hotfix: paginazione, tara, privacy pubblica, clienti;
3. sicurezza: permessi, settings di produzione, interruttore SSO, ingest con token, websocket, link pubblici;
4. modello dati: `Campaign` minima (date di default 1/7-30/6), contatori, audit, partita con N pesate, integrità delle pesate;
5. servizio transazionale della coda;
6. ricavi, ripristino della UI, deploy di produzione e backup, pulizia.

Il dettaglio dei bug è in [audit/2026-11-stato-progetto.md](audit/2026-11-stato-progetto.md).

### Fase 2 — Dominio core e tracciabilità (prerequisito del SIAN)
- **Campagna completa**: campagna SIAN, stagione operativa e campagna di raccolta; apertura e chiusura delle giacenze; report.
- **Stabilimento e serbatoi compatibili con il SIAN**: codice, capacità in kg, categoria, origine, flag, proprietario (conto terzi o conto proprio), vincoli di compatibilità (varietà, bio). Stampa dei cartelli art. 5-bis.
- **Provenienza su pesata e partita**: CUAA e fascicolo, catasto/UPO, cultivar, data e metodo di raccolta, bio/DOP/IGP.
- **Resa effettiva**: kg di olio, litri con densità configurabile, resa %, proposta automatica di sansa e acque; confronto con la resa attesa.
- **Lotti di olio**: dalla partita a serbatoio, restituzione o imbottigliamento, con travasi e giacenze. Lo storico è protetto.
- **Flussi conto terzi**: restituzione immediata o conto deposito, restituzioni parziali, olio ceduto al frantoio, **molenda** (pagamento in olio).
- **Qualità**: analisi per lotto e serbatoio (acidità, perossidi, K232/K270/ΔK, panel, polifenoli), archivio dei certificati, temperature di gramolatura per il "a freddo", flusso di classificazione (B2 → O0) con lo scadenzario ICQRF.
- **Clienti**: dedupe e merge; import legacy ACCDB/Excel con confidence e riconciliazione.
- **SSO**: OIDC riscritto con authlib e riattivato.

### Fase 3 — Documenti, incassi, fisco
- **Documenti**: ticket di pesata con ID alibi e QR più PIN (sostituisce l'anno di nascita nell'unlock), cedolino di molitura, DDT di restituzione olio e di cessione sansa. Formati PDF A4 e stampa termica.
- **Listino servizi**: molitura a q.le/kg/ora con minimo, lavaggio, defogliazione, stoccaggio, contenitori.
- **Incassi**: acconti, saldi, estratto conto del cliente, molenda valorizzata, chiusura di cassa.
- **Fatturazione elettronica SDI tramite intermediario accreditato** (API): molitura, vendita olio, acquisto olive con autofattura per gli esonerati, note di credito, fatturazione differita o di fine campagna. In anagrafica: codice destinatario/PEC e regime fiscale. Riferimenti normativi parametrizzati in vista del testo unico IVA dal 2027.
- **Corrispettivi**: tramite RT per privati e spaccio.

### Fase 4 — Registro SIAN e sottoprodotti
- **Motore SIAN**:
  - eventi di dominio → righe di registro, con tabella dei codici operazione versionata;
  - generazione di ANAGFCTO/ANAGSILO/OPERREGI con validazione e simulazione;
  - scadenzario configurabile (6 giorni, poi 3 col DAO);
  - riconciliazione delle giacenze per serbatoio;
  - poi il web service in cooperazione applicativa.
- **Sottoprodotti**: percentuale di sansa per stabilimento; uscite con i codici G; giacenze di sansa, acque e nocciolino; destinazioni (sansificio, biogas con dichiarazioni, spandimento); piano di spandimento regionale (terreni, m³/ha, comunicazione al Sindaco); RENTRI solo se gestiti come rifiuto.
- **HACCP**: registri e sonda di temperatura sulla gramola.
- **Normativa in arrivo**: predisposizione per DAO e DAOP quando saranno pubblicate le specifiche.

### Fase 5 — Commerciale, cooperativa, canali
- **Notifiche ai clienti** via SMS, WhatsApp ed email (in coda, in lavorazione, olio pronto con resa, documento disponibile), con template e consenso GDPR. L'endpoint esiste già ma non ha UI.
- **Prenotazione online** tramite link o QR, che alimenta coda e capienza; portale cliente con stato della partita e documenti.
- **Imbottigliamento**: distinta base, lotti confezionati, etichette (origine, campagna di raccolta, TMC), magazzino dei prodotti finiti.
- **Conto proprio**: acquisto olive (con la regola delle 6 ore per i commercianti), contratti, vendita sfuso.
- **Cooperativa**: soci, quote, conferimenti, liquidazione per kg/resa/qualità, anticipi, ristorni.
- **Analisi**: report di campagna (rese per cultivar e comune, confronto tra campagne) e margine per partita.
- **Integrazioni**: PLC e Industria 4.0 (OPC-UA/Modbus); e-commerce e multi-sede facoltativi.

## 5. Decisioni aperte
- Intermediario SDI da usare (API di un provider accreditato) e politica di conservazione.
- Accreditamento al web service SIAN o solo upload dei file.
- Trattamento IVA di molenda e molitura e applicabilità dei corrispettivi alla molitura per privati: serve il commercialista.
- Regione di riferimento per lo spandimento: le regole sono regionali.

## 6. Fonti primarie
- DM 23/12/2013 (registro telematico): <https://www.tuttocamere.it/files/agricol/2013_12_23.pdf>
- Guida AGEA registro olio v6: <https://www.sian.it/documents-apigw/documents/1059948/1060018/Guida_rapida_registro_olio_v6.pdf/297e0552-06c6-b910-5e1f-884195618f0a>
- SIAN, cooperazione applicativa: <https://pre-esercizio.sian.it/portale/avvisi/registro-telematico-dell-olio-d-oliva-accesso-in-cooperazione-applicativa>
- Circolare ICQRF olio in attesa di classificazione (10/07/2025): <https://static.tecnichenuove.it/olivoeolio/2025/09/CIRCOLARE-icqrf-olio-in-attesa-di-classificazione.pdf>
- DM 18/09/2024 (commercianti di olive): <https://saappianmonitorprod001.blob.core.windows.net/documentiprod/Decreti/5748.pdf>
- MASAF, annuncio DAO: <https://www.masaf.gov.it/lollobrigida-olio-d-oliva-arriva-il-DAO>
- Reg. UE 2022/2104: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32022R2104>
- Reg. UE 2022/2105: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32022R2105>
- L. 574/1996: <https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1996-11-11;574>
- Guida tecnica spandimento, Regione Campania: <https://agricoltura.regione.campania.it/reflui_oleari/guida-tecnica.pdf>
- AdE, soggetti esonerati dalla fatturazione elettronica: <https://www.agenziaentrate.gov.it/portale/aree-tematiche/fatturazione-elettronica/guida-fatturazione-elettronica/la-fattura-elettronica/chi-e-esonerato-fe>
- D.Lgs. 10/2026 (testo unico IVA): <https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026-01-19;10>
- DM 93/2017 (metrologia legale): <https://www.normattiva.it/eli/stato/DECRETO/2017/04/21/93/CONSOLIDATED/20200218>

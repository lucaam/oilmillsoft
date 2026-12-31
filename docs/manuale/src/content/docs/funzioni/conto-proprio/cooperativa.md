---
title: Cooperativa
description: Accendere le funzioni della cooperativa, capire conferimento e servizio del socio, chi può fare cosa nella pagina Soci.
sidebar:
  order: 10
---
<!-- uc: UC-COO-01, UC-COO-02, UC-COO-03, UC-COO-04 -->


La pagina **Soci** raccoglie le funzioni del frantoio che lavora come cooperativa: il libro soci con le quote, i conferimenti delle olive dei soci, le liquidazioni con acconti e saldo, i ristorni e la prevalenza mutualistica. La usano gli amministratori; il personale d'ufficio vede solo i conferimenti.

Dal menu, in **Amministrazione**, apri **Soci**.

Le funzioni partono spente: finché restano spente la pagina mostra solo l'avviso **Funzioni della cooperativa spente** e il frantoio lavora come impresa. Le pagine di dettaglio:

- [Libro soci e quote](/manuale/funzioni/conto-proprio/cooperativa-soci/): ammissione, uscita, documenti, capitale sottoscritto e versato;
- [Conferimenti, impegni e prevalenza](/manuale/funzioni/conto-proprio/cooperativa-conferimenti/): le olive dei soci che diventano della cooperativa;
- [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/): piano con i prezzi deliberati, acconti, saldi, pagamenti e fattura per conto del socio;
- [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/): delibera dell'assemblea, riparto, parte a capitale, ritenuta.

<!-- screenshot: cooperative-spenta | /cooperative | admin | La pagina Soci con le funzioni della cooperativa spente -->

![La pagina Soci con le funzioni della cooperativa spente](../../../../assets/screenshot/cooperative-spenta.png)

## Chi può fare cosa

La pagina è aperta a **Superuser**, **Amministratore** e **Ufficio**. **Tablet**, **Mulettista** e **Visualizzatore** non la vedono.

Il libro soci e le liquidazioni contengono dati personali ed economici dei soci: sono solo degli amministratori, anche in sola lettura.

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Aprire la pagina **Soci** e vedere se la cooperativa è accesa | sì | sì | sì |
| Vedere e registrare i conferimenti della campagna (scheda **Conferimenti**) | sì | sì | sì |
| Scegliere conferimento o servizio sulla pesata di un socio (pagina **Pesate**) | sì | sì | sì |
| Vedere il valore liquidato dei conferimenti e la prevalenza; registrare e modificare gli impegni | sì | sì | no |
| Libro soci: leggere, ammettere, registrare l'uscita, archiviare i documenti (schede **Libro soci** e **Quote**) | sì | sì | no |
| Liquidazioni: piani, acconti, approvazione, pagamenti ai soci, fattura per conto del socio, prospetto | sì | sì | no |
| Ristorni: registrare, ripartire, approvare | sì | sì | no |
| Pagare o stornare un pagamento a un socio dalla pagina **Acquisti** | sì | sì | no |
| Cambiare le regole della cooperativa (**Regole amministrative**, scheda **Cooperativa**) | sì | sì | no |

Le schede che un ruolo non può usare non compaiono. Per il personale d'ufficio la pagina mostra solo **Conferimenti**.

:::note
Ogni operazione della pagina richiede la connessione al server: nessuna si mette in coda senza rete. Vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/).
:::

## Accendere le funzioni della cooperativa

Serve un amministratore.

1. Dal menu, in **Sistema**, apri **Regole amministrative**.
2. Apri la scheda **Cooperativa**.
3. In **Funzioni della cooperativa** scegli **Accese**.
4. Compila le altre regole (vedi [Le regole della cooperativa](#le-regole-della-cooperativa)), in particolare i valori dello statuto per le quote.
5. Premi **Salva**. Compare **Regole della cooperativa salvate.**

Dalla pagina **Soci** spenta, un amministratore arriva alle regole anche con **Apri le Regole amministrative**.

Con le funzioni accese la pagina mostra le schede e il campo **Campagna**: scegli la campagna di cui vuoi vedere conferimenti, liquidazioni e ristorni. Il programma propone la campagna in corso.

:::caution
Rispegnere le funzioni non cancella nulla: soci, conferimenti e liquidazioni restano, ma la pagina torna a mostrare solo l'avviso e ogni scrittura viene rifiutata con **Le funzioni della cooperativa sono spente (Regole amministrative, Cooperativa).**
:::

## Conferimento o servizio

Un socio può consegnare le olive in due modi:

- **Conferimento**: le olive diventano della cooperativa, che le molisce come proprie e liquida al socio il loro valore. Nel [registro SIAN](/manuale/funzioni/sian/registro/) è un A1 con il socio come controparte, poi il B3 alla molitura della partita del frantoio.
- **Servizio**: molitura conto terzi al prezzo socio del [listino](/manuale/funzioni/clienti-e-pagamenti/listino/). Il socio riprende il suo olio; nel registro restano T0A e T0B come per ogni cliente.

Alla convalida della pesata il programma decide quale dei due, per un socio attivo nel giorno della pesata:

1. vale la scelta fatta su quella pesata prima della convalida: **Conferimento** o **Servizio** in **Consegna del socio**. Anche **Conto terzi** in **Le olive sono**, salvato con **Salva il conto**, fa della consegna un servizio;
2. altrimenti vale la **Consegna** dell'impegno del socio per la campagna (vedi [impegni](/manuale/funzioni/conto-proprio/cooperativa-conferimenti/#impegni-di-conferimento)), se non è **Come le regole**;
3. altrimenti vale la regola **Consegna predefinita del socio**: **Conferimento**, se un amministratore non l'ha cambiata.

Senza una scelta sulla pesata, quando l'impegno o la regola dicono **Servizio**, una pesata salvata come **Conto proprio** diventa un acquisto del frantoio, non un conferimento. Una pesata già messa in una partita, o di un socio non attivo nel giorno della pesata, non segue la consegna predefinita.

Un cliente che non è socio non conferisce mai: le sue olive comprate dal frantoio sono un acquisto, vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

### Controllare prima della convalida

Prima di convalidare, nella scheda della pesata la sezione **Conto della consegna** dice cosa diventerà, per esempio "Socio n. 12: alla convalida sarà un conferimento (A1).", e da dove viene la scelta: **Scelta per questa pesata.**, **Dall'impegno del socio per la campagna.** oppure **Dalla regola della cooperativa: cambia il codice SIAN.** Per un socio non attivo nel giorno della pesata aggiunge **Il socio non è attivo alla data della pesata.** Controllalo prima di convalidare: la convalida fissa il codice SIAN della consegna.

### Scegliere conferimento o servizio per una pesata

1. Dal menu, in **Lavorazione**, apri **Pesate** e apri la pesata del socio, non ancora convalidata e fuori da una partita.
2. Nella sezione **Conto della consegna**, in **Consegna del socio**, premi **Conferimento** oppure **Servizio**.

La scelta si salva subito. Compare "Pesata #…: conferimento alla cooperativa" oppure "Pesata #…: servizio conto terzi", e il conto segue: **Conto proprio** per il conferimento, **Conto terzi** per il servizio. La sezione dice ora, per esempio, "Socio n. …: alla convalida sarà un servizio conto terzi (T0A/T0B)." con **Scelta per questa pesata.** Il pulsante della scelta salvata resta spento. Serve la rete.

**Conferimento** vale solo per un socio attivo nel giorno della pesata: per un socio non attivo il programma risponde "Il socio non è attivo alla data.".

Dopo **Servizio**, per tornare a quello che dicono l'impegno o la regola, in **Le olive sono** scegli **Conto proprio** e premi **Salva il conto**.

Se cambi il cliente della pesata, la scelta fatta per il cliente di prima si azzera: una pesata con **Conferimento** torna **Conto terzi**. Per il nuovo cliente valgono il suo impegno o la regola, come per una pesata senza scelta. Controlla di nuovo la sezione prima di convalidare.
<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 24): al cambio di cliente un conferimento scelto torna conto terzi (services/cooperative.py:726-735, on_customer_changed). -->

<!-- screenshot: cooperative-controlli-pesata | /weighings | admin | Conto della consegna di un socio prima della convalida -->

![Conto della consegna di un socio prima della convalida](../../../../assets/screenshot/cooperative-controlli-pesata.png)

## Le regole della cooperativa

Si trovano in **Regole amministrative**, scheda **Cooperativa**. Le modifica un amministratore; vedi anche [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

| Regola | Predefinito | Cosa decide |
|---|---|---|
| **Funzioni della cooperativa** | **Spente** | Accese, la pagina **Soci** mostra libro soci, conferimenti, liquidazioni e ristorni. |
| **Consegna predefinita del socio** | **Conferimento** | Cosa diventa la consegna del socio quando né la pesata né l'impegno lo dicono: **Conferimento** (A1, poi B3) o **Servizio (conto terzi)** al prezzo socio. |
| **Fattura del conferimento** | **La cooperativa per conto del socio** | Chi emette la fattura di ogni versamento al socio: la cooperativa per suo conto, oppure **La emette il socio**. |
| **Valore nominale della quota** | vuoto | Dallo statuto; vuoto se non previsto. Con il valore, una sottoscrizione vale quote × valore nominale. |
| **Capitale minimo del socio**, **Capitale massimo del socio** | vuoti | Dallo statuto: fuori dai limiti la registrazione delle quote chiede una conferma. Nessun valore di legge è precaricato. |
| **Rapporto massimo degli acconti** | 0,80 | Quota del valore stimato oltre la quale un acconto chiede una conferma (0,80 = 80 %). |
| **Ritenuta sui ristorni a capitale** | **No** | Applica la ritenuta facoltativa alla parte a capitale dei ristorni, per i soci confermati nel libro soci. L'aliquota (12,50 %) è tra le soglie normative: su **Sì** sotto il campo compaiono l'aliquota in vigore, da quando vale e la sua fonte; su **No** compare «Facoltativa, sulla parte a capitale dei soci persone fisiche: accesa, mostra l'aliquota in vigore.». |
| **Soglia di prevalenza** | 0,50 | Sotto questo rapporto tra conferimenti dei soci e prodotti acquisiti compare un avviso (0,50 = 50 %). |
| **Mese di inizio dell'esercizio sociale** | 7 | Da 1 a 12, dal giorno 1: il periodo della prevalenza e della nota sulla deduzione dei ristorni. Il 7 fa coincidere l'esercizio con la campagna (1/7-30/6). |
| **IVA del prezzo deliberato** | **Imponibile, IVA in aggiunta** | Se il prezzo che delibera la cooperativa è un imponibile (al socio si paga anche l'IVA) o è **IVA compresa** (la fattura la scorpora). |
| **Regime IVA della cooperativa** | **Non indicato** | **Regime speciale** (art. 34 del DPR 633/72) o **Regime ordinario**: decide l'aliquota della fattura per conto del socio in regime speciale. |

Il programma controlla che il minimo non superi il massimo e che il valore nominale non superi il massimo.

## Regole e controlli

- **Il conferimento trasferisce la proprietà.** La guida SIAN (guida rapida al registro olio v6, p. 63) definisce il conferimento come la cessione delle olive al frantoio cooperativo, "che ne acquisisce la piena titolarità": le lavora come proprie e vende l'olio a proprio nome. Per questo è un A1 e poi un B3. Se invece la cooperativa molisce per il socio che riprende l'olio, è conto terzi (T0A/T0B).
- **Le scritture richiedono le funzioni accese.** Le letture restano disponibili anche dopo averle spente; ogni scrittura viene rifiutata.
- **Due scelte IVA sono del commercialista.** **IVA del prezzo deliberato** e **Regime IVA della cooperativa** sono marcate da verificare: i valori predefiniti (prezzo imponibile con l'IVA aggiunta e pagata al socio, regime non indicato) sono scelte provvisorie, in attesa della risposta del commercialista. Con **Non indicato** il programma applica la percentuale di compensazione al socio in regime speciale e lo segnala con **Regime IVA della cooperativa non indicato: si applica la compensazione, da verificare con il commercialista.** Dettagli in [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/#iva-della-fattura-per-conto-del-socio).
- **I nomi dei soci non escono dalla pagina.** Registro delle attività ed eventi in tempo reale riportano numeri di socio, importi e codici, mai nomi o codici fiscali. Gli eventi della cooperativa nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) li vedono solo gli amministratori, tranne quelli dei conferimenti che anche l'**Ufficio** registra e legge: **Conferimento registrato** e **Conferimento o servizio scelto sulla pesata**. Liquidazioni, saldi, ristorni, ritenute e fatture dei soci restano degli amministratori.

## Problemi frequenti

**La pagina mostra solo "Funzioni della cooperativa spente".** Le funzioni sono spente. Chiedi a un amministratore di accenderle in **Regole amministrative**, scheda **Cooperativa**.

**Vedo solo la scheda Conferimenti.** Entri con il ruolo **Ufficio**: libro soci, quote, liquidazioni e ristorni sono degli amministratori.

**La pesata di un socio è diventata un conferimento ma doveva essere un servizio.** Sulla pesata non è stato scelto **Servizio**, il socio non aveva un impegno con **Consegna** **Servizio** e la regola **Consegna predefinita del socio** è su **Conferimento**. Prima della convalida, in **Consegna del socio**, scegli **Servizio** (vedi [Scegliere conferimento o servizio per una pesata](#scegliere-conferimento-o-servizio-per-una-pesata)). Dopo la convalida il codice SIAN è fissato: chiedi a un amministratore come correggere.
<!-- DA VERIFICARE: come si corregge un conferimento convalidato al posto di un servizio (da A1 a T0A) è una domanda aperta all'ICQRF (docs/specs/revisione-dominio-ondata-h.md, "Domande"); non c'è una funzione dedicata. -->

**"Il socio non è attivo alla data."** Hai scelto **Conferimento** sulla pesata di un socio uscito, o non ancora ammesso, nel giorno della pesata. Conferisce solo un socio attivo: scegli **Servizio**, oppure lascia **Conto proprio** perché la consegna diventi un acquisto.

**"Non è un socio: la consegna si registra come acquisto."** Il cliente non è nel libro soci, oppure non è attivo alla data. Ammettilo prima, oppure registra la consegna come acquisto in [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).

## Vedi anche

- [Libro soci e quote](/manuale/funzioni/conto-proprio/cooperativa-soci/)
- [Conferimenti, impegni e prevalenza](/manuale/funzioni/conto-proprio/cooperativa-conferimenti/)
- [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/)
- [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/)
- [Acquisti](/manuale/funzioni/conto-proprio/acquisti/): assunzioni, partite proprie e pagamenti, che la cooperativa usa per i soci
- [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Glossario](/manuale/riferimento/glossario/)

---
title: Soglie normative
description: I valori di legge che il programma applica (contante, autoconsumo, termini SIAN, termini di pagamento, «a freddo», spandimento, fatture), con fonte e data, e come registrarne una nuova versione.
sidebar:
  order: 5
---
<!-- uc: UC-CTR-04 -->


Le soglie normative sono i valori fissati dalla legge che il programma usa nei controlli: il limite del contante, i 350 kg di autoconsumo senza fascicolo, i 6 giorni per la registrazione SIAN e gli altri dell'elenco sotto. Ogni soglia ha un valore, una fonte e una data da cui vale. Quando la legge cambia non si corregge il valore: si aggiunge una nuova versione con la sua data, così le operazioni passate restano controllate con il valore del loro giorno.

Le soglie sono nella pagina **Regole amministrative**, scheda **Conformità**, riquadro **Soglie di legge**. Dal menu, in **Sistema**, apri **Regole amministrative**, poi la scheda **Conformità**.

<!-- screenshot: thresholds-tabella | /admin_policies | admin | Il riquadro Soglie di legge con le versioni in vigore -->

![Il riquadro Soglie di legge con le versioni in vigore](../../../assets/screenshot/thresholds-tabella.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere le soglie e le loro versioni | sì | sì | — | — | — | — |
| Aggiungere una nuova versione datata (**Nuova versione**) | sì | sì | — | — | — | — |
| Dare il primo valore a una percentuale **Da impostare** (**Imposta il valore**) | sì | sì | — | — | — | — |
| Correggere fonte e note di una versione (**Correggi**) | sì | — | — | — | — | — |
| Correggere il valore di una versione **Futura** (**Correggi**) | sì | — | — | — | — | — |

Il valore di una versione già in vigore, o superata, non si corregge: si crea una nuova versione.

## Leggere il riquadro

| Colonna | Contenuto |
|---|---|
| **Soglia** | Il nome della soglia. |
| **Valore** | Il valore con l'unità, per esempio «5000 €», «30 giorni», «4 %», «12 mesi», «8 °C», «170 m³/ha». Per una soglia **Da impostare**, un trattino. |
| **Validità** | "dal" la data di inizio, oppure l'intervallo quando la versione ha una fine: una versione finisce il giorno prima della versione che la segue, e l'ultima resta senza fine. Per una soglia **Da impostare**, un trattino. |
| **Stato** | **In vigore**: la versione applicata oggi. **Futura**: inizia dopo oggi. **Superata**: sostituita da una versione più recente. **Da impostare**: una soglia senza nessuna versione, in testa all'elenco (vedi [Impostare una percentuale di compensazione](#impostare-una-percentuale-di-compensazione)). |
| **Fonte** | Il riferimento normativo, con il link alla fonte ufficiale quando c'è. |

La versione in vigore in un giorno è quella con la data di inizio più recente non successiva a quel giorno. Il programma la cerca con la data dell'operazione: un incasso del 10 marzo usa il limite del contante in vigore il 10 marzo.

## Registrare una nuova versione

1. Seleziona **Nuova versione**. Si apre **Nuova versione di una soglia**.
2. Scegli la **Soglia** dall'elenco.
3. Scrivi il **Valore**, con al massimo quattro decimali.
4. Scegli la data **In vigore dal**.
5. Se la data è già passata, scrivi il **Motivo della data passata**, da 10 a 300 caratteri, per esempio "Legge pubblicata il 2 marzo, registrata in ritardo". Non inserire dati personali.
6. Compila **Titolo della fonte** (per esempio "D.Lgs. 231/2007 art. 49 c. 3-bis") e, se c'è, **Indirizzo della fonte**, un link http o https. Le **Note** sono facoltative.
7. Seleziona **Salva**. Compare "Nuova versione salvata." e la tabella si aggiorna.

La versione che precede la nuova, in vigore o futura, finisce il giorno prima della nuova data: la
sua **Validità** diventa un intervallo. Se la nuova data cade fra due versioni esistenti, la nuova
finisce il giorno prima di quella successiva. La chiusura resta nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/), come **Soglia normativa
modificata**.

L'unità e il periodo vengono dalle versioni precedenti della stessa soglia: non si scelgono.
L'elenco **Soglia** propone le soglie che hanno già almeno una versione e quelle **Da impostare**.

:::caution
Una versione con una data passata cambia i controlli da quel giorno in poi, anche per le operazioni già registrate che il programma ricontrolla (per esempio la posizione di autoconsumo di un cliente). Per questo chiede il motivo, che resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione) insieme al segno «retroattiva» e a chi ha creato la versione. Il registro non cancella mai questi eventi in automatico.
:::

Il programma rifiuta la versione quando:
- esiste già una versione della stessa soglia con la stessa data: "Esiste già una versione di questa soglia con la stessa data.";
- manca il valore o la data, o il valore è negativo;
- la data è passata e il motivo manca o è fuori dai 10-300 caratteri;
- per una soglia **Da impostare**, il valore non è maggiore di 0 e al massimo 100, oppure mancano **Titolo della fonte** o **Indirizzo della fonte**.

## Impostare una percentuale di compensazione

Le percentuali di compensazione dell'olio (`AGRI_COMPENSATION_OLIVE_OIL`) e delle olive (`AGRI_COMPENSATION_OLIVES`) servono alle autofatture verso i produttori agricoli esonerati (DPR 633/72 art. 34 c. 6) e alle fatture per conto dei soci della cooperativa. All'installazione non hanno un valore: il valore lo indica il commercialista. Finché non ne hanno uno, compaiono in testa al riquadro con lo stato **Da impostare**.

1. Sulla riga della percentuale premi **Imposta il valore**. Si apre **Nuova versione di una soglia**, con la **Soglia** già scelta.
2. Scrivi il **Valore**: una percentuale maggiore di 0 e al massimo 100.
3. Scegli la data **In vigore dal**. Se è già passata, scrivi il **Motivo della data passata**.
4. Compila **Titolo della fonte** e **Indirizzo della fonte**: per queste due soglie sono obbligatori, perché il valore non viene dall'installazione e la fonte è il riscontro di chi lo controllerà.
5. Seleziona **Salva**. Compare "Nuova versione salvata." e la riga diventa una versione come le altre.

Finché nessuna versione è in vigore alla data del documento, l'autofattura si ferma con "Percentuale di compensazione da impostare: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge)." e la fattura per conto del socio con "Manca la percentuale di compensazione delle olive: la inserisce un amministratore in Regole amministrative, scheda Conformità (Soglie di legge).".

## Correggere una versione

Solo il **Superuser**. Serve per un errore di battitura: una legge nuova si registra sempre con una
nuova versione.

1. Nella riga della versione premi **Correggi**. Si apre **Correggi la soglia: …**, con la data da
   cui la versione vale.
2. Correggi il **Valore**, solo se la versione è **Futura**. Per una versione in vigore o superata
   il campo è bloccato e dice "Già in vigore: per un valore nuovo crea una nuova versione."
3. Correggi, se serve, **Titolo della fonte**, **Indirizzo della fonte** e **Note**.
4. Premi **Salva**: il pulsante si attiva solo se hai cambiato qualcosa. Compare "Soglia corretta" e
   la tabella si aggiorna.

<!-- screenshot: admin-policies-correggi-soglia | /admin_policies | superuser | La finestra Correggi la soglia di una versione futura, con il valore modificabile -->

![La finestra Correggi la soglia di una versione futura, con il valore modificabile](../../../assets/screenshot/admin-policies-correggi-soglia.png)

La data di inizio non si corregge dalla pagina, e nemmeno quella di fine, che viene dalla versione
successiva. Il programma salva solo i campi che hai cambiato; se
ne rifiuta uno, il motivo compare sotto il campo. Chi ha corretto e quali campi restano nel
[Registro attività](/manuale/funzioni/controllo/registro-attivita/). Serve la rete.

## Le soglie

Valori caricati all'installazione. Dove la fonte dice "da verificare", il valore o la data attende la conferma di un consulente.

| Soglia | Valore | Dal | Fonte | Cosa controlla |
|---|---|---|---|---|
| **Limite del contante** (`CASH_LIMIT`) | 5.000 € | 1/1/2023 | D.Lgs. 231/2007 art. 49 c. 3-bis | Un incasso in contanti, o il contante su una sola partita, pari o superiore al limite è rifiutato: incassi dei clienti, vendite di sottoprodotti, banco, pagamenti ai fornitori. Più contanti dello stesso cliente nella finestra dei contanti frazionati chiedono una conferma. I riepiloghi di pagamento non propongono il contante quando il totale aperto raggiunge il limite. |
| **Autoconsumo senza fascicolo** (`FASCICOLO_SELF_USE_MAX`) | 350 kg per campagna | 25/8/2016 (data da verificare) | L. 9/2013 art. 16 c. 3-bis | Oltre questa quantità di olio per produttore e campagna serve il fascicolo aziendale. Il **Tetto del frantoio** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/) può solo abbassarla. Vedi [Autoconsumo](/manuale/funzioni/sian/autoconsumo/). |
| **Registrazioni mensili** (`MONTHLY_REG_MAX`) | 700 kg per campagna | 1/1/2014 (valore e data da verificare) | DM 23/12/2013 art. 5 c. 5 | La soglia dell'annotazione mensile degli olivicoltori, nella posizione di autoconsumo. |
| **Volume d'affari dei produttori esonerati** (`AGRI_EXEMPT_TURNOVER`) | 7.000 € l'anno | 1/1/2014 | DPR 633/72 art. 34 c. 6 | Il limite del regime di esonero dei produttori agricoli (dal 2027 TU IVA art. 133 c. 5). È solo un riferimento: nessun controllo del programma lo legge. |
| **Termine di registrazione SIAN** (`SIAN_REG_DAYS`) | 6 giorni | 1/1/2014 | DM 23/12/2013 art. 5 c. 4 | Il termine per registrare un'operazione nel registro telematico. Oltre, la registrazione è tardiva e chiede un motivo. Vedi [Registro SIAN](/manuale/funzioni/sian/registro/). |
| **Termine di registrazione SIAN senza banda larga** (`SIAN_REG_DAYS_NO_BROADBAND`) | 7 giorni | 1/1/2014 | Guida SIAN v6 §7.3 | Lo stesso termine per i frantoi in zona senza banda larga, se la scheda **Giacenze** lo dice. |
| **Termini di pagamento tra imprese** (`B2B_TERMS_DAYS`) | 30 giorni | 1/1/2013 | D.Lgs. 231/2002 art. 4 c. 2 | Il termine di legge in assenza di accordo. È solo un riferimento: nessun controllo del programma lo legge. Il termine applicato ai crediti è **Giorni per le imprese** della scheda **Crediti e incassi**. |
| **Termini di pagamento concordati** (`B2B_TERMS_AGREEMENT_OVER`) | 60 giorni | 1/1/2013 | D.Lgs. 231/2002 art. 4 c. 3 | Un termine più lungo per un'impresa richiede l'accordo scritto, con la sua nota. |
| **Aliquota IVA predefinita** (`DEFAULT_VAT_RATE`) | 4 % | 1/1/1973 | DPR 633/72 art. 16 c. 3 | L'aliquota delle voci di listino senza aliquota propria quando i prezzi sono IVA esclusa. Da confermare con il commercialista. |
| **Temperatura massima dell'estrazione a freddo** (`COLD_EXTRACTION_MAX_C`) | 27,0 °C | 24/11/2022 | Reg. delegato (UE) 2022/2104 art. 10 | Il limite di temperatura per «estratto a freddo». Vedi [Qualità](/manuale/funzioni/molitura/qualita/). |
| **Spandimento delle acque di vegetazione, ciclo tradizionale** (`SPREADING_AV_TRADITIONAL_M3_HA`) | 50 m³/ha l'anno | 27/11/1996 | L. 574/1996 art. 2 | Acque di vegetazione da impianto tradizionale spandibili per ettaro. |
| **Spandimento delle acque di vegetazione, ciclo continuo** (`SPREADING_AV_CONTINUOUS_M3_HA`) | 80 m³/ha l'anno | 27/11/1996 | L. 574/1996 art. 2 | Lo stesso da impianto continuo. |
| **Preavviso della comunicazione di spandimento** (`SPREADING_NOTICE_LEAD_DAYS`) | 30 giorni | 27/11/1996 | L. 574/1996 art. 3 | Preavviso della comunicazione di spandimento. |
| **Stoccaggio massimo delle acque di vegetazione** (`AV_STORAGE_MAX_DAYS`) | 30 giorni | 27/11/1996 | L. 574/1996 art. 6 | Stoccaggio massimo delle acque di vegetazione; oltre (o oltre il limite più stretto della regione) si apre il punto «Acque stoccate oltre il limite». Vedi [Sansa e acque](/manuale/funzioni/sottoprodotti/sansa-e-acque/). |
| **Termine di emissione della fattura** (`INVOICE_ISSUE_DAYS`) | 12 giorni | 1/7/2019 | DPR 633/72 art. 21 c. 4 | Il termine di emissione della fattura immediata. Vedi [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/). |
| **Giorno della fattura differita** (`DEFERRED_INVOICE_DAY`) | 15 | 1/1/2019 | DPR 633/72 art. 21 c. 4 lett. a) | Il giorno del mese successivo entro cui emettere la fattura differita. |
| **Soglia dell'imposta di bollo** (`BOLLO_THRESHOLD`) | 77,47 € | 1/1/2019 | DPR 642/1972, tariffa all. A, parte I, art. 13 | Oltre questo importo senza IVA si applica il bollo. |
| **Imposta di bollo** (`BOLLO_AMOUNT`) | 2,00 € | 1/1/2019 | DPR 642/1972, tariffa all. A, parte I, art. 13 | L'importo del bollo. |
| **Ore per il conferimento dei commercianti di olive** (`OLIVE_TRADER_DELIVERY_HOURS`) | 6 ore | 1/7/2025 | DM MASAF 18/9/2024 | Le ore entro cui il commerciante di olive consegna al frantoio: oltre è un avviso, mai un blocco. Vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/). |
| **Termine di pagamento dei prodotti agricoli deperibili** (`AGRI_PAYMENT_DAYS_PERISHABLE`) | 30 giorni | 11/8/2023 | D.Lgs. 198/2021 art. 4 c. 1 | Termine di pagamento delle olive deperibili. |
| **Termine di pagamento dei prodotti agricoli non deperibili** (`AGRI_PAYMENT_DAYS_NON_PERISHABLE`) | 60 giorni | 11/8/2023 | D.Lgs. 198/2021 art. 4 c. 1 | Termine di pagamento dei prodotti non deperibili. |
| **Maggiorazione degli interessi di mora agricoli** (`AGRI_LATE_PAYMENT_EXTRA_POINTS`) | 4 punti | 11/8/2023 | D.Lgs. 198/2021 art. 4 c. 2 | Maggiorazione degli interessi di mora. |
| **Durata minima dei contratti agricoli** (`AGRI_CONTRACT_MIN_MONTHS`) | 12 mesi | 14/7/2024 | D.Lgs. 198/2021 art. 3 c. 4 | Durata minima di un contratto di cessione. |
| **Altezza minima della dicitura d'origine in etichetta** (`LABEL_ORIGIN_MIN_X_HEIGHT_MM`) | 1,20 mm | 23/7/2016 | L. 9/2013 art. 1 c. 2 | Altezza minima dei caratteri dell'origine in etichetta: un'origine più piccola è rifiutata. Vedi [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/). |
| **Ritenuta sui ristorni dei soci** (`COOP_RISTORNO_WITHHOLDING_PERCENT`) | 12,50 % | 1/1/2021 e 1/1/2027 | DL 63/2002 art. 6 c. 2; dal 2027 TU imposte sui redditi art. 266 c. 2 | La ritenuta facoltativa sui ristorni a capitale dei soci persone fisiche. Vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/). |

Le percentuali di compensazione non sono in questo elenco: vedi [Impostare una percentuale di compensazione](#impostare-una-percentuale-di-compensazione).

Senza una soglia in vigore il programma non usa mai un valore di riserva: il controllo si ferma con l'errore "Soglia normativa ... non definita al ...". Per il contante vale la scelta prudente: senza soglia i riepiloghi di pagamento non propongono il contante.

## Problemi frequenti

**Un controllo usa ancora il valore vecchio.** La nuova versione ha una data futura (**Futura**), oppure l'operazione è di un giorno precedente alla nuova data.

**Ho sbagliato il valore di una versione appena creata.** Se è ancora **Futura**, il superuser la corregge con **Correggi** (vedi [Correggere una versione](#correggere-una-versione)). Se è già **In vigore**, crea una nuova versione con il valore giusto e la data di oggi.

**"La soglia è in vigore: per cambiarne il valore crea una nuova versione."** La versione è entrata in vigore mentre la correggevi, oppure il valore non era modificabile. Crea una nuova versione con il valore giusto.

**Non vedo Correggi.** Solo il superuser corregge le versioni. Un amministratore crea una nuova versione.

## Vedi anche

- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Registro attività](/manuale/funzioni/controllo/registro-attivita/)

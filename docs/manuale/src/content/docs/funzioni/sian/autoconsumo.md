---
title: Autoconsumo
description: L'olio di ogni produttore verso la soglia del fascicolo aziendale, il profilo di conformità del cliente, il DDT del cliente e il controllo all'avvio della molitura.
sidebar:
  order: 6
---
<!-- uc: UC-OLI-04 -->


Un produttore che tiene tutto l'olio per sé e per la famiglia (autoconsumo) non ha bisogno del
[fascicolo aziendale](/manuale/riferimento/glossario/) fino a 350 kg di olio per campagna
(L. 9/2013 art. 16 c. 3-bis). Oltre quella quantità, o se l'olio non è solo per autoconsumo, il
cliente deve costituire il fascicolo tramite un CAA prima della molitura.

La pagina **Autoconsumo** mostra, per ogni produttore e campagna, quanto olio ha ottenuto in
questo frantoio, quanto ne ha molito altrove e quanto ne otterrà dalle olive già conferite. Al
posto del file Excel tenuto a mano, il programma aggiorna i totali da solo e ferma la molitura
secondo le regole del frantoio. Dal menu, in **Amministrazione**, apri **Autoconsumo**.

La usa il personale d'ufficio. Gli operatori della coda incontrano il controllo all'avvio della
molitura; il mulettista può indicare il DDT del cliente sulle pesate.

<!-- screenshot: autoconsumo-elenco | /self_use | office | La vista Autoconsumo con lo stato dei clienti verso la soglia -->

![La vista Autoconsumo con lo stato dei clienti verso la soglia](../../../../assets/screenshot/autoconsumo-elenco.png)

## Chi può fare cosa

| Azione | **Superuser** | **Amministratore** | **Ufficio** | **Tablet** | **Mulettista** |
|---|---|---|---|---|---|
| Vedere la vista **Autoconsumo** ed esportare il CSV | Sì | Sì | Sì | No | No |
| Vedere e modificare il profilo di conformità di un cliente | Sì | Sì | Sì | No | No |
| Vedere i badge di conformità su pesate e coda | Sì | Sì | Sì | No | No |
| Avviare una molitura oltre la soglia con un motivo (regola **Chiedi un motivo, che resta nel Registro attività**) | Sì | Sì | Sì | Sì | No |
| Indicare il DDT del cliente su una pesata non validata | Sì | Sì | Sì | No | Sì |
| Correggere il DDT del cliente dopo la validazione | Sì | Sì | Sì | No | No |
| Correggere il DDT del cliente con la partita già in molitura | Sì | Sì | No | No | No |
| Cambiare tetto, preavviso, regola all'avvio e resa prudente | Sì | Sì | No | No | No |
| Creare una nuova versione di una soglia di legge | Sì | Sì | No | No | No |

Il **Visualizzatore** non ha accesso. La correzione dell'olio misurato segue la regola **Chi
corregge** (per impostazione predefinita gli amministratori): vedi [Molitura](/manuale/funzioni/molitura/molitura/).

## La vista Autoconsumo

La tabella ha una riga per cliente della campagna:

| Colonna | Cosa contiene |
|---|---|
| **Numero**, **Cliente** | Il cliente. Il badge **stesso CUAA** dice che altri clienti hanno lo stesso CUAA: i totali sono del produttore |
| **Stato** | **Fascicolo richiesto**, **Vicino alla soglia**, **In regola** oppure **Fascicolo presente** |
| **Caricato qui** | L'olio delle moliture completate in questo frantoio nella campagna, in kg |
| **Molito altrove** | L'olio dichiarato dal cliente per la campagna, molito in altri frantoi |
| **Previsione** | L'olio atteso dalle olive già conferite e non ancora molite |
| **Totale** | Caricato, molito altrove e previsione sommati, con la barra verso la soglia |
| **Residuo** | La soglia meno il totale; negativo oltre la soglia |
| **Destinazione**, **Fascicolo** | La destinazione dell'olio e il fascicolo aziendale del profilo del cliente |
| **Altri avvisi** | Gli altri codici di conformità (vedi sotto) |

Le colonne **Molito altrove**, **Residuo**, **Destinazione** e **Fascicolo** sono nascoste
per impostazione predefinita. Il **Totale** comprende comunque l'olio molito altrove, e lo
**Stato** nomina il fascicolo quando conta: **Fascicolo presente** oppure **Fascicolo richiesto**.
Per mostrarle premi **Colonne** e scegli quelle che ti servono.

Filtra per **Campagna**, **Stato**, **Fascicolo aziendale** e **Destinazione dell'olio**, oppure
cerca con **Cerca per numero o nome**. **Esporta CSV** scarica le righe filtrate: il file non
contiene codici fiscali né CUAA. **Apri la conformità** apre il profilo del cliente.

### Lo stato

Il programma valuta lo stato in quest'ordine:

1. **Fascicolo presente**: il fascicolo è **Presente** o **Verificato** per almeno un cliente con
   lo stesso CUAA;
2. **Fascicolo richiesto**: la destinazione non è solo autoconsumo (**Vendita del produttore**,
   **Venduto al frantoio**, **Mista**), oppure il totale supera la soglia;
3. **Vicino alla soglia**: il totale ha raggiunto il preavviso, per impostazione predefinita l'80 % della soglia;
4. **In regola**: negli altri casi.

### Gli altri avvisi

| Avviso | Quando compare |
|---|---|
| **Profilo da completare** | Il cliente ha una pesata validata nella campagna, ma destinazione o fascicolo non sono indicati |
| **Registro del cliente** | Il cliente vende l'olio sfuso: tiene il proprio registro SIAN |
| **Registrazioni mensili** | Il cliente vende il suo olio e ha superato i 700 kg della campagna |
| **Fascicolo da riconfermare** | Il fascicolo vale dalla campagna precedente: l'ufficio lo riconferma |
| **Profili del CUAA incoerenti** | I clienti con lo stesso CUAA hanno fascicolo o destinazione diversi |
| **Molenda senza fascicolo** | Il listino prevede la molenda e il produttore non ha il fascicolo |

Gli stessi avvisi compaiono come badge sui clienti nelle [Pesate](/manuale/funzioni/conferimento/pesate/)
e nella [Coda](/manuale/funzioni/conferimento/coda/). I badge informano soltanto: l'unico punto
che ferma qualcosa è l'avvio della molitura.

## Compilare il profilo di conformità del cliente

Fallo alla prima pesata del cliente nella campagna.

1. Nella vista **Autoconsumo** premi **Apri la conformità** sul cliente. In alternativa apri il
   cliente in [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/) e scegli la scheda
   **Conformità**.
2. Controlla la **Campagna**: il programma propone quella in corso.
3. Scegli la **Destinazione dell'olio**: **Autoconsumo**, **Vendita del produttore**, **Venduto
   al frantoio** o **Mista**.
4. Scegli lo stato del **Fascicolo aziendale**: **Non verificato**, **Assente**, **Presente**,
   **Verificato** o **Dichiarato solo autoconsumo**.
5. Indica la **Data del fascicolo o della verifica**.
6. Compila il **CUAA** solo se è diverso dal codice fiscale (o dalla partita IVA) del cliente.
7. In **Olio molito altrove** scrivi i kg di olio che il cliente dichiara di aver molito in altri
   frantoi nella campagna.
8. Se serve, indica la **Resa prudente del cliente**. Vuoto: vale la resa della campagna o dello
   storico.
9. Scrivi le **Note**, senza dati personali.
10. Premi **Salva il profilo**. Compare "Profilo salvato." oppure "Salvato, con avvisi."

Il riquadro mostra il caricato, l'olio molito altrove, la previsione, il totale e la soglia, la
barra **Verso la soglia (residuo …)** e, per chi vende l'olio, la barra **Verso le registrazioni
mensili (…)**.
Con lo stato **Fascicolo richiesto** compare "Fascicolo richiesto prima della molitura". La nota
della previsione dice quale resa prudente è stata usata e da dove viene ("Previsione con la resa
prudente ..."). In **Avvisi e fonti** trovi gli avvisi e le soglie usate, con la loro fonte.

### Clienti con lo stesso CUAA

La soglia vale per produttore, non per cliente: i clienti con lo stesso CUAA sono un gruppo e i
totali sono del gruppo. Il CUAA è il campo **CUAA** del profilo oppure, se è vuoto, il codice
fiscale o la partita IVA. Il riquadro **Clienti con lo stesso CUAA** elenca i membri con la loro
destinazione e il loro fascicolo.

- Il fascicolo vale per tutto il gruppo se almeno un membro lo ha **Presente** o **Verificato**.
- Vale la destinazione più restrittiva del gruppo.
- Se i membri hanno dati diversi compare **Profili del CUAA incoerenti**: correggi i profili.

### Il fascicolo della campagna precedente

Un fascicolo **Presente** o **Verificato** passa alla campagna successiva come **Da
riconfermare**, con il riquadro **Fascicolo da riconfermare**. Nel frattempo vale come presente.
Riconfermalo scegliendo **Presente** o **Verificato** e salva il profilo.

## La previsione e la resa prudente

La previsione vale solo per la campagna in corso. È data dalle olive delle partite non ancora
molite (registrate, accettate, in coda, in molitura) e delle pesate validate non ancora in una
partita, moltiplicate per la resa prudente. Contano anche le pesate validate degli ultimi giorni
della campagna precedente (il valore predefinito è 30) non ancora in partita.

La resa prudente è la prima disponibile in quest'ordine:

1. la **Resa prudente del cliente** del profilo;
2. la resa della campagna, impostata dagli amministratori;
3. con la modalità **Dallo storico (la resa più alta)**: la resa migliore del produttore nelle
   ultime due campagne, se ha almeno 2 moliture; altrimenti il 90° percentile delle rese del
   frantoio, se ci sono almeno 20 moliture;
4. il valore manuale delle regole;
5. la **Resa di ripiego**, per impostazione predefinita il 20 %.

La previsione serve solo all'avviso: non va mai al SIAN. Una resa indicata più bassa di quella
storica si salva con l'avviso **Resa sotto lo storico**: la previsione deve essere prudente,
cioè alta. Una resa tenuta bassa per restare sotto la soglia non è lecita: registra meno olio di
quello prodotto e aggira l'obbligo del fascicolo.

## All'avvio della molitura

Quando un operatore avvia la molitura di una partita, il programma ricalcola il totale del
produttore con questa partita. Se il fascicolo è richiesto, decide la regola **Oltre la soglia,
all'avvio della molitura**:

| Regola | Cosa succede |
|---|---|
| **Avvisa e lascia partire** | La molitura parte con l'avviso |
| **Chiedi un motivo, che resta nel Registro attività** (predefinita) | Si apre **Fascicolo richiesto prima della molitura**. Senza motivo la molitura non parte |
| **Blocca** | Compare **Molitura bloccata**: la molitura non parte, nemmeno con un motivo |

Con **Chiedi un motivo, che resta nel Registro attività** scegli il **Motivo** e premi **Avvia con il motivo**:

- **Fascicolo in costituzione presso il CAA**, con la **Data della richiesta al CAA** (non futura,
  non più vecchia di un anno);
- **Fascicolo verificato sul SIAN**;
- **Altro motivo**, con il testo da 10 a 200 caratteri.

**Annulla, resta in coda** lascia la partita in coda. Con **Blocca** l'ufficio deve aggiornare
il profilo del cliente. **Avanza la molitura** non avvia mai una partita fermata dal controllo:
la lascia in coda. I dettagli della coda sono in [Coda](/manuale/funzioni/conferimento/coda/).

Il controllo usa la resa più alta tra quella manuale e quella storica. Se la soglia di legge non
è configurata, con **Chiedi un motivo, che resta nel Registro attività** la molitura parte solo con un motivo e con **Blocca** non
parte, finché un amministratore non la registra.

Le partite del conto proprio del frantoio non hanno questo controllo: il fascicolo dei fornitori
si verifica al conferimento (vedi [Acquisti](/manuale/funzioni/conto-proprio/acquisti/)).

<!-- screenshot: autoconsumo-avvio | /queue | tablet | La richiesta del motivo all'avvio della molitura senza fascicolo -->

![La richiesta del motivo all'avvio della molitura senza fascicolo](../../../../assets/screenshot/autoconsumo-avvio.png)

## La molenda di un produttore senza fascicolo

Con la [molenda](/manuale/riferimento/glossario/) l'olio non è più "esclusivamente" per autoconsumo, e il C4 della molenda è
un'annotazione del frantoio. Per questo la molenda di un produttore senza fascicolo segue la
stessa regola dell'avvio della molitura: alla consegna chiede lo stesso motivo strutturato,
oppure è rifiutata con **Blocca** ("Molenda non consentita: il produttore non ha il fascicolo
aziendale. Registra la consegna in denaro o aggiorna il profilo."). All'avvio della molitura
l'avviso **Molenda senza fascicolo** lo anticipa. Vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/).

## Indicare il DDT del cliente su una pesata

Se il cliente porta le olive con un proprio documento di trasporto, registralo sulla pesata.

1. Dal menu, in **Lavorazione**, apri **Pesate**.
2. Sulla pesata scegli **DDT del cliente**. Si apre **DDT del cliente, pesata n. ...**.
3. Scrivi il **Numero del documento**, al massimo 40 caratteri.
4. Indica la **Data del documento**: non futura, al massimo un anno fa, mai dopo il giorno della
   pesata.
5. Premi **Salva**.

Se la data precede la pesata di più di 3 giorni compare "Il documento precede la pesata di ...
giorni: verificane la data.": controlla la data e chiudi. I numeri dei DDT del cliente diventano
il documento (**DDT del cliente**) della T0A o T0B della partita nel
[registro SIAN](/manuale/funzioni/sian/registro/).

Chi può cambiarlo dipende dallo stato della pesata: il mulettista e l'ufficio prima della
validazione, l'ufficio dopo ("Pesata validata: il documento del cliente lo corregge l'ufficio."),
solo gli amministratori con la partita in molitura ("La partita è già in molitura: il documento del
cliente lo corregge un amministratore."). Quando il tuo ruolo non può più cambiarlo, la pesata non offre
**DDT del cliente**: se il DDT è registrato, lo leggi nella scheda della pesata, che apri con **Apri
la pesata**. Lì **DDT del cliente** riporta numero e data, in sola lettura.

## Regole e controlli

- **La soglia.** Il fascicolo non serve a chi produce olio esclusivamente per l'autoconsumo, fino
  a 350 kg di olio per campagna (L. 9/2013 art. 16 c. 3-bis). La soglia vale per produttore
  (CUAA), non per famiglia, e conta anche l'olio molito in altri frantoi. Il confronto è stretto:
  350,00 kg sono ancora ammessi. La guida SIAN v6 §2.4 e il DM del 2013 indicano ancora 200 kg:
  prevale la legge.
- **Il tetto del frantoio.** Gli amministratori possono impostare un **Tetto del frantoio** più
  basso della soglia di legge, mai più alto ("Il tetto non può superare la soglia di legge.").
  Vuoto: vale la soglia di legge.
- **Il codice T0A non ha soglie di quantità.** Con il fascicolo il T0A vale per qualsiasi
  quantità; mettere l'olio in deposito (T0B) non cambia nulla: conta l'olio prodotto.
- **La sanzione.** Il frantoio che annota olive od olio di un produttore senza fascicolo rischia
  da 500 a 3.000 € (L. 9/2013 art. 16 c. 3). Per questo nel registro SIAN la T0A e la T0B di un
  produttore senza fascicolo portano l'avviso **Fascicolo aziendale** (vedi
  [Controlli del registro](/manuale/funzioni/sian/controlli/)).
- **Dichiarato solo autoconsumo** vale come assenza di fascicolo.
- **Il registro del cliente.** Il cliente che ritira il suo olio sfuso per venderlo diventa
  commerciante di olio sfuso e tiene un proprio registro SIAN; chi vende l'olio al frantoio senza
  ritirarlo no (guida SIAN v6 §2.5).
- **Le registrazioni mensili.** Un olivicoltore che vende solo olio delle proprie olive, fino a
  700 kg per campagna, annota le operazioni entro il 10 del mese successivo; oltre, valgono i 6
  giorni (DM 23/12/2013 art. 5 c. 5; guida SIAN v6 §7.2). Il testo originario del DM dice 500 kg:
  il programma usa 700 kg, ed è una domanda aperta all'ICQRF. Riguarda il cliente, non il frantoio.
- **Una correzione in attesa non conta.** I totali usano l'olio applicato. Una correzione
  dell'olio che porta un produttore senza fascicolo sopra o sotto la soglia chiede sempre la
  seconda conferma di un altro utente.
- Le soglie di legge hanno una fonte e una data di validità: una legge nuova è una nuova
  versione, e le operazioni passate restano controllate con il valore del loro giorno. Vedi
  [Soglie normative](/manuale/amministrazione/soglie-normative/).

Le regole della conformità (**Tetto del frantoio**, **Preavviso**, **Oltre la soglia, all'avvio
della molitura**, **Resa prudente**, la resa di ogni campagna, **Pesate di fine campagna
precedente**, le regole della correzione dell'olio) si impostano nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Conformità**.

## Problemi frequenti

**La molitura non parte: "Fascicolo richiesto prima della molitura".** Il produttore supera la
soglia o non tiene l'olio solo per sé, e il fascicolo non risulta. Se il cliente ha il fascicolo,
aggiorna il profilo; altrimenti indica il motivo, se la regola lo consente.

**"Manca la soglia di legge: avvisa l'amministratore."** La soglia di legge **Autoconsumo senza fascicolo** non
è configurata. Un amministratore la registra nelle [soglie normative](/manuale/amministrazione/soglie-normative/).

**Un cliente risulta "Fascicolo presente" ma non ha il fascicolo.** Un altro cliente con lo stesso
CUAA ha il fascicolo **Presente**. Controlla il riquadro **Clienti con lo stesso CUAA**.

**I totali sono più alti del previsto.** La previsione usa una resa prudente, cioè alta, e conta
anche le pesate validate non ancora in partita. La nota della previsione nel profilo del cliente
dice quale resa è stata usata.

**"Il motivo indicato è troppo breve: da 10 a 200 caratteri."** Con **Altro motivo** il testo è
obbligatorio: scrivi almeno 10 caratteri.

## Vedi anche

- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)
- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
- [Soglie normative](/manuale/amministrazione/soglie-normative/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

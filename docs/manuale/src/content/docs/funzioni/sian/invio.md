---
title: Invio ed esiti
description: Generare il file delle righe SIAN confermate, caricarlo sul portale, importare l'esito, rettificare e registrare a mano.
sidebar:
  order: 3
---
<!-- uc: UC-SIA-04 -->


Le righe confermate del [registro SIAN](/manuale/funzioni/sian/registro/) arrivano al SIAN in
due passi, sempre fatti da una persona:

1. il programma genera un file con le righe scelte;
2. tu lo carichi a mano sul portale SIAN, lo segni come caricato e, quando arriva, importi
   l'esito riga per riga.

Non esiste un invio automatico: è una decisione del titolare. La guida SIAN dice che il
caricamento di file "integra la tenuta on-line e non la sostituisce" (guida SIAN v6 §10.1):
le righe vanno comunque verificate e rettificate sul portale quando serve.

Dal menu, in **Amministrazione**, apri **Registro SIAN**. Il lavoro di questa pagina si fa nelle schede **Confermate**,
**Invii ed esiti**, **Inviate** e **Fatti senza riga**. Il link **Come si invia**, nella riga sul formato provvisorio in
testa al registro, apre questa pagina.

:::caution[Formato provvisorio]
Il file usa il formato provvisorio di OilMillSoft, **CSV per la revisione e l'inserimento a
mano** (codice `provisional_csv_v0`), non il tracciato ufficiale S-AGE-ABAA-C3-11002. Serve a rivedere le righe e a inserirle sul portale. Nella scheda
**Invii ed esiti** ogni file con questo formato ha il badge **Provvisorio**.
:::

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere gli invii, le righe inviate e gli esiti | Sì | Sì | Sì |
| Generare il file (**Genera file**) | Sì | Sì | Secondo la regola |
| Scaricare il file, segnarlo **Caricato sul portale** | Sì | Sì | Secondo la regola |
| Importare l'esito (**Importa esito**) | Sì | Sì | Secondo la regola |
| Rettificare o annullare una riga inviata | Sì | Sì | Secondo la regola |
| Registrare una riga inserita a mano sul portale | Sì | Sì | Secondo la regola |
| Vedere i **Fatti senza riga** | Sì | Sì | Sì |
| Creare la bozza di un fatto (**Crea la bozza**) | Sì | Sì | No |
| Spegnere i quattro occhi | Sì | No | No |

"Secondo la regola": la regola **Chi conferma** delle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Registro SIAN**
(valore predefinito **Amministratori**).

## Generare il file

1. Apri la scheda **Confermate**.
2. Seleziona le righe da inviare.
3. Premi **Genera file**. Il pulsante riporta il numero delle righe.
4. Si apre **Genera il file per il SIAN**, che chiede: "Generare il file con le righe selezionate
   (...)? Dopo l'esportazione si correggono solo con una rettifica." Premi **Genera file**.

Compare "Invio #... generato con ... righe: scaricalo, caricalo sul portale e segnalo come
caricato." e si apre la scheda **Invii ed esiti** sul nuovo file. Le righe passano allo stato
**Esportata** e si spostano nella scheda **Inviate**.

Al momento dell'esportazione il programma ripete i controlli:

- il fatto non è cambiato dopo la conferma (**Sorgente invariata**);
- una rettifica o un annullamento entra solo con la riga originale acquisita (**Riga originale
  acquisita**);
- l'olio della partita non ha una correzione in attesa della seconda conferma (**Correzioni
  dell'olio della partita**);
- la giacenza del registro, con le righe già inviate più quelle del file, non scende sotto zero.

### Se l'esportazione è rifiutata

Se una riga non supera i controlli compare "Alcune righe non superano i controlli
dell'esportazione." e nessun file nasce. Sotto il messaggio c'è una voce per ogni riga rifiutata:
codice, soggetto, data dell'operazione e, se c'è, la partita, con il pulsante **Apri**. Sotto la
voce, ogni controllo non superato ha il suo nome, il messaggio del programma e i dettagli.

1. Per **Correzioni dell'olio della partita** leggi "Si conferma o si annulla dalla partita nella
   coda." e premi **Apri la coda**. Sulla card della partita un secondo utente conferma o respinge la
   correzione, oppure chi l'ha chiesta la annulla (vedi
   [Molitura](/manuale/funzioni/molitura/molitura/#confermare-o-respingere-una-correzione)).
2. Per gli altri controlli premi **Apri** sulla riga: si apre il pannello della riga. Correggila
   come dice il controllo (vedi [Controlli del registro](/manuale/funzioni/sian/controlli/)).
3. Conferma di nuovo le righe tornate in bozza nella scheda **Da rivedere**.
4. Nella scheda **Confermate** seleziona le righe e premi di nuovo **Genera file**.

<!-- screenshot: sian-invii | /sian_registry?tab=submissions | admin | La scheda Invii ed esiti con un file generato -->

![La scheda Invii ed esiti con un file generato](../../../../assets/screenshot/sian-invii.png)

## Caricare il file sul portale

1. Nella scheda **Invii ed esiti** trova il file. Le colonne sono **File**, **Formato**,
   **Righe**, **Impronta (sha256)**, **Stato** ed **Esito**. **Formato** mostra il nome del
   formato, per esempio **CSV per la revisione e l'inserimento a mano**, con sotto "Versione …".
2. Premi **Scarica**. Scarichi uno ZIP che contiene:
   - `LEGGIMI.txt`: il formato, lo stabilimento, la data di generazione e le impronte dei file;
   - `operazioni.csv`: una riga per registrazione, in ordine di data e di numero interno;
   - `soggetti.csv`: l'anagrafica provvisoria dei soggetti del file (vedi sotto);
   - `recipienti.csv`: le botti, con la capacità in kg.
3. Inserisci le registrazioni sul portale SIAN.
4. Torna nella scheda e premi **Caricato sul portale**. Conferma: "Confermi di aver caricato il
   file (... righe) sul portale SIAN? Il ritardo delle righe si misura da questo momento."

Lo stato del file passa da **Generato** a **Caricato sul portale**, con la data e chi l'ha
segnato. Il nome dello ZIP contiene il codice dello stabilimento e la data, mai i dati di un
cliente. Il pulsante **Righe** apre la scheda **Tutte** filtrata sulle righe del file.

In `operazioni.csv` queste righe hanno il soggetto (CUAA, codice soggetto SIAN, denominazione), che
compare anche in `soggetti.csv`:

- le righe conto terzi, con il cliente;
- le righe del conto proprio con una controparte (acquisti di olive e di olio, conferimenti dei
  soci, vendite di sfuso: A1, A2, A3, C0, C1, C2, S1, S2, S3, S5), con la controparte;
- le uscite di sansa verso un'altra ditta (G3, G4), con la ditta.

Una vendita di sfuso consegnata a un destinatario diverso dall'acquirente è una triangolazione: il
soggetto della riga è il destinatario, il committente è l'acquirente, con il suo codice
soggetto SIAN o, se manca, il CUAA. Anche il committente è in `soggetti.csv`.

:::note
Segna il file come caricato lo stesso giorno in cui lo carichi. Finché non lo segni, le righe
esportate contano nella dashboard tra quelle in scadenza o tra le **Scadute**, e la loro
**Scadenza** dice "In scadenza: il file è esportato ma non ancora caricato sul portale." o
"Scaduta: il file è esportato ma non ancora caricato sul portale."
:::

## Importare l'esito

L'esito di un caricamento arriva dal portale entro 180 minuti (guida SIAN v6 §10.3).

1. Nella scheda **Invii ed esiti** premi **Importa esito** sul file. Il pulsante compare dopo
   **Caricato sul portale**.
2. Scegli come indicarlo:
   - **Esito riga per riga**: per ogni riga scegli l'**Esito** (**Acquisita**, **Acquisita con
     errori**, **Respinta**, **In lavorazione (nessun cambiamento)**), scrivi il **Numero SIAN**
     dell'operazione, obbligatorio per una riga acquisita, e il **Messaggio** se c'è;
   - **File degli esiti (esiti.csv)**: un file `esiti.csv` del formato provvisorio, con le colonne
     `id_riga;revisione;esito;numero_operazione_sian;messaggio`, al massimo 2 MB.
3. In **Esito del file** indica, se il portale lo dà, l'esito complessivo (**Acquisito**,
   **Acquisito con errori**, **Respinto**, **In lavorazione**). **Dalle righe** lo ricava dalle
   righe.
4. Premi **Importa l'esito**.

Compare "Esito importato: acquisite ..., respinte ..., in lavorazione ...". Una riga acquisita
prende il **Numero dell'operazione SIAN** e non si modifica più. Una riga **Respinta** riceve
subito una nuova revisione in bozza, con il messaggio del SIAN: la trovi nella scheda **Da
rivedere**, la correggi e la confermi come le altre.

L'importazione è tutta o niente: se una riga del file non appartiene all'invio, compare "Una riga
degli esiti non appartiene all'invio: nulla è cambiato."

## Rettifiche e annullamenti

Una riga **Esportata**, **Acquisita** o **Acquisita con errori** non si modifica più: si corregge
con una nuova revisione collegata, che ha il badge **Rettifica ...** oppure **Annullamento
(rev. ...)**. Nella riga la sezione **Revisioni e rettifiche** mostra tutte le revisioni con il
loro numero SIAN.

### Rettifiche che nascono da sole

Se il fatto cambia dopo l'invio, la revisione nasce da sola, con la causa come motivo:

- l'olio corretto, un movimento stornato e registrato di nuovo, un DDT cambiato: nasce una
  **Rettifica** con i valori nuovi;
- il fatto sparisce (consegna annullata, movimento o lotto stornato, DDT annullato): nasce un
  **Annullamento** con le quantità della riga originale. Un'operazione da 0 kg non esiste nel
  SIAN: il portale prevede di cancellare il movimento (guida SIAN v6 §8.3).

Trovi la revisione nella scheda **Da rivedere**. Rivedila e confermala.

### Rettificare a mano una riga inviata

1. Apri la riga inviata. Deve essere l'ultima revisione.
2. Premi **Rettifica**. Si apre **Rettifica della riga inviata**.
3. Scegli l'azione:
   - **Rettifica: la riga con i valori attuali della sorgente**, se il fatto c'è ancora;
   - **Annullamento: cancella la registrazione inviata (con le quantità dell'originale)**, se il
     fatto non c'è più.
4. Scrivi il **Motivo**, da 10 a 300 caratteri, e premi **Rettifica**. Compare "Rettifica creata in
   bozza."

Nasce una nuova revisione in bozza. Completa documento e note, poi confermala. Con la regola
**Quattro occhi sulle rettifiche di righe già inviate** (attiva per impostazione predefinita) la conferma richiede
due utenti diversi.

Per annullare una registrazione di un fatto che c'è ancora, storna il fatto alla sorgente:
l'annullamento nasce da solo. Il programma lo ricorda con "Il fatto c'è ancora nel gestionale:
storna il fatto alla sorgente, l'annullamento nasce da solo."

Una rettifica o un annullamento entra nel file solo quando la riga che corregge è acquisita con il
suo numero SIAN (controllo **Riga originale acquisita**): importa prima l'esito della riga
originale.

## Registrare una riga inserita a mano sul portale

Se una registrazione è già stata inserita a mano sul portale SIAN, registrala anche nel programma:
diventa **Acquisita**, con il badge **A mano**, e il registro resta allineato. Con i quattro occhi
accesi aspetta prima la conferma di un secondo utente (vedi [Con i quattro occhi](#con-i-quattro-occhi)).

### Su un fatto del gestionale

1. Apri la riga del fatto: una bozza, una riga confermata o in attesa della seconda conferma.
2. Premi **Registrata a mano**. Si apre **Registrata a mano sul portale**.
3. Controlla la **Sorgente**: è il fatto della riga scritto in parole, come nella **Sorgente** della
   riga, per esempio «Molitura #24 (T0A) della partita 7 · 2026/27». Non si modifica.
4. Scrivi il **Numero dell'operazione SIAN** (al massimo 40 caratteri) e la **Data
   dell'operazione** (non futura).
5. Scrivi il **Motivo** e premi **Registra**.

Su una riga senza un fatto del gestionale, per esempio la rettifica di una riga registrata **Senza
un fatto del gestionale**, **Registrata a mano** non compare.

La stessa registrazione si fa dalla
[riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/), sul punto della
partita. Lì la **Sorgente** dice il tipo e il numero del fatto, per esempio «Molitura #24 · T0A»,
e non si modifica.

Dalla pagina del registro scegli il fatto con una ricerca:

1. Premi **Registra a mano**.
2. In **Che cosa è stato registrato sul portale** scegli **Su un fatto del gestionale**.
3. Nel campo **Fatto del gestionale** scrivi una parte del codice dell'operazione, del numero o
   del nome del cliente o del fornitore, della botte, del lotto o della partita, al massimo 60
   caratteri. L'elenco mostra i fatti senza riga della campagna in corso: per ognuno il fatto a
   parole e, sotto, giorno, codice, soggetto, botte o lotto, quantità e motivo.
4. Se il fatto non è tra i primi, premi **Altri fatti (… di …)** in fondo all'elenco.
5. Scegli il fatto. Sotto il campo compaiono i suoi dati, e la **Data dell'operazione** prende il
   giorno del fatto, se non l'hai già cambiata.
6. Scrivi il **Numero dell'operazione SIAN**, controlla la **Data dell'operazione**, scrivi il
   **Motivo** e premi **Registra**.

Il campo cerca solo tra i [fatti senza riga](#fatti-senza-riga). Un fatto che ha una bozza, una
riga confermata o in attesa della seconda conferma si registra dalla sua riga, come sopra. Se
nessun fatto corrisponde compare "Nessun fatto senza riga trovato". Per un fatto di una campagna
precedente parti dalla scheda **Fatti senza riga**, con il filtro **Dal**.

### Senza un fatto del gestionale

Per una classificazione, un cambio di categoria o un'operazione generica fatti solo sul portale:

1. Premi **Registra a mano** nella pagina del registro.
2. In **Che cosa è stato registrato sul portale** scegli **Senza un fatto del gestionale**.
3. Scegli il **Codice dell'operazione**:
   - **T10 · classificazione dell'olio di un cliente**;
   - **O0 · classificazione dell'olio del frantoio**;
   - **T11 · cambio di categoria dell'olio di un cliente**;
   - **O1 · cambio di categoria dell'olio del frantoio**;
   - **Z · operazione generica**.
4. Indica la **Botte** (facoltativa per l'operazione generica), il **Soggetto** (il cliente per
   T10 e T11; vuoto per l'olio del frantoio), i kg, le categorie di partenza e finale e
   l'**Origine (macro-area SIAN)**, con l'**Origine specifica** dove serve.
5. Per l'operazione generica Z scrivi le **Note**: sono obbligatorie.
6. Scrivi il **Numero dell'operazione SIAN**, la **Data dell'operazione** e il **Motivo**, poi
   premi **Registra**.

La riga diventa acquisita e conta nella giacenza del registro. Compare "Registrazione manuale
salvata." e la riga si apre.

Una T10, O0, T11 o O1 porta l'olio della botte a una categoria. Se per quella categoria la regola
di qualità **Extra vergine e vergine senza analisi** o **Lampante senza analisi** è **Blocca**, serve
un'analisi che la dimostri, su un campione della botte e dello stesso soggetto prelevato dal giorno
dell'operazione in poi. Senza analisi compare "Senza analisi l'olio molito resta in attesa: registra
la classificazione con l'analisi."; registra prima l'analisi (vedi
[Classificazione e certificazione](/manuale/funzioni/sian/classificazione/)).

### Con i quattro occhi

Con la regola **Quattro occhi su ogni riga: un secondo utente conferma** accesa, una registrazione a
mano non diventa subito acquisita. Nella finestra compare "Con i quattro occhi la registrazione a
mano attende la conferma di un altro utente.", e dopo **Registra** compare "Registrazione a mano in
attesa: la accetta la conferma di un altro utente (quattro occhi)."

La riga passa a **Attende la seconda conferma**, nella scheda **Da rivedere**, con il badge "A mano:
n. … del …", per esempio "A mano: n. 2026/123 del 29/12/26". Numero e data aspettano la seconda
conferma.

1. Chi ha registrato la riga legge nel suo pannello "Hai registrato a mano n. … del …: la accetta
   la conferma di un altro utente.". Se ha sbagliato numero o data, su un fatto del gestionale
   preme di nuovo **Registrata a mano** e la registra di nuovo: cambiano numero, data e motivo, e
   la riga resta in attesa.
2. Se la stessa persona preme **Conferma**, il programma risponde "La seconda conferma la dà un
   altro utente.".
3. Un altro utente che può confermare apre la riga, legge "Registrata a mano da … (n. … del …):
   confermala per accettarla." e preme **Conferma**. La riga diventa **Acquisita**, con il badge
   **A mano** e il **Numero dell'operazione SIAN**.

La chiude con **Conferma** un utente che può confermare, diverso da chi l'ha registrata: anche chi
aveva confermato la riga prima della registrazione a mano. Con **Ritira la conferma** una registrazione in attesa su un
fatto torna in bozza; una registrata senza un fatto del gestionale viene scartata.

Con la regola **Quattro occhi sulle rettifiche di righe già inviate** (attiva per impostazione
predefinita) aspetta un secondo utente anche la registrazione a mano di un fatto che era già stato
inviato, per esempio dopo un annullamento.

## Fatti senza riga

La scheda **Fatti senza riga** elenca i fatti del gestionale che non hanno una riga da cui
registrarli a mano. Servono quando l'operazione è già sul portale SIAN e nel registro manca, o
quando manca la bozza da inviare. La colonna **Motivo** dice perché:

- **Nessuna riga**: il fatto non ha mai avuto una riga nel registro;
- **Riga scartata**: l'ultima riga del fatto è stata scartata;
- **Riga respinta**: l'ultima riga del fatto è **Respinta**;
- **Annullata al SIAN**: l'ultima riga inviata del fatto è un annullamento.

Non compaiono i fatti precedenti all'**Inizio del registro**, i fatti che non registrano nulla (per
esempio una molitura senza olio), le righe registrate senza un fatto del gestionale e i fatti con una
riga aperta o inviata e non annullata: quelli si registrano dalla loro riga.

<!-- screenshot: sian-fatti-senza-riga | /sian_registry?tab=facts | admin | La scheda Fatti senza riga con i fatti della campagna in corso -->

![La scheda Fatti senza riga con i fatti della campagna in corso](../../../../assets/screenshot/sian-fatti-senza-riga.png)

### Cercare un fatto

1. Apri la scheda **Fatti senza riga**. L'elenco mostra i fatti della campagna in corso, in ordine di
   data, a pagine.
2. In **Cerca** scrivi una parte del codice, del cliente, del fornitore, della botte, del lotto o
   della partita, al massimo 60 caratteri.
3. Per un altro periodo scegli **Dal** e **Al**. **Dal** vuoto vuol dire dall'inizio della campagna
   in corso.
4. Per restringere l'elenco scegli il **Tipo di fatto**, per esempio **Molitura**, e il **Motivo**.

Le colonne sono **Fatto**, **Data**, **Codice**, **Soggetto**, **Botte / lotto**, **Quantità** e
**Motivo**. **Fatto** è scritto come la **Sorgente** della riga che il fatto avrebbe. **Apri il
fatto** porta alla pagina del fatto, quando ne ha una. Se un filtro non va, il messaggio compare
sotto il campo, per esempio "La data finale precede quella iniziale." sotto **Al**, e l'elenco dice
"Correggi il filtro segnato per vedere i fatti.".

### Registrare a mano un fatto dell'elenco

**Registrata a mano** compare a chi può confermare secondo la regola **Chi conferma**.

1. Sulla riga del fatto premi **Registrata a mano**. Si apre **Registrata a mano sul portale**, con la
   **Sorgente** già scritta e non modificabile.
2. Scrivi il **Numero dell'operazione SIAN**. La **Data dell'operazione** è il giorno del fatto:
   cambiala se sul portale è diversa.
3. Scrivi il **Motivo** e premi **Registra**.

Compare "Registrazione manuale salvata.": la riga nasce **Acquisita**, con il badge **A mano**, e il
fatto esce dall'elenco. Con i quattro occhi la riga aspetta un secondo utente (vedi
[Con i quattro occhi](#con-i-quattro-occhi)).

### Creare la bozza di un fatto

**Crea la bozza** compare solo agli amministratori e solo sui fatti con motivo **Nessuna riga** o
**Annullata al SIAN**. Su un tablet o in modalità touch è nel menu ⋯ della riga.

1. Sulla riga del fatto premi **Crea la bozza**.

Compare "Bozza creata per …: la trovi in «Da rivedere».". La bozza è del solo fatto scelto: rivedila e
confermala come le altre (vedi [Registro SIAN](/manuale/funzioni/sian/registro/)). Se il fatto ha già
una riga compare "… ha già una riga: nessuna bozza creata."; se non c'è più o non registra nulla,
"… non c'è più o non registra nulla: nessuna bozza creata.".

A differenza di **Ricrea bozze**, che lascia stare i fatti con una riga scartata, **Crea la bozza**
vale anche per un fatto la cui registrazione è annullata al SIAN.

## Regole e controlli

- **Una riga esportata non torna in bozza.** Dopo **Genera file** la conferma non si ritira più:
  si corregge solo con una rettifica.
- **Le correzioni dell'olio in attesa fermano il file.** Finché una correzione dell'olio della
  partita aspetta la seconda conferma, la riga non si conferma e non entra nel file, anche se era
  confermata prima della correzione: **Genera file** risponde "Alcune righe non superano i controlli
  dell'esportazione." con **Correzioni dell'olio della partita** sulla riga. **Apri la coda** porta
  alla partita, dove un secondo utente conferma o respinge la correzione; poi genera il file (vedi
  [Se l'esportazione è rifiutata](#se-lesportazione-è-rifiutata)). Il controllo è un blocco per
  impostazione predefinita (vedi [Controlli del registro](/manuale/funzioni/sian/controlli/#controlli-configurabili)).
- **Un file generato non si ritira.** Non c'è un modo per annullare un file generato per errore e
  mai caricato: le sue righe restano **Esportata** e contano tra quelle in scadenza o tra le
  **Scadute** finché il file non è segnato **Caricato sul portale**. Genera il file solo quando
  stai per caricarlo.
- **Gli scaricamenti del file** (che contiene CUAA e nomi dei soggetti) restano nel
  [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione), con chi ha
  scaricato e quando, e non si cancellano mai in automatico. Lo stesso vale per invii, esiti e
  rettifiche con il loro motivo.
- **Prima caricato, poi esito.** L'esito si importa solo su un file segnato **Caricato sul
  portale** ("Segna prima l'invio come caricato sul portale.").
- **Numero SIAN obbligatorio.** Una riga acquisita ha sempre il numero dell'operazione SIAN,
  anche se registrata a mano.
- **I controlli valgono anche per le registrazioni a mano.** Un controllo bloccante rifiuta la
  registrazione con "La riga non supera i controlli bloccanti: correggi quelli indicati e riprova." e
  l'elenco dei controlli non superati (vedi [Controlli del registro](/manuale/funzioni/sian/controlli/)).
- **Registrazione a mano tardiva.** Se il termine della riga è scaduto, la finestra mostra **Avvisi da
  accettare** con **Termine di registrazione**. Spunta l'avviso, scegli il **Motivo della
  registrazione tardiva** (**Malfunzionamento del SIAN attestato da AGEA** oppure **Altro motivo**:
  non c'è una scelta predefinita), scrivi la **Spiegazione**, da 10 a 300 caratteri, e premi
  **Accetta gli avvisi e registra**.
- **Data della registrazione a mano.** Non futura e al massimo di un anno fa.
- **Solo il Superuser spegne i quattro occhi.** Con una delle due regole dei quattro occhi accesa,
  l'Amministratore legge sotto l'interruttore "Acceso: lo spegne solo un superuser." e non può
  spegnerla. Chi spegne i quattro occhi potrebbe confermare da solo e poi riaccenderli.
- **Il file resta nel programma.** Il contenuto del file e la sua impronta sha256 restano
  salvati nell'invio: si scaricano di nuovo quando serve.
- **Esito "Acquisito con errori".** È uno stato del file previsto dal portale (guida SIAN v6
  §10.2). Per la singola riga si usa solo se l'esito ufficiale lo indica.

## Problemi frequenti

**Il pulsante Importa esito non c'è.** Il file non è ancora segnato **Caricato sul portale**, oppure
non ha più righe esportate in attesa di esito.

**"La riga ha già una revisione successiva."** Stai rettificando una revisione vecchia. Apri
l'ultima revisione dalla sezione **Revisioni e rettifiche**.

**"Il fatto non c'è più: la riga si annulla (rettifica di annullamento)."** Hai chiesto una
rettifica di un fatto che non esiste più. Scegli **Annullamento**.

**"La registrazione è già inviata."** Stai registrando a mano un fatto la cui riga è già inviata.
Se il portale ha un'altra registrazione, rettifica la riga.

**"La seconda conferma la dà un altro utente."** Hai registrato a mano la riga con i quattro occhi
accesi e provi a confermarla. La conferma la dà un collega che può confermare.

**"Solo un superuser spegne i quattro occhi."** Un Amministratore ha provato a spegnere una regola dei
quattro occhi. Chiedi al Superuser.

**Non ho un file esiti.csv.** Il portale non produce il formato provvisorio. Usa **Esito riga per
riga** e copia numero ed esito di ogni riga dal portale.

## Vedi anche

- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Controlli del registro](/manuale/funzioni/sian/controlli/)
- [Codici e anagrafiche](/manuale/funzioni/sian/codici/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)

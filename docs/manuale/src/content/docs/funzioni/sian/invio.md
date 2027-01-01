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
**Invii ed esiti** e **Inviate**. Il link **Come si invia**, nella riga sul formato provvisorio in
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
diventa **Acquisita**, con il badge **A mano**, e il registro resta allineato.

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

Dalla pagina del registro, con **Registra a mano** e **Su un fatto del gestionale**, la
**Sorgente** si scrive a mano: è la chiave del fatto, e l'aiuto del campo dice "Di solito si
registra dalla riga del registro, che la indica già. Qui la chiave del fatto, per esempio
batch:12:T0A.". Quando puoi, parti dalla riga del fatto. Altrimenti copia la chiave dalla riga:

1. Apri una riga del fatto nel registro e apri il **Dettaglio della riga**, se è chiuso. In fondo
   c'è la **Chiave della sorgente**, per esempio batch:12:T0A. La vede solo chi può confermare il
   registro.
2. Premi **Copia** accanto alla chiave. Il pulsante diventa **Copiata**.
3. Chiudi la riga e premi **Registra a mano** nella pagina del registro.
4. In **Che cosa è stato registrato sul portale** scegli **Su un fatto del gestionale**.
5. Incolla la chiave in **Sorgente**.
6. Scrivi il **Numero dell'operazione SIAN**, la **Data dell'operazione** e il **Motivo**, poi
   premi **Registra**.

Una chiave che non corrisponde a nessun fatto è rifiutata con "Nessun fatto del gestionale
corrisponde alla chiave.". Le righe registrate **Senza un fatto del gestionale** non hanno una
chiave da copiare. Una chiave scritta male è rifiutata con "Chiave della sorgente non valida.". Se l'ultima riga del fatto è già inviata, il
programma risponde "La registrazione è già inviata.".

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

**Non ho un file esiti.csv.** Il portale non produce il formato provvisorio. Usa **Esito riga per
riga** e copia numero ed esito di ogni riga dal portale.

## Vedi anche

- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Controlli del registro](/manuale/funzioni/sian/controlli/)
- [Codici e anagrafiche](/manuale/funzioni/sian/codici/)
- [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/)

---
title: HACCP
description: I registri dell'autocontrollo, le non conformità con le azioni correttive, i documenti con le loro scadenze, gli attestati di formazione e le temperature.
sidebar:
  order: 4
---
<!-- uc: UC-QUA-04 -->


Il frantoio è un'impresa alimentare: applica procedure basate sui principi [HACCP](/manuale/riferimento/glossario/), con documenti e
registrazioni adeguati alla sua natura e alle sue dimensioni, conservati per un periodo adeguato
(Reg. CE 852/2004 art. 5). La pagina **HACCP** tiene i registri dell'autocontrollo in forma
leggera, in quattro schede:

- **Registri**: i dieci registri dell'autocontrollo, attivi o no, con le loro registrazioni;
- **Non conformità**: le non conformità con l'azione correttiva e la verifica;
- **Documenti**: il piano di autocontrollo, le analisi delle acque, i contratti, le dichiarazioni
  MOCA, le tarature e gli attestati di formazione, con le scadenze;
- **Temperature**: le letture della pasta in gramola e della sala di stoccaggio.

Dal menu, in **Cantina e produzione**, apri **HACCP**. La pagina serve al personale d'ufficio; gli attestati di formazione e le
regole sono degli amministratori.

:::caution
Registri, frequenze e periodo di conservazione sono da verificare con il consulente HACCP o con
l'ASL: il piano di autocontrollo del frantoio prevale su quello che propone il programma.
:::

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere registri, registrazioni, non conformità, documenti e temperature | Sì | Sì | Sì |
| Registrare e annullare le registrazioni di un registro | Sì | Sì | Sì |
| Aprire, modificare, chiudere e verificare una non conformità | Sì | Sì | Sì |
| Registrare, sostituire e annullare i documenti | Sì | Sì | Sì |
| Vedere, registrare e annullare gli attestati di formazione | Sì | Sì | No |
| Attivare i registri e fissarne la frequenza | Sì | Sì | No |
| Cambiare conservazione, promemoria e soglie della sala; leggere il riepilogo della conservazione | Sì | Sì | No |

L'ufficio vede degli attestati di formazione solo i conteggi: gli attestati nominano le persone.

## I registri

La scheda **Registri** elenca i registri con le colonne **Registro**, **Stato** (**Attivo** o
**Non attivo**), **Frequenza attesa**, **Attività** e **Avvisi**. Accanto al nome, ogni registro è
un **Obbligo** o una **Buona prassi**. Un registro non ancora verificato sulla normativa ha sulla
riga l'icona **Da verificare**, con la spiegazione "Da verificare con il consulente HACCP". La
scheda lo ricorda per tutti i registri con la riga "Registri e frequenze da verificare con il
consulente HACCP."

| Registro | Obbligo o buona prassi | Attivo all'inizio | Come si tiene |
|---|---|---|---|
| Piano di autocontrollo e revisioni | Obbligo (Reg. CE 852/2004 art. 5) | Sì | Con i documenti |
| Formazione del personale | Obbligo (all. II cap. XII); forma e durata regionali da verificare | Sì | Con gli attestati, solo amministratori |
| Acqua: potabilità (pozzo o acquedotto) | Obbligo (all. II cap. VII) | Sì | Registrazioni e analisi delle acque |
| Lotta agli infestanti | Obbligo (all. II cap. IX par. 4) | Sì | Registrazioni e contratto |
| Non conformità e azioni correttive | Obbligo (principi HACCP) | Sì | Con la scheda **Non conformità** |
| Ritiro e richiamo (simulazioni) | Buona prassi; la procedura è obbligatoria (Reg. CE 178/2002 art. 19) | No | Registrazioni |
| Pulizia e sanificazione | Buona prassi o piano | No | Registrazioni |
| Temperature: pasta in gramola, sala di stoccaggio | Buona prassi | No | Registrazioni della sala; la gramola dalle moliture |
| MOCA e fornitori | Buona prassi (Reg. CE 1935/2004 e 2023/2006: le dichiarazioni sono obbligo del fornitore) | No | Con i documenti |
| Taratura degli strumenti (termometri, sonde) | Buona prassi; la bilancia ha la sua verificazione (DM 93/2017) | No | Registrazioni e certificati |

La colonna **Attività** conta le registrazioni, i documenti o le non conformità aperte del
registro, con la data dell'ultima attività.

**Apri** mostra il registro sotto la tabella: i dati minimi che chiede ("Dati minimi: ..."), il
riferimento normativo ("Riferimento: ...") e le sue registrazioni. Per i registri tenuti con i
documenti o con le non conformità, **Vai ai documenti** e **Vai alle non conformità** aprono la
scheda giusta. **Chiudi** chiude il registro.

Gli avvisi della colonna **Avvisi** sono:

- **Nessuna attività recente**: il registro è attivo e non ha registrazioni entro la sua
  frequenza;
- **Esito non conforme senza non conformità**: una registrazione non conforme non è collegata a
  una non conformità;
- **Temperatura fuori dalle soglie del frantoio**;
- **Registro obbligatorio disattivato**.

<!-- screenshot: haccp-registri | /haccp?tab=registers | office | I registri dell'autocontrollo con stato e avvisi -->

![I registri dell'autocontrollo con stato e avvisi](../../../../assets/screenshot/haccp-registri.png)

### Attivare un registro e fissarne la frequenza

Lo fanno gli amministratori nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **HACCP**,
sezione **Registri attivi e frequenze**.

1. Sulla riga del registro attiva o disattiva il registro.
2. Indica la frequenza in giorni: un registro attivo senza registrazioni entro quei giorni mostra
   l'avviso **Nessuna attività recente**. Vuoto: nessun avviso.
3. Premi **Salva** sulla riga.

Per disattivare un registro obbligatorio il programma chiede "Disattivare un registro
obbligatorio?": disattivalo solo se il piano di autocontrollo lo tiene in altro modo, poi premi
**Disattiva**.

## Registrare un controllo

1. Nella scheda **Registri** premi **Apri** sul registro, poi **Nuova registrazione**. Il
   registro deve essere attivo. Si apre **Nuova registrazione: ...** con il nome del registro.
2. Indica la **Data** e l'**Ora**: mai nel futuro.
3. Indica l'area o l'attrezzatura. Il campo cambia nome con il registro: **Punto di prelievo** per
   l'acqua, **Zona** per gli infestanti, **Ambito** per le simulazioni, **Locale** per le
   temperature, **Reparto** per le tarature.
4. Se serve, scegli la **Botte** a cui si riferisce.
5. Compila i dati del registro (vedi la tabella sotto).
6. Scegli l'**Esito**: **Conforme**, **Non conforme** o **Non applicabile**.
7. Indica l'**Operatore**, se l'attività l'ha svolta un altro o una ditta esterna.
8. Scrivi le **Note** e allega, se c'è, il rapporto, il certificato o una foto in **Allegato** (PDF
   o immagine, al massimo 10 MB). Il file resta nell'archivio protetto.
9. Premi **Registra**. La registrazione compare nell'elenco del registro.

| Registro | Dati da compilare |
|---|---|
| Acqua: potabilità | **Laboratorio** (obbligatorio), **Numero del rapporto**, **Fonte dell'acqua** (**Pozzo** o **Acquedotto**); esito obbligatorio |
| Lotta agli infestanti | **Attività** (**Controllo** o **Intervento**, obbligatoria), **Ditta**, **Postazioni controllate**, **Postazioni con attività**, **Prodotto**; esito obbligatorio |
| Ritiro e richiamo (simulazioni) | **Lotto** (obbligatorio, per esempio L26-0003), **Quantità rintracciata (L)**, **Durata (minuti)**; esito obbligatorio. Il programma aggiunge i destinatari dai DDT del lotto |
| Pulizia e sanificazione | Area o attrezzatura (obbligatoria), **Prodotto**; esito obbligatorio |
| Temperature (sala di stoccaggio) | Locale (obbligatorio), **Temperatura** in gradi con un decimale (obbligatoria) |
| Taratura degli strumenti | **Strumento** e **Attività** (**Taratura**, **Verifica**, **Manutenzione**) obbligatori, **Numero del certificato**, **Prossima scadenza**; esito obbligatorio |

Per la sala di stoccaggio, se lasci vuoto l'**Esito** e le soglie della sala sono impostate,
l'esito si calcola dalle soglie.

Una registrazione con un allegato ha l'icona **Scarica l'allegato**, che salva il file sul
computer. L'elenco mostra le ultime 50 registrazioni; con più registrazioni compare "Mostrate le
ultime ... di ...".

Una registrazione salvata non si modifica: si annulla.

1. Sulla registrazione premi **Annulla**. Si apre **Annulla la registrazione**.
2. Scrivi il **Motivo**, da 3 a 300 caratteri.
3. Premi **Conferma l'annullamento**. Compare "Registrazione annullata".

La registrazione resta nel registro, segnata **Annullata**. **Mostra anche gli annullati** le fa
vedere nell'elenco.

### Dopo un esito non conforme

Se registri **Non conforme** senza una non conformità, il programma avvisa **Esito non conforme
senza non conformità** con "Apri la non conformità: i dati sono già compilati." Premi **Apri la non
conformità**: si apre **Nuova non conformità** con descrizione, data, botte, lotto e la
registrazione collegata già compilati. Completa i campi e premi **Apri la non conformità**.
Compare "Non conformità ... aperta".

Finché la registrazione non è collegata, la riga mostra **Esito non conforme senza non
conformità**; dopo, mostra il numero della non conformità ("NC ...").

## Le non conformità

### Aprire una non conformità

1. Nella scheda **Non conformità** premi **Nuova non conformità**, oppure apri quella proposta da
   una registrazione non conforme.
2. Indica la **Data dell'apertura** e l'**Ora**: mai nel futuro.
3. Scrivi la **Descrizione** (obbligatoria), l'**Azione immediata** e la **Causa**.
4. Scrivi l'**Azione correttiva**: senza, la non conformità non si chiude.
5. Collega le **Botti coinvolte**, i **Lotti coinvolti** e le **Partite coinvolte**. Per una
   partita scrivi il suo numero nella campagna dell'apertura e premi Invio.
6. Premi **Apri la non conformità**. La scheda resta aperta, con il titolo che porta il numero.

Le non conformità sono numerate per anno (per esempio 3/2026). La tabella mostra **Numero**,
**Aperta il**, **Descrizione**, **Coinvolge** e **Stato** (**Aperta**, **Chiusa**, con
**Verificata** dopo la verifica). Si filtrano per **Aperte** (scelta predefinita), **Chiuse** o **Tutte**;
**Apri** mostra la non conformità.

### Chiudere e verificare

1. Apri la non conformità. Finché è aperta, i testi e i collegamenti si modificano e si salvano
   con **Salva**.
2. Quando l'azione correttiva è fatta, controlla l'**Azione correttiva** e premi **Chiudi la non
   conformità**. L'azione correttiva scritta nel modulo si salva con la chiusura.
3. Dopo un tempo adeguato scrivi la **Verifica dell'efficacia**: l'azione correttiva ha
   funzionato?
4. Premi **Registra la verifica**. Il pulsante è attivo quando la verifica è scritta.

Una non conformità chiusa non si modifica più e si verifica una sola volta. La scheda mostra chi
l'ha aperta, chiusa e verificata, e quando, e le **Registrazioni collegate**.

Ogni modifica dei testi crea una versione nello storico ("Storico delle versioni (...)"), con i
campi cambiati e mai il nome di chi li ha scritti. La sezione **Rintracciabilità in avanti** elenca,
per ogni lotto coinvolto, i DDT che lo hanno restituito con destinatario, confezioni, litri e
stato: servono a un eventuale ritiro o richiamo (Reg. CE 178/2002 artt. 18 e 19).

<!-- screenshot: haccp-non-conformita | /haccp?tab=non_conformities | office | Una nuova non conformità con l'azione correttiva, la botte e la partita coinvolte -->

![Una nuova non conformità con l'azione correttiva, la botte e la partita coinvolte](../../../../assets/screenshot/haccp-non-conformita.png)

## I documenti

La scheda **Documenti** tiene i documenti dell'autocontrollo con la loro validità. Lo stato di
ognuno è **Valido**, **Scade tra ... giorni**, **Scaduto**, **Senza scadenza**, **Annullato** o
**Sostituito**. I documenti che scadono entro i giorni del promemoria (il valore predefinito è 30) arrivano
nelle notifiche dell'ufficio.

### Registrare un documento

1. Premi **Nuovo documento**.
2. Scegli il **Tipo**: **Piano di autocontrollo**, **Analisi delle acque**, **Contratto di lotta
   agli infestanti**, **Dichiarazione MOCA**, **Certificato di taratura** o **Altro**.
3. Scrivi il **Titolo** e i dati del tipo:
   - piano di autocontrollo: **Versione** (obbligatoria) e **Responsabile**;
   - dichiarazione MOCA: **Fornitore** e **Materiale** (obbligatori);
   - gli altri: **Emittente** e **Numero**.
4. Indica **Valido dal** (obbligatorio per il piano) e la **Scadenza**, che non precede l'inizio.
5. Se il documento ne sostituisce uno in vigore dello stesso tipo, sceglilo in **Sostituisce**.
6. Allega il **File** e scrivi le **Note**.
7. Premi **Salva il documento**. Compare "Documento salvato: ...".

Il documento sostituito resta in archivio come **Sostituito**, con il riferimento al nuovo: non è
annullato, perché era valido. Un documento salvato non si modifica: si sostituisce o si annulla.

La colonna **Validità** riporta le date di inizio e di scadenza, o "senza scadenza". Un documento
con il file ha l'icona **Scarica l'allegato**.

Per annullare un documento registrato per errore:

1. Sul documento premi **Annulla**. Si apre **Annulla il documento**.
2. Scrivi il **Motivo**, da 3 a 300 caratteri.
3. Premi **Conferma l'annullamento**. Compare "Documento annullato".

Il documento resta in archivio, segnato **Annullato**. Se il documento annullato ne aveva
sostituito un altro, quello torna in vigore. **Mostra anche gli annullati e i sostituiti** li fa
vedere nell'elenco.

### Gli attestati di formazione

Gli attestati nominano le persone: sono dati personali e li vedono solo gli amministratori.
L'ufficio vede l'avviso "Gli attestati nominano le persone: li vedono solo gli amministratori." con
la riga "... attestati in vigore: ... scaduti, ... in scadenza."

1. Nella sezione **Formazione del personale** premi **Nuovo attestato**. Si apre **Nuovo attestato
   di formazione**.
2. Indica la **Persona** e il **Corso**, obbligatori, e le **Ore**.
3. Indica l'**Emittente**, se c'è.
4. Indica la **Data del corso**, obbligatoria e mai nel futuro, e la **Scadenza**.
5. Se l'attestato ne sostituisce uno in vigore, sceglilo in **Sostituisce**.
6. Allega il **File** dell'attestato e premi **Salva il documento**.

Gli attestati si annullano come gli altri documenti.

## Le temperature

La scheda **Temperature** ha due parti:

- **Pasta in gramola e linea**: le letture delle moliture, registrate in coda o dalle sonde, con
  **Linea**, **Molitura**, **Punto** (**Pasta in gramola**, **Ingresso decanter**, **Pressa**,
  **Acqua di processo**), **Temperatura** e **Fonte** (**A mano**, **Sonda**, **Importazione**).
  Qui si consultano soltanto, filtrando per **Dal** e **Al**: si registrano dalla molitura (vedi
  [Qualità](/manuale/funzioni/molitura/qualita/)). La scheda mostra il limite dell'estrazione "a
  freddo": una lettura al limite non è "a freddo" ed è segnalata;
- **Sala di stoccaggio**: le registrazioni del registro delle temperature, con le soglie del
  frantoio. Se il registro non è attivo la scheda lo dice.

Le soglie della sala (**Sala: temperatura minima** e **Sala: temperatura massima**) sono valori
del frantoio, non di legge. Le impostano gli amministratori nella scheda **HACCP** delle Regole
amministrative; vuote, nessun controllo.

## Regole e controlli

- Il programma rifiuta una registrazione con data futura e la chiusura di una non conformità
  senza azione correttiva.
- Il programma avvisa soltanto per un esito non conforme senza non conformità, per un
  documento scaduto, per un registro attivo senza registrazioni entro la sua frequenza, per una
  temperatura della sala fuori dalle soglie del frantoio e per un registro obbligatorio
  disattivato.
- **Nulla si cancella.** Registrazioni e documenti non si modificano né si cancellano: si
  annullano con un motivo, che resta sulla riga.
- **Conservazione.** Il Reg. CE 852/2004 art. 5 par. 4 chiede di conservare le registrazioni per
  un periodo adeguato. Il programma propone 5 anni (**Conservazione dei registri (anni)**), da
  verificare con il consulente o con l'ASL: è un minimo e il programma non cancella nulla in
  automatico.
- **Il riepilogo della conservazione.** Nelle Regole amministrative, scheda **HACCP**, sezione
  **Conservazione**, gli amministratori vedono quante registrazioni, non conformità chiuse e
  documenti non più in vigore sono oltre il periodo, escluse le registrazioni trattenute da una
  non conformità aperta. È solo un conteggio, da valutare con il consulente.
- **Promemoria.** I documenti scaduti o in scadenza entro **Promemoria prima della scadenza
  (giorni)** arrivano nelle notifiche dell'ufficio, senza nomi.
- Le temperature della gramola sono anche la prova dell'estrazione "a freddo" (Reg. UE
  2022/2105 art. 5 par. 2).
- Le domande aperte al consulente HACCP o all'ASL: registri e frequenze del piano attuale del
  frantoio, obblighi regionali di formazione, periodo di conservazione, analisi delle acque di
  pozzo o di acquedotto.

## Problemi frequenti

**Il pulsante Nuova registrazione non c'è: "Il registro non è attivo".** Un amministratore attiva
il registro nelle Regole amministrative, scheda **HACCP**.

**"Per chiudere la non conformità serve l'azione correttiva."** Scrivi l'**Azione correttiva**,
poi premi di nuovo **Chiudi la non conformità**.

**"La data non può essere futura."** Data e ora della registrazione sono dopo adesso. Correggile.

**"Gli attestati di formazione li registrano gli amministratori."** Gli attestati nominano una
persona: chiedi a un amministratore.

**"La registrazione appartiene già a un'altra non conformità."** Una registrazione si collega a una
sola non conformità.

**Salva il documento è disattivato e sopra c'è "Si salva dopo aver letto i documenti in vigore.".**
Il programma sta leggendo i documenti in vigore, da proporre in **Sostituisce**: senza, il documento
nuovo lascerebbe in vigore anche quello che sostituisce. Se la lettura non riesce compare
"Impossibile caricare i documenti in vigore, che il nuovo può sostituire.": premi **Riprova**.

## Vedi anche

- [Qualità](/manuale/funzioni/molitura/qualita/)
- [Confezionamento](/manuale/funzioni/prodotto/confezionamento/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

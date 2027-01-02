---
title: Codici e anagrafiche SIAN
description: I codici delle operazioni SIAN, il codice soggetto dei clienti, la capacità in kg delle botti e le regole del registro.
sidebar:
  order: 5
---
<!-- uc: UC-SIA-02 -->


Il [registro SIAN](/manuale/funzioni/sian/registro/) usa tre gruppi di dati che non cambiano a
ogni operazione:

- i codici delle operazioni della guida SIAN, con unità, requisiti e validità;
- l'anagrafica dei soggetti (ANAGFCTO): il codice soggetto SIAN dei clienti e delle ditte;
- l'anagrafica dei recipienti (ANAGSILO): il codice SIAN e la capacità in kg delle botti.

Questa pagina spiega dove si tengono e chi li modifica. In fondo trovi le regole del registro
che gli amministratori impostano.

## Chi può fare cosa

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere i codici (scheda **Codici**) | Sì | Sì | Sì |
| Modificare un codice: verificato, fine validità, fonte, descrizione | Sì | No | No |
| Impostare il codice soggetto SIAN di un cliente | Sì | Sì | Sì |
| Impostare la capacità in kg di una botte dall'elenco delle botti | Sì | Sì | Sì |
| Modificare le regole del registro | Sì | Sì | No |

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

## I codici delle operazioni

Dal menu, in **Amministrazione**, apri **Registro SIAN**, poi la scheda **Codici**. La tabella elenca i codici della guida
SIAN v6 con le colonne **Codice**, **Descrizione**, **Unità**, **Richiede** (**botte**,
**lotto**, **documento**, **categoria finale**), **Conto terzi**, **Validità**, **Verificato** e
**Fonte**.

Tutti i codici sono stati caricati dalla guida rapida al registro olio SIAN v6 del 02/11/2015,
con la fonte e lo stato **Da verificare**: vanno riscontrati sulla specifica in vigore prima di
confermare righe reali. Finché un codice è **Da verificare**, ogni sua riga porta alla conferma
l'avviso **Codice non verificato**.

<!-- screenshot: sian-codici | /sian_registry?tab=codes | superuser | La scheda Codici con la colonna Verificato -->

![La scheda Codici con la colonna Verificato](../../../../assets/screenshot/sian-codici.png)

### Segnare un codice come verificato

Lo fa solo il **Superuser**, dopo aver riscontrato il codice sulla specifica SIAN in vigore.

1. Nella scheda **Codici** premi **Modifica** sulla riga del codice. Si apre **Codice ...**.
2. Attiva **Verificato**.
3. In **Fonte** indica il documento e la pagina della specifica.
4. Se il codice non vale più, indica **Valido fino al**: vuoto vuol dire ancora valido, e la data
   non può precedere l'inizio della validità.
5. Se serve, correggi la **Descrizione**.
6. Premi **Salva**. Compare "Codice ... salvato."

Ogni modifica resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/). Gli altri ruoli
leggono "Solo il superutente modifica i codici."

:::note
I codici non si aggiungono né si cancellano dalla pagina. Un codice nuovo della specifica SIAN
arriva con un aggiornamento del programma.
:::

## Il codice soggetto SIAN di un cliente

Il codice soggetto è il codice del cliente nell'anagrafica dei soggetti del SIAN (ANAGFCTO). Serve
per esempio alle uscite di sansa verso una ditta (G3, G4) e alle controparti del conto proprio.

1. Apri il cliente in [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/), oppure la riga
   SIAN che ha il blocco **CUAA del soggetto** e premi **Imposta il codice soggetto**.
2. Nel riquadro **Codice soggetto SIAN** scrivi il **Codice soggetto**: lettere e cifre, al
   massimo 20.
3. Premi **Salva il codice**. Compare "Codice soggetto salvato."

Per togliere il codice salva il campo vuoto. Nel Registro attività resta solo che un codice è impostato,
mai il suo valore.

Il CUAA del cliente, cioè il codice fiscale o la partita IVA usati nel registro, è un'altra cosa:
si indica nella scheda **Conformità** del cliente (vedi
[Autoconsumo](/manuale/funzioni/sian/autoconsumo/)).

## Codice SIAN e capacità delle botti

L'anagrafica dei recipienti del SIAN chiede per ogni botte il suo codice e la capacità in kg.

- Il **Codice SIAN del recipiente** serve ai codici che richiedono la botte: senza, il controllo
  **Codice SIAN della botte** blocca la riga. Si imposta nel modulo della botte (vedi
  [Botti](/manuale/funzioni/molitura/botti/)).
- La **Capacità (kg)** è facoltativa. Si cambia dall'elenco delle botti, con il comando di
  modifica della capacità: scrivi un numero maggiore di zero con al massimo 2 decimali e premi
  **Salva**.

Il file per il SIAN riporta la capacità in kg nel file `recipienti.csv`.

## Le regole del registro

Gli amministratori le impostano nelle
[Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Registro SIAN**.
Ogni modifica resta nel Registro attività.

| Regola | Predefinito | Effetto |
|---|---|---|
| **Chi conferma** | **Amministratori** | Chi conferma, ritira, scarta, rettifica ed esporta le registrazioni. **Amministratori e ufficio** lo estende al ruolo Ufficio |
| **Quattro occhi su ogni riga: un secondo utente conferma** | Spenta | Ogni riga confermata o registrata a mano attende la conferma di un secondo utente. Accesa, la spegne solo il Superuser |
| **Quattro occhi sulle rettifiche di righe già inviate** | Attiva | Le rettifiche di righe già inviate, anche registrate a mano, chiedono due utenti. Accesa, la spegne solo il Superuser |
| **Giorni di preavviso** | 2 | Da 0 a 30: le righe che scadono entro questi giorni sono "in scadenza" |
| **Inizio del registro** | Vuota | Nessuna bozza per i fatti precedenti. Vuota: tutti i fatti |
| **Tolleranza** (riquadro **Olio misurato**) | 0 % | Da 0 a 100, al massimo 2 decimali. Dopo una correzione dell'olio la riga mostra **misurato ≠ registrato** se lo scostamento dall'olio misurato la supera. Con 0 ogni correzione mostra il badge (vedi [Olio misurato e olio registrato](/manuale/funzioni/sian/registro/#olio-misurato-e-olio-registrato)) |
| **Controlli** | Come in [Controlli del registro](/manuale/funzioni/sian/controlli/) | La gravità dei controlli configurabili: **Blocco** o **Avviso**. I controlli fissi non cambiano |
| **Formato del file** | **CSV per la revisione e l'inserimento a mano**, segnato **Provvisorio** | Il formato del file per il portale. Oggi c'è solo quello provvisorio; nella scheda **Invii ed esiti** compare con il codice `provisional_csv_v0` |
| **Codice dello stabilimento** | Vuoto | Lettere, cifre, `-`, `/`, `_`, al massimo 20. Va nel nome del file e nel file |
| **CUAA del frantoio** | Vuoto | 16 caratteri (codice fiscale) o 11 cifre (partita IVA). Nel Registro attività resta solo "impostato" |
| **Origine predefinita** | Macro-area 1 | La macro-area SIAN dell'olio senza una provenienza indicata. Nel confezionamento dei lotti dei clienti e dei lotti del frantoio è l'origine proposta per il lotto di una botte senza certificazione DOP/IGP, salvo che sia 12, 13 o 14: allora il modulo propone la prima delle altre origini (vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/#biologico-e-dopigp) e [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#confezionare-lolio-del-frantoio)). Il programma non dà mai in silenzio un'origine 12, 13 o 14 a un lotto di una botte senza certificazione: se l'origine predefinita è cambiata mentre il modulo era aperto, la registrazione è rifiutata e chiede l'origine sotto il campo |

Il termine di registrazione non è una regola di questa scheda: viene dalla soglia normativa
**Termine di registrazione SIAN** (6 giorni, DM 23/12/2013 art. 5 c. 4) e dalla regola della zona
senza banda larga della scheda **Giacenze**. Vedi
[Soglie normative](/manuale/amministrazione/soglie-normative/).

## Problemi frequenti

**"Codice soggetto SIAN: lettere e cifre, al massimo 20."** Il codice contiene spazi, trattini o
altri segni. Copialo dall'anagrafica SIAN senza separatori.

**"Un numero maggiore di zero con al massimo 2 decimali."** La capacità non è valida: scrivi per
esempio `916` o `916,50`, senza punti delle migliaia.

**Il pulsante Modifica dei codici non c'è.** Solo il Superuser modifica i codici.

## Vedi anche

- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Controlli del registro](/manuale/funzioni/sian/controlli/)
- [Botti](/manuale/funzioni/molitura/botti/)
- [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)

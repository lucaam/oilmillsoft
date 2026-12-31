---
title: Libro soci e quote
description: Ammettere un socio, registrarne l'uscita, archiviare domanda e delibere, registrare sottoscrizioni, versamenti e rimborsi delle quote.
sidebar:
  order: 11
---
<!-- uc: UC-COO-01 -->


Il libro soci elenca i soci della cooperativa con numero, categoria, stato, date di ammissione e uscita e capitale. Le quote registrano il capitale sottoscritto e versato di ogni socio. Lo tengono gli amministratori: sono dati personali ed economici, che il personale d'ufficio non vede nemmeno in lettura.

Dal menu, in **Amministrazione**, apri **Soci**, poi la scheda **Libro soci** o **Quote**. Le funzioni della cooperativa devono essere accese: vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

<!-- screenshot: cooperative-libro-soci | /cooperative?tab=members | admin | Il libro soci con numero, stato e capitale dei soci -->

![Il libro soci con numero, stato e capitale dei soci](../../../../assets/screenshot/cooperative-libro-soci.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Leggere il libro soci e le quote | sì | sì | no |
| Ammettere un socio, registrarne l'uscita | sì | sì | no |
| Archiviare e scaricare domanda, delibera e documento di uscita | sì | sì | no |
| Confermare se si applica la ritenuta sui ristorni | sì | sì | no |
| Registrare e stornare i movimenti delle quote | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina.

## Ammettere un socio

Il socio è sempre un cliente già in anagrafica: se manca, crealo prima in [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/), con il suo regime IVA (serve per le fatture delle liquidazioni).

1. Nella scheda **Libro soci** premi **Ammetti un socio**.
2. In **Cliente** cerca il cliente per numero o nome (almeno due caratteri) e sceglilo.
3. Scegli la **Categoria**: **Cooperatore** oppure **Sovventore**.
4. Indica la **Data della domanda**, se c'è, e la data di **Ammissione**. Nessuna delle due può essere futura; la domanda non può seguire l'ammissione.
5. Scrivi la **Delibera di ammissione**, per esempio «Delibera del CdA n. 12», e la **Data della delibera**, che non può seguire l'ammissione.
6. Lascia vuoto **N. socio** per avere il prossimo numero libero, oppure scrivi il numero del libro cartaceo.
7. Premi **Ammetti**. Compare "Socio n. 12 ammesso." e si apre la scheda del socio.

L'ammissione accende **Socio** nell'anagrafica del cliente.

I clienti importati dal vecchio gestionale con la cooperativa accesa non sono soci, anche se lì lo
erano: l'import li crea senza **Socio** e li segnala al tecnico con «Socio nel vecchio gestionale
(SOCIO=1): da registrare nel libro soci.». Ammettili qui uno per uno (vedi
[Migrazione dei dati](/manuale/installazione/migrazione-dati/)).

:::caution
Un numero di socio usato una volta non si riusa mai, nemmeno dopo l'uscita del socio. Un cliente già nel libro, anche uscito, non si riammette: il programma risponde "Il cliente è già nel libro soci".
:::

## Archiviare i documenti del socio

Nella scheda del socio (**Apri** dalla riga del libro) la sezione **Documenti** ha tre posti: **Domanda di ammissione**, **Delibera di ammissione** e, dopo l'uscita, **Documento di uscita**.

1. Apri il socio.
2. Nel posto del documento scegli il file. Il programma lo archivia e mostra "Archiviato: <nome del file>".
3. Per rileggerlo premi **Scarica**: il file si scarica, non si apre in una scheda del browser.

Un nuovo file sostituisce quello già archiviato nello stesso posto. I file stanno nell'archivio protetto del programma, che accetta PDF, immagini PNG e JPEG, ZIP, P7M, XML, CSV e TXT, fino a 10 MB (il limite predefinito, configurabile dal tecnico).

## Confermare la ritenuta sui ristorni

La ritenuta facoltativa del 12,50 % sulla parte a capitale dei ristorni si applica solo ai soci per cui un amministratore ha confermato che si applica. Nella scheda del socio, sezione **Ritenuta sui ristorni a capitale**:

1. Leggi la proposta del programma, ricavata da codice fiscale, regime IVA del cliente e quote del socio:
   - "Dai dati: persona fisica non imprenditore. Conferma la scelta.";
   - "Dai dati: produttore agricolo persona fisica, con reddito agrario sembra incluso (da verificare con il commercialista).";
   - "Dai dati: imprenditore, escluso.": un imprenditore (art. 65 c. 1 TUIR);
   - "Dai dati: non è una persona fisica, escluso.";
   - "Dai dati: partecipazione qualificata al capitale, escluso.": il socio ha sottoscritto più del 25 % del capitale sottoscritto da tutti i soci;
   - "Regime IVA non indicato: nessuna proposta.".
2. Scegli **Si applica (persona fisica non imprenditore)**, **Non si applica** oppure lascia **Non confermata**. La scelta si salva subito: compare **Scelta sulla ritenuta salvata**.

La soglia del 25 % per la partecipazione qualificata in una cooperativa è da verificare con il commercialista. La proposta è un suggerimento: all'approvazione del ristorno conta la scelta confermata. C'è un'eccezione: se per un socio è confermato **Si applica (persona fisica non imprenditore)** e la proposta dice ora "Dai dati: partecipazione qualificata al capitale, escluso.", il ristorno con la ritenuta si approva solo con una conferma e un motivo, oppure dopo che hai cambiato la scelta (vedi [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/#la-ritenuta-sulla-parte-a-capitale)).

Un socio **Non confermata** non subisce la ritenuta: all'approvazione del ristorno il programma lo segnala. Vedi [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/).

## Registrare l'uscita di un socio

1. Apri il socio dal libro.
2. Nella sezione **Uscita dalla cooperativa** scegli la **Causa dell'uscita**: **Receduto**, **Escluso** o **Deceduto**.
3. In **Uscita** indica la data: non futura e non prima dell'ammissione.
4. Scrivi il **Motivo**.
5. Scrivi la **Delibera**: è obbligatoria, tranne per un socio deceduto.
6. Premi **Registra l'uscita**. Compare **Uscita registrata.**

L'uscita spegne **Socio** nell'anagrafica del cliente. Dalla data di uscita il cliente non può più conferire: le sue olive si registrano come acquisto o come servizio conto terzi.

Il programma rifiuta l'uscita se il socio ha conferimenti dopo quella data: stornali oppure scegli un'altra data.

## Registrare un movimento delle quote

La scheda **Quote** mostra per ogni socio attivo, e per gli usciti con capitale versato, **Quote**, **Sottoscritto**, **Versato** e **Da versare**. In testa riporta i valori dello statuto impostati nelle regole: "Statuto: valore nominale …, minimo …, massimo …".

1. Nella riga del socio premi **Registra**.
2. Scegli il **Movimento**:
   - **Sottoscrizione**: le quote che il socio sottoscrive;
   - **Versamento**: quanto paga delle quote sottoscritte;
   - **Rimborso**: il capitale restituito;
   - **Rivalutazione**: l'aumento del capitale.
3. Indica la **Data**: non futura, non prima dell'ammissione.
4. Compila **Quote** e **Importo**:
   - per una sottoscrizione con il valore nominale nello statuto indica il numero di quote: l'importo è quote × valore nominale. Se scrivi anche l'importo, deve essere esattamente quel prodotto;
   - senza valore nominale, e per gli altri movimenti, indica l'**Importo**.
5. Se vuoi, scrivi un **Riferimento** (per esempio il numero del bonifico).
6. Premi **Salva**.

Se il capitale sottoscritto finisce fuori dal minimo o dal massimo dello statuto, il programma mostra **Serve una conferma** con l'avviso "Capitale del socio … € fuori dai valori dello statuto.": scrivi un **Motivo** da 10 a 200 caratteri e premi **Conferma**.

Per vedere i movimenti di un socio premi **Movimenti** nella sua riga.

### Stornare un movimento

I movimenti non si modificano. Per correggere un errore:

1. Premi **Movimenti** nella riga del socio.
2. Nel movimento sbagliato premi **Storna**.
3. Scrivi il **Motivo** (da 3 a 200 caratteri) e premi **Storna**.
4. Registra il movimento giusto.

Un **Ristorno a capitale** non si storna e non si registra a mano: nasce dall'approvazione di un ristorno.

## Regole e controlli

- **Libro soci, ammissione, recesso, esclusione.** La specifica cita gli artt. 2421, 2525, 2528 e 2532-2533 del codice civile, senza averli riletti: il programma registra date, delibere e cause, ma non controlla requisiti di legge.
- **Valori delle quote.** Il programma non conosce limiti di legge (art. 2525 c.c. non riletto): usa solo i valori dello statuto che l'amministratore scrive nelle regole. Fuori dai limiti chiede una conferma, non blocca.
- **Versamenti e rimborsi.** Un versamento non supera il capitale sottoscritto e non versato; un rimborso non supera il capitale versato né le quote del socio. Uno storno che farebbe superare i versamenti al sottoscritto è rifiutato.
- **Rivalutazione.** Il movimento esiste per l'aumento gratuito del capitale con utili (TU imposte sui redditi, D.Lgs. 117/2026, art. 264, dal 2027). Il trattamento di rimborsi e rivalutazioni è una domanda al commercialista.
- **Sovventori.** La categoria **Sovventore** (L. 59/1992, non riletta) non è bloccata: se un sovventore conferisce, il conferimento riporta l'avviso "Il socio n. … è sovventore: il conferimento è da verificare."
- **Dati personali.** Il libro soci non compare nel portale del cliente, negli eventi in tempo reale né nel registro delle attività, che riportano solo il numero di socio. I documenti si scaricano soltanto.
- **Lo stato di socio del cliente.** Ammissione e uscita aggiornano **Socio** nell'anagrafica del cliente. Con le funzioni della cooperativa accese, l'interruttore **Socio** della scheda cliente è disattivato, con "Con la cooperativa attiva lo stato di socio si cambia dal libro soci.". Senza rete la scheda non sa se la cooperativa è accesa: l'interruttore è disattivato per tutti, con "Si cambia con la rete: con la cooperativa attiva lo decide il libro soci.". Il server rifiuta con lo stesso messaggio del libro soci un cambio arrivato in altro modo. Con la cooperativa spenta l'ufficio segna ancora **Socio** dalla scheda del cliente, per il prezzo dei soci del listino.

## Problemi frequenti

**"Il numero di socio … è già stato usato: non si riusa."** Il numero è di un altro socio, anche uscito. Lascia vuoto **N. socio** o scegli un numero mai usato.

**"Il cliente è già nel libro soci (socio n. …)."** Il cliente è già socio, oppure è uscito: un socio uscito non si riammette con un nuovo numero.

**"Il socio ha conferimenti dopo la data di uscita."** Correggi la data di uscita oppure fai stornare i conferimenti successivi (vedi [Conferimenti](/manuale/funzioni/conto-proprio/cooperativa-conferimenti/)).

**"L'importo deve essere quote × valore nominale."** Lo statuto ha un valore nominale: indica solo il numero di quote, oppure un importo che ne sia il multiplo esatto.

**"Il versamento supera il capitale sottoscritto e non versato (…)."** Registra prima la sottoscrizione.

## Vedi anche

- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/): regole e chi può fare cosa
- [Ristorni](/manuale/funzioni/conto-proprio/cooperativa-ristorni/): la parte a capitale e la ritenuta
- [Clienti](/manuale/funzioni/clienti-e-pagamenti/clienti/)

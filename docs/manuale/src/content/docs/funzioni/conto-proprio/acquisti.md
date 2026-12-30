---
title: Acquisti (conto proprio)
description: Il conto proprio del frantoio, cioè olive e olio comprati, partite proprie, vendite di sfuso, documenti e pagamenti dei fornitori.
sidebar:
  order: 1
---
<!-- uc: UC-PRP-01, UC-PRP-02, UC-PRP-03, UC-PRP-04, UC-PRP-05 -->


Nel conto proprio olive e olio diventano del frantoio. Le olive possono essere comprate oppure raccolte negli oliveti del frantoio. La pagina **Acquisti** raccoglie tutto il conto proprio: le olive assunte, le partite e le moliture del frantoio, l'olio sfuso comprato e venduto, i contratti, i documenti e i pagamenti dei fornitori. La usano il personale d'ufficio e gli amministratori.

Dal menu, in **Amministrazione**, apri **Acquisti**.

<!-- screenshot: purchases-schede | /purchases?tab=intakes | admin | La pagina Acquisti con le sue schede -->

![La pagina Acquisti con le sue schede](../../../../assets/screenshot/purchases-schede.png)

## Conto terzi e conto proprio

Nel **conto terzi** olive e olio restano del cliente. La [partita](/manuale/riferimento/glossario/) raccoglie le pesate di un solo cliente, che paga la molitura.

Nel **conto proprio** il frantoio diventa proprietario delle olive. Il programma lo gestisce così:

- la pesata ha il conto **Conto proprio**, scelto prima della convalida;
- alla convalida nasce un'**assunzione** di olive, con la sua riga A1 (o AP) del [registro SIAN](/manuale/funzioni/sian/registro/);
- la partita non ha un cliente: nella coda e sullo schermo pubblico compare come **Conto proprio**;
- l'olio della molitura va in una botte del frantoio, con la riga B3.

Una pesata conto proprio senza cliente è il raccolto degli oliveti del frantoio (**Olive proprie**, codice AP). Una pesata conto proprio con un cliente è un **Acquisto** dal fornitore. Con la cooperativa accesa, la pesata di un socio può diventare un **Conferimento del socio**: vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

## Le schede della pagina

| Scheda | A cosa serve | Dove è spiegata |
|---|---|---|
| **Assunzioni** | Le olive delle pesate conto proprio: avvisi da confermare, valorizzazione, approvazione del prezzo | [Acquisti di olive](/manuale/funzioni/conto-proprio/acquisti-di-olive/) |
| **Partite conto proprio** | Le partite del frantoio e le assunzioni ancora da mettere in partita | [Acquisti di olive](/manuale/funzioni/conto-proprio/acquisti-di-olive/#mettere-le-olive-in-una-partita-conto-proprio) |
| **Contratti** | I contratti scritti con i fornitori e con gli acquirenti di sfuso, con i prezzi per data | [Fornitori](/manuale/funzioni/conto-proprio/fornitori/#contratti) |
| **Acquisti di olio** | L'olio sfuso comprato da un fornitore o da un cliente | [Olio sfuso](/manuale/funzioni/conto-proprio/olio-sfuso/#comprare-olio-da-un-fornitore) |
| **Vendite di sfuso** | L'olio sfuso del frantoio venduto, depositato presso terzi o spostato in un'altra sede, con il DDT | [Olio sfuso](/manuale/funzioni/conto-proprio/olio-sfuso/#vendere-olio-sfuso) |
| **Documenti** | Le fatture ricevute dai fornitori e le consegne ancora senza documento | [Fornitori](/manuale/funzioni/conto-proprio/fornitori/#documenti-dei-fornitori) |
| **Pagamenti** | Le scadenze dei fornitori e i pagamenti | [Fornitori](/manuale/funzioni/conto-proprio/fornitori/#scadenze-e-pagamenti) |

## Chi può fare cosa

La pagina è del personale d'ufficio. **Tablet**, **Mulettista** e **Visualizzatore** non la vedono. Il mulettista registra le pesate, ma non ne sceglie il conto.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere tutte le schede | sì | sì | sì |
| Scegliere il conto di una pesata, gestire assunzioni e partite conto proprio | sì | sì | sì |
| Valorizzare un'assunzione (solo un **Acquisto**) | sì | sì | sì |
| Approvare il prezzo di un'assunzione, revocare l'approvazione | sì | sì | no |
| Creare e modificare contratti e prezzi, allegare la copia firmata, annullare un contratto | sì | sì | no (solo lettura) |
| Registrare acquisti e vendite di sfuso, emettere il DDT di una vendita | sì | sì | sì |
| Registrare e annullare i documenti dei fornitori | sì | sì | sì |
| Registrare un pagamento a un fornitore | sì | sì | sì |
| Stornare un pagamento a un fornitore | sì | sì | solo se la regola lo consente |
| Vedere e pagare le liquidazioni dei soci | sì | sì | no |
| Cambiare le regole del conto proprio | sì | sì | no |

Lo storno di un pagamento segue la regola **Chi storna un pagamento a un fornitore**: il valore predefinito è **Amministratori**; con **Ufficio e amministratori** lo può fare anche l'ufficio.

Le liquidazioni dei soci (acconti, saldi, ristorni) sono dati economici dei soci: le vedono e le pagano solo gli amministratori. L'ufficio non vede nemmeno i pagamenti che le saldano.

## Cosa non vale per le partite conto proprio

Olive e olio sono del frantoio: le funzioni pensate per il cliente non si applicano. Su una pesata o una partita conto proprio il programma rifiuta con il messaggio "Operazione non prevista per una partita conto proprio." queste operazioni:

- consegna dell'olio e [molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/);
- addebiti del listino: sulla pesata conto proprio non si applica il prezzo di molitura;
- crediti, incassi e documento fiscale della partita;
- la copia della ricevuta con il PIN e il portale del cliente (la copia del frantoio si stampa, ed è la ricevuta d'acquisto);
- gli avvisi al cliente;
- la scelta della destinazione della sansa: la sansa di una molitura propria è del frantoio.

## Regole del conto proprio

Le regole stanno in **Regole amministrative**, scheda **Conto proprio**: la pagina è degli amministratori, che le leggono e le cambiano. Vedi [Regole amministrative](/manuale/amministrazione/regole-amministrative/).

| Regola | Predefinito | Cosa decide |
|---|---|---|
| **Partite conto proprio** | **Un solo fornitore per partita** | Con un solo fornitore la resa del prezzo è quella del fornitore. Con **Cumulative** una partita raccoglie più fornitori, ma i prezzi a resa o a qualità non si possono calcolare |
| **Codici della molitura conto proprio** | **B3 (olive e olio insieme)** | In alternativa **B0 poi B1 o B2**. L'olio DOP/IGP usa sempre il B3 (guida SIAN v6 p. 64) |
| **Righe A1** | **Un A1 per pesata** | In alternativa **Un A1 al giorno per fornitore**, la riga riepilogativa giornaliera ammessa dalla guida SIAN v6 a p. 63 |
| **Consegna senza contratto scritto** | **Conferma con motivo** | **Avviso**: solo un'informazione. **Conferma con motivo**: l'assunzione si valorizza solo dopo la conferma. **Blocco**: la pesata non si convalida (D.Lgs. 198/2021 art. 3) |
| **Olive deperibili** | **Sì** | **Sì**: le olive si pagano entro 30 giorni; **No**: entro 60. Da verificare con il consulente |
| **Vendita di olio in attesa di classificazione** | **Blocco** | Unico valore: l'olio in attesa di classificazione non si pone in commercio (guida SIAN v6 p. 56) |
| **Fattura della vendita di sfuso** | **Chiedi** | Il tipo di fattura suggerito dopo una vendita: **Chiedi** ogni volta, **Fattura immediata (TD01)** entro 12 giorni, **Fattura differita (TD24)** con i DDT del mese |
| **Autofattura differita mensile** | **No** | Fisso su **No**: il campo non si cambia e dice «Non ancora disponibile.». Da verificare con il commercialista quando arriverà |
| **ALI-COMP nelle fatture** | **No** | Per il frantoio in regime speciale agricolo: le righe della fattura riportano "ALI-COMP" con la percentuale di compensazione (Guida alla fattura elettronica dell'Agenzia delle Entrate, pp. 41-42). Da verificare |
| **Avviso di scadenza (giorni prima)** | 5 | Da 1 a 60 giorni: quanto prima della scadenza un pagamento al fornitore diventa "in scadenza" |
| **Chi storna un pagamento a un fornitore** | **Amministratori** | Oppure **Ufficio e amministratori** |

## Regole e controlli

- **Il frantoio resta frantoio**: anche quando compra o vende olive non è un commerciante di olive, e usa i codici del frantoio (guida SIAN v6 p. 66).
- **Codici SIAN da confermare**: i codici del conto proprio (A1, A2, A3, AP, B0-B3, C0-C2, S1-S5) vengono dalla guida SIAN v6 e sono tutti segnati come non verificati finché l'ICQRF non li conferma. Ogni riga resta una bozza che un amministratore rivede e conferma nel [registro SIAN](/manuale/funzioni/sian/registro/).
- **Soglie di legge**: le 6 ore del commerciante, i 30 e 60 giorni di pagamento, i 12 mesi del contratto, gli interessi di mora e il limite del contante sono [soglie normative](/manuale/amministrazione/soglie-normative/) con fonte e data. Le percentuali di compensazione delle autofatture non sono precaricate: compaiono come **Da impostare** e le inserisce un amministratore dopo aver sentito il commercialista (vedi [Impostare una percentuale di compensazione](/manuale/amministrazione/soglie-normative/#impostare-una-percentuale-di-compensazione)).
- **Dati personali**: il registro delle attività e le notifiche contengono solo numeri, chilogrammi, codici e importi, mai il nome del fornitore. Contratti firmati e documenti dei fornitori stanno nell'archivio protetto: si scaricano, non si aprono nel browser.
- **Senza rete**: le operazioni della pagina richiedono la connessione al server. Vedi [Senza rete](/manuale/per-iniziare/senza-rete/).

## Problemi frequenti

**"Operazione non prevista per una partita conto proprio."**
Hai chiesto per una partita del frantoio un'operazione del conto terzi (consegna, molenda, addebiti, ricevuta con PIN). Nel conto proprio non serve: l'olio è già del frantoio.

**L'ufficio non vede alcuni pagamenti a un fornitore che è anche socio.**
I pagamenti che saldano una liquidazione della cooperativa li vedono solo gli amministratori. È voluto: sono dati economici dei soci.

**La scheda Contratti si apre in sola lettura.**
Contratti e prezzi li scrivono gli amministratori. L'ufficio li consulta e li sceglie sulle assunzioni.

## Vedi anche

- [Acquisti di olive](/manuale/funzioni/conto-proprio/acquisti-di-olive/)
- [Olio sfuso: acquisti e vendite](/manuale/funzioni/conto-proprio/olio-sfuso/)
- [Contratti, documenti e pagamenti dei fornitori](/manuale/funzioni/conto-proprio/fornitori/)
- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/)
- [Pesate](/manuale/funzioni/conferimento/pesate/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)

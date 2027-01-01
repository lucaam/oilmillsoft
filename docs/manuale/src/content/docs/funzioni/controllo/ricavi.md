---
title: Ricavi
description: I ricavi stimati per cliente di un giorno o di qualsiasi periodo fino a un anno, con l'esportazione CSV per Excel e la correzione del prezzo al kg.
sidebar:
  order: 3
---
<!-- uc: UC-PAG-07 -->


La pagina dei ricavi mostra, cliente per cliente, quanto vale la molitura di un periodo: i kg netti
delle pesate validate per il prezzo al kg, più le altre righe delle partite (integrazioni al minimo,
servizi, contenitori). Vale per un giorno o per qualsiasi periodo fino a 366 giorni, e si esporta in
CSV per Excel. Dal menu, in **Clienti e vendite**, apri **Ricavi di oggi**.

Sono ricavi stimati: non dicono quanto il cliente ha pagato né cosa è stato certificato. Gli
incassi del giorno sono in **Crediti aperti**, riquadro **Incassi di oggi** (vedi
[Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#leggere-la-pagina-crediti-aperti)).

<!-- screenshot: revenue-periodo | /revenue_today | office | Ricavi stimati per cliente della settimana -->

![Ricavi stimati per cliente della settimana](../../../../assets/screenshot/revenue-periodo.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere i ricavi per cliente ed esportare il CSV | sì | sì | sì | — | — | — |
| Cambiare il prezzo al kg delle pesate validate di un cliente | sì | sì | — | — | — | — |

## Scegliere il periodo

1. Dal menu, in **Clienti e vendite**, apri **Ricavi di oggi**. Si apre su oggi.
2. Premi **Oggi**, **Ieri** o **Settimana** (gli ultimi 7 giorni, oggi compreso), oppure scrivi la
   data iniziale e la data finale nei due campi delle date.

La pagina riporta "Ricavi stimati — " con il giorno o il periodo e l'ora della lettura
("aggiornati alle …"). Il
periodo resta nell'indirizzo della pagina: puoi salvarlo tra i preferiti del browser. Un periodo con
la data iniziale dopo quella finale, o più lungo di 366 giorni, non si carica: la pagina dice **La
data iniziale deve precedere la finale, per al massimo 366 giorni.**

## Leggere i ricavi

I quattro totali del periodo:

| Totale | Cosa mostra |
|---|---|
| **Totale stimato** | la somma degli importi dei clienti |
| **Olive pesate (validate)** | i kg netti delle pesate validate del periodo |
| **Clienti con prezzo** | i clienti con un solo prezzo al kg, maggiore di zero: non contano quelli con **Prezzi diversi** |
| **Prezzo medio** | la media aritmetica dei prezzi al kg di quei clienti, non pesata sui kg |

La tabella ha una riga per cliente, dall'importo più alto: **Cliente** con il codice,
**Totale kg**, **Prezzo/kg** e **Importo**. **Prezzi diversi** vuol dire che le pesate del cliente
nel periodo hanno prezzi al kg diversi. Per restringere usa **Cerca clienti** e i filtri
**Senza prezzo/kg** e **Con pesate**.

Con **Raggruppa pesate** acceso, ogni cliente mostra il dettaglio, che chiudi con **Nascondi
dettagli**; spento, lo apri con **Dettagli**. Sul telefono, e in modalità touch sugli schermi sotto
i 992 px, il dettaglio parte sempre chiuso: aprilo con **Dettagli**. Il dettaglio ha:

- le pesate, una per riga: **Ora pesata** se il periodo è di un giorno, **Data e ora** se è più
  lungo, poi **Netto**, **Prezzo/kg** e **Importo**;
- le **Righe di partita**: integrazioni al minimo, servizi automatici e righe a mano delle partite
  del cliente, con il distintivo **chiusa** se gli addebiti sono chiusi. Una partita senza pesate (kg
  inseriti a mano) ha qui anche la riga **Molitura**, con il distintivo **partita senza pesate**.

L'**Importo** di un cliente è la somma degli importi delle pesate (kg netti × prezzo, al centesimo
per pesata) più le righe di partita. Una pesata validata senza prezzo vale il prezzo di molitura del
listino del suo giorno, anche quando la voce vale 0,00 €, come negli addebiti; senza una voce vale il prezzo delle impostazioni. Le righe di partita entrano nel periodo della loro partita: il
giorno della prima pesata, o della creazione per una partita senza pesate.

La pagina si aggiorna da sola quando una pesata viene validata, cambiata di prezzo o eliminata.

## Esportare il CSV

1. Scegli il periodo.
2. Premi **Esporta CSV** per tutti i clienti dell'elenco. Per esportarne solo alcuni, seleziona le
   righe e usa **Esporta CSV** sulla selezione.

Il file si chiama `ricavi_` con la data, o con le due date del periodo. Ha una riga per cliente con
codice cliente, cliente, kg, prezzo €/kg e importo €. Usa il punto e virgola come separatore e la
virgola nei decimali: Excel lo apre direttamente in colonne. I numeri hanno i decimali della pagina:
i kg al grammo, l'importo al centesimo. Per un cliente con prezzi diversi il prezzo è vuoto. Le righe
di partita non sono elencate a parte: sono comprese nell'importo.

## Cambiare il prezzo al kg di un cliente

Solo gli amministratori, con la rete. Serve per correggere il prezzo di pesate già validate, per
esempio un prezzo concordato diverso dal listino.

1. Scegli il periodo che contiene le pesate da correggere.
2. Premi **Modifica prezzo** sulla riga del cliente.
3. Leggi a quali pesate vale: tutte le pesate validate del cliente nel periodo, con il numero e i kg.
4. Scrivi il **Prezzo/kg**, fino a 4 decimali: 13,50 € al quintale sono 0,135 €/kg. Sotto vedi il
   nuovo importo delle pesate.
5. Premi **Applica il prezzo**. Compare "Prezzo aggiornato".

<!-- screenshot: revenue-modifica-prezzo | /revenue_today | admin | Modifica del prezzo al kg delle pesate di un cliente -->

![Modifica del prezzo al kg delle pesate di un cliente](../../../../assets/screenshot/revenue-modifica-prezzo.png)

Il nuovo prezzo vale per tutte le pesate del periodo o per nessuna. Se anche una sola pesata è in
una partita con gli addebiti chiusi, il prezzo non cambia e la finestra elenca le partite e le
pesate coinvolte: un amministratore riapre gli addebiti di quelle partite dalla coda (vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/#riaprire-gli-addebiti)),
poi riprova.

Il nuovo prezzo cambia la riga di molitura delle partite ancora aperte. Ogni pesata cambiata resta
nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) con il prezzo di prima e quello nuovo.

:::caution
Il prezzo cambia tutte le pesate validate del cliente nel periodo scelto. Prima di applicarlo
controlla le due date del periodo.
:::

## Regole e controlli

**Cosa entra.** Solo le pesate validate dei clienti, per il giorno italiano in cui sono state pesate.
Le olive che il frantoio compra per il conto proprio non sono ricavi di molitura e non compaiono.

**Prezzi.** Il prezzo di una pesata è quello applicato alla validazione, dal
[listino](/manuale/funzioni/clienti-e-pagamenti/listino/) in vigore quel giorno. Gli importi sono
quelli del listino: IVA inclusa se il listino è IVA inclusa, la scelta predefinita.

**Stessi numeri altrove.** La [dashboard](/manuale/funzioni/controllo/dashboard/) e le
[statistiche](/manuale/funzioni/controllo/statistiche/) contano i kg nello stesso modo; i **Ricavi**
delle statistiche di campagna sono questi importi sui giorni della campagna.

## Problemi frequenti

**Un cliente ha "Prezzi diversi".** Le sue pesate del periodo sono state validate con prezzi
diversi, per esempio a cavallo di un cambio di listino. Apri il dettaglio per vedere il prezzo di
ogni pesata.

**"Prezzo non cambiato: alcune partite hanno gli addebiti chiusi".** Riapri gli addebiti delle
partite elencate, oppure restringi il periodo alle sole pesate da correggere.

**Il pulsante Modifica prezzo non c'è.** Solo gli amministratori cambiano i prezzi. Senza rete
l'azione è disattivata: **Modifica del prezzo non disponibile offline**.

**Il totale non coincide con gli incassi.** I ricavi sono stimati sulle pesate; gli incassi sono in
[Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/).

## Vedi anche

- [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
- [Statistiche](/manuale/funzioni/controllo/statistiche/)
- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)

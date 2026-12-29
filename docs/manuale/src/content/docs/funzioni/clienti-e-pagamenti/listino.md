---
title: Listino
description: I listini datati della molitura e dei servizi, per soci e non soci, con minimi, IVA, prezzi dei sottoprodotti e del prodotto finito, parametri della molenda.
sidebar:
  order: 2
---
<!-- uc: UC-PAG-01 -->


Il listino è la fonte dei prezzi di molitura: il prezzo al kg di ogni pesata e le righe di addebito
di ogni partita vengono da qui. Contiene anche i servizi (lavaggio, defogliazione, stoccaggio,
contenitori), i prezzi dei sottoprodotti, i prezzi delle confezioni vendute al
[banco](/manuale/funzioni/vendite/banco/) e il modo in cui il cliente può pagare la molitura in
olio ([molenda](/manuale/riferimento/glossario/)). Ogni listino ha una data di inizio: i prezzi
nuovi della molitura e dei servizi si mettono in un listino nuovo, mai cambiando quello già usato.

Dal menu, in **Clienti e vendite**, apri **Listino**. Il personale d'ufficio lo consulta; solo gli amministratori lo
modificano.

<!-- screenshot: price-list-voci | /price_list | admin | Listino in vigore con le voci e il riquadro della molenda -->

![Listino in vigore con le voci e il riquadro della molenda](../../../../assets/screenshot/price-list-voci.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere listini, voci e molenda | sì | sì | sì | — | — | — |
| Creare, duplicare ed eliminare un listino | sì | sì | — | — | — | — |
| Aggiungere, modificare ed eliminare le voci | sì | sì | — | — | — | — |
| Impostare la molenda del listino | sì | sì | — | — | — | — |
| Scegliere se i prezzi sono IVA inclusa (Regole amministrative) | sì | sì | — | — | — | — |

Il **Tablet**, il **Mulettista** e il **Visualizzatore** non vedono mai prezzi né importi. Il
listino si modifica solo con la rete.

## Quale listino vale per una partita

Una partita usa il listino con la data di inizio più recente che non sia dopo il giorno della sua
prima pesata. Per una partita senza pesate (kg inseriti a mano) conta il giorno in cui è stata
creata.

Esempio: con un listino dal 1/10 e uno dal 1/12, una partita con la prima pesata il 30/11 usa il
primo, anche se viene molita a dicembre.

Il listino che vale oggi ha il distintivo **In vigore**. Se non esiste nessun listino, o se il
listino in vigore non ha una voce di molitura attiva, la molitura si paga al prezzo al kg delle
[impostazioni](/manuale/amministrazione/impostazioni/), per soci e non soci, senza minimi. Quel
prezzo parte da 0,00 €: il programma non avvisa, e le pesate validate in quel periodo hanno la
molitura a zero.

## Creare un listino

1. Dal menu, in **Clienti e vendite**, apri **Listino** e premi **Nuovo listino**.
2. Scrivi il **Nome** (per esempio "Campagna 2026/27") e la data in **Valido dal**.
3. Se serve, aggiungi le **Note**, poi premi **Salva**. Il listino è vuoto: aggiungi le voci.

Per ripartire dai prezzi di un listino esistente sceglilo in **Listino** e premi **Duplica**. Il
nuovo listino copia tutte le voci e la molenda; cambia nome e data e salva. Due listini non possono
avere la stessa data di inizio.

Nome, data di inizio e note di un listino salvato non si cambiano da questa pagina: per una data
diversa crea un listino nuovo o duplicalo.

## Aggiungere o modificare una voce

Le voci del listino scelto sono nella tabella **Voci**: **Codice**, **Nome**, **Tipo**, **Socio**,
**Non socio**, **IVA** e, per la molitura, **Minimo**. Una voce automatica porta **Automatica**, una
spenta **Non attiva**. Una voce senza aliquota propria mostra nella colonna **IVA** l'aliquota
predefinita, per esempio "predefinita (4 %)".

1. Scegli il listino in **Listino** e premi **Nuova voce**. Per correggere una voce premi
   **Modifica** sulla sua riga.
2. Scegli il **Tipo**: **Molitura**, **Lavaggio**, **Defogliazione**, **Stoccaggio**,
   **Contenitore**, **Altro**, **Sottoprodotto** o **Prodotto finito**.
3. Scrivi il **Codice** (unico nel listino) e il **Nome** che comparirà nelle righe della partita.
4. Scegli l'**Unità**: **al kg**, **al quintale**, **all'ora**, **al pezzo**, **forfettaria** o
   **al kg per mese**.
5. Scrivi **Prezzo socio** e **Prezzo non socio**, fino a 4 decimali. Il programma usa l'uno o
   l'altro secondo il campo **Socio** del cliente.
6. In **Aliquota IVA** lascia vuoto per usare l'aliquota predefinita, oppure scrivi quella della voce.
   Sotto il campo compare "Vuota: l'aliquota predefinita (… %)."
   Per un sottoprodotto e per un prodotto finito l'aliquota è obbligatoria: senza, **Salva** resta
   disattivato.
7. Imposta gli altri campi del tipo scelto (sotto) e lascia accesa **Attiva**. **Posizione** decide
   l'ordine delle voci.
8. Premi **Salva**.

Una voce che non vuoi più usare si spegne con **Attiva**: resta nei documenti che la usano. **Elimina
voce** funziona solo se nessun addebito la usa.

### Molitura

- Unità **al kg** o **al quintale**. Un prezzo al quintale diventa al kg dividendo per 100: 13,50
  €/q.le è 0,1350 €/kg.
- Un listino ha al massimo una voce di molitura attiva.
- **Quantità minima**, nell'unità della voce: se la partita pesa meno, si aggiunge la riga
  "Integrazione al minimo".
- **Importo minimo**: se la molitura costa meno, si aggiunge l'integrazione fino a quell'importo.
- Con entrambi i minimi vale l'integrazione più alta.

Esempio, molitura a 12,00 €/q.le con minimo di 2 quintali, partita di 150 kg: molitura 18,00 € più
integrazione 6,00 € (i 50 kg mancanti), totale 24,00 €. Con un importo minimo di 20,00 € al posto
della quantità, l'integrazione è di 2,00 €. Con entrambi i minimi si applicano i 6,00 €.

### Servizi automatici

Una voce di lavaggio, defogliazione, stoccaggio, contenitore o altro con unità **al kg**, **al
quintale** o **forfettaria** può avere **Automatica su ogni partita**: diventa una riga di ogni
partita, calcolata sui kg di olive (una volta sola se forfettaria). Le altre voci si aggiungono a
mano negli [addebiti della partita](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/),
con la quantità: le latte a pezzi, lo stoccaggio in kg per mese, le ore.

### Sottoprodotto

Il prezzo a cui il frantoio vende un sottoprodotto (sansa, nocciolino) a sacco, usato dalla
vendita dei [sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/), mai negli addebiti
di una partita.

- Scegli l'articolo in **Articolo del sottoprodotto**.
- L'unità è sempre **al pezzo** (il sacco) e la voce non è mai automatica.
- **Aliquota IVA** è obbligatoria: per un sottoprodotto non vale l'aliquota predefinita dell'olio.
- Un listino ha al massimo una voce attiva per articolo.

### Prodotto finito

Il prezzo di una confezione del prodotto finito del frantoio, usato dalla vendita al
[banco](/manuale/funzioni/vendite/banco/), mai negli addebiti di una partita. Senza questa voce il
banco non mette in vendita l'articolo.

- Scegli l'articolo in **Articolo del prodotto finito**. L'elenco mostra gli articoli attivi,
  creati in [Etichette](/manuale/funzioni/prodotto/etichette/).
- L'unità è sempre **al pezzo** (la confezione) e la voce non è mai automatica.
- **Aliquota IVA** è obbligatoria: il banco non usa mai l'aliquota predefinita.
- Un listino ha al massimo una voce attiva per articolo.

Il banco vende al **Prezzo non socio**, oppure al **Prezzo socio** se la vendita ha un cliente
socio: scelto il cliente, il banco rilegge i prezzi (vedi
[Banco](/manuale/funzioni/vendite/banco/#vendere-al-banco)).

## Impostare la molenda

La molenda è il pagamento della molitura in olio, scelto alla
[consegna](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/). Il listino decide come si
calcola.

1. Scegli il listino e vai al riquadro **Molenda**.
2. Scegli il modo:

   | Modo | Molenda trattenuta | Righe pagate in olio |
   |---|---|---|
   | **Non impostata** | il cliente non può pagare in olio | — |
   | **Percentuale dell'olio** | olio prodotto × **Percentuale dell'olio** | molitura e integrazione al minimo, fisse |
   | **Importo convertito a un valore dell'olio** | importo delle righe pagate in olio ÷ **Valore dell'olio** (€/kg) | tutte per default, da scegliere alla consegna |
   | **Kg di olio per quintale di olive** | quintali di olive × **Molenda per quintale** | molitura e integrazione al minimo, fisse |

3. Compila il campo del modo scelto: percentuale da 0 a 100, valore dell'olio in €/kg, kg per
   quintale da 0 a 60.
4. Premi **Salva molenda**.

Esempio: molenda al 10 % su 37,79 kg di olio prodotto: si trattengono 3,78 kg e si restituiscono
34,01 kg. A controvalore, righe per 55,00 € con l'olio a 9,00 €/kg: 6,11 kg. I kg si arrotondano
al centesimo.

La molenda si può cambiare anche su un listino in uso: vale per le consegne registrate dopo.

Con i prezzi **IVA esclusa** il modo **Importo convertito a un valore dell'olio** converte l'importo
senza IVA: l'IVA delle righe pagate in olio resta scoperta. Vedi
[Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/#regole-e-controlli).

## Regole e controlli

**Listino in uso.** Quando gli addebiti chiusi di almeno una partita usano le voci di un listino,
compare **Listino in uso: duplicalo** e le voci della molitura e dei servizi non si modificano più:
né prezzi, né nuove voci, né eliminazioni. I prezzi di una partita chiusa restano quelli che il
cliente ha visto. Per cambiarli duplica il listino con una nuova data di inizio.

Le voci di sottoprodotto e di prodotto finito restano modificabili, perché non sono mai addebiti
di una partita: su un listino in uso **Modifica** compare solo sulle loro righe, e **Nuova voce**
offre solo i tipi **Sottoprodotto** e **Prodotto finito**. Puoi anche eliminarle.

**Eliminare un listino.** Si elimina solo se nessuna riga di addebito, aperta o chiusa, usa le sue
voci. Le sue voci vengono eliminate con lui. Su un listino in uso **Elimina listino** non compare.

**Prezzo delle pesate.** Quando una pesata viene validata, il suo prezzo al kg viene dalla voce di
molitura attiva del listino in vigore il giorno della pesata, da socio o non socio. Cambiare il
listino dopo non cambia le pesate già validate: un nuovo prezzo su pesate già validate lo applica
un amministratore dai [ricavi](/manuale/funzioni/controllo/ricavi/).

**IVA.** La pagina indica come si leggono i prezzi, con l'aliquota predefinita ("aliquota
predefinita … %"):

- **Prezzi IVA inclusa** (scelta di default): i prezzi sono gli importi che il cliente paga.
- **Prezzi IVA esclusa**: crediti, incassi e portale del cliente usano l'importo IVA inclusa,
  calcolato con l'aliquota di ogni voce.

La scelta è di un amministratore, in [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
nella sezione **Crediti e incassi**, campo **Prezzi del listino**. Cambiarla vale per le partite i cui
addebiti cambiano o si chiudono dopo: le partite già chiuse tengono l'IVA con cui sono state
chiuse.

L'aliquota predefinita è una [soglia normativa](/manuale/amministrazione/soglie-normative/)
(`DEFAULT_VAT_RATE`), oggi del 4 %: per la revisione di dominio è l'aliquota del bene prodotto,
l'olio (DPR 633/72 art. 16 c. 3), ed è da confermare con il commercialista. Se manca, ogni voce
deve avere la sua aliquota: la pagina lo dice sotto **Aliquota IVA**.

**Altri rifiuti al salvataggio:** due voci con lo stesso codice nello stesso listino; una seconda
voce di molitura attiva; un sottoprodotto o un prodotto finito senza articolo, senza aliquota, non
a pezzo o automatico; una seconda voce attiva per lo stesso articolo.

## Problemi frequenti

**"Il listino è usato da addebiti chiusi: duplicalo con una nuova data per cambiare i prezzi."**
Il listino è in uso. Premi **Duplica**, metti la data da cui valgono i nuovi prezzi e correggi le
voci del nuovo listino.

**"Esiste già un listino con questa data di inizio."** Scegli un'altra data in **Valido dal**.

**"La voce è usata da addebiti aperti: eliminali prima, o disattiva la voce."** Spegni **Attiva**
invece di eliminarla.

**Una pesata nuova ha il prezzo vecchio.** Guarda la data della pesata e la data **Valido dal** del
nuovo listino: vale il listino iniziato entro il giorno della pesata.

**Le pesate hanno il prezzo di molitura a 0,00 €.** Il listino in vigore il giorno della pesata non
ha una voce di molitura attiva (o non c'è un listino), e il prezzo delle impostazioni è 0,00 €.
Aggiungi o riattiva la voce **Molitura** nel listino; per le pesate già validate un amministratore
applica il prezzo dai [ricavi](/manuale/funzioni/controllo/ricavi/).

**I pulsanti di modifica non ci sono.** La pagina dice "Solo gli amministratori modificano il
listino.", oppure sei senza rete. Su un listino in uso **Modifica** compare solo sulle voci di
sottoprodotto e di prodotto finito.

**Un articolo non compare in Articolo del prodotto finito.** L'articolo non è attivo. Accendi
**Attivo** nella scheda **Articoli** di [Etichette](/manuale/funzioni/prodotto/etichette/).

## Vedi anche

- [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
- [Ricavi](/manuale/funzioni/controllo/ricavi/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Soglie normative](/manuale/amministrazione/soglie-normative/)

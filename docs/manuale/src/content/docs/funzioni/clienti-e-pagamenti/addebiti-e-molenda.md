---
title: Addebiti e molenda
description: Le righe che una partita deve pagare, la loro chiusura e la consegna dell'olio, con il pagamento in denaro o in olio (molenda).
sidebar:
  order: 3
---
<!-- uc: UC-PAG-02, UC-OLI-01, UC-OLI-02 -->


Gli addebiti sono le righe che il cliente paga per una [partita](/manuale/riferimento/glossario/):
la molitura, l'integrazione al minimo, i servizi automatici e le righe aggiunte a mano (latte,
stoccaggio, ore). I prezzi vengono dal [listino](/manuale/funzioni/clienti-e-pagamenti/listino/).
Alla consegna dell'olio l'ufficio registra come il cliente paga: in denaro, oppure in parte in olio,
con la molenda.

Si lavora dalla scheda della partita in coda: dal menu, in **Lavorazione**, apri **Coda**.

<!-- screenshot: charges-flyout | /queue | office | Addebiti di una partita completata con il totale -->

![Addebiti di una partita completata con il totale](../../../../assets/screenshot/charges-flyout.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere gli addebiti di una partita | sì | sì | sì | — | — | — |
| Aggiungere ed eliminare righe, chiudere gli addebiti | sì | sì | sì | — | — | — |
| Riaprire addebiti chiusi | sì | sì | — | — | — | — |
| Registrare la consegna e la molenda | sì | sì | sì | — | — | — |
| Annullare una consegna | sì | sì | sì | — | — | — |
| Cambiare il prezzo al kg di pesate già validate ([Ricavi](/manuale/funzioni/controllo/ricavi/)) | sì | sì | — | — | — | — |
| Segnare ritirata una partita senza registrare la consegna ([Coda](/manuale/funzioni/conferimento/coda/)) | sì | sì | sì | sì | — | — |

Il **Tablet** non vede né prezzi né importi: può segnare il ritiro, ma la consegna con la molenda la
registra l'ufficio. Addebiti e consegna funzionano solo con la rete. Le partite del conto proprio
del frantoio non hanno addebiti né consegna.

## Vedere gli addebiti di una partita

1. Dal menu, in **Lavorazione**, apri **Coda**.
2. Sulla scheda della partita premi **Addebiti**. Il pulsante compare dalla molitura in poi (**In
   molitura**, **Completato**, **Ritirato**) e sulle partite tornate in coda che hanno ancora righe.
   Con gli addebiti chiusi il pulsante è **Addebiti (chiusi)**.
3. Si apre **Addebiti della partita n.** con il numero della partita. In testa c'è il listino usato,
   oppure "Nessun listino: molitura al prezzo delle impostazioni".

Le righe, con il loro distintivo:

| Riga | Distintivo | Come si calcola |
|---|---|---|
| Molitura | **auto** | kg netti delle pesate × prezzo al kg applicato a ogni pesata, una riga per ogni prezzo diverso; per una partita senza pesate, kg indicati a mano × prezzo |
| Integrazione al minimo | **minimo** | quello che manca al minimo della voce di molitura (vedi [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/#molitura)) |
| Servizi automatici | **auto** | kg di olive della partita × prezzo, oppure una volta sola se forfettari |
| Righe a mano | — | quantità × prezzo della voce |
| Righe pagate in olio | **olio** | segnate alla consegna con la molenda |

Sotto le righe ci sono il **Totale** e il totale IVA inclusa con l'IVA che contiene. Finché gli
addebiti sono aperti le righe automatiche si ricalcolano: una pesata aggiunta cambia la molitura.

## Aggiungere una riga

1. Apri gli addebiti della partita.
2. In **Voce** scegli il servizio. L'elenco ha le voci attive del listino della partita, con il
   prezzo da socio o non socio del cliente; la molitura e i sottoprodotti non ci sono.
3. Scrivi la **Quantità** nell'unità della voce (per esempio 3 per tre latte).
4. Se serve, scrivi la **Nota (facoltativa)**, poi premi **Aggiungi**. Compare "Riga aggiunta".

Esempio: 3 latte a 4,00 € l'una fanno una riga di 12,00 €. Il pulsante **Annulla ultima azione**
della barra in alto elimina la riga appena aggiunta.

Per eliminare una riga a mano usa **Elimina riga** sulla riga. Le righe automatiche non si
eliminano.

## Chiudere gli addebiti

Chiudi gli addebiti quando la partita è completa e il totale è giusto. La
[consegna](#registrare-la-consegna) li chiude da sola.

1. Apri gli addebiti e premi **Chiudi addebiti**.
2. Leggi il totale nella conferma **Chiudere gli addebiti?** e premi **Chiudi addebiti**.
   Compaiono "Addebiti chiusi" e la data e l'utente della chiusura.

Alla chiusura le righe automatiche vengono salvate con i prezzi, le descrizioni e l'IVA di quel
momento. Da lì un cambio del listino o delle regole IVA non cambia più quello che la partita deve.
Finché gli addebiti sono chiusi il programma rifiuta, per quella partita:

- nuove pesate e modifiche di peso, prezzo o cliente delle sue pesate;
- la modifica dei kg o del cliente della partita;
- il ritorno da molitura a coda;
- il cambio del prezzo dalla pagina dei [ricavi](/manuale/funzioni/controllo/ricavi/).

Per correggere, un amministratore riapre gli addebiti.

## Riaprire gli addebiti

Solo gli amministratori.

1. Apri gli addebiti chiusi e premi **Riapri addebiti**.
2. Conferma: le righe automatiche vengono ricalcolate dal listino, quelle a mano restano.
   Compare "Addebiti riaperti". La riapertura resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/).

La riapertura è rifiutata:

- se la partita ha una consegna registrata: prima [annulla la consegna](#annullare-una-consegna);
- se gli addebiti sono in una fattura elettronica, anche solo in bozza: elimina la bozza o storna la
  fattura con una nota di credito (vedi [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/)).
  La finestra degli addebiti dice lo stato della fattura e la apre.

## Registrare la consegna

La consegna registra l'olio restituito al cliente e come paga la molitura. Si registra su una
partita **Completato**, che diventa **Ritirato**, oppure su una partita già **Ritirato** senza
consegna (il tablet l'ha segnata ritirata): in quel caso si registra soltanto.

1. Dal menu, in **Lavorazione**, apri **Coda** e premi **Consegna** sulla scheda della partita.
2. Nella finestra **Consegna della partita n. N** controlla **Olio prodotto (kg)**, **Olio prodotto
   (L)**, **Resa** e **Molenda del listino**. Se l'olio è in deposito nelle botti del frantoio
   compare **Olio in deposito nella botte** con la botte.
3. In **Pagamento della molitura** scegli **In denaro** oppure **In olio (molenda)**. Il pagamento
   in olio non si può scegliere senza olio prodotto o senza la molenda nel listino della partita.
4. Con la molenda, in **Righe pagate in olio** controlla le righe che l'olio paga. Il resto si
   paga in denaro. Con **Importo convertito a un valore dell'olio** spunta tu le righe. Con la
   molenda a percentuale o a quintale le caselle sono bloccate sulla molitura e sull'integrazione
   al minimo, e sotto il titolo compare "Con la molenda a percentuale o a quintale l'olio paga le
   righe della molitura." (vedi [Regole e controlli](#regole-e-controlli)).
5. Per trattenere kg diversi da quelli calcolati spunta **Modifica i kg della molenda**, scrivi la
   **Molenda applicata** (sotto vedi quella calcolata) e il **Motivo della modifica**.
6. In **Botte del frantoio per la molenda** scegli dove caricare l'olio della molenda. L'elenco
   mostra i litri liberi di ogni botte. Con l'olio in deposito puoi lasciare la stessa botte.
7. Solo con l'olio in deposito: in **Olio ritirato ora** scrivi i kg che il cliente porta via. Il
   resto rimane in deposito; scrivi 0 se non ritira nulla.
8. Se serve, scrivi le **Note**. In **Data della consegna** lascia vuoto per oggi, oppure indica la
   data reale se registri dopo. Con una data oltre il termine SIAN compare il campo del motivo della
   registrazione tardiva (vedi [Regole e controlli](#regole-e-controlli)).
9. Controlla il risultato: **Molenda**, **Olio da restituire** (con il deposito: **Olio ritirato**
   e **In deposito**) e **Da pagare in denaro**, con l'indicazione IVA inclusa o esclusa.
10. Se compaiono **Avvisi**, leggili. Quelli da confermare chiedono una spunta o un motivo; il
    pulsante diventa **Conferma e registra**.
11. Premi **Registra la consegna**. Compare "Consegna della partita n. N registrata" e la scheda mostra il
    distintivo **Molenda** con i kg, oppure **Consegnata**.

<!-- screenshot: delivery-modal | /queue | office | Consegna con pagamento in olio e molenda calcolata -->

![Consegna con pagamento in olio e molenda calcolata](../../../../assets/screenshot/delivery-modal.png)

Nella stessa operazione il programma:

- chiude gli addebiti e segna **olio** le righe pagate con la molenda;
- apre il credito della partita per la parte da pagare in denaro, IVA inclusa, e vi imputa gli
  acconti del cliente non ancora imputati (vedi
  [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#imputare-un-acconto));
- registra i movimenti dell'olio: la restituzione al cliente e il carico della molenda nella botte
  del frantoio;
- prepara le registrazioni del [registro SIAN](/manuale/funzioni/sian/registro/). Nel SIAN la
  molenda è uno scarico dal proprietario e un carico "C4 – Carico olio da molenda", codice riservato
  ai frantoi (guida SIAN §8.11.1 e §8.13.13).

Esempio: molenda al 10 % su 37,79 kg di olio. Si trattengono 3,78 kg e se ne restituiscono 34,01. Se
la molenda paga la molitura da 55,00 € e il cliente ha anche 2 latte da 4,00 €, **Da pagare in
denaro** è 8,00 €.

## Annullare una consegna

1. Sulla scheda della partita ritirata premi **Annulla consegna**.
2. Leggi la conferma **Annullare la consegna della partita n. N?**. Dice che cosa succede agli
   addebiti e alla partita:
   - se li ha chiusi la consegna: «I movimenti di botte della consegna vengono stornati, gli
     addebiti riaperti e la partita torna "pronta".»;
   - se erano già chiusi prima della consegna: «I movimenti di botte della consegna vengono
     stornati e la partita torna "pronta"; gli addebiti, chiusi prima della consegna, restano
     chiusi.».

   Se la partita era stata segnata ritirata prima della consegna, la conferma dice invece che
   resta ritirata: «I movimenti di botte della consegna vengono stornati e gli addebiti riaperti;
   la partita, ritirata prima della consegna, resta ritirata.» oppure «I movimenti di botte della
   consegna vengono stornati e la partita, ritirata prima della consegna, resta ritirata; gli
   addebiti, chiusi prima della consegna, restano chiusi.».
3. Premi **Annulla consegna**. Compare "Consegna della partita n. N annullata" e la partita torna
   **Completato**. Se era già ritirata prima della consegna, compare "Consegna della partita n. N
   annullata: la partita era già ritirata e resta ritirata". Sotto, il messaggio dice che cosa è
   successo agli addebiti: "Gli addebiti chiusi dalla consegna sono di nuovo aperti." oppure "Gli
   addebiti, chiusi prima della consegna, restano chiusi.".

L'annullamento riapre solo gli addebiti che la consegna aveva chiuso, anche quando lo fa
l'**Ufficio**. Gli addebiti chiusi a mano prima della consegna restano chiusi: se vanno cambiati, li
riapre un amministratore. Dopo l'annullamento ricontrolla le righe e, se non vanno cambiate, chiudi
di nuovo gli addebiti o registra subito la nuova consegna.

I movimenti non si cancellano mai: si registra il movimento contrario, "Annullamento consegna".
L'annullamento è rifiutato se:

- alla partita sono imputati incassi, compresi gli acconti che la consegna ha imputato da sola. Il
  messaggio dice l'importo: "Alla partita sono imputati … di incassi, anche acconti: togli le
  imputazioni dal conto del cliente, poi annulla la consegna.". Togli le imputazioni dalla scheda
  **Contabilità** del cliente (vedi
  [Togliere un'imputazione](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#togliere-unimputazione)):
  l'incasso resta come acconto e si imputa di nuovo alla nuova consegna;
- l'olio restituito con la consegna è in un DDT emesso. Il messaggio dice numero e data del DDT:
  "Il ritiro è nel DDT … del …: annulla prima il DDT in Confezionamento, poi la consegna.". Un
  amministratore annulla il DDT (vedi
  [Annullare un DDT](/manuale/funzioni/prodotto/confezionamento/#annullare-un-ddt)), poi annulli la
  consegna;
- il frantoio ha già usato l'olio della molenda e la botte andrebbe sotto zero;
- gli addebiti sono in una fattura elettronica.

## Regole e controlli

**Calcolo della molenda.** Viene dal modo scelto nel listino della partita: percentuale dell'olio,
importo convertito a un valore dell'olio, kg di olio per quintale di olive (vedi
[Impostare la molenda](/manuale/funzioni/clienti-e-pagamenti/listino/#impostare-la-molenda)). I kg si
arrotondano al centesimo. La molenda modificata a mano va da 0 all'olio prodotto, con al massimo due
decimali e un motivo. Se la molenda calcolata supera l'olio prodotto, il programma chiede di
scrivere quella trattenuta, con il motivo.

**Righe pagate in olio.** Con **Percentuale dell'olio** e **Kg di olio per quintale di olive** la
molenda trattenuta non dipende dalle righe: l'olio paga sempre la molitura e l'integrazione al
minimo, e le altre righe si pagano in denaro. Per questo le caselle di **Righe pagate in olio** sono
bloccate: un'altra scelta farebbe pagare la molitura due volte, o un servizio senza olio. Con
**Importo convertito a un valore dell'olio** scegli tu le righe: la molenda è il loro importo diviso
il valore dell'olio.

:::caution
Con **Importo convertito a un valore dell'olio** e i prezzi del listino **IVA esclusa**, la molenda
converte l'importo senza IVA delle righe pagate in olio, ma la consegna le considera pagate IVA
compresa: l'IVA di quelle righe non la paga nessuno, né in olio né in denaro. In quel caso scrivi in
**Molenda applicata** i kg calcolati sull'importo IVA inclusa, con il motivo, e verifica il
trattamento con il commercialista.
:::

**Botte della molenda.** Per regola la molenda va sempre in una botte del frantoio: senza botte la
consegna è rifiutata. Se un amministratore spegne la regola, la consegna passa con l'avviso
"Molenda senza botte: l'olio della molenda non viene caricato in alcuna botte del frantoio." e nel
SIAN manca il carico. Una botte ritirata non si usa. Una botte con olio di altri proprietari è
rifiutata o segnalata secondo la regola delle botti con più proprietari; una botte con olio di
origine diversa (biologico, DOP) dà un avviso, da confermare se la regola lo chiede. Queste regole
sono in [Regole amministrative](/manuale/amministrazione/regole-amministrative/), sezione **Giacenze**.

**Fascicolo aziendale.** Un produttore che cede olio come molenda deve avere il fascicolo aziendale
nella campagna della molitura. Senza, compare "Il cliente non ha un fascicolo aziendale valido:
verifica prima di ricevere olio come molenda." e, secondo la regola dell'autoconsumo, la consegna
chiede un motivo scelto da un elenco, è rifiutata, oppure chiede solo una spunta. Vedi
[Autoconsumo](/manuale/funzioni/sian/autoconsumo/).

**Documento dell'olio ceduto.** Ogni molenda mostra "L'olio ceduto in pagamento va documentato.":
la molenda è una permuta, e le due prestazioni si tassano separatamente (DPR 633/72 art. 11; dal
1/1/2027 TU IVA, D.Lgs. 10/2026, art. 30). Il trattamento IVA puntuale è una domanda aperta al
commercialista. Per un cliente con regime IVA **Produttore agricolo esonerato** compare anche
"Produttore agricolo esonerato: l'olio ceduto come molenda richiede l'autofattura.": chi acquista
emette la fattura al posto suo (DPR 633/72 art. 34 c. 6; dal 1/1/2027 TU IVA art. 133 c. 5).

**Importo da certificare.** La molitura pagata in olio va comunque certificata per intero: contanti
più il valore dell'olio. Se il documento fiscale copre meno, dal giorno dopo la consegna si apre il
punto "Molitura non certificata" in [Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/).

**Consegna registrata dopo.** **Data della consegna** non può essere nel futuro, né prima della fine
della molitura, né più vecchia di un anno. Oltre il termine di registrazione SIAN (6 giorni,
[soglia normativa](/manuale/amministrazione/soglie-normative/) `SIAN_REG_DAYS`; 7 con la regola
**Frantoio in zona senza banda larga (7 giorni)**) serve il **Motivo della registrazione tardiva**,
da 10 a 200 caratteri: il campo dice quanti giorni sono passati e il termine. Finché il motivo non
ha da 10 a 200 caratteri, **Registra la consegna** resta disattivato. Se il server trova la data
oltre il termine e il motivo manca, la consegna è rifiutata con «Registrazione oltre il termine di
… giorni: indica il motivo (da 10 a 200 caratteri).», con il termine in vigore.

**Blocchi.** La consegna è rifiutata anche se:

- l'olio della partita ha una correzione in attesa della seconda conferma;
- il cliente ha punti di riconciliazione aperti che le regole impostano su **Blocca la consegna**;
- la consegna è già registrata, o la partita non è **Completato** né **Ritirato**;
- gli addebiti sono cambiati mentre la finestra era aperta: chiudi e riapri **Consegna**.

**Ritiro senza consegna.** Il tablet può segnare **Ritirato** una partita senza consegna. Il
programma apre allora un credito provvisorio pari agli addebiti; la consegna si registra dopo
dall'ufficio e lo rende definitivo. Il ritiro con saldo aperto è solo un avviso, salvo la regola
che blocca il tablet (vedi [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/#ritiro-con-saldo-aperto)).

## Problemi frequenti

**Il pulsante Addebiti non c'è.** La partita è ancora in coda e non ha righe: le righe si aggiungono
dalla molitura in poi.

**"Gli addebiti della partita sono chiusi."** La partita è chiusa o consegnata. Un amministratore
riapre gli addebiti (dopo aver annullato la consegna, se c'è).

**"Il pagamento in olio richiede la molenda nel listino della partita."** Il listino della partita
non ha un modo di molenda. Un amministratore lo imposta nel [listino](/manuale/funzioni/clienti-e-pagamenti/listino/#impostare-la-molenda).

**"Le regole richiedono una botte del frantoio per la molenda."** Scegli una botte in **Botte del
frantoio per la molenda**.

**"Ci sono punti di riconciliazione aperti su questa partita: chiudili prima della consegna."**
Il blocco vale per tutti i punti aperti del cliente impostati su **Blocca la consegna**, anche se
riguardano altre partite, incassi o documenti. Risolvi o chiudi i punti del cliente in
[Riconciliazione](/manuale/funzioni/clienti-e-pagamenti/riconciliazione/).

**"Alla partita sono imputati … di incassi, anche acconti: togli le imputazioni dal conto del
cliente, poi annulla la consegna."** Sulla partita ci sono incassi imputati per l'importo indicato,
anche un acconto che la consegna ha imputato da sola. Togli le imputazioni dalla scheda
**Contabilità** del cliente, poi annulla la consegna. Storna l'incasso solo se è sbagliato: lo fa un
amministratore.

**"Il ritiro è nel DDT … del …: annulla prima il DDT in Confezionamento, poi la consegna."** L'olio
restituito con la consegna è già nel DDT indicato. Un amministratore annulla il DDT, poi annulli la
consegna. Se il programma non riesce a leggere il DDT, il messaggio è "Il ritiro è in un DDT emesso:
annulla prima il DDT.".

**"Con la molenda a percentuale o a quintale l'olio paga solo le righe della molitura: chiudi e
riapri la consegna."** La scelta delle righe pagate in olio non vale per il modo di molenda del
listino, per esempio perché il listino è cambiato mentre la finestra era aperta. Chiudi la finestra
e riapri **Consegna**: la finestra riparte dalle righe che il listino della partita prevede.

## Vedi anche

- [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/)
- [Coda](/manuale/funzioni/conferimento/coda/)
- [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/)
- [Botti](/manuale/funzioni/molitura/botti/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)

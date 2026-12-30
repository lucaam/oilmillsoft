---
title: Classificazione e certificazione
description: Registrare la categoria dell'olio dopo l'analisi (T10, O0, T11, O1), la certificazione DOP/IGP (C9) e i campi DOP/IGP delle righe SIAN.
sidebar:
  order: 4
---
<!-- uc: UC-SIA-03, UC-QUA-01 -->


La molitura registra l'olio come **Olio in attesa di classificazione** (T0A e T0B: guida SIAN v6
p. 77). Dopo l'analisi l'ufficio registra la categoria dell'olio di un proprietario in una botte:
è la classificazione. Dalla classificazione nasce una bozza nel
[registro SIAN](/manuale/funzioni/sian/registro/):

- T10 per l'olio di un cliente e O0 per l'olio del frantoio, quando l'olio era in attesa
  di classificazione;
- T11 per l'olio di un cliente e O1 per l'olio del frantoio, per un cambio di categoria di
  un olio già classificato (un declassamento).

Le righe che seguono (ritiri T6, confezionamento TL e le altre) prendono la nuova categoria.

Una classificazione dall'olio in attesa (T10 o O0) dà la categoria anche ai lotti dello stesso
proprietario confezionati «in attesa» da quella botte: quelli non stornati, confezionati dopo
l'ultimo carico della botte e non oltre il giorno della classificazione. Un cambio di categoria (T11
o O1) non tocca i lotti. Vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/#categoria-dellolio).

Per l'olio DOP/IGP del frantoio questa pagina spiega anche la certificazione dell'organismo
di controllo (C9) e i campi DOP/IGP delle righe.

Dal menu, in **Amministrazione**, apri **Registro SIAN**, poi la scheda **Classificazioni** o **Certificazioni DOP/IGP**.
Dalla scheda di una botte, **Classificazioni SIAN** apre le classificazioni di quella botte. Dalla
bozza di una T0B o di una C4, **Classifica l'olio della botte** apre le classificazioni della sua
botte (vedi [Registro SIAN](/manuale/funzioni/sian/registro/#la-categoria-dellolio-molito)).

## Chi può fare cosa

I ruoli **Tablet**, **Mulettista** e **Visualizzatore** non hanno accesso.

| Azione | **Superuser** | **Amministratore** | **Ufficio** |
|---|---|---|---|
| Vedere classificazioni e certificazioni | Sì | Sì | Sì |
| Classificare l'olio (**Classifica olio**) | Sì | Sì | Sì |
| Stornare una classificazione | Sì | Sì | No |
| Registrare una certificazione DOP/IGP | Sì | Sì | Sì |
| Annullare una certificazione | Sì | Sì | No |
| Completare i campi DOP/IGP di una bozza | Sì | Sì | Sì |
| Confermare le bozze T10, O0, T11, O1, C9 | Sì | Sì | Secondo la regola **Chi conferma** |

## Classificare l'olio

1. Nella scheda **Classificazioni** premi **Classifica olio**. Si apre **Classifica l'olio**.
2. Scegli la **Botte**.
3. Scegli il **Proprietario**: l'elenco mostra chi ha olio nella botte oggi, con i kg. Per un
   cliente che non compare scegli **Un altro cliente…**; per l'olio del frantoio **Frantoio (conto
   proprio)**.
4. Indica la **Data della classificazione**: non futura e non prima dell'inizio del registro.
5. Scegli la **Categoria dopo l'analisi**: extravergine, vergine o lampante.
6. Lascia la **Categoria di partenza** su **Quella del registro**, salvo casi particolari: è la
   categoria che il registro dà a quell'olio quel giorno.
7. Indica l'analisi su cui si basa la classificazione. Scegli un'analisi registrata in
   [Qualità](/manuale/funzioni/molitura/qualita/): il suo rapporto di prova diventa il documento
   della riga. In alternativa scrivi il **Riferimento dell'analisi** (rapporto di prova o panel
   test, al massimo 60 caratteri).
8. Scrivi il **Motivo**, da 10 a 300 caratteri, senza dati personali.
9. Premi **Registra la classificazione**.

Compare "Classificazione registrata: ... kg, bozza ... nel registro." I kg sono la giacenza del
proprietario nella botte alla fine del giorno scelto. La bozza va rivista e confermata come le
altre.

Se nella botte restano lotti del proprietario confezionati «in attesa» prima dell'ultimo carico, il
messaggio diventa un avviso e aggiunge **Un lotto imbottigliato prima dell'ultimo carico della botte
resta in attesa di classificazione.** oppure **N lotti imbottigliati prima dell'ultimo carico della
botte restano in attesa di classificazione.** Quei lotti contengono un olio diverso da quello
analizzato: la classificazione non dà loro la categoria. Quando un lotto ha preso tutto l'olio del
proprietario, il rifiuto "Il proprietario non ha olio in questa botte in quella data." aggiunge
"Il lotto imbottigliato con il suo olio resta in attesa di classificazione." oppure "I … lotti
imbottigliati con il suo olio restano in attesa di classificazione.". Il numero conta tutti i lotti
del proprietario confezionati «in attesa» da quella botte fino al giorno scelto, anche quelli
confezionati dopo l'ultimo carico: nessuno prende la categoria.

<!-- screenshot: sian-classifica | /sian_registry?tab=classifications | office | Il modulo Classifica l'olio con botte, proprietario e categoria -->

![Il modulo Classifica l'olio con botte, proprietario e categoria](../../../../assets/screenshot/sian-classifica.png)

### Le regole della qualità

La classificazione segue le regole della scheda **Qualità** delle Regole amministrative:

- con le regole predefinite una classificazione in extravergine o vergine richiede un'analisi: senza, il
  programma la rifiuta;
- con le regole predefinite una classificazione in lampante senza analisi chiede una conferma con un motivo;
- il programma rifiuta la classificazione se l'analisi non dimostra la categoria scelta e, con
  le regole predefinite, se il campione è precedente all'ultimo carico della botte;
- se mancano parametri chimici chiede una conferma con un motivo.

Le prime due regole valgono anche per la categoria di una bozza T0A, T0B o C4: una categoria che la
regola blocca compare nella bozza solo se un'analisi la dimostra, altrimenti l'olio resta in attesa
di classificazione (vedi
[Registro SIAN](/manuale/funzioni/sian/registro/#la-categoria-dellolio-molito)). I dettagli sono in
[Qualità](/manuale/funzioni/molitura/qualita/).

## Stornare una classificazione

Una classificazione sbagliata non si modifica: gli amministratori la stornano. Lo storno riporta a
**Olio in attesa di classificazione** i lotti che la classificazione aveva aggiornato, se non sono
stornati e hanno ancora quella categoria. Le righe del registro di quei lotti seguono, come quando
cambia il fatto (vedi [Quando il fatto cambia](/manuale/funzioni/sian/registro/#quando-il-fatto-cambia)).

1. Nella scheda **Classificazioni** trova la classificazione. Filtra per **Botte**,
   **Proprietario** (**Qualsiasi proprietario** oppure **Frantoio (conto proprio)**), **Cliente** e
   **Stato** (**Tutte**, **Attive**, **Stornate**). I filtri restano nell'indirizzo della pagina.
2. Premi **Storna**.
3. Scrivi il **Motivo**, da 10 a 300 caratteri, e premi **Storna**. Compare "Classificazione #…
   stornata.".

La classificazione resta nello storico come **Stornata**. La sua bozza si annulla; se la riga era
già inviata, nasce un annullamento da confermare. Se serve, registra la classificazione giusta.

Nella botte possono esserci lotti dello stesso proprietario passati da «in attesa» alla categoria
della classificazione dopo che è stata registrata, ma senza il collegamento alla classificazione.
Lo storno li lascia nella loro categoria e il messaggio li nomina con il codice del lotto: "Il lotto
… non torna in attesa di classificazione: controllane la categoria." oppure "I lotti … non tornano
in attesa di classificazione: controllane la categoria.". Fino a tre lotti il messaggio li elenca
tutti, per esempio «L26-0001, L26-0002 e L26-0003»; con più di tre nomina i primi due e quanti sono
gli altri, per esempio «L26-0001, L26-0002 e altri 3». Gli stessi lotti sono nell'evento dello
storno, nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/#cosa-registra).

Il programma non cambia nulla da solo: controlla la categoria di quei lotti e, se va cambiata, vedi
[Categoria dell'olio](/manuale/funzioni/prodotto/confezionamento/#categoria-dellolio).

<!-- Decisa il 30/12 dall'integratore su delega del titolare, che può cambiarla (piano di ripresa §4.3, domanda 69): l'avviso lots_not_restored nomina i lotti senza collegamento, che restano nella categoria (27cd2bce; services/bottling.py:1238-1248, services/sian/classifications.py:150-163, SianClassificationsTab.jsx:103-107). -->

## Registrare la certificazione DOP/IGP

La molitura di olive DOP/IGP dà olio "atto a divenire" DOP/IGP (origine 13). Quando l'organismo di
controllo lo certifica, il C9 "Certificazione olio DOP/IGP" cambia l'origine dell'olio della botte
da 13 a 12 (DOP/IGP). Solo un lotto confezionato dopo la certificazione porta in etichetta la
DOP/IGP (guida SIAN v6 pp. 70 e 104-108).

1. Nella scheda **Certificazioni DOP/IGP** premi **Registra certificazione**. Si apre
   **Certificazione DOP/IGP**.
2. Scegli la **Botte**.
3. Indica i **Kg di olio certificato**.
4. Scrivi il **Numero del certificato**, la **Data del certificato** e l'**Organismo di
   controllo**.
5. Indica la **Data della registrazione (C9)**: non prima del certificato, mai futura.
6. Premi **Registra**.

Compare "Certificazione registrata: C9 di ... kg." Nasce la bozza C9, con il certificato come
documento: rivedila e confermala nel registro.

La certificazione vale per l'olio della botte fino al suo prossimo carico. Dopo un nuovo carico,
anche di olio atto a divenire della stessa denominazione, la botte torna "atto a divenire" e la
certificazione compare come **Botte ricaricata**. Gli altri stati sono **In vigore** e
**Annullata**.

### Annullare una certificazione

1. Nella scheda **Certificazioni DOP/IGP** premi **Annulla** sulla certificazione.
2. Scrivi il **Motivo**, da 10 a 300 caratteri, e premi **Annulla**.

La bozza C9 si annulla; una riga già inviata riceve l'annullamento. Non si annulla una
certificazione da cui è stato confezionato un lotto certificato: storna prima il lotto.

## Campi DOP/IGP di una riga

Una riga di olio DOP/IGP ha la sezione **Campi ...** con i campi della guida SIAN (v6 §11.2):

- **Data della raccolta** e **Ora della raccolta**;
- **Data della molitura** e **Ora della molitura**;
- **Annata (campagna)**;
- per il confezionato **Capacità della confezione** e **Contrassegni: serie dal**, **Contrassegni:
  serie al**;
- una volta certificata, **Data del certificato** e **Numero del certificato**.

Quelli che il programma conosce sono già compilati; gli altri li completa l'ufficio nei campi
modificabili della bozza, con il motivo. Le ore si scrivono HH:MM; la capacità in litri, al
massimo con 3 decimali (per esempio 0,750). Quali campi siano obbligatori dipende dal
disciplinare: per questo il controllo **Campi DOP/IGP** è un avviso.

## Regole e controlli

- **Da "in attesa" a una categoria.** Una classificazione (T10, O0) parte sempre dall'olio in
  attesa di classificazione; un cambio di categoria (T11, O1) non torna "in attesa".
- **Il proprietario deve avere olio.** Senza olio del proprietario nella botte quel giorno la
  classificazione è rifiutata.
- **Codice dell'olio dei clienti.** Per l'olio di un cliente il programma usa T10 (guida SIAN v6
  §8.13.8). La circolare ICQRF del 10/07/2025 parla di "O0-Classificazione": è una domanda aperta
  all'ICQRF.
- **Olio DOP/IGP e travasi.** Un travaso che mescola olio DOP/IGP con altro olio fa nascere prima
  il cambio di origine (T11 per l'olio di un cliente, N per quello del frantoio), poi il travaso
  (T12 o M1). T16 e M2 non si usano per l'olio DOP/IGP (guida SIAN v6 §11.2, pp. 104-105).
- **Una sola provenienza.** Si certifica solo l'olio del frantoio atto a divenire DOP/IGP di una
  sola provenienza; i kg non superano l'olio del frantoio nella botte.
- **Lo stesso giorno.** Il programma non considera l'ordine delle operazioni dentro un giorno: un
  ritiro o un confezionamento registrato il giorno della classificazione prende la nuova
  categoria. Conferma la classificazione prima delle uscite.

## Problemi frequenti

**"Il proprietario non ha olio in questa botte in quella data."** Controlla la botte, il
proprietario e la data. Se il carico è registrato dopo, sposta la data della classificazione.

**"La categoria è già quella indicata."** L'olio ha già quella categoria nel registro: non serve
una classificazione.

**"La botte non contiene olio DOP/IGP del frantoio (atto a divenire)."** Nella botte non c'è olio
del frantoio con origine 13. Controlla la provenienza dell'olio in [Botti](/manuale/funzioni/molitura/botti/).

**"L'olio del frantoio nella botte è di provenienze diverse: non si certifica."** La botte
contiene olio di più provenienze. Si certifica solo una provenienza alla volta.

**"Un lotto è stato confezionato come certificato: storna prima il lotto."** Storna il lotto in
[Confezionamento](/manuale/funzioni/prodotto/confezionamento/), poi annulla la certificazione.

## Vedi anche

- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Qualità](/manuale/funzioni/molitura/qualita/)
- [Botti](/manuale/funzioni/molitura/botti/)
- [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/)

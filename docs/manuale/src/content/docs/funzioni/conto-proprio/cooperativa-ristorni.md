---
title: Ristorni
description: Registrare il ristorno deliberato dall'assemblea, ripartirlo tra i soci, approvarlo con la parte a capitale, la parte in denaro e la ritenuta.
sidebar:
  order: 14
---
<!-- uc: UC-COO-04 -->


Il ristorno è la somma che l'assemblea della cooperativa delibera di restituire ai soci in proporzione agli scambi della campagna. La scheda **Ristorni** registra la delibera, la ripartisce tra i soci e, all'approvazione, scrive la parte a capitale nelle quote e la parte in denaro tra le voci da pagare. È solo degli amministratori.

Dal menu, in **Amministrazione**, apri **Soci**, poi la scheda **Ristorni**, e scegli la **Campagna**. Le funzioni della cooperativa devono essere accese: vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

<!-- screenshot: cooperative-ristorni | /cooperative?tab=ristorni | admin | Un ristorno ripartito tra i soci con la parte a capitale e la ritenuta -->

![Un ristorno ripartito tra i soci con la parte a capitale e la ritenuta](../../../../assets/screenshot/cooperative-ristorni.png)

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Vedere i ristorni della campagna | sì | sì | no |
| Registrare, ripartire, approvare ed eliminare un ristorno | sì | sì | no |
| Pagare la parte in denaro (scheda **Liquidazioni**) | sì | sì | no |

**Tablet**, **Mulettista** e **Visualizzatore** non vedono la pagina.

## Registrare un ristorno

1. Nel riquadro **Nuovo ristorno** indica la **Data della delibera** (non futura).
2. In **Delibera** scrivi il riferimento della delibera assembleare, per esempio «Assemblea del 30/04, punto 3».
3. In **Importo deliberato** scrivi il totale in euro.
4. Scegli la **Base di riparto**:
   - **valore dei conferimenti**: il valore dei conferimenti nei piani di liquidazione approvati della campagna;
   - **kg conferiti**: i kg di olive conferiti nella campagna;
   - **valore dei servizi**: l'imponibile delle partite conto terzi del socio con gli addebiti chiusi nella campagna.
5. In **Parte a capitale** scrivi la percentuale che va ad aumentare le quote (0 se tutto in denaro, fino a 100).
6. Premi **Registra**. Il ristorno compare in **Bozza** con il riepilogo "Deliberati …, assegnati …; riparto per …, … % a capitale."

## Ripartire il ristorno

1. Nel ristorno in bozza premi **Ripartisci**. Compare **Ristorno ripartito.**
2. Controlla la tabella **Riparto**: per ogni socio **Ristorno**, **A capitale**, **In denaro**, **Ritenuta** e **A capitale, netto**. Ritenuta e capitale netto si calcolano all'approvazione.

Il programma divide l'importo deliberato in proporzione alla base di ogni socio attivo nella campagna; i centesimi che avanzano vanno ai soci con il resto più alto, così la somma è esattamente l'importo deliberato. Se resta qualcosa da assegnare avvisa "Assegnati … € su … €."

Puoi ripartire di nuovo finché il ristorno è in bozza: il riparto precedente si sostituisce.

## Approvare il ristorno

1. Premi **Approva**. Compare **Ristorno approvato.** con gli avvisi.
2. Per ogni socio il programma scrive:
   - la parte a capitale, meno l'eventuale ritenuta, come movimento **Ristorno a capitale** nelle quote, alla data della delibera (vedi [Libro soci e quote](/manuale/funzioni/conto-proprio/cooperativa-soci/));
   - la parte in denaro come voce **Ristorno** in **Liquidazioni**, elenco **Da pagare ai soci**, con scadenza la data della delibera o, se è passata, il giorno dell'approvazione.
3. Paga la parte in denaro dalla scheda **Liquidazioni**, come un saldo: vedi [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/#pagare-un-socio).

Un ristorno approvato non si modifica né si elimina. Un ristorno in bozza si elimina con **Elimina**.

:::caution
Il movimento **Ristorno a capitale** non si storna dalle quote. Controlla riparto e percentuale a capitale prima di approvare.
:::

## La ritenuta sulla parte a capitale

Con la regola **Ritenuta sui ristorni a capitale** su **Sì**, all'approvazione il programma trattiene la ritenuta dalla parte a capitale dei soci per cui nel libro soci è confermato **Si applica (persona fisica non imprenditore)** (vedi [Confermare la ritenuta](/manuale/funzioni/conto-proprio/cooperativa-soci/#confermare-la-ritenuta-sui-ristorni)). L'aliquota è quella delle [soglie normative](/manuale/amministrazione/soglie-normative/) in vigore alla data della delibera: 12,50 %.

Esempio: parte a capitale di 400,00 €, ritenuta del 12,50 % = 50,00 €. Il movimento **Ristorno a capitale** del socio è di 350,00 €, la colonna **A capitale, netto**. La parte in denaro resta intera.

- Ai soci ancora **Non confermata** la ritenuta non si applica e il programma lo dice: "Ritenuta non applicata ai soci n. …: conferma prima se sono persone fisiche non imprenditori."
- Se per un socio è confermato **Si applica (persona fisica non imprenditore)**, ma la proposta del libro soci dice ora "Dai dati: partecipazione qualificata al capitale, escluso.", il programma non approva il ristorno in silenzio. Sotto il ristorno compare **Serve una conferma** con l'avviso "Ritenuta confermata per i soci n. … prima che la loro partecipazione diventasse qualificata: conferma con un motivo, o cambia la scelta nella scheda del socio.". Hai due strade:
  - la ritenuta resta: scrivi il **Motivo**, da 10 a 200 caratteri, e premi di nuovo **Approva**. Il ristorno si approva con la ritenuta anche per quei soci, e il motivo resta nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/);
  - la partecipazione qualificata è confermata: apri il socio nel [libro soci](/manuale/funzioni/conto-proprio/cooperativa-soci/#confermare-la-ritenuta-sui-ristorni), scegli **Non si applica**, poi torna sul ristorno e premi **Approva**.

  **Approva** resta disattivato finché il motivo non è valido.
  <!-- DA VERIFICARE: scelta provvisoria (services/cooperative_settlement.py:1481-1488): la ritenuta confermata prima che la partecipazione diventasse qualificata chiede una nuova conferma con motivo all'approvazione (409 confirmation_required, withholding_qualified_participation); con il motivo la ritenuta si applica (:1497-1498). La UI mostra i soci e chiede il motivo (RistorniTab.jsx:52-55, :116, :127-129). Da confermare con il titolare. -->
- Se manca l'aliquota in vigore alla data della delibera la ritenuta non si applica: "Manca l'aliquota della ritenuta alla data della delibera."
- Con la ritenuta l'approvazione avvisa "Ritenuta di … € da versare entro il … (…)", con la fonte dell'aliquota. La scadenza è il 16 del mese dopo il trimestre della delibera.

Sul ristorno approvato restano "Ritenuta da versare: … entro il …." e la riga dell'aliquota usata, "Aliquota … dal …: …", con il collegamento **Fonte** al testo della norma, se le soglie normative lo indicano. La norma è quella della soglia in vigore alla data della delibera: con le soglie iniziali, il DL 63/2002 art. 6 c. 2 per una delibera fino al 31/12/2026, l'art. 266 c. 2 del D.Lgs. 117/2026 dal 1/1/2027.

Il programma mostra il debito della cooperativa verso l'Erario, ma non lo registra e non tiene traccia del versamento: la ritenuta si versa fuori dal programma, entro la scadenza indicata.

## Regole e controlli

- **Mai oltre la delibera.** La somma assegnata non supera l'importo deliberato: "L'assegnato (…) supera il ristorno deliberato."
- **Solo soci della campagna.** Ricevono il ristorno solo i soci attivi in qualche momento della campagna; un socio ammesso dopo o uscito prima ne resta fuori.
- **La base di riparto è una scelta.** L'art. 2545-sexies del codice civile (ristorni in proporzione a quantità e qualità degli scambi mutualistici, criteri nello statuto) non è stato riletto: il programma non controlla i criteri dello statuto, applica la base che scegli.
- **IVA del ristorno.** Il trattamento IVA è da verificare con il commercialista, e il programma lo ricorda a ogni approvazione: **Trattamento IVA del ristorno da verificare con il commercialista.** Oggi:
  - la parte in denaro di un ristorno sui conferimenti si paga come maggior compenso, con la fattura per conto del socio (art. 34 c. 7 DPR 633/72);
  - la parte in denaro di un ristorno sui servizi è una riduzione del prezzo dei servizi: nessuna fattura per conto del socio, e il programma propone di preparare a mano la nota di variazione TD04 ("Ristorno dei servizi: nessuna fattura per conto del socio; prepara a mano la nota di variazione TD04 (da verificare).");
  - la parte a capitale non ha fattura: "Parte a capitale (… €): trattamento IVA e ritenuta da verificare."
- **Deduzione.** La nota "Deduzione: …" riporta la norma sulla deduzione dei ristorni per la cooperativa: l'art. 12 del DPR 601/1973 fino al 31/12/2026, l'art. 266 del TU imposte sui redditi (D.Lgs. 117/2026) dal 1/1/2027. Il programma la sceglie in base all'esercizio sociale della campagna, non alla data della delibera; da quale esercizio valga il TU (norme transitorie non lette) è da verificare.
- **Ritenuta.** È facoltativa, si applica su delibera assembleare ai soci persone fisiche, esclusi gli imprenditori dell'art. 65 c. 1 TUIR: DL 63/2002 art. 6 c. 2 fino al 31/12/2026, art. 266 c. 2 del D.Lgs. 117/2026 dal 1/1/2027 (versamento entro il 16 del mese dopo il trimestre della delibera). L'aliquota del 12,50 % è tra le [soglie normative](/manuale/amministrazione/soglie-normative/), dal 2021. Se l'olivicoltore persona fisica con reddito agrario rientri tra i soci a cui si applica è da verificare con il commercialista. Sono esclusi anche i titolari di partecipazioni qualificate: lo dice l'art. 266 c. 2, e le note della soglia in vigore fino al 31/12/2026 lo riportano con l'art. 67 c. 1 lett. c TUIR. La proposta del libro soci li segnala quando il socio ha sottoscritto più del 25 % del capitale. All'approvazione conta la scelta confermata, ma un **Si applica (persona fisica non imprenditore)** confermato per un socio che la proposta dà ora con la partecipazione qualificata chiede una conferma con un motivo (vedi [La ritenuta sulla parte a capitale](#la-ritenuta-sulla-parte-a-capitale)).

## Problemi frequenti

**"Nessun socio con una base di riparto."** Con **valore dei conferimenti** il piano di liquidazione della campagna non è ancora approvato; con **kg conferiti** non ci sono conferimenti; con **valore dei servizi** nessun socio ha partite conto terzi con gli addebiti chiusi nella campagna.

**"Il socio n. … non era attivo nella campagna."** Il socio non era nel libro durante la campagna.

**Dopo Approva compare "Serve una conferma".** Con la regola **Ritenuta sui ristorni a capitale** su **Sì**, un socio con la parte a capitale ha **Si applica (persona fisica non imprenditore)** confermato e la proposta del libro soci lo dà ora con la partecipazione qualificata. L'avviso dice quali soci. Conferma con un motivo, oppure correggi la scelta del socio nel libro soci e approva di nuovo (vedi [La ritenuta sulla parte a capitale](#la-ritenuta-sulla-parte-a-capitale)).

**La colonna Ritenuta è a zero.** La regola **Ritenuta sui ristorni a capitale** è su **No**, la parte a capitale è zero, la ritenuta del socio non è confermata nel libro soci, oppure manca l'aliquota in vigore alla data della delibera.

## Vedi anche

- [Liquidazioni](/manuale/funzioni/conto-proprio/cooperativa-liquidazioni/): il pagamento della parte in denaro
- [Libro soci e quote](/manuale/funzioni/conto-proprio/cooperativa-soci/)
- [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/): le regole
- [Soglie normative](/manuale/amministrazione/soglie-normative/)

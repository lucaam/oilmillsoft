---
title: La campagna
description: La campagna SIAN dal 1° luglio al 30 giugno - numerazione delle partite, cosa cambia al cambio di campagna e cosa controllare prima e dopo.
sidebar:
  order: 8
---
<!-- uc: UC-MOL-06 -->


Il programma ragiona per [campagna](/manuale/riferimento/glossario/) olearia, come il registro SIAN: dal 1° luglio al 30 giugno dell'anno dopo. La campagna ha un'etichetta come 2026/27. È un concetto diverso dalla "campagna di raccolta" che si stampa in etichetta.

Il cambio di campagna è automatico: alla prima operazione dopo il 30 giugno (ora italiana) il programma apre la campagna nuova. Non c'è un pulsante da premere e non c'è una chiusura da fare. Questa pagina dice cosa cambia e cosa controllare.

## La numerazione delle partite

Ogni [partita](/manuale/riferimento/glossario/) riceve un numero progressivo nella sua campagna: la prima partita della campagna è la n. 1. I numeri non si ripetono nella stessa campagna, anche quando due operatori creano una partita nello stesso momento.

- La partita prende la campagna e il numero quando nasce, e li tiene per sempre. Una partita rimessa in coda tiene il suo numero.
- Una partita creata il 30 giugno e molita il 2 luglio resta della campagna vecchia, con il suo numero. L'olio invece conta nella campagna del giorno della molitura: lo vedi così nelle [Statistiche](/manuale/funzioni/controllo/statistiche/) e nel [Registro SIAN](/manuale/funzioni/sian/registro/), dove ogni registrazione appartiene alla campagna della data dell'operazione.
- La ricevuta di conferimento prende invece la campagna del giorno della pesata. Una pesata del 30 giugno messa in partita il 1° luglio ha la ricevuta della campagna vecchia (per esempio 2025/26) e la partita della nuova (2026/27): il cliente trova due campagne diverse sulla ricevuta e nell'area cliente. Per evitarlo, metti in partita entro il 30 giugno le pesate di giugno. Vedi [Ricevute e provenienza](/manuale/funzioni/conferimento/ricevute-e-provenienza/#regole-e-controlli).
- Il numero del cliente, invece, non dipende dalla campagna: è unico e non riparte.

## Cosa cambia al 1° luglio

| Area | Cosa succede |
|---|---|
| Coda | Le partite nuove ripartono dal n. 1. Le partite aperte della campagna vecchia restano in coda con il loro numero. |
| Autoconsumo | La quantità di olio di ogni produttore riparte da zero: il limite dei 350 kg senza fascicolo vale per campagna. Il fascicolo della campagna precedente passa in "da riconfermare" e intanto vale come presente. Le pesate validate degli ultimi 30 giorni della campagna vecchia non ancora in partita entrano nella previsione della nuova (**Pesate di fine campagna precedente**). Vedi [Autoconsumo](/manuale/funzioni/sian/autoconsumo/). |
| Resa prudente | La **Resa della campagna** si imposta campagna per campagna in [Regole amministrative](/manuale/amministrazione/regole-amministrative/), scheda **Conformità**. La campagna nuova parte vuota. |
| Crediti dei soci | Con **Scadenza dei soci** su **A fine campagna**, i crediti dei soci scadono il 30 giugno della campagna della partita. Vedi [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/). |
| Statistiche | La campagna nuova diventa quella corrente; il confronto con la precedente si fa anche "alla stessa data". |
| Incassi, vendite, sansa, acque | Ogni movimento appartiene alla campagna della sua data. |

La cooperativa ha un suo esercizio sociale, che per impostazione predefinita inizia anch'esso a luglio (**Mese di inizio dell'esercizio sociale**): vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

## Prima del 30 giugno

1. Completa o chiudi le partite che si possono chiudere. Quelle che restano aperte tengono la campagna vecchia e il loro numero anche dopo il 1° luglio, accanto alle partite nuove che ripartono da 1: in coda ci possono essere due partite con lo stesso numero di campagne diverse, e questo può confondere chi legge la coda.
2. Conferma le registrazioni SIAN di giugno entro il termine di 6 giorni dalla data dell'operazione: vedi [Registro SIAN](/manuale/funzioni/sian/registro/).
3. Controlla i crediti aperti dei soci in scadenza a fine campagna: vedi [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/).
4. Esporta, se ti servono, i dati dell'autoconsumo della campagna: vedi [Autoconsumo](/manuale/funzioni/sian/autoconsumo/).
5. Disattiva gli account del personale stagionale che non lavora fuori campagna: vedi [Utenti e ruoli](/manuale/amministrazione/utenti/#disattivare-e-riattivare-un-account).

## Dopo il 1° luglio

1. Verifica in coda che la prima partita nuova abbia il n. 1.
2. Imposta la **Resa della campagna** nuova, se la usi.
3. Fai riconfermare all'ufficio i fascicoli segnati "da riconfermare", cliente per cliente.
4. Controlla il [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/): vale il listino con la data di inizio più recente, quindi i prezzi della nuova campagna vanno in un listino con la data giusta.
5. Riattiva o crea gli account del personale stagionale.
6. Controlla le [Soglie normative](/manuale/amministrazione/soglie-normative/): una legge nuova di inizio campagna va registrata come nuova versione con la sua data.
7. Controlla il riquadro **Dispositivi** della dashboard prima delle prime pesate: vedi [Dispositivi](/manuale/amministrazione/dispositivi/).

## Problemi frequenti

**Una partita di luglio ha un numero alto.** È nata a giugno, nella campagna vecchia, ed è ancora aperta.

**Le statistiche della campagna vecchia non tornano con la coda.** La coda conta le partite per la campagna in cui sono nate, le statistiche contano l'olio nella campagna della molitura.

## Vedi anche

- [Coda](/manuale/funzioni/conferimento/coda/)
- [Statistiche](/manuale/funzioni/controllo/statistiche/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Glossario](/manuale/riferimento/glossario/)

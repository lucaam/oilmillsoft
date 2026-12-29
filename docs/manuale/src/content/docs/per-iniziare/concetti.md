---
title: Come il programma segue il frantoio
description: "Campagna, pesata, partita, molitura, conti e registri: il percorso delle olive e dell'olio in OilMillSoft."
sidebar:
  order: 1
---

OilMillSoft segue le olive dall'arrivo in frantoio fino all'olio ritirato, venduto o
confezionato, e tiene i registri che ne derivano. Questa pagina spiega le parole che trovi in
tutto il manuale. Le definizioni brevi sono nel [glossario](/manuale/riferimento/glossario/).

## La campagna

La campagna va dal 1° luglio al 30 giugno dell'anno dopo, come la campagna del registro SIAN.
Le partite sono numerate per campagna: il 1° luglio la numerazione riparte da 1. La campagna
di raccolta stampata in etichetta è un'altra cosa: indica l'annata delle olive ed è descritta
in [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/).

## Dalle olive all'olio

1. **Pesata.** Le olive arrivano in cassoni e vengono pesate: dalla bilancia, dal muletto o a
   mano. Il programma calcola il netto: lordo meno la tara dei cassoni. La pesata va
   assegnata a un cliente e poi validata. Vedi [Pesate](/manuale/funzioni/conferimento/pesate/).
2. **Partita.** Le pesate di un cliente da molire insieme formano una partita. Una partita ha
   sempre un solo cliente e una o più pesate. Entra nella coda con un numero e una posizione.
   Vedi [Coda](/manuale/funzioni/conferimento/coda/).
3. **Molitura.** Quando la partita viene molita, si registrano l'olio prodotto e la resa.
   L'olio va al cliente, in una botte del frantoio o in deposito. Vedi
   [Molitura](/manuale/funzioni/molitura/molitura/) e [Botti](/manuale/funzioni/molitura/botti/).
4. **Ritiro e pagamento.** Il cliente ritira l'olio e paga la molitura in denaro oppure in olio
   (la molenda). Vedi [Addebiti e molenda](/manuale/funzioni/clienti-e-pagamenti/addebiti-e-molenda/)
   e [Pagamenti e crediti](/manuale/funzioni/clienti-e-pagamenti/pagamenti-e-crediti/).

Gli stati di una partita, nell'ordine, sono: **In coda**, **In molitura**, **Pronta**,
**Ritirata**. Le partite più vecchie possono mostrare anche **Registrata** e **Accettata**, stati
che il programma oggi non crea più.

## Di chi sono olive e olio

- **Conto terzi.** Il cliente porta le sue olive, il frantoio le macina e gli restituisce
  l'olio. È il caso più comune.
- **Conto proprio.** Il frantoio compra olive o olio e li lavora o li vende per sé. Vedi
  [Acquisti](/manuale/funzioni/conto-proprio/acquisti/).
- **Conto deposito.** L'olio del cliente resta nelle botti del frantoio, che lo custodisce per
  lui.
- **Cooperativa.** Se il frantoio è una cooperativa, i soci conferiscono le olive e ricevono
  acconti, saldi e ristorni. Vedi [Cooperativa](/manuale/funzioni/conto-proprio/cooperativa/).

## Cosa resta dopo la molitura

- **Sottoprodotti**: sansa, acque di vegetazione e nocciolino, con i loro registri e lo
  spandimento. Vedi [Sottoprodotti](/manuale/funzioni/sottoprodotti/sottoprodotti/).
- **Confezionamento**: l'olio passa dalle botti alle bottiglie, con lotti, etichette e DDT.
  Vedi [Confezionamento](/manuale/funzioni/prodotto/confezionamento/).

## I registri e i documenti

- **Registro SIAN.** Ogni movimento d'olio (carichi, scarichi, confezionamento, vendite) va
  nel registro telematico degli oli, in kg, entro il termine di legge. Il programma prepara le
  registrazioni dalle operazioni di tutti i giorni; una persona le controlla e le invia. Vedi
  [Registro SIAN](/manuale/funzioni/sian/registro/).
- **Documenti fiscali e fatture elettroniche.** Vedi
  [Documenti fiscali](/manuale/funzioni/vendite/documenti-fiscali/) e
  [Fatture elettroniche](/manuale/funzioni/vendite/fatture-elettroniche/).
- **HACCP e qualità.** Vedi [HACCP](/manuale/funzioni/sottoprodotti/haccp/) e
  [Qualità](/manuale/funzioni/molitura/qualita/).

## Chi fa cosa

Ogni utente ha un ruolo, che decide cosa vede e cosa può fare: **Superuser**,
**Amministratore**, **Ufficio**, **Tablet**, **Mulettista**, **Visualizzatore**. Le guide di
ciascun ruolo sono nella sezione *Guide per ruolo*; la tabella completa dei permessi è in
[Permessi per ruolo](/manuale/riferimento/permessi/).

I clienti non hanno un account: vedono la coda sulla TV e lo stato della loro partita dal QR
della ricevuta. Vedi [Clienti e schermi pubblici](/manuale/ruoli/clienti/).

## Ogni operazione lascia traccia

Ogni modifica ai dati del frantoio registra chi l'ha fatta e quando. L'ufficio e gli
amministratori lo consultano nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/). Per questo ognuno deve
entrare con il proprio utente e non con quello di un collega.

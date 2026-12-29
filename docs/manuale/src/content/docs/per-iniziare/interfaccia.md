---
title: Muoversi nel programma
description: Il menu, la barra in alto, il pulsante Annulla, le notifiche, gli elenchi con filtri e le preferenze personali.
sidebar:
  order: 3
---
<!-- uc: UC-COM-03 -->


Questa pagina descrive gli elementi che trovi in tutte le pagine. L'aspetto grafico del
programma sta cambiando: qui trovi le funzioni, non la loro posizione sullo schermo.

<!-- screenshot: interfaccia-dashboard | /dashboard | office | La barra in alto e il menu, dalla Dashboard -->

![La barra in alto e il menu, dalla Dashboard](../../../assets/screenshot/interfaccia-dashboard.png)

## Il menu

Il menu è diviso in cinque sezioni ed elenca solo le pagine che il tuo ruolo può aprire: due
colleghi con ruoli diversi vedono menu diversi.

| Sezione | Pagine |
|---|---|
| **Lavorazione** | **Dashboard**, **Pesate**, **Coda**, **Prenotazioni**, **Vista tablet**, **Vista pubblica** |
| **Clienti e vendite** | **Clienti**, **Crediti aperti**, **Fatture elettroniche**, **Banco**, **Listino**, **Ricavi di oggi** |
| **Cantina e produzione** | **Botti**, **Qualità**, **Confezionamento**, **Prodotto finito**, **Sottoprodotti**, **HACCP** |
| **Amministrazione** | **Registro SIAN**, **Riconciliazione**, **Autoconsumo**, **Acquisti**, **Soci**, **Statistiche** |
| **Sistema** | **Utenti**, **Regole amministrative**, **Modelli di notifica**, **Registro attività**, **Impostazioni**, **Configurazione** |

Nel manuale una pagina si apre così: "Dal menu, in **Lavorazione**, apri **Coda**." Per esempio il **Mulettista** vede **Pesate**, **Vista tablet**,
**Vista pubblica** e **Impostazioni**. L'elenco completo per ruolo è in
[Permessi per ruolo](/manuale/riferimento/permessi/).

Sugli schermi piccoli il menu si apre con **Apri navigazione**; sul computer puoi nasconderlo
con **Nascondi navigazione** per avere più spazio.

## La barra in alto

- Il nome del frantoio, con il suo logo se un amministratore l'ha caricato.
- Lo stato della connessione: **Online**, **Offline**, **Server non raggiungibile**, oppure
  quante operazioni sono in attesa di invio. Vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/).
- **Annulla**: annulla la tua ultima azione. Vedi sotto.
- **Notifiche**: apre il **Centro notifiche**.
- **Menu utente**: il tuo nome e il tuo ruolo, la **Lingua**, la **Modalità touch**, il
  **Tema scuro**, **Installa app** se il dispositivo può installare l'app (vedi
  [Installare l'app](/manuale/per-iniziare/installare-app/)), **Guida** (apre questo manuale in una
  nuova scheda) ed **Esci**.

## La guida di ogni pagina

Le pagine che hanno una pagina del manuale mostrano accanto al titolo **Guida a questa pagina**:
apre in una nuova scheda la parte del manuale che descrive la pagina, o la scheda, che stai
usando. Il manuale funziona anche senza internet, perché lo serve il server del frantoio.

## Annullare l'ultima azione

Il pulsante **Annulla** riporta indietro l'ultima operazione che hai fatto, per esempio una
partita spostata di stato per errore o una pesata validata sul cliente sbagliato.

1. Premi **Annulla**: il pulsante dice cosa annulla.
2. Conferma con **Annulla questa azione**.

Compare **Azione annullata** e la pagina si aggiorna.

Regole:

- si annulla solo l'ultima azione, e solo dopo che il server l'ha accettata;
- nella **Coda** e nelle **Pesate**, mentre un'azione nuova è in corso, **Annulla** è disattivato.
  Se quell'azione non va a buon fine o non si può annullare, **Annulla** torna sull'azione di
  prima;
- l'azione da annullare resta in memoria finché la pagina è aperta: se ricarichi la pagina o
  cambia l'utente, non è più annullabile;
- se nel frattempo un collega ha modificato lo stesso dato, l'annullamento viene scartato
  (**Annullamento scartato: i dati sono stati modificati da qualcun altro dopo la tua azione.**)
  per non cancellare il suo lavoro;
- senza rete non si annulla: un'operazione ancora in attesa si scarta dal pannello delle
  operazioni in attesa (vedi [Lavorare senza rete](/manuale/per-iniziare/senza-rete/)).

## Le notifiche

Il **Centro notifiche** raccoglie gli avvisi per te: per l'ufficio, per esempio, crediti
scaduti, incassi registrati, partite ritirate con un saldo aperto, correzioni dell'olio da
confermare e scadenze SIAN. Le notifiche restano finché non le elimini o le segni come lette
(**Segna come letta**, **Segna tutte come lette**, **Svuota tutto**).

Quali eventi ricevere si sceglie in **Impostazioni**, sezione **Preferenze personali**.
Le regole generali delle notifiche all'ufficio le decide un amministratore: vedi
[Regole amministrative](/manuale/amministrazione/regole-amministrative/).

Le notifiche possono arrivare anche sul dispositivo, con il programma chiuso: come si
attivano, quali eventi arrivano e a chi è in [Notifiche](/manuale/per-iniziare/notifiche/).

## Gli elenchi

Pesate, clienti, partite e quasi tutti gli altri dati si consultano in elenchi con le stesse
funzioni:

- la **ricerca** e i **Filtri rapidi**; **Azzera filtri** li toglie tutti;
- il conteggio degli elementi, o "N di M" quando c'è un filtro;
- l'ordinamento per colonna e le pagine;
- **Colonne**, per scegliere quali colonne mostrare.

Filtri, ordinamento e pagina restano nell'indirizzo della pagina: se ricarichi o torni
indietro ritrovi l'elenco com'era, e puoi mandare il link a un collega. Il testo libero
cercato negli elenchi con dati personali, come i clienti, non finisce nell'indirizzo.

Se l'elenco non si carica compare **Impossibile caricare l'elenco** con **Riprova**. Se i dati
non sono aggiornati, l'elenco lo dice con l'ora dell'ultimo aggiornamento.

## Le preferenze

Alcune preferenze valgono per il tuo utente, altre solo per il dispositivo che stai usando.

| Preferenza | Dove | Vale per |
|---|---|---|
| **Lingua** (italiano o inglese) | **Menu utente** | questo browser |
| **Tema scuro** | **Menu utente** | questo browser |
| **Modalità touch**: **Automatica**, **Sempre attiva**, **Disattivata** | **Menu utente** | questo dispositivo |
| **Schermo intero automatico sulle viste tablet e pubblica** | **Impostazioni** → **Preferenze personali** | il tuo utente |
| Eventi delle notifiche | **Impostazioni** → **Preferenze personali** | il tuo utente |

Lo schermo intero automatico parte acceso per **Tablet**, **Mulettista** e **Visualizzatore**,
spento per l'ufficio e gli amministratori.

La **Modalità touch** mostra pulsanti grandi e nessuna informazione nascosta nei tooltip: è
pensata per i tablet in sala e allo scarico. In **Automatica** si accende da sola sugli
schermi touch.

Le altre sezioni di **Impostazioni** (pesate, molitura, coda, schermi pubblici) le vedono e
modificano solo gli amministratori: vedi [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/).

## Le viste a schermo intero

La **Vista tablet** e la **Vista pubblica** occupano tutto lo schermo: al posto del menu normale
hanno **Menu**, con le altre pagine del ruolo e, se il dispositivo può installare l'app,
**Installa app**. Sono fatte per i tablet e per la TV della sala. Vedi [Vista tablet](/manuale/funzioni/conferimento/vista-tablet/)
e [Schermi pubblici](/manuale/funzioni/conferimento/schermi-pubblici/).

## Se una pagina non si apre

**Si è verificato un errore imprevisto.** Premi **Ricarica la pagina**. Se l'errore si
ripete, avvisa l'amministratore dicendo su quale pagina e dopo quale azione.

**L'interfaccia non è riuscita ad avviarsi.** Premi **Ripristina le impostazioni locali e
ricarica**: azzera tema, lingua e preferenze degli elenchi di questo browser. Le operazioni
in attesa di invio non vengono toccate.

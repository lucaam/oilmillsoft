---
title: Dashboard
description: La pagina iniziale del personale d'ufficio, riquadro per riquadro, con la scelta della campagna, le scadenze SIAN, i dispositivi e gli avvisi per l'ufficio.
sidebar:
  order: 1
---
<!-- uc: UC-CTR-01, UC-COM-03 -->


La **Dashboard** è la pagina che il personale d'ufficio vede appena entra: i numeri della
campagna e del giorno, la coda, le scadenze del [registro SIAN](/manuale/funzioni/sian/registro/),
lo stato di bilancia e muletto, le previsioni della coda e il riempimento delle botti. Dal menu, in
**Lavorazione**, apri **Dashboard**.

La pagina si aggiorna da sola quando cambiano pesate, partite o clienti, e comunque ogni minuto.
In testa c'è la campagna mostrata, per esempio "Campagna 2026/27, in corso", con l'ora
dell'ultimo aggiornamento ("aggiornata alle …"). Se un aggiornamento non riesce, i numeri restano
quelli di prima con l'errore, l'avviso "Dati delle …, non aggiornati." e **Riprova**. Se la pagina
non ha ancora i numeri della campagna e del periodo scelti, per esempio alla prima apertura, mostra
solo l'errore con **Riprova**, senza riquadri a zero.

<!-- screenshot: dashboard | /dashboard | office | Dashboard operativa con i riquadri e le scadenze SIAN -->

![Dashboard operativa con i riquadri e le scadenze SIAN](../../../../assets/screenshot/dashboard.png)

## Chi la vede

| Azione | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| Vedere la **Dashboard** (pagina iniziale) | sì | sì | sì | — | — | — |
| Vedere le scadenze SIAN della dashboard | sì | sì | sì | — | — | — |
| Ricevere gli avvisi per l'ufficio | sì | sì | sì | — | — | — |
| Cambiare le regole degli avvisi per l'ufficio | sì | sì | — | — | — | — |

Gli altri ruoli entrano su un'altra pagina: il **Tablet** su **Coda**, il **Mulettista** su
**Vista tablet**, il **Visualizzatore** su **Impostazioni**. La dashboard contiene nomi di clienti:
non va mostrata al pubblico.

## Scegliere la campagna e il periodo

La pagina si apre sulla [campagna](/manuale/riferimento/glossario/) SIAN in corso, dal 1° luglio
al 30 giugno, e sulla **Settimana**.

1. In testa, nell'elenco delle campagne, scegli la campagna da guardare, per esempio 2025/26.
   L'elenco parte dalla più recente e arriva almeno alla prima campagna con pesate validate o
   moliture concluse. In testa compare "Campagna 2025/26", senza "in corso".
2. Accanto, scegli **Giorno**, **Settimana** (gli ultimi 7 giorni, oggi compreso) o **Mese** (gli
   ultimi 30 giorni).

La campagna scelta cambia **Clienti della campagna**, **Pesate della campagna**, **Olio prodotto
nella campagna** e le partite **Pronte** e **Ritirate** di [Coda per stato](#coda-per-stato). Il
periodo cambia solo le [pesate del periodo](#pesate-del-periodo), che arrivano sempre fino a oggi,
qualunque campagna sia scelta. Gli altri numeri sono quelli di adesso o di oggi. La campagna scelta
resta nell'indirizzo della pagina: la ritrovi se ricarichi la pagina o apri un link copiato. Aperta dal
menu, la pagina parte dalla campagna in corso e dalla **Settimana**.

Dal 1° luglio la campagna nuova parte senza pesate. Finché non ne ha una validata, se esiste una
campagna precedente, sopra i riquadri compare "Nessuna pesata ancora nella campagna 2026/27." con
il pulsante **Mostra la campagna …**, che apre la campagna precedente.

## I riquadri dei totali

| Riquadro | Cosa conta |
|---|---|
| **Clienti della campagna** | i clienti con almeno una pesata validata nella campagna scelta. Sotto, "su N in anagrafica": quanti clienti ha l'anagrafica in tutto |
| **Pesate della campagna** | le pesate validate della campagna scelta, per il giorno della pesata |
| **Olio prodotto nella campagna** | i kg di olio delle moliture concluse nella campagna scelta, per il giorno di fine molitura. Sotto, i litri e i kg divisi tra [conto terzi e conto proprio](/manuale/riferimento/glossario/): "… · conto terzi … · conto proprio …" |
| **In coda ora** | le partite che ora sono **In coda** |
| **Olive pesate oggi** | i kg netti delle pesate validate di oggi |
| **Olio in botte ora** | i litri che ora sono nelle botti, con il numero di botti che contengono olio ("1 botte attiva", "3 botti attive") |

I tre riquadri della campagna contano come le
[Statistiche](/manuale/funzioni/controllo/statistiche/#regole-e-controlli): una partita pesata a
giugno e molita a luglio porta l'olio nella nuova campagna. Nella campagna in corso ripartono da
zero il 1° luglio.

Per confrontare due campagne, anche alla stessa data, usa
[Statistiche](/manuale/funzioni/controllo/statistiche/), scheda **Campagne**.

## Dispositivi

Il riquadro **Dispositivi** compare quando il frantoio ha bilancia, muletto o altri dispositivi
con un token, anche revocato. Ogni dispositivo compare con il suo nome: **Bilancia**, **Muletto**
o **Sonde di temperatura** (le sonde delle moliture). **Impianto** compare solo se il suo token era
stato creato, ed è sempre **Revocato**: il collegamento all'impianto non è ancora disponibile. Per
ogni dispositivo il riquadro dice, accanto a un pallino colorato, quando ha parlato l'ultima volta:

| Stato | Pallino | Significato |
|---|---|---|
| "ultimo contatto N min fa", entro 12 minuti | verde | il dispositivo risponde |
| "ultimo contatto N min fa" oltre i 12 minuti, o "nessun contatto" | rosso | fermo: nessun contatto da più di 12 minuti (i dispositivi si fanno sentire ogni 5 minuti) |
| **Revocato** | grigio | il token del dispositivo è revocato e il server rifiuta il dispositivo: il tecnico ha svuotato la sua variabile, o il superuser lo ha disattivato (vedi [Dispositivi](/manuale/amministrazione/dispositivi/)) |

Un dispositivo fermo non sta mandando pesate: controlla la bilancia o il muletto prima di
proseguire con le pesate a mano. Come si attivano e disattivano i dispositivi è in
[Dispositivi](/manuale/amministrazione/dispositivi/).

## Scadenze del registro SIAN

Il riquadro **Registro SIAN** conta le registrazioni non ancora inviate e quelle esportate in un
file non ancora segnato **Caricato sul portale**:

- **In scadenza (entro N giorni)**: registrazioni il cui termine scade entro i prossimi giorni (il
  valore predefinito è 2, regola del registro SIAN);
- **Scadute**: registrazioni oltre il termine.

Vedi [Le scadenze](/manuale/funzioni/sian/registro/#le-scadenze).

**Mostra** apre il registro filtrato su quelle registrazioni, **Apri il registro** il registro
intero. Le registrazioni vanno inviate entro il termine dalla data dell'operazione: oggi 6 giorni
(DM 23/12/2013 art. 5 c. 4, [soglia normativa](/manuale/amministrazione/soglie-normative/)
`SIAN_REG_DAYS`). Il riquadro non segue né la campagna né il periodo scelti. Vedi
[Registro SIAN](/manuale/funzioni/sian/registro/).

## Pesate del periodo

Il riquadro **Pesate del giorno**, **Pesate della settimana** o **Pesate del mese** riguarda le
pesate validate del periodo:

- **Totale**: i kg netti;
- **Massimo** e **Minimo**: la pesata più pesante e la più leggera ("—" senza pesate);
- **Conteggio**: quante sono.

Il grafico mostra i kg per ora (giorno) o per giorno (settimana e mese).

## Coda per stato

Quante partite ci sono in ogni stato: **Registrate**, **Accettate**, **In coda**, **In molitura**,
**Pronte**, **Ritirate**. Sotto il titolo la pagina lo ricorda: "Le partite in corso adesso; pronte
e ritirate nella campagna …".

- **Registrate**, **Accettate**, **In coda** e **In molitura** contano le partite che sono in quello
  stato adesso.
- **Pronte** e **Ritirate** contano le partite della campagna scelta, per il giorno di fine
  molitura. Nella campagna in corso ripartono da zero il 1° luglio.

## Previsioni operative

Le previsioni sono quelle di adesso, qualunque campagna sia scelta. Ognuno dei primi tre tempi
passa dai tempi attesi delle impostazioni alla media misurata appena ci sono almeno 3 misure. Sotto
il titolo una riga dice da dove vengono:

- "Stime dalla media delle ultime operazioni registrate.": tutti e tre sono medie misurate;
- "Stime dai tempi attesi delle Impostazioni, finché non ci sono almeno 3 operazioni registrate.":
  tutti e tre vengono dalle impostazioni;
- "Stime dalla media delle ultime operazioni dove ce ne sono almeno 3, altrimenti dai tempi attesi
  delle Impostazioni.": sotto ognuno dei tre tempi compare **media misurata** o **dalle
  Impostazioni**.

| Riquadro | Da dove viene |
|---|---|
| **Pesata → Coda** | la media, sulle ultime 20 partite, dei minuti tra la prima pesata e l'ingresso in coda |
| **Coda → Inizio molitura** | la media, sulle ultime 20 moliture avviate, dei minuti tra l'ingresso in coda e l'avvio |
| **Durata molitura** | la media delle ultime 20 moliture concluse |
| **Ciclo completo medio** | la media reale dalla prima pesata alla fine della molitura; senza moliture, la somma dei tre tempi sopra |
| **Produttività media** | i litri all'ora reali delle moliture concluse |

Con meno di 3 misure valgono i tempi delle
[impostazioni](/manuale/amministrazione/impostazioni/#molitura-e-tempi-attesi) del frantoio (i
valori predefiniti sono 15, 25 e 50 minuti).

Sotto, "Prossimo avvio molitura previsto tra N minuti". Senza minuti di attesa la riga dice "La
prossima partita in coda può entrare in molitura subito.", oppure "Nessuna partita in coda da
avviare." se la coda è vuota. Segue la tabella delle prime 8 partite in molitura e in coda, con
**Attesa stimata**, **Inizio stimato** e **Fine stimata**:

- prima le partite in molitura: **Attesa stimata** "—", **Inizio stimato** "In molitura dalle …"
  con l'ora di avvio vera, **Fine stimata** all'avvio più la **Durata molitura**. Se la molitura
  dura di più, la fine stimata è l'ora dell'ultimo aggiornamento della pagina;
- poi le partite in coda, nell'ordine della coda: ognuna prende il primo posto che si libera tra le
  **Moliture contemporanee** delle impostazioni e lo tiene per la **Durata molitura**.

## Riempimento botti

Ogni botte con la percentuale di riempimento e i litri, e in testa il numero di botti. I dettagli sono
in [Botti](/manuale/funzioni/molitura/botti/).

## Avvisi per l'ufficio

Oltre agli avvisi di tutti (nuove pesate, coda, clienti), il personale d'ufficio riceve avvisi
propri. Arrivano come messaggi a comparsa e restano nel centro notifiche (vedi
[Interfaccia](/manuale/per-iniziare/interfaccia/)). Ogni avviso porta alla pagina dove si risolve.

| Avviso | Quando arriva | Dove porta |
|---|---|---|
| Crediti scaduti | ogni mattina, se ci sono crediti scaduti nuovi | **Crediti aperti** |
| Incasso registrato | a ogni incasso | **Crediti aperti** |
| Ritiro con saldo aperto | il tablet ha segnato ritirata una partita con un saldo da regolare | la partita in **Coda** |
| Correzione olio da confermare, decisa, sulla soglia del fascicolo | a ogni passo della correzione dell'olio | la partita in **Coda** |
| Correzioni in attesa | ogni mattina, correzioni da confermare da più di 24 ore | **Coda** |
| Deroga sul fascicolo | una molitura o una molenda confermata senza fascicolo, con un motivo | la partita in **Coda** |
| Punti da riconciliare | ogni mattina, punti aperti da più di 3 giorni | **Riconciliazione**, scheda **Punti aperti** |
| Scadenze SIAN | ogni mattina, registrazioni in scadenza o scadute | **Registro SIAN** |
| Link di una ricevuta bloccato | troppi tentativi errati sul portale di una ricevuta | la pesata in **Pesate** |
| Documenti HACCP scaduti o in scadenza | ogni mattina, finché restano tali | **HACCP** |
| Prenotazione da confermare | una prenotazione attende l'ufficio | **Prenotazioni** |

In cima al centro notifiche il riquadro **Da guardare in ufficio** riassume i conteggi di adesso:
**Crediti scaduti**, **Correzioni da confermare**, **Punti aperti**, **Scadenze SIAN**, **Link
bloccati**, **Documenti HACCP**. Un conteggio sopra zero si apre con un clic sulla sua pagina: "Crediti scaduti", per esempio,
apre **Crediti aperti** già filtrata su **Solo scaduti**.

**Riepilogo del mattino.** Alle 7:30 il programma conta crediti scaduti, correzioni in attesa da più
di un giorno, punti aperti e scadenze SIAN e documenti HACCP, e manda un avviso per ogni conteggio
sopra zero, una volta al giorno. Un amministratore lo spegne con **Riepilogo del mattino (7:30)**.

**Notifiche push.** Sono spente per impostazione predefinita. Un amministratore le accende con **Notifiche push degli
eventi dell'ufficio**: arrivano solo agli utenti dell'ufficio che hanno scelto l'evento, con un testo
generico. Ognuno sceglie i propri eventi in **Preferenze notifiche**, nel centro notifiche.

Gli eventi operativi (salvataggi di clienti, pesate e partite fatti da altri) arrivano come
notifica push generica, per esempio «Nuova pesata», con al più il numero del cliente. La ricevono i
dispositivi su cui qualcuno ha attivato le notifiche, se il suo account è attivo, il suo ruolo
riceve notifiche push (personale d'ufficio, **Tablet** e **Mulettista**, mai il
**Visualizzatore**) e l'evento è scelto nelle sue **Preferenze notifiche**. Con l'interruttore
**Notifiche push** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/#spegnere-le-notifiche-push)
spento non ne arriva nessuna.

**Riservatezza.** Gli avvisi non contengono mai nomi, importi o recapiti: solo il tipo e i conteggi
("Crediti scaduti: 3"). I dettagli si leggono aprendo la pagina. Tablet, mulettista e visualizzatore
non ricevono gli avvisi per l'ufficio, ma ricevono le notifiche push degli eventi operativi.

Le regole degli avvisi sono in [Regole amministrative](/manuale/amministrazione/regole-amministrative/),
sezione **Notifiche**.

## Problemi frequenti

**"Impossibile caricare la dashboard."** Il server non risponde. I numeri sullo schermo, se ci
sono, sono quelli dell'ora indicata in "Dati delle …, non aggiornati.". Premi **Riprova**, oppure
aspetta: la pagina riprova da sola ogni minuto.

**Un dispositivo è fermo da più di 12 minuti.** La bilancia o il muletto non si fanno sentire da più di 12 minuti.
Controlla che siano accesi e in rete; vedi [Bilancia](/manuale/installazione/bilancia/) e
[Muletto](/manuale/installazione/muletto/).

**Un dispositivo risulta Revocato.** Il suo token è revocato: il server rifiuta quello che manda.
Se il dispositivo serve ancora, chiedi al tecnico di riattivarlo; vedi
[Dispositivi](/manuale/amministrazione/dispositivi/#disattivare-un-dispositivo).

**Le attese stimate non tornano.** Leggi la riga sotto **Previsioni operative**. Se le stime vengono
dai tempi attesi delle impostazioni, un amministratore li corregge in
[Impostazioni](/manuale/amministrazione/impostazioni/). Se vengono dalla media misurata, contano
le ultime 20 operazioni: una molitura molto più lunga o più corta delle altre sposta le stime finché
non esce dalle ultime 20.

**I totali della campagna sono a zero o quasi.** È cominciata una nuova campagna: i totali contano
dal 1° luglio. Se la campagna non ha ancora pesate validate, premi **Mostra la campagna …**
nell'avviso sopra i riquadri; altrimenti scegli la campagna precedente nell'elenco in testa.

**Con una campagna passata alcuni numeri non cambiano.** **In coda ora**, **Olive pesate oggi**,
**Olio in botte ora**, le pesate del periodo, i dispositivi, le previsioni e le botti sono sempre
quelli di adesso. Per i numeri completi di una campagna passata usa
[Statistiche](/manuale/funzioni/controllo/statistiche/).

**"Scadenze SIAN non disponibili."** Il riquadro non ha letto le scadenze: premi **Riprova**. Non
significa che non ci sono scadenze.

## Vedi anche

- [Statistiche](/manuale/funzioni/controllo/statistiche/)
- [Ricavi](/manuale/funzioni/controllo/ricavi/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Dispositivi](/manuale/amministrazione/dispositivi/)

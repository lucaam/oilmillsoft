---
title: Dashboard
description: La pagina iniziale del personale d'ufficio, riquadro per riquadro, con le scadenze SIAN, i dispositivi e gli avvisi per l'ufficio.
sidebar:
  order: 1
---
<!-- uc: UC-CTR-01, UC-COM-03 -->


La **Dashboard** è la pagina che il personale d'ufficio vede appena entra: i numeri del
giorno, la coda, le scadenze del [registro SIAN](/manuale/funzioni/sian/registro/), lo stato di
bilancia e muletto, le previsioni della coda e il riempimento delle botti. Dal menu, in **Lavorazione**, apri
**Dashboard**.

La pagina si aggiorna da sola quando cambiano pesate, partite o clienti, e comunque ogni minuto.
In testa c'è il saluto ("Benvenuto, …") con l'ora dell'ultimo aggiornamento ("aggiornata alle …"). Se un aggiornamento non
riesce, i numeri restano quelli di prima con l'avviso "Dati delle …, non aggiornati.".

<!-- screenshot: dashboard | /dashboard | office | Dashboard operativa con i riquadri e le scadenze SIAN -->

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

## Scegliere il periodo

In testa scegli **Giorno**, **Settimana** (gli ultimi 7 giorni, oggi compreso) o **Mese** (gli ultimi
30 giorni). La pagina si apre sulla **Settimana**. Il periodo cambia solo il riquadro delle pesate
del periodo; gli altri numeri non dipendono dal periodo.

## I riquadri dei totali

| Riquadro | Cosa conta |
|---|---|
| **Clienti** | tutti i clienti dell'anagrafica |
| **Pesate** | tutte le pesate validate, da quando il programma è in uso |
| **In coda** | le partite che ora sono **In coda** |
| **Olive oggi** | i kg netti delle pesate validate di oggi |
| **Olio prodotto** | i litri di tutte le moliture registrate, da quando il programma è in uso |
| **Olio in botte** | i litri che ora sono nelle botti, con il numero di botti che contengono olio |

:::note
**Pesate** e **Olio prodotto** non si azzerano con la campagna. Per i numeri della campagna usa
[Statistiche](/manuale/funzioni/controllo/statistiche/), scheda **Campagne**.
:::
<!-- DA VERIFICARE: views/settings_dashboard.py dashboard_summary conta Weighing validate e MillingBatch.oil_liters senza filtro di campagna; segnalato come possibile comportamento non voluto. -->

## Dispositivi

Il riquadro **Dispositivi** compare quando il frantoio ha bilancia, muletto o altri dispositivi
collegati. Per ognuno dice quando ha parlato l'ultima volta:

| Stato | Significato |
|---|---|
| "visto N min fa", entro 12 minuti | il dispositivo risponde |
| "visto N min fa" oltre i 12 minuti, o "mai visto" | fermo: nessun contatto da più di 12 minuti (i dispositivi si fanno sentire ogni 5 minuti) |
| "disattivato" | il token del dispositivo è revocato: il tecnico ha svuotato la sua variabile, o il superuser lo ha disattivato (vedi [Dispositivi](/manuale/amministrazione/dispositivi/)) |

Un dispositivo fermo non sta mandando pesate: controlla la bilancia o il muletto prima di
proseguire con le pesate a mano. Come si attivano e disattivano i dispositivi è in
[Dispositivi](/manuale/amministrazione/dispositivi/).

## Scadenze del registro SIAN

Il riquadro **Registro SIAN** conta le registrazioni non ancora inviate e quelle esportate in un
file non ancora segnato **Caricato sul portale**:

- **In scadenza (entro N giorni)**: registrazioni il cui termine scade entro i prossimi giorni (2
  per default, regola del registro SIAN);
- **Scadute**: registrazioni oltre il termine.

Vedi [Le scadenze](/manuale/funzioni/sian/registro/#le-scadenze).

**Mostra** apre il registro filtrato su quelle registrazioni, **Apri il registro** il registro
intero. Le registrazioni vanno inviate entro il termine dalla data dell'operazione: oggi 6 giorni
(DM 23/12/2013 art. 5 c. 4, [soglia normativa](/manuale/amministrazione/soglie-normative/)
`SIAN_REG_DAYS`). Il riquadro non segue il periodo scelto. Vedi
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
**Pronte**, **Ritirate**. Il conteggio comprende tutte le partite, anche quelle delle campagne
passate: **Ritirate** cresce sempre.

## Previsioni operative

Il riquadro dice "Stime calcolate dai tempi attesi delle Impostazioni.":

| Riquadro | Da dove viene |
|---|---|
| **Pesata → Coda**, **Coda → Inizio molitura**, **Durata molitura** | i tempi previsti nelle [impostazioni](/manuale/amministrazione/impostazioni/#molitura-e-tempi-attesi) del frantoio (per default 15, 25 e 50 minuti) |
| **Ciclo completo medio** | la media reale dalla prima pesata alla fine della molitura; senza moliture, la somma dei tre tempi previsti |
| **Produttività media** | i litri all'ora reali delle moliture concluse |

Sotto, "Prossimo avvio molitura previsto tra N minuti" e la tabella delle prime 8 partite in coda,
con **Attesa stimata**, **Inizio stimato** e **Fine stimata**. Il calcolo: ogni partita in coda,
nell'ordine della coda, prende la prima linea di molitura che si libera e la tiene per la **Durata
molitura**. Il numero di linee è quello delle impostazioni.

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

**Notifiche push.** Spente per default. Un amministratore le accende con **Notifiche push degli
eventi dell'ufficio**: arrivano solo agli utenti dell'ufficio che hanno scelto l'evento, con un testo
generico. Ognuno sceglie i propri eventi in **Preferenze notifiche**, nel centro notifiche.

Gli eventi operativi seguono un'altra strada. Ogni dispositivo su cui qualcuno ha attivato
le notifiche e le ha permesse nel browser riceve una notifica push generica (per
esempio «Nuova pesata», con al più il numero del cliente) a ogni salvataggio di clienti, pesate e
partite fatto da altri. Non contano la regola, le **Preferenze notifiche**, il
ruolo (arrivano anche a tablet, mulettista e visualizzatore) né la disattivazione dell'account. Su
un dispositivo che non deve riceverle non abilitare le notifiche, oppure toglile dalle impostazioni
del browser.

**Riservatezza.** Gli avvisi non contengono mai nomi, importi o recapiti: solo il tipo e i conteggi
("Crediti scaduti: 3"). I dettagli si leggono aprendo la pagina. Tablet, mulettista e visualizzatore
non ricevono gli avvisi per l'ufficio, ma ricevono le notifiche push degli eventi operativi.

Le regole degli avvisi sono in [Regole amministrative](/manuale/amministrazione/regole-amministrative/),
sezione **Notifiche**.

## Problemi frequenti

**"Impossibile caricare la dashboard."** Il server non risponde. I numeri sullo schermo sono quelli
dell'ora indicata; la pagina riprova da sola ogni minuto.

**Un dispositivo è fermo da più di 12 minuti.** La bilancia o il muletto non si fanno sentire da più di 12 minuti.
Controlla che siano accesi e in rete; vedi [Bilancia](/manuale/installazione/bilancia/) e
[Muletto](/manuale/installazione/muletto/).

**Le attese stimate non tornano.** Le previsioni usano i tempi previsti delle impostazioni, non i
tempi reali: un amministratore li corregge in [Impostazioni](/manuale/amministrazione/impostazioni/).

**"Scadenze SIAN non disponibili."** Il riquadro non ha letto le scadenze: premi **Riprova**. Non
significa che non ci sono scadenze.

## Vedi anche

- [Statistiche](/manuale/funzioni/controllo/statistiche/)
- [Ricavi](/manuale/funzioni/controllo/ricavi/)
- [Registro SIAN](/manuale/funzioni/sian/registro/)
- [Dispositivi](/manuale/amministrazione/dispositivi/)

---
title: Dispositivi
description: Bilancia, muletto, sonde di temperatura visti dall'amministratore - i token, il segnale di vita sulla dashboard e cosa fare quando un dispositivo tace.
sidebar:
  order: 7
---
<!-- uc: UC-ACC-05 -->


I dispositivi di campo mandano i dati al programma senza una persona davanti: il lettore della bilancia, il programma che legge i registri del muletto Extrim K54, le sonde di temperatura della molitura. Ognuno entra con un proprio token, non con un utente. Questa pagina dice come l'amministratore controlla che funzionino; l'installazione è in [Bilancia](/manuale/installazione/bilancia/) e [Muletto](/manuale/installazione/muletto/).

## I dispositivi e i loro token

| Dispositivo | Nome sulla dashboard | Variabile del token | Cosa può fare |
|---|---|---|---|
| Lettore della bilancia | **Bilancia** | `OILMILL_SCALE_DEVICE_TOKEN` | Inviare le pesate della bilancia e leggere la propria configurazione |
| Registri del muletto K54 | **Muletto** | `OILMILL_FORKLIFT_DEVICE_TOKEN` | Inviare le pesate lette dai registri del muletto |
| Sonde di temperatura | **Sonde di temperatura** | `OILMILL_TEMPERATURE_DEVICE_TOKEN` | Inviare le letture di temperatura delle moliture |

Il tecnico scrive le chiavi nel file di configurazione del server: almeno 24 caratteri, diverse da quelle di sviluppo. A ogni avvio il programma crea o aggiorna il token di ogni dispositivo la cui variabile è impostata (comando `ensure_device_tokens`, vedi [Comandi](/manuale/riferimento/comandi/)). Un dispositivo che non ha mai avuto la variabile non ha un token e non compare. Se il tecnico svuota la variabile di un dispositivo che aveva un token, al riavvio successivo il token viene revocato e il dispositivo compare come **Revocato**.

L'integrazione impianti non ha un token: il programma non lo emette e revoca quello creato da una versione precedente, che compare come **Impianto** con **Revocato**. Un token con un altro nome compare con il suo nome.

Il dispositivo manda la chiave a ogni chiamata. Il programma conserva solo un'impronta della chiave, mai la chiave. Ogni token può scrivere solo le proprie pesate: il muletto non può inviare pesate "della bilancia" e viceversa, e nessun utente può spacciarsi per un dispositivo.

Gli account dei dispositivi non compaiono in [Utenti e ruoli](/manuale/amministrazione/utenti/). Nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) le pesate arrivate dai dispositivi hanno come operatore `device-scale` o `device-forklift`.

## Controllare il segnale di vita

Il lettore della bilancia e quello del muletto mandano un segnale di vita ogni 5 minuti, anche quando non ci sono pesate. Le sonde aggiornano l'ultimo contatto quando inviano una lettura.

Dal menu, in **Lavorazione**, apri **Dashboard**. Il riquadro **Dispositivi** mostra ogni dispositivo con il nome, un pallino colorato e lo stato:

| Stato | Pallino | Significato |
|---|---|---|
| "ultimo contatto N min fa", entro 12 minuti | verde | Il dispositivo risponde. |
| "ultimo contatto N min fa", oltre 12 minuti | rosso | Fermo: nessun contatto da più di 12 minuti: il dispositivo, la sua rete o il programma che lo legge sono fermi. |
| "nessun contatto" | rosso | Il token esiste ma il dispositivo non si è mai collegato. |
| **Revocato** | grigio | Il token è stato revocato e il server rifiuta il dispositivo: il tecnico ha svuotato la variabile del dispositivo, oppure il superuser lo ha disattivato dall'amministrazione tecnica di Django. Il dispositivo resta nell'elenco. |

<!-- screenshot: dashboard-dispositivi | /dashboard | admin | Riquadro Dispositivi con lo stato della bilancia e del muletto -->

![Riquadro Dispositivi con lo stato della bilancia e del muletto](../../../assets/screenshot/dashboard-dispositivi.png)

La dashboard la vede il personale d'ufficio: **Superuser**, **Amministratore**, **Ufficio**.

:::tip
Guarda il riquadro **Dispositivi** all'apertura, prima delle prime pesate. Una bilancia ferma al mattino vuol dire pesate che non arriveranno.
:::

## Cosa fare quando un dispositivo è fermo

1. Controlla che il dispositivo sia acceso e collegato alla rete (bilancia, PC del muletto).
2. Per la bilancia, controlla in [Configurazione](/manuale/amministrazione/configurazione/#configurazione-bilancia) che la modalità di collegamento sia quella giusta.
3. Chiedi al tecnico di guardare il servizio del lettore (`socket-reader` per la bilancia) e i suoi log: vedi [Risoluzione dei problemi](/manuale/installazione/risoluzione-problemi/).
4. Nel frattempo registra le pesate a mano: vedi [Pesate](/manuale/funzioni/conferimento/pesate/).

## Disattivare un dispositivo

Se un token è stato copiato da chi non doveva, o un dispositivo va dismesso, ci sono due strade. Nessuna pagina del programma lo fa.

- Dal file di configurazione del server. Il tecnico svuota la variabile del dispositivo e riavvia il programma: il token viene revocato, il server rifiuta il dispositivo e la dashboard lo mostra come **Revocato**. Nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) compare **Dispositivo disattivato**. Per riattivarlo il tecnico scrive di nuovo una chiave nella variabile e riavvia: compare **Dispositivo attivato**. Vedi [Configurazione](/manuale/installazione/configurazione/#cambiare-o-revocare-la-chiave-di-un-dispositivo).
- Dall'amministrazione tecnica di Django. Il superuser apre `/admin/`, l'elenco dei token dei dispositivi, e toglie la spunta di attivo. Da quel momento il server rifiuta il dispositivo e la dashboard lo mostra come **Revocato**. Il token resta disattivato ai riavvii finché la variabile resta impostata, e si riattiva dalla stessa pagina.

Per sostituire una chiave compromessa il tecnico ne scrive una nuova nella variabile e riavvia il programma: la vecchia smette di funzionare. Se il superuser aveva disattivato il token da Django, va poi riattivato da lì. I token dei dispositivi non si eliminano: il registro delle attività li cita.

:::note
Non ancora disponibile: la gestione dei dispositivi dell'impianto (letture dai PLC dell'integrazione impianti). Il server prevede il permesso per gli amministratori, ma non c'è ancora né la pagina né il servizio che la gestisce.
:::

## Vedi anche

- [Bilancia](/manuale/installazione/bilancia/)
- [Muletto](/manuale/installazione/muletto/)
- [Dashboard](/manuale/funzioni/controllo/dashboard/)
- [Variabili](/manuale/riferimento/variabili/)

---
title: Utenti e ruoli
description: Creare gli account delle persone, assegnare il ruolo, disattivare, reimpostare la password e collegare l'accesso SSO.
sidebar:
  order: 2
---
<!-- uc: UC-ACC-02 -->


La pagina **Utenti** raccoglie gli account delle persone che lavorano con il programma. Ogni account ha un ruolo, che decide quali pagine vede e cosa può fare. La usano gli amministratori: **Superuser** e **Amministratore**.

Dal menu, in **Sistema**, apri **Utenti**. La pagina è `/users`.

<!-- screenshot: users-elenco | /users | admin | Elenco degli utenti con ruolo e stato -->

Nell'elenco non compaiono gli account dei dispositivi (bilancia, muletto, sonde): quelli si gestiscono con i loro token, vedi [Dispositivi](/manuale/amministrazione/dispositivi/).

## Chi può fare cosa

| Azione | Superuser | Amministratore | Altri ruoli |
|---|---|---|---|
| Vedere la pagina e l'elenco degli utenti | sì | sì | no |
| Creare, cambiare ruolo, disattivare, reimpostare la password, eliminare un account non superuser | sì | sì | no |
| Creare un superuser, assegnare il ruolo **Superuser** | sì | no | no |
| Modificare, disattivare, eliminare o reimpostare la password di un superuser | sì | no | no |
| Cambiare il proprio ruolo, disattivarsi o eliminarsi | no | no | no |

Un amministratore non vede **Superuser** tra i ruoli da assegnare né nel filtro **Ruolo**. Sulle righe dei superuser le azioni restano disattivate. Il server rifiuta comunque la richiesta con "Solo un superuser gestisce gli account superuser e il loro ruolo.".

## I ruoli

| Ruolo | A chi serve | Pagina iniziale |
|---|---|---|
| **Superuser** | il titolare: tutto quello che fa un amministratore, più la pagina **Configurazione**, i codici SIAN, le soglie di legge e gli altri superuser | **Dashboard** |
| **Amministratore** | chi dirige l'ufficio: tutto l'ufficio, più listino, regole, utenti, annullamenti e rettifiche | **Dashboard** |
| **Ufficio** | il personale d'ufficio: clienti, pesate, coda, molitura, pagamenti, documenti, registri | **Dashboard** |
| **Tablet** | il tablet in sala: coda delle partite, prenotazioni, vista tablet | **Coda** |
| **Mulettista** | chi scarica le olive: pesate e vista tablet dei clienti, senza prezzi | **Vista tablet** |
| **Visualizzatore** | sola lettura: vista pubblica della coda e preferenze | **Impostazioni** |

La tabella completa, pagina per pagina e azione per azione, è in [Permessi per ruolo](/manuale/riferimento/permessi/). Una parte delle azioni (correzione dell'olio, rettifiche delle giacenze, chiusura della riconciliazione, conferma del SIAN, storni) si può allargare dagli amministratori all'ufficio dalle [Regole amministrative](/manuale/amministrazione/regole-amministrative/#i-ruoli-configurabili).

:::tip
Un account per persona, anche per il tablet di sala se lo usa sempre la stessa persona. Il [Registro attività](/manuale/funzioni/controllo/registro-attivita/) scrive l'operatore con il suo username: un account condiviso non dice più chi ha fatto cosa.
:::

## Creare un utente

1. Seleziona **Nuovo utente**. Si apre il pannello **Nuovo utente**.
2. Scrivi lo **Username**, per esempio `ufficio.prova`. Deve essere unico: se esiste già il programma risponde "Username già in uso.".
3. Scrivi la **Password**: almeno 8 caratteri.
4. Scegli il **Ruolo**. Il valore proposto è **Visualizzatore**.
5. Compila, se vuoi, **Nome**, **Cognome** ed **Email**. L'email serve a collegare l'account all'accesso SSO, vedi sotto.
6. Seleziona **Crea utente**. Compare "Utente creato" e la riga entra nell'elenco.

La password viene rifiutata se è troppo simile allo username, al nome o all'email, se è una password comune o se contiene solo cifre. Il messaggio dice quale regola non è rispettata.

Il nuovo account parte con le notifiche predefinite del suo ruolo. La persona le cambia da sé in **Impostazioni**, vedi [Interfaccia](/manuale/per-iniziare/interfaccia/).

Il primo account di un'installazione nuova non si crea da qui: lo crea chi installa, con il codice di configurazione del primo avvio. Vedi [Prima installazione](/manuale/installazione/prima-installazione/).

## Cambiare il ruolo

1. Sulla riga dell'utente seleziona **Cambia ruolo**. Si apre **Cambia il ruolo di** seguito dallo username, con il **Ruolo attuale**.
2. Scegli il **Nuovo ruolo**. Il riquadro riassume il cambio, per esempio "ufficio.prova passa da Ufficio a Amministratore.".
3. Seleziona **Conferma il cambio di ruolo**.

Il nuovo ruolo vale subito: le schede aperte da quella persona si ricollegano e ricevono i nuovi permessi.

Il programma rifiuta il cambio quando:
- l'account è il tuo: "Non puoi cambiare ruolo o disattivare il tuo stesso account.";
- l'account è l'ultimo superuser attivo e il nuovo ruolo non è **Superuser**: "Deve restare almeno un superuser attivo.".

Se la persona entra con l'SSO, il ruolo arriva dai gruppi del provider a ogni accesso: il cambio fatto qui dura fino al suo prossimo accesso SSO. Vedi [Accesso con SSO](#accesso-con-sso).

## Disattivare e riattivare un account

Disattiva l'account di chi non lavora più al frantoio o non deve entrare per un periodo. L'account resta, con il suo nome nel Registro attività e nei documenti.

1. Nel menu della riga seleziona **Disattiva**.
2. Si apre **Disattiva utente**: "Disattivare l'utente ...? Le sue sessioni vengono chiuse.". Conferma con **Disattiva**.

L'utente passa a **Disabilitato**. Non entra più, né con la password né con l'SSO, e le sessioni aperte su altri dispositivi si chiudono. I dispositivi su cui aveva abilitato le notifiche continuano però a ricevere le notifiche push degli eventi operativi (nuovi clienti, pesate, partite): toglile dalle impostazioni del browser di quei dispositivi (vedi [Dashboard](/manuale/funzioni/controllo/dashboard/#avvisi-per-lufficio)).

Per riattivarlo seleziona **Attiva** nel menu della stessa riga. Le regole sono quelle del cambio di ruolo: non puoi disattivare te stesso e deve restare almeno un superuser attivo.

Usa i filtri rapidi **Attivi** e **Disattivati** per vedere solo gli uni o gli altri.

## Reimpostare la password

1. Nel menu della riga seleziona **Reimposta password**. Si apre **Reimposta la password di** seguito dallo username.
2. Scrivi la **Nuova password**, con le stesse regole della creazione.
3. Seleziona **Aggiorna password**. Compare "Password di ... aggiornata".

Le sessioni aperte con la vecchia password si chiudono: la persona deve entrare di nuovo. Comunica la nuova password a voce o di persona, non per email.

## Eliminare un utente

1. Nel menu della riga seleziona **Elimina utente**.
2. Si apre **Elimina utente**: "Eliminare l'utente ...?". Conferma con **Elimina**. Compare "Utente ... eliminato".

Un account con operazioni da conservare non si elimina: si disattiva. Sono le operazioni che il [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione) tiene per sempre, per esempio pesate, incassi e consegne, e le conferme del registro SIAN: chi le ha fatte deve restare legato a quei dati. Al passo 2, in quel caso:

- se l'account è attivo, si apre **Utente da disattivare**: "... ha operazioni da conservare e non si può eliminare: disattivarlo? Le sue sessioni vengono chiuse.". Conferma con **Disattiva**;
- se l'account è già disattivato, compare "L'utente ha operazioni da conservare: si disattiva, non si elimina." e l'account resta com'è.

Per eliminarne più di uno, selezionali e scegli **Elimina selezionati**, poi conferma in **Elimina utenti**. Il programma salta il tuo account e quelli che non puoi gestire. Se nessuno dei selezionati si può eliminare, compare "Nessuno degli utenti selezionati può essere eliminato.". Gli account con operazioni da conservare restano, con l'avviso "Da disattivare, con operazioni da conservare: …" e i loro username: disattivali come in [Disattivare e riattivare un account](#disattivare-e-riattivare-un-account). Se qualche eliminazione non riesce per un altro motivo, compare "Eliminazioni non riuscite: N" con il motivo della prima.

:::caution
L'eliminazione non si annulla. Un account collegato ad altri dati che non si possono eliminare è rifiutato con "Utente collegato a dati che non possono essere eliminati: disattivalo invece.": disattivalo.
:::

## Annullare l'ultima azione

Creazione, cambio di ruolo, disattivazione e riattivazione si possono annullare con il pulsante di annullamento dell'ultima azione, per esempio "Riporta ufficio.prova al ruolo Ufficio". L'annullamento di una creazione elimina l'account appena creato. Eliminazione e nuova password non si annullano.

## Accesso con SSO

L'accesso con un provider esterno (Single Sign-On, OpenID Connect) è spento di default. Lo accende e lo configura il superuser nella pagina [Configurazione](/manuale/amministrazione/configurazione/#impostazioni-sso); la parte tecnica è in [SSO](/manuale/installazione/sso/).

Con l'SSO attivo:
- la pagina di accesso mostra **Accedi con SSO**;
- il ruolo viene dai gruppi del provider, secondo la **Mappa gruppi → ruoli (JSON)**, a ogni accesso. Con più gruppi vale il ruolo più alto. L'ultimo superuser attivo non perde mai il ruolo;
- chi non è in nessun gruppo mappato riceve il **Ruolo di chi non è in nessun gruppo mappato**, oppure viene rifiutato con "Il tuo account SSO non ha un ruolo in OilMill: chiedi all'amministratore di aggiungerti a un gruppo.";
- una sessione SSO dura 12 ore dall'accesso, poi si rientra (`OILMILL_SSO_SESSION_HOURS`).

### Collegare un account esistente

Quando una persona entra con l'SSO per la prima volta e la sua email (verificata dal provider) è già quella di un account del programma, compare la pagina **Collega l'account SSO**.

1. La persona scrive la **Password dell'account esistente**.
2. Seleziona **Collega e accedi**. Da quel momento l'accesso SSO usa l'account esistente, con la sua storia.

Con **Annulla** non si collega nulla e si torna all'accesso. Il collegamento scade dopo 10 minuti; dopo 5 password sbagliate si ricomincia dall'accesso SSO.

Il collegamento non è possibile, e compare "Un account di OilMill usa già questa email e non può essere collegato da qui: chiedi all'amministratore.", quando l'account con quella email non ha una password locale o è già collegato a un'altra identità dello stesso provider.

Se **Crea automaticamente i nuovi utenti SSO (con il ruolo dei loro gruppi)** è spento, chi non ha un account riceve "Il tuo account SSO non è abilitato in OilMill: chiedi all'amministratore.". Crea l'account da questa pagina con la stessa email, poi chiedi alla persona di rientrare con l'SSO e di collegarlo.

Dalla pagina **Utenti** un'identità SSO non si scollega. Lo fa il superuser dall'amministrazione tecnica di Django (`/admin/`, elenco delle identità SSO), eliminando l'identità: al successivo accesso SSO la persona deve ricollegare l'account con la password.

<!-- DA VERIFICARE: l'amministrazione Django (/admin/) è servita dal nginx dell'immagine web (apps/web-ui/nginx/default.conf); un Amministratore ha is_staff ma nessun permesso sui modelli, quindi in pratica la usa solo il superuser. Verificare se va citata nel manuale utente o solo nell'installazione. -->


### Account di emergenza

Se è spenta **Consenti l'accesso locale (utente e password) quando l'SSO è attivo**, solo i superuser possono ancora entrare con la password: tutti gli altri ricevono "Accesso consentito solo tramite SSO (salvo gli account di emergenza).". Tieni almeno un superuser con una password conosciuta, per quando il provider non risponde.

## Regole e controlli

- Tentativi di accesso sbagliati: dopo 10 password sbagliate in 15 minuti per lo stesso username dallo stesso indirizzo, quell'indirizzo resta bloccato per quell'account fino alla fine dei 15 minuti. Dopo 50 da qualunque indirizzo l'account è bloccato per tutti, sempre per 15 minuti. Il messaggio è "Troppi tentativi di accesso: riprova tra qualche minuto.". Dalla pagina non si sblocca: il tecnico usa il comando `unlock_login`, vedi [Comandi](/manuale/riferimento/comandi/). Una password giusta azzera il conteggio.
- Offline: la gestione degli utenti non funziona senza rete. I pulsanti restano disattivati con "Gestione utenti non disponibile offline".
- Registro: ogni creazione, cambio di ruolo, attivazione, nuova password ed eliminazione finisce nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/), con l'operatore. La password non viene mai registrata.

## Problemi frequenti

**La persona dice che la password nuova non funziona.** Le sessioni aperte si chiudono al cambio: deve entrare di nuovo con la password nuova. Se ha sbagliato troppe volte, aspetta 15 minuti o fai sbloccare l'account dal tecnico.

**Ho cambiato il ruolo ma dopo il login è tornato quello di prima.** La persona entra con l'SSO: il ruolo viene dai gruppi del provider. Cambia il gruppo presso il provider, o la mappa dei ruoli in [Configurazione](/manuale/amministrazione/configurazione/#impostazioni-sso).

**Non riesco a eliminare un utente.** Ha già lavorato nel programma. Disattivalo.

**Non vedo il ruolo Superuser.** Sei entrato come **Amministratore**: solo un superuser crea o modifica i superuser.

## Vedi anche

- [Permessi per ruolo](/manuale/riferimento/permessi/)
- [Regole amministrative](/manuale/amministrazione/regole-amministrative/)
- [Configurazione](/manuale/amministrazione/configurazione/)
- [Accesso](/manuale/per-iniziare/accesso/)

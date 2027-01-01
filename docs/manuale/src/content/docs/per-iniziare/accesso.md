---
title: Entrare e uscire
description: Accedere con utente e password o con l'SSO, il primo accesso, la sessione, i tentativi errati e l'uscita.
sidebar:
  order: 2
---
<!-- uc: UC-ACC-01 -->


Per usare il programma apri nel browser l'indirizzo del server del frantoio (te lo dà chi l'ha
installato) ed entra con il tuo utente. Ognuno ha il proprio: ciò che fai viene registrato a
tuo nome. Gli utenti li crea un amministratore: vedi [Utenti](/manuale/amministrazione/utenti/).

<!-- screenshot: login | /login | anonimo | La pagina di accesso -->

![La pagina di accesso](../../../assets/screenshot/login.png)

## Entrare con utente e password

1. Apri l'indirizzo del programma. Compare la pagina **Accedi**.
2. Inserisci nome utente e password.
3. Premi **Accedi**.

Entri nella pagina iniziale del tuo ruolo: la **Dashboard** per l'ufficio e gli
amministratori, la **Coda** per il tablet, la **Vista tablet** per il mulettista, le
**Impostazioni** per il visualizzatore.

## Entrare con l'SSO

Se il frantoio usa un sistema di accesso unico (SSO, per esempio l'account aziendale), la
pagina mostra **Accedi con SSO**.

1. Premi **Accedi con SSO**.
2. Entra con l'account aziendale nella pagina del provider.
3. Torni nel programma già dentro, con il ruolo che ti assegna il tuo gruppo aziendale.

Se l'amministratore ha lasciato attivo anche l'accesso locale, puoi usare
**Accedi con credenziali locali** e tornare indietro con **Torna all'accesso SSO**.

### Collegare l'account SSO a un utente che hai già

Se esiste già un utente OilMill con la stessa email del tuo account SSO, al primo accesso con
l'SSO compare **Collega l'account SSO**.

1. Inserisci la **Password dell'account esistente**.
2. Premi **Collega e accedi**.

Da quel momento l'SSO usa il tuo utente di prima, con il suo ruolo e la sua storia.

### Se l'accesso SSO non riesce

Il messaggio dice il motivo. I più frequenti:

| Messaggio | Cosa fare |
|---|---|
| Il tuo account SSO non ha un ruolo in OilMill | Chiedi all'amministratore di aggiungerti a un gruppo con un ruolo. |
| Il tuo account SSO non è abilitato in OilMill | L'amministratore deve abilitarti in OilMill. |
| Il tuo account è disattivato | L'amministratore deve riattivare il tuo utente. |
| La richiesta di accesso è scaduta o non è valida | Riprova dall'inizio. |
| Il provider SSO non risponde | Riprova tra poco; se continua, avvisa l'amministratore. |

La configurazione dell'SSO è in [SSO](/manuale/installazione/sso/).

## Il primo accesso dopo l'installazione

Al primo avvio non esiste nessun utente. La pagina di accesso mostra
**Primo avvio: crea il primo utente, che sarà il superuser.**

1. Chiedi a chi ha installato il server il **Codice di configurazione**: il programma lo
   scrive nel registro del server all'avvio, finché non esiste nessun utente.
2. Inserisci il codice, nome, cognome, nome utente e una password di almeno 8 caratteri.
3. Premi **Crea il primo utente**.

Il primo utente è il **Superuser**. Da lì crei gli altri utenti in
[Utenti](/manuale/amministrazione/utenti/). I passi per il tecnico sono in
[Prima installazione](/manuale/installazione/prima-installazione/).

## Quanto dura la sessione

Una volta entrato resti dentro anche se chiudi il browser. La sessione con utente e password
scade dopo 30 giorni senza usare il programma. Quella con l'SSO scade 12 ore dopo l'accesso,
anche se nel frattempo lavori: così chi viene disattivato nel sistema aziendale perde l'accesso
entro la giornata. Il tecnico può cambiare queste durate: vedi
[Variabili](/manuale/riferimento/variabili/).

## Password sbagliata troppe volte

Il programma conta le password sbagliate in 15 minuti e mostra
"Troppi tentativi di accesso: riprova tra qualche minuto." in due casi:

- 10 dallo stesso indirizzo di rete per lo stesso utente, il caso tipico di un tablet: quel
  dispositivo è bloccato per quell'utente fino alla fine dei 15 minuti. Aspetta, oppure entra da
  un altro dispositivo;
- 50 da qualsiasi indirizzo: l'utente è bloccato ovunque. Aspetta 15 minuti, oppure chiedi al
  tecnico di sbloccarlo con il comando `unlock_login` (vedi [Comandi](/manuale/riferimento/comandi/)).
  Il comando azzera solo questo conteggio, non quello del singolo dispositivo.

Dalla pagina non si sblocca. Una password giusta azzera il conteggio.

Per impostazione predefinita c'è anche un limite di 10 tentativi di accesso al minuto dallo stesso
indirizzo di rete, giusti o sbagliati. Oltre, la pagina dice quanto aspettare: "Troppe richieste: riprova tra …
secondi.". Aspetta il tempo indicato e riprova.

## Uscire

1. Apri il **Menu utente** (il tuo nome).
2. Premi **Esci**.

Su un dispositivo condiviso, come il tablet della sala, esci sempre a fine turno.

:::caution
Senza rete non si può uscire: serve il server per chiudere la sessione. Se hai operazioni fatte
senza rete non ancora inviate, all'uscita il programma chiede cosa farne. Vedi
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/#uscire-con-operazioni-in-attesa).
:::

## Problemi frequenti

**Non hai permesso di accedere a questa pagina.** Il tuo ruolo non vede quella pagina. Premi
**Torna alla pagina iniziale** per tornare alla pagina da cui parte il tuo ruolo. Se la pagina ti
serve, chiedi all'amministratore: il ruolo si cambia in [Utenti](/manuale/amministrazione/utenti/).

**Impossibile verificare la sessione: il server non risponde.** Il server è spento o non
raggiungibile dalla rete. Se il programma era già aperto su questo dispositivo, parte con
l'ultima sessione salvata e lo segnala con **Sessione da verificare**: vedi
[Lavorare senza rete](/manuale/per-iniziare/senza-rete/).

---
title: Configurazione
description: La pagina riservata al superuser - nome, logo e colori del frantoio, collegamento della bilancia, accesso SSO, canali email e SMS per gli avvisi ai clienti.
sidebar:
  order: 9
---
<!-- uc: UC-ACC-04, UC-ACC-05 -->


La pagina **Configurazione** contiene la configurazione di sistema riservata al **Superuser**: nome, logo e colori del frantoio, collegamento della bilancia, accesso SSO e canali email e SMS. Bilancia, SSO e canali toccano la sicurezza e i collegamenti con l'esterno, per questo nemmeno l'**Amministratore** vede la pagina.

Dal menu, in **Sistema**, apri **Configurazione**. La pagina è `/administration` e ha quattro schede: **Branding**, **Configurazione bilancia**, **Impostazioni SSO**, **Notifiche cliente**.

<!-- screenshot: admin-configurazione | /administration | superuser | Le quattro schede della pagina di configurazione -->

![Le quattro schede della pagina di configurazione](../../../assets/screenshot/admin-configurazione.png)

Chi apre la pagina senza essere superuser vede **Accesso riservato** con "Questa pagina è riservata al superuser." Le altre impostazioni del frantoio, per gli amministratori, sono in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/).

## Chi può fare cosa

| Azione | Superuser | Amministratore | Altri ruoli |
|---|---|---|---|
| Aprire la pagina e modificare ogni scheda | sì | no | no |

Il server riserva al superuser ogni campo dell'SSO e dei canali email e SMS, e la configurazione della bilancia. Nome, logo e colori del frantoio li modifica anche un amministratore, dalla sezione **Branding del frantoio** di [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#branding-del-frantoio).

Ogni scheda ha il suo pulsante di salvataggio e salva solo i propri campi. Nessuna scheda funziona senza rete. Ogni scheda mostra il modulo solo dopo aver letto i valori salvati: fino ad allora compare un caricamento. Così un salvataggio non può scrivere i valori predefiniti al posto di quelli veri.

## Branding

Nome, logo e colori del frantoio. Nome e logo compaiono nella barra in alto, nella pagina di accesso, nelle viste pubbliche e nella dashboard; il nome entra anche negli avvisi ai clienti con il segnaposto `{mill_name}`, e nome, logo e colori danno l'aspetto alle email ai clienti (vedi [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/#email-con-il-marchio-del-frantoio)). I colori sono accenti: le pagine, la barra in alto e il menu restano su superfici neutre. Gli amministratori trovano la stessa sezione in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#branding-del-frantoio).

| Campo | Predefinito | Note |
|---|---|---|
| **Nome del frantoio** | OilMill | |
| **Logo del frantoio** | nessuno | PNG, JPEG, WebP o GIF, massimo 2 MB e 4096 pixel per lato. SVG e altri formati sono rifiutati con "Formato logo non ammesso: usare PNG, JPEG, WebP o GIF.". Un'immagine più grande è rifiutata con "L'immagine è troppo grande: al massimo 4096 pixel per lato.". |
| **Primario**, **Secondario**, **Sfondo della pagina di accesso**, **Evidenza**, **Testo** | vuoti | I colori, nel formato `#rrggbb`. Vuoto: il colore predefinito, che il campo mostra in grigio. Un altro formato è rifiutato con "Colore non valido: usa il formato #rrggbb.". |

Dove compare ciascun colore:

| Colore | Dove |
|---|---|
| **Primario** | l'azione principale di ogni pagina, i link, la voce di menu attiva |
| **Secondario** | la foglia del logo e le decorazioni |
| **Sfondo della pagina di accesso** | il pannello della pagina di accesso |
| **Evidenza** | il fondo della riga selezionata, molto schiarito |
| **Testo** | il testo |

Errori, avvisi, conferme e informazioni hanno colori propri, che il branding non cambia, e si riconoscono anche dall'icona e dal testo.

Con un logo caricato compare il **Logo attuale**; **Rimuovi logo** lo toglie al salvataggio. L'**Anteprima** mostra testo, pulsante ed etichetta con i colori scritti. Il programma tiene leggibili i pulsanti qualunque colore tu scelga: se il **Primario** non si legge sul bianco, l'anteprima dice "Per la leggibilità i pulsanti usano il primario scurito, #….". Se il **Primario** somiglia al colore di uno stato compare "Il primario somiglia al colore di …: un'azione si confonde con lo stato. Scegline uno di tinta diversa.". Sono avvisi: il salvataggio non è bloccato.

Salva con **Salva branding**: compare "Branding del frantoio aggiornato." e la barra si aggiorna subito.

Ragione sociale, partita IVA e dati fiscali del frantoio non sono qui: sono in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#dati-del-frantoio-mittente-dei-ddt).

## Configurazione bilancia

Collegamento del lettore della bilancia (EGT / Extrim). Le modifiche valgono dal prossimo avvio del servizio del lettore. I dettagli tecnici del collegamento sono in [Bilancia](/manuale/installazione/bilancia/).

**Modalità di collegamento**:

| Modalità | Quando sceglierla |
|---|---|
| **Server TCP (push)** (predefinita) | Il programma apre una porta e aspetta che la bilancia si colleghi. La modalità più comune: la bilancia va configurata per collegarsi all'IP del server. |
| **Client TCP (pull)** | Il programma si collega all'IP della bilancia. Utile quando la bilancia ha un IP fisso (WiFi o LAN) e accetta connessioni in entrata. |
| **Porta seriale (RS-232)** | Cavo seriale o adattatore USB-seriale. Il dispositivo (`/dev/ttyUSB0` su Linux, `COM1` su Windows) deve essere accessibile dal container. |

**Parametri di collegamento**, secondo la modalità:

| Campo | Predefinito | Modalità |
|---|---|---|
| **Interfaccia di ascolto** | 0.0.0.0 (tutte le interfacce di rete) | Server TCP |
| **Porta TCP** | 9001 | Client TCP: la porta della bilancia. In Server TCP la bilancia si collega alla porta del server scelta dal tecnico, qualunque valore ci sia qui ([Bilancia](/manuale/installazione/bilancia/)) |
| **Indirizzo IP della bilancia** | vuoto | Client TCP |
| **Porta seriale** | vuoto | Seriale |
| **Baud rate** | 9600 | Seriale |
| **Parità** | N — nessuna | Seriale |
| **Bit di dati** | 8 | Seriale |
| **Bit di stop** | 1 | Seriale |

**Lettura dei frame**: il formato (RALL, PID, READ) si riconosce dalla lunghezza e un carico fermo produce una sola pesata. **Solo frame stabili (stability = ST)**, acceso per impostazione predefinita, scarta le letture instabili o in sovraccarico.

1. Imposta modalità e parametri.
2. Seleziona **Salva configurazione bilancia**. Compare "Configurazione bilancia salvata".
3. Chiedi al tecnico di riavviare il lettore della bilancia:

```sh
docker compose restart socket-reader
```

Finché il lettore non riparte, usa la configurazione vecchia.

## Impostazioni SSO

Provider OpenID Connect per l'accesso federato: le persone entrano con l'account dell'organizzazione invece che con la password del programma. L'SSO è spento per impostazione predefinita. Come lo vive l'utente è in [Utenti e ruoli](/manuale/amministrazione/utenti/#accesso-con-sso); la registrazione presso il provider e le variabili sono in [SSO](/manuale/installazione/sso/).

Due riquadri possono comparire in cima alla scheda:
- **SSO disattivato per questa installazione**: il tecnico ha spento l'SSO con `OILMILL_OIDC_ENABLED`. La configurazione resta salvata ma non viene usata, e l'interruttore è disattivato.
- **Impostazioni gestite dall'ambiente**: le variabili `OILMILL_OIDC_*` riscrivono queste impostazioni a ogni avvio del programma. Le modifiche fatte qui durano fino al prossimo riavvio: cambiale con il tecnico.

| Campo | Predefinito | Note |
|---|---|---|
| **Abilita l'accesso SSO / OAuth** | spento | Acceso, la pagina di accesso mostra **Accedi con SSO**. |
| **Issuer del provider (URL)** | vuoto | L'URL dell'issuer, cioè il valore di "iss" nei token. Con **Discovery** il programma legge dal provider endpoint, claim dei gruppi e scope: controlla i campi e salva. Il provider deve usare https. |
| **Client ID** | vuoto | Registrato presso il provider. |
| **Client secret** | vuoto | Non viene mai mostrato: se è già salvato il campo dice "(impostato)". Lascialo vuoto per non modificarlo. |
| **URL di callback** | vuoto | Va registrato così presso il provider. Vuoto: `/api/v1/auth/oidc/callback/` sull'indirizzo in uso. |
| **Pagina dopo l'accesso** | `/` | |
| **Claim dei gruppi** | `groups` | Il campo del token con i gruppi della persona. |
| **Scope** | `openid email profile groups` | |
| **Mappa gruppi → ruoli (JSON)** | `{}` | Chiavi: `superuser`, `admin`, `office`, `tablet`, `forklift`, `viewer`. Valori: i gruppi del provider, per esempio `{"office": ["oilmill-office"]}`. Il ruolo si aggiorna a ogni accesso; con più gruppi vale il ruolo più alto. Una mappa vuota non dà un ruolo a nessuno. |
| **Ruolo di chi non è in nessun gruppo mappato** | **Nessuno: accesso negato** | Oppure **Visualizzatore**, **Mulettista**, **Tablet**, **Ufficio**. Mai amministratore o superuser: quei ruoli arrivano solo dai gruppi. |

**Regole di accesso SSO**:

| Campo | Predefinito | Note |
|---|---|---|
| **Consenti l'accesso locale (utente e password) quando l'SSO è attivo** | acceso | Spento, entrano con la password solo i superuser (account di emergenza). |
| **Crea automaticamente i nuovi utenti SSO (con il ruolo dei loro gruppi)** | acceso | Spento, chi non ha già un account viene rifiutato. |

Un account esistente con la stessa email si collega solo con la sua password, e solo se il provider ha verificato l'email.

Salva con **Salva impostazioni SSO**. Se la mappa non è un JSON valido compare "La mappa dei ruoli deve essere un JSON valido.".

:::caution
Prima di spegnere l'accesso locale, prova l'accesso SSO con un account per ruolo e verifica di avere un superuser con una password conosciuta. Se il provider non risponde, solo i superuser entrano.
:::

## Notifiche cliente

I canali con cui l'ufficio manda gli avvisi ai clienti (olio pronto, riepiloghi di pagamento) e il programma i messaggi delle prenotazioni. I testi sono in [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/).

**Email (SMTP)**:

| Campo | Predefinito |
|---|---|
| **Abilita email** | spento |
| **Host** | vuoto |
| **Porta** | 587 |
| **Utente** | vuoto |
| **Password** | vuoto; non viene mai mostrata, vuoto la lascia com'è |
| **Email del mittente** | vuoto |
| **Usa TLS** | acceso |

**SMS**, tramite un servizio raggiunto con un webhook:

| Campo | Predefinito |
|---|---|
| **Abilita SMS** | spento |
| **URL del webhook** | vuoto |
| **Token di autenticazione** | vuoto; non viene mai mostrato, vuoto lo lascia com'è |
| **Mittente** | vuoto |

Salva con **Salva notifiche cliente**. Un canale è attivo solo se è abilitato e ha l'host (email) o l'URL del webhook (SMS). Finché non lo è, gli avvisi di quel canale vengono saltati con "Canale non abilitato in Configurazione", e la prenotazione online con il codice al contatto è confermata dall'ufficio.

## Regole e controlli

- Ogni salvataggio scrive nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) l'evento **Impostazioni modificate** con i soli nomi dei campi cambiati: mai i valori, mai i segreti.
- Password, client secret e token non tornano mai dal server alla pagina.
- I codici delle operazioni SIAN, anch'essi del solo superuser, non sono qui: sono nella pagina del [Registro SIAN](/manuale/funzioni/sian/registro/).

## Problemi frequenti

**Le pesate dalla bilancia non arrivano dopo il cambio di modalità.** Il lettore non è stato riavviato, oppure la bilancia è configurata per l'altra modalità. Controlla il riquadro **Dispositivi** della dashboard: vedi [Dispositivi](/manuale/amministrazione/dispositivi/).

**Le modifiche SSO spariscono dopo un riavvio.** Sono gestite dalle variabili `OILMILL_OIDC_*`: cambiale nel file di configurazione con il tecnico.

**La Discovery non riesce.** L'URL non è l'issuer del provider, il provider non usa https o il server non lo raggiunge.

**Le schede Branding, Impostazioni SSO e Notifiche cliente non mostrano il modulo, e in cima alla pagina c'è un errore, per esempio "Impossibile caricare le impostazioni.".** Il programma non è riuscito a leggere i valori salvati, e senza quelli non mostra il modulo. Premi **Riprova** sotto l'errore. Per **Configurazione bilancia** l'errore, per esempio "Impossibile caricare la configurazione bilancia.", compare dentro la scheda, con il suo **Riprova**.

## Vedi anche

- [Utenti e ruoli](/manuale/amministrazione/utenti/)
- [Dispositivi](/manuale/amministrazione/dispositivi/)
- [SSO](/manuale/installazione/sso/)
- [Bilancia](/manuale/installazione/bilancia/)

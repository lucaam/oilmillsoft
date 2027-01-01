---
title: Modelli di notifica
description: I testi delle email e degli SMS ai clienti (olio pronto, riepilogo di pagamento, prenotazioni), i segnaposto ammessi, l'anteprima come la riceve il cliente e le email con il marchio del frantoio.
sidebar:
  order: 6
---
<!-- uc: UC-COM-02 -->


La pagina **Modelli di notifica** contiene i testi delle email e degli SMS che il programma manda ai clienti: uno per evento, canale e lingua. Gli amministratori, **Superuser** e **Amministratore**, li correggono e li provano su una partita vera prima di salvarli.

Dal menu, in **Sistema**, apri **Modelli di notifica**. La pagina è `/notification_templates`.

<!-- screenshot: notification-templates-elenco | /notification_templates | admin | Elenco dei modelli per evento, canale e lingua -->

![Elenco dei modelli per evento, canale e lingua](../../../assets/screenshot/notification-templates-elenco.png)

Questa pagina descrive i testi. Chi riceve gli avvisi, il consenso dei clienti e come l'ufficio li invia sono in [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/). I canali (server email e servizio SMS) li configura il superuser in [Configurazione](/manuale/amministrazione/configurazione/#notifiche-cliente).

## Chi può fare cosa

| Azione | Superuser | Amministratore | Ufficio | Altri ruoli |
|---|---|---|---|---|
| Vedere, aggiungere, modificare, accendere e spegnere i modelli | sì | sì | no | no |
| Inviare gli avvisi ai clienti con i modelli | sì | sì | sì | no |
| Configurare i canali email e SMS | sì | no | no | no |

## Gli eventi

| Evento | Quando parte | Chi lo invia |
|---|---|---|
| **Olio pronto** | La molitura della partita è completata. | L'ufficio, dalla partita o con **Avvisa i pronti**. Mai in automatico. |
| **Riepilogo di pagamento** | La partita ha un importo da saldare. | L'ufficio, dai crediti aperti. Mai in automatico. |
| **Codice della prenotazione** | Un cliente chiede una prenotazione online e deve confermare il contatto. | Il programma, subito. |
| **Prenotazione confermata** | La prenotazione viene confermata. | Il programma. |
| **Promemoria della prenotazione** | Il giorno prima della fascia oraria, alle 17:00, per le prenotazioni confermate. | Il programma. |
| **Prenotazione annullata** | La prenotazione viene annullata. | Il programma. |

Ogni evento può avere quattro modelli: **Email** e **SMS**, in **Italiano** e **Inglese**. Il programma usa la lingua dei messaggi scelta nella scheda del cliente; se il modello in quella lingua è spento o manca, usa quello italiano. I modelli arrivano già scritti con l'installazione. Un modello mancante si aggiunge con **Nuovo modello**; un modello non si elimina, si spegne.

L'elenco parte dai modelli di **Olio pronto**, poi segue l'ordine degli eventi, del canale e della lingua. Per ogni modello mostra **Evento**, **Canale**, **Lingua**, l'inizio del **Testo**, lo **Stato** (**Attivo** o **Spento**) e quando è stato **Modificato**. In fondo alla riga ci sono **Anteprima**, con l'icona dell'occhio, e **Modifica**, l'icona della matita.

## Vedere un modello come lo riceve il cliente

1. Sulla riga del modello seleziona **Anteprima**. Si apre il pannello con evento, canale e lingua nel titolo.
2. Leggi il modello salvato, riempito con valori di esempio. Sopra l'anteprima compare "Dati di esempio, non di un cliente reale.".
   - Per un'email il pannello mostra l'oggetto ("Oggetto: …") e, sotto, l'email come la riceve il cliente: il logo o il nome del frantoio, il testo, il pulsante «Vedi la tua partita» con il link della partita e, in fondo, ragione sociale, indirizzo e partita IVA del frantoio. Vedi [Email con il marchio del frantoio](#email-con-il-marchio-del-frantoio).
   - Con i valori di esempio il pulsante e il link si vedono ma non si aprono, e sotto compare "Esempio: nel messaggio vero il pulsante apre la pagina della partita del cliente.". Con una partita vera scelta nell'editor, il link è quello della partita.
   - Per un SMS il pannello mostra il testo in un fumetto e, sotto, quanti caratteri ha, per esempio "152 caratteri (avviso oltre 480)".
3. Per correggere il testo seleziona **Modifica**: al posto dell'anteprima si apre l'editor dello stesso modello, descritto qui sotto. Altrimenti seleziona **Chiudi**.

<!-- screenshot: notification-template-anteprima | /notification_templates | admin | Anteprima di un'email dall'elenco dei modelli, con i valori di esempio -->

![Anteprima di un'email dall'elenco dei modelli, con i valori di esempio](../../../assets/screenshot/notification-template-anteprima.png)

## Modificare un modello

1. Sulla riga del modello seleziona **Modifica**, l'icona della matita, oppure **Modifica** nel pannello dell'anteprima. Si apre il pannello con evento, canale e lingua nel titolo.
2. Per le email correggi l'**Oggetto**.
3. Correggi il **Testo**. Per inserire un dato della partita, metti il cursore nel punto giusto e seleziona il segnaposto sotto **Segnaposto**: entra nel testo tra graffe, per esempio `{queue_number}`.
4. Lascia selezionato **Attivo** se il modello deve essere usato. Senza la spunta, gli avvisi di quel canale e lingua passano al modello italiano o, se manca anche quello, vengono saltati con "Nessun template attivo per questo canale".
5. Prova il testo: in **Anteprima su** scegli **Valori di esempio** o una partita completata (per esempio "Partita n. 12 · 345"), poi seleziona **Anteprima**. Il riquadro mostra il messaggio come l'anteprima dalla riga: per un'email l'oggetto e l'email con il marchio del frantoio, per un SMS il fumetto con il numero di caratteri.
6. Seleziona **Salva**. Compare "Template salvato".

L'anteprima dell'editor usa il testo che stai scrivendo, non quello salvato. Per gli eventi delle prenotazioni usa sempre i valori di esempio. Con i valori di esempio compare "Dati di esempio, non di un cliente reale." e il link `{portal_url}` è `https://[indirizzo pubblico]/public/weighing?t=esempio`: non è un indirizzo vero, e l'avviso al cliente porta il link della sua partita.

<!-- screenshot: notification-template-modifica | /notification_templates | admin | Pannello di modifica con segnaposto e anteprima -->

![Pannello di modifica con segnaposto e anteprima](../../../assets/screenshot/notification-template-modifica.png)

## Aggiungere un modello mancante

Se per un evento manca il modello di un canale o di una lingua, aggiungilo.

1. Seleziona **Nuovo modello**. Il pulsante è disattivato quando ogni evento ha già tutti i suoi modelli, e accanto la pagina lo dice: **Esiste già un modello per ogni avviso, canale e lingua.**
2. In **Evento, canale e lingua** scegli la combinazione: l'elenco propone solo quelle senza modello.
3. Per le email scrivi l'**Oggetto**, poi il **Testo** con i **Segnaposto**, come per la modifica.
4. Lascia selezionato **Attivo** se il modello deve essere usato subito.
5. Seleziona **Salva**. Compare "Template salvato" e il modello entra nell'elenco.

L'anteprima non c'è finché il modello non è salvato: dopo il salvataggio provalo con **Anteprima** sulla sua riga, oppure aprilo con **Modifica**.

## I segnaposto

Solo questi segnaposto sono ammessi, e ognuno solo negli eventi indicati. I valori arrivano già formattati nella lingua del cliente (in italiano "37,79", in inglese "37.79").

| Segnaposto | Contenuto | Eventi |
|---|---|---|
| `{mill_name}` | Il nome del frantoio, da [Configurazione](/manuale/amministrazione/configurazione/#marchio) | tutti |
| `{customer_number}` | Il numero del cliente | olio pronto, riepilogo |
| `{first_name}` | Il nome del cliente | olio pronto, riepilogo |
| `{queue_number}` | Il numero della partita | olio pronto, riepilogo |
| `{campaign}` | La campagna, per esempio 2026/27 | olio pronto, riepilogo |
| `{oil_kg}`, `{oil_liters}` | L'olio prodotto in kg e in litri | olio pronto |
| `{yield_percent}` | La resa in percentuale | olio pronto |
| `{completed_at}` | Data e ora del completamento della molitura | olio pronto |
| `{portal_url}` | Il link alla pagina della partita: quello del QR dell'ultima copia cliente stampata, che si apre con il PIN di quella copia; senza copie stampate, quello della prima pesata | olio pronto |
| `{amount_due}` | L'importo da saldare della partita | riepilogo |
| `{due_date}` | La scadenza | riepilogo |
| `{open_total}` | Il totale aperto del cliente su tutte le partite | riepilogo |
| `{partita_count}` | Il numero di partite aperte del cliente | riepilogo |
| `{payment_methods}` | I modi di pagare, senza il contante quando il totale aperto raggiunge il limite di legge | riepilogo |
| `{booking_code}` | Il codice della prenotazione | prenotazioni |
| `{slot_date}`, `{slot_time}` | Giorno e ora della fascia oraria | prenotazioni |
| `{line_name}` | La linea di molitura | prenotazioni |
| `{estimated_kg}` | I kg di olive previsti | prenotazioni |
| `{verification_code}`, `{verification_minutes}` | Il codice di conferma e per quanti minuti vale | codice della prenotazione |

I messaggi delle prenotazioni non hanno mai il nome del cliente né un link.

## Email con il marchio del frantoio

Ogni email ai clienti, compresi i messaggi delle prenotazioni, parte in due versioni: una impaginata con il marchio del frantoio e una in testo semplice, uguale al testo del modello. Il programma di posta del cliente mostra quella che sa leggere. Il modello resta testo semplice: l'impaginazione la aggiunge il programma.

| Parte dell'email | Cosa contiene | Da dove viene |
|---|---|---|
| Intestazione | Il logo del frantoio, ridotto se serve per stare in 240 × 64 pixel, con sopra una striscia del colore primario. Senza logo, o con un logo che non si riesce a leggere, il nome del frantoio. | **Logo del frantoio**, **Nome del frantoio** e **Primario** in [Marchio del frantoio](/manuale/amministrazione/impostazioni/#marchio-del-frantoio) |
| Testo | Il testo del modello. Una riga vuota separa i paragrafi; gli indirizzi web diventano link. | Questa pagina |
| Pulsante «Vedi la tua partita» | Il link della partita (`{portal_url}`), che apre la pagina pubblica della partita: senza PIN lo stato, i pesi e l'attesa; con il PIN della ricevuta anche olio, addebiti e ricevuta (vedi [L'Area cliente con il PIN](/manuale/funzioni/conferimento/schermi-pubblici/#larea-cliente-con-il-pin)). Sotto il pulsante c'è la riga "Con il PIN a 6 cifre della ricevuta vedi anche olio, addebiti e ricevuta.". Se il link sta da solo su una riga, il pulsante prende il suo posto; se è dentro una frase, il link resta e il pulsante compare dopo il testo. Nei modelli in inglese il pulsante dice «See your batch». C'è solo nell'avviso **Olio pronto**, l'unico con il link. | Il colore **Primario**, scurito quanto serve perché la scritta bianca si legga |
| Piè di pagina | La **Ragione sociale** (senza, il nome del frantoio), l'**Indirizzo dello stabilimento**, oppure la **Sede legale** se non è compilato, e la **Partita IVA**, preceduta da "P. IVA". Una riga per dato: un dato vuoto non compare. | [Dati del frantoio](/manuale/amministrazione/impostazioni/#dati-del-frantoio-mittente-dei-ddt) |
| Colori di sfondo e del testo | Intorno all'email il colore **Sfondo della pagina di accesso**, schiarito quanto serve perché il piè di pagina si legga. Il testo ha il colore **Testo** se si legge bene sul bianco, altrimenti un colore scuro predefinito. | [Marchio del frantoio](/manuale/amministrazione/impostazioni/#marchio-del-frantoio) |

L'impaginazione aggiunge solo i dati del frantoio: del cliente c'è solo quello che il testo del modello contiene. Se l'impaginazione non riesce, l'email parte lo stesso, con il solo testo. Il nome del frantoio è anche il testo alternativo del logo.

## Regole e controlli

- Segnaposto sbagliati: un segnaposto non ammesso, o scritto con altro dentro le graffe, blocca il salvataggio e l'anteprima con l'elenco dei segnaposto non validi. Un avviso con un modello non valido viene saltato con "Il template contiene segnaposto non validi".
- SMS lunghi: il contatore sotto il testo mostra i caratteri. Oltre 480 compare "SMS oltre 480 caratteri: verrà diviso in più messaggi". Non è un blocco.
- Canale non configurato: se il canale non è attivo in [Configurazione](/manuale/amministrazione/configurazione/#notifiche-cliente), il pannello avvisa "Il canale non è abilitato in Configurazione: gli avvisi verranno saltati."
- Link della partita: se il testo contiene `{portal_url}` e il tecnico non ha impostato l'indirizzo pubblico del frantoio (`OILMILL_PUBLIC_BASE_URL`), compare l'avviso che il link potrebbe non aprirsi dal telefono del cliente. Vedi [Variabili](/manuale/riferimento/variabili/).
- Contante nei riepiloghi: per legge (D.Lgs. 231/2007 art. 49) non si propone il pagamento in contanti di un importo pari o superiore al limite. Usa `{payment_methods}` invece di scrivere i modi di pagare: il programma toglie il contante quando serve. Se il testo nomina comunque il contante ("contanti", "cash") e il totale aperto raggiunge il limite, il riepilogo viene saltato con "Il testo propone il contante oltre la soglia di legge".
- Tono dei riepiloghi: l'oggetto e il testo sono neutri, un riepilogo e non un sollecito. Gli importi sono IVA inclusa.
- Registro: ogni modello aggiunto o modificato scrive nel [Registro attività](/manuale/funzioni/controllo/registro-attivita/) il suo evento, con il testo dopo e, per una modifica, prima. Il testo dei messaggi inviati e il recapito del cliente non vengono mai registrati.

:::caution
Non scrivere nei modelli dati personali fissi, come il numero di cellulare di un dipendente, né frasi che promettono prezzi o scadenze diversi da quelli del programma: il testo arriva a tutti i clienti.
:::

## Problemi frequenti

**Gli avvisi vengono saltati con "Canale non abilitato in Configurazione".** Il canale è spento o incompleto in [Configurazione](/manuale/amministrazione/configurazione/#notifiche-cliente). Lo sistema il superuser.

**I clienti inglesi ricevono il testo in italiano.** Il modello in inglese è spento: accendilo.

**L'anteprima su una partita non elenca la partita che cerco.** L'elenco mostra le ultime 50 partite completate.

**Il pannello dell'anteprima mostra "Anteprima non disponibile".** Il programma non è riuscito a preparare l'anteprima: sotto c'è il motivo. Seleziona **Riprova**, nel pannello aperto dalla riga come nell'editor.

**L'email ha il nome del frantoio al posto del logo.** Il frantoio non ha un logo, oppure il logo salvato non si riesce a leggere. Carica il logo in [Marchio del frantoio](/manuale/amministrazione/impostazioni/#marchio-del-frantoio).

**Il piè di pagina dell'email ha solo il nome del frantoio.** Mancano ragione sociale, indirizzo (dello stabilimento o della sede legale) e partita IVA: compilali in [Dati del frantoio](/manuale/amministrazione/impostazioni/#dati-del-frantoio-mittente-dei-ddt).

## Vedi anche

- [Avvisi ai clienti](/manuale/funzioni/clienti-e-pagamenti/avvisi-ai-clienti/)
- [Prenotazioni](/manuale/funzioni/conferimento/prenotazioni/)
- [Configurazione](/manuale/amministrazione/configurazione/)

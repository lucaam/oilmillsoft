---
title: Amministrazione
description: Cosa amministrano Amministratore e Superuser, le pagine di amministrazione e le liste di controllo per l'avvio del programma e per l'inizio della campagna.
sidebar:
  order: 1
---

Questa sezione è per il titolare e per chi amministra il programma: gli utenti con ruolo **Amministratore** o **Superuser**. Spiega le pagine che decidono come lavora tutto il frantoio: utenti e ruoli, impostazioni, regole, soglie di legge, testi degli avvisi, dispositivi e campagna.

## Amministratore e Superuser

Tutti e due fanno tutto quello che fa l'**Ufficio**. In più:

| Cosa | Amministratore | Superuser |
|---|---|---|
| Utenti: creare, cambiare ruolo, disattivare, reimpostare la password | sì, tranne i superuser | sì, anche i superuser |
| [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/): nome, logo e colori, tara, capienza, tempi, prezzi di riserva, coda, conservazione dei movimenti, vista pubblica, dati legali e fiscali | sì | sì |
| [Regole amministrative](/manuale/amministrazione/regole-amministrative/): avvisi, conferme e blocchi di ogni area, ruoli configurabili | sì | sì |
| [Soglie normative](/manuale/amministrazione/soglie-normative/): nuova versione datata di un valore di legge | sì | sì |
| [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/): testi di email e SMS ai clienti | sì | sì |
| Listino, annullamenti, storni, rettifiche, approvazioni (vedi [Permessi per ruolo](/manuale/riferimento/permessi/)) | sì | sì |
| [Configurazione](/manuale/amministrazione/configurazione/): bilancia, SSO, canali email e SMS | no | sì |
| Codici delle operazioni SIAN (dal [Registro SIAN](/manuale/funzioni/sian/registro/)) | no | sì |

La giornata tipo dei due ruoli è nelle guide [Amministratore](/manuale/ruoli/amministratore/) e [Superuser](/manuale/ruoli/superuser/).

## Le pagine di amministrazione

| Voce di menu | Percorso | Chi la vede | Pagina del manuale |
|---|---|---|---|
| **Utenti** | `/users` | amministratori | [Utenti e ruoli](/manuale/amministrazione/utenti/) |
| **Impostazioni** | `/settings` | tutti; le sezioni del frantoio solo gli amministratori | [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/) |
| **Regole amministrative** | `/admin_policies` | amministratori | [Regole amministrative](/manuale/amministrazione/regole-amministrative/), [Soglie normative](/manuale/amministrazione/soglie-normative/) |
| **Modelli di notifica** | `/notification_templates` | amministratori | [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/) |
| **Configurazione** | `/administration` | Superuser | [Configurazione](/manuale/amministrazione/configurazione/) |
| **Dashboard**, riquadro **Dispositivi** | `/dashboard` | personale d'ufficio | [Dispositivi](/manuale/amministrazione/dispositivi/) |
| **Registro attività** | `/audit` | personale d'ufficio | [Registro attività](/manuale/funzioni/controllo/registro-attivita/) |

Nessuna di queste pagine permette modifiche senza rete.

## Prima di usare il programma

Il tecnico ha installato il server e creato il primo superuser con il codice del primo avvio ([Prima installazione](/manuale/installazione/prima-installazione/)). Prima che l'ufficio cominci, il titolare o chi per lui completa questa lista.

1. Nome, logo e colori: in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#branding-del-frantoio), sezione **Branding del frantoio**, oppure per il superuser in [Configurazione](/manuale/amministrazione/configurazione/#branding), scheda **Branding**.
2. Bilancia: in [Configurazione](/manuale/amministrazione/configurazione/#configurazione-bilancia), con il tecnico, poi il riavvio del lettore.
3. Canali email e SMS, se si mandano avvisi ai clienti: in [Configurazione](/manuale/amministrazione/configurazione/#notifiche-cliente).
4. SSO, solo se il frantoio usa un provider di identità: in [Configurazione](/manuale/amministrazione/configurazione/#impostazioni-sso).
5. Dati del frantoio: ragione sociale, sede, partita IVA e dati della fattura elettronica in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/#dati-del-frantoio-mittente-dei-ddt). Senza, DDT e fatture elettroniche non partono. Se arrivi da un altro programma, prima del primo DDT o della prima fattura dell'anno indica l'ultimo numero già usato: vedi [Riprendere la numerazione da un altro programma](/manuale/funzioni/vendite/fatture-elettroniche/#riprendere-la-numerazione-da-un-altro-programma).
6. Pesate e molitura: tara per cassone, peso massimo per cassone, moliture contemporanee, tempi attesi, densità dell'olio, in [Impostazioni del frantoio](/manuale/amministrazione/impostazioni/).
7. Conservazione dei movimenti: gli eventi normativi del registro delle attività non si cancellano mai da soli; il tecnico può cancellare a mano solo quelli di almeno 10 anni solari interi prima, se lo decidi tu. Decidi con il consulente per quanti giorni tenere quelli tecnici, cioè coda, link pubblici, prenotazioni e richieste di invio degli avvisi (il valore predefinito è 400, 0 = sempre): vedi [Registro attività](/manuale/funzioni/controllo/registro-attivita/#conservazione).
8. Utenti: un account per persona, con il ruolo giusto. Tieni almeno due superuser, o uno con una password conservata al sicuro: vedi [Utenti e ruoli](/manuale/amministrazione/utenti/).
9. Regole amministrative: passa le schede una per una. In particolare:
   - i [ruoli configurabili](/manuale/amministrazione/regole-amministrative/#i-ruoli-configurabili): chi corregge l'olio, chi rettifica, chi conferma il SIAN, chi chiude la riconciliazione, chi storna;
   - **Registro SIAN**: codice dello stabilimento, CUAA del frantoio, inizio del registro;
   - **Sottoprodotti**: percentuale di sansa dichiarata al SIAN;
   - **Spandimento**: la regione, se si spandono acque di vegetazione;
   - **Cooperativa** e **Prenotazioni**, spente per impostazione predefinita: accendile solo se servono.
10. Soglie normative: controlla quelle segnate "da verificare" con il consulente: vedi [Soglie normative](/manuale/amministrazione/soglie-normative/).
11. Listino: almeno un listino in vigore con la voce di molitura, altrimenti valgono i prezzi di riserva delle impostazioni: vedi [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/).
12. Modelli di notifica: rileggi i testi di olio pronto e riepilogo di pagamento, e con **Anteprima** controlla che le email mostrino logo e dati del frantoio: vedi [Modelli di notifica](/manuale/amministrazione/modelli-di-notifica/).
13. Dispositivi: in **Dashboard** bilancia e muletto devono essere verdi: vedi [Dispositivi](/manuale/amministrazione/dispositivi/).

## A ogni campagna

La campagna cambia da sola il 1° luglio. Le cose da controllare prima e dopo sono in [La campagna](/manuale/amministrazione/campagna/): partite aperte, registrazioni SIAN di giugno, fascicoli da riconfermare, resa della campagna, listino, personale stagionale.

## Ogni giorno

- All'apertura, il riquadro **Dispositivi** della dashboard: bilancia e muletto verdi.
- Le notifiche dell'ufficio e il riepilogo del mattino delle 7:30, se acceso: crediti scaduti, correzioni da confermare, punti aperti, scadenze SIAN.
- Le conferme che aspettano un amministratore: correzioni dell'olio, registrazioni SIAN, punti di riconciliazione.

## Vedi anche

- [Permessi per ruolo](/manuale/riferimento/permessi/)
- [Installazione ed esercizio](/manuale/installazione/)

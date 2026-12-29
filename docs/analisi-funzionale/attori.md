# Attori

Chi fa che cosa nel gestionale. La colonna «Ruolo nel gestionale» è il tipo di utente con cui la persona accede: decide che cosa vede e che cosa può fare. Il dettaglio è in [UC-ACC-02](casi-uso/accesso/UC-ACC-02-utenti-ruoli.md).

## Persone del frantoio

| Attore | Che cosa fa | Ruolo nel gestionale |
|---|---|---|
| **Titolare** | Decide le regole, i prezzi e le impostazioni; vede tutto; conferma le scelte provvisorie | Superutente (tutti i permessi, anche la gestione degli altri superutenti e le soglie di legge) |
| **Amministrazione** | Listino, correzioni, registro SIAN, documenti fiscali, riconciliazione, annullamenti | Amministratore |
| **Ufficio** | Clienti, pesate, coda, consegne, incassi, documenti di tutti i giorni | Ufficio |
| **Pesatore** | Mette il carico sulla bilancia; il peso entra da solo | Nessun accesso necessario, oppure Ufficio se assegna anche il cliente |
| **Mulettista** | Pesa con il muletto; può scrivere pesate a mano, senza prezzi | Muletto |
| **Molitura** | Fa avanzare la coda dal tablet in sala, inserisce i litri | Tablet |
| **Banco** | Vende il confezionato al banco con il registratore telematico | Ufficio |
| **Consultazione** | Guarda senza modificare | Sola lettura |

Nel testo dei casi d'uso «gli amministratori» sono il Titolare e l'Amministrazione; «l'ufficio» comprende anche loro, salvo quando si dice «solo l'ufficio».

Alcune regole lasciano scegliere se un'operazione spetta **agli amministratori** o **a tutto l'ufficio** (per esempio chi conferma le registrazioni SIAN o chi rettifica una giacenza): sono in [regole-configurabili.md](regole-configurabili.md).

## Persone fuori dal frantoio

| Attore | Come interagisce |
|---|---|
| **Cliente** (conto terzi) | Porta le olive, riceve la ricevuta con il QR, guarda la coda sul televisore e la sua partita nel portale; riceve avvisi e solleciti se ha dato il consenso |
| **Socio** della cooperativa | Conferisce le olive, ha quote e liquidazioni (solo se la cooperativa è attiva) |
| **Fornitore** (conto proprio) | Vende olive o olio al frantoio; riceve pagamenti e autofatture |
| **Acquirente** | Compra olio sfuso, confezionato, nocciolino o sansa |
| **Consulenti** (commercialista, ICQRF, privacy, ambiente, HACCP) | Rispondono alle domande normative raccolte in `docs/piano-ripresa.md` §7 |

## Altri attori

| Attore | Che cosa fa |
|---|---|
| **Installatore** | Chi installa e aggiorna il gestionale sul computer del frantoio: importazione iniziale dei clienti, chiavi dei dispositivi, copie di sicurezza |
| **Sistema** | Il gestionale quando lavora da solo, senza che nessuno lo chieda: pulizie notturne, promemoria, scadenze, ricalcoli |

## Dispositivi

| Dispositivo | Che cosa manda al gestionale |
|---|---|
| **Bilancia** | Il peso lordo di ogni carico (e la tara, se il display la indica) |
| **Muletto Extrim K54** | Lordo, tara e codice del cliente di ogni carico, dal suo registro |
| **Sonde di temperatura** | Le temperature della lavorazione, per l'«estratto a freddo» |
| **Registratore telematico** | Per ora nessun collegamento: l'ufficio registra a mano i documenti commerciali emessi |

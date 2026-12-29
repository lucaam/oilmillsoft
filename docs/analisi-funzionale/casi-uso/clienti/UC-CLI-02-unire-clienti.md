---
id: UC-CLI-02
titolo: Unire due clienti doppi
area: Clienti
attori: [Ufficio, Amministrazione]
revisori: [Ufficio, Titolare]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
---

# UC-CLI-02 · Unire due clienti doppi

## In breve
Capita che la stessa persona sia registrata due volte: per esempio una volta al volo dalla pesata, con il solo nome, e una volta dall'ufficio con tutti i dati. Unire i due clienti vorrebbe dire tenerne uno solo, con tutte le pesate, le partite, i crediti e i documenti.

**Oggi il gestionale non ha una funzione per unire due clienti.** Questo caso d'uso descrive come nascono i doppioni, che cosa si può fare oggi a mano, che cosa resta separato, e raccoglie le domande per decidere come dovrà funzionare l'unione.

## Chi lo fa e quando
- **Ufficio**: si accorge del doppione, di solito quando cerca un cliente o quando il cliente ritira l'olio o paga.
- **Amministrazione** e **Titolare**: decidono che cosa fare quando il doppione ha già documenti o crediti.

## Prima di iniziare
- Bisogna sapere quale dei due clienti tenere: di solito quello con il numero più vecchio o con i dati completi.

## Come si svolge (oggi, a mano)
1. L'ufficio cerca il cliente nella pagina «Clienti» per nome, codice fiscale o telefono, e trova due schede della stessa persona.
2. Sceglie quale scheda tenere e la completa con i dati mancanti presi dall'altra.
3. Nella pagina «Pesate», le pesate del doppione ancora «Da validare» e non in coda si passano al cliente giusto con «Cambia cliente».
4. Se al doppione non resta niente collegato, lo elimina dalla pagina «Clienti» con «Elimina».
5. Se al doppione restano pesate validate, partite, crediti o documenti, il doppione **resta** in anagrafica.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il doppione ha solo pesate da validare, fuori dalla coda | Si spostano tutte (passo 3) e il doppione si elimina. È l'unico caso che si risolve per intero. |
| V2 | Il doppione ha già una partita in coda | Bisogna prima togliere le pesate dalla coda, poi cambiare cliente (vedi [UC-MOL-01](../molitura/UC-MOL-01-formare-partita.md)). |
| V3 | Il doppione ha pesate validate, olio, crediti o documenti | Non si può spostare niente: i due clienti restano entrambi. |
| V4 | I due clienti hanno lo stesso codice fiscale | Per il limite dell'autoconsumo contano già come un solo produttore (R9). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Non esiste un'azione per unire due clienti. | Blocco |
| R2 | Il sistema accetta due clienti con lo stesso codice fiscale o la stessa partita IVA, senza avvisare (vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) R15). | Avviso |
| R3 | Il sistema accetta due clienti con lo stesso nome e cognome, senza avvisare. La creazione al volo dalla pesata (solo nome e cognome) non cerca clienti simili. | Avviso |
| R4 | Il sistema non segnala i possibili doppioni: «Da correggere» non li comprende e non c'è un elenco dei clienti simili. | Avviso |
| R5 | Due clienti non possono avere lo stesso numero cliente. | Blocco |
| R6 | Una pesata «Da validare» e non in coda si può passare a un altro cliente. Resta nel «Registro attività» chi l'ha fatto. Se la ricevuta del doppione era già stampata, il suo QR e il suo PIN smettono di funzionare: al cliente giusto serve una nuova copia cliente (vedi [UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md) R33). | Permesso · cambiata il 29/12/2026 |
| R7 | Una pesata validata non cambia più cliente: «Non puoi modificare il cliente di una pesata validata.» | Blocco |
| R8 | Una pesata in una partita in coda non cambia cliente: «La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente.» | Blocco |
| R9 | Il limite dell'autoconsumo somma i clienti con lo stesso CUAA; senza CUAA, quelli con lo stesso codice fiscale o, senza codice fiscale, la stessa partita IVA. Un doppione creato al volo, senza questi dati, conta a parte. | Calcolo |
| R10 | Crediti, incassi ed estratto conto restano di ciascun cliente: il riepilogo di pagamento di uno non comprende i debiti dell'altro. | Calcolo |
| R11 | L'intervallo minimo tra due riepiloghi di pagamento vale per ciascun cliente: due doppioni possono ricevere due riepiloghi nello stesso giorno. | Calcolo |
| R12 | Consenso agli avvisi, opposizione ai riepiloghi, lingua, codice SIAN, dati per la fattura elettronica e iscrizione al libro soci restano di ciascun cliente. | Calcolo |
| R13 | Un cliente si può eliminare solo se non ha niente collegato: pesate, partite, olio in botte, crediti, incassi, documenti fiscali, DDT, registrazioni SIAN, vendite, campioni, terreni, prenotazioni, iscrizione al libro soci. | Blocco |
| R14 | Eliminando un cliente si cancellano anche i suoi dati di conformità della campagna (fascicolo e destinazione dell'olio), senza un avviso. | Automatico |
| R15 | L'eliminazione chiede conferma («Eliminare il cliente …?»), si fa solo con la rete e non si annulla. | Conferma |
| R16 | Il numero del cliente eliminato non viene più riassegnato. | Automatico |
| R17 | Dell'eliminazione resta nel «Registro attività» solo il numero cliente e chi l'ha fatta. | Registro |

## Che cosa resta registrato
- Nel «Registro attività»: ogni cambio di cliente delle pesate (R6) e ogni eliminazione (R17).
- Le due schede, se il doppione non si può eliminare.

## Casi d'uso collegati
- [UC-CLI-01 · Registrare un cliente](UC-CLI-01-registrare-cliente.md): come nascono i clienti, anche al volo.
- [UC-CLI-03 · Importare i clienti dal gestionale precedente](UC-CLI-03-importare-clienti.md): i doppioni del vecchio archivio.
- [UC-CON-02 · Validare, correggere o eliminare una pesata](../conferimento/UC-CON-02-validare-correggere-pesata.md): cambiare il cliente di una pesata.
- [UC-OLI-04 · Controllare l'autoconsumo e il fascicolo](../olio/UC-OLI-04-autoconsumo-fascicolo.md): il limite per produttore (R9).
- [UC-PAG-03 · Registrare incassi e crediti](../pagamenti/UC-PAG-03-incassi-crediti.md) e [UC-PAG-04 · Sollecitare i pagamenti](../pagamenti/UC-PAG-04-solleciti.md): crediti e riepiloghi per cliente.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quante volte, in una campagna, vi capita di trovare lo stesso cliente registrato due volte? Come nasce di solito il doppione? | Ufficio | Serve per capire quanto è urgente l'unione (R1). |
| D2 | Quando unite due clienti, quale numero deve restare: il più vecchio, quello con i dati completi, o lo sceglie l'ufficio? | Ufficio, Titolare | Il numero è quello che il cliente conosce e che il mulettista indica sul muletto. |
| D3 | Dopo l'unione, il doppione deve sparire, o restare visibile come «unito al cliente n. …»? | Titolare | Documenti e registrazioni SIAN già emessi riportano il cliente di allora. |
| D4 | Si devono poter unire anche clienti con documenti fiscali già emessi, registrazioni SIAN già inviate o partite di campagne chiuse? | Titolare, Amministrazione | Sono i casi in cui oggi non si può fare niente (V3). |
| D5 | Se i due clienti hanno consensi diversi (uno sì, l'altro no), quale deve valere dopo l'unione? E se uno dei due si era opposto ai riepiloghi di pagamento? | Titolare | Unire non deve far ricevere messaggi a chi li aveva rifiutati (R12). |
| D6 | Chi può unire due clienti: tutto l'ufficio o solo gli amministratori? | Titolare | È un'operazione che non si può annullare facilmente. |
| D7 | Preferite che il sistema impedisca i doppioni sul codice fiscale (blocco) o solo che avvisi? | Ufficio, Titolare | Ci sono casi veri di più schede con lo stesso codice (per esempio una ditta individuale e la persona). |

<!-- tecnico -->
## Riferimenti tecnici
- Nessun servizio o endpoint di merge. `Customer.tax_code` e `vat_number` non sono unici (`serializers.CustomerSerializer.Meta.extra_kwargs` toglie i validatori); `customer_number` è `unique=True`.
- Cambio cliente: `services/weighings.assign_customer` (409 `weighing_validated`, `weighing_in_partita`; audit `weighing.customer_assigned` con before/after; dal commit 22cca4a `services/pins.customer_changed` rigenera il link pubblico e cancella il PIN quando il cliente precedente non è nullo); partita: `QueueTicketSerializer.validate` («La partita contiene pesate di questo cliente…»).
- Riferimenti al cliente: tutti `on_delete=PROTECT` in `models.py` (QueueTicket, Weighing, TankMovement, PartitaCredit, FiscalDocument, Payment, OliveIntake, SupplierPayment, PurchaseContract, OilSaleToMill, BulkOilSale, PurchaseDocument, Member, ReconciliationItem, BottlingOrder, BottlingRun, FinishedGoodsReturn, DeliveryNote, SianOperation, OilClassification, ByproductSale, RetailSale, OilSample, PomaceMovement, SpreadingParcel, EInvoice, Booking…), tranne `CustomerCampaignProfile` (`CASCADE`, R14).
- Eliminazione: `services/customers.delete` (audit `customer.deleted {customer_number}`), `CustomerViewSet.destroy` (400 con l'elenco dei `verbose_name`); UI `CustomersPage.jsx` (solo online, nessun undo per decisione UX-4).
- Autoconsumo per produttore: `services/compliance.py` (`effective_cuaa`, `_cuaa_groups`, `_effective_cuaa_expression`).
- Riepiloghi: `services/notices.request_reminders` (`reminder_min_interval_days` per cliente, `REMINDER_TOO_SOON`).
- Pesate doppie (non clienti): comando `management/commands/weighing_duplicates.py`.
- ROADMAP Fase 2 («Clienti: dedupe e merge; import legacy … con confidence e riconciliazione»); audit `docs/audit/2026-11-stato-progetto.md` («Stub o assenti: … dedupe e merge clienti»).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R1 | La ROADMAP (Fase 2) prevede «dedupe e merge» dei clienti e l'audit di novembre lo segnala come assente: al commit 3d385a0 non esiste ancora. | Un servizio `customers.merge(keep, duplicate, actor)` sotto `select_for_update` di entrambi, che sposta i riferimenti `PROTECT` ammessi, marca il doppione come unito e scrive l'audit; vincoli da decidere con D2-D6, previo parere `esperto-frantoio` per SIAN e documenti fiscali. |
| X2 | R2-R4 | Nessuna ricerca dei doppioni: né alla creazione (stesso CF/P.IVA, stesso nome), né come elenco da rivedere. | Un filtro «Possibili doppioni» su CF/P.IVA normalizzati e su nome e cognome, e un avviso alla creazione; vedi [UC-CLI-01](UC-CLI-01-registrare-cliente.md) X2. |
| X3 | R14 | Il `CASCADE` di `CustomerCampaignProfile` cancella in silenzio i dati di conformità delle campagne (fascicolo, destinazione dell'olio, olio molito altrove, resa prudente) di un cliente eliminato. | Rifiutare l'eliminazione se esiste un profilo con dati, o chiedere conferma. |
| X4 | R11, R12 | Con i doppioni il limite dell'autoconsumo è già per produttore, ma intervallo dei riepiloghi, opposizione e consenso sono per scheda: un cliente che si è opposto può ricevere un riepilogo tramite il doppione. | Da considerare nell'unione (D5); nel frattempo, l'opposizione potrebbe valere per tutti i clienti con lo stesso CF. |

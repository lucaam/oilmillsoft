---
id: UC-COO-01
titolo: Libro soci e quote
area: Cooperativa
attori: [Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 6
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-COO-01 · Libro soci e quote

## In breve
Se il frantoio è una cooperativa, il gestionale tiene il **libro soci**: ammissioni con la delibera, uscite con data e causa, documenti, quote sottoscritte e versate, e gli **impegni di conferimento** di ogni socio per la campagna.

Le funzioni della cooperativa sono **spente** finché un amministratore non le accende. Libro soci e quote contengono dati personali ed economici: li vedono solo amministratori e titolare.

## Chi lo fa e quando
- **Amministrazione, Titolare**: accendono la cooperativa, ammettono e fanno uscire i soci, registrano le quote e gli impegni.
- All'ammissione di un socio, a ogni versamento o rimborso di quote, prima di ogni campagna per gli impegni.

## Prima di iniziare
- Il socio è già cliente in anagrafica ([UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md)).
- In «Regole amministrative» › «Cooperativa» la voce «Funzioni della cooperativa» è su «Accese», e sono indicati i valori dello statuto.

## Come si svolge
1. Un amministratore apre la pagina «Soci». Con la cooperativa spenta vede «Funzioni della cooperativa spente» e il collegamento «Apri le Regole amministrative».
2. In «Libro soci» preme «Ammetti un socio»: cerca il cliente, indica categoria («Cooperatore» o «Sovventore»), «Data della domanda», «Delibera di ammissione» e la sua data, il numero di socio (vuoto: il prossimo libero), poi «Ammetti».
3. Nella scheda del socio allega la domanda, la delibera e, all'uscita, il documento di uscita.
4. In «Quote» registra sottoscrizione, versamento, rimborso o rivalutazione con «Registra».
5. In «Conferimenti» › «Impegni di conferimento» crea l'impegno della campagna con «Nuovo impegno»: ettari, kg attesi, obbligo, modo di consegna. Un impegno si cambia con «Modifica» sulla sua riga.
6. All'uscita, nella scheda del socio, indica la «Causa dell'uscita», la data, il «Motivo», la «Delibera» e preme «Registra l'uscita».

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Numero dal libro soci cartaceo | Si scrive il numero: è accettato se non è mai stato usato. |
| V2 | Socio deceduto | La delibera di uscita non è obbligatoria. |
| V3 | Statuto senza valore nominale della quota | La sottoscrizione si registra con l'importo, senza numero di quote obbligatorio. |
| V4 | Movimento di quote sbagliato | Si storna con un motivo; non si modifica. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Le funzioni della cooperativa sono spente di default: ogni registrazione è rifiutata con «Le funzioni della cooperativa sono spente (Regole amministrative, Cooperativa).» | Blocco · configurabile · scelta provvisoria |
| R2 | Con la cooperativa spenta le letture restano possibili: si vede ciò che è stato registrato. | Automatico |
| R3 | Libro soci, quote e impegni li vedono e scrivono solo amministratori e titolare; l'ufficio vede solo la scheda «Conferimenti». | Permesso |
| R4 | Un cliente entra nel libro una sola volta: «Il cliente è già nel libro soci (socio n. …).» | Blocco |
| R5 | Il numero di socio non si riusa mai, nemmeno dopo l'uscita: «Il numero di socio … è già stato usato: non si riusa.» | Blocco |
| R6 | Senza numero indicato il sistema assegna il successivo al più alto usato. | Automatico |
| R7 | La delibera di ammissione è obbligatoria; domanda e delibera non possono essere successive all'ammissione. | Blocco |
| R8 | Data di ammissione e data di uscita non possono essere nel futuro. | Blocco |
| R9 | All'ammissione il cliente diventa «Socio» in anagrafica; all'uscita smette di esserlo, subito. Per il prezzo delle pesate vale R29. | Automatico · cambiata il 29/12/2026 |
| R10 | Uscita: «Receduto», «Escluso» o «Deceduto», con data e motivo; la delibera serve tranne che per il decesso. | Blocco |
| R11 | L'uscita è rifiutata se il socio ha conferimenti dalla data di uscita in poi: «Il socio ha conferimenti dopo la data di uscita.» | Blocco |
| R12 | Un socio uscito non rientra: non si può riammettere. | Blocco |
| R13 | Il socio è attivo dal giorno dell'ammissione fino al giorno prima dell'uscita. | Calcolo |
| R14 | I documenti (domanda, delibera, uscita) vanno nell'archivio protetto; un nuovo file sostituisce il precedente; il documento di uscita solo per un socio uscito. | Automatico |
| R15 | Sottoscrizione con il valore nominale dello statuto: importo = quote × valore nominale; un importo che non è un multiplo è rifiutato. | Blocco |
| R16 | Il versamento non supera il capitale sottoscritto e non versato. | Blocco |
| R17 | Il rimborso non supera il capitale versato né le quote del socio. | Blocco |
| R18 | Sottoscrizione, versamento e rivalutazione richiedono un socio attivo alla data; il rimborso no. | Blocco |
| R19 | Un capitale sottoscritto fuori dal minimo o dal massimo dello statuto chiede una conferma con motivo: «Capitale del socio … € fuori dai valori dello statuto.» | Conferma · configurabile |
| R20 | Nessun valore di legge è precaricato per le quote: senza i valori dello statuto non c'è nessun controllo. | Automatico |
| R21 | Il «Ristorno a capitale» nasce solo dall'approvazione di un ristorno e non si storna ([UC-COO-04](UC-COO-04-ristorni-prevalenza.md)). | Blocco |
| R22 | Lo storno di un movimento chiede un motivo da 3 a 200 caratteri ed è rifiutato se poi i versamenti supererebbero le quote sottoscritte. | Blocco |
| R23 | Un impegno per socio e per campagna: «Il socio ha già un impegno per la campagna.» | Blocco |
| R24 | L'impegno indica ettari, kg attesi, obbligo («Tutta la produzione» o «Una quota») e consegna («Conferimento», «Servizio» o «Come le regole»). | Calcolo |
| R25 | Se i kg conferiti restano sotto i kg attesi compare «Mancano … kg rispetto all'impegno.», definitivo dopo la fine della campagna. | Avviso |
| R26 | Un impegno si cambia con «Modifica» sulla sua riga («Impegno del socio n. …»): ettari, kg attesi, obbligo e consegna, non il socio. Nella scheda del socio si cambia solo la scelta sulla ritenuta. | Automatico · cambiata il 29/12/2026 |
| R27 | Nel registro attività compaiono numero di socio e importi, mai nome o codice fiscale. | Registro |
| R28 | Con la cooperativa accesa lo stato di socio non si cambia dalla scheda del cliente: lo switch «Socio» è bloccato con «Con la cooperativa attiva lo stato di socio si cambia dal libro soci.», e il sistema rifiuta il cambio anche quando arriva da un salvataggio fatto senza rete. Senza rete lo switch è sempre bloccato, con «Si cambia con la rete: con la cooperativa attiva lo decide il libro soci.» Con la cooperativa spenta e la rete l'ufficio lo cambia ancora a mano. | Blocco · configurabile · cambiata il 29/12/2026 |
| R29 | Con la cooperativa accesa il prezzo da socio di una pesata lo decide il libro soci: se il cliente è socio attivo nel giorno della pesata (R13), prezzo da socio. Il prezzo del listino si ricalcola quando si assegna il cliente e alla validazione, se non è stato scritto a mano; dopo la validazione non cambia più. | Calcolo · configurabile · cambiata il 29/12/2026 |
| R30 | Con la cooperativa accesa, l'import dei clienti dal vecchio gestionale registra un cliente segnato socio (SOCIO=1) come non socio, e l'elenco degli avvisi dell'import lo dice: «Socio nel vecchio gestionale (SOCIO=1): da registrare nel libro soci.» Poi lo si ammette dal libro soci. Con la cooperativa spenta il cliente entra «Socio», come prima. | Automatico · configurabile · decisa dall'integratore il 30/12/2026 · cambiata il 29/12/2026 |
| R31 | Quando un movimento delle quote chiede una conferma (R19), gli avvisi compaiono sotto «Serve una conferma» e il cursore ci va da solo. Il pulsante diventa «Conferma» e si attiva solo dopo 0,6 secondi e con un motivo valido, e Invio non conferma: un doppio clic su «Salva» non basta a confermare avvisi non letti. | Conferma · cambiata il 02/01/2027 |

## Esempio
Statuto: valore nominale 25,00 €, capitale minimo 250,00 €, massimo 5.000,00 €.
- Sottoscrizione di 10 quote: 250,00 €. Con importo 260,00 €: rifiutata (non è un multiplo).
- Versamento di 300,00 € su 250,00 € sottoscritti: rifiutato (supera il da versare).
- Sottoscrizione di 4 quote (100,00 €) per un nuovo socio: chiede conferma (sotto il minimo).
- Rimborso di 100,00 € a un socio attivo dopo un versamento di 250,00 €: chiede conferma, perché il sottoscritto scende a 150,00 €, sotto il minimo.

## Che cosa resta registrato
- Il socio con numero, categoria, stato, date, delibere e i tre documenti.
- I movimenti delle quote con avvisi, conferme e storni; i totali sottoscritto, versato, da versare.
- Gli impegni per campagna con i kg conferiti.
- Nel «Registro attività»: ammissioni, uscite, documenti, movimenti, impegni; queste voci le leggono solo amministratori e titolare ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R27).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Funzioni della cooperativa» (Regole amministrative › Cooperativa) | «Spente» | R1 |
| «Valore nominale della quota» (Regole amministrative › Cooperativa) | vuoto | R15, V3 |
| «Capitale minimo del socio», «Capitale massimo del socio» (Regole amministrative › Cooperativa) | vuoti | R19, R20 |

## Casi d'uso collegati
- [UC-COO-02 · Conferimenti dei soci](UC-COO-02-conferimenti-soci.md): che cosa diventa la consegna di un socio.
- [UC-COO-04 · Ristorni e prevalenza](UC-COO-04-ristorni-prevalenza.md): i ristorni a capitale.
- [UC-PAG-01 · Gestire il listino](../pagamenti/UC-PAG-01-listino.md): il prezzo da socio.
- [UC-CLI-04 · Consensi e dati personali del cliente](../clienti/UC-CLI-04-consensi-privacy.md): i dati del socio.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Va accesa la parte dei soci, e da quando? | Titolare | Che il frantoio lavori anche come cooperativa con soci l'ha detto il titolare (piano di ripresa §4.1). Oggi la parte dei soci è spenta (R1), scelta provvisoria. È un dato del frantoio (piano di ripresa §8.2, n. 23). |
| D2 | Che cosa dice lo statuto: valore della quota, capitale minimo e massimo? | Titolare, Amministrazione | Senza questi valori il sistema non controlla nulla (R20). |
| D3 | Avete soci sovventori? Conferiscono olive? | Titolare | Il loro conferimento non è bloccato, solo segnalato ([UC-COO-02](UC-COO-02-conferimenti-soci.md)). |
| D4 | Il programma ora fa così: con la cooperativa accesa lo stato di socio lo decide solo il libro soci, e il prezzo da socio di una pesata segue il libro nel giorno della pesata (R28, R29). Va bene? | Titolare, Ufficio | Prima l'interruttore «Socio» della scheda cliente si cambiava a mano anche con il libro soci. |
| D5 | Un socio uscito può essere riammesso? | Titolare | Oggi no (R12). |
| D6 | Chi tiene il libro soci: solo l'amministrazione, o anche l'ufficio? | Titolare | Oggi solo amministratori e titolare (R3). |
| D7 | Che cosa significava il campo «conferitore» del vecchio gestionale? | Ufficio | È rimasto in anagrafica e potrebbe servire per riempire il libro soci. |
| D8 | Stessa scelta di [UC-CLI-03](../clienti/UC-CLI-03-importare-clienti.md) D10 (import dei clienti con la cooperativa attiva; qui R30): rispondete lì. | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 con la domanda a cui rimanda: il titolare può cambiarla. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/cooperative.py` `require_mode` (409 `cooperative_mode_off`), `admit_member` (409 `member_exists`, `member_number_taken`; `numbering.allocate("member")`), `update_member` (`MEMBER_EDITABLE`), `exit_member` (409 `member_not_active`, `member_has_later_contributions`), `attach_member_document` (`member_document`), `record_share_movement` (400 `share_amount_mismatch`; 409 `share_payment_exceeds_subscribed`, `share_refund_exceeds_paid`), `statute_warnings`, `void_share_movement` (409 `share_movement_from_ristorno`), `save_commitment` (409 `commitment_exists`), `commitment_status`. Modello `Member.active_on`. Le date (R7, R8) le legge `purchases.parse_day` (`partial(common.parse_day, error=PurchaseError)`, 445ca836): una data futura è 400 `date_in_future` (6e8c1216, che toglie il doppio controllo `_not_future` della data della delibera di uscita), una data malformata 400 `invalid_date`; testo `cooperative.errors.date_in_future`.
- Viste: `views/cooperative.py` `cooperative/members/…`, `share-movements/{id}/void/`, `commitments/…` (`cooperative.members`, ADMINS anche in lettura), `overview/` (STAFF); documenti `no-store`.
- Politiche: sezione `cooperative` di `AdminPolicy` (`cooperative_mode=off`, `share_nominal_value`, `share_value_min`, `share_value_max` null).
- UI: `apps/web-ui/src/pages/CooperativePage.jsx` (da f3671735 ogni scheda ha la `key` di scheda e campagna: un'altra campagna riparte senza righe, errori, rifiuti o risposte tardive della precedente), `features/cooperative/MembersTab.jsx` (solo `withholding_eligible` con `updateMember`), `SharesTab.jsx` (da 4c8d4c74, #165, il 409 `confirmation_required` di `ShareModal` passa da `useConfirmation` di `src/ui`, R31: gli avvisi in `ConfirmationNotice` con il focus, il pulsante `armed` dopo `CONFIRM_ARM_MS` 600 ms, `guardSubmit` sul modulo), `ContributionsTab.jsx` (impegni: `saveCommitment`; da 7cc2198 `updateCommitment` con i soli campi cambiati, `cooperative-commitment-edit-<numero>`; da f3671735 `Commitments` azzera l'errore di lettura quando la lettura riesce), `CooperativePolicyPanel.jsx`.
- Da f64fee8f (#102) una lettura dei soci attivi di un impegno che non riesce si vede («Impossibile caricare i soci attivi.»), e al cambio di campagna si rimontano solo le schede della campagna.
- Anagrafica: `Customer.is_member` scritto da `admit_member`/`exit_member`, ma non in `read_only_fields` di `CustomerSerializer`: `pages/customers/CustomerForm.jsx` ha lo switch «Socio». Da c15f6fa `services/customers._refuse_membership_change` rifiuta in creazione e modifica un cambio di `is_member` con `cooperative_mode=on` (409 `member_book_managed`, `field: is_member`; lo stesso valore passa); da f03cf06 `CustomerForm.jsx` legge `loadOverview` (in linea, `customers.manage`) e blocca lo switch con `customers.form.is_member_book`; da 2f120f3 l'outbox tratta `member_book_managed` come rifiuto, non come conflitto; da 53da6218 senza rete lo switch è bloccato (`disabled={memberBook || !online}`, `customers.form.is_member_offline`), anche con la cooperativa spenta.
- Import: da 459a6611 `services/ingestion/ingestion/legacy_customers.create_customer` rimanda il cliente senza `is_member` dopo un 409 `member_book_managed` e aggiunge l'avviso `MEMBER_BOOK_WARNING` (stage `member_book`); il backend tiene la regola (test in `test_customers_registry.py`). Scelta provvisoria 33 dei seguiti del backend.
- Prezzo: da dd708f7 `services/weighings._priced_as` (con la cooperativa accesa `is_member` = `member_of(...).active_on(day)` del giorno della pesata) e `_follow_the_list` (prezzo `auto` ricalcolato all'assegnazione del cliente e alla validazione; `price_source=manual` mai).
- Test: `apps/backend/oilmill/tests/test_cooperative.py` (C-01, C-08), `test_cooperative.py`, `test_cooperative.py`; E2E `tests/e2e/cooperative.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §2.2 punti 2-3, C-08; `revisione-dominio-ondata-h.md` (WH-C, «nessuna riammissione del socio uscito», B-6). Scelta provvisoria 24. Artt. 2421, 2525, 2528, 2532-2533 c.c. non riletti.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R9 | Il parere vuole che `Customer.is_member` lo scriva solo il servizio; il serializer lo lascia scrivere e la scheda cliente ha lo switch «Socio». Libro soci e prezzo da socio possono divergere: un cliente «Socio» senza libro ha il prezzo da socio ma i suoi conferimenti sono rifiutati (`not_a_member`). **Risolta in c15f6fa il 29/12/2026** (la pagina in f03cf06 e 2f120f3): con la cooperativa accesa il cambio è rifiutato e lo switch è bloccato (R28); il prezzo da socio delle pesate segue il libro (dd708f7, R29). Da confermare con D4. | Con la cooperativa accesa rendere `is_member` di sola lettura; da decidere con D4. |
| X2 | R9 | All'ammissione con data passata il flag si accende solo ora: le pesate tra la data di ammissione e oggi restano a prezzo da non socio. **In parte risolta in dd708f7 il 29/12/2026**: con la cooperativa accesa le pesate di quei giorni non ancora validate prendono il prezzo da socio all'assegnazione del cliente o alla validazione (R29); quelle già validate restano a prezzo da non socio. | Da valutare con [UC-PAG-01](../pagamenti/UC-PAG-01-listino.md). |
| X3 | R26 | Il servizio permette di modificare un impegno e categoria, delibere e note del socio (`PATCH`), ma la pagina non lo offre. **In parte risolta in 7cc2198 il 29/12/2026**: l'impegno si cambia con «Modifica» (R26); categoria, delibere e note del socio no (`MembersTab.jsx:205` invia solo `withholding_eligible`). | Aggiungere le modifiche alla pagina. |
| X4 | Impostazioni | `GET /admin-policy/cooperative/` è STAFF, ma la pagina «Regole amministrative» è solo ADMINS: l'ufficio non vede le regole della cooperativa. | Come [UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md) X5. |

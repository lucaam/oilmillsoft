---
id: UC-CON-04
titolo: Stampare la ricevuta di conferimento
area: Conferimento e pesate
attori: [Pesatore, Mulettista, Ufficio]
revisori: [Ufficio, Pesatore]
stato: da revisionare
versione: 11
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CON-04 · Stampare la ricevuta di conferimento

## In breve
Per ogni pesata si stampa una ricevuta di conferimento, su carta termica o A4. Non è un documento fiscale. È numerata per campagna e porta un QR, che apre la scheda pubblica della pesata, e un PIN di 6 cifre, che apre il portale del cliente. Si stampano due copie diverse: quella per il cliente, con il PIN, e quella per il frantoio, con la firma del conferente. La TV della coda non mostra il QR della ricevuta: ha un QR suo, della partita.

## Chi lo fa e quando
- **Mulettista, pesatore, ufficio** (anche amministratori): subito dopo la pesata, oppure quando il cliente chiede una ristampa.
- Il **cliente** usa il QR e il PIN dal telefono, durante la lavorazione e fino al ritiro.

## Prima di iniziare
- La pesata ha un cliente ([UC-CON-02](UC-CON-02-validare-correggere-pesata.md)); non serve che sia validata.
- Il gestionale è raggiungibile: la ricevuta si stampa solo con la rete.
- Stampante termica (80 o 58 mm) o normale collegata al computer o al tablet.

## Come si svolge
1. Dopo una pesata scritta a mano compare «Pesata registrata: vuoi la ricevuta?» con «Stampa ricevuta»; per le altre pesate si usa l'azione «Ricevuta» dalla riga o dalla scheda della pesata («Apri la pesata»).
2. Nella finestra «Ricevuta di conferimento» si sceglie il «Formato» e la «Copia».
3. Si preme «Stampa ricevuta» (o «Ristampa»): la ricevuta si apre pronta da stampare.
4. Per la copia cliente la finestra mostra il numero e il PIN, che è anche stampato.
5. Il cliente inquadra il QR: vede la scheda pubblica della pesata e, con il PIN, il portale della sua partita ([UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md)).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il cliente ha perso la ricevuta o il PIN | Si ristampa la copia cliente: stesso numero, PIN nuovo; il vecchio PIN non vale più. |
| V2 | Qualcuno ha bloccato il QR con tentativi sbagliati | Si ristampa la copia cliente, oppure si usa «Rigenera link pubblico» e poi si ristampa ([UC-CON-02](UC-CON-02-validare-correggere-pesata.md)). |
| V3 | Copia da archiviare | «Copia frantoio (senza PIN)», di solito in A4, firmata dal conferente. |
| V4 | Olive comprate dal frantoio (conto proprio) | Si stampa solo la copia frantoio; il numero c'è già dalla validazione. |
| V5 | Senza rete | L'azione «Ricevuta» è disattivata, con il motivo scritto accanto. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Stampano la ricevuta ufficio, amministratori e mulettista; tablet della molitura e sola lettura no. | Permesso |
| R2 | Serve un cliente: «Assegna un cliente alla pesata prima di stampare la ricevuta.» | Blocco |
| R3 | Si stampa anche una pesata «Da validare»: lo stato («Validata» o «Da validare») è scritto sulla ricevuta. | Automatico |
| R4 | Formati: «Termica 80 mm» (proposto all'inizio), «Termica 58 mm», «A4». Il formato scelto si ricorda su quel dispositivo. | Automatico |
| R5 | La lingua è quella preferita del cliente (italiano o inglese), altrimenti italiano. | Automatico |
| R6 | Il numero si assegna alla prima stampa, nella campagna del giorno della pesata (1/7-30/6): una pesata del 30 giugno stampata il 1° luglio resta nella campagna precedente. | Calcolo |
| R7 | Le ristampe tengono lo stesso numero; il sistema conta quante volte è stata stampata. | Calcolo |
| R8 | I numeri possono avere buchi: eliminando una pesata si elimina la sua ricevuta e il numero non si riusa. | Automatico |
| R9 | Per le olive comprate dal frantoio il numero si assegna già alla validazione (serve al registro SIAN); la prima stampa riporta quel numero. | Automatico |
| R10 | «Copia cliente (con PIN)»: ogni stampa crea un PIN nuovo di 6 cifre, mostrato a video e stampato; il PIN precedente smette di funzionare. | Automatico |
| R11 | «Copia frantoio (senza PIN)»: niente PIN, una riga «Firma del conferente»; il PIN del cliente non cambia. | Automatico |
| R12 | Per le olive del frantoio (conto proprio) la copia cliente non si stampa: il portale è solo dei clienti conto terzi. | Blocco |
| R13 | La ricevuta riporta: logo e nome del frantoio, numero e campagna, data e ora, numero e nome completo del cliente, lordo, numero dei cassoni (scritto «Cassoni», come nella pagina delle pesate), tara, netto, fonte, stato, ID alibi della bilancia (se c'è), numero della partita (se è in coda), provenienza senza particelle, QR, PIN, «Documento non fiscale». | Registro · cambiata il 29/12/2026 |
| R14 | Ogni stampa riporta i dati di quel momento: una ristampa dopo una correzione mostra i valori nuovi. | Automatico |
| R15 | Con «Apri la ricevuta dopo ogni pesata manuale» (spento all'inizio, per dispositivo) la finestra si apre da sola dopo ogni pesata scritta a mano. | Automatico · configurabile |
| R16 | Il QR apre la «Scheda pubblica della pesata», visibile a chiunque: data e ora, netto, tara, stato, numero in coda, orari previsti («Inizio stimato», «Fine prevista»), numero del cliente e nome mascherato (per esempio «M*** R***»). Non mostra il numero interno della pesata né la fonte (bilancia, muletto, a mano). Con la partita in molitura, al posto di «Inizio stimato» c'è «In molitura» con l'ora di inizio («dalle 9:40»); una «Fine prevista» già passata si legge «A momenti». | Automatico · cambiata il 30/12/2026 |
| R17 | La TV della coda non mostra il QR della ricevuta: per ogni partita del conto terzi mostra un QR della partita, che apre una pagina con numero della partita, stato, kg di olive, codice cliente, nome mascherato e orari previsti, senza PIN e senza area cliente. Chi legge il QR della TV non può consumare i tentativi del PIN di nessuna ricevuta. | Automatico · cambiata il 29/12/2026 |
| R18 | Con «Mostra il nome del cliente» e la data di nascita completa la scheda mostra il nome completo; serve che la data di nascita sia in anagrafica. | Automatico |
| R19 | Ogni 5 tentativi sbagliati, di PIN o di data di nascita contati insieme, il QR si blocca per 1 ora: «Troppi tentativi: riprova più tardi.» | Blocco |
| R20 | Dopo 15 tentativi sbagliati in tutto non si sblocca più da solo: «Accesso al portale bloccato per questa ricevuta: rivolgiti all'ufficio.» (con la data di nascita: «Sblocco non più disponibile per questa ricevuta: rivolgiti all'ufficio.»). | Blocco · cambiata il 01/01/2027 |
| R21 | Un tentativo giusto non azzera quelli sbagliati: li azzerano solo una nuova copia cliente o «Rigenera link pubblico». | Automatico |
| R22 | A ogni blocco l'ufficio riceve una notifica e il blocco resta nel registro. | Automatico |
| R23 | Dallo stesso indirizzo di rete (lo stesso telefono, o tutti i telefoni della stessa rete Wi-Fi) si fanno al massimo 10 tentativi al minuto, su qualsiasi ricevuta, contando insieme PIN e data di nascita, anche quelli fatti con un QR sbagliato o scaduto. | Blocco · cambiata il 30/12/2026 |
| R24 | Il QR vale finché la partita non è ritirata e poi per 30 giorni; il QR di una pesata mai entrata in coda vale 60 giorni. Dopo: «Link scaduto o revocato.» | Automatico |
| R25 | Stampando la ricevuta di un QR scaduto o revocato il sistema crea da solo un QR nuovo. Il QR nuovo cancella anche il PIN: se si stampa la copia frantoio, il cliente ha bisogno di una nuova copia cliente. | Automatico |
| R26 | Il PIN non resta scritto da nessuna parte nel gestionale: se il cliente lo perde, si ristampa la copia cliente. | Registro |
| R27 | Ogni stampa resta nel registro con numero, campagna, copia, formato e numero di stampe; mai il PIN. | Registro |
| R28 | Se si cambia il cliente della pesata dopo la stampa, il QR e il PIN già stampati smettono di funzionare: per il nuovo cliente si stampa una nuova copia cliente (vedi [UC-COM-01](../comunicazione/UC-COM-01-portale-cliente.md) R33). | Automatico · cambiata il 29/12/2026 |
| R29 | Dopo «Cambia cliente» su una pesata con la ricevuta già stampata, la pagina avvisa «Cliente cambiato: il QR della ricevuta già stampata non funziona più.» con il pulsante «Ristampa la copia per il cliente». L'avviso resta finché non lo si chiude. | Avviso · cambiata il 29/12/2026 |

## Esempio
Campagna 2026/27. La prima ricevuta stampata è la n. 1. Il 12/11 il mulettista stampa la copia cliente della pesata del cliente n. 123: ricevuta n. 57, PIN 482910. Il cliente la perde; il 13/11 l'ufficio ristampa la copia cliente: ancora n. 57, PIN nuovo 105733, il vecchio non entra più. La pesata n. 58 viene eliminata prima della stampa: la ricevuta successiva prende il 59 e il 58 resta un buco.

## Che cosa resta registrato
- Sulla pesata: numero della ricevuta, quante volte è stata stampata e quando, quando è stato creato l'ultimo PIN.
- Nel «Registro attività»: ogni stampa, ogni QR rigenerato, ogni sblocco del nome con la data di nascita, ogni accesso al portale e ogni blocco per tentativi sbagliati.
- Le stampe restano sempre. QR rigenerati, sblocchi, accessi e blocchi si cancellano da soli dopo «Conservazione degli eventi tecnici» (Impostazioni › Coda, archivio e storico; 400 giorni all'inizio; con 0 non si cancellano mai).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Apri la ricevuta dopo ogni pesata manuale» (finestra «Ricevuta di conferimento», per dispositivo) | spento | Apertura automatica (R15) |
| «Formato» (finestra «Ricevuta di conferimento», per dispositivo) | «Termica 80 mm» | Formato proposto (R4) |

## Casi d'uso collegati
- [UC-CON-01 · Registrare la pesata](UC-CON-01-registrare-pesata.md): la ricevuta segue la pesata.
- [UC-CON-02 · Validare](UC-CON-02-validare-correggere-pesata.md): «Rigenera link pubblico» e l'eliminazione.
- [UC-COM-01 · Portale del cliente](../comunicazione/UC-COM-01-portale-cliente.md): che cosa apre il PIN.
- [UC-MOL-03 · Coda ai clienti](../molitura/UC-MOL-03-coda-pubblica.md): la TV mostra un QR della partita, diverso da quello della ricevuta.
- [UC-MOL-06 · Campagna e numerazione](../molitura/UC-MOL-06-campagna-numerazione.md): la numerazione per campagna.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Serve ancora lo sblocco del nome con la data di nascita, ora che c'è il PIN? | Titolare | Mostra il nome completo a chi conosce la data di nascita (R18) e consuma gli stessi tentativi del PIN (R19). |
| D2 | Il programma ora fa così: la TV mostra un QR della partita, diverso da quello della ricevuta, che apre una pagina senza PIN e senza area cliente (R17); chi è davanti alla TV non può più bloccare il PIN di un cliente. Va bene? Volete che quella pagina inviti a usare il QR della ricevuta per l'area cliente? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 43 del piano di ripresa): il titolare può cambiarla. Prima il QR della TV era quello della ricevuta della prima pesata (R17, R19). |
| D3 | Il programma ora scrive «Cassoni» sia sulla ricevuta sia nelle pagine delle pesate (R13). È la parola che usate? Usate contenitori diversi? | Pesatore, Ufficio | Prima la ricevuta diceva «Cassette» e la pagina «cassoni». |
| D4 | Stampate la ricevuta prima della validazione? | Ufficio, Pesatore | È permesso e la ricevuta lo dice (R3), ma i pesi possono ancora cambiare. |
| D5 | Quale formato usate di solito, e su quale stampante? | Pesatore, Ufficio | R4. |
| D6 | 30 giorni dopo il ritiro e 60 giorni per una pesata mai in coda sono durate giuste per il QR? | Titolare | R24. |
| D7 | Il programma ora fa così: dopo un cambio di cliente su una pesata con la ricevuta già stampata, la pagina avvisa che il QR stampato non funziona più e propone «Ristampa la copia per il cliente» (R29). Va bene? | Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 43 del piano di ripresa): il titolare può cambiarla. Prima il QR e il PIN stampati smettevano di funzionare senza che nessuno lo sapesse (R28). |
| D8 | Il programma ora fa così: con la partita in molitura la scheda del QR della ricevuta dice da che ora è in molitura e la fine prevista, «A momenti» se l'ora è già passata (R16). Va bene? | Titolare, Ufficio | Prima mostrava come «Inizio stimato» un orario già passato. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/receipts.py` (`print_receipt`, `render_pdf`, `campaign_of`, `receipt_key = "receipt:<campagna>"`, `TEXT` con `boxes = "Cassoni"`, in inglese «Crates», `LAYOUT`, `_rows`, `_provenance_rows`); PIN `services/pins.py` (`issue_pin`, `check_pin`, `PIN_LENGTH=6`, `PORTAL_KEY_MAX_AGE=30 min`); numero del conto proprio `services/purchases.ensure_receipt`. Da f3b9d26b `ReceiptError` è un `DomainError` con `(status, code, detail)`. Logo: da f3b9d26b `pdf.logo_data` non decodifica un logo salvato oltre 4096 pixel per lato (`images.check_size`, `MAX_SIDE`): la ricevuta esce senza logo e nel log resta un avviso; da 9a74fd41 un logo così è rifiutato al caricamento (400 `image_too_large`).
- Vista: `views/receipts.py` (`POST/GET weighings/{id}/receipt/`, INTAKE; header `X-Receipt-Number`, `X-Receipt-Pin`, `Cache-Control: no-store`; codici `customer_required` 400, da 6e8c1216, prima 409; `invalid_format`, `invalid_copy`, `invalid_lang` 400; `own_partita_not_supported` 409).
- Modelli: `DeliveryReceipt`, `PublicLink` (`VALID_AFTER_PICKUP_DAYS=30`, `VALID_WITHOUT_TICKET_DAYS=60`, `is_valid` usa `ticket.updated_at`, `reissue`) in `models.py`.
- Pagina pubblica e sblocco: `views/profile_public.py` (`public_link_detail`, `public_link_unlock`, `UNLOCK_MAX_FAILURES=5`, `UNLOCK_LOCKOUT=1 h`, `UNLOCK_MAX_TOTAL_FAILURES=15`; da 6e8c1216 ogni rifiuto ha un `code`: `not_found` 404, `link_gone` 410, `invalid_date` 400, `too_many_attempts` 429, con `disabled: true` dopo 15 tentativi, `unlock_unavailable` 404 senza data di nascita in anagrafica, `birth_date_mismatch` 403; da 3c85007b i loro testi finiscono con il punto, «Dati cliente non disponibili.» e «Data di nascita non corrisponde.», che `pages/PublicUnlockPage.jsx` mostra come sono); PIN del portale `services/portal.unlock`, `record_lockout` (evento staff `portal.locked`); throttle `public_unlock` 10/min per IP del client (`PublicUnlockRateThrottle(ClientIPRateThrottle)` in `oilmill/throttling.py:47`, anche per il PIN in `views/portal.PortalPinView`; `config/settings.py:351`); da a9fa1778 `PortalView` conta il throttle prima del permesso (`ThrottleFirstMixin`), quindi anche un PIN mandato con un token sconosciuto o scaduto conta nei 10 tentativi. `print_receipt` riemette il link scaduto (`services/receipts.py:99-101`) e `reissue` azzera il PIN (`models.py:2233-2244`).
- QR della TV (R17): `services/portal.display_tokens` (id della partita firmato con `signing.Signer`, salt `oilmill.partita-display`, mai salvato); da 58f88328 il token lo controlla la permission `DisplayTokenRequired` (`permissions.py`, con `portal.display_ticket`: 404 per un token non firmato qui, 410 `link_gone` fuori da `DISPLAY_STATUSES`) e `display_data(ticket)` costruisce la pagina; viste `views/portal.PortalDisplayView`, `PortalDisplayQrView` (`GET /api/v1/public/partite/<token>/`, `.../qr/`); `views/profile_public.public_queue` dà `public_weighing_url = /public/partita?t=<token>`; pagina `pages/PublicPartitaPage.jsx` (aefa2b68). PIN, portale e sblocco accettano solo il token della ricevuta. Da 629e8b80 i log di accesso di nginx e daphne non scrivono i token dei link pubblici (`docs/go-live.md` §5).
- Cambio di cliente (R28): `services/pins.customer_changed` → `PublicLink.reissue`, audit `public_link.reissued` con `cause: customer_changed`; il risultato va in `weighing.public_link_reissued` (`services/weighings.edit` e `assign_customer`) e nella risposta di `assign-customer` e del PATCH (`views/weighings.py:117` e `:153`, dal merge di OPS-A e7fa7726; test `test_pins.py:208`); da a0d4ae93 anche la risposta ripetuta con `Idempotency-Key` lo conserva (`idempotency.WEIGHING_KEYS`). E2E dell'invito alla ristampa in `tests/e2e/receipts.spec.js` (d760aead). Invito alla ristampa (R29): `useReceiptActions.onCustomerChanged` (`receipts.reprint_title`, `receipts.reprint_customer`; 4b84d106, notifica con `autoClose: false`), chiamato da `WeighingsPage.onAssigned` se `weighingModel.linkReissued` (f3e0212d) vede un `receipt_number` prima e `public_link_reissued: true` nella risposta.
- Conservazione (ce8cc93b): `public_link.reissued`, `public.unlock`, `public.portal_locked`, `public.portal_unlocked` sono tra i `TECHNICAL_EVENT_TYPES` di `oilmill/audit_retention.py` (`audit_history_days`, default 400); `receipt.printed` è regolatorio, mai cancellato.
- UI: `apps/web-ui/src/features/receipts/useReceiptActions.jsx`, `receiptPrefs.js` (`DEFAULT_RECEIPT_PREFS = {format: 't80', autoOpen: false}`, `receiptLang`), `pages/PublicWeighingPage.jsx` (in molitura `public_queue.status_milling` con `public_queue.milling_since` al posto di `estimated_start`, e `public_queue.ending_soon` per una fine passata, 66ef71a1; senza il riquadro «Pesata #id» da 4827d380 e senza la «Fonte» da 25eeb220, con le chiavi `public_weighing.weighing` e `public_weighing.source` tolte; le `public_weighing.source_*` restano per le pagine delle pesate), `pages/PublicUnlockPage.jsx`; capability `receipt.print` (INTAKE).
- Test: `apps/backend/oilmill/tests/test_receipts.py`, `test_pins.py`, `test_public_links.py`, `test_portal.py`; E2E `tests/e2e/receipts.spec.js` (RIC-1..3), `public-unlock.spec.js`, `portal.spec.js`.
- Specifica: `docs/specs/fase-2-funzioni-competitor.md` §4 F4 e §7 D4.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16 | `PublicWeighingPage.jsx` mostra «Pesata #{weighing.id}» e la «Fonte», ma `public_link_detail` non manda più né `id` né `source` (di proposito: `test_public_links` verifica che `weighing_id` manchi). La scheda pubblica mostra sempre «Pesata #» senza numero e «Fonte -». **Risolta in 4827d380 e 25eeb220 il 30/12/2026**: la scheda non ha più i riquadri «Pesata» e «Fonte»; il numero della partita resta in «Numero in coda» (R16). Il test `PublicWeighingPage.test.jsx` usa ora il payload pubblico, senza `id` né `source`. | Mostrare il numero della ricevuta (o della partita) al posto dell'id, e togliere la fonte o mandarla come etichetta. |
| X2 | R18 | La specifica F4 dice che il PIN «sostituisce la data di nascita»; il §7 D4 lascia aperta la decisione e il codice tiene entrambi. Lo sblocco restituisce il nome completo su un endpoint anonimo, eccezione all'invariante di `CLAUDE.md` sui dati personali. | Decidere con D1; se resta, documentarlo come eccezione. |
| X3 | R17, R19 | Ricevuta e TV usano lo stesso token (`PublicLink`): chi legge il QR in TV può consumare i tentativi del PIN del cliente (F4 §7 D4 propone un token separato). **Risolta in 908b05c il 29/12/2026.** Scarto dalla Proposta: il token distinto è quello della TV, uno per **partita**, firmato e non salvato (`portal.display_tokens`); apre la pagina `/public/partita` (aefa2b68), senza PIN né sblocco; la ricevuta tiene il suo. Da confermare con D2. | Un token della ricevuta distinto da quello della TV; D2. |
| X4 | R13 | Terminologia mista: ricevuta «Cassette» (`receipts.TEXT`), `weighings_lifecycle.box_decrement`/`box_increment` («Una cassetta in meno/più»), `weighings_lifecycle.settings_unavailable` («Tara per cassetta…»), contro «Numero di cassoni», «Tara per cassone», «Peso massimo per un cassone». **Risolta in 4b00229 (PDF) e 2085d5cb (etichette) il 29/12/2026**: ovunque «cassone»; il PDF in inglese dice «Crates». Da confermare con D3. | Un solo termine in tutte le etichette e nel PDF; D3. |
| X5 | R13 | `receipts.TEXT["sources"]` (`services/receipts.py:167`, usato a riga 283) traduce solo `scale_device`, `forklift.log` e `manual`: una pesata importata stampa il codice interno come fonte (`excel.lavoro`, `csv.pesate`, `accdb.tb1`). Il registro di riserva del muletto usa già `forklift.log` (`services/ingestion/ingestion/sources/forklift.py:145`). | Tradurre per prefisso come `sourceKey` della UI (bilancia, muletto, manuale, importazione). |
| X6 | R24 | `PublicLink.is_valid` conta i 30 giorni da `ticket.updated_at`, non dal ritiro (`auto_now`): ogni salvataggio successivo della partita ritirata sposta in avanti la scadenza. | Contare dal momento del ritiro. |
| X7 | R29 | Problema nuovo del rilascio: 4b84d106 e f3e0212d preparano l'invito alla ristampa dopo un cambio di cliente, ma lo mostrano solo se la risposta di `assign-customer` contiene `public_link_reissued: true` (`apps/web-ui/src/pages/weighings/weighingModel.js:95`, `pages/WeighingsPage.jsx:442`). Nessuna vista manda quel campo (`views/weighings.WeighingViewSet.assign_customer` risponde con `_output(weighing)`): `pins.customer_changed` rigenera il link (22cca4af) ma la pagina non lo sa, e l'invito non compare mai. **Risolta in e7fa7726 il 29/12/2026** (merge di OPS-A in integ/batch3): `assign-customer` e il PATCH mandano `public_link_reissued`, con un test di contratto; da confermare con D7. | Mandare `public_link_reissued` nella risposta di `assign-customer` (e del PATCH del cliente) quando `customer_changed` rigenera il link, con un test di contratto; D7. |
| X8 | R16 | Problema nuovo del rilascio: da 5ae6bcc anche le partite in molitura hanno una previsione, con `estimated_start_at` = inizio reale. `PublicWeighingPage.jsx:73` la mostra come «Inizio stimato» (`public_queue.estimated_start`) anche a molitura iniziata, con un orario già passato; la pagina del QR della TV in molitura mostra solo la fine (1afa8aeb), questa no. **Risolta in 66ef71a1 il 29/12/2026.** Scarto dalla Proposta: in molitura la scheda non mostra solo la «Fine prevista», ma anche «In molitura» con l'ora reale di inizio («dalle 9:40»), e una fine già passata diventa «A momenti» (R16). Da confermare con D8. | Come `PublicPartitaPage`: in molitura solo «Fine prevista». |

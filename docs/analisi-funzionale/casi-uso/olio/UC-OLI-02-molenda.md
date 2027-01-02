---
id: UC-OLI-02
titolo: Pagare la molitura in olio (molenda)
area: Olio (ritiro, molenda, botti, autoconsumo)
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 5
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-OLI-02 · Pagare la molitura in olio (molenda)

## In breve
Il cliente può pagare la molitura lasciando al frantoio una parte dell'olio: la **molenda**. Il modo di calcolarla sta nel listino: una percentuale dell'olio, i kg di olio per quintale di olive, oppure l'importo da pagare convertito in olio a un valore al kg. La molenda si sceglie alla consegna ([UC-OLI-01](UC-OLI-01-consegnare-olio.md)): passa dal cliente al frantoio, va in una botte del frantoio e riduce quello che il cliente paga in denaro.

## Chi lo fa e quando
- **Titolare e Amministrazione**: impostano la molenda nel listino («Listino» › «Molenda»), prima della campagna.
- **Ufficio** (anche Amministrazione e Titolare): sceglie «In olio (molenda)» alla consegna della partita.

## Prima di iniziare
- Il listino in vigore nel giorno della prima pesata della partita ha un modo di molenda con un valore maggiore di zero.
- L'olio prodotto della molitura è registrato.
- Esiste una botte del frantoio, non ritirata, in cui mettere l'olio della molenda.
- Il profilo del cliente nella campagna (fascicolo aziendale) è aggiornato (vedi [UC-OLI-04](UC-OLI-04-autoconsumo-fascicolo.md)).

## Come si svolge
1. Nel listino, l'amministrazione sceglie in «Molenda» uno dei modi: «Percentuale dell'olio», «Kg di olio per quintale di olive», «Importo convertito a un valore dell'olio» (oppure «Non impostata»), scrive il valore e preme «Salva molenda».
2. Alla consegna, l'ufficio sceglie «In olio (molenda)».
3. Il sistema propone le «Righe pagate in olio» e calcola i kg di «Molenda».
4. Con l'«Importo convertito a un valore dell'olio» l'ufficio può togliere o aggiungere righe; con gli altri modi le righe sono quelle della molitura e le caselle sono bloccate (R7). In tutti i modi può usare «Modifica i kg della molenda» con un motivo.
5. Sceglie la «Botte del frantoio per la molenda» (per l'olio in deposito è proposta «La stessa botte»).
6. Conferma gli avvisi e registra la consegna ([UC-OLI-01](UC-OLI-01-consegnare-olio.md) R42).

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Olio in deposito | La molenda esce dalla giacenza del cliente nella sua botte e entra in quella del frantoio (anche la stessa botte). |
| V2 | Restituzione immediata | Si registra solo il carico della molenda nella botte del frantoio. |
| V3 | Produttore agricolo in regime di esonero | Compare la nota sull'autofattura dell'olio ceduto (vedi [UC-FIS-01](../fatture/UC-FIS-01-fattura-elettronica.md)). |
| V4 | Cliente senza fascicolo aziendale | Serve un motivo, oppure la molenda è rifiutata o solo segnalata, secondo le regole (R17). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Si paga in olio solo se l'olio della molitura è registrato: «Il pagamento in olio richiede l'olio prodotto.» | Blocco |
| R2 | Si paga in olio solo se il listino della partita ha la molenda con un valore maggiore di zero: «Il listino della partita non prevede la molenda.» Il listino della partita è quello in vigore nel giorno della prima pesata. | Blocco |
| R3 | «Percentuale dell'olio»: molenda = olio prodotto × percentuale ÷ 100, arrotondata al centesimo di kg. | Calcolo |
| R4 | «Kg di olio per quintale di olive»: molenda = kg di olive della partita × kg per quintale ÷ 100. | Calcolo |
| R5 | «Importo convertito a un valore dell'olio»: molenda = importo delle righe pagate in olio ÷ «Valore dell'olio» (€/kg). | Calcolo |
| R6 | Con percentuale e kg per quintale il sistema propone come pagate in olio la molitura e l'integrazione al minimo; con l'importo convertito, tutte le righe. | Automatico |
| R7 | Con percentuale e kg per quintale le righe pagate in olio sono sempre la molitura e l'integrazione al minimo: le caselle delle «Righe pagate in olio» non si possono cambiare e la finestra dice «Con la molenda a percentuale o a quintale l'olio paga le righe della molitura.» Gli altri servizi si pagano in denaro. Se la consegna arriva comunque con altre righe (per esempio perché il listino è cambiato intanto) è rifiutata: «Con la molenda a percentuale o a quintale l'olio paga solo le righe della molitura: chiudi e riapri la consegna.» | Blocco · cambiata il 29/12/2026 |
| R8 | «Da pagare in denaro» = totale degli addebiti − importo delle righe pagate in olio. | Calcolo |
| R9 | Se la molenda calcolata supera l'olio prodotto, la consegna è rifiutata finché l'ufficio non indica la molenda trattenuta: «La molenda calcolata supera l'olio prodotto: indica la molenda trattenuta con il motivo.» | Blocco |
| R10 | «Modifica i kg della molenda»: un valore da 0 all'olio prodotto, con «Motivo della modifica» obbligatorio (al massimo 200 caratteri, nessun minimo). | Conferma |
| R11 | Restano registrati sia la molenda calcolata sia quella applicata. Se il valore scritto è uguale al calcolato, il motivo non si conserva. | Registro |
| R12 | Senza una botte del frantoio la consegna con molenda è rifiutata: «Le regole richiedono una botte del frantoio per la molenda.» Con l'impostazione spenta resta l'avviso da confermare «Molenda senza botte». | Blocco · configurabile · decisa dall'integratore il 30/12/2026 |
| R13 | La botte della molenda non può essere ritirata (fuori uso). | Blocco |
| R14 | Botte della molenda con olio di altri clienti: avviso. Con «Botti con più proprietari» su «Blocca» è rifiutata, a meno che il frantoio abbia già olio in quella botte. | Avviso · configurabile |
| R15 | Botte della molenda con olio di provenienza diversa (biologico, DOP/IGP): conferma, oppure solo avviso secondo le regole. | Conferma · configurabile |
| R16 | La capienza della botte della molenda è controllata come per ogni carico (vedi [UC-OLI-03](UC-OLI-03-botti-giacenze.md)). | Blocco |
| R17 | Cliente il cui gruppo CUAA non ha un fascicolo valido nella campagna della molitura, qualunque sia la quantità: con «Chiedi un motivo» (iniziale) serve un motivo tra «Fascicolo in costituzione presso il CAA» (con la data della richiesta), «Fascicolo verificato sul SIAN», «Altro motivo» (da 10 a 200 caratteri); con «Blocca» la molenda è rifiutata; con «Avvisa e lascia partire» basta confermare. | Conferma · configurabile |
| R18 | Cliente produttore agricolo esonerato: nota «l'olio ceduto come molenda richiede l'autofattura». Non chiede conferma. | Avviso |
| R19 | Sempre, con la molenda: nota «L'olio ceduto in pagamento va documentato.» | Avviso |
| R20 | All'avvio della molitura di una partita il cui listino ha la molenda, per un cliente senza fascicolo: avviso «Molenda senza fascicolo» (vedi [UC-MOL-02](../molitura/UC-MOL-02-gestire-coda.md)). | Avviso |
| R21 | Le righe pagate in olio restano segnate negli addebiti chiusi; il credito del cliente è solo la parte in denaro. | Automatico |
| R22 | Un incasso «in olio» dalla pagina dei crediti è rifiutato: «Il pagamento in olio si registra con la molenda alla consegna.» | Blocco |
| R23 | Movimenti: con l'olio in deposito, scarico della molenda dalla giacenza del cliente (T6 nel SIAN); poi carico nella botte del frantoio, proprietario il frantoio (C4). | Automatico |
| R24 | Una molenda senza botte prepara comunque il C4 nel registro SIAN, ma con «botte da indicare»: il controllo del registro lo blocca finché non si indica la botte. | Automatico |
| R25 | Il modo e il valore della molenda si possono cambiare anche su un listino già usato da addebiti chiusi. La consegna usa i valori in vigore quando si registra, e li conserva. | Calcolo |
| R26 | Valori ammessi nel listino: percentuale da 0 a 100; kg per quintale da 0 a 60; valore dell'olio da 0 in su. | Blocco |
| R27 | La molenda nel listino la cambiano solo il Titolare e l'Amministrazione; l'ufficio la legge. | Permesso |
| R28 | Annullando la consegna, la molenda torna al cliente; se il frantoio ha già usato quell'olio, l'annullamento è rifiutato (vedi [UC-OLI-01](UC-OLI-01-consegnare-olio.md) R19). | Blocco |

## Esempio
| Modo | Dati | Molenda | In denaro |
|---|---|---|---|
| Percentuale 10 % | olio 37,79 kg; molitura 55,00 €, lavaggio 8,00 € | 37,79 × 10 % = 3,78 kg | 8,00 € (il lavaggio) |
| Kg per quintale 1,5 | olive 412 kg | 412 × 1,5 ÷ 100 = 6,18 kg | 8,00 € |
| Importo convertito, 9,00 €/kg | tutte le righe proposte: 63,00 € | 63,00 ÷ 9,00 = 7,00 kg | 0,00 € |
| Importo convertito, 9,00 €/kg, solo la molitura | righe pagate in olio 55,00 € | 55,00 ÷ 9,00 = 6,11 kg | 8,00 € |
| Percentuale 10 %, l'ufficio vuole togliere la riga di molitura | olio 37,79 kg | la casella è bloccata (R7) | — |

## Che cosa resta registrato
- Nella consegna: modo e valore della molenda, kg calcolati e applicati, motivo della modifica, importo pagato in olio e in denaro.
- I movimenti di botte della molenda, collegati alla consegna e alla partita.
- Nel «Registro attività»: la consegna con gli avvisi confermati; per un cliente senza fascicolo la «Deroga sul fascicolo confermata con motivo», con la notifica all'ufficio.
- Le bozze SIAN T6 e C4.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Molenda» del listino (Listino) | «Non impostata» | Modo e valore (R2-R6) |
| «La molenda va sempre in una botte del frantoio» (Regole amministrative › Giacenze) | Sì | R12 |
| «Botti con più proprietari» (Regole amministrative › Giacenze) | «Avvisa» | R14 |
| «Botti con olio di provenienza diversa (BIO, DOP/IGP)» (Regole amministrative › Giacenze) | «Chiedi conferma» | R15 |
| «Oltre la soglia, all'avvio della molitura» (Regole amministrative › Conformità) | «Chiedi un motivo, che resta nel Registro attività» | Vale anche per la molenda (R17) |
| «Prezzi del listino» (Regole amministrative › Crediti e incassi) | «IVA inclusa» | Gli importi da convertire (R5) |

## Casi d'uso collegati
- [UC-OLI-01 · Consegnare l'olio al cliente](UC-OLI-01-consegnare-olio.md): dove si sceglie la molenda.
- [UC-PAG-01 · Gestire il listino](../pagamenti/UC-PAG-01-listino.md): dove si imposta.
- [UC-OLI-04 · Controllare l'autoconsumo e il fascicolo](UC-OLI-04-autoconsumo-fascicolo.md): il fascicolo del cliente.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): l'autofattura della molenda.
- [UC-SIA-01 · Preparare le registrazioni SIAN](../sian/UC-SIA-01-bozze-dagli-eventi.md): T6 e C4.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Quale modo di molenda usate (percentuale, kg per quintale, a valore) e con quali valori? | Titolare | Senza un modo nel listino non si paga in olio (R2). |
| D2 | La molenda va sempre in una botte del frantoio, o a volte il frantoio la porta via subito? | Titolare, Ufficio | Decisa dall'integratore il 30/12/2026 (scelta 3 del piano di ripresa): il titolare può cambiarla. Oggi senza botte la consegna è rifiutata (R12). |
| D3 | Il programma ora fa così: con la molenda a percentuale o a quintale l'olio paga sempre e solo la molitura e l'integrazione al minimo, e le righe non si cambiano (R7); i servizi (lavaggio, latte…) si pagano sempre in denaro. Va bene? | Titolare, Amministrazione | Decisa dall'integratore il 30/12/2026 (scelta 41 del piano di ripresa): il titolare può cambiarla. Prima togliendo la riga della molitura il cliente dava la stessa molenda e pagava la molitura anche in denaro, e aggiungendo un servizio quel servizio non lo pagava nessuno. |
| D4 | La molenda di un listino già usato deve potersi cambiare a metà campagna? | Titolare | Oggi si può (R25), mentre i prezzi dello stesso listino sono bloccati. |
| D5 | Una molenda di un cliente senza fascicolo, anche di pochi kg, deve chiedere un motivo? | Titolare, Amministrazione | Oggi lo chiede sempre, qualunque sia la quantità (R17). |
| D6 | Il motivo di una molenda modificata deve avere una lunghezza minima, come gli altri motivi (10 caratteri)? | Amministrazione | Oggi basta un carattere (R10). |

<!-- tecnico -->
## Riferimenti tecnici
- Calcolo: `services/molenda.plan` (`MOLENDA_PERCENT`, `MOLENDA_QUINTAL` su `ticket.olives_kg`, `MOLENDA_VALUE` su `covered_amount`; righe di default `MILLING_LINE_KINDS` = molitura e minimo; con percentuale e quintale un `covered` diverso da quelle righe è 400 `covered_not_selectable` con `covered_keys`, e l'anteprima dà `covered_selectable` vero solo a valore; `molenda_exceeds_oil`, `invalid_molenda`, `override_reason_required` con `MAX_OVERRIDE_REASON = 200` e nessun minimo; `molenda_tank_required`, `molenda_without_tank`, `tank_retired`, `tank_multiple_owners`, `tank_mixed_origin`).
- UI delle righe (27995abf): `DeliveryModal.jsx` `coverageFixed` (`covered_selectable` dell'anteprima diverso da `true`) disattiva le caselle e mostra `molenda.covered_fixed`; il 400 `covered_not_selectable` ha il testo `molenda.errors.covered_not_selectable`.
- Avvisi del fascicolo: `services/compliance.advisories_for_oil_transfer` (`SELF_INVOICE_REQUIRED`, `OIL_PAYMENT_DOCUMENT` info; `FASCICOLO_NO_SALE` secondo `self_use_policy`, 409 `fascicolo_no_sale` con `block`), `record_transfer_override` (audit `compliance.override`, `kind: molenda`), `_molenda_start_warnings` (`MOLENDA_WITHOUT_FASCICOLO`).
- Listino: `PriceList.molenda_mode`, `molenda_percent`, `oil_value_per_kg`, `molenda_kg_per_quintal` (`models.py`); validazione `PriceListSerializer` in `views/pricing.py` (`MAX_KG_PER_QUINTAL = 60`); il PATCH del listino blocca solo il cambio di `valid_from` di un listino in uso (`price_list_in_use`), non i campi della molenda; `PriceListPage.jsx` monta `MolendaPanel` con `writable={canWrite}` anche con `in_use`.
- IVA: con `price_list_vat_mode = excluded` gli `amount` delle righe sono netti (`pricing.apply_vat`), quindi `covered_amount / oil_value_per_kg` converte il netto, mentre `gross_of_plan` considera pagato in olio il lordo delle righe coperte.
- Incasso in olio: `services/credits` 409 `payment_method_disabled` (revisione B2).
- SIAN: `services/sian/sources.py` (`molenda_unload` → T6, `molenda_load` → C4, `settlement_spec` per la molenda senza botte; controllo `tank_code`).
- Test: `apps/backend/oilmill/tests/test_molenda.py`, `test_compliance.py`, `test_compliance_guards.py`; E2E `tests/e2e/molenda.spec.js`.
- Specifiche: `docs/specs/fase-2-funzioni-competitor.md` F6; `docs/specs/amministrazione-sian-pacchetti.md` §4.2-§4.3; revisione di dominio B1 e B7 in `docs/specs/amministrazione-revisione-ondata-e.md`. Molenda come permuta e IVA: domande al commercialista in `docs/piano-ripresa.md` §7.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R12 | La specifica §4.2 indica `molenda_tank_required` con `db_default=False`; il codice ha `True` (revisione di dominio B1, scelta provvisoria 3). | Aggiornare la specifica dopo D2. |
| X2 | R7 | In percentuale e a quintale `computed` non dipende da `covered`, ma `amount_settled_in_oil` sì: togliendo righe il cliente paga due volte la stessa voce. **Risolta in 4d7e263 il 29/12/2026.** Scarto dalla Proposta: oltre alla deselezione è bloccata **anche l'aggiunta** di righe che non sono di molitura (restavano non pagate né in olio né in denaro). Da confermare con D3. X6, rimasta aperta, è risolta in 27995abf. | Con questi modi bloccare la deselezione delle righe di molitura, o ricalcolare; da decidere con D3. |
| X3 | R25 | I parametri della molenda di un listino in uso restano modificabili (API e UI), mentre le voci sono congelate. | Congelare anche la molenda con `price_list_in_use`, secondo D4. |
| X4 | R5 | Con prezzi IVA esclusa la molenda a valore converte l'importo netto ma salda il lordo delle righe coperte: l'IVA di quelle righe non è pagata né in olio né in denaro. Oggi non succede (default «IVA inclusa»). | Convertire il lordo (`amount_gross`); da verificare con il commercialista. |
| X5 | R10 | Il motivo della molenda modificata non ha un minimo, gli altri motivi del deposito 10 caratteri. | Allineare a 10-200, secondo D6. |
| X6 | R7 | Trovata nell'aggiornamento del 29/12/2026. `DeliveryModal.jsx` non legge `covered_selectable` né conosce `covered_not_selectable`: con percentuale e quintale le caselle delle «Righe pagate in olio» restano attive (`DeliveryModal.jsx:279-293`; oggi `:326-340`), e solo dopo il clic l'anteprima fallisce con il testo del server e «Registra la consegna» si disattiva finché l'ufficio non rimette le righe. **Risolta in 27995abf il 29/12/2026** (R7). | Caselle in sola lettura quando `covered_selectable` è falso, e il testo di `covered_not_selectable` in `molenda.errors`. |

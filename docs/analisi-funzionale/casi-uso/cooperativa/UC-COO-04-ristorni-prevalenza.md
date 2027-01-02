---
id: UC-COO-04
titolo: Ristorni e prevalenza
area: Cooperativa
attori: [Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 8
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-COO-04 · Ristorni e prevalenza

## In breve
L'assemblea della cooperativa può deliberare un **ristorno**: una somma restituita ai soci in proporzione a quanto hanno scambiato con la cooperativa (valore o kg dei conferimenti, oppure servizi di molitura comprati). Una parte può andare ad aumentare il capitale del socio, il resto si paga in denaro. Sulla parte a capitale dei soci persone fisiche si può applicare una ritenuta del 12,50 %: il sistema la toglie dalla parte a capitale e mostra quanto versare all'Erario ed entro quando.

Il gestionale calcola anche la **prevalenza mutualistica** dell'esercizio: quanto pesano i soci sul totale. È solo un'informazione.

## Chi lo fa e quando
- **Amministrazione, Titolare**: registrano la delibera, ripartiscono, approvano, pagano la parte in denaro; leggono la prevalenza.
- Dopo l'assemblea che delibera il ristorno; la prevalenza a fine esercizio o quando serve.

## Prima di iniziare
- La cooperativa è accesa ([UC-COO-01](UC-COO-01-libro-soci.md)).
- Per la base «valore dei conferimenti» il piano di liquidazione della campagna è approvato ([UC-COO-03](UC-COO-03-liquidazione.md)).
- Per la ritenuta: nella scheda di ogni socio è confermata la scelta «Ritenuta sui ristorni a capitale».

## Come si svolge
1. In «Soci» › «Ristorni» si preme «Nuovo ristorno»: «Data della delibera», «Delibera», «Importo deliberato», «Base di riparto», «Parte a capitale» (in %), poi «Registra».
2. «Ripartisci»: il sistema divide l'importo tra i soci secondo la base. Si può anche indicare a mano quanto a ciascun socio.
3. Si controlla il riparto: ristorno, «A capitale», «In denaro», «Ritenuta» e «A capitale, netto» per socio, e la nota «Deduzione: …». La ritenuta si calcola all'approvazione: prima «A capitale, netto» è uguale ad «A capitale».
4. «Approva»: la parte a capitale, meno la ritenuta, entra nelle quote del socio; la parte in denaro diventa un importo da pagare. Con la ritenuta il ristorno mostra «Ritenuta da versare: … entro il ….» e l'aliquota con la sua fonte («Aliquota … dal …: …»).
5. La parte in denaro si paga con «Paga», come un saldo ([UC-COO-03](UC-COO-03-liquidazione.md)).
6. La prevalenza si legge in «Soci» › «Conferimenti» › «Prevalenza mutualistica»: per quantità, per valore, servizi ai soci e media ponderata, con il periodo dell'esercizio.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Base «valore dei servizi» | Il ristorno riduce il prezzo dei servizi: nessuna fattura per conto del socio, la nota di variazione si prepara a mano. |
| V2 | Riparto a mano | Si scrive l'importo di ogni socio; il totale non supera la delibera. |
| V3 | Ristorno sbagliato, non ancora approvato | «Elimina». Dopo l'approvazione non si cambia più. |
| V4 | Ritenuta accesa senza aliquota alla data della delibera | Il ristorno si approva senza ritenuta, con un avviso. |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Il ristorno appartiene a una campagna; la delibera è obbligatoria; l'importo è maggiore di zero; la parte a capitale va da 0 a 100 %. | Blocco |
| R2 | Base «valore dei conferimenti»: il valore dei piani approvati della campagna per socio. | Calcolo |
| R3 | Base «kg conferiti»: i kg dei conferimenti della campagna non stornati. | Calcolo |
| R4 | Base «valore dei servizi»: l'imponibile (non il lordo) delle partite conto terzi del socio nella campagna, con addebiti chiusi. | Calcolo |
| R5 | Il riparto automatico è proporzionale alla base; i centesimi residui vanno ai resti più grandi, e il totale è uguale all'importo deliberato. | Calcolo |
| R6 | Ricevono il ristorno solo i soci attivi in qualche giorno della campagna: «Il socio n. … non era attivo nella campagna.» | Blocco |
| R7 | Il totale assegnato non supera la delibera: «L'assegnato (…) supera il ristorno deliberato.» | Blocco |
| R8 | Un totale assegnato più basso della delibera lo segnala: «Assegnati … € su … €.» | Avviso |
| R9 | Parte a capitale = ristorno del socio × percentuale; parte in denaro = il resto. | Calcolo |
| R10 | All'approvazione la parte a capitale, meno la ritenuta (R16), diventa un movimento «Ristorno a capitale» alla data della delibera. | Automatico · cambiata il 29/12/2026 |
| R11 | All'approvazione la parte in denaro diventa un importo da pagare, con scadenza la data della delibera o oggi, se successiva. | Automatico |
| R12 | Si ripartisce, si approva e si elimina solo un ristorno in bozza; approvato non cambia più. | Blocco |
| R13 | Con «Ritenuta sui ristorni a capitale» su «Sì», la ritenuta è il 12,50 % della parte a capitale, solo per i soci con la scelta «Si applica». | Calcolo · configurabile |
| R14 | Soci con parte a capitale e scelta sulla ritenuta non confermata: «Ritenuta non applicata ai soci n. …: conferma prima se sono persone fisiche non imprenditori.» | Avviso |
| R15 | La scheda del socio propone la scelta dai dati: persona fisica privata sì; produttore agricolo persona fisica «Dai dati: produttore agricolo persona fisica, con reddito agrario sembra incluso (da verificare con il commercialista).»; regime ordinario o forfettario no; società no; socio con più del 25 % del capitale sottoscritto di tutta la cooperativa no, anche con regime non indicato («Dai dati: partecipazione qualificata al capitale, escluso.»); regime non indicato nessuna proposta. Conta solo il capitale, non i voti. Decide l'utente. | Calcolo · cambiata il 29/12/2026 |
| R16 | La ritenuta si toglie dalla parte a capitale: le quote del socio crescono del netto, che il riparto mostra in «A capitale, netto». La parte in denaro si paga intera. | Calcolo · scelta provvisoria · cambiata il 29/12/2026 |
| R17 | La ritenuta si versa entro il 16 del mese dopo il trimestre della delibera. L'approvazione dice «Ritenuta di … € da versare entro il … (…).», con la norma in vigore alla data della delibera; il ristorno mostra poi «Ritenuta da versare: … entro il ….» | Avviso · cambiata il 29/12/2026 |
| R18 | Senza aliquota della ritenuta alla data della delibera, niente ritenuta: «Manca l'aliquota della ritenuta alla data della delibera.» | Avviso |
| R19 | Ogni approvazione segnala «Trattamento IVA del ristorno da verificare con il commercialista.»; con una parte a capitale anche «Parte a capitale (…): trattamento IVA e ritenuta da verificare.» | Avviso |
| R20 | Il pagamento di un ristorno sui conferimenti crea la fattura per conto del socio, come un saldo. | Automatico |
| R21 | Il pagamento di un ristorno sui servizi non crea fatture: «Ristorno dei servizi: nessuna fattura per conto del socio; prepara a mano la nota di variazione TD04 (da verificare).» | Avviso |
| R22 | La nota di deduzione segue l'esercizio dell'inizio della campagna: art. 12 DPR 601/1973 fino al 31/12/2026, art. 266 D.Lgs. 117/2026 dal 2027. | Automatico |
| R23 | Prevalenza: il periodo è l'esercizio sociale, dal giorno 1 del mese indicato per dodici mesi (con 7: dal 1/7 al 30/6). | Calcolo · configurabile · scelta provvisoria |
| R24 | Per quantità: kg conferiti dai soci ÷ (kg conferiti + olive comprate + olive proprie). L'olio sfuso comprato non conta nei kg. | Calcolo |
| R25 | Per valore: valore dei piani approvati ÷ (quel valore + olive comprate + olio sfuso comprato). Senza piano approvato non c'è. | Calcolo |
| R26 | Servizi ai soci: imponibile delle partite conto terzi dei soci ÷ imponibile di tutte le partite conto terzi dell'esercizio, con addebiti chiusi. | Calcolo |
| R27 | Con beni e servizi insieme vale la media ponderata: (valore dei soci + servizi dei soci) ÷ (valore totale + servizi totali). | Calcolo |
| R28 | Sotto la «Soglia di prevalenza» compare «Prevalenza al … %, sotto la soglia del … % (solo informativa).»: sulla media ponderata se c'è; altrimenti sui beni solo se quantità e valore sono entrambi sotto; altrimenti sui servizi. | Avviso · configurabile |
| R29 | Nei servizi contano come soci tutti quelli entrati nel libro, anche se usciti; non conta chi è «Socio» solo in anagrafica. | Calcolo |
| R30 | Ristorni e prevalenza li vedono solo amministratori e titolare. | Permesso |
| R31 | Con «Ritenuta sui ristorni a capitale» su «Sì», il suo aiuto mostra l'aliquota in vigore oggi con la norma e il collegamento «Fonte»: oggi «Aliquota 12,50% dal 01/01/2021: DL 63/2002 art. 6 c. 2 (verificato)». Con «No» dice «Facoltativa, sulla parte a capitale dei soci persone fisiche: accesa, mostra l'aliquota in vigore.» Se la lettura dell'aliquota non riesce compare «Impossibile leggere l'aliquota della ritenuta in vigore.» con «Riprova», e la lettura si ripete anche spegnendo e riaccendendo la ritenuta. | Automatico · cambiata il 29/12/2026 |
| R32 | Un ristorno approvato con la ritenuta accesa mostra l'aliquota e la norma in vigore alla data della delibera: «Aliquota … dal …: …», con il collegamento «Fonte». | Automatico · cambiata il 29/12/2026 |
| R33 | Il debito della ritenuta verso l'Erario si mostra soltanto: non diventa un importo da pagare e il sistema non registra il versamento. | Registro · cambiata il 29/12/2026 |
| R34 | Con la ritenuta accesa, se un socio con la scelta «Si applica» confermata ha ora più del 25 % del capitale sottoscritto (R15), «Approva» chiede di confermare di nuovo la ritenuta con un motivo da 10 a 200 caratteri; confermata, la ritenuta si applica e il registro conserva conferma e motivo. Altrimenti si cambia prima la scelta del socio nel libro soci. Nella pagina «Ristorni», «Approva» mostra allora «Serve una conferma» con l'avviso «Ritenuta confermata per i soci n. … prima che la loro partecipazione diventasse qualificata: conferma con un motivo, o cambia la scelta nella scheda del socio.» e il campo «Motivo»; scritto il motivo, «Approva» di nuovo approva il ristorno. | Conferma · scelta provvisoria · cambiata il 30/12/2026 |
| R35 | Quando «Approva» chiede la conferma di R34, il cursore va sull'avviso e «Approva» si riattiva solo dopo 0,6 secondi e con un motivo valido: un doppio clic non basta a confermare l'avviso senza leggerlo. | Conferma · cambiata il 02/01/2027 |

## Esempio
Ristorno deliberato di 40.000,00 € sul valore dei conferimenti, 50 % a capitale, ritenuta accesa. Il socio n. 12 ha 2.800,00 € su 280.000,00 € del totale.
- Ristorno: 40.000 × 2.800 ÷ 280.000 = 400,00 €: 200,00 € a capitale, 200,00 € in denaro.
- Ritenuta (socio con «Si applica»): 12,50 % di 200,00 = 25,00 €, tolti dalla parte a capitale: «A capitale, netto» 175,00 €, in denaro 200,00 € interi. Con delibera del 20/2 si versa entro il 16/4 (R16, R17).
- Proposta della ritenuta: capitale sottoscritto della cooperativa 1.000,00 €. Un socio con 300,00 € (30 %) ha «Dai dati: partecipazione qualificata al capitale, escluso.»; un socio con 250,00 € (25 % esatto) è proposto, perché serve più del 25 % (R15).
- Un riparto a mano che assegna 40.000,01 € è rifiutato.

Prevalenza: soci 450.000 kg, olive comprate da non soci 550.000 kg, nessun piano approvato, nessun servizio → 45,0 %, avviso. Con 600.000 e 400.000 kg → 60,0 %, nessun avviso.

## Che cosa resta registrato
- Il ristorno con delibera, base, percentuale a capitale, riparto per socio (base, importo, capitale, denaro, ritenuta), approvazione.
- I movimenti «Ristorno a capitale» nelle quote, al netto della ritenuta, e gli importi in denaro da pagare.
- Per ogni socio la ritenuta e il capitale netto; nel «Registro attività» l'approvazione con il totale della ritenuta, la data entro cui versarla e la norma applicata.
- Nel «Registro attività»: numero di socio e importi, mai il nome; queste voci le leggono solo amministratori e titolare ([UC-CTR-03](../controllo/UC-CTR-03-registro-attivita.md) R27). Con la ritenuta confermata di nuovo (R34) restano anche la conferma e il suo motivo.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Ritenuta sui ristorni a capitale» (Regole amministrative › Cooperativa) | «No» | R13-R18, R31-R33 |
| «Soglia di prevalenza» (Regole amministrative › Cooperativa) | 0,50 | R28 |
| «Mese di inizio dell'esercizio sociale» (Regole amministrative › Cooperativa) | 7 | R22, R23 |
| Aliquota della ritenuta (soglie di legge) | 12,50 % dal 2021 | R13, R18, R31, R32 |

## Casi d'uso collegati
- [UC-COO-01 · Libro soci e quote](UC-COO-01-libro-soci.md): il capitale del socio.
- [UC-COO-03 · Liquidare i soci](UC-COO-03-liquidazione.md): valori approvati e pagamento in denaro.
- [UC-PAG-02 · Calcolare gli addebiti della partita](../pagamenti/UC-PAG-02-addebiti-partita.md): l'imponibile dei servizi.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | L'assemblea delibera ristorni? Su quale base: valore, kg conferiti o servizi? | Titolare | R2-R4. |
| D2 | Una parte del ristorno va a capitale? Quale percentuale? | Titolare | R9. |
| D3 | Applicate la ritenuta del 12,50 % sulla parte a capitale? Il programma ora la toglie dalla parte a capitale e paga intera quella in denaro (R16): va bene, o va tolta dal denaro? | Titolare, Amministrazione | È una scelta provvisoria, da verificare anche con il commercialista. In pausa con il commercialista (piano di ripresa §8.1, n. 52). |
| D4 | Il programma ora propone «Non si applica» al socio che ha più del 25 % del capitale sottoscritto della cooperativa; conta solo il capitale, non i voti (R15). Va bene? Avete soci in questa situazione? | Amministrazione | La soglia per una cooperativa è da verificare con il commercialista; la scelta confermata resta dell'utente. |
| D5 | Quando inizia il vostro esercizio sociale? | Titolare | Oggi il 1/7, come la campagna (R23), scelta provvisoria. È un dato del frantoio (piano di ripresa §8.2, n. 23). |
| D6 | Nella prevalenza i servizi dei soci usciti devono contare? | Titolare | Oggi contano (R29). |
| D7 | Il programma ora mostra la ritenuta da versare e la data, ma non la registra come importo da pagare e non segna il versamento all'Erario (R17, R33). Va bene, o volete segnare il versamento nel gestionale? | Amministrazione | Il versamento si segue fuori dal gestionale, per esempio con il commercialista. |
| D8 | Un socio aveva «Si applica» quando ha confermato la scelta, e poi la sua quota è salita sopra il 25 % del capitale. Il programma ora chiede di confermare di nuovo la ritenuta all'approvazione del ristorno, con un motivo (R34). Va bene, o preferite che in questo caso la ritenuta non si applichi? | Amministrazione, Titolare | È una scelta provvisoria: né applicarla né toglierla in silenzio è sicuro, e la soglia del 25 % per una cooperativa è da verificare con il commercialista. In pausa con il commercialista (piano di ripresa §8.1, n. 52). |

<!-- tecnico -->
## Riferimenti tecnici
- Ristorni: `services/cooperative_settlement.py` `create_ristorno`, `bases`, `_services_values` (`pricing.taxable_total`), `split`, `eligible`, `allocate_ristorno` (409 `ristorno_exceeds_resolution`, `ristorno_member_not_eligible`, `ristorno_empty`), `approve_ristorno` (`ristorno_vat_unverified`, `ristorno_service_credit_note`, `ristorno_capital_vat_unverified`, `ristorno_withholding_rate_missing`, `withholding_eligibility_unconfirmed`, `ristorno_withholding_due`), `withholding_due`, `delete_ristorno`, `ristorno_legal_note` (`tables.COOP_RISTORNI_DEDUCTION`), `nature_of`.
- Ritenuta: `approve_ristorno` crea il movimento `ristorno_capital` per `capital_credited` (capitale − `withholding_amount`), la liquidazione in denaro resta intera; `withholding_debt` (`withholding_total`, `withholding_due_on` nel payload del ristorno, nell'audit `cooperative.ristorno_approved` e nell'avviso `ristorno_withholding_due` con `amount` e `source_title`); `withholding_reference(day)` (payload `withholding_reference` alla data della delibera, overview `ristorno_withholding_reference` di oggi, audit `withholding_source`). Soglia `COOP_RISTORNO_WITHHOLDING_PERCENT` 12,50 dal 2021-01-01 al 2026-12-31 (migrazione `0124`, DL 63/2002 art. 6 c. 2; note con le partecipazioni qualificate dalla data migration `0136`) e dal 2027-01-01 (`0122`, art. 266 c. 2). Proposta `services/cooperative.py` `withholding_proposal` (`NATURAL_PERSON_CODE`, regime IVA, `subscribed_capital()` e `QUALIFIED_CAPITAL_SHARE=0.25` → `qualified_participation`); `approve_ristorno` guarda `withholding_eligible is True`; da f2ec9dfe (test allineati in 65ac94e3), con la ritenuta accesa, un `True` con la proposta `qualified_participation` dà 409 `confirmation_required` con l'avviso `withholding_qualified_participation` `{member_numbers}` (`confirm: True`); con `acknowledge` e `reason` (`cooperative._confirm`, motivo 10-200) l'approvazione prosegue e l'audit `cooperative.ristorno_approved` ha `acknowledged` e `confirmation_reason`. Nessun debito registrato (`withholding_due_on` è solo mostrato).
- Lock: da 3c85007b (#171) `approve_ristorno` blocca i clienti dei soci con `credits.lock_customers` (prima `cooperative_settlement.lock_customers`, tolta), poi rilegge le assegnazioni con `check_customers`.
- Prevalenza: `services/cooperative.py` `prevalence`, `social_year`, `_services_exchange` (`member_customers` = tutti i `Member`, partite per `created_at`); endpoint `cooperative/prevalence/` (`cooperative.settlement`), mostrato in `ContributionsTab.jsx` con `can(user, 'cooperative.members')`: oggi entrambe ADMINS, nessun effetto. Da f3671735 `Prevalence` azzera l'errore di lettura quando la lettura riesce. Il testo `cooperative.warnings.prevalence_below_threshold` scrive «%» attaccato al numero (f64fee8f, #102); una lettura vecchia dei ristorni non sostituisce mai una più recente.
- UI: `features/cooperative/RistorniTab.jsx` (da f3671735 l'errore di lettura `loadError` e il rifiuto di un'azione `error` sono separati, e la scheda riparte vuota in un'altra campagna; fino a 57dd78b2 `approveRistorno(ristorno.id, {})`, senza `acknowledge` né motivo; da 21df1790 il 409 `confirmation_required` dell'approvazione apre `ConfirmationFields` con gli avvisi, `cooperative.warnings.withholding_qualified_participation` con `member_numbers`, e il motivo da 10 a 200 caratteri, `cooperative-ristorno-confirm-<id>`; «Approva» resta disattivato finché il motivo non è valido e reinvia `{acknowledge, reason}`; da 4c8d4c74 (#165) la domanda passa da `useConfirmation` di `src/ui` (R35): `confirmation.ask` mostra gli avvisi in `ConfirmationNotice` e ci porta il focus, e «Approva» è attivo solo con `confirmation.armed`, `CONFIRM_ARM_MS` (600 ms) dopo la domanda; colonne `capital_credited`, `cooperative.ristorni.withholding_due`, `cooperative.ristorni.reference`), `MembersTab.jsx` (scelta sulla ritenuta, `cooperative.members.withholding_proposal_qualified_participation`; da 40c741c5 `withholding_proposal_entrepreneur_art_65` è «Dai dati: imprenditore, escluso.», senza la norma), `CooperativePolicyPanel.jsx` (aiuto da `ristorno_withholding_reference`, `cooperative.policy.ristorno_withholding_off_help`, `withholding_reference_missing`; da 663a526 `withholding_reference_failed` è un `ErrorAlert` con `onRetry`, `policy-cooperative-withholding-reference-error`, e la lettura fallita si ripete riaccendendo la ritenuta).
- Test: `test_cooperative.py` (C-05, C-06, C-10), `test_cooperative.py` (A-2, A-3, M-4, M-7, B-1, B-5), `test_cooperative.py` (`test_the_withholding_is_taken_from_the_capital_attributed_and_its_debt_shown`, `test_without_the_withholding_the_whole_capital_part_is_attributed`, `test_the_withholding_cites_the_rule_in_force_on_the_day_of_the_attribution`, `test_the_withholding_row_from_2021_names_the_qualified_participations_too`, `test_a_member_holding_more_than_a_quarter_of_the_capital_is_not_proposed_for_the_withholding`, `test_a_ristorno_is_never_created_without_the_date_of_its_resolution`); E2E `tests/e2e/cooperative.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §2.2 punti 6-7, §2.3; `revisione-dominio-ondata-h.md` WH-C A-2, A-3, M-4, M-7, B-1, B-5. Domande al commercialista: IVA e TD04 dei ristorni, ritenuta per gli olivicoltori persone fisiche, richiamo per esercizio con il TU del 2027, prevalenza (artt. 2512-2513 c.c. non riletti).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16 | `approve_ristorno` scrive `withholding_amount` ma il movimento `ristorno_capital` porta tutta la parte a capitale e la liquidazione in denaro è intera: la ritenuta non è trattenuta da nessuna parte. Non nasce nemmeno un debito verso l'Erario: resta solo l'avviso informativo `ristorno_withholding_due`. `withholding_amount` lo leggono soltanto `views/cooperative.py` e `RistorniTab.jsx`. Con la ritenuta accesa il frantoio versa al socio il 100 % e deve pagare il 12,50 % di tasca propria, oppure se ne dimentica. **Risolta in c47b9e1 il 29/12/2026.** Scarto: la ritenuta si toglie dalla parte a capitale (scelta provvisoria, D3); il debito verso l'Erario si mostra (importo e data) ma non si registra come importo da pagare e non se ne segue il versamento (R16, R17, R33; D7). | Decidere su quale parte si trattiene e registrare il debito da versare; da decidere con D3. |
| X2 | Impostazioni | L'aiuto di «Ritenuta sui ristorni a capitale» cita l'art. 266 c. 2 «dal 2027», ma la soglia vale dal 2021 (DL 63/2002 art. 6 c. 2, migrazione `0124`). **Risolta in 38f567d e 5c510b4 il 29/12/2026**: l'aiuto e il ristorno citano la norma della versione della soglia in vigore nel giorno, oggi e alla data della delibera (R31, R32); la nota della versione dal 2021 nomina anche le partecipazioni qualificate (`0136`). | Correggere l'aiuto. |
| X3 | R15 | La norma esclude i titolari di partecipazioni qualificate (parere §2.1); `withholding_proposal` non lo considera e propone «sì» a ogni persona fisica privata. **Risolta in d7fc7de il 29/12/2026**: la proposta è «no» per chi ha più del 25 % del capitale sottoscritto; conta solo il capitale, non i voti (un voto per socio, art. 2538 c.c.); la soglia per una cooperativa è da verificare con il commercialista (R15, D4). Una scelta «Si applica» già confermata non cambia. | Aggiungere il dato o un avviso; da decidere con D4. |
| X4 | R29 | `_services_exchange` conta come soci anche gli usciti e prende le partite per data di creazione, non di molitura; i clienti «Socio» solo in anagrafica restano fuori. | Contare i soci attivi alla data della partita; da decidere con D6. |
| X5 | R34 | La pagina non sa confermare l'avviso nuovo: «Approva» di `RistorniTab.jsx` chiama `approveRistorno(ristorno.id, {})` e il 409 `confirmation_required` (f2ec9dfe) diventa «Serve una conferma.» (`cooperative.errors.confirmation_required`), senza i soci né un campo per il motivo; `withholding_qualified_participation` non ha un testo in `cooperative.warnings`. Dall'interfaccia il ristorno si approva solo dopo aver cambiato in «Non si applica» la scelta dei soci interessati. **Risolta in 21df1790 il 30/12/2026**: l'approvazione mostra l'avviso con i numeri dei soci e chiede il motivo, poi approva con la conferma (R34). | Gestire `confirmation_required` nell'approvazione con `ConfirmationFields` (avviso con i numeri dei soci e motivo), come le altre conferme della cooperativa; tradurre il codice. |

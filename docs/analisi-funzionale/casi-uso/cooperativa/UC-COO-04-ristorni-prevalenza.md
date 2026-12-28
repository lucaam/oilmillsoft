---
id: UC-COO-04
titolo: Ristorni e prevalenza
area: Cooperativa
attori: [Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-COO-04 · Ristorni e prevalenza

## In breve
L'assemblea della cooperativa può deliberare un **ristorno**: una somma restituita ai soci in proporzione a quanto hanno scambiato con la cooperativa (valore o kg dei conferimenti, oppure servizi di molitura comprati). Una parte può andare ad aumentare il capitale del socio, il resto si paga in denaro. Sulla parte a capitale dei soci persone fisiche si può applicare una ritenuta del 12,50 %.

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
3. Si controlla il riparto: ristorno, «A capitale», «In denaro», «Ritenuta» per socio, e la nota «Deduzione: …».
4. «Approva»: la parte a capitale entra nelle quote del socio, la parte in denaro diventa un importo da pagare.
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
| R10 | All'approvazione la parte a capitale diventa un movimento «Ristorno a capitale» alla data della delibera. | Automatico |
| R11 | All'approvazione la parte in denaro diventa un importo da pagare, con scadenza la data della delibera o oggi, se successiva. | Automatico |
| R12 | Si ripartisce, si approva e si elimina solo un ristorno in bozza; approvato non cambia più. | Blocco |
| R13 | Con «Ritenuta sui ristorni a capitale» su «Sì», la ritenuta è il 12,50 % della parte a capitale, solo per i soci con la scelta «Si applica». | Calcolo · configurabile |
| R14 | Soci con parte a capitale e scelta sulla ritenuta non confermata: «Ritenuta non applicata ai soci n. …: conferma prima se sono persone fisiche non imprenditori.» | Avviso |
| R15 | La scheda del socio propone la scelta dai dati: persona fisica privata sì; produttore agricolo persona fisica «sembra incluso (da verificare)»; regime ordinario o forfettario no; società no; regime non indicato nessuna proposta. Decide l'utente. | Calcolo |
| R16 | La ritenuta si calcola e si mostra, ma non si toglie né dalla parte a capitale né da quella in denaro. | Calcolo |
| R17 | La ritenuta si versa entro il 16 del mese dopo il trimestre della delibera: «Ritenuta da versare entro il …». | Avviso |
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

## Esempio
Ristorno deliberato di 40.000,00 € sul valore dei conferimenti, 50 % a capitale, ritenuta accesa. Il socio n. 12 ha 2.800,00 € su 280.000,00 € del totale.
- Ristorno: 40.000 × 2.800 ÷ 280.000 = 400,00 €: 200,00 € a capitale, 200,00 € in denaro.
- Ritenuta (socio con «Si applica»): 12,50 % di 200,00 = 25,00 €, mostrata ma non sottratta; con delibera del 20/2 si versa entro il 16/4.
- Un riparto a mano che assegna 40.000,01 € è rifiutato.

Prevalenza: soci 450.000 kg, olive comprate da non soci 550.000 kg, nessun piano approvato, nessun servizio → 45,0 %, avviso. Con 600.000 e 400.000 kg → 60,0 %, nessun avviso.

## Che cosa resta registrato
- Il ristorno con delibera, base, percentuale a capitale, riparto per socio (base, importo, capitale, denaro, ritenuta), approvazione.
- I movimenti «Ristorno a capitale» nelle quote e gli importi in denaro da pagare.
- Nel registro attività (pagina «Movimenti»): numero di socio e importi, mai il nome.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Ritenuta sui ristorni a capitale» (Regole amministrative › Cooperativa) | «No» | R13-R18 |
| «Soglia di prevalenza» (Regole amministrative › Cooperativa) | 0,50 | R28 |
| «Mese di inizio dell'esercizio sociale» (Regole amministrative › Cooperativa) | 7 | R22, R23 |
| Aliquota della ritenuta (soglie di legge) | 12,50 % dal 2021 | R13, R18 |

## Casi d'uso collegati
- [UC-COO-01 · Libro soci e quote](UC-COO-01-libro-soci.md): il capitale del socio.
- [UC-COO-03 · Liquidare i soci](UC-COO-03-liquidazione.md): valori approvati e pagamento in denaro.
- [UC-PAG-02 · Calcolare gli addebiti della partita](../pagamenti/UC-PAG-02-addebiti-partita.md): l'imponibile dei servizi.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | L'assemblea delibera ristorni? Su quale base: valore, kg conferiti o servizi? | Titolare | R2-R4. |
| D2 | Una parte del ristorno va a capitale? Quale percentuale? | Titolare | R9. |
| D3 | Applicate la ritenuta del 12,50 % sulla parte a capitale? Chi la sopporta: si toglie dal capitale o dal denaro? | Titolare, Amministrazione | Oggi si calcola ma non si toglie da nulla (R16). |
| D4 | Avete soci con partecipazioni qualificate? | Amministrazione | Sono esclusi dalla ritenuta, ma il sistema non lo sa (R15). |
| D5 | Quando inizia il vostro esercizio sociale? | Titolare | Oggi il 1/7, come la campagna (R23), scelta provvisoria. |
| D6 | Nella prevalenza i servizi dei soci usciti devono contare? | Titolare | Oggi contano (R29). |

<!-- tecnico -->
## Riferimenti tecnici
- Ristorni: `services/cooperative_settlement.py` `create_ristorno`, `bases`, `_services_values` (`pricing.taxable_total`), `split`, `eligible`, `allocate_ristorno` (409 `ristorno_exceeds_resolution`, `ristorno_member_not_eligible`, `ristorno_empty`), `approve_ristorno` (`ristorno_vat_unverified`, `ristorno_service_credit_note`, `ristorno_capital_vat_unverified`, `ristorno_withholding_rate_missing`, `withholding_eligibility_unconfirmed`, `ristorno_withholding_due`), `withholding_due`, `delete_ristorno`, `ristorno_legal_note` (`tables.COOP_RISTORNI_DEDUCTION`), `nature_of`.
- Ritenuta: `RistornoAllocation.withholding_amount` letto solo dalla vista e da `RistorniTab.jsx`; soglia `COOP_RISTORNO_WITHHOLDING_PERCENT` 12,50 dal 2021-01-01 al 2026-12-31 (migrazione `0124`, DL 63/2002 art. 6 c. 2) e dal 2027-01-01 (`0122`, art. 266 c. 2); proposta `services/cooperative.py` `withholding_proposal` (`NATURAL_PERSON_CODE`, regime IVA; nessun controllo delle partecipazioni qualificate).
- Prevalenza: `services/cooperative.py` `prevalence`, `social_year`, `_services_exchange` (`member_customers` = tutti i `Member`, partite per `created_at`); endpoint `cooperative/prevalence/` (`cooperative.settlement`), mostrato in `ContributionsTab.jsx` con `can(user, 'cooperative.members')`: oggi entrambe ADMINS, nessun effetto.
- UI: `features/cooperative/RistorniTab.jsx`, `MembersTab.jsx` (scelta sulla ritenuta); etichetta `cooperative.policy.ristorno_withholding_help`.
- Test: `test_wave_h_cooperative.py` (C-05, C-06, C-10), `test_wave_h_cooperative_fix.py` (A-2, A-3, M-4, M-7, B-1, B-5); E2E `tests/e2e/cooperative.spec.js`.
- Specifiche: `docs/specs/parere-ondata-h.md` §2.2 punti 6-7, §2.3; `revisione-dominio-ondata-h.md` WH-C A-2, A-3, M-4, M-7, B-1, B-5. Domande al commercialista: IVA e TD04 dei ristorni, ritenuta per gli olivicoltori persone fisiche, richiamo per esercizio con il TU del 2027, prevalenza (artt. 2512-2513 c.c. non riletti).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R16 | `approve_ristorno` scrive `withholding_amount` (`services/cooperative_settlement.py:1582`) ma il movimento `ristorno_capital` porta tutta la parte a capitale (`:1575-1577`) e la liquidazione in denaro è intera (`:1590`): la ritenuta non è trattenuta da nessuna parte. Non nasce nemmeno un debito verso l'Erario: resta solo l'avviso informativo `ristorno_withholding_due` (`:1598`). `withholding_amount` lo leggono soltanto `views/cooperative.py:317` e `RistorniTab.jsx:98`. Con la ritenuta accesa il frantoio versa al socio il 100 % e deve pagare il 12,50 % di tasca propria, oppure se ne dimentica. | Decidere su quale parte si trattiene e registrare il debito da versare; da decidere con D3. |
| X2 | Impostazioni | L'aiuto di «Ritenuta sui ristorni a capitale» cita l'art. 266 c. 2 «dal 2027», ma la soglia vale dal 2021 (DL 63/2002 art. 6 c. 2, migrazione `0124`). | Correggere l'aiuto. |
| X3 | R15 | La norma esclude i titolari di partecipazioni qualificate (parere §2.1); `withholding_proposal` non lo considera e propone «sì» a ogni persona fisica privata. | Aggiungere il dato o un avviso; da decidere con D4. |
| X4 | R29 | `_services_exchange` conta come soci anche gli usciti e prende le partite per data di creazione, non di molitura; i clienti «Socio» solo in anagrafica restano fuori. | Contare i soci attivi alla data della partita; da decidere con D6. |

---
id: UC-SOT-04
titolo: Pianificare e comunicare lo spandimento
area: Sottoprodotti
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Amministrazione]
stato: da revisionare
versione: 7
aggiornato: 2026-12-31
codice: 8299aad4
---

# UC-SOT-04 · Pianificare e comunicare lo spandimento

## In breve
Acque di vegetazione e sanse umide si possono spandere sui terreni agricoli (L. 574/1996) solo dopo una comunicazione al sindaco del comune, almeno 30 giorni prima, entro i limiti di m³ per ettaro all'anno e mai su terreni esclusi. Il gestionale tiene i terreni, le comunicazioni, il registro degli spandimenti e le ordinanze del sindaco, e rifiuta gli spandimenti fuori dalle regole.

## Chi lo fa e quando
- **Amministrazione o Titolare**: sceglie la regione le cui regole valgono e aggiunge le nuove versioni delle regole.
- **Ufficio** (anche amministratori e titolare): registra terreni, comunicazioni, spandimenti e ordinanze, dalla pagina «Sottoprodotti», scheda «Spandimento» («Terreni», «Comunicazioni», «Registro», «Ordinanze»).
- **Chi può rettificare** (all'inizio solo gli amministratori): annulla spandimenti e revoca ordinanze.
- Prima della campagna per le comunicazioni; durante e dopo, a ogni spandimento.

## Prima di iniziare
- In Regole amministrative › Spandimento è scelta la «Regione». Senza, la scheda mostra «Spandimento disattivato».
- Le linee di lavorazione hanno il sistema di estrazione (Qualità › «Linee»): decide il tipo di impianto e quindi il limite.
- I contenitori delle acque esistono (vedi [UC-SOT-03](UC-SOT-03-acque-vegetazione.md)).

## Come si svolge
1. L'ufficio registra i terreni con «Nuovo terreno»: catasto, superficie, SAU, titolare, titolo di possesso, esclusioni dell'art. 5 e data della loro verifica.
2. Crea la comunicazione con «Nuova comunicazione»: comune, destinatario, periodo, terreni e m³ previsti per materiale.
3. Allega la «Relazione tecnica» del professionista e scarica il «PDF» da firmare. La relazione allegata si riscarica con «Scarica la relazione tecnica».
4. Inviata la comunicazione al comune, preme «Inviata» e scrive data di invio e protocollo.
5. Il giorno dello spandimento registra «Nuovo spandimento»: terreno, materiale, m³, il contenitore per le acque o l'«Uscita di sansa» per le sanse umide, targa, chi lo esegue, e dichiara le condizioni del giorno.
6. Il sistema controlla comunicazione, preavviso, limite e ordinanze; registra lo spandimento e toglie le acque dal contenitore.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il sindaco sospende lo spandimento o riduce il limite | «Nuova ordinanza» per il comune: vale per tutti i terreni di quel comune finché scade o si revoca. |
| V2 | La comunicazione non serve più | «Ritira» con il motivo, se non ha spandimenti registrati. |
| V3 | Spandimento registrato per errore | Chi può rettificare lo annulla con il motivo: le acque tornano nel contenitore. |
| V4 | Serve il registro per il comune | «Esporta CSV» del registro, per comune o per comunicazione. |
| V5 | Cambiano le regole della regione | Un amministratore aggiunge una «Nuova versione» in Regole amministrative › Spandimento › «Regole per regione», con la norma e la data da cui vale (R37-R44). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Senza «Regione» non si creano comunicazioni e non si registrano spandimenti («Lo spandimento è disattivato…»). Terreni e ordinanze si registrano lo stesso. | Blocco · configurabile |
| R2 | All'inizio le regioni sono «Nazionale» e «Campania». Le regole non sono verificate dal consulente ambientale, nemmeno quelle aggiunte dopo («Verificate»: no). Una versione registrata non si modifica: si aggiunge una nuova versione (R37). | Automatico · cambiata il 29/12/2026 |
| R3 | Limiti nazionali per le acque: 50 m³/ha/anno da impianto tradizionale (pressa), 80 da impianto continuo (centrifughe), 50 da impianto misto. Per le sanse umide nessun limite, quindi lo spandimento di sanse umide è rifiutato. | Calcolo |
| R4 | Limiti della Campania: acque 50, 80 e 50; sanse umide 10 (tradizionale) e 15 (continuo); un impianto misto prende il più basso. | Calcolo |
| R5 | Il limite delle acque di una regione non è mai più largo di quello nazionale. | Calcolo |
| R6 | Il tipo di impianto viene dalle linee attive con il sistema indicato: pressa tradizionale, centrifughe continuo, entrambe misto. | Calcolo |
| R7 | Se nessuna linea ha il sistema indicato, o una linea attiva è a percolamento, l'impianto è «non determinato» e ogni spandimento è rifiutato. | Blocco |
| R8 | Un terreno ha comune (codice ISTAT di 6 cifre), foglio e particella obbligatori, superficie in ettari con quattro decimali, SAU non oltre la superficie. Lo stesso terreno attivo non si ripete. | Blocco |
| R9 | Il catasto di un terreno con spandimenti non cambia: si crea un nuovo terreno. | Blocco |
| R10 | Un terreno con un'esclusione dell'art. 5 (lettere a-e) non entra in una comunicazione e non riceve spandimenti. | Blocco |
| R11 | Se le esclusioni non sono mai state verificate o la verifica ha più di un anno, lo spandimento avvisa «Le esclusioni del terreno sono state verificate più di un anno fa». | Avviso |
| R12 | Una comunicazione è per un solo comune: i terreni di un altro comune sono rifiutati. Ogni terreno e materiale compare una volta, con i m³ previsti. | Blocco |
| R13 | Il modello è AV1 la prima volta nel comune, AVS dopo una comunicazione già inviata lì; si può scegliere. | Automatico |
| R14 | L'anno di spandimento della comunicazione: con le regole nazionali 365 giorni dall'inizio del periodo (fino alla fine del periodo, se più tardi); con la Campania dal 1/9 al 31/8. | Calcolo |
| R15 | Si modifica solo una comunicazione in bozza. Una inviata si può solo ritirare, con un motivo da 10 a 200 caratteri, e solo senza spandimenti registrati. | Blocco |
| R16 | Per segnarla «Inviata» servono i terreni; la data di invio è oggi o passata, il protocollo è facoltativo. | Blocco |
| R17 | Senza relazione tecnica allegata il sistema chiede «Confermo l'invio senza la relazione tecnica allegata» prima di segnarla inviata. | Conferma · scelta provvisoria |
| R18 | La relazione tecnica (file, professionista, iscrizione all'albo, data) resta nell'archivio protetto; si allega anche dopo l'invio, mai a una comunicazione ritirata. | Registro |
| R19 | Il PDF della comunicazione è una bozza da firmare e inviare: il sistema non lo conserva e non lo invia. | Automatico |
| R20 | Lo spandimento ha una data di oggi o passata e un terreno attivo; per registrarlo si dichiarano le due condizioni del giorno: nessuna coltura orticola in atto e terreno non gelato, innevato, saturo d'acqua né inondato. | Blocco |
| R21 | Serve una comunicazione inviata per quel terreno e quel materiale il cui anno comprende il giorno; altrimenti è rifiutato («Manca una comunicazione inviata al sindaco…» o «…serve una nuova comunicazione al sindaco»). | Blocco |
| R22 | La comunicazione deve essere stata inviata almeno 30 giorni prima (il valore più alto tra le regole della regione e la legge): prima è rifiutato con «si può spandere dal …». | Blocco |
| R23 | Fuori dal periodo della comunicazione, ma dentro il suo anno, lo spandimento si registra con un avviso. | Avviso |
| R24 | Oltre i m³ previsti dalla comunicazione per quel terreno, ma entro il limite, si registra con un avviso. | Avviso |
| R25 | Gli spandimenti di un terreno nell'anno, per materiale, non superano limite × SAU (la superficie se manca la SAU): oltre è rifiutato, senza deroghe. | Blocco |
| R26 | Con le regole nazionali l'anno è ogni periodo di 365 giorni che contiene lo spandimento, anche rispetto agli spandimenti successivi già registrati; con la Campania è l'anno dal 1/9. | Calcolo |
| R27 | Dal 90 % del limite lo spandimento avvisa «Il terreno è vicino al limite dell'anno». | Avviso |
| R28 | Acque e sanse umide sullo stesso terreno nello stesso anno: avviso (se i limiti si sommano è da verificare). | Avviso |
| R29 | Finché la comunicazione non ha la relazione tecnica, ogni suo spandimento mostra l'avviso. | Avviso |
| R30 | Le acque sparse escono dal contenitore scelto (è proposto il predefinito), mai sotto zero. Si può scegliere «Nessun contenitore: non scarica le acque da una vasca»: allora nessun contenitore cala, senza conferma. | Calcolo · cambiata il 29/12/2026 |
| R31 | Le sanse umide non vengono da un contenitore delle acque. Lo spandimento di sanse umide si collega all'«Uscita di sansa» del registro da cui vengono, oppure si sceglie «Nessuna: non collegata al registro della sansa». Il collegamento è facoltativo. | Blocco · cambiata il 29/12/2026 |
| R32 | Un'ordinanza ha comune, numero, data, inizio e fine (o «fino alla revoca»); sospende lo spandimento o riduce il limite di acque o sanse umide, almeno una delle due cose. | Blocco |
| R33 | Con una sospensione in vigore ogni spandimento nel comune è rifiutato; un limite ridotto più basso di quello delle regole prevale. Vale per tutti i terreni del comune. | Blocco |
| R34 | L'ordinanza la registra l'ufficio; la revoca, con motivo, e l'annullamento di uno spandimento li fa solo chi può rettificare. | Permesso · configurabile |
| R35 | Catasto e titolare dei terreni si vedono solo in ufficio, mai nel «Registro attività». | Registro |
| R36 | Regione e giorni dell'avviso li cambiano solo gli amministratori; tablet, mulettista e sola lettura non vedono la scheda. | Permesso |
| R37 | La «Nuova versione» delle regole di una regione la aggiungono gli amministratori, non solo il titolare; l'ufficio vede le regole ma non le cambia. | Permesso |
| R38 | La nuova versione parte dall'ultima della regione e chiede: «Nome», «In vigore dal», «Preavviso al sindaco (giorni)» e «Stoccaggio massimo delle acque (giorni)» (da 0 a 366), l'«Anno di spandimento» e la fonte, cioè «Norma o delibera» e «Indirizzo della fonte», che inizia con http:// o https://. | Blocco |
| R39 | «In vigore dal» deve venire dopo l'inizio dell'ultima versione della regione: «La nuova versione deve iniziare dopo l'ultima della regione (dal …).» | Blocco |
| R40 | La versione in vigore fino ad allora finisce il giorno prima della nuova. | Automatico |
| R41 | Una versione che vale da un giorno passato chiede un «Motivo» di almeno 10 caratteri. | Conferma |
| R42 | Un limite lasciato vuoto vuol dire nessun limite per quel materiale e quell'impianto: lo spandimento è rifiutato, come per le sanse umide con le regole nazionali (R3). | Calcolo |
| R43 | Una nuova versione non allarga la legge: il limite delle acque resta entro quello di legge (R5, 50 e 80 m³/ha anche se la versione «Nazionale» dice di più) e il preavviso non scende sotto i 30 giorni (R22). | Calcolo |
| R44 | Una versione con una regione nuova, scritta a mano, aggiunge quella regione alle scelte della «Regione». | Automatico |
| R45 | L'«Uscita di sansa» si sceglie tra le uscite con destinazione «Reimpiego nell'impresa» o «Spandimento su terreni di terzi», non stornate e non già in uno spandimento non annullato: si vedono le 100 più recenti tra queste. Il sistema non confronta i kg dell'uscita con i m³ sparsi. | Blocco · cambiata il 30/12/2026 |
| R46 | Un'uscita di sansa collegata a uno spandimento non si storna finché lo spandimento non è annullato ([UC-SOT-02](UC-SOT-02-sansa.md) R43). | Blocco |
| R47 | Annullato lo spandimento, la sua uscita di sansa si libera: la pagina la propone di nuovo e un nuovo spandimento la prende. Lo spandimento annullato resta nel registro con la sua uscita; un'uscita sta in un solo spandimento non annullato. | Automatico · cambiata il 29/12/2026 |
| R48 | La relazione tecnica allegata si riscarica dalla comunicazione con «Scarica la relazione tecnica». | Registro |

## Esempio
Impianto continuo (centrifughe), regole nazionali: 80 m³/ha/anno. Terreno di 2,0000 ha di SAU: limite 160,000 m³ nell'anno.

| Fatto | Risultato |
|---|---|
| Comunicazione inviata il 1/11/2026; spandimento il 30/11 | rifiutato: «si può spandere dal 01/12/2026» |
| Spandimento del 1/12 di 100,000 m³ | registrato |
| Spandimento di 60,000 m³ (totale 160,000) | registrato con l'avviso «vicino al limite» (dal 144,000) |
| Altri 0,001 m³ | rifiutato: oltre il limite |
| Con la Campania: 160 m³ ad agosto 2026 e 80 il 5/9/2026 | registrato: è un anno nuovo |
| Lo stesso con le regole nazionali | rifiutato |

## Che cosa resta registrato
- Terreni, comunicazioni (stato, invio, protocollo, relazione tecnica, ritiro), spandimenti con le dichiarazioni del giorno e l'eventuale uscita di sansa collegata, ordinanze e revoche.
- Il movimento di uscita delle acque dal contenitore e, all'annullamento, il suo storno.
- Nel «Registro attività»: identificativi, m³, codici e date, mai catasto o titolare.
- Il CSV del registro con data, catasto, materiale, m³, comunicazione, protocollo, contenitore, trasporto, esecutore, annullamento e dichiarazioni.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Regione» (Regole amministrative › Spandimento) | «Nessuna (spandimento disattivato)» | Regole e limiti (R1-R5, R14, R26) |
| «Sistema di estrazione» delle linee (Qualità › «Linee») | non indicato | Tipo di impianto e limite (R6, R7) |
| «Possono rettificare» (Regole amministrative › Giacenze) | «Solo gli amministratori» | Revoca e annullamenti (R34) |
| «Regole per regione» (Regole amministrative › Spandimento) | «Nazionale L. 574/1996» e «Campania, guida tecnica 2006» | Limiti, preavviso, stoccaggio e anno (R3, R4, R14, R22, R26); nuove versioni (R37-R44) |

## Casi d'uso collegati
- [UC-SOT-03 · Gestire le acque di vegetazione](UC-SOT-03-acque-vegetazione.md): da dove escono le acque.
- [UC-SOT-02 · Tenere il registro della sansa](UC-SOT-02-sansa.md): le uscite di sansa umida.
- [UC-QUA-03 · Lotti e cartello della botte](../qualita/UC-QUA-03-lotti-cartello-botte.md): le linee e il loro sistema di estrazione.
- [UC-CTR-05 · Archivio dei documenti](../controllo/UC-CTR-05-archivio-documenti.md): le relazioni tecniche.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Spandete acque o sanse? Su terreni vostri o di terzi, in quale regione? | Titolare | Senza regione lo spandimento è spento (R1). |
| D2 | Allegate una relazione tecnica a ogni comunicazione? | Titolare, Amministrazione | Oggi senza relazione serve una conferma (scelta provvisoria 20, R17). È un dato del frantoio (piano di ripresa §8.2, n. 22). |
| D3 | Spandete anche sanse umide? | Titolare | Con le regole nazionali sono sempre rifiutate (R3). |
| D4 | Le acque sparse escono sempre da un vostro contenitore? | Titolare | Con «Nessun contenitore: non scarica le acque da una vasca» la giacenza delle vasche non cala, e il sistema non chiede conferma (R30). |
| D5 | Avete una linea a percolamento? | Titolare | Oggi blocca ogni spandimento (R7). |
| D6 | Le regole della vostra regione sono diverse da quelle nazionali o della Campania? Ora un amministratore le aggiunge come nuova versione (R37-R44): sapete quale norma o delibera indicare come fonte? | Titolare | Senza la fonte la versione non si salva (R38). |
| D7 | Vi è capitata un'ordinanza del sindaco solo per alcuni terreni? | Titolare | Oggi un'ordinanza vale per tutto il comune (R33). |
| D8 | Chi esegue lo spandimento: voi o un contoterzista? | Titolare | Si scrive come testo, con la targa (passo 5). |
| D9 | Il programma ora fa così (R37): le nuove versioni delle regole di spandimento le aggiunge un amministratore, non solo il titolare. Va bene? Chi le controlla con il consulente ambientale? | Titolare | Prima il testo della pagina diceva che le aggiornava il titolare (superuser); restano comunque non verificate (R2). |
| D10 | Il programma ora fa così (R31, R45): lo spandimento di sanse umide si collega, se volete, all'uscita di sansa da cui vengono. Va bene facoltativo, o va reso obbligatorio? | Titolare, Ufficio | Senza collegamento sansa sparsa e uscita restano separate. |
| D11 | Il programma ora fa così (R47): annullato uno spandimento di sanse umide, la sua uscita di sansa si collega al nuovo spandimento. Va bene? Vi capita di annullarne uno e registrarlo di nuovo? | Ufficio | Prima l'uscita restava legata allo spandimento annullato e il nuovo si registrava solo con «Nessuna». |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/spreading.py` (`rule_set_in_force`, `require_rule_set`, `plant_cycle`, `limit_detail` con `NATIONAL_CAP`, `lead_days`, `windows`, `check_limit`, `create_parcel`, `update_parcel`, `create_ordinance`, `revoke_ordinance`, `create_notice`, `update_notice`, `attach_report`, `send_notice`, `notice_year`, `withdraw_notice`, `record_event`, `_find_notice`, `_event_warnings`, `void_event`, `export_csv`, `render_pdf`). `NEAR_RATIO=0.90`, `STALE_CHECK_DAYS=365`.
- Regole: `SpreadingRuleSet` seminato da `migrations/0091_g0_seed_pomace_codes_spreading.py` (`national`, `campania`, `verified=False`). Nuove versioni (9fc760b): `create_rule_set` (`services/spreading.py:341`, `_rule_set_values` riga 308, `lock_rule_sets` riga 334 sulla riga `Counter` `spreading-rules:<regione>`), `POST /api/v1/spreading/rule-sets/` (`views/spreading.py:165`, `capability("spreading.policy", read=STAFF)`), sempre `verified=False`, audit `spreading.rule_set_created`; codici 409 `rule_set_not_after_previous`, 400 `source_required`, `invalid_url`, `invalid_days`, `invalid_year_mode`, `invalid_year_start`, `reason_required`. La regione è testo libero (32 caratteri), e la pagina la nomina con `pomace.policy.regions.<codice>` («Nazionale», «Campania»; dal commit 40c741c5 senza la citazione della legge, prima «Nazionale (L. 574/1996)»), o con il codice per una regione aggiunta (`pomaceApi.regionName`); la politica accetta solo regioni con un insieme di regole (`services/policy_sections.py:170-172`). `NATIONAL_CAP` legge le soglie di legge, non la versione `national`. Nessuna registrazione in `admin.py`. Soglie `SPREADING_AV_TRADITIONAL_M3_HA` 50, `SPREADING_AV_CONTINUOUS_M3_HA` 80, `SPREADING_NOTICE_LEAD_DAYS` 30.
- Viste: `apps/backend/oilmill/views/spreading.py` (`spreading/status/`, `rule-sets/`, `parcels/`, `ordinances/`, `.../revoke/` con `ADJUST`, `notices/`, `.../send/`, `.../withdraw/`, `.../report/`, `.../pdf/`, `events/`, `events/export/`, `events/{id}/void/` con `ADJUST`, `admin-policy/spreading/`). Permessi `capability("spreading.write")` (STAFF), `spreading.policy` (ADMINS).
- Codici: 409 `region_not_configured`, `limit_missing`, `parcel_excluded`, `spreading_suspended`, `notice_missing` (`reason=outside_notice_year`), `notice_too_recent`, `spreading_limit_exceeded`, `stock_negative`, `notice_not_draft`, `notice_has_events`, `confirmation_required` (`technical_report_missing`), `movement_in_event`, `duplicate_parcel` (un terreno attivo già presente, dal commit 40d71018, prima 400); 400 `declaration_required`, `parcel_other_comune`, `duplicate_plot` (lo stesso terreno con lo stesso materiale due volte in una comunicazione), `invalid_area`, `ordinance_empty`, `container_not_for_pomace`, `date_in_future` (una data futura, dal commit 6e8c1216, prima `invalid_date`).
- UI: `apps/web-ui/src/features/pomace/SpreadingTab.jsx` (982ab80f: «Scarica la relazione tecnica»), `SpreadingForms.jsx` (`EventModal`: invia `container_id` solo se scelto; per le sanse umide `pomace_movement_id` scelto da `pomace/movements/?spreadable=1&page_size=100` (riga 272, 7aad5b3b; prima `?kind=exit` filtrato nella pagina, 632fdeae; `SPREADING_EXIT_DESTINATIONS` non c'è più); `notice_help` con `notice_lead_days` di `spreading/status/`, riga 132, 39ab7d5a), `SpreadingPolicyPanel.jsx`, `RuleSetFlyout.jsx` (debcd106, d83abaa1). Backend: `spreading._wet_pomace_exit` (`services/spreading.py:910`: 400 `invalid_pomace_movement`, 409 `movement_reversed`, `movement_in_event` solo per uno spandimento non annullato, 8b9984d0); `SpreadingEvent.pomace_movement` è una ForeignKey con il vincolo `uq_spreading_event_live_pomace_movement` (un solo evento non annullato per uscita, migrazione 0147); `void_event` (riga 1046) lascia l'uscita allo spandimento annullato. `views/pomace._movements_queryset` annota `live_event_id`, che diventa `spreading_event_id` e il blocco di `reversible`; `pomace.reverse_movement` guarda lo stesso evento vivo. `spreading.spreadable_exits` (riga 903: uscite `exit` con `SPREADABLE_DESTINATIONS`, riga 900, non stornate e senza uno spandimento non annullato) dà `?spreadable=1` di `pomace/movements/` (aa2e0058, ordine `-occurred_at`, `views/pomace.py:172`), usato dalla pagina da 7aad5b3b.
- Test: `apps/backend/oilmill/tests/test_spreading.py` (dal commit b216f664 anche `test_a_suspension_recorded_while_a_spreading_is_recorded_on_its_comune`, a thread: nessuna corsa, perché il terreno è il primo lock comune); E2E `tests/e2e/pomace.spec.js` (WGS-5).
- Specifiche: `docs/specs/parere-ondata-g.md` §2.3 punti 4-8, §2.5, §2.6 (S-08…S-13, S-16). Domande esterne (consulente ambientale): regione e norma vigente, limiti delle sanse umide, registro e documento di trasporto, somma di acque e sanse.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R30 | Con «Nessun contenitore» lo spandimento di acque non crea il movimento di uscita: la giacenza e l'età delle vasche non cambiano e il punto dei 30 giorni resta aperto. La specifica §2.3 punto 7 prevede il contenitore di provenienza. **In parte risolta in 632fdeae il 29/12/2026**: la scelta ora dice che cosa vuol dire, «Nessun contenitore: non scarica le acque da una vasca» (R30). Resta che il contenitore non è obbligatorio e non si chiede conferma: con quella scelta giacenza, età e punto dei 30 giorni non cambiano. Da decidere con D4. | Rendere obbligatorio il contenitore per le acque del frantoio, o chiedere una conferma; da decidere con D4. |
| X2 | R31 | `record_event` accetta `pomace_movement_id` e `pomace.reverse_movement` protegge le uscite usate (`movement_in_event`), ma la UI non invia mai il collegamento: sansa umida sparsa e uscita di sansa restano separate. **Risolta in 632fdeae il 29/12/2026**: R31, R45, R46. Il collegamento è facoltativo; da confermare con D10. Vedi X7 per lo spandimento annullato. | Far scegliere l'uscita G9 o G3 di sansa nel modulo dello spandimento. |
| X3 | R2 | Le regole regionali esistono solo nella migrazione: nessuna API né admin per una nuova versione, mentre il testo «Le versioni le aggiorna il superuser» (`pomace.policy.rule_sets_help`) dice il contrario. **Risolta in 9fc760b il 29/12/2026** (interfaccia debcd106, d83abaa1): «Nuova versione» in Regole amministrative › Spandimento (R2, R37-R44); il testo ora dice «Un amministratore aggiunge una nuova versione dalla data in cui vale.». Scarto: le registrano gli ADMINS (`spreading.policy`), non solo il superuser; da confermare con D9. | Una vista ADMINS o superuser per nuove versioni datate, come le soglie di legge; da decidere con D6. |
| X4 | R7 | `CYCLE_OF_SYSTEM` non ha il percolamento: una sola linea a percolamento attiva rende `plant_cycle` None e blocca ogni spandimento, anche delle altre linee. | Decidere con il consulente ambientale il ciclo del percolamento; da verificare con D5. |
| X5 | R22 | I testi `pomace.spreading.notice_help` e `byproducts.product.scope_note` dicono «almeno 30 giorni» fissi; il valore è `lead_days` (massimo tra regole della regione e soglia di legge). **Risolta in 39ab7d5a il 29/12/2026**: `notice_help` dice «Una comunicazione per comune, al sindaco, con … di preavviso.» con i giorni di `spreading/status/`, `scope_note` non cita più i giorni; il punto della riconciliazione si chiama «Acque stoccate oltre il limite» (de7e5678). | Mostrare il preavviso letto da `spreading/status/`. |
| X6 | R33 | Un'ordinanza vale per l'intero comune, non per singoli terreni (piano-ripresa §6). | Valutare con D7. |
| X7 | R47 | `void_event` lascia `SpreadingEvent.pomace_movement` sull'uscita (OneToOne, `models.py:6238`) e `_wet_pomace_exit` rifiuta ogni uscita che ha uno spandimento, anche annullato (`services/spreading.py:911`), mentre il modulo propone le uscite il cui `spreading_event_id` è vuoto, cioè anche quelle di uno spandimento annullato (`SpreadingForms.jsx:275`). Il messaggio mostrato chiede di annullare uno spandimento già annullato. Nato con 632fdeae, che ha portato il collegamento nella pagina. **Risolta in 8b9984d0 il 29/12/2026**: R47, da confermare con D11. | Contare solo gli spandimenti non annullati in `_wet_pomace_exit` e liberare il collegamento all'annullamento (o non proporre l'uscita); da decidere con D11. |

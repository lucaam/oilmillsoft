---
id: UC-CTR-01
titolo: La dashboard
area: Controllo e regole
attori: [Ufficio, Amministrazione, Titolare]
revisori: [Titolare, Ufficio]
stato: da revisionare
versione: 2
aggiornato: 2026-12-29
codice: 0e683540
---

# UC-CTR-01 · La dashboard

## In breve
La «Dashboard» è la prima pagina che l'ufficio vede dopo l'accesso. Riassume la giornata: clienti, pesate, coda, olio, botti, lo stato della bilancia e del muletto, le scadenze SIAN e le previsioni della coda (quando inizierà e finirà la molitura di ogni partita).

Si aggiorna da sola: serve a capire a colpo d'occhio come va il lavoro e se un dispositivo ha smesso di comunicare.

## Chi lo fa e quando
- **Ufficio, Amministrazione, Titolare**: la tengono aperta durante la giornata.
- Gli altri ruoli non la vedono: il tablet della molitura apre la «Coda», il mulettista la «Vista tablet», chi è in sola lettura le «Impostazioni».

## Prima di iniziare
- Per lo stato dei dispositivi: bilancia e muletto devono essere registrati come dispositivi (vedi [UC-ACC-05](../accesso/UC-ACC-05-dispositivi.md)).
- Per previsioni sensate: i tempi attesi in «Impostazioni › Molitura e tempi attesi» devono essere giusti.

## Come si svolge
1. Dopo l'accesso si apre la dashboard con il saluto «Benvenuto, …» e l'ora dell'ultimo aggiornamento («aggiornata alle …»).
2. In alto i numeri: «Clienti», «Pesate», «In coda», «Olive oggi», «Olio prodotto», «Olio in botte» con le «botti attive».
3. Il riquadro «Dispositivi» mostra ogni bilancia e muletto con «visto N min fa», «mai visto» o «disattivato».
4. Sotto, le scadenze SIAN (in scadenza e scadute), con il collegamento al «Registro SIAN».
5. Si sceglie il periodo «Giorno», «Settimana» o «Mese» per il grafico delle pesate, con «Totale», «Massimo», «Minimo», «Conteggio».
6. «Coda per stato» conta le partite in ogni stato.
7. «Previsioni operative» mostra i tempi medi e, per le prime 8 partite in coda, l'attesa stimata, l'inizio e la fine stimati.
8. «Riempimento botti» elenca le botti con litri e percentuale di riempimento.

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | La dashboard la vedono solo titolare, amministratori e ufficio, ed è la loro prima pagina dopo l'accesso. | Permesso |
| R2 | «Clienti» conta tutti i clienti in anagrafica. | Calcolo |
| R3 | «Pesate» conta tutte le pesate validate mai registrate, di tutte le campagne. | Calcolo |
| R4 | «In coda» conta le partite che sono «In coda» adesso. | Calcolo |
| R5 | «Olive oggi» somma i kg netti delle pesate validate di oggi (giorno italiano), di ogni conto: terzi, conto proprio, soci. | Calcolo |
| R6 | «Olio prodotto» somma i litri di tutte le moliture mai registrate, di tutte le campagne. | Calcolo |
| R7 | «Olio in botte» somma i litri presenti ora in tutte le botti; «botti attive» sono quelle con olio. | Calcolo |
| R8 | «Dispositivi»: un dispositivo attivo è segnato in rosso se non si fa sentire da più di 12 minuti o non si è mai fatto sentire; in grigio se è «disattivato». | Avviso |
| R9 | Un dispositivo che smette di comunicare si vede solo qui: nessuna notifica avvisa l'ufficio. | Avviso |
| R10 | Le scadenze SIAN si vedono solo a chi può leggere il «Registro SIAN» (ufficio, amministratori, titolare). | Permesso |
| R11 | Il grafico delle pesate somma i kg delle pesate validate: per ora con «Giorno», per giorno negli ultimi 7 giorni con «Settimana» (all'apertura) e negli ultimi 30 con «Mese», oggi compreso. | Calcolo |
| R12 | «Massimo» e «Minimo» sono la pesata singola più pesante e più leggera del periodo; senza pesate restano vuoti. | Calcolo |
| R13 | «Coda per stato» conta le partite «Registrate», «Accettate», «In coda», «In molitura», «Pronte», «Ritirate», di tutte le campagne. | Calcolo |
| R14 | Le previsioni usano i tempi di «Impostazioni › Molitura e tempi attesi» («Pesata → coda» 15 minuti, «Coda → molitura» 25, «Durata di una molitura» 50), non quelli misurati. I tempi misurati valgono solo se l'impostazione è 0. | Calcolo · configurabile |
| R15 | La previsione c'è solo per le partite «In coda». In ordine di coda, ogni partita prende la prima linea che si libera e la tiene per una «Durata di una molitura», qualunque sia il peso delle olive. Le linee sono le «Moliture contemporanee» (1). | Calcolo · configurabile |
| R16 | Una partita in molitura libera la sua linea dopo «Durata di una molitura» dal suo inizio; se è già passata, la linea conta come libera subito. | Calcolo |
| R17 | «Prossimo avvio molitura previsto tra N minuti» vale 0 quando c'è una linea libera e almeno una partita in coda. | Calcolo |
| R18 | «Ciclo completo medio» (dalla prima pesata alla fine della molitura) e «Produttività media» (litri all'ora) si calcolano sulle moliture registrate di tutte le campagne. | Calcolo |
| R19 | La tabella delle previsioni mostra il nome completo del cliente: per questo la dashboard è solo dell'ufficio. | Permesso |
| R20 | «Riempimento botti» elenca tutte le botti, anche quelle dismesse, e il totale «N botti» le conta. | Calcolo |
| R21 | La dashboard si aggiorna da sola un secondo dopo ogni pesata, cambio della coda o di un cliente, e comunque ogni minuto. | Automatico |
| R22 | Se un aggiornamento non riesce, i numeri restano con la scritta «Dati delle HH:MM, non aggiornati.» | Avviso |
| R23 | «Kg moliti all'ora» e «Kg moliti al giorno» di «Impostazioni › Molitura e tempi attesi» non cambiano nessun numero né previsione della dashboard: si leggono soltanto in «Statistiche» › «Operatività», accanto ai valori reali ([UC-CTR-02](UC-CTR-02-statistiche-campagna.md) R22). | Calcolo · cambiata il 29/12/2026 |

## Esempio
Una linea («Moliture contemporanee» 1), «Durata di una molitura» 50 minuti. Alle 10:00 una partita è in molitura da 20 minuti; in coda ci sono le partite 14, 15 e 16.

| Partita | Attesa stimata | Inizio stimato | Fine stimata |
|---|---|---|---|
| 14 | 30 min (50 − 20) | 10:30 | 11:20 |
| 15 | 80 min | 11:20 | 12:10 |
| 16 | 130 min | 12:10 | 13:00 |

La partita 15 da 2.000 kg e la 16 da 200 kg hanno la stessa durata stimata (R15). «Prossimo avvio molitura previsto tra 30,0 minuti».

## Che cosa resta registrato
- Niente: la dashboard legge soltanto.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Moliture contemporanee» (Impostazioni › Molitura e tempi attesi) | 1 | Quante partite si prevedono in molitura insieme (R15). |
| «Durata di una molitura» (Impostazioni › Molitura e tempi attesi) | 50 minuti | Durata di ogni partita nelle previsioni (R14, R15). |
| «Pesata → coda» (Impostazioni › Molitura e tempi attesi) | 15 minuti | Tempo medio mostrato (R14). |
| «Coda → molitura» (Impostazioni › Molitura e tempi attesi) | 25 minuti | Tempo medio mostrato (R14). |
| «Kg moliti all'ora», «Kg moliti al giorno» (Impostazioni › Molitura e tempi attesi) | 0 | Nessuno sulla dashboard: si mostrano in «Statistiche» › «Operatività» (R23). |

## Casi d'uso collegati
- [UC-ACC-05 · Collegare e controllare i dispositivi](../accesso/UC-ACC-05-dispositivi.md): lo stato di bilancia e muletto.
- [UC-MOL-02 · Gestire la coda di molitura](../molitura/UC-MOL-02-gestire-coda.md) e [UC-MOL-03 · Mostrare la coda ai clienti](../molitura/UC-MOL-03-coda-pubblica.md): le stesse previsioni vanno sulla TV e sul QR.
- [UC-SIA-05 · Tenere sotto controllo le scadenze SIAN](../sian/UC-SIA-05-scadenze.md): il riquadro delle scadenze.
- [UC-CTR-02 · Statistiche della campagna](UC-CTR-02-statistiche-campagna.md): i numeri per campagna.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): l'altro posto dove vedere cosa c'è da fare.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | «Pesate», «Olio prodotto» e «Coda per stato» devono essere della campagna in corso? | Titolare | Oggi sono totali da sempre (R3, R6, R13): dopo qualche anno non dicono più nulla della campagna. |
| D2 | Quanto dura davvero una molitura? Volete che le previsioni usino i tempi misurati invece dei 50 minuti impostati? | Titolare, Molitura | Oggi i tempi misurati non si usano (R14); la pagina lo dice: «Stime calcolate dai tempi attesi delle Impostazioni.» |
| D3 | Le previsioni devono tenere conto dei kg della partita? | Titolare, Molitura | Oggi una partita da 2.000 kg e una da 200 kg durano uguale (R15). |
| D4 | Quante partite molite insieme, cioè quante linee lavorano in parallelo? | Titolare | Oggi il valore è 1 (R15). |
| D5 | Se la bilancia o il muletto smettono di comunicare, chi deve saperlo e come? | Pesatore, Mulettista, Ufficio | Oggi si vede solo sulla dashboard (R9). |
| D6 | «Olive oggi» deve contare anche le olive comprate dal frantoio e i conferimenti dei soci? | Titolare | Oggi conta ogni pesata validata (R5). |
| D7 | Il programma ora mostra «Kg moliti all'ora» e «Kg moliti al giorno» accanto ai valori reali in «Statistiche» › «Operatività», ma non li usa per le previsioni (R23): va bene, o devono servire a stimare la durata delle moliture (D3)? | Titolare | Prima non si vedevano da nessuna parte; le previsioni usano ancora solo «Durata di una molitura». |

<!-- tecnico -->
## Riferimenti tecnici
- Vista: `dashboard_summary` in `apps/backend/oilmill/views/settings_dashboard.py` (`GET /api/v1/dashboard/summary/?period=day|week|month`): `Customer.objects.count()`, `Weighing.objects.filter(is_validated=True).count()`, `MillingBatch.objects.aggregate(Sum("oil_liters"))`, `queue_counts` su tutti i ticket, `StorageTank.objects.all()` (anche con `retired_at`); `device_status` con `DEVICE_STALE_AFTER=12 min` (`device_auth.HEARTBEAT_EVERY=1 min`); serie per giorno da `services/analytics.kg_by_day`.
- Permessi: `dashboard_summary` e `operations_insights` usano `permissions.IsAuthenticated` e controllano il ruolo dentro il metodo (`_has_any_role`), contro la regola di CLAUDE.md (controlli solo in `permissions.py`); lo stesso schema è in `views/users.py` (`UserManagementViewSet`, `IsAuthenticated` più `_require_user_manager`). UI: route `dashboard` con `roles: STAFF` e `redirectIfDenied`; `landingPathFor` in `routes.jsx`.
- Previsioni: `services/insights.build_operations_insights` (default reali 15, 25, 50 usati solo se `AppConfiguration.expected_*_minutes` è 0; i default dei campi sono 15, 25, 50, quindi vince sempre la configurazione; previsioni solo per `STATUS_QUEUED`; `milling_capacity` minimo 1; medie su tutti i `MillingBatch`). `expected_kg_per_hour` e `expected_kg_per_day` sono restituiti nei `kpis` e nessun calcolo li usa; dal commit 89aedbd li mostra `pages/StatsPage.jsx` nella scheda Operatività (`stats.expected_throughput`, `stats.expected_unset` quando sono 0), non la dashboard.
- UI: `apps/web-ui/src/pages/Dashboard.jsx` (`REFRESH_EVENTS = weighing., queue., customer.`, `REFRESH_DELAY_MS=1000`, `FALLBACK_REFRESH_MS=60000`; la tabella delle previsioni mostra `predictions.slice(0, 8)`), `features/sian/SianDeadlinesPanel.jsx` (`GET /sian/deadlines/`, capability `sian.read`).
- Test: `apps/backend/oilmill/tests/test_dashboard_summary.py`; E2E `tests/e2e/dashboard.spec.js`.
- ROADMAP: l'ETA sui kg/ora è rinviata dalla Fase 1 (piano-ripresa §6).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R14, D2 | `insights.py` usa `config.expected_*_minutes or actual`: con i default 15/25/50 i tempi misurati non si usano mai, mentre `dashboard.prediction_desc` dice «sulla base delle operazioni recenti». **In parte risolta in 24b01e21**: il testo ora dice «Stime calcolate dai tempi attesi delle Impostazioni.», coerente con il calcolo (la seconda proposta); resta da decidere con D2 se le previsioni debbano usare i tempi misurati. | Usare la media misurata quando ci sono abbastanza moliture, o cambiare il testo; da decidere con D2. |
| X2 | R3, R6, R13, D1 | Totali senza filtro di campagna (`views/settings_dashboard.py`, righe dei `totals` e di `queue_counts`). | Filtrare per `Campaign.current()` secondo D1. |
| X3 | R23 | `expected_kg_per_hour` ed `expected_kg_per_day` si impostano in Impostazioni ma nessun calcolo né pagina li usa. **In parte risolta in 89aedbd il 29/12/2026**: la scheda Operatività delle statistiche li mostra accanto ai «Kg / ora (reale)» («Attesi: …/h, … al giorno», oppure «Valori attesi non impostati nelle Impostazioni»). Scarto: non servono all'ETA sui kg e restano nella pagina delle Impostazioni; nessun calcolo li usa ancora (R23). Da confermare con D7. | Usarli per l'ETA sui kg (D3) o toglierli dalla pagina. |
| X4 | R20 | Il riempimento delle botti include le botti dismesse (`retired_at`). | Escluderle, come fanno i carichi. |
| X5 | R1 | Controllo del ruolo dentro il metodo con `IsAuthenticated`, invece di `roles_required(*STAFF)` (e `roles_required(*QUEUE_OPERATORS)` per `operations_insights`). | Portare i controlli in `permission_classes`. |
| X6 | R9, D5 | Nessun evento all'ufficio per un dispositivo che non si fa sentire. | Un evento del gruppo `staff` (per esempio `device.stale`), secondo D5. |

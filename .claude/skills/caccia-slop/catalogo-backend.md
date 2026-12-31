# Catalogo dello slop: backend (B1-B8)

Riferimento della skill `caccia-slop` per `apps/backend` e `services/ingestion`.
- Ogni voce ha: pattern, comando che trova i candidati, **evidenza necessaria** prima di scrivere il rilievo, **falsi positivi comuni**, azione, **confidenza**.
- La confidenza è ALTA, MEDIA o BASSA:
  - **ALTA**: l'evidenza è nel codice ed è completa;
  - **MEDIA**: manca un uso, ma l'ambito cercato è piccolo, o il comportamento è dimostrato solo dai test;
  - **BASSA**: è un sospetto e va confermato dal proprietario.
- Un candidato senza l'evidenza richiesta non è un rilievo.

I comandi si lanciano dalla root del checkout. `P=apps/backend/oilmill`.
I numeri tra parentesi sono stati misurati su `3d385a0`. Servono come ordine di grandezza: rimisura sempre prima di riferire. Anche gli esempi `file:line` sono di `3d385a0`: la pulizia del backend di dicembre 2026 ne ha tolti molti (classi d'errore riunite in `oilmill/errors.py`, `_error` delle view, codice morto). Usali come esempi del tipo di slop, non come elenco da ritrovare. Un esempio che non esiste più non è un rilievo.

## Decisioni già prese (pulizia del backend, dicembre 2026)
Valgono finché il coordinatore non le cambia. Leggile come vincoli del lavoro, non come suggerimenti.
- **Contratto API invariato**: URL, status, campi, `code` degli errori, formato `{"detail", "code", ...extra}`. I `detail` diventano brevi e in italiano, senza citazioni normative. Se la citazione serve, resta in un commento accanto alla regola.
- **Nucleo condiviso degli errori**: se `oilmill/errors.py` esiste sul branch, le classi d'errore dei servizi ne diventano sottoclassi (`DomainError`) e tengono il loro nome. Controlla con `test -f apps/backend/oilmill/errors.py`.
- **Niente riscrittura a serializer DRF del parsing fatto a mano**: cambierebbe il formato degli errori. Si fonde il parsing duplicato, non lo si sostituisce.
- **Try nelle view**: si tolgono solo quando l'eccezione, propagandosi, dà la stessa risposta e lo stesso effetto sul database. Attenzione ai `try` dentro un `transaction.atomic()` della view (il rollback cambia) e a `idempotency._call` (la risposta registrata cambia).
- **Si cancellano** il codice morto e gli slot o stub di Fase 2 inutilizzati: le ondate sono chiuse, uno slot inutilizzato oggi è morto. **Si tengono** gli adattatori in attesa di dati esterni: SIAN `provisional_csv_v0`, SdI `manual_xml_v1`, RT manuale.
- **Docstring**: quella di modulo al massimo ~5 righe (cosa fa più i riferimenti normativi chiave); quella di funzione solo se il comportamento non è ovvio, in una riga. Via la storia, le parafrasi delle specifiche e gli elenchi di `code` già visibili nel codice. Le note sull'ordine dei lock restano, concise.
- **Moduli grandi** (`compliance`, `purchases`, `credits`, `models.py`): in questa passata non si spezzano.
- **Test**: le asserzioni vuote si correggono, non si indeboliscono. I file per ondata o per giro di correzione si fondono nei file della funzione, quando tutti i test riguardano la stessa area.
- **Nessuna migrazione** (`makemigrations --check` pulito) e **nessuna dipendenza di runtime**. I campi di modello senza usi restano: toglierli richiede una migrazione.

## Da preservare per default
Anche quando sembrano slop, si toccano solo con un'evidenza ALTA e un test che copre il caso:
- sicurezza e autorizzazione (`permissions.py`, `public_payloads.py`, `login_policy.py`, `device_auth.py`, `ws_auth.py`);
- concorrenza: lock, `select_for_update`, ordine dei lock, `interleave`;
- transazioni e savepoint;
- protocolli esterni: SIAN, SdI, RT, bilancia, muletto;
- privacy (allow-list dei payload);
- le eccezioni elencate nel SKILL.md.

"Non ho trovato chiamanti" in un ambito piccolo è assenza di prove, non prova di assenza: la confidenza resta MEDIA.

---

## B1. Commenti e docstring che ripetono, incollano o raccontano
(11.194 righe di commento e docstring su 64.968 non vuote, il 17,2 %; 1.146 citano ondate, pacchetti o giri)

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| Storia nel codice: "wave H", "WH-E", "ADM-3", "giro di correzione", "fix round", "Slot ..." | comando `B1-1` (sotto) (833 righe senza test) | La riga parla di quando o da chi è nata la regola, non del perché | Un riferimento a una sezione di spec che spiega un vincolo non ovvio (`§1.4` dell'ordine dei lock) | Togli la storia. Se resta un perché, riscrivilo in una riga senza sigla | ALTA |
| Docstring di modulo lunga che parafrasa la spec (es. `services/bottling.py:1-55`) | `bash .claude/skills/caccia-slop/scripts/misura_backend.sh <file>`; leggi le prime righe | Righe oltre ~5 che ripetono la spec o elencano ciò che il codice mostra | Il riferimento normativo chiave in una riga | Riduci a cosa fa più le norme chiave | ALTA |
| Docstring di funzione che ripete il nome o la firma, Args/Returns su helper privati | Lettura; `ruff --select D` non serve: è un giudizio | La docstring non dice niente che nome e firma non dicano | Unità, effetti (audit, publish, lock presi), eccezioni non ovvie | Togli, o una riga con il comportamento non ovvio | ALTA |
| `noqa` raccontati (`oilmill/tasks.py:5-10`: `# noqa: F401 (registered for the worker: wave E, beat 06:45)`) | `git grep -n "noqa" -- "$P/*.py"` (17); `uvx ruff check --no-cache --select RUF100 apps/backend/oilmill` (17 superflui) | Il `noqa` è superfluo (RUF100) o la spiegazione è storia | Il `noqa: F401` dei task registrati per import è necessario | Togli il superfluo; il necessario resta con il codice e un motivo di tre parole (`# noqa: F401 - registra il task`) | ALTA |
| Codice commentato | `uvx ruff check --no-cache --select ERA001 apps/backend/oilmill` (3) | È codice, non prosa | Un esempio d'uso in una docstring | Togli: la storia sta in git | ALTA |
| Narrazione a passi, banner, "Note:", "importante" | comando `B1-2` (sotto) | Il commento separa o annuncia, non spiega | Le sezioni lunghe di `models.py` con un titolo di area: utili finché il file non si spezza | Togli | ALTA |

Comandi della tabella:
```bash
# B1-1
git grep -nE "\b[Ww]ave [A-H]\b|\bondata [A-H]\b|\bWP-?[0-9A-Z]+\b|\bADM-[0-9]\b|\bW[HG]-[A-Z]\b|\b[EFGH]0-[0-9]+\b|fix round|giro di correzione" -- "$P/*.py" ":(exclude)$P/migrations/*"
# B1-2
git grep -nE "#\s*(Step [0-9]|Passo [0-9]|[=\-#*]{5,})" -- "$P/*.py"
```

## B2. Duplicazioni tra moduli
(gruppi esatti: 24 di funzioni da almeno 2 righe; con nomi locali e stringhe normalizzati 31 gruppi e 217 righe duplicate. 32 classi `*Error` nei servizi, di cui 15 con lo stesso corpo; 20 `def _error`, 18 nelle view e 2 in `services/einvoicing`)

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| Copie esatte di helper (`_id`/`as_id` in 4 copie: `services/bottling.py:600`, `finished_goods.py:184`, `retail.py:178`, `views/stock.py:42`; `_body` in `views/cooperative.py:89` e `views/purchases.py:87`; `_file`, `_flag`, `_int_param`) | `python3 .claude/skills/caccia-slop/scripts/duplicati_ast.py $P` (aggiungi `--min-righe 1` per le funzioni di una riga come `_error`) | Stesso corpo **e** stessi messaggi d'errore, o messaggi che non arrivano al client | Due `_int_param` con messaggi diversi: il messaggio è contratto se arriva nel `detail` | Una copia nel modulo comune (`oilmill/errors.py` o l'helper delle view indicato dal coordinatore); le altre importano | ALTA se identiche, MEDIA con `--stringhe` |
| Classi d'errore con lo stesso `__init__(status, code, detail, **extra)` e `as_dict` (es. `services/bottling.py:145`) | `python3 .claude/skills/caccia-slop/scripts/duplicati_ast.py $P --classi --normalizza --stringhe`; `git grep -nE "^class \w*Error\(" -- "$P/services"` | Stesso comportamento a parte il messaggio di default | Una classe con campi o `as_dict` diversi (`EInvoiceError`): guarda il gruppo | Sottoclassi di `DomainError` che tengono il nome e il messaggio di default | ALTA |
| `_error(exc)` identica in 18 view (`views/bottling.py:84`, ...) | `git grep -n "^def _error(" -- "$P/views"` | Corpo `return Response(exc.as_dict(), status=exc.status)` | Una `_error` che aggiunge header o un `code` diverso | L'exception handler DRF del nucleo; poi i `try/except XError: return _error(e)` si tolgono (vedi B5) | ALTA |
| `money`/`quantize`/`_decimal` in 12 o più copie (`services/bottling.py:254`, `haccp.py:229`, `labels.py:203`, `policy_sections.py:94`) | `bash .claude/skills/caccia-slop/scripts/misura_backend.sh` (riga "helper money/quantize/_decimal": 24) | Stessa quantizzazione e stessi errori | Firme diverse (`places`, `upper`, `code`) e messaggi diversi: sono un'unica funzione con parametri solo se i `code` restano | Un solo helper con parametri; i `code` e i `detail` esistenti restano | MEDIA |
| `_user`/`user_of`, `_iso`/`_local_iso`, `publish`, `_paginate` | stessa riga della misura (26 e 35) | Come sopra | `_iso` e `_local_iso` sono quasi tutti `timezone.localtime(m).isoformat()`, ma `services/sian/register.py:161 _iso` non converte il fuso e formatta anche date: **non** è una copia | Fondi solo le copie con lo stesso fuso e lo stesso formato | MEDIA |

## B3. Alias, re-export e wrapper senza valore

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| Alias di costanti (`services/bottling.py:101-106`: `CATEGORY_EVO = oc.EVO`, ...) | `git grep -nE "^[A-Z_]+ = [a-z_]+\.[A-Z_]+$" -- "$P/services/*.py"` (12) | Chi usa l'alias può usare l'originale | Un alias usato dalle migrazioni (le migrazioni importano per percorso: **mai** toglierlo) o dai test come API | Sostituisci gli usi con l'originale, poi togli l'alias | ALTA (MEDIA se è usato dai test) |
| Wrapper che passa solo argomenti (`services/haccp.py:437 _publish` → `staff_alerts.publish`) | Lettura; `duplicati_ast.py` trova le copie dello stesso wrapper | Il corpo è una sola chiamata senza transazione, permessi, audit, conversione o argomento fisso significativo | Un wrapper che fissa l'evento (`EVENT`) e rende la chiamata leggibile in 10 punti: tienilo se ha più di 3 chiamanti | Chiama direttamente | MEDIA |
| Re-export in `__init__.py` senza importatori | `git grep -n "from .* import" -- "$P/**/__init__.py"`, poi cerca gli usi del percorso | Nessun import dal percorso del re-export | Percorsi importati dalle migrazioni o da `mock.patch("oilmill.x.y")` nei test | Togli | MEDIA |

## B4. Codice morto
(vulture grezzo: 696 candidati; con whitelist, decoratori e filtro: **29 senza usi** e **16 usati solo dai test**)

Comando completo, da `apps/backend` (scansiona anche gli URL, l'ASGI e Celery di `config/`, che importano dall'app):
```bash
cd apps/backend && uvx vulture oilmill config/urls.py config/asgi.py config/celery.py \
    ../../.claude/skills/caccia-slop/scripts/vulture_whitelist.py --min-confidence 60 \
    --exclude '*/migrations/*,*/tests/*' \
    --ignore-decorators '@receiver,@shared_task,@action,@admin.*,@api_view,@property' \
  | python3 ../../.claude/skills/caccia-slop/scripts/vulture_filtra.py
```
`vulture_filtra.py` separa quattro gruppi:
- **senza usi**: i veri candidati;
- **usati solo dai test**: sezione a parte nell'output;
- **usati per stringa**: tuple `fields`, lookup `campo__x`, campi JSON letti da `apps/web-ui/src` o da `tests/e2e`, `get_<campo>` di una `SerializerMethodField`, handler Channels da `"type": "a.b"`. Si vedono con `--mostra-stringhe`;
- **hook del framework**.

| Pattern | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|
| Funzione senza usi (`services/bottling.py:201 check_lot_format`, `istat_data.py:152 get_country_name`, `services/cooperative.py:1021 members_queryset`, `services/cooperative_settlement.py:1064 allocation_target`, `services/spreading.py:1153 container_ids_with_water`, `services/stock.py:466 _origin_conflict`, `stock.py:1089 withdrawal_moment`) | `git grep -n "<nome>"` su tutto il repo (anche `apps/web-ui`, `tests/e2e`, `dev/`, `services/ingestion`, `config/`) senza risultati fuori dalla definizione; nessun uso per stringa (`getattr`, `reverse`, nome del task) | Task chiamati per nome dal beat (`config/celery.py`), management command, receiver registrati per import, funzioni chiamate dalle migrazioni | Cancella la funzione **e** i test scritti solo per lei | ALTA |
| Usata solo dai test (`services/partita.py:198 attach_weighings`) | Nessun chiamante in produzione; il test non verifica un comportamento raggiungibile da un'altra strada | Un'API di servizio voluta e non ancora chiamata da una view (chiedi al coordinatore) | Cancella funzione e test insieme: si giustificano a vicenda | MEDIA |
| Costanti senza usi (`services/einvoicing/tables.py:37-43`, `services/quality.py:151-152`, `public_payloads.py:218-219`) | Nessun uso, neanche per stringa o nei test | Tabelle normative tenute come riferimento (es. codici di natura IVA): se servono come documentazione, vanno nel docstring di una riga, non come costante viva | Cancella | ALTA |
| Slot e stub di Fase 2 non montati (`apps/web-ui` a parte) | Lo slot non è registrato né importato da nessuna parte | Gli adattatori voluti (SIAN, SdI, RT) | Cancella | ALTA |
| Campi di modello senza usi (`models.py:2326 first_printed_at`, `:7422 privacy_acknowledged_at`) | Nessun uso, neanche per stringa | Campi letti dall'admin o dal frontend per nome (il filtro li toglie già) | **Tieni** in questa passata: rimuoverli richiede una migrazione. Annotali nel report | ALTA (ma azione `tieni`) |

## B5. Codice difensivo che non può scattare
(34 `except Exception`, 1 `except:` nudo; 190 `getattr(..., "x", default)`; 12 `getattr(settings, "...")`)

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| `except Exception` che ingoia, logga e basta, o ritorna un default | `git grep -nE "except\s+(\(\s*)?Exception\b" -- "$P/*.py" ":(exclude)$P/tests/*"`; `uvx ruff check --no-cache --select BLE001,S110,S112 apps/backend/oilmill` | Il ramo nasconde un bug (stato interno malformato) e non c'è un contratto di recupero | **Voluti**: pubblicazione dopo il commit (`realtime.py`, `staff_alerts.py`, `push_notifications.py`, `signals.py`: Redis giù non dà mai 500), lettore bilancia e daemon (`socket_reader_service.py`), throttling fail-open (`throttling.py`; `cache.py` cattura già solo `RedisError`), audit in savepoint che logga | Restringi all'eccezione attesa o togli. Quelli voluti restano, con un commento di una riga sul contratto | MEDIA (ALTA se è codice di dominio senza I/O) |
| `try/except XError: return _error(e)` in una view | comando `B5-1` (sotto) | Con l'exception handler del nucleo, la propagazione dà **la stessa risposta e lo stesso effetto sul DB** | Il `try` dentro un `transaction.atomic()` della view (senza il catch la transazione fa rollback, con il catch committa); `idempotency._call` registra la risposta; un `except` che aggiunge un header o pubblica | Togli solo dopo averlo dimostrato con un test della risposta e del DB | MEDIA |
| `getattr(obj, "campo", default)` su campi che esistono sempre | `git grep -nE "getattr\([a-z_.]+, \"[a-z_]+\", " -- "$P/*.py" ":(exclude)$P/tests/*"` | Il campo è dichiarato sul modello (non nullable, non una relazione opzionale), e l'oggetto è sempre di quel tipo | Relazioni one-to-one inverse (sollevano `DoesNotExist`), oggetti di tipi diversi (utente o dispositivo), politica non ancora salvata | `obj.campo`: se manca, l'errore rivela il bug | MEDIA |
| `getattr(settings, "X", default)` per setting sempre definiti | `git grep -nE "getattr\(settings,\s*\"" -- "$P/*.py"` (12) | `X` è definito in `config/settings.py` per ogni ambiente | Setting opzionali di sviluppo o di test (`OILMILL_ENABLE_DEBUG_ENDPOINTS`) | `settings.X` | MEDIA |
| Doppia validazione: view, serializer e servizio sullo stesso campo; `if obj is None` dopo `get_object_or_404` | Lettura della catena; comando `B5-2` (sotto) | Ogni ingresso passa dal primo controllo | Un secondo ingresso che salta il primo (admin, management command, Celery, ingestion, bilancia): lì il controllo nel servizio è voluto e deve avere un test che prova il bypass | Valida una volta al confine più il vincolo del DB | MEDIA |
| Fallback con il test scritto solo per lui | Il test costruisce lo stato impossibile a mano (flag iniettato, oggetto corrotto) | Non esiste un produttore reale (richiesta, config, record salvato) che arrivi a quel ramo | Un dato vecchio nel DB del titolare (non c'è produzione, ma ci sono dati di sviluppo importati) | Togli fallback e test insieme | MEDIA |

Comandi della tabella:
```bash
# B5-1
git grep -nE "except \w+Error as \w+:" -A1 -- "$P/views/*.py" | grep "_error("
# B5-2
git grep -n "get_object_or_404" -A2 -- "$P/views" | grep "is None"
```

## B6. Reimplementazioni di ciò che lo stack offre

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| Paginazione a mano con un formato diverso da `StandardPagination` (`views/byproducts.py:103-115`, `{count, page, page_size, results}` invece di `{count, next, previous, results}`) | `git grep -nE "[\"']page_size[\"']\s*:" -- "$P/views"` (8) | Il formato della risposta è diverso da quello della paginazione standard | Il frontend legge `page` e `page_size`: cambiare formato è un cambio di **contratto** | Fondi le copie a mano in un solo helper con lo stesso formato; il passaggio a `StandardPagination` è un cambio di contratto da coordinare con il frontend | ALTA (azione: `fondi`, non `sostituisci`) |
| Parsing dei decimali a mano in ogni servizio (`_decimal`) | vedi B2 | — | Il formato degli errori: niente riscrittura a serializer DRF (decisione presa) | Un helper comune che produce gli stessi `code` | MEDIA |
| `len(qs)` o `qs.count() > 0` per sapere se esiste | comando `B6-1` (sotto) | Serve solo il sì o no | Serve anche il numero più avanti | `.exists()` | ALTA |
| Lettura, somma in Python, `save()` di un contatore | `git grep -nE "\+= 1" -- "$P/services/*.py"` più lettura | Il contatore non passa da `numbering.allocate` né da un `select_for_update` | Contatori locali a una funzione | `numbering.allocate` o `F()` sotto lock: è un **bug**, non slop. Va riportato come tale al revisore | ALTA |

Comandi della tabella:
```bash
# B6-1
git grep -nE "len\(.*objects|\.count\(\)\s*>\s*0" -- "$P/*.py"
```

## B7. Messaggi d'errore e `detail` prolissi
(1.585 `detail` letterali nelle classi `*Error`: 12 citano norme, 9 superano i 120 caratteri)

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| Citazione normativa nel `detail` (`services/purchases.py:463` "(art. 3 c. 2)", `services/retail.py:453` "(art. 184-bis)", `services/spreading.py:632` "art. 5 della L. 574/1996") | `bash .claude/skills/caccia-slop/scripts/misura_backend.sh` (riga "... con citazioni normative"); per l'elenco: comando `B7-1` (sotto) | La citazione arriva al client | Il `code` resta uguale: si cambia solo il testo | Testo breve che dice cosa è stato rifiutato e come rimediare; la norma va in un commento di una riga sopra il `raise` | ALTA |
| `detail` oltre 120 caratteri, o con nomi di formati interni (`provisional_csv_v0`, "guida v6 §7.5") | misura; lettura | Il testo spiega la regola invece di dire cosa fare | I messaggi di validazione con l'elenco dei campi sbagliati | Una frase. Le spiegazioni lunghe vanno al manuale (sessione documentazione) | ALTA |
| Messaggi in inglese o misti | comando `B7-2` (sotto) | Il testo arriva all'utente | Messaggi di log o eccezioni di programmazione (`ValueError` per un argomento sbagliato) | Italiano | ALTA |

Comandi della tabella:
```bash
# B7-1
git grep -nE "Error\([0-9]{3}, \"[a-z_]+\", [^)]*(D\.Lgs|DPR|Reg\. |art\. |guida v)" -- "$P/services/*.py"
# B7-2
git grep -nE "Error\([0-9]{3}, \"[a-z_]+\", \"[A-Z][a-z]+ [a-z]+ (is|must|not|cannot)" -- "$P/services"
```

## B8. Test che non verificano niente, o organizzati per storia
(26 file per ondata o giro: `test_wave_*`, `*_fix_round*`, `*_fixes`, `*_final_review`, `*_seams`, `test_hfd_*`; 200 test su 2.402 asseriscono solo lo `status_code`; 11 asserzioni deboli `is not None` / `len() > 0` / `isinstance`)

| Pattern | Comando | Evidenza necessaria | Falsi positivi comuni | Azione | Confidenza |
|---|---|---|---|---|---|
| Solo `status_code` | script AST: test i cui assert citano tutti `status_code` (vedi la sezione Strumenti) | Il test non controlla corpo, DB, audit o messaggio pubblicato | I test di permesso (403/401) **devono** asserire lo status. Aggiungere "e il DB non è cambiato" li rafforza | Aggiungi l'effetto osservabile: `code` nel corpo, stato del DB, riga di `AuditEvent` | ALTA per i 2xx, BASSA per i 403 |
| Asserzioni deboli (`is not None`, `len(x) > 0`, `isinstance`) | comando `B8-1` (sotto) | Esiste un valore atteso preciso | Un id generato: asserisci che esista **e** che punti all'oggetto giusto | Valore letterale scritto a mano | ALTA |
| Atteso calcolato con il codice sotto test ("mirror assertion") | `git grep -n "from oilmill.services" -- "$P/tests/*.py"`, poi lettura: l'atteso usa la stessa funzione | L'atteso e il risultato vengono dalla stessa funzione | Helper di setup (factory, `login`) | Letterale: `Decimal("12.345")`, `"41.25"` | ALTA |
| Mock dei propri servizi o dell'ORM; assert solo sul mock | `git grep -nE "patch\([\"']oilmill\." -- "$P/tests/*.py"`; test con soli `assert_called*` | Il mock sostituisce codice del progetto, non un confine esterno | Confini veri: channel layer e Redis, SIAN, SdI, push, orologio (`setup_time`), rete | Postgres reale e un assert sull'effetto | MEDIA |
| `pytest.raises(Exception)` largo | `uvx ruff check --no-cache --select PT011 apps/backend/oilmill/tests` (12) | L'eccezione attesa ha una classe e un `code` | — | Classe specifica più `match=` o assert su `exc.code` | ALTA |
| Test che non può fallire | Prova con la skill `mutazioni`: la mutazione della riga che il test dichiara di verificare sopravvive | La mutazione sopravvive | Un test di caratterizzazione volutamente largo | Correggi il test (asserzione mancante); mai la produzione per far fallire il test | ALTA dopo la mutazione |
| File per storia: i file di test e di helper si nominano **per area**, mai per ondata, pacchetto o giro di correzioni. A `3d385a0` erano `test_wave_h_fix_round.py`, `test_einvoicing_fix_round.py`, `test_wave_*_schema.py`, `test_wave_e_seams.py`, `adm2_helpers.py`, `whp_helpers.py`; la pulizia di dicembre 2026 li ha rinominati (per esempio `test_own_account_edits_bulk_sales.py`, `test_schema_bottling_sian_byproducts.py`, `stock_helpers.py`, `own_account_helpers.py`), e oggi il comando `B8-2` non trova niente. Un file nuovo con un nome di storia è un rilievo | comando `B8-2` (sotto) | Tutti i test del file riguardano un'area che ha già il suo file | Un file che mescola aree: si divide per area, non si sposta in blocco | Sposta i test nel file della funzione, uno per uno, mantenendo il numero raccolto (comando `B8-3` (sotto) prima e dopo) | ALTA |
| Due test che verificano lo stesso modo di guasto | Lettura: stesso setup, stesso ramo, stesso assert | Per entrambi, la stessa mutazione li fa cadere | Permutazioni che arrivano a rami diversi | Tieni quello con l'assert più preciso. Riporta il numero di test raccolti prima e dopo | MEDIA |

Comandi della tabella:
```bash
# B8-1
git grep -nE "assert [a-z_.\[\]\"']+ is not None$|assert len\(.*\) > 0$|assert isinstance\(" -- "$P/tests/*.py"
# B8-2
ls $P/tests | grep -E "wave|fix_round|_fixes|final_review|seams|hfd_"
# B8-3
pytest --collect-only -q | tail -1
```

---

## Ruff come rilevatore (effimero, senza toccare `pyproject.toml`)
`ruff 0.17.8` via `uvx`. `--select` sostituisce le regole del progetto solo per questa esecuzione. `--statistics` dà i conteggi, `--output-format concise` l'elenco.

```bash
# produzione (395 segnalazioni su 3d385a0)
uvx ruff check --no-cache --exit-zero --statistics --extend-exclude 'oilmill/tests' \
  --select BLE,E722,S110,S112,TRY203,TRY300,TRY400,TRY401,ERA,ARG,RET,PIE,PGH,RUF100,DJ,T20,G,FBT001,SIM105 \
  apps/backend/oilmill
# test
uvx ruff check --no-cache --exit-zero --statistics --select PT011,PT017,PT018,ARG,BLE,RUF100 apps/backend/oilmill/tests
```

| Regola | Cosa trova | Nel contesto | Su `3d385a0` |
|---|---|---|---|
| `BLE001` | `except Exception` / `BaseException` | B5. Separa i voluti (pubblicazione, bilancia, throttling) dagli altri | 17 prod, 4 test |
| `E722`, `S110`, `S112` | `except:` nudo, `try/except/pass`, `try/except/continue` | B5 | 1 + 1 |
| `TRY203` | `except` che rilancia e basta | B5: togli l'handler | 0 |
| `TRY400` | `logger.error` dentro un `except` invece di `logger.exception` | Perde lo stack trace | 10 |
| `TRY300`, `TRY401` | `return` nel `try`, eccezione ripetuta nel messaggio di log | Chiarezza | 2, 0 |
| `ERA001` | Codice commentato | B1 | 3 |
| `ARG001`, `ARG002`, `ARG005` | Parametri non usati | `ARG002` è quasi tutto rumore (firme di view: `request`, `pk`): guarda solo `ARG001` nei servizi (36 in prod), i parametri morti | 36, 205, 3 |
| `RET501`, `RET504`, `RET506` | `return None` esplicito, assegnazione inutile prima del return, `else` dopo `raise` | Pulizia meccanica, rischio nullo | 25, 4, 1 |
| `PIE808`, `PIE810` | `range(0, n)`, `startswith` ripetuti | Pulizia | 1, 1 |
| `PGH003`, `PGH004`, `RUF100` | `type: ignore` e `noqa` generici o superflui | B1 | 0, 0, 17 |
| `DJ008` | Modello senza `__str__` | Utile solo per l'admin; non è slop, non va nel report salvo richiesta | 29 |
| `T20` | `print` | Nei management command è voluto (`self.stdout.write` è meglio) | 0 |
| `G004` | f-string nei log | Formattazione eseguita anche se il livello è spento; i dati personali finiscono nel log più facilmente | 24 |
| `FBT001` | Booleano posizionale | Rendilo keyword-only | 7 |
| `SIM105` | `try/except/pass` sostituibile con `contextlib.suppress` | Solo dopo aver deciso che l'except è voluto | 7 |
| `PT011` | `pytest.raises` troppo largo | B8 | 12 |
| `PT018` | Assert composti | Nei test di questo progetto è rumore stilistico (1.204): non riportarlo | — |

Le correzioni automatiche (`--fix`) **non** si usano nella caccia: la skill non modifica codice. In un refactoring si applicano solo `RET501`, `RET504`, `RET506`, `PIE808` e `RUF100`, una regola per commit.

## Strumenti
- `bash .claude/skills/caccia-slop/scripts/misura_backend.sh [--test] [percorsi]`: tabella delle misure (prosa, storia, `except`, classi d'errore, helper ripetuti, paginazioni a mano, `getattr` con default, `noqa`, `detail` con norme o lunghi) e i 15 file con più prosa.
- `python3 .claude/skills/caccia-slop/scripts/duplicati_ast.py [percorsi] [--normalizza] [--stringhe] [--classi] [--min-righe N] [--test] [--json]`: gruppi di duplicati per AST.
- La pipeline vulture di B4.
- Test che asseriscono solo lo status (B8):
  ```bash
  python3 - <<'EOF'
  import ast, pathlib
  for p in sorted(pathlib.Path("apps/backend/oilmill/tests").glob("test_*.py")):
      for f in ast.walk(ast.parse(p.read_text())):
          if isinstance(f, ast.FunctionDef) and f.name.startswith("test_"):
              asserts = [a for a in ast.walk(f) if isinstance(a, ast.Assert)]
              if asserts and all("status_code" in ast.unparse(a.test) for a in asserts):
                  print(f"{p}:{f.lineno} {f.name}")
  EOF
  ```
- Confini dell'architettura: il contratto import-linter proposto è nella skill `refactor-sicuro` (`importlinter.ini`). Su `66da5a92` ha 1 contratto rispettato e 3 violati da due import, `permissions.py:40` → `views.common` e `models.py:364` → `services.numbering`; `services/customers.py:42` → `serializers` è un'eccezione dichiarata.

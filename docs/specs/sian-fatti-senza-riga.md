# Registro SIAN: i fatti senza riga da registrare a mano

Stato: specifica di lavoro, 30/12/2026, da `main` 66da5a92. Nasce dall'analisi funzionale:
[UC-SIA-04](../analisi-funzionale/casi-uso/sian/UC-SIA-04-invio-esiti-rettifiche.md) D5, R40 e X9, e
[UC-SIA-02](../analisi-funzionale/casi-uso/sian/UC-SIA-02-rivedere-confermare.md) R50.
Il SIAN ufficiale è in pausa per il titolare, ma questa funzione serve anche senza invii, per tenere il registro allineato al portale.

## 1. Il problema
«Registrata a mano sul portale» lega a un fatto del gestionale un'operazione che l'ufficio ha già scritto sul portale SIAN. Oggi si arriva al fatto in due modi:
- dalla riga del registro, che passa la chiave del fatto (`SianOperationFlyout`, `sourceKey` e `sourceLabel`);
- dalla «Riconciliazione», solo per le moliture senza riga (`MILLING_WITHOUT_SIAN`, `services/reconciliation_sian.py`).

In tutti gli altri casi si usa «Registra a mano» › «Su un fatto del gestionale» della pagina, e si **scrive a mano la chiave interna** (`batch:12:T0A`, `movement:…`). La si copia dal dettaglio di una riga dello stesso fatto (6e3ca051). Restano senza una pagina i fatti che la riga non può registrare, cioè quelli per cui `review.record_manual` crea una riga nuova (`creating`):
1. **nessuna riga**: il fatto non ha mai avuto bozze, per esempio perché è nato con il SIAN spento, o è stato tolto da una riapertura;
2. **ultima riga scartata o respinta** (`cancelled`, `rejected`): `bodies.actions_of` non dà azioni, quindi niente «Registrata a mano»;
3. **ultima riga inviata come annullamento** (`action == CANCEL` in `SENT_STATUSES`): anche qui nessuna azione sulla riga.

«Ricrea bozze» (`register.rebuild`, solo ADMINS) copre il caso 1, ma crea bozze da inviare: non registra un'operazione già fatta sul portale.

## 2. La regola da implementare
**R-a · L'elenco.** Nel «Registro SIAN» una nuova vista «Fatti senza riga» elenca i fatti del gestionale nei casi 1-3. Sono i fatti che `register._fact_keys(since=…, policy=…)` produce:
- con `sources.spec_for(key)` non nullo, quindi senza le `declass:` che non servono;
- dalla `sian_registry_start_date` in poi, come «Ricrea bozze»;
- mai le chiavi `manual:`;
- mai un fatto con una riga aperta (`OPEN_STATUSES`) o inviata e non annullata: quella si registra dalla sua riga.

Per ogni fatto la vista mostra:
- il fatto a parole, come la «Sorgente» della riga (per esempio «Molitura #12 (T0A) della partita 8 · 2026/2027»), con «Apri» verso il fatto;
- la data del fatto, il codice dell'operazione che produrrebbe, il soggetto (cliente o frantoio), la botte e i kg;
- il motivo: «Nessuna riga», «Riga scartata», «Riga respinta», «Annullata al SIAN».

Il periodo iniziale è la campagna corrente; si filtra per periodo, tipo di fatto e motivo; l'ordine segue la data del fatto (`sources.order_key`). È a pagine dal server.

**R-b · Chi la vede.** Chi legge il registro: `sian.read` (STAFF). Nessun dato personale oltre a quelli che la riga del registro già mostra a STAFF.

**R-c · Le azioni**, per ogni fatto:
- «Registrata a mano»: per chi ha `sian.confirm` (`policy_roles("sian_confirm_roles")`), come dalla riga. Apre `SianManualModal` con `sourceKey` e `sourceLabel` già scritti e non modificabili: chiede solo numero SIAN, data e motivo;
- «Crea la bozza»: solo per i casi 1 e 3 e per chi ha `sian.rebuild` (ADMINS). È `register.sync` su quella chiave sola, come «Ricrea bozze» limitato a un fatto.

**R-d · «Registra a mano» della pagina** (scelta provvisoria). «Su un fatto del gestionale» non chiede più di scrivere la chiave. Si sceglie il fatto con un campo di ricerca sui fatti di R-a, che mostra il fatto a parole. «Senza un fatto del gestionale» non cambia. L'API `POST /sian/operations/manual/` resta com'è, con `source_key` nel corpo.

## 3. Contratto
- Nuovo `GET /api/v1/sian/facts-without-line/?since=&until=&kind=&reason=&page=&page_size=`, permesso `roles_required(*STAFF)` in `views/sian.py`.
  - Risposta paginata come le altre liste: `{source_key, source, reason, occurred_at, code, customer, tank, oil_kg}`.
  - `reason` vale `none`, `discarded`, `rejected` o `cancelled_at_sian`.
  - `source` ha la stessa forma di `bodies.source_body`. Per averla identica, costruisci una riga **non salvata** dalla spec con `register._new_line(spec, actor=None)`, che non salva, come fa `fresh_copy`, e passala a `source_body` e ai campi di `bodies`.
  - `customer` ha la stessa forma della riga del registro.
- «Crea la bozza»: `POST /api/v1/sian/operations/rebuild/` con un nuovo parametro facoltativo `source_key`, che crea solo quella. Contratto compatibile, audit `sian.rebuilt` come oggi.
- Sola lettura per la vista: nessun audit. Le azioni hanno già il loro (`sian.manual_recorded`, `sian.rebuilt`, `sian.draft_created`).
- Prestazioni:
  - calcola `_fact_keys` per il periodo, togli le chiavi presenti con una sola query;
  - chiama `spec_for` solo per le chiavi rimaste;
  - i fatti di una campagna con migliaia di moliture devono stare sotto 1 s su Postgres, con un test che conta le query.

## 4. Interfaccia
- In `SianRegistryPage` la vista è una scheda, o un filtro «Fatti senza riga» accanto agli stati, con `DataTable`, `ErrorAlert` e `data-test-subj` su righe e azioni (`sian-facts-*`).
- Testi con `t()`, chiavi in `it` e `en` (`sian.facts.*`). Titolo e una riga di descrizione al massimo; la spiegazione va nel manuale.
- Il campo di R-d usa la stessa API, con ricerca e pagine, e mostra il fatto con `sourceKeyText` o con la `source` della risposta.

## 5. Criteri di accettazione
1. Un fatto di ciascun caso 1-3 compare con il motivo giusto. Non compaiono:
   - un fatto con una riga aperta;
   - uno inviato e non annullato;
   - una chiave `manual:`;
   - un fatto prima della data di inizio del registro;
   - una `declass:` senza spec.
2. Il fatto a parole della vista è uguale alla «Sorgente» della riga che lo stesso fatto avrebbe (test sulla stessa `source`).
3. «Registrata a mano» dalla vista fa nascere la riga «Acquisita». Il fatto esce dall'elenco, e la registrazione resta nel «Registro attività» con il motivo.
4. «Crea la bozza» crea una sola bozza, idempotente come `rebuild`: con un secondo clic non nasce nulla.
5. Matrice dei permessi: viewer e tablet hanno 403 sulla lista. L'ufficio legge sempre. L'ufficio registra a mano solo se `sian_confirm_roles` lo consente. Solo ADMINS creano la bozza.
6. R-d: da «Registra a mano» della pagina non si scrive più nessuna chiave. Un E2E sceglie un fatto e lo registra.
7. Concorrenza: due «Registrata a mano» sullo stesso fatto finiscono con una riga sola e un `409 concurrent_change`, grazie al lock di `record_manual`, che resta l'unico punto di scrittura.

## 6. Da aggiornare dopo
- UC-SIA-04: R40 riscritta («si sceglie il fatto», non più «si scrive la chiave»), una regola nuova per la vista, X9 risolta, D5 sostituita da una domanda di conferma di R-d per Amministrazione.
- UC-SIA-02 R50: la chiave copiabile resta utile, oppure si toglie se R-d la rende superflua (da decidere con l'implementazione).
- Il manuale: `funzioni/sian/invio.md`.

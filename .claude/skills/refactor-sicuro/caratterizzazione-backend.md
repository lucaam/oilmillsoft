# Test di caratterizzazione: backend

Un test di caratterizzazione fissa cosa fa il codice **oggi**, prima di un refactoring. Non dimostra che il comportamento sia giusto: rileva quando cambia. Ogni differenza la decide una persona, non il test.

## Dove e come
- Nel file di test della funzione (`oilmill/tests/test_<area>.py`), mai in un file nuovo per ondata o per giro di correzione.
- pytest-django e factory_boy su **Postgres**: niente SQLite, niente mock dell'ORM o dei servizi del progetto.
- Helper già pronti (non riscriverli):
  - `oilmill/tests/factories.py`: le factory (`UserFactory(role=...)`, clienti, pesate, partite, ...);
  - `stock_helpers.login(client, role)` (con `None` dà un client anonimo), `post`, `put`, `patch` con il JSON;
  - `sian_helpers.setup_time(monkeypatch)`: fissa l'orologio (`NOW`) e semina soglie e codici SIAN; `sian_helpers.login`, `producer()`, `complete(...)`;
  - `lock_helpers.interleave(monkeypatch, leader, follower, refusals=...)`: due servizi in due thread sotto i loro lock, senza sleep;
  - gli altri `*_helpers.py` dell'area, che si chiamano come l'area: `own_account_`, `retail_`, `cooperative_`, `label_`, `pomace_`, `bottling_`, `quality_`, `credit_`, `einvoice_`, `push_`.
- Orologio: congelalo quando il risultato dipende dalla data (campagna dal 1/7 al 30/6, termini SIAN di 6 giorni, mezzanotte in Europe/Rome). Nelle factory si scrive `factory.LazyFunction(lambda: timezone.now())`, così la patch vale.

## Cosa fissare di una risposta API
1. **Status e `code`**: `assert (r.status_code, r.json()["code"]) == (409, "lot_has_ddt")`.
2. **Campi extra dell'errore** (ids, kg come stringhe): `assert r.json()["available_units"] == 12`.
3. **Il corpo di successo**, normalizzato: ids e istanti sostituiti, decimali come stringhe letterali.
4. **L'effetto sul database**: righe create, stato cambiato, e anche **niente** cambiato nei rifiuti.
5. **L'audit**: `AuditEvent` con `event_type`, attore e chiavi del payload.
6. **La pubblicazione**: gli eventi inviati dopo il commit.
7. **Le query**, per le liste: un numero che non cresce con le righe.

**Non** fissare il testo del `detail`: la pulizia in corso lo accorcia per decisione presa. Fissa il `code`.

## Esempi

Corpo normalizzato (attesi letterali, controllati a mano prima di committare):
```python
VOLATILI = {"id", "created_at", "updated_at", "performed_at", "lot_code"}

def normalizza(valore):
    if isinstance(valore, dict):
        return {k: ("<v>" if k in VOLATILI or k.endswith("_id") else normalizza(v)) for k, v in valore.items()}
    if isinstance(valore, list):
        return [normalizza(v) for v in valore]
    return valore


def test_tl_run_risposta_attuale(client, monkeypatch):
    setup_time(monkeypatch)
    ...
    r = post(login(client, R.ROLE_OFFICE), f"{TL_ORDERS}{order.id}/runs/", body)
    assert r.status_code == 201
    assert normalizza(r.json()) == {
        "id": "<v>", "operation": "TL", "bulk_kg": "137.40", "liters_obtained": "150.00",
        "density_implied": "0.9160", "warnings": [], ...
    }
```
Il cambio che lo farebbe fallire: una quantizzazione diversa dei litri, la densità calcolata in float, un campo tolto.

Rifiuto senza effetti:
```python
def test_ddt_oltre_il_saldo_non_scrive_niente(client):
    prima = DeliveryNote.objects.count()
    r = post(login(client, R.ROLE_OFFICE), "/api/v1/delivery-notes/", corpo_oltre_saldo)
    assert (r.status_code, r.json()["code"]) == (409, "ddt_exceeds_lot")
    assert DeliveryNote.objects.count() == prima
    assert not AuditEvent.objects.filter(event_type="ddt.issued").exists()
```

Permessi: un test parametrizzato per ruolo, con lo status **e** l'assenza di effetti:
```python
@pytest.mark.parametrize("role, status", [(R.ROLE_OFFICE, 201), (R.ROLE_TABLET, 403), (R.ROLE_VIEWER, 403), (None, 403)])
def test_chi_puo_registrare(client, role, status): ...
```
Con l'autenticazione di default (`SessionAuthentication`, `config/settings.py`) un anonimo riceve 403, non 401; le viste dei dispositivi (`oilmill/device_auth.py`, header `Device`) rispondono 401. Fissa lo status che il codice dà oggi.

Pubblicazione dopo il commit (modello: `test_queue_events.py`, fixture `sent`):
```python
def test_pubblica_dopo_il_commit(tablet, sent, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        ...
    assert sent == [("operations", {
        "event": "queue.updated", "id": ticket.id, "queue_number": ticket.queue_number, "status": "milling",
        "updated_at": sent[0][1]["updated_at"], "actor_id": tablet.user.id, "batch_id": batch.id,
    })]
    assert "Abbracciavento" not in json.dumps(sent)  # il cognome del cliente creato dal test: niente dati personali nei payload
```

Budget di query, per non peggiorare gli N+1 (modello: `test_campaign_stats.py::test_every_endpoint_stays_within_its_query_budget`):
```python
def test_lista_query_costanti(client, django_assert_max_num_queries):
    crea_righe(1)
    with django_assert_max_num_queries(12):
        client.get(URL)
    crea_righe(20)
    with django_assert_max_num_queries(12):
        client.get(URL)
```
Il numero si misura sul codice vecchio, non si inventa. Un refactoring non lo alza.

Ordine dei lock (modello: `test_lock_order_payments.py`), solo se il refactoring sposta un lock:
```python
@pytest.mark.django_db(transaction=True)
def test_stesso_primo_lock(monkeypatch):
    result = interleave(monkeypatch, leader, follower, refusals=(pomace.PomaceError,))
    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result
```

## Esecuzione
```bash
docker compose --progress quiet -p oilmill-<nome>-test --profile test run --rm -T backend-test \
  pytest -q -p no:cacheprovider oilmill/tests/test_<area>.py -k "<nome>"
```
- Il test di caratterizzazione è verde sul codice vecchio. Se è rosso, hai fissato un comportamento sbagliato: rileggi l'output reale.
- Prova una mutazione della riga che dichiari di fissare (skill `mutazioni`): deve farlo fallire.
- Quando il refactoring è finito, un test di caratterizzazione che descrive un comportamento voluto resta come test normale (rinominalo per il comportamento). Uno che fissa un dettaglio accidentale si toglie, nello stesso pacchetto, dichiarandolo nel report.

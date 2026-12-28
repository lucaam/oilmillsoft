# Spezzare un modulo grande del backend

`models.py` (circa 7.500 righe, 120 modelli) e i servizi oltre le 1.500 righe (`compliance`, `purchases`, `credits`, `booking`, `cooperative_settlement`, `sian/sources`) si dividono solo come passo dedicato, uno per volta, dopo le pulizie per area: la decisione è dell'integratore. Il metodo è la parallel change. Si sposta il codice, il vecchio percorso d'import resta valido con una riesportazione dal package, e i chiamanti non cambiano. Tutto a comportamento e a schema invariati.

## Regola di ferro
```
Uno split non cambia lo schema, il contratto né il comportamento.
makemigrations --check resta pulito a ogni commit, e i test dei lock e delle patch
continuano a colpire il codice che girava prima.
```

## `models.py` → package `oilmill/models/`
1. **Primo commit, spostamento**: `mkdir -p apps/backend/oilmill/models && git mv apps/backend/oilmill/models.py apps/backend/oilmill/models/__init__.py`. `git mv` non crea la cartella.
   - Nello stesso commit **aggiungi un punto a ogni import relativo** del file, anche a quelli dentro le funzioni: il modulo è sceso di un livello. Per esempio `from .services.numbering import ...` diventa `from ..services.numbering import ...`. È l'unica modifica ammessa, così `git log --follow` e `blame` restano utili.
   - Gli import pigri falliscono solo quando la funzione gira: `makemigrations --check` e `check` restano verdi anche se sono rotti. Cercali con `grep -nE '^\s+from \.' <file>` e lancia la suite completa.
   - Verifica con `makemigrations --check --dry-run`, `python -c "import django; django.setup(); import oilmill.models"` (nel container) e la suite.
2. **Commit successivi, un dominio per commit**: sposta un gruppo di modelli in `oilmill/models/<dominio>.py` (es. `bottling.py`, `sian.py`), poi riesportali da `__init__.py` con import espliciti (`from .bottling import BottlingOrder, BottlingRun`), mai con `import *`.
   - Django trova i modelli solo se `oilmill.models` li importa: un modello non riesportato sparisce dal registro, e `makemigrations` propone di cancellarlo.
   - L'`app_label` resta `oilmill` da sé, perché il modulo sta dentro l'app. Non aggiungere `app_label` né `db_table` nei `Meta`.
   - Nello stesso commit del movimento non cambiare il corpo delle classi: niente rinomine, riordini di campi o nuove `Meta`.
3. **Percorsi usati dalle migrazioni**: le migrazioni già committate importano simboli per percorso e **devono continuare a trovarli**. Oggi sono:
   - `oilmill.models.validate_http_url` (`0057_sso_identity`);
   - `oilmill.models.validate_iban` (`0092_g0_einvoicing`).

   `0047_default_notification_preferences` cita `notification_prefs.DEFAULT_PREFERENCES` solo in un commento: ne contiene una copia e non lo importa.

   Verifica l'elenco prima di cominciare:
   ```bash
   grep -hE "^[^#]*oilmill\.[a-z_]+\.[A-Za-z_]+" apps/backend/oilmill/migrations/*.py | grep -oE "oilmill\.[a-z_.]+[A-Za-z_]+" | sort -u   # i commenti esclusi
   grep -lE "^import oilmill|^from oilmill" apps/backend/oilmill/migrations/*.py
   ```
   Le migrazioni non si modificano mai: si tiene il simbolo importabile dal vecchio percorso, per sempre.
4. **Import circolari**: `models.py` importa già dei servizi dentro le funzioni (per esempio `services.numbering`, una violazione nota del contratto import-linter). Lascia questi import pigri dove sono: non spostarli in testa al modulo durante lo split.
5. **Controlli a ogni commit**:
   - `makemigrations --check --dry-run` pulito;
   - `python manage.py check`;
   - la suite completa (`/verifica backend`);
   - il dump di `contratto-api` uguale a quello della base.

## Servizio → package `oilmill/services/<area>/`
1. Primo commit: `mkdir -p apps/backend/oilmill/services/<area> && git mv apps/backend/oilmill/services/<area>.py apps/backend/oilmill/services/<area>/__init__.py`. Come per `models.py`, aggiungi un punto a ogni import relativo, pigri compresi: `from ..models import X` diventa `from ...models import X`. Oggi gli import relativi sono 9 in `compliance.py`, 29 in `purchases.py`, 9 in `credits.py`, 14 in `booking.py`, 28 in `cooperative_settlement.py` e 21 in `sian/sources.py`. Verifica con `python -c "import django; django.setup(); import oilmill.services.<area>"` nel container e con la suite.
2. Poi un gruppo di funzioni per commit in `services/<area>/<parte>.py`, riesportato da `__init__.py`. I chiamanti (`from oilmill.services import credits` e poi `credits.record_payment(...)`) non cambiano.
3. **Patch e lock dei test**. È il punto in cui uno split rompe i test senza farli fallire. I test agganciano le funzioni per attributo di modulo:
   - `interleave()` di `oilmill/tests/lock_helpers.py` riceve punti come `(credits, "lock_customer")` (26 occorrenze in 6 file di test), `(stock, "lock_tanks")`, `(pomace, "lock_ledger")`, `(queue_service, "lock_capacity")`;
   - `monkeypatch.setattr(<modulo>, "<nome>", ...)` su `timezone`, `realtime`, `signals`, `sian_hooks`, `pdf`, `compliance` e altri, e `monkeypatch.setattr("oilmill.services.<area>.<nome>", ...)`.

   Una patch sul package intercetta solo chi chiama **attraverso il package** (`credits.lock_customer(...)`). Un sottomodulo che fa `from .locks import lock_customer` e chiama `lock_customer(...)` scavalca la patch. Il test di deadlock smette di interporsi, e può passare senza verificare niente.
   - Prima di spostare, elenca le patch e i punti che riguardano l'area:
     ```bash
     git grep -nE "\((<area>|<alias>), \"[a-z_]+\"\)|monkeypatch\.setattr\((<area>|<alias>), |oilmill\.services\.<area>\." -- apps/backend/oilmill/tests
     ```
   - Dentro il package chiama le funzioni agganciate dai test passando dal package (`from oilmill.services import credits as _credits` e `_credits.lock_customer(...)`), oppure sposta il bersaglio della patch nel modulo dove il nome viene letto, nello stesso commit. Nel report scrivi quale delle due.
   - Dopo ogni commit lancia i test dei lock e delle gare (`-k "lock or race or interleave or deadlock"` più i file `*_races.py` e `*_lock_order.py`). Controlla che gli `overlap` attesi (`"both_locked"`, `"follower_waiting"`) siano ancora quelli: un `overlap` a `None` vuol dire che il punto non viene più raggiunto.
4. Gli usi per stringa non li trova un IDE. Cercali con `git grep`: task Celery per nome, `getattr(module, "...")`, percorsi in `settings.py` (`"oilmill.tasks..."`, `LOGGING`, `CELERY_BEAT_SCHEDULE`).

## Le riesportazioni restano
- `models/__init__.py` riesporta tutti i modelli **per sempre**: Django trova i modelli solo così, e le migrazioni importano `oilmill.models.<simbolo>`.
- L'`__init__.py` di un servizio diviso è la sua interfaccia: i chiamanti continuano a scrivere `from oilmill.services import credits` e `credits.<funzione>(...)`, e le riesportazioni restano.
- Si tolgono solo gli alias temporanei creati durante lo spostamento (un vecchio nome di funzione tenuto per i chiamanti), quando nessun chiamante li usa più.

## Stop
- `makemigrations` propone una migrazione: un modello non è riesportato, o una `Meta` è cambiata. Non generarla: correggi lo split.
- Un test dei lock cambia esito o `overlap`: fermati e capisci quale patch non colpisce più.
- Serve cambiare un percorso usato da una migrazione: non si fa.

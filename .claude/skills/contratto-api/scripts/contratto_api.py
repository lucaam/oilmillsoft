"""Fotografia del contratto HTTP e websocket del backend di OilMillSoft, e confronto fra due fotografie.

Dump (dentro il container del backend, che ha Django; lo script arriva da stdin):
    docker compose -p <progetto> --profile test run --rm --no-deps -T backend-test \
        python - < contratto_api.py > contratto.json

Confronto (sull'host, solo libreria standard):
    python3 contratto_api.py confronta base.json testa.json      # exit 1 se ci sono differenze

Il dump contiene, per ogni URL e metodo HTTP: vista, action, permission_classes (con ruoli,
capability, campo di politica o scope del dispositivo), throttle, paginazione, serializer con i
campi (tipo, read_only, write_only, required). Contiene anche le rotte websocket e l'insieme dei
`code` d'errore che compaiono nei sorgenti, con gli status noti. Non contiene numeri di riga: un
refactoring che sposta il codice non cambia il dump.
"""

import ast
import json
import os
import sys
from pathlib import Path

DUMP_MARK = "contratto_api/1"
CODE_SHAPE = __import__("re").compile(r"^[a-z][a-z0-9_]{2,}$")


# ───────────────────────────── confronto (host) ─────────────────────────────

def _flat(prefix, value, out):
    if isinstance(value, dict):
        for key in sorted(value):
            _flat(f"{prefix}.{key}" if prefix else str(key), value[key], out)
    else:
        out[prefix] = value


def compare(base_file, head_file):
    base = json.loads(Path(base_file).read_text(encoding="utf-8"))
    head = json.loads(Path(head_file).read_text(encoding="utf-8"))
    differences = 0
    for section in ("endpoint", "websocket"):
        old, new = base.get(section, {}), head.get(section, {})
        for key in sorted(set(old) - set(new)):
            print(f"RIMOSSO   {section} {key}")
            differences += 1
        for key in sorted(set(new) - set(old)):
            print(f"AGGIUNTO  {section} {key}")
            differences += 1
        for key in sorted(set(old) & set(new)):
            a, b = {}, {}
            _flat("", old[key], a)
            _flat("", new[key], b)
            for field in sorted(set(a) | set(b)):
                if a.get(field) != b.get(field):
                    print(f"CAMBIATO  {section} {key} :: {field}: {json.dumps(a.get(field), ensure_ascii=False)}"
                          f" -> {json.dumps(b.get(field), ensure_ascii=False)}")
                    differences += 1
    old_codes, new_codes = base.get("codici_errore", {}), head.get("codici_errore", {})
    for code in sorted(set(old_codes) - set(new_codes)):
        print(f"RIMOSSO   code {code} (status {old_codes[code]['status']})")
        differences += 1
    for code in sorted(set(new_codes) - set(old_codes)):
        print(f"AGGIUNTO  code {code} (status {new_codes[code]['status']})")
        differences += 1
    for code in sorted(set(old_codes) & set(new_codes)):
        if old_codes[code]["status"] != new_codes[code]["status"]:
            print(f"CAMBIATO  code {code}: status {old_codes[code]['status']} -> {new_codes[code]['status']}")
            differences += 1
    print(f"# differenze: {differences}", file=sys.stderr)
    return 1 if differences else 0


# ───────────────────────────── codici d'errore (AST) ─────────────────────────────

def error_codes(root):
    """{code: {"status": [..], "occorrenze": n}} dai sorgenti di oilmill/ (senza test e migrazioni):
    `code=` nelle chiamate, la chiave "code" nei dict letterali, `code`/`default_code` di classe,
    il secondo argomento posizionale delle classi *Error(status, code, ...)."""
    codes = {}

    def add(code, status=None):
        if not CODE_SHAPE.match(code):  # un messaggio o un codice SIAN ("C4"), non un code d'errore
            return
        entry = codes.setdefault(code, {"status": set(), "occorrenze": 0})
        entry["occorrenze"] += 1
        if isinstance(status, int):
            entry["status"].add(status)

    for path in sorted(Path(root).rglob("*.py")):
        parts = set(path.parts)
        if "migrations" in parts or "tests" in parts:
            continue
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"))
        except SyntaxError:
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                callee = ast.unparse(node.func).split(".")[-1]
                status = None
                if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, int):
                    status = node.args[0].value
                for kw in node.keywords:
                    if kw.arg == "status" and isinstance(kw.value, ast.Constant):
                        status = kw.value.value
                for kw in node.keywords:
                    if kw.arg == "code" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                        add(kw.value.value, status)
                if callee.endswith("Error") and len(node.args) >= 2:
                    arg = node.args[1]
                    if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                        add(arg.value, status)
            elif isinstance(node, ast.Dict):
                for key, value in zip(node.keys, node.values):
                    if (isinstance(key, ast.Constant) and key.value == "code"
                            and isinstance(value, ast.Constant) and isinstance(value.value, str)):
                        add(value.value)
            elif isinstance(node, ast.ClassDef):
                for stmt in node.body:
                    if isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Constant) \
                            and isinstance(stmt.value.value, str):
                        for target in stmt.targets:
                            if isinstance(target, ast.Name) and target.id in ("code", "default_code"):
                                add(stmt.value.value)
    return {code: {"status": sorted(v["status"]), "occorrenze": v["occorrenze"]} for code, v in sorted(codes.items())}


# ───────────────────────────── dump (Django) ─────────────────────────────

def describe_class(cls):
    """Nome più gli attributi di configurazione definiti sulla classe stessa (ruoli, capability,
    campo di politica, scope), così due permessi generati dalla stessa fabbrica si distinguono."""
    if cls is None:
        return None
    attrs = {}
    for klass in reversed(cls.__mro__):
        for key, value in vars(klass).items():
            if key.startswith("_") or callable(value) or key in ("message", "code"):
                continue
            if isinstance(value, (str, int, bool, tuple, list, frozenset)) and klass.__module__.startswith("oilmill"):
                attrs[key] = sorted(value) if isinstance(value, (tuple, list, frozenset)) else value
    name = f"{cls.__module__}.{cls.__qualname__}" if not cls.__module__.startswith("oilmill.permissions") else cls.__name__
    return {"classe": name, **attrs} if attrs else name


def describe_serializer(serializer_class, context):
    if serializer_class is None:
        return None
    result = {"classe": f"{serializer_class.__module__}.{serializer_class.__qualname__}"}
    try:
        fields = serializer_class(context=context).fields
    except Exception as exc:  # noqa: BLE001 - un serializer che vuole altro contesto: lo si segnala
        result["errore"] = type(exc).__name__
        return result
    result["campi"] = {
        name: {"tipo": type(field).__name__, "read_only": bool(field.read_only),
               "write_only": bool(field.write_only), "required": bool(getattr(field, "required", False))}
        for name, field in fields.items()
    }
    return result


def dump():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings_test")
    import django

    django.setup()
    from django.contrib.auth.models import AnonymousUser
    from django.urls import URLPattern, URLResolver, get_resolver
    from rest_framework.request import Request
    from rest_framework.test import APIRequestFactory
    from rest_framework.views import APIView

    factory = APIRequestFactory()
    endpoints = {}

    def walk(patterns, prefix=""):
        for entry in patterns:
            if isinstance(entry, URLResolver):
                walk(entry.url_patterns, prefix + str(entry.pattern))
            elif isinstance(entry, URLPattern):
                record(prefix + str(entry.pattern), entry)

    def record(route, entry):
        callback = entry.callback
        cls = getattr(callback, "cls", None) or getattr(callback, "view_class", None)
        actions = getattr(callback, "actions", None)
        initkwargs = getattr(callback, "initkwargs", {}) or {}
        if cls is None:
            endpoints[route] = {"vista": f"{callback.__module__}.{callback.__qualname__}", "nome": entry.name}
            return
        if actions:
            methods = dict(actions)
        else:
            methods = {m: m for m in cls.http_method_names if m not in ("options", "head") and hasattr(cls, m)}
        description = {"vista": f"{cls.__module__}.{cls.__qualname__}", "nome": entry.name, "metodi": {}}
        if not issubclass(cls, APIView):
            description["metodi"] = {m: {} for m in methods}
            endpoints[route] = description
            return
        for method, action in sorted(methods.items()):
            view = cls(**initkwargs)
            view.action = action if actions else None
            view.args, view.kwargs, view.format_kwarg = (), {}, None
            django_request = getattr(factory, method if method in ("get", "post", "put", "patch", "delete") else "get")("/" + route)
            django_request.user = AnonymousUser()
            request = Request(django_request)
            view.request = request
            item = {"action": view.action}
            try:
                item["permessi"] = [describe_class(type(p)) for p in view.get_permissions()]
            except Exception as exc:  # noqa: BLE001
                item["permessi"] = [describe_class(p) for p in getattr(cls, "permission_classes", [])]
                item["permessi_note"] = f"get_permissions: {type(exc).__name__}"
            try:
                item["throttle"] = [describe_class(type(t)) for t in view.get_throttles()]
            except Exception:  # noqa: BLE001
                item["throttle"] = [describe_class(t) for t in getattr(cls, "throttle_classes", [])]
            item["paginazione"] = describe_class(getattr(cls, "pagination_class", None)) if getattr(cls, "pagination_class", None) else None
            serializer_class = None
            if hasattr(view, "get_serializer_class"):
                try:
                    serializer_class = view.get_serializer_class()
                except Exception:  # noqa: BLE001 - viste senza serializer_class
                    serializer_class = getattr(cls, "serializer_class", None)
            item["serializer"] = describe_serializer(serializer_class, {"request": request, "view": view})
            description["metodi"][method] = item
        endpoints[route] = description

    walk(get_resolver().url_patterns)

    websocket = {}
    try:
        from oilmill.routing import websocket_urlpatterns

        for entry in websocket_urlpatterns:
            consumer = getattr(entry.callback, "consumer_class", None) or entry.callback
            websocket[str(entry.pattern)] = {
                "consumer": f"{consumer.__module__}.{consumer.__qualname__}",
                "ruoli": sorted(getattr(consumer, "allowed_roles", ()) or ()),
            }
    except ImportError:
        pass

    from django.conf import settings

    contract = {
        "formato": DUMP_MARK,
        "endpoint": dict(sorted(endpoints.items())),
        "websocket": websocket,
        "codici_errore": error_codes(Path(settings.BASE_DIR) / "oilmill"),
    }
    json.dump(contract, sys.stdout, indent=1, ensure_ascii=False, default=str)
    sys.stdout.write("\n")
    metodi = sum(len(e.get("metodi", {})) for e in endpoints.values())
    print(f"# endpoint: {len(endpoints)}, metodi: {metodi}, websocket: {len(websocket)}, "
          f"code d'errore: {len(contract['codici_errore'])}", file=sys.stderr)


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "confronta":
        sys.exit(compare(sys.argv[2], sys.argv[3]))
    if len(sys.argv) >= 2 and sys.argv[1] in ("-h", "--help"):
        print(__doc__)
        sys.exit(0)
    dump()

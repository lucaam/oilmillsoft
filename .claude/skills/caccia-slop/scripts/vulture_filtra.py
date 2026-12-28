#!/usr/bin/env python3
"""Filtra l'output di vulture: separa i candidati davvero senza usi da quelli il cui nome compare
come stringa (tuple `fields` dei serializer, lookup `campo__x`, `getattr(obj, "x")`, `reverse("x")`,
campi JSON letti dal frontend o dagli E2E, handler Channels chiamati da `"type": "a.b"` → `a_b`).
Vulture non vede gli usi per stringa: quei candidati vanno verificati a mano, non cancellati.

    uvx vulture apps/backend/oilmill <whitelist> --min-confidence 60 \
        --exclude '*/migrations/*,*/tests/*' --ignore-decorators '@receiver,@shared_task,@action,@admin.*' \
      | python3 vulture_filtra.py [--radice <repo>] [--mostra-stringhe]

Stampa i candidati senza usi (uno per riga, come vulture), poi quelli usati solo dai test (oilmill/tests)
e, su stderr, il conteggio delle classi: senza usi, usati per stringa, usati solo dai test, hook del
framework (get_/validate_ dei serializer, metodi admin, sottoclassi di AppConfig e Command).
"""

import argparse
import ast
import re
import subprocess
import sys
from pathlib import Path

LINE = re.compile(r"^(?P<file>[^:]+):(?P<line>\d+): unused (?P<kind>\w+) '(?P<name>[^']+)' \((?P<conf>\d+)% confidence")
WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
JS_SOURCES = ("apps/web-ui/src", "tests/e2e")


def repo_root(start):
    out = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=start, capture_output=True, text=True)
    return Path(out.stdout.strip() or start)


def python_strings(paths):
    """Tutte le parole che compaiono dentro stringhe letterali dei file Python indicati."""
    words = set()
    for path in paths:
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        except (SyntaxError, UnicodeDecodeError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                for word in WORD.findall(node.value):
                    words.add(word)
                    for part in word.split("__"):  # lookup ORM: approved_by__isnull
                        words.add(part)
                if "." in node.value:  # Channels: "queue.event" → queue_event
                    words.add(node.value.replace(".", "_"))
    return words


FRAMEWORK_BASES = ("Serializer", "AppConfig", "ModelAdmin", "AdminSite", "Command", "Consumer", "BasePermission",
                   "Throttle", "Pagination", "Middleware", "Filter", "FilterSet", "Field")


def class_bases(path, cache={}):
    """{riga: (nome classe, nomi delle basi)} per ogni riga dentro una classe del file."""
    if path not in cache:
        lines = {}
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"))
        except (OSError, SyntaxError, UnicodeDecodeError):
            tree = ast.Module(body=[], type_ignores=[])
        for node in ast.walk(tree):
            if isinstance(node, ast.ClassDef):
                bases = [ast.unparse(base).split(".")[-1] for base in node.bases]
                for line in range(node.lineno, (node.end_lineno or node.lineno) + 1):
                    lines.setdefault(line, (node.name, bases))
                    if lines[line][0] != node.name and node.lineno > 0:
                        lines[line] = (node.name, bases)  # la classe più interna vince
        cache[path] = lines
    return cache[path]


def framework_hook(root, match):
    """Metodi che il framework chiama per nome di campo: get_<campo>/validate_<campo> dei serializer,
    le sottoclassi di AppConfig e Command, i metodi delle classi admin."""
    path = root / "apps/backend" / match["file"]
    if not path.exists():
        path = Path(match["file"])
    owner = class_bases(path).get(int(match["line"]))
    if match["kind"] == "class":
        tree_bases = []
        try:
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.ClassDef) and node.name == match["name"]:
                    tree_bases = [ast.unparse(base).split(".")[-1] for base in node.bases]
        except (OSError, SyntaxError):
            return False
        return any(base.endswith(("AppConfig", "Command", "Migration")) for base in tree_bases)
    if not owner:
        return False
    _, bases = owner
    name = match["name"]
    if any(base.endswith("Serializer") for base in bases) and name.startswith(("get_", "validate_")):
        return True
    return any(base.endswith(("ModelAdmin", "AdminSite", "TabularInline", "StackedInline")) for base in bases)


def method_field(name):
    """get_<campo> di una SerializerMethodField, validate_<campo> di DRF: il campo è citato per stringa."""
    for prefix in ("get_", "validate_"):
        if name.startswith(prefix):
            return name[len(prefix):]
    return None


def js_words(root):
    words = set()
    for base in JS_SOURCES:
        for path in (root / base).rglob("*"):
            if path.suffix in {".js", ".jsx", ".mjs"} and path.is_file():
                words.update(WORD.findall(path.read_text(encoding="utf-8", errors="ignore")))
    return words


def test_words(root):
    words = set()
    for path in (root / "apps/backend/oilmill/tests").rglob("*.py"):
        words.update(WORD.findall(path.read_text(encoding="utf-8", errors="ignore")))
    return words


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--radice", default=".", help="una cartella dentro il repository (default: .)")
    parser.add_argument("--mostra-stringhe", action="store_true", help="stampa anche i candidati usati per stringa")
    args = parser.parse_args()

    root = repo_root(Path(args.radice).resolve())
    backend = [p for p in (root / "apps/backend").rglob("*.py") if "/tests/" not in str(p) and "/migrations/" not in str(p)]
    strings = python_strings(backend)
    js = js_words(root)
    tests = test_words(root)

    dead, by_string, by_tests, hooks, other = [], [], [], [], []
    for raw in sys.stdin:
        raw = raw.rstrip("\n")
        match = LINE.match(raw)
        if not match:
            other.append(raw)
            continue
        name = match["name"]
        if framework_hook(root, match):
            hooks.append(raw)
        elif name in strings or name in js or method_field(name) in strings or method_field(name) in js:
            by_string.append(raw)
        elif name in tests:
            by_tests.append(raw)
        else:
            dead.append(raw)

    for raw in dead:
        print(raw)
    if args.mostra_stringhe and by_string:
        print("\n# usati per stringa (verifica a mano)")
        for raw in by_string:
            print(raw)
    if by_tests:
        print("\n# usati solo dai test (B4: codice di produzione che serve solo ai test?)")
        for raw in by_tests:
            print(raw)
    print(
        f"\n# senza usi: {len(dead)}; usati per stringa: {len(by_string)}; usati solo dai test: {len(by_tests)};"
        f" hook del framework: {len(hooks)}",
        file=sys.stderr,
    )
    for raw in other:
        print(raw, file=sys.stderr)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Trova funzioni, metodi e classi duplicati confrontando l'AST del corpo senza docstring.

    python3 duplicati_ast.py [percorsi...] [--test] [--normalizza] [--stringhe] [--classi]
                             [--min-righe N] [--json]

- Default: apps/backend/oilmill, esclusi migrations e test (--test li include).
- Funzioni top-level e metodi delle classi top-level. Il confronto usa firma + corpo, senza
  docstring e senza numeri di riga.
- --normalizza: rinomina parametri e variabili locali (v0, v1, ...), così due copie che
  differiscono solo per i nomi locali cadono nello stesso gruppo.
- --stringhe: sostituisce le costanti stringa con un segnaposto (stesso corpo, messaggio diverso).
  Attenzione: due funzioni che differiscono solo per il messaggio NON sono sempre fondibili
  (il messaggio è contratto se arriva al client).
- --classi: raggruppa anche le classi per l'insieme dei loro metodi (es. 32 classi d'errore con lo
  stesso __init__ e as_dict); con --stringhe ignora i messaggi di default.
Solo libreria standard. Stampa i gruppi con almeno 2 membri, ordinati per righe duplicate.
"""

import argparse
import ast
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path


def strip_docstring(body):
    if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
        return body[1:]
    return body


class Normalizer(ast.NodeTransformer):
    """Rinomina parametri e nomi assegnati localmente nell'ordine in cui compaiono."""

    def __init__(self, local_names, strings):
        self.mapping = {}
        self.local_names = local_names
        self.strings = strings

    def _name(self, name):
        if name not in self.local_names:
            return name
        return self.mapping.setdefault(name, f"v{len(self.mapping)}")

    def visit_arg(self, node):
        node.arg = self._name(node.arg)
        node.annotation = None
        return node

    def visit_Name(self, node):
        node.id = self._name(node.id)
        return node

    def visit_Constant(self, node):
        if self.strings and isinstance(node.value, str):
            return ast.copy_location(ast.Constant(value="<str>"), node)
        return node


def local_names(func):
    names = {a.arg for a in ast.walk(func.args) if isinstance(a, ast.arg)}
    for node in ast.walk(func):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            names.add(node.id)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            names.add(node.name)
    return names


def fingerprint(func, normalize, strings):
    clone = ast.parse(ast.unparse(func)).body[0]  # copia profonda indipendente
    clone.body = strip_docstring(clone.body)
    clone.decorator_list = []
    clone.returns = None
    if normalize or strings:
        names = local_names(clone) if normalize else set()
        clone = Normalizer(names, strings).visit(clone)
    payload = ast.dump(clone.args, annotate_fields=False) + "|" + "".join(
        ast.dump(stmt, annotate_fields=False) for stmt in clone.body
    )
    return hashlib.sha1(payload.encode()).hexdigest()


def body_lines(func):
    body = strip_docstring(func.body)
    if not body:
        return 0
    return body[-1].end_lineno - body[0].lineno + 1


def iter_files(paths, include_tests):
    for base in paths:
        base = Path(base)
        files = [base] if base.is_file() else sorted(base.rglob("*.py"))
        for path in files:
            parts = set(path.parts)
            if "migrations" in parts:
                continue
            if not include_tests and ("tests" in parts or path.name.startswith("test_")):
                continue
            yield path


def collect(paths, args):
    groups = defaultdict(list)
    class_groups = defaultdict(list)
    for path in iter_files(paths, args.test):
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        except (SyntaxError, UnicodeDecodeError) as exc:
            print(f"# salto {path}: {exc}", file=sys.stderr)
            continue
        for node in tree.body:
            funcs = []
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                funcs.append((node.name, node))
            elif isinstance(node, ast.ClassDef):
                methods = [n for n in node.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
                funcs.extend((f"{node.name}.{m.name}", m) for m in methods)
                if args.classi and methods:
                    key = "|".join(sorted(f"{m.name}:{fingerprint(m, args.normalizza, args.stringhe)}" for m in methods))
                    lines = sum(body_lines(m) for m in methods)
                    class_groups[key].append((str(path), node.lineno, node.name, lines))
            for name, func in funcs:
                lines = body_lines(func)
                if lines < args.min_righe:
                    continue
                groups[fingerprint(func, args.normalizza, args.stringhe)].append((str(path), func.lineno, name, lines))
    return groups, class_groups


def report(groups, kind):
    result = []
    for members in groups.values():
        if len(members) < 2:
            continue
        lines = members[0][3]
        result.append({"tipo": kind, "copie": len(members), "righe": lines, "duplicate": lines * (len(members) - 1),
                       "membri": [{"file": f, "riga": ln, "nome": n} for f, ln, n, _ in members]})
    return sorted(result, key=lambda g: (-g["duplicate"], -g["copie"]))


def main():
    parser = argparse.ArgumentParser(description="Duplicati per AST (corpo senza docstring).")
    parser.add_argument("percorsi", nargs="*", default=["apps/backend/oilmill"])
    parser.add_argument("--test", action="store_true", help="includi i file di test")
    parser.add_argument("--normalizza", action="store_true", help="ignora i nomi di parametri e variabili locali")
    parser.add_argument("--stringhe", action="store_true", help="ignora il contenuto delle costanti stringa")
    parser.add_argument("--classi", action="store_true", help="raggruppa anche le classi per insieme di metodi")
    parser.add_argument("--min-righe", type=int, default=2, help="ignora i corpi più corti (default 2)")
    parser.add_argument("--json", action="store_true", help="output JSON")
    args = parser.parse_args()

    groups, class_groups = collect(args.percorsi, args)
    found = report(groups, "funzione") + (report(class_groups, "classe") if args.classi else [])
    if args.json:
        json.dump(found, sys.stdout, indent=2, ensure_ascii=False)
        print()
        return
    for number, group in enumerate(found, 1):
        print(f"\n## {number}. {group['tipo']}: {group['copie']} copie da {group['righe']} righe "
              f"({group['duplicate']} righe duplicate)")
        for member in group["membri"]:
            print(f"- {member['file']}:{member['riga']} {member['nome']}")
    funcs = [g for g in found if g["tipo"] == "funzione"]
    classes = [g for g in found if g["tipo"] == "classe"]
    print(f"\n# gruppi di funzioni: {len(funcs)}, copie in più: {sum(g['copie'] - 1 for g in funcs)}, "
          f"righe duplicate: {sum(g['duplicate'] for g in funcs)}"
          + (f"; gruppi di classi: {len(classes)}, classi in più: {sum(g['copie'] - 1 for g in classes)}" if args.classi else ""))


if __name__ == "__main__":
    main()

#!/usr/bin/env bash
# Misure dello slop nel backend: righe, commenti e docstring (con tokenize e ast), riferimenti a
# ondate e pacchetti, except larghi, classi d'errore, helper ripetuti, paginazioni a mano.
#
#   bash misura_backend.sh [--test] [percorsi...]     # default: apps/backend/oilmill, senza test
#
# Esegui dalla root del repository (o del worktree). Solo python3 e la libreria standard.
set -euo pipefail

INCLUDE_TESTS=0
if [ "${1:-}" = "--test" ]; then INCLUDE_TESTS=1; shift; fi
if [ "$#" -eq 0 ]; then set -- apps/backend/oilmill; fi

INCLUDE_TESTS="$INCLUDE_TESTS" python3 - "$@" <<'PY'
import ast, io, os, re, sys, tokenize
from pathlib import Path

include_tests = os.environ["INCLUDE_TESTS"] == "1"
HISTORY = re.compile(
    r"\b(wave|waves|ondata|ondate)\b|\bWP-?\d|\bWP-[A-Z]{2,}|\bADM-\d|\bW[HG]-[A-Z]\b|\b[EFGH]0-\d+|\b[EFGH]0\b"
    r"|\bF\d\b|fix round|giro di correzione|giri di correzione|review round|\bSlot\b",
    re.IGNORECASE,
)
CHECKS = {
    "except Exception": re.compile(r"except\s+(\(\s*)?Exception\b"),
    "except nudo": re.compile(r"except\s*:"),
    "classi *Error": re.compile(r"^class \w*Error\("),
    "def _error": re.compile(r"^def _error\("),
    "helper money/quantize/_decimal": re.compile(r"^def _?(money|quantize\w*|q2|q3|kg|eur\w*|decimal|to_decimal|as_decimal|dec)\("),
    "helper _user/user_of/_iso/_local_iso": re.compile(r"^def (_user|user_of|_iso|_local_iso|_isoformat)\("),
    "helper _body/_paginate/_int_param/_flag": re.compile(r"^def (_body|_paginate|_int_param|_flag|_bool_param)\("),
    "paginazione a mano (\"page_size\":)": re.compile(r"[\"']page_size[\"']\s*:"),
    "getattr(..., \"x\", default)": re.compile(r"getattr\([^,()]+,\s*[\"'][A-Za-z_]+[\"']\s*,"),
    "noqa": re.compile(r"#\s*noqa"),
}

def files(paths):
    for base in map(Path, paths):
        for path in ([base] if base.is_file() else sorted(base.rglob("*.py"))):
            parts = set(path.parts)
            if "migrations" in parts:
                continue
            if not include_tests and ("tests" in parts or path.name.startswith("test_")):
                continue
            yield path

def docstring_lines(tree):
    lines = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            body = getattr(node, "body", [])
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
                lines.update(range(body[0].lineno, body[0].end_lineno + 1))
    return lines

LAW = re.compile(r"D\.\s?Lgs|DPR|D\.M\.|Reg\.\s|\bart\.\s?\d|\bL\.\s?\d|guida v\d|§|circolare", re.IGNORECASE)

def detail_text(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return "".join(v.value for v in node.values if isinstance(v, ast.Constant) and isinstance(v.value, str))
    return None

def error_details(tree):
    """I detail passati alle classi *Error(status, code, detail, ...): (con citazione normativa, oltre 120 caratteri, totale)."""
    law = long = count = 0
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and ast.unparse(node.func).split(".")[-1].endswith("Error"):
            candidates = list(node.args[2:3]) + [kw.value for kw in node.keywords if kw.arg == "detail"]
            for arg in candidates:
                text = detail_text(arg)
                if text is None:
                    continue
                count += 1
                law += bool(LAW.search(text))
                long += len(text) > 120
    return law, long, count

total = {"file": 0, "righe": 0, "vuote": 0, "commenti": 0, "docstring": 0, "storia": 0,
         "detail": 0, "detail_norma": 0, "detail_lunghi": 0}
counts = {name: 0 for name in CHECKS}
per_file = []
for path in files(sys.argv[1:]):
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    try:
        tree = ast.parse(text)
    except SyntaxError:
        continue
    comments = set()
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        if tok.type == tokenize.COMMENT:
            comments.add(tok.start[0])
    docs = docstring_lines(tree)
    history = sum(1 for n, line in enumerate(lines, 1) if (n in comments or n in docs) and HISTORY.search(line))
    blank = sum(1 for line in lines if not line.strip())
    total["file"] += 1
    total["righe"] += len(lines)
    total["vuote"] += blank
    total["commenti"] += len(comments - docs)
    total["docstring"] += len(docs)
    total["storia"] += history
    law, long, count = error_details(tree)
    total["detail"] += count
    total["detail_norma"] += law
    total["detail_lunghi"] += long
    for name, rx in CHECKS.items():
        counts[name] += sum(1 for line in lines if rx.search(line))
    code = len(lines) - blank
    prose = len(comments | docs)
    per_file.append((prose / code * 100 if code else 0, prose, code, history, str(path)))

code = total["righe"] - total["vuote"]
prose = total["commenti"] + total["docstring"]
print(f"| Misura | Valore |\n|---|---|")
print(f"| file | {total['file']} |")
print(f"| righe (non vuote) | {total['righe']} ({code}) |")
print(f"| righe di commento | {total['commenti']} |")
print(f"| righe di docstring | {total['docstring']} |")
print(f"| commenti + docstring / righe non vuote | {prose} / {code} = {prose / code * 100 if code else 0:.1f} % |")
print(f"| righe di commento o docstring che citano ondate, pacchetti, giri | {total['storia']} |")
for name, value in counts.items():
    print(f"| {name} | {value} |")
print(f"| detail delle classi *Error (letterali) | {total['detail']} |")
print(f"| ... con citazioni normative | {total['detail_norma']} |")
print(f"| ... oltre 120 caratteri | {total['detail_lunghi']} |")
print("\n| File con più prosa (top 15 per righe) | commenti+docstring | righe non vuote | % | storia |\n|---|---|---|---|---|")
for pct, prose_f, code_f, hist, path in sorted(per_file, key=lambda r: r[1], reverse=True)[:15]:
    print(f"| {path} | {prose_f} | {code_f} | {pct:.0f} % | {hist} |")
PY

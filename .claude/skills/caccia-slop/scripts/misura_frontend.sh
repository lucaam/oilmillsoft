#!/usr/bin/env bash
# Misure dello slop nella web-ui (catalogo F1-F11 di caccia-slop). Sola lettura.
#
#   bash misura_frontend.sh                      # tutta apps/web-ui/src
#   bash misura_frontend.sh apps/web-ui/src/features/credits apps/web-ui/src/pages/CreditsPage.jsx
#
# Conta per file sorgente (i test, cioè __tests__/ e *.test.*, sono esclusi tranne dove detto).
# Stampa una tabella markdown: metrica, conteggio, id del catalogo; poi i file più pesanti.
# I numeri servono a scegliere dove guardare e a confrontare prima e dopo una pulizia: non
# sono rilievi. Ogni candidato va verificato leggendo il codice.
set -u  # niente -e né pipefail: grep senza risultati (exit 1) è un caso normale qui

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
WEB=apps/web-ui
PATHS=("$@")
[ ${#PATHS[@]} -eq 0 ] && PATHS=("$WEB/src")

# Elenco dei file sorgente JS/JSX dell'ambito, test esclusi.
mapfile -t FILES < <(find "${PATHS[@]}" -type f \( -name '*.js' -o -name '*.jsx' \) \
  -not -path '*/__tests__/*' -not -name '*.test.*' -not -path '*/node_modules/*' | sort)
mapfile -t TESTS < <(find "${PATHS[@]}" -type f \( -name '*.js' -o -name '*.jsx' \) \
  \( -path '*/__tests__/*' -o -name '*.test.*' \) -not -path '*/node_modules/*' | sort)
if [ ${#FILES[@]} -eq 0 ]; then echo "Nessun file JS/JSX in: ${PATHS[*]}" >&2; exit 2; fi

# grep -c su tutti i file, somma (0 se nessuna riga)
count() { grep -hcE "$1" "${FILES[@]}" 2>/dev/null | awk '{s+=$1} END {print s+0}'; }
count_tests() { [ ${#TESTS[@]} -eq 0 ] && { echo 0; return; }; grep -hcE "$1" "${TESTS[@]}" 2>/dev/null | awk '{s+=$1} END {print s+0}'; }
files_with() { grep -lE "$1" "${FILES[@]}" 2>/dev/null | wc -l | tr -d ' '; }

# Callout EUI di un colore, per file: apre <EuiCallOut e guarda la riga e le 3 dopo, fermandosi al
# callout successivo o alla fine del file. Stampa "<conteggio> <file>" per i file con almeno uno.
callouts_by_file() {
  awk -v color="$1" '
    function flush() { if (open && buf ~ ("color=\"" color "\"")) n[file]++; open = 0 }
    FNR == 1 { flush(); file = FILENAME }
    /<EuiCallOut/ { flush(); open = 1; buf = $0; left = 3; next }
    open { buf = buf " " $0; if (--left == 0) flush() }
    END { flush(); for (f in n) print n[f], f }
  ' "${FILES[@]}"
}
callouts() { callouts_by_file "$1" | awk '{s+=$1} END {print s+0}'; }

# Commenti che citano ondate, pacchetti, spec o slot (F3)
HISTORY='(\bwave [A-H]\b|\bondata [A-H]\b|\bWP[0-9]|WP-[A-Z]+|\bADM-[0-9]|\bF[0-9]\b|\bWH-[A-Z]|\bWG-[A-Z]|\b[EFGH]0-|\bG0\b|docs/specs/|§ ?[0-9]|\bSlot\b|fix round|giro di correzione)'
COMMENT="(//|/\*|^\s*\*|\{/\*).*${HISTORY}"

lines_total=$(cat "${FILES[@]}" | wc -l | tr -d ' ')
eui_files=$(files_with "from '@elastic/eui'")
mantine_files=$(files_with "from '@mantine/")
mixed=$(comm -12 <(grep -lE "from '@elastic/eui'" "${FILES[@]}" 2>/dev/null | LC_ALL=C sort) <(grep -lE "from '@mantine/" "${FILES[@]}" 2>/dev/null | LC_ALL=C sort) | wc -l | tr -d ' ')
owner_keys=$(cat "$WEB"/src/locales/*/*.json 2>/dev/null | grep -cE '"_owner"')
fetch_raw=$(grep -nE '\bfetch\(' "${FILES[@]}" 2>/dev/null | grep -v "^$WEB/src/lib/api.js:" | wc -l | tr -d ' ')
modal_dups=$(grep -lE "function \w*(Reason|Void|Cancel)\w*Modal\b|const \w*(Reason|Void|Cancel)\w*Modal\s*=" "${FILES[@]}" 2>/dev/null | grep -v "^$WEB/src/ui/" | wc -l | tr -d ' ')
mantine_alerts=$(grep -nE '<Alert\b' "${FILES[@]}" 2>/dev/null | grep -v "^$WEB/src/ui/" | wc -l | tr -d ' ')
number_input=$(grep -nE '<NumberInput\b' "${FILES[@]}" 2>/dev/null | grep -v "^$WEB/src/ui/" | wc -l | tr -d ' ')

printf '## Misure frontend (%s file, %s righe; %s file di test)\n\n' "${#FILES[@]}" "$lines_total" "${#TESTS[@]}"
printf '| Metrica | Conteggio | Id |\n|---|---|---|\n'
printf '| Callout EUI `danger` fatti a mano | %s | F2 |\n' "$(callouts danger)"
printf '| Callout EUI `success` fissi | %s | F2 |\n' "$(callouts success)"
printf '| `<Alert>` Mantine fuori da `src/ui` | %s | F2 |\n' "$mantine_alerts"
printf '| Riferimenti a `TOUCH_TARGET` | %s | F5 |\n' "$(count 'TOUCH_TARGET')"
printf '| Riferimenti a `touchCss` | %s | F5 |\n' "$(count 'touchCss')"
printf '| Prop `css=` (Emotion) | %s | F5 |\n' "$(count 'css=\{')"
printf '| `style={{` inline | %s | F5 |\n' "$(count 'style=\{\{')"
printf '| Righe di commento con ondate, pacchetti, spec, slot (sorgenti) | %s | F3 |\n' "$(count "$COMMENT")"
printf '| Righe di commento con ondate, pacchetti, spec, slot (test) | %s | F3 |\n' "$(count_tests "$COMMENT")"
printf '| Chiavi `_owner` nelle traduzioni (it + en) | %s | F3 |\n' "$owner_keys"
printf '| File che definiscono un Reason/Void/CancelModal fuori da `src/ui` | %s | F4 |\n' "$modal_dups"
printf '| `fetch(` fuori da `src/lib/api.js` | %s | F7 |\n' "$fetch_raw"
printf '| `new Date(` | %s | F7 |\n' "$(count 'new Date\(')"
printf '| `toFixed(` | %s | F7 |\n' "$(count 'toFixed\(')"
printf '| `parseFloat(` o `Number(` | %s | F7 |\n' "$(count 'parseFloat\(|\bNumber\(')"
printf '| `<NumberInput>` fuori da `src/ui` | %s | F7 |\n' "$number_input"
printf '| `moment` (import e chiamate) | %s | F7 |\n' "$(count "from 'moment'|\bmoment(\.\w+)?\(")"
printf '| `useEffect(` | %s | F7 |\n' "$(count 'useEffect\(')"
printf '| `catch` che ingoia (`catch {}`, `.catch(() => {})`, `.catch(() => null)`) | %s | F7 |\n' "$(count 'catch\s*(\(\w*\))?\s*\{\s*\}|\.catch\(\(\)\s*=>\s*(\{\s*\}|null|undefined|\(\{\}\))\)')"
printf '| `console.log` / `console.debug` | %s | F7 |\n' "$(count 'console\.(log|debug)\(')"
printf '| File che importano `@elastic/eui` (deve restare 0) | %s | F10 |\n' "$eui_files"
printf '| File che importano `@emotion/*` (deve restare 0) | %s | F10 |\n' "$(files_with "from '@emotion/")"
printf '| File che importano `@mantine/*` | %s | F10 |\n' "$mantine_files"
printf '| File che importano entrambe | %s | F10 |\n' "$mixed"
# guarded: with no test files in scope grep would wait on stdin
eui_tests=0; [ ${#TESTS[@]} -gt 0 ] && eui_tests=$(grep -lE "from '@elastic/eui'" "${TESTS[@]}" 2>/dev/null | wc -l | tr -d ' ')
printf '| File di test che importano `@elastic/eui` | %s | F10 |\n' "$eui_tests"
printf '| `EuiProvider` nei test (wrapper da sostituire con `UiProvider`) | %s | F10 |\n' "$(count_tests 'EuiProvider')"
printf '| Test con `toMatchSnapshot` / `toMatchInlineSnapshot` | %s | F11 |\n' "$(count_tests 'toMatch(Inline)?Snapshot\(')"
printf '| Test con timeout allungati (`asyncUtilTimeout`, `timeout:` ≥ 5 cifre) | %s | F11 |\n' "$(count_tests 'asyncUtilTimeout|timeout:\s*[0-9_]{5,}')"

printf '\n### File più lunghi\n\n| Righe | File |\n|---|---|\n'
wc -l "${FILES[@]}" | grep -v ' total$' | sort -rn | head -10 | awk '{printf "| %s | %s |\n", $1, $2}'

printf '\n### File con più riferimenti a ondate e spec nei commenti\n\n| Righe | File |\n|---|---|\n'
grep -cHE "$COMMENT" "${FILES[@]}" 2>/dev/null | grep -v ':0$' | sort -t: -k2 -rn | head -10 | awk -F: '{printf "| %s | %s |\n", $2, $1}'

printf '\n### File con più callout danger fatti a mano\n\n| Callout | File |\n|---|---|\n'
callouts_by_file danger | sort -rn | head -10 | awk '{printf "| %s | %s |\n", $1, $2}'

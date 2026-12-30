#!/usr/bin/env bash
# Read-only summary of the red GitHub Actions runs of OilMillSoft: for each failed run, the failed
# jobs, their failed steps and the last lines of the failed steps' log. Needs gh logged in to
# github.com. Changes nothing (no re-run, no cancel).
#
#   bash diagnosi_ci.sh                        # last 10 runs of main
#   bash diagnosi_ci.sh --branch ci/pipeline   # another branch
#   bash diagnosi_ci.sh --pr 12                # the checks of a pull request
#   bash diagnosi_ci.sh --run 52724962928      # one run
#   bash diagnosi_ci.sh --lines 80             # more log lines per failed step (default 40)
set -uo pipefail

REPO="${DIAGNOSI_REPO:-lucaam/oilmillsoft}"
BRANCH=main
RUN=""
PR=""
LIMIT=10
LINES=40
while [ $# -gt 0 ]; do
  case "$1" in
    --branch) BRANCH="$2"; shift 2 ;;
    --run) RUN="$2"; shift 2 ;;
    --pr) PR="$2"; shift 2 ;;
    --limit) LIMIT="$2"; shift 2 ;;
    --lines) LINES="$2"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "opzione sconosciuta: $1" >&2; exit 2 ;;
  esac
done

gh auth status --hostname github.com >/dev/null 2>&1 || { echo "gh non è autenticato su github.com" >&2; exit 2; }

if [ -n "$PR" ]; then
  echo "## Controlli della PR #$PR"
  gh pr checks "$PR" -R "$REPO" 2>&1 | sed 's/^/    /'
  BRANCH="$(gh pr view "$PR" -R "$REPO" --json headRefName --jq .headRefName)"
fi

if [ -n "$RUN" ]; then
  runs="$RUN"
else
  echo "## Ultimi $LIMIT run su $BRANCH"
  gh run list -R "$REPO" --branch "$BRANCH" --limit "$LIMIT" \
    --json databaseId,workflowName,event,status,conclusion,createdAt,displayTitle \
    --jq '.[] | "    \(.databaseId)  \(.workflowName)  \(.event)  \(.status)/\(.conclusion // "-")  \(.createdAt[:16])  \(.displayTitle[:60])"'
  runs="$(gh run list -R "$REPO" --branch "$BRANCH" --limit "$LIMIT" --json databaseId,conclusion \
    --jq '.[] | select(.conclusion == "failure" or .conclusion == "startup_failure" or .conclusion == "timed_out") | .databaseId')"
fi

[ -z "$runs" ] && { echo; echo "Nessun run fallito."; exit 0; }

for run in $runs; do
  echo
  echo "## Run $run"
  gh run view "$run" -R "$REPO" --json workflowName,headSha,event,conclusion,url \
    --jq '"    \(.workflowName) @ \(.headSha[:9]) (\(.event)) → \(.conclusion)\n    \(.url)"'
  # A run that fails before any job (syntax error, missing permission, unpinned reusable workflow)
  # has no jobs: the reason is in the run's annotations.
  jobs="$(gh run view "$run" -R "$REPO" --json jobs --jq '.jobs[] | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "cancelled") | "\(.databaseId)\t\(.name)\t\(.conclusion)\t\([.steps[] | select(.conclusion == "failure")][0].name // "-")"')"
  if [ -z "$jobs" ]; then
    echo "    Nessun job fallito: errore del workflow prima dei job. Annotazioni:"
    gh api "repos/$REPO/check-suites/$(gh api "repos/$REPO/actions/runs/$run" --jq .check_suite_id)/check-runs" \
      --jq '.check_runs[].output | select(.annotations_count > 0) | .title' 2>/dev/null | sed 's/^/      /'
    continue
  fi
  while IFS=$'\t' read -r job name conclusion step; do
    echo "### $name → $conclusion (step: $step, job $job)"
    # `gh run view --log-failed` can print nothing: the job log comes from the API instead. Shown:
    # the lines before the first ##[error] (the failure and its cause), else the end of the log
    # before the post-job cleanup.
    gh api "repos/$REPO/actions/jobs/$job/logs" 2>/dev/null | sed -E 's/^[0-9T:.-]+Z ?//' | awk -v n="$LINES" '
      /^Post job cleanup|^##\[group\]Post / { stop = 1 }
      { if (!stop) { buf[NR % n] = $0; last = NR } }
      /^##\[error\]/ && !found { found = NR; for (i = NR - n + 1; i <= NR; i++) if (i > 0 && (i % n) in buf) print buf[i % n]; after = 4; next }
      found && after > 0 { print; after-- }
      END { if (!found) for (i = last - n + 1; i <= last; i++) if (i > 0 && (i % n) in buf) print buf[i % n] }' \
      | sed 's/^/    /'
  done <<< "$jobs"
done

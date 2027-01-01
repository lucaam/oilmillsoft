#!/usr/bin/env python3
"""PreToolUse hook (Bash) of the OilMillSoft agents: refuse the commands that break the owner's
rules (docs/piano-ripresa.md §3). Exit 2 blocks the call and sends stderr back to the agent.

Refused, when the command is really run (command position, not text in a grep or a message):
- docker compose / docker-compose without a project of its own (-p, --project-name or
  COMPOSE_PROJECT_NAME), or with the project "oilmillsoft", the owner's dev stack;
- docker stop/restart/rm/kill/start/exec/... and docker volume rm on "oilmillsoft" names;
  docker volume/system prune; docker rm/stop/kill fed by xargs;
- git push; gh pr create/merge, gh release create (only the owner authorizes them);
- dev/e2e/run.sh without the machine lock (flock /tmp/oilmill-e2e.lock) or without a project
  of its own (E2E_PROJECT=<name>-e2e, not the shared default oilmill-e2e);
- a FULL suite without a lock: backend-test with its default command or a pytest with no file and
  no -k, and the whole vitest run of apps/web-ui, under flock /tmp/oilmill-suite.lock (the E2E lock
  is accepted too). At most one E2E and one suite run together; targeted tests need no lock.

Self-test: python3 guardia_bash.py --prova
"""

import json
import re
import shlex
import sys

OWNER = "oilmillsoft"
LOCK = "/tmp/oilmill-e2e.lock"          # E2E stacks, one at a time
SUITE_LOCK = "/tmp/oilmill-suite.lock"  # full pytest / vitest runs, one at a time
SHARED_E2E = "oilmill-e2e"
SHELLS = {"sh", "bash", "zsh", "dash", "sg"}
PREFIXES = {"sudo", "command", "exec", "time", "nice", "nohup", "stdbuf"}
COMPOSE_VALUE_OPTIONS = {"-f", "--file", "-p", "--project-name", "--profile", "--env-file",
                         "--project-directory", "--progress", "--ansi", "--parallel"}
GIT_VALUE_OPTIONS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"}
DOCKER_DESTRUCTIVE = {"stop", "restart", "rm", "kill", "start", "pause", "unpause", "exec", "update", "rename"}
ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")


def split_commands(line: str):
    """Simple commands of a shell line: split on ; && || | & and newlines outside quotes."""
    parts, current, quote, i = [], [], None, 0
    while i < len(line):
        ch = line[i]
        if quote:
            current.append(ch)
            if ch == quote:
                quote = None
            elif ch == "\\" and quote == '"' and i + 1 < len(line):
                current.append(line[i + 1])
                i += 1
        elif ch in "'\"":
            quote = ch
            current.append(ch)
        elif ch == "\\" and i + 1 < len(line):
            current.append(ch + line[i + 1])
            i += 1
        elif ch in ";|&\n":
            parts.append("".join(current))
            current = []
            while i + 1 < len(line) and line[i + 1] in "|&":
                i += 1
        else:
            current.append(ch)
        i += 1
    parts.append("".join(current))
    return [part.strip() for part in parts if part.strip()]


def tokens_of(command: str):
    try:
        return shlex.split(command, comments=True)
    except ValueError:  # an unbalanced quote: fall back to whitespace
        return command.split()


class Line:
    """State shared by the commands of one line: variables set before (export X=..., X=...)."""

    def __init__(self):
        self.env = {}
        self.problems = []

    def problem(self, text):
        if text not in self.problems:
            self.problems.append(text)


def strip_prefixes(tokens, line: Line, inherited=None):
    """Skip assignments and wrappers before the command; return (tokens, context). A command run by
    `flock <lock> sh -c '...'` inherits the outer lock and variables (`inherited`)."""
    context = {"env": {**dict(line.env), **((inherited or {}).get("env") or {})},
               "flock": (inherited or {}).get("flock"), "xargs": False}
    i = 0
    while i < len(tokens):
        token = tokens[i]
        if ASSIGNMENT.match(token):
            name, value = token.split("=", 1)
            context["env"][name] = value
            i += 1
        elif token == "env":
            i += 1
            while i < len(tokens) and (tokens[i].startswith("-") or ASSIGNMENT.match(tokens[i])):
                if ASSIGNMENT.match(tokens[i]):
                    name, value = tokens[i].split("=", 1)
                    context["env"][name] = value
                elif tokens[i] in ("-u", "--unset", "-C", "--chdir") and i + 1 < len(tokens):
                    i += 1
                i += 1
        elif token == "timeout":
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 2 if tokens[i] in ("-s", "--signal", "-k", "--kill-after") else 1
            i += 1  # the duration
        elif token == "flock":
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 2 if tokens[i] in ("-w", "--wait", "--timeout", "-E", "--conflict-exit-code") else 1
            if i < len(tokens):
                context["flock"] = tokens[i]
                i += 1
        elif token == "xargs":
            context["xargs"] = True
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 2 if tokens[i] in ("-I", "-n", "-P", "-d", "-L", "-s", "-a", "-E") else 1
        elif token in PREFIXES:
            i += 1
            while i < len(tokens) and tokens[i].startswith("-"):
                i += 1
        else:
            break
    return tokens[i:], context


RUN_VALUE_OPTIONS = {"-e", "--env", "--entrypoint", "-u", "--user", "-v", "--volume", "-w", "--workdir",
                     "--name", "-l", "--label", "-p", "--publish", "--env-from-file", "--pull", "--cap-add",
                     "--cap-drop"}
PYTEST_SELECTORS = ("-k", "--deselect", "--lf", "--last-failed", "--sw", "--stepwise", "--collect-only", "--co")


def is_full_backend_suite(run_args):
    """run_args: the tokens after "run". True for backend-test with its default command (ruff,
    migrations, whole pytest), a pytest without a test file or a -k selection, or the migration
    tests selected or excluded by marker."""
    i = 0
    while i < len(run_args) and run_args[i].startswith("-"):
        option = run_args[i]
        i += 2 if option in RUN_VALUE_OPTIONS and "=" not in option else 1
    if i >= len(run_args) or run_args[i] != "backend-test":
        return False
    command = run_args[i + 1:]
    if not command:
        return True
    if command[0].rsplit("/", 1)[-1] not in ("pytest", "py.test"):
        return False
    rest = command[1:]
    if any(arg in PYTEST_SELECTORS or arg.startswith(("-k", "--deselect=")) for arg in rest):
        return False
    # an explicit test file (or a documented placeholder, <file>) is targeted work, even a migration
    # test: one round trip does not load the machine like the suite
    whole = {"oilmill/tests", "oilmill/tests/", "oilmill", "."}
    if any(not arg.startswith("-") and arg not in whole
           and ("/" in arg or arg.endswith(".py") or "::" in arg or arg.startswith("<")) for arg in rest):
        return False
    # -m <marker>: the migration tests, selected or excluded, are heavy ("-m migrations" is 32
    # migration round trips, as long as a suite; "-m 'not migrations'" is the rest of the suite);
    # another marker is a subset
    for index, arg in enumerate(rest):
        expression = rest[index + 1] if arg == "-m" and index + 1 < len(rest) else arg[2:] if arg.startswith("-m") and len(arg) > 2 else None
        if expression is None:
            continue
        if "migrations" in expression or expression.strip().startswith("not "):
            return True
        return False
    return True

def needs_lock(what, context, line: Line):
    if context["flock"] not in (SUITE_LOCK, LOCK):
        line.problem(f"{what} è una suite completa: gira una alla volta, sotto il lock delle suite "
                     f"(flock {SUITE_LOCK} ...). Mentre iteri lancia solo i test mirati (file, -k).")


def check_compose(args, context, line: Line):
    """args: the tokens after "docker compose" (or "docker-compose")."""
    project, i = None, 0
    while i < len(args) and args[i].startswith("-"):
        option = args[i]
        if "=" in option:
            name, value = option.split("=", 1)
            if name in ("-p", "--project-name"):
                project = value
            i += 1
        elif option in COMPOSE_VALUE_OPTIONS:
            if option in ("-p", "--project-name") and i + 1 < len(args):
                project = args[i + 1]
            i += 2
        else:
            i += 1
    subcommand = args[i] if i < len(args) else ""
    if subcommand in ("version", "ls", "help", "") and project is None:
        return
    project = project or context["env"].get("COMPOSE_PROJECT_NAME")
    if project is None:
        line.problem(f"docker compose senza un progetto proprio: senza -p il progetto è '{OWNER}', lo stack "
                     "di sviluppo del titolare. Usa -p oilmill-<nome>-test (o la skill /verifica).")
    elif project == OWNER:
        line.problem(f"docker compose -p {OWNER}: è lo stack di sviluppo del titolare, che non si ferma, non si "
                     "riavvia e non si ricrea durante il lavoro. Se serve, chiedilo al titolare.")
    if subcommand == "run" and is_full_backend_suite(args[i + 1:]):
        needs_lock("la suite completa del backend", context, line)


def check_docker(args, context, line: Line):
    if not args:
        return
    if args[0] == "compose":
        return check_compose(args[1:], context, line)
    verb, rest = args[0], args[1:]
    if verb in ("container", "volume", "system", "network") and rest:
        verb, rest = f"{verb} {rest[0]}", rest[1:]
    if verb in ("volume prune", "system prune"):
        line.problem(f"docker {verb}: può cancellare i volumi dello stack del titolare. Pulisci solo i tuoi "
                     "progetti con docker compose -p <tuo> down -v.")
        return
    destructive = verb.split()[-1] in DOCKER_DESTRUCTIVE or verb == "volume rm"
    if not destructive:
        return
    if context["xargs"]:
        line.problem(f"docker {verb} da xargs: non si cancellano container per filtro, si rischiano quelli del "
                     "titolare. Usa docker compose -p <tuo> down -v.")
    elif any(re.match(rf"^{OWNER}[-_]", value) for value in rest):
        line.problem(f"docker {verb} su '{OWNER}-*': è lo stack di sviluppo del titolare. Non toccarlo; se serve, "
                     "chiedilo al titolare.")


def check_git(args, line: Line):
    i = 0
    while i < len(args) and args[i].startswith("-"):
        i += 2 if args[i] in GIT_VALUE_OPTIONS else 1
    if i < len(args) and args[i] == "push":
        line.problem("git push: il push lo autorizza solo il titolare, volta per volta. Fermati e chiedi.")


def check_gh(args, line: Line):
    if args[:2] in (["pr", "create"], ["pr", "merge"], ["release", "create"], ["repo", "delete"]):
        line.problem(f"gh {' '.join(args[:2])}: PR, merge e release solo con l'autorizzazione esplicita del titolare.")


def check_npm(args, context, line: Line):
    """npm run -w apps/web-ui test [-- ...]: the whole vitest run unless a file or -t is given."""
    if "test" not in args or not any("apps/web-ui" in arg for arg in args):
        return
    after = args[args.index("--") + 1:] if "--" in args else []
    selected = any(not arg.startswith("-") and ("/" in arg or ".test." in arg or arg.startswith(("src", "<")))
                   for arg in after)
    filtered = any(arg in ("-t", "--testNamePattern") or arg.startswith(("-t=", "--testNamePattern=")) for arg in after)
    if not selected and not filtered:
        needs_lock("il vitest completo della web-ui", context, line)


def check_e2e(context, line: Line):
    if context["flock"] != LOCK:
        line.problem(f"gli E2E girano sotto il lock della macchina: flock {LOCK} env E2E_PROJECT=oilmill-<nome>-e2e "
                     "dev/e2e/run.sh ...")
    project = context["env"].get("E2E_PROJECT")
    if not project or not project.endswith("-e2e") or project == SHARED_E2E:
        line.problem(f"serve E2E_PROJECT=oilmill-<nome>-e2e, un nome tuo: il default {SHARED_E2E} è condiviso con le "
                     "altre sessioni e il seed cancella i dati.")


def check_command(command: str, line: Line, depth=0, inherited=None):
    tokens = tokens_of(command)
    if tokens and all(ASSIGNMENT.match(token) for token in tokens):
        line.env.update(token.split("=", 1) for token in tokens)
        return
    if tokens[:1] == ["export"]:
        line.env.update(token.split("=", 1) for token in tokens[1:] if ASSIGNMENT.match(token))
        return
    tokens, context = strip_prefixes(tokens, line, inherited)
    if not tokens:
        return
    program = tokens[0].rsplit("/", 1)[-1]
    args = tokens[1:]
    if program in SHELLS and depth < 3:
        for i, token in enumerate(args):
            if re.fullmatch(r"-\w*c\w*", token) and i + 1 < len(args):
                return check_line(args[i + 1], line, depth + 1, context)
        if args and args[0].endswith("dev/e2e/run.sh"):
            return check_e2e(context, line)
        return
    if program == "docker":
        check_docker(args, context, line)
    elif program == "docker-compose":
        check_compose(args, context, line)
    elif program == "git":
        check_git(args, line)
    elif program == "gh":
        check_gh(args, line)
    elif program == "npm":
        check_npm(args, context, line)
    elif tokens[0].endswith("dev/e2e/run.sh"):
        check_e2e(context, line)


def check_line(text: str, line=None, depth=0, inherited=None):
    line = line or Line()
    for command in split_commands(text):
        check_command(command, line, depth, inherited)
    return line.problems


CASES = [
    # (expected exit, command)
    (2, "docker compose --profile test run --rm backend-test"),
    (2, "docker compose --profile test run --rm backend-test pytest -q -p no:cacheprovider x"),
    (2, "docker compose run -p 8010:8010 backend"),
    (2, "docker compose up -d --build"),
    (2, "docker compose -p oilmillsoft restart backend"),
    (2, "docker compose --project-name=oilmillsoft down"),
    (2, "docker-compose up"),
    (2, "COMPOSE_PROJECT_NAME=oilmillsoft docker compose ps"),
    (2, "sudo docker compose down"),
    (2, "bash -lc 'docker compose up -d'"),
    (2, 'sg docker -c "docker compose up -d"'),
    (2, "env FOO=1 docker compose up"),
    (0, "docker compose -p oilmill-agenti-test --profile test run --rm backend-test pytest -q -p no:cacheprovider oilmill/tests/test_x.py"),
    (0, "docker compose --progress quiet -p oilmill-contratto-x --profile test run --rm --no-deps -T backend-test python - < s.py > out.json"),
    (0, "docker compose -f docker-compose.yml -f dev/e2e/compose.yml -p oilmill-x-e2e logs backend --tail 50"),
    (0, "cd /tmp/x && docker compose -p oilmill-base-x --profile test down -v"),
    (0, "COMPOSE_PROJECT_NAME=oilmill-x docker compose ps"),
    (0, "docker compose version"),
    (2, 'docker compose -p "$P" --profile test run --rm backend-test'),
    (0, 'flock /tmp/oilmill-e2e.lock docker compose -p "$P" --profile test run --rm backend-test'),
    (2, "docker compose -p oilmill-x-test --profile test run --rm backend-test pytest -q oilmill/tests"),
    (0, 'sg docker -c "docker compose -p oilmill-x-test ps"'),
    (0, "cat docker-compose.yml"),
    (0, "git diff -- docker-compose.prod.yml"),
    (0, "git add docker-compose.yml && git commit -m 'fix: compose'"),
    (0, 'grep -rn "docker compose" .claude'),
    (0, 'git log --grep="docker compose"'),
    (0, "docker ps --format '{{.Names}}' | grep oilmillsoft"),
    (0, "docker logs oilmillsoft-backend-1 --tail 20"),
    (0, "docker inspect -f '{{.State.Health.Status}}' oilmill-x-e2e-backend-1"),
    (2, "docker restart oilmillsoft-backend-1"),
    (2, "docker exec oilmillsoft-postgres-1 psql -U oilmill"),
    (2, "docker container rm -f oilmillsoft-worker-1"),
    (2, "docker volume rm oilmillsoft_postgres_data"),
    (2, "docker volume prune -f"),
    (2, "docker ps -aq --filter name=oilmill | xargs docker rm -f"),
    (2, "git push origin main"),
    (2, "cd /repo && git push"),
    (2, "GIT_SSH_COMMAND=ssh git push origin dev"),
    (2, "git -C /repo push --force-with-lease"),
    (2, 'git -C "$WT" push origin HEAD'),
    (2, "git -C '/a/b' push -u origin fix/x"),
    (2, "env GIT_TERMINAL_PROMPT=0 git push"),
    (2, "git -c http.extraheader=x push"),
    (2, "gh pr create --fill"),
    (2, "gh pr merge 12 --squash"),
    (0, "gh pr view 12"),
    (0, 'echo "remember: never git push" > /dev/null'),
    (0, "git log --grep push"),
    (0, 'git commit -m "docs: never push without OK; git push only by the owner"'),
    (0, "git log --oneline -1 && git status"),
    (2, "dev/e2e/run.sh tests/e2e/queues.spec.js"),
    (2, "E2E_PROJECT=oilmill-x-e2e dev/e2e/run.sh"),
    (2, "flock /tmp/oilmill-e2e.lock dev/e2e/run.sh"),
    (2, "flock /tmp/other.lock env E2E_PROJECT=oilmill-x-e2e dev/e2e/run.sh"),
    (2, "flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-e2e dev/e2e/run.sh"),
    (0, "flock /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-x-e2e E2E_PROJECTS=chromium dev/e2e/run.sh tests/e2e/zz-cattura.spec.js"),
    (0, "flock -w 900 /tmp/oilmill-e2e.lock env E2E_PROJECT=oilmill-x-e2e dev/e2e/run.sh"),
    (0, "export E2E_PROJECT=oilmill-x-e2e; flock /tmp/oilmill-e2e.lock dev/e2e/run.sh"),
    (0, "flock /tmp/oilmill-e2e.lock env KEEP_STACK=1 E2E_PROJECT=oilmill-x-e2e bash dev/e2e/run.sh"),
    (0, "cat dev/e2e/run.sh"),
    (0, "git log -- dev/e2e/run.sh"),
    (0, 'git commit -m "fix(e2e): dev/e2e/run.sh waits for the backend"'),
    (0, "ls dev/e2e/"),
    (0, "flock /tmp/oilmill-suite.lock sh -c 'docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -p no:cacheprovider -n auto --dist worksteal -m \"not migrations\"'"),
    (2, "sh -c 'docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -p no:cacheprovider -n auto --dist worksteal -m \"not migrations\"'"),
    (2, "docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -p no:cacheprovider -n auto --dist worksteal -m 'not migrations'"),
    (2, "docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -p no:cacheprovider -m migrations"),
    (0, "docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -m slow"),
    (0, "docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -m migrations oilmill/tests/test_migration_0047.py"),
    (0, "flock /tmp/oilmill-suite.lock sh -c 'docker compose -p oilmill-tp1-test --profile test run --rm backend-test pytest -q -m migrations'"),
    (0, "flock /tmp/oilmill-e2e.lock bash -c 'env E2E_PROJECT=oilmill-x-e2e dev/e2e/run.sh'"),
    (0, "env E2E_PROJECT=oilmill-x-e2e flock /tmp/oilmill-e2e.lock sh -c 'dev/e2e/run.sh tests/e2e/queues.spec.js'"),
    (2, "flock /tmp/oilmill-suite.lock sh -c 'git push origin main'"),
    (2, "docker compose -p oilmill-x-test --profile test run --rm backend-test"),
    (2, "docker compose -p oilmill-x-test --profile test run --rm backend-test pytest -q -p no:cacheprovider"),
    (0, "flock /tmp/oilmill-e2e.lock docker compose -p oilmill-x-test --profile test run --rm backend-test"),
    (0, "docker compose -p oilmill-x-test --profile test run --rm backend-test pytest -q -p no:cacheprovider oilmill/tests/test_stock.py"),
    (0, "docker compose -p oilmill-x-test --profile test run --rm -T backend-test pytest -q -x oilmill/tests/test_a.py::test_b"),
    (0, "docker compose -p oilmill-x-test --profile test run --rm backend-test pytest -q -k credits"),
    (0, "docker compose -p oilmill-x-test --profile test run --rm backend-test python manage.py makemigrations --check --dry-run"),
    (0, "docker compose -p oilmill-x-test --profile test run --rm ingestion-test"),
    (2, "npm run -w apps/web-ui test -- --run"),
    (2, "npm run -w apps/web-ui test -- --run --maxWorkers=2"),
    (0, "flock /tmp/oilmill-e2e.lock npm run -w apps/web-ui test -- --run --maxWorkers=2"),
    (0, "flock /tmp/oilmill-suite.lock npm run -w apps/web-ui test -- --run --maxWorkers=2"),
    (0, "flock /tmp/oilmill-suite.lock docker compose -p oilmill-x-test --profile test run --rm backend-test"),
    (2, "flock /tmp/oilmill-suite.lock env E2E_PROJECT=oilmill-x-e2e dev/e2e/run.sh"),
    (2, "flock /tmp/other.lock docker compose -p oilmill-x-test --profile test run --rm backend-test"),
    (0, "npm run -w apps/web-ui test -- --run src/pages/__tests__/QueuePage.test.jsx"),
    (0, 'npm run -w apps/web-ui test -- --run -t "rifiuta"'),
    (0, "npm run -w apps/web-ui lint"),
    (0, "npm run -w apps/web-ui build"),
]


def self_test() -> int:
    failures = 0
    for expected, command in CASES:
        got = 2 if check_line(command) else 0
        if got != expected:
            failures += 1
            print(f"FAIL atteso={expected} ottenuto={got}  {command}")
    print(f"{len(CASES) - failures}/{len(CASES)} casi corretti")
    return 1 if failures else 0


def main() -> int:
    if sys.argv[1:] == ["--prova"]:
        return self_test()
    try:
        data = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError):
        print("guardia_bash: input del hook non leggibile", file=sys.stderr)
        return 2
    command = (data.get("tool_input") or {}).get("command") or ""
    problems = check_line(command)
    if problems:
        print("Bloccato dalla guardia di OilMillSoft (.claude/hooks/guardia_bash.py):", file=sys.stderr)
        for problem in problems:
            print(f"- {problem}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

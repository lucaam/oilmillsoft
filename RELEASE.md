# Rilasci

I rilasci sono **automatici**, come negli altri repository del titolare (`lucaam/ikea_scraper`, `lucaam/social-media-reuploader`). Ogni push su `main`, cioè ogni pull request fusa con *squash*, passa dal workflow *Release* (`.github/workflows/release.yml`), che dai Conventional Commits decide se e quale versione pubblicare. Lo stesso workflow gira anche ogni notte, come rete di sicurezza (vedi [Il run notturno](#il-run-notturno)). Niente pull request di bump, niente commit di versione, niente token personali: tutto usa `GITHUB_TOKEN`.

Una sola versione per tutto il monorepo. Ogni rilascio `vX.Y.Z` pubblica:

| Artefatto | Nome | Contenuto |
|---|---|---|
| immagine | `ghcr.io/lucaam/oilmillsoft-backend:X.Y.Z` | Django su daphne; con un altro comando anche il worker e il beat di Celery, il lettore della bilancia e le migrazioni |
| immagine | `ghcr.io/lucaam/oilmillsoft-web:X.Y.Z` | nginx con la SPA e i manuali su `/manuale/` |
| immagine | `ghcr.io/lucaam/oilmillsoft-ingestion:X.Y.Z` | il daemon dei log del muletto Extrim K54 |
| chart Helm | `oci://ghcr.io/lucaam/charts/oilmillsoft`, versione `X.Y.Z` | installa le immagini della stessa versione, fissate per digest (`charts/oilmillsoft`, guida in [docs/deploy/kubernetes.md](docs/deploy/kubernetes.md)) |
| tag e release | `vX.Y.Z` su GitHub | le novità in italiano, le note per tipo di modifica, i digest degli artefatti, il `.tgz` del chart allegato con la sua provenienza firmata (`oilmillsoft-X.Y.Z.tgz.intoto.jsonl`) |

Le immagini sono per `linux/amd64` e `linux/arm64`, con i tag `X.Y.Z`, `X.Y`, `X` (da 1.0.0), `latest` e `sha-<commit>`. Immagini e chart sono firmati con cosign keyless e attestati (provenienza SLSA, SBOM SPDX nelle immagini); il `.tgz` allegato alla release ha accanto la sua provenienza firmata. Nel cluster si installano sempre come `tag@digest`.

## Come si calcola la versione

Il tag `vX.Y.Z` è l'unico registro di un rilascio. Nel repository le versioni sono segnaposto (`Chart.yaml`: `0.0.0`) e il workflow inietta quella vera al momento della build: nelle etichette OCI delle immagini e nel chart con `helm package --version X.Y.Z --app-version X.Y.Z`.

Le immagini ricevono anche i build-arg `OILMILL_VERSION` (`X.Y.Z`) e `OILMILL_COMMIT` (lo SHA corto del commit rilasciato, anche in una ripubblicazione): backend e ingestion li hanno nell'ambiente, la web nel bundle (`VITE_APP_VERSION`, `VITE_APP_COMMIT`). Il backend li dà solo agli utenti autenticati, nel campo `app` di `/api/v1/auth/state/`: mai nelle risposte anonime, in `/healthz` o negli header (il bundle della web invece, come ogni file statico, si scarica senza accesso). Una build senza build-arg vale `sviluppo`.

La versione successiva viene dai commit dopo l'ultimo tag `v*` raggiungibile da `main` (`scripts/release/version.py`, provato da `scripts/release/test_version.py`):

| Commit su `main` (= titolo della pull request) | Rilascio |
|---|---|
| `feat: ...` | minor |
| `fix: ...`, `perf: ...`, `revert: ...` o `Revert "..."`, `fix(deps): ...`, `build(deps): ...` | patch |
| `tipo!: ...` o un footer `BREAKING CHANGE: ...` | major; **minor** finché la versione è `0.y.z` |
| `chore`, `docs`, `ci`, `test`, `style`, `refactor`, `build` tranne `build(deps)` (anche `chore(deps)`, `ci(deps)`) | nessuno |

Vince il livello più alto tra i commit dall'ultimo tag. Le pull request si fondono con squash, quindi conta il **titolo della pull request**. Un cambiamento incompatibile va nel titolo (`feat(chart)!: ...`).

**Il primo rilascio è `0.1.0`.** Il repository non ha tag di rilascio: il primo piano legge tutti i commit dal primo, e la storia ha un `fix(queue)!:` di una versione mai rilasciata. Prima del primo rilascio un cambiamento incompatibile vale minor, quindi si parte da `0.1.0`, la versione della UAT. Le note del primo rilascio contano i commit e non li elencano. Per partire da `1.0.0` serve un'esecuzione manuale con `bump=major`.

Anteprima in locale (servono i tag: `git fetch --tags`):

```bash
python3 scripts/release/version.py plan                   # prossima versione e note
python3 scripts/release/version.py check-title "fix(queue): ..."
python3 -m pytest scripts/release                          # i test del piano
```

## Le novità delle versioni

Chi usa il gestionale vede che cosa è cambiato: nel banner dell'app, nella pagina «Novità» del manuale e in testa alle note della release. La fonte è la sezione `## Novità` della descrizione della pull request (il template è in [docs/development-guidelines.md](docs/development-guidelines.md) §8):

```markdown
## Novità
- Nel menu utente si vede la versione del gestionale.
```

- In italiano, per l'utente: da una a tre righe, al massimo 160 caratteri. Facoltativa: una pull request senza la sezione non porta novità.
- Lo squash copia la descrizione nel commit, quindi `version.py` la legge dalla storia di git, senza l'API: le righe che iniziano con `- ` fino al titolo successivo, come testo semplice (senza `**`, backtick e link; una riga più lunga si tronca con «…»).
- Le note della release si aprono con `### Novità`, solo se ci sono righe.
- `version.py novita` scrive lo storico di tutte le versioni con novità, dalla più recente, dai tag `v*` raggiungibili e dalla storia di git. La data è quella del tag (per i tag delle release di GitHub, la data del commit rilasciato), in Europe/Rome. È deterministico: stesso git, stesso file.

  ```bash
  python3 scripts/release/version.py novita --format json                  # novita.json
  python3 scripts/release/version.py novita --format md --output pagina.md # la pagina del manuale
  python3 scripts/release/version.py novita --format json --version 0.6.0  # con la versione che sta uscendo in testa
  ```

  ```json
  {"versions": [{"version": "0.6.0", "date": "2027-01-02", "items": ["…"]}]}
  ```

  Ci sono solo le versioni con almeno una riga: anche quella di `--version`, se non ne ha, manca.
- **Nell'immagine web**: il job *version* genera `novita.json` e la pagina del manuale con la versione che esce, e il job *image* li mette nel contesto della build (`apps/web-ui/public/novita.json`, fuori dal repository per `.gitignore`, e `docs/manuale/src/content/docs/novita.md` sopra il segnaposto). nginx serve `/novita.json` con `Cache-Control: no-cache`, come `index.html`, e senza il file risponde 404, mai con la pagina dell'app. Il service worker non lo mette in precache e non lo serve dalla cache. Lo smoke test controlla tutti e due, e il rilascio che il file dell'immagine sia proprio quello generato.
- **Sulle Pages**: `docs-deploy.yml` scrive la pagina «Novità» prima del build di Starlight, a ogni deploy. Il rilascio lo chiama alla fine (job *docs*), così la pagina segue la release.

## Il workflow

```text
gate (ci.yml) ──► version ──► image (3 componenti × amd64, arm64) ──► index (3) ──► chart ──► publish ──► docs
```

1. **gate**: `ci.yml` chiamato con `workflow_call`, cioè gli stessi controlli delle pull request. Senza il gate verde non si rilascia.
2. **version**: calcola la versione e, una volta per tutti i job, tag, etichette e annotazioni OCI di ogni immagine, più le novità delle versioni per l'immagine web (vedi *Le novità delle versioni*). Senza commit rilasciabili il workflow si ferma qui: niente immagini di sviluppo, solo rilasci. Si ferma anche, senza pubblicare nulla, se il commit è già in un rilascio più recente o se un tag fuori dalla storia del commit è uguale o maggiore della versione successiva.
3. **image**: una build per componente e piattaforma, ognuna sul runner nativo (`ubuntu-24.04` e `ubuntu-24.04-arm`, nessuna emulazione), **da zero**: nessuna cache di build, che altri run potrebbero aver scritto. BuildKit e il generatore di SBOM sono fissati per digest; provenance `mode=max`. La build non pubblica nulla, e un suo errore ferma il job senza nuovi tentativi. Poi ogni immagine va su GHCR **solo per digest**, esportata di nuovo dalla cache del BuildKit del job (pochi secondi): se GHCR rifiuta il push (`denied`, `blob unknown to registry`), il workflow riprova fino a tre volte in tutto, dopo 30 e 90 secondi, e da lì in avanti vale il digest del push riuscito. Poi l'immagine passa lo smoke test (`scripts/release/smoke-test-image.sh`: utente non root, root filesystem in sola lettura, comandi del chart presenti, nginx su 8080).
4. **index**: per ogni componente l'indice delle due piattaforme, anche lui solo per digest, con l'attestazione di provenienza di GitHub e la firma cosign keyless.
5. **chart** (dopo gli indici): scrive i digest degli indici firmati in `images.<componente>.releaseDigest` di `values.yaml` (`scripts/release/pin_chart_images.py`), poi `helm package` con la versione, il controllo che il chart installi proprio quelle immagini (`repository:X.Y.Z@digest`), l'attestazione del `.tgz`. Il bundle di quell'attestazione (la provenienza SLSA, firmata keyless con il token OIDC del job) diventa l'allegato `oilmillsoft-X.Y.Z.tgz.intoto.jsonl`: `scripts/release/provenance-asset.sh` (provato da `scripts/release/test_provenance_asset.py`) controlla che sia la provenienza proprio di quel file, per nome e sha256, e la verifica con cosign come nella [verifica](#verifica-di-firme-e-provenienza); se un controllo fallisce non si pubblica nulla. Così un chart pubblicato installa le immagini provate e firmate anche se il tag `X.Y.Z` si sposta dopo. Il chart di un rilascio più vecchio di questo meccanismo, se ripubblicato, si impacchetta come allora, con le immagini per tag.
6. **publish**, l'unico job che rende pubblico qualcosa, e solo se tutti gli altri sono riusciti:
   - i tag su ogni indice firmato (il workflow controlla che nominino proprio quel digest);
   - il chart su `oci://ghcr.io/lucaam/charts/oilmillsoft`, attestato e firmato (dopo le immagini, così un chart pubblicato ha sempre le sue immagini);
   - per ultimi il tag `vX.Y.Z` e la release GitHub, con le novità, le note per tipo, i riferimenti `tag@digest` degli artefatti e, allegati, il `.tgz` e la sua provenienza.
7. **docs**, solo per un rilascio nuovo: `docs-deploy.yml` chiamato con `workflow_call`, con i soli permessi dei suoi due job (`contents: read`, `pages: write`, `id-token: write`). Ricostruisce le Pages con il tag appena creato. Se fallisce, il rilascio resta com'è: *Re-run failed jobs* rifà solo il sito.

Se qualcosa fallisce prima di *publish* restano solo digest senza tag, con le loro firme e attestazioni: nessun tag di immagine, nessun chart, nessun tag Git. Il tag si crea per ultimo, quindi dopo un fallimento *Re-run failed jobs* sullo stesso run pubblica di nuovo quella versione, oppure la rilasciano il push successivo o il run notturno, con i loro commit.

Ogni job che pubblica (*image*, *index*, *publish*) comincia con la stessa guardia, `scripts/release/guard.sh` (provata da `scripts/release/test_guard.py`): legge i tag `v*` dall'API di GitHub e si ferma se la lettura fallisce, se il tag pianificato esiste già o se esiste un tag di rilascio più alto. I rilasci non girano mai in parallelo (`concurrency: release`, senza cancellare quello in corso). Ogni job ha solo i permessi che gli servono. La guardia e lo script dei digest si prendono dal commit del workflow, non da quello rilasciato: un tag ripubblicato può essere più vecchio di loro.

### Il run notturno

Ogni notte alle 03:29 UTC (GitHub può avviarlo con ore di ritardo) *Release* parte come dopo un push, con `bump=auto`. Serve quando il gate dell'ultimo run di una serie di merge fallisce, per esempio per un test instabile: i fix già su `main` resterebbero senza rilascio fino al push successivo, senza che nessuno se ne accorga. Il run notturno li rilascia dopo un gate verde. Se dall'ultimo tag non c'è niente di rilasciabile, il piano lo dice e il run si ferma a *Version*.

### La prova prima del merge

`.github/workflows/release-dry-run.yml` prova il rilascio di ogni pull request che tocca le immagini o il rilascio (`apps/`, `services/`, `docs/manuale/`, `charts/`, `scripts/release/`, i lockfile npm, i due workflow): il piano sul merge con `main` e i suoi test, il chart impacchettato e caricato come fa il rilascio, le tre immagini per le due piattaforme con gli stessi input di `release.yml`, lo smoke test, SBOM e provenance, tutto su un registry interno al job. Non pubblica e non firma nulla: senza il token OIDC di un rilascio non si può firmare. L'allegato della provenienza lo prova sul chart dell'ultima release: lo stesso `.tgz` (il layer del chart OCI), il bundle della sua provenienza dall'API delle attestazioni e lo stesso `provenance-asset.sh`, con la verifica cosign e l'identità del firmatario. Il controllo riassuntivo *Release dry run* passa anche quando la prova è saltata, quindi può essere un controllo richiesto.

## Esecuzioni manuali

*Actions → Release → Run workflow*, sempre su `main`:

- `bump`: livello minimo (`patch`, `minor`, `major`), anche senza commit rilasciabili; `major` su `0.y.z` rilascia `1.0.0`;
- `tag`: pubblica di nuovo immagini e chart di un tag esistente (per esempio `v0.1.0`), senza nuovo tag né release. Salta il gate (quel commit l'ha già passato), quindi il tag deve essere nella storia di `main`.

```bash
gh workflow run release.yml --ref main -f bump=patch
gh workflow run release.yml --ref main -f tag=v0.1.0
```

Immagini e chart ripubblicati si ricostruiscono dal commit del tag: hanno digest nuovi, di nuovo firmati e attestati, e i tag `X.Y.Z` si spostano su di loro (il chart ripubblicato fissa i digest nuovi). La sezione *Artifacts* della release GitHub resta quella della prima pubblicazione, e così i suoi allegati (il `.tgz` e la provenienza della prima build): i digest nuovi sono nel riepilogo del run (job *Publish*), e da lì vanno presi per il repository Flux.

### Più merge in un solo rilascio

Ogni merge rilasciabile su `main` avvia un rilascio. Per mettere più pull request in una versione, aggiungi `[skip ci]` alla descrizione del commit di squash (il campo sotto il titolo) di tutte tranne l'ultima: GitHub non avvia workflow per quei push, e il rilascio dell'ultimo merge contiene tutti i commit dall'ultimo tag.

```bash
gh pr merge <numero> --squash --body "[skip ci]"   # tutte tranne l'ultima
gh pr merge <numero> --squash                      # l'ultima: parte il rilascio
```

## Rollback

Un rilascio non si cancella e non si sposta: i tag `v*` sono immutabili (ruleset *release tags*) e la guardia del workflow si fida di questo. Si torna indietro installando di nuovo la versione precedente, e si corregge in avanti con un `fix:`.

1. **Nel cluster (Flux).** Nel repository Flux riporta alla versione precedente `spec.ref` dell'`OCIRepository` (tag e digest del chart) e, nei values dell'`HelmRelease`, `images.*.tag` e `images.*.digest`. Prendi i valori dalla release GitHub della versione precedente, sezione *Artifacts*. Flux esegue un `helm upgrade` con il chart vecchio. Con il chart vecchio si installano le sue immagini, e il Job delle migrazioni del chart vecchio non trova nulla da applicare.
2. **Lo schema del database resta quello nuovo**: Django non annulla migrazioni che il codice vecchio non conosce. Le regole del progetto (colonne nuove nullable o con `db_default`, data migration separate) fanno sì che il codice della versione precedente giri sullo schema nuovo. Se una migrazione non lo permette:
   - prima di tornare indietro, con le immagini ancora nuove, riporta indietro le migrazioni (sono reversibili): `kubectl -n oilmillsoft exec deploy/oilmillsoft-backend -- python manage.py migrate oilmill <ultima migrazione della versione precedente>`;
   - oppure ripristina il database da un backup di CNPG.
3. **Con Helm, senza Flux** (un'installazione di prova): `helm rollback oilmillsoft <revisione> -n oilmillsoft`. Con Flux sospendi prima la `HelmRelease` (`flux suspend helmrelease oilmillsoft -n oilmillsoft`), altrimenti al giro successivo Flux riapplica la versione del repository.
4. **La correzione** arriva come un nuovo rilascio: una pull request `fix: ...` fusa su `main` rilascia la patch.

Una release GitHub sbagliata si può segnare come pre-release o modificarne le note, ma il tag resta. Le immagini e il chart pubblicati non si cancellano: un cluster potrebbe usarli.

## Dipendenze (Renovate)

`renovate.json` configura l'app Renovate di GitHub (quella di Mend, come in `lucaam/social-media-reuploader`: nessun workflow self-hosted).

- Gestori: npm (radice, `apps/web-ui`, `docs/manuale`), uv e PEP 621 (`apps/backend/pyproject.toml` e `uv.lock`), pip-compile (i lock con gli hash: `requirements.lock` e `requirements-dev.lock` di `services/ingestion` e di `dev/simulators`, `scripts/release/requirements.lock`), pip (`requirements-docs.txt` del sito della documentazione), Docker nei Dockerfile e nei compose, fissati per digest, GitHub Actions fissate per SHA, gli strumenti nei workflow (commenti `# renovate:`), Valkey nel chart (tag e digest), gli hook di pre-commit.
- Tipi dei commit:
  - `fix(deps)` per quello che finisce nelle immagini e nel chart: le dipendenze runtime del backend, del bundle della web-ui e del manuale, il lock dell'ingestion, le immagini base dei Dockerfile, Valkey, la manutenzione dei lockfile. Fonderli rilascia una patch;
  - `chore(deps)` e `ci(deps)` per gli strumenti: nessun rilascio.
  Ogni gruppo contiene aggiornamenti di un solo tipo: il titolo di una pull request fusa da sola non nasconde mai un aggiornamento delle immagini dietro un `chore`.
- **Automerge.** Minor, patch, digest, pin e la manutenzione settimanale dei lockfile si fondono da soli (squash, con l'auto-merge di GitHub) quando passano i controlli richiesti del ruleset di `main`. Le release nuove di npm e PyPI aspettano 3 giorni prima di poter essere fuse.
- **Calendario**, come nei riferimenti: pull request raggruppate il lunedì tra le 0 e le 5 (Europe/Rome):
  - `fix(deps)`: `python runtime dependencies`, `npm runtime dependencies`, `image bases` (le immagini base dei tre Dockerfile e Valkey), `lock file maintenance`;
  - `chore(deps)`: `dev tools` (dipendenze di sviluppo, Playwright, `requirements-docs.txt`, pre-commit, compose e immagini di sviluppo), `pin dependencies`;
  - `ci(deps)`: `CI`.
  Al massimo qualche rilascio patch a settimana.
- **Major**: una pull request per ecosistema (`npm major updates`, `python major updates`, `docker major updates`, `CI major updates`), mai fusa da Renovate, con il tipo `fix(deps)` (o `ci(deps)` per i workflow): può contenere una dipendenza delle immagini. Lo stesso per una nuova versione di Python, Node o Postgres in un'immagine (`language versions`), che per Renovate è un tag minor.
- **Lock di pip-compile.** pip-compile di Renovate rilancia il comando scritto in testa a ogni lock (ad esempio `services/ingestion/requirements.lock`). Ogni opzione con un argomento vuole l'uguale (`--extra=dev`, `--python-version=3.12`, `--output-file=requirements.lock`) e `-o` non è accettato: altrimenti salta quel file, che non compare tra le dipendenze rilevate della dashboard.

## Impostazioni una tantum

1. **App Renovate.** Installala sul repository: *github.com/apps/renovate → Configure*, poi in *Repository access* aggiungi `lucaam/oilmillsoft` (se l'installazione dell'account è su repository selezionati). Senza l'app non succede nulla: i riferimenti non usano un workflow self-hosted. Il `renovate.json` c'è già, quindi niente pull request di onboarding.
2. **Controlli richiesti.** L'automerge di Renovate si affida all'auto-merge di GitHub: senza controlli richiesti nel ruleset di `main`, una pull request di Renovate verrebbe fusa subito. Aggiungi al ruleset i job di `ci.yml` e *Release dry run* prima di attivare l'app.
3. **Pacchetti GHCR** (dopo il primo rilascio): `oilmillsoft-backend`, `oilmillsoft-web`, `oilmillsoft-ingestion` e `charts/oilmillsoft` nascono privati. Rendili pubblici (*Package settings → Change visibility → Public*): Flux e il cluster li scaricano senza credenziali, e la verifica cosign ha bisogno delle firme. Ogni pacchetto deve avere questo repository in *Manage Actions access* con il ruolo *Write* (automatico per i pacchetti creati dal workflow).
4. **Tag.** Il ruleset *release tags* (`refs/tags/v*`: niente aggiornamenti, cancellazioni o force push) c'è già. Facoltativo: *Settings → General → Releases → Enable release immutability* (compatibile con il workflow, che carica il `.tgz` su una bozza prima di pubblicarla).

## Verifica di firme e provenienza

Le firme sono keyless: l'identità è il workflow di rilascio di questo repository, su `main`.

```bash
for component in backend web ingestion; do
  cosign verify "ghcr.io/lucaam/oilmillsoft-$component:0.1.0" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity-regexp '^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$'
  gh attestation verify "oci://ghcr.io/lucaam/oilmillsoft-$component:0.1.0" --repo lucaam/oilmillsoft
done
cosign verify ghcr.io/lucaam/charts/oilmillsoft:0.1.0 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$'
gh attestation verify oilmillsoft-0.1.0.tgz --repo lucaam/oilmillsoft    # il .tgz allegato alla release
```

L'SBOM di un'immagine: `docker buildx imagetools inspect ghcr.io/lucaam/oilmillsoft-backend:0.1.0 --format '{{ json .SBOM }}'`. Flux verifica il chart da solo (`spec.verify` dell'`OCIRepository`, in [docs/deploy/kubernetes.md](docs/deploy/kubernetes.md)).

### Gli allegati della release

Accanto a `oilmillsoft-X.Y.Z.tgz` c'è `oilmillsoft-X.Y.Z.tgz.intoto.jsonl`: il bundle Sigstore della provenienza SLSA del `.tgz`, su una riga, firmato keyless dalla stessa identità. È l'attestazione di GitHub che `gh attestation verify` trova online, in un file: si verifica anche senza l'API delle attestazioni di GitHub.

```bash
gh release download vX.Y.Z --repo lucaam/oilmillsoft
cosign verify-blob-attestation oilmillsoft-X.Y.Z.tgz \
  --bundle oilmillsoft-X.Y.Z.tgz.intoto.jsonl --type slsaprovenance1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$'
gh attestation verify oilmillsoft-X.Y.Z.tgz --repo lucaam/oilmillsoft \
  --bundle oilmillsoft-X.Y.Z.tgz.intoto.jsonl \
  --signer-workflow lucaam/oilmillsoft/.github/workflows/release.yml --source-ref refs/heads/main
```

Tutti e due rispondono con errore se il `.tgz` non è quello della provenienza (sha256 diverso) o se l'ha firmata un altro workflow o un altro branch. Le release pubblicate prima di questo allegato hanno solo il `.tgz` e la sua attestazione online: per loro vale il `gh attestation verify` senza `--bundle` del blocco precedente.

Il nome `*.intoto.jsonl` è quello che OpenSSF Scorecard legge come provenienza (controllo *Signed-Releases*, sulle ultime 5 release con allegati: 10 su 10 quando tutte l'hanno, 8 con la sola firma). Il cluster non cambia: Flux scarica il chart da GHCR, non dalla release, e ne verifica la firma cosign (`spec.verify` dell'`OCIRepository`, la stessa identità); il chart installa le immagini per `tag@digest`, i digest degli indici firmati.

## Problemi

- *Nessun rilascio dopo il merge*: il titolo della pull request non era rilasciabile (`chore`, `docs`, ...: vedi il riepilogo del job *Version*), oppure il gate è fallito; in quel caso ci riprova il run notturno. Per forzarne uno: un'esecuzione manuale con `bump`.
- *Image, Image index o Chart falliti*: non è stato pubblicato nulla, ci sono solo digest senza tag. *Re-run failed jobs* riprova con la stessa versione; altrimenti la ricalcolano il push successivo o il run notturno.
- *Publish fallito a metà*: i tag delle immagini (e forse il chart) possono essere già pubblici, il tag Git no. *Re-run failed jobs* rifà *publish* dall'inizio: ogni passo si può ripetere.
- *`vX.Y.Z exists already`*, *`vA.B.C is a higher release than vX.Y.Z`* o *`... is already in the release vA.B.C`*: è stato rilanciato un run vecchio dopo un rilascio che contiene i suoi commit. Non c'è nulla da fare né da cancellare.
- *`... already exists as a tag outside the history of ...`*: un tag `v*` uguale o maggiore della versione successiva non è nella storia del commit. Su un branch indietro rispetto a `main`, fai il rebase. Su `main` il tag è stato creato fuori dal workflow: se non ha una release pubblicata, fallo cancellare da chi amministra il ruleset e rilancia. **Mai cancellare il tag di una release pubblicata.**
- *`cannot read the tags of ...`*: l'API di GitHub non ha risposto e la guardia si è fermata per prudenza. *Re-run failed jobs* più tardi.
- *`denied: permission_denied` al push di un'immagine*: vedi il punto 3 delle impostazioni.
- *Il gate non parte* (`workflow_call` mancante): `ci.yml` deve avere il trigger `workflow_call`.

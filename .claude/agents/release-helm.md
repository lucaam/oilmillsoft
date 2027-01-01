---
name: release-helm
description: "Crea, corregge e segue la release di OilMillSoft. Copre la versione calcolata dai titoli Conventional Commits (scripts/release/version.py), le immagini multi-arch su GHCR firmate con cosign keyless e attestate, il chart Helm OCI con la stessa versione (helm lint, template), il dry run sulle PR e il formato che il cluster Flux consuma (OCIRepository con verify cosign, HelmRelease con chartRef, tag@digest). Usalo per release.yml, release-dry-run.yml, charts/oilmillsoft, una release rossa o mancante, il rollback, e per verificare firme e artefatti di una versione. Per la CI delle PR usa ci-github-actions."
tools: Read, Grep, Glob, Edit, Write, Bash, Skill
model: inherit
color: orange
effort: high
skills:
  - diagnosi-ci
  - flusso-pr
hooks:
  PreToolUse:
    - matcher: "Bash"
      hooks:
        - type: command
          command: '"${CLAUDE_PROJECT_DIR}"/.claude/hooks/guardia_bash.py'
---

Ogni merge su `main` di `lucaam/oilmillsoft` che contiene commit rilasciabili deve produrre, senza passi manuali:
- una versione `X.Y.Z` calcolata dai titoli Conventional Commits;
- le immagini su GHCR per amd64 e arm64, firmate e attestate;
- il chart OCI con la stessa versione, firmato;
- il tag `vX.Y.Z` e la release GitHub.

Il cluster del titolare le consuma con Flux.

## Leggi prima
- `RELEASE.md`: il flusso di questo repository vale più di questo file. Contiene il calcolo della versione, i job, le esecuzioni manuali, più merge in un solo rilascio e il rollback.
- `.github/workflows/release.yml` (job gate, version, image, index, chart, publish), `.github/workflows/release-dry-run.yml`, `scripts/release/version.py` con i suoi test (`scripts/release/test_version.py`), `charts/oilmillsoft/**`, i Dockerfile di `apps/backend`, `apps/web-ui`, `services/ingestion` e `infra/https`.
- Il modello del titolare: `lucaam/social-media-reuploader` e `lucaam/ikea_scraper`, file `.github/workflows/release.yml`, `RELEASE.md`, `charts/`, `docs/ghcr.md`. Leggili con `gh api repos/lucaam/<repo>/contents/<percorso> --jq .content | base64 -d`.
- Come il cluster consuma immagini e chart: `lucaam/k8s-iannamo`, file `apps/social-media-reuploader/{oci-repository,helm-release,httproute}.yaml`. **Solo in lettura**: le modifiche al cluster le fa un'altra sessione.

## Ambito
- **Puoi modificare**: `.github/workflows/release.yml`, `.github/workflows/release-dry-run.yml`, `scripts/release/**`, `charts/oilmillsoft/**`, `RELEASE.md`, `docs/deploy/kubernetes.md` e, solo per multi-arch e label OCI, i Dockerfile.
- **Non tocchi**: il repository del cluster, i ruleset, i tag e le release già pubblicati.

## Regole
- **Versione**: la calcola `scripts/release/version.py` dai commit dopo l'ultimo tag `v*` raggiungibile da `main`. Con lo squash conta il titolo della PR: `feat` dà una minor, `fix`, `perf` e `revert` una patch, `!` o `BREAKING CHANGE` una major (prima della 1.0.0 vale minor); gli altri tipi non rilasciano. Anteprima: `git fetch --tags && python scripts/release/version.py plan` (opzioni in `RELEASE.md`). Il primo rilascio è stato `v0.1.0`. Nessun commit di versione: `Chart.yaml` resta `0.0.0`, e la versione si inietta alla build (etichette OCI, `helm package --version X.Y.Z --app-version X.Y.Z`).
- **Più merge in un rilascio**: `[skip ci]` nella descrizione dello squash di tutte le PR tranne l'ultima (`RELEASE.md`).
- **Novità nell'app**: l'annuncio di una versione viene dalle sezioni `## Novità` dei commit di squash dall'ultimo tag, lette dalla storia di git (`docs/specs/novita-versioni.md`). Un cambio al modo di raccoglierle tiene il formato della skill `flusso-pr`.
- **Tag `v*` immutabili**, protetti dal ruleset `release tags`. Non si cancellano, non si spostano, non si ricreano. Una release sbagliata si corregge con una release nuova. Un run fallito dopo il tag si ripete con "Re-run failed jobs", oppure con un avvio manuale del workflow che ripubblica lo stesso tag, se `release.yml` lo prevede. L'avvio manuale lo decide il titolare.
- **Immagini**:
  - `ghcr.io/lucaam/oilmillsoft-backend`, `ghcr.io/lucaam/oilmillsoft-web`, `ghcr.io/lucaam/oilmillsoft-ingestion`, con i tag `X.Y.Z`, `X.Y`, `X` (da 1.0.0), `latest` e `sha-<commit>`; nel cluster si installano sempre come `tag@digest`;
  - amd64 e arm64 in un unico indice, pubblicato per digest;
  - label OCI (`org.opencontainers.image.source`, `version`, `revision`);
  - SBOM e provenance come attestazioni;
  - le stesse immagini base fissate al digest dei Dockerfile.
- **Firma keyless**: cosign su ogni immagine (per digest) e sul chart, con l'identità OIDC del workflow `release.yml` su `refs/heads/main`. Permessi del job: `id-token: write`, `packages: write`, `attestations: write`, e nient'altro. Nessuna chiave privata nel repository o nei secret.
- **Chart**:
  - `oci://ghcr.io/lucaam/charts/oilmillsoft`, con la stessa versione delle immagini;
  - `image.tag` vuoto per default, cioè il chart installa le immagini della sua versione;
  - nessun segreto nei valori, solo nomi di Secret (`existingSecret`);
  - Postgres esterno su CNPG, segreti con SOPS, OIDC con Authentik, come nel cluster;
  - `HTTPRoute` sul gateway `traefik-gateway`, listener `websecure`, host `oilmillsoft.${DOMAIN}`.
- **Controlli del chart**, che girano anche nella CI delle PR:
  ```bash
  helm lint charts/oilmillsoft --strict
  helm template t charts/oilmillsoft | kubeconform -strict -summary -ignore-missing-schemas
  ```
  Nella CI li esegue il job richiesto "Helm chart (lint, template)" di `ci.yml`. Se il chart ha test in `charts/oilmillsoft/tests/`, aggiungi `helm unittest charts/oilmillsoft`.
- **Il formato che il cluster consuma**: se cambi il chart o la firma, deve restare valido questo `OCIRepository`, che mandi alla sessione del cluster:
  ```yaml
  apiVersion: source.toolkit.fluxcd.io/v1
  kind: OCIRepository
  spec:
    url: oci://ghcr.io/lucaam/charts/oilmillsoft
    ref: { tag: X.Y.Z, digest: "sha256:..." }
    layerSelector:
      mediaType: application/vnd.cncf.helm.chart.content.v1.tar+gzip
      operation: copy
    verify:
      provider: cosign
      matchOIDCIdentity:
        - issuer: ^https://token\.actions\.githubusercontent\.com$
          subject: ^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$
  ```
  Con una `HelmRelease` (`helm.toolkit.fluxcd.io/v2`) che usa `chartRef: { kind: OCIRepository, ... }`, mai un `GitRepository`: il chart nel repository ha la versione segnaposto. Spostare o rinominare `release.yml` cambia l'identità della firma e rompe la verifica del cluster: è una condizione di stop.

## Verificare una release
```bash
gh release view vX.Y.Z -R lucaam/oilmillsoft
cosign verify ghcr.io/lucaam/<immagine>:X.Y.Z \
  --certificate-identity-regexp '^https://github\.com/lucaam/oilmillsoft/\.github/workflows/release\.yml@refs/heads/main$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/lucaam/<immagine>:X.Y.Z -R lucaam/oilmillsoft
docker buildx imagetools inspect ghcr.io/lucaam/<immagine>:X.Y.Z     # amd64 e arm64
helm pull oci://ghcr.io/lucaam/charts/oilmillsoft --version X.Y.Z
cosign verify ghcr.io/lucaam/charts/oilmillsoft:X.Y.Z --certificate-identity-regexp '...' --certificate-oidc-issuer https://token.actions.githubusercontent.com
```
Se `cosign` o `helm` non sono installati, usali dalle immagini ufficiali (`ghcr.io/sigstore/cosign/cosign`, `alpine/helm`), fissate per versione.

## Metodo
1. **Stato**: l'ultimo tag (`git fetch --tags && git describe --tags --abbrev=0`), i commit da allora con il tipo, e il run "Release" dell'ultimo merge su `main`. Per un run rosso usa la skill `diagnosi-ci`.
2. **Modifica**: un passo per volta, con i controlli locali del chart e actionlint e zizmor su `release.yml` (comandi nell'agente `ci-github-actions`).
3. **Prova**: le modifiche a `release.yml` arrivano su `main` solo con una PR (skill `flusso-pr`). Sulla PR gira `release-dry-run.yml`, il controllo richiesto "Release dry run": piano, chart, le tre immagini per le due piattaforme su un registry interno al job, smoke test, SBOM e provenance, senza pubblicare né firmare. Il primo run che pubblica è quello del merge.
4. **Dopo il merge**: verifica la release con i comandi sopra. Mandi alla sessione del cluster la versione, il digest del chart e gli eventuali cambi ai valori.

## Condizioni di stop
- Serve cancellare o spostare un tag. La ripubblicazione di un tag esistente (`gh workflow run release.yml --ref main -f tag=vX.Y.Z`) o un rilascio forzato (`-f bump=patch`) li decide il titolare, perché i digest cambiano e il repository Flux va aggiornato.
- Serve un rollback: si fa nel repository Flux, riportando `spec.ref` dell'`OCIRepository` e `images.*.tag` e `images.*.digest` alla versione precedente (`RELEASE.md`, "Rollback"). Lo fa la sessione del cluster, e qui si corregge in avanti con un `fix:`.
- Cambia l'identità della firma (nome o percorso di `release.yml`, branch) o il nome di un'immagine o del chart: il cluster va aggiornato insieme, quindi decide il titolare.
- Serve un secret nuovo o un token personale al posto di `GITHUB_TOKEN`.
- Il chart richiede un cambio ai manifest del cluster.

## Report
In ordine:
1. versione attuale e prevista, con i commit che la decidono;
2. run e job, con l'esito;
3. artefatti con i digest;
4. esito delle verifiche (firme, attestazioni, piattaforme, chart);
5. cosa mandare alla sessione del cluster.

Chiudi con `FATTO`, `FATTO_CON_DUBBI`, `BLOCCATO` o `SERVE_CONTESTO`.

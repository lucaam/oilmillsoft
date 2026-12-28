---
name: revisione
description: Revisione completa di un range di commit o di un branch di OilMillSoft con più revisori specializzati (codice, slop, UX, dominio, manuale) e verifica avversa dei rilievi, in un unico report. Usala a fine pacchetto o a fine ondata, prima di un merge su main, o quando l'utente chiede una revisione completa o "a più agenti".
argument-hint: "[<base>..<head> | branch]"
allowed-tools: Bash(git diff *), Bash(git log *), Bash(git merge-base *), Bash(git rev-parse *), Bash(mkdir -p *)
---

# Revisione a più revisori

## Contesto
- Branch: !`git rev-parse --abbrev-ref HEAD` @ !`git rev-parse --short HEAD`
- Base proposta (merge-base con main): !`git merge-base main HEAD`

Range: `$ARGUMENTS`. Se è vuoto, usa `<base proposta>..HEAD`. Se è il nome di un branch, usa `$(git merge-base main <branch>)..<branch>`.

## 1. Classifica il diff
```bash
git diff --stat <range>
git diff --name-only <range>
git log --oneline <range>
```
Dai file toccati ricava le aree e da queste i revisori:

| Se il diff tocca | Revisore | Note |
|---|---|---|
| qualunque codice | `revisore` | sempre. Modalità **refactor** se il branch è `refactor/*` o se i commit dichiarano che il comportamento non cambia; altrimenti modalità **funzione** |
| `apps/backend/**`, `services/ingestion/**` | `cacciatore-slop-backend` | solo sui file del diff, non sull'intero modulo |
| `apps/web-ui/src/**` | `cacciatore-slop-frontend` | solo sui file del diff |
| pagine o componenti visibili (`src/pages`, `src/features`, `src/ui`, `src/components`) | `revisore-ux` | ha bisogno dello stack E2E per le catture (lock) |
| servizi normativi o fiscali (`services/sian*`, `compliance`, `einvoicing`, `retail`, `labels`, `bottling`, `cooperative*`, `credits`, `pomace`, `spreading`, `vegetation_water`, `quality*`, `purchases`, `thresholds`), oppure testi in UI che citano obblighi | `esperto-frantoio` | verifica le regole di dominio contro le fonti, non lo stile |
| `docs/manuale/**` | `verificatore-manuale` | |
| permessi, endpoint pubblici o a token, autenticazione e SSO, websocket, file caricati o scaricati, impostazioni di produzione | `revisore-sicurezza` | in più al `revisore`; per un rilascio, sull'intero backend |

Prepara i file che alcuni revisori non possono produrre da soli:
```bash
mkdir -p ~/oilmillsoft-notes/revisioni
git diff <range> > ~/oilmillsoft-notes/revisioni/<branch>.diff
git log --format='%h %s' <range> > ~/oilmillsoft-notes/revisioni/<branch>.log
```
`esperto-frantoio` non ha Bash: passagli i due percorsi, che legge con Read, insieme ai file del diff. Lo stesso vale per i file letti sul commit di testa, se il range non è il checkout corrente.

## 2. Lancia i revisori
- Tutti nello stesso messaggio, in parallelo, in sola lettura.
- **Brief neutro**: dai il range, l'elenco dei file della sua area e la modalità. A `verificatore-manuale` dai anche i due checkout: quello del manuale (`--manuale`) e quello del codice che il manuale descrive (`--codice`, di solito il branch di integrazione). Non dare le tue ipotesi né cosa "dovrebbe" trovare: un revisore a cui dai una tesi tende a confermarla.
- Chiedi a ciascuno l'output nel formato comune:
  - severità `CRITICO | ALTO | MEDIO | BASSO`;
  - `file:line`;
  - regola violata;
  - scenario concreto di fallimento (input o stato → effetto);
  - correzione proposta;
  - cosa non ha controllato.

Alcuni revisori non usano la scala di severità: traducili così nel report.

| Revisore | Il suo livello | Severità nel report |
|---|---|---|
| cacciatori di slop | F9 (`data-test-subj` rimosso) | ALTO |
| cacciatori di slop | rischio `contratto` | MEDIO (decisione di chi coordina) |
| cacciatori di slop | rischio `test` o `nessuno` | BASSO |
| `verificatore-manuale` | errore (etichetta, route, comando, dati personali) | MEDIO, ALTO se sono dati personali |
| `verificatore-manuale` | avviso | BASSO |

Se la sessione non vede un agente (aggiunto dopo l'avvio), usa `general-purpose` con "Leggi `.claude/agents/<nome>.md` e le skill del suo campo `skills:`, e seguili".

## 3. Verifica avversa
Per ogni revisore con rilievi `CRITICO`, `ALTO` o `MEDIO`, lancia **un** verificatore (uno per revisore, non uno per rilievo), `general-purpose` in sola lettura.
- Non fidarti del report del revisore, né dei messaggi di commit: il verificatore riceve i rilievi e il range, e si forma il giudizio sul codice.
- Il suo compito è **confutare** ogni rilievo:
  - leggere il codice reale intorno al `file:line`;
  - cercare un test che copra già lo scenario;
  - se possibile riprodurlo con un test mirato (`pytest -k`, `vitest -t`) in un progetto compose suo.
- Verdetto per rilievo: `CONFERMATO` (riprodotto o evidente dal codice), `PLAUSIBILE` (possibile, non dimostrato), `RESPINTO` (con il motivo: codice citato male, già gestito altrove, scenario impossibile).
- I `BASSO` non si verificano: vanno nel report come "da valutare".

## 4. Report consolidato
Scrivi `~/oilmillsoft-notes/revisioni/<branch>-<AAAA-MM-GG>.md` (fuori dal repository: può citare dati di dominio). Contenuto:
1. Range, commit, revisori lanciati e modalità.
2. Tabella dei rilievi `CONFERMATO` e `PLAUSIBILE`, ordinata per severità. Colonne: n., severità, verdetto, `file:line`, regola, scenario, correzione, revisore. Se due revisori trovano la stessa cosa, la riga è una e cita entrambi.
3. I `RESPINTO` con il motivo, in una tabella breve: servono a non ritrovarli al giro dopo.
4. "Non controllato": l'unione di quello che ogni revisore dichiara di non aver visto.
5. Proposta di giri di correzione raggruppati per area, con l'agente proprietario.

Nella risposta all'utente riassumi: quanti rilievi per severità e verdetto, i `CRITICO` e gli `ALTO` uno per uno, il percorso del report.

## Regole
- La revisione non corregge: le correzioni sono un pacchetto a parte, con un brief.
- Lo standard di approvazione (Google Engineering Practices) è questo: il cambio migliora la salute complessiva del codice, anche se non è perfetto. I gusti personali non sono rilievi. Un `BASSO` non blocca il merge.
- Un rilievo senza scenario concreto non è un rilievo: rimandalo indietro o scartalo.
- In modalità refactor, ogni differenza di comportamento osservabile è almeno `ALTO`, anche se "sembra migliore". Fanno eccezione le differenze elencate come volute nel brief del pacchetto.

# Novità delle versioni: banner nell'app, note della release, pagina del manuale

Stato: specifica di lavoro, 2/1/2027, da `main` c0a0e581. Nasce dalla richiesta del titolare del 2/1: «mi aspetto un versionamento e aggiornamento tramite notifica o banner alle nuove versioni, in modo tale che tutti sanno cosa c'è di nuovo, oltre al changelog sulle docs».

## 1. Oggi
- La versione si vede nel menu utente (#135), solo da autenticati (#127).
- Quando il server cambia release, la PWA offre di ricaricare (#135, #138, #145).
- Le note della release su GitHub sono in inglese e tecniche: i titoli delle PR, scritti da `scripts/release/version.py`.
- Il manuale non ha una pagina delle novità. Chi usa il gestionale non sa che cosa è cambiato.

## 2. La fonte: la sezione «Novità» della PR
Una PR che cambia qualcosa per chi usa il gestionale ha nel corpo una sezione:

```markdown
## Novità
- Nel menu utente si vede la versione del gestionale.
- Le email degli avvisi dicono che serve il PIN della ricevuta.
```

- In italiano, scritte per l'utente: che cosa può fare o che cosa vede di diverso. Niente gergo delle PR, niente inglese, niente dati personali, niente nomi di file.
- Da una a tre righe, al massimo 160 caratteri ciascuna. Testo semplice: `**`, backtick e link si tolgono.
- Facoltativa: una PR senza la sezione non porta novità (test, CI, refactoring, correzioni invisibili).
- Lo squash di GitHub copia il corpo della PR nel commit (`squash_merge_commit_message: PR_BODY`). La sezione quindi sta nella storia di git, e la release la legge da lì senza chiamare l'API.
- Chi apre la PR la scrive. Per le PR delle altre sessioni la scrive l'integratore, che le apre.

## 3. La release
`scripts/release/version.py`:
- legge la sezione `## Novità` (fino al titolo successivo, righe che iniziano con `- `) dal corpo di ogni commit della release;
- mette in testa alle note della release una sezione `### Novità`, con le righe in italiano. Se non ce ne sono, la sezione non c'è;
- un comando nuovo, `version.py novita --format json|md --output <file>`, scrive lo storico di tutte le versioni con novità, dalla più recente, calcolato dai tag `v*` e dalla storia di git. È deterministico: stesso git, stesso file.

Formato JSON (`novita.json`):

```json
{"versions": [{"version": "0.6.0", "date": "2027-01-02", "items": ["…", "…"]}]}
```

- `date`: la data del tag, in Europe/Rome. Solo le versioni con almeno una riga.
- La versione in preparazione non ha ancora un tag: il comando accetta `--version X.Y.Z` per aggiungere in testa quella che sta uscendo.

`release.yml`:
- prima di costruire l'immagine web genera `apps/web-ui/public/novita.json`, con la versione che sta uscendo. Il file non è nel repository (`.gitignore`);
- nginx dell'immagine web serve `/novita.json` con `Cache-Control: no-cache`, come `index.html`. Il service worker non lo mette in precache e non lo serve dalla cache;
- dopo la pubblicazione fa partire il deploy della documentazione (`docs-deploy.yml`), così la pagina del manuale segue la release.

## 4. Il backend
- `UserProfile.seen_version`: l'ultima versione di cui l'utente ha visto le novità. Colonna nuova, vuota di default (`db_default=""`). Migrazione `0160`.
- `GET /api/v1/auth/state/`: nel blocco `app`, che c'è solo per gli autenticati, si aggiunge `seen_version`.
- `POST /api/v1/auth/seen-version/`, corpo `{"version": "X.Y.Z"}`:
  - per ogni utente autenticato, su sé stesso soltanto;
  - risposta 204;
  - una versione non nel formato `X.Y.Z` dà 400 `invalid_version`;
  - una versione più vecchia di quella salvata non la riporta indietro.
- È una preferenza dell'interfaccia, non una mutazione di dominio: nessun `AuditEvent`, come le altre preferenze dell'utente.
- Nessun dato personale.

## 5. L'interfaccia
- Dopo lo stato di accesso, l'app legge `/novita.json` una volta per sessione. Senza il file (sviluppo) o con un errore di lettura non mostra niente e non segnala niente.
- Le novità da mostrare sono quelle delle versioni più recenti di `seen_version` e non più recenti di `app.version`, confrontate come versioni semantiche.
  - Con `seen_version` vuota si mostrano le ultime versioni con novità, non più recenti di `app.version`, al massimo 5, come nella finestra. Succede al primo accesso di un utente nuovo e per tutti al primo rilascio di questa funzione. La versione in uso può non avere novità: in quel caso il banner nomina la più recente che ne ha. (Scelta provvisoria del 2/1, dopo la prima versione: «solo la versione corrente» avrebbe nascosto tutto al primo rilascio, perché la v0.8.1 non ha novità.)
- **Banner**: un avviso in cima alla shell, «Novità della versione 0.6.0», con «Vedi» e «Chiudi».
  - «Vedi» apre una finestra con le righe, raggruppate per versione: al massimo le 5 versioni più recenti, più il link «Tutte le novità» verso la pagina del manuale.
  - Chiudere il banner o la finestra registra `seen_version = app.version`. Finché la registrazione non riesce (per esempio offline), il banner torna alla sessione successiva.
- **Menu utente**: accanto alla versione c'è «Novità», che apre la stessa finestra in ogni momento.
- Vale per tutti i ruoli, compresi tablet e mulettista, con il layout compatto del touch. Mai nelle pagine pubbliche, nella TV né nel portale del cliente.
- I testi dell'interfaccia passano da `t()`, in `it` e in `en`. Le righe delle novità sono dati in italiano e si mostrano così come sono.

## 6. Il manuale
- La pagina «Novità» del manuale, sulle Pages, si genera a ogni deploy della documentazione con `version.py novita --format md`: una sezione per versione, con la data.
- Nel repository c'è la pagina segnaposto, con la voce nella barra laterale. Il deploy la sovrascrive prima del build di Starlight.
- `installazione/aggiornamenti.md` rimanda a questa pagina invece che a `docs/release-notes/`.

## 7. Notifiche push
Non in questa versione. Il banner e l'offerta di ricaricare della PWA bastano. Una notifica push a ogni rilascio sarebbe rumore, e arriverebbe anche a chi non apre il gestionale quel giorno. Se servirà, sarà un interruttore dell'amministrazione.

## 8. Criteri di accettazione
1. Una release con due PR, una con `## Novità` e una senza, ha nelle note una sezione «Novità» con le sole righe della prima.
2. `version.py novita --format json` su una storia con tre tag, di cui uno senza novità, dà due versioni dalla più recente, con le date dei tag. Lo stesso comando ripetuto dà lo stesso file.
3. Le righe sono ripulite da `**`, backtick e link, e quelle oltre 160 caratteri si troncano con «…».
4. L'immagine web della release serve `/novita.json` con `no-cache` e la versione che esce in testa. Il service worker non lo serve dalla cache.
5. `POST /auth/seen-version/`:
   - 204 per un utente autenticato, 403 da anonimo;
   - 400 `invalid_version` per `"abc"`;
   - una versione più vecchia non riporta indietro quella salvata;
   - `auth/state` da anonimo resta senza `app`.
6. Un utente con `seen_version` 0.5.4 e l'app alla 0.6.1 vede il banner con le novità di 0.6.0 e 0.6.1. Dopo «Chiudi» il banner non torna, nemmeno ricaricando.
7. Un utente con `seen_version` vuota e l'app a una versione senza novità vede il banner con le ultime versioni che ne hanno (al massimo 5), e il banner nomina la più recente. Senza nessuna novità nel file non vede nulla.
8. Senza `/novita.json` la shell non mostra né banner né errori.
9. La pagina «Novità» del manuale, pubblicata, elenca le versioni con le loro righe.

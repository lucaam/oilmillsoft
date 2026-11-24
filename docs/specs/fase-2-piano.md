# Fase 2 — piano di esecuzione

Questo piano mette in ordine le tre specifiche. Il dettaglio di ogni pacchetto (file posseduti, criteri di accettazione, E2E) resta nelle specifiche.

| Specifica | Contenuto | Pacchetti |
|---|---|---|
| [fase-2-ux-offline.md](fase-2-ux-offline.md) | Coda a corsie, un solo modello di lista, tablet e telefono, offline-first con outbox e conflitti, catalogo E2E (74 casi) | WP0–WP9 |
| [fase-2-funzioni-competitor.md](fase-2-funzioni-competitor.md) | Olio in kg e resa, provenienza, listino servizi e addebiti, ricevuta con QR e PIN, portale cliente, molenda, statistiche di campagna, modelli "olio pronto" | fondamenta + F1–F8 |
| [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md) | Crediti e incassi, avvisi e solleciti, soglie normative con fonti, mappatura SIAN | WP-PAG, WP-LIM, WP-NOT |
| [amministrazione-sian.md](amministrazione-sian.md) | Tetto di autoconsumo per cliente, giacenze per proprietario (T0B), confezionamento con lotti e DDT, registro SIAN con bozze e revisione, riconciliazione fiscale, nocciolino | ADM-1…ADM-6 |
| [amministrazione-sian-pacchetti.md](amministrazione-sian-pacchetti.md) | Pacchetti implementabili delle ondate E ed F, con le fondamenta E0 ed F0, la matrice dei file e cosa prevale sulle specifiche precedenti | E0, ADM-1, F6+ADM-2, WP-PAG+ADM-5, F5, WP-NOT; F0, ADM-3, ADM-4, ADM-6 |

## Punto di partenza
- **Fase 1.** Chiusa e committata in locale (fino a `de8fc4d`), sul branch `fase-1/stabilizzazione`. Push e merge su `main` restano da autorizzare.
- **Branch.** La Fase 2 parte da `fase-2/base`, creato da quel commit. Ogni pacchetto lavora su un proprio worktree e branch (`fase-2/<wp>`). L'integrazione avviene su `fase-2/integrazione`.

## Ondate
Al massimo cinque agenti in parallelo. Ogni ondata termina con:
- l'integrazione;
- la suite completa;
- la review del `revisore`;
- un commit locale;
- un resoconto al titolare.

**A — Fondamenta (sequenziale)**
- WP0 della UX: separa i file condivisi (`main.jsx`, route, shell) e introduce il controllo dei permessi `can(user, capability)`.
- Fondamenta delle funzioni competitor:
  - numerazione delle migrazioni (0048 e seguenti, una catena sola);
  - namespace delle traduzioni già creati per ogni pacchetto;
  - punti di aggancio (slot) nelle pagine.

**B — Infrastruttura (5 agenti)**
- WP1: backend `@idempotent`, `version` con `If-Match`, codici di conflitto stabili.
- WP2: modello di lista unico su `DataTable`: chip rapidi, filtri nell'URL, card su telefono.
- WP3: nucleo offline: app shell, cache IndexedDB minimizzata, outbox.
- WP4: infrastruttura E2E: progetti Playwright tablet, telefono e PWA, seed estesi, uno stack per pacchetto.
- WP9: shell: modalità touch, un solo "Annulla" nell'header.

**C — Pagine (5 agenti)**
- WP5: coda a corsie.
- WP6: pesate.
- WP7: clienti.
- WP8: altre liste.
- F1: olio in kg con densità (default 0,916 kg/L, guida SIAN) e resa %.

**D — Funzioni (5 agenti)**
- F2: provenienza sulla pesata.
- F3: listino servizi e addebiti per partita.
- F4: ricevuta di conferimento con QR e PIN.
- F7: statistiche di campagna.
- F8: modelli di notifica "olio pronto".

**E — Incassi e conformità (5 agenti)**
- WP-LIM: soglie normative e avvisi.
- WP-PAG: crediti, incassi, schermata "Crediti aperti", badge.
- F6: molenda.
- F5: portale cliente.
- WP-NOT: notifiche ufficio e solleciti manuali.

I crediti dipendono da F3 e F6. Se mancano, ripiegano sul calcolo pesate × prezzo, come fanno oggi i ricavi.

**Stato (12/11/2026).** Le ondate A e B sono chiuse su `fase-2/integrazione` (6ddb54c), insieme ai pacchetti SSO e simulatori. La specifica [amministrazione-sian.md](amministrazione-sian.md) propone di unire le ondate D ed E con i pacchetti ADM-1…ADM-6; l'ordine va deciso dal titolare.

**Piano deciso il 13/11/2026** (il titolare: procedere ondata per ondata fino alla fine):
- **C:** WP5 con l'interfaccia di F1, WP6, WP7, WP8 con la dashboard, più la pulizia (codice inutile, sviluppo separato dalla produzione).
- **D:** F2, F3, F4, F7, F8.
- **E:** prima le fondamenta E0 (schema `0060`–`0067`, politiche, seam, slot), poi in parallelo ADM-1 (assorbe WP-LIM), F6 con ADM-2, WP-PAG con ADM-5, F5, WP-NOT.
- **F:** prima le fondamenta F0 (schema `0079`–`0083`: l'ondata E arriva alla `0078`), poi ADM-3, ADM-4 (bozze, revisione, export con adattatore; tracciato ufficiale e credenziali da ottenere), ADM-6.
- Dettaglio in [amministrazione-sian-pacchetti.md](amministrazione-sian-pacchetti.md).

## Regole per ogni pacchetto
- **Proprietà dei file.** Un pacchetto modifica solo i file che possiede: le matrici sono nelle specifiche. Le chiavi di traduzione vanno solo nei namespace del pacchetto, in `it` ed `en`.
- **Verifiche prima del merge:**
  - lint, vitest e build;
  - pytest con `makemigrations --check`;
  - le E2E del pacchetto sul proprio stack (`E2E_PROJECT=oilmill-<wp>-e2e dev/e2e/run.sh`);
  - la suite completa;
  - la review del `revisore`.
- **Invarianti di CLAUDE.md:**
  - Decimal come stringhe;
  - lock e `on_commit`;
  - audit con attore;
  - nessun dato personale nei canali pubblici e nell'outbox;
  - migrazioni reversibili.
- **Remoto.** Conventional Commits. Push, merge e PR solo su conferma del titolare.

## Decisioni
**Prese dal titolare il 2026-11-12:**
- **Avvio.** Si parte da fondamenta e infrastruttura (ondate A e B).
- **Ritiro con saldo aperto.** Solo un avviso, nessun blocco (P-3).
- **Offline senza HTTPS (UX-1 = No).**
  - Niente service worker né ricaricamento senza rete.
  - L'outbox resta in IndexedDB, disponibile anche in HTTP, e invia le operazioni quando la rete torna, a pagina aperta o al primo caricamento con rete.
  - WP3 si limita a cache di lettura, outbox e riconciliazione.
- **Listino.** Diventa la fonte del prezzo di molitura (C-1 = Sì).

Per le altre decisioni, se il titolare non indica altro, valgono le raccomandate.

| # | Decisione | Raccomandata |
|---|---|---|
| UX-1 | HTTPS sulla LAN, necessario per il service worker e il ricaricamento offline | Sì, con una CA locale sul server |
| UX-2 | Creazione e modifica dei clienti offline: dati minimizzati sul dispositivo, al massimo 24 h | Sì |
| UX-3 | Togliere l'archivio per dispositivo; resta quello automatico del server | Sì |
| UX-4 | Un solo "Annulla" più l'annullamento dalla pagina Movimenti. Si tolgono l'undo per card e quello della cancellazione cliente | Sì |
| UX-5 | Drag & drop tra le corsie | No in questa fase |
| C-1 | Il listino diventa la fonte del prezzo di molitura (al kg o al quintale, con minimo) | Sì |
| C-2 | Ogni ristampa della ricevuta genera un nuovo PIN | Sì |
| C-3 | Molenda: percentuale dell'olio, oppure conto convertito a un prezzo dell'olio. Solo restituzione totale | Sì |
| C-4 | Consenso alle notifiche spento per i clienti esistenti | Sì (da confermare con il consulente privacy) |
| C-5 | Prezzi mostrati senza IVA | Sì |
| P-1 | Termini di pagamento per i privati | Saldo al ritiro |
| P-2 | Scadenza dei soci | Fine campagna |
| P-3 | Ritiro con un saldo aperto | Solo avviso, nessun blocco |
| P-4 | Molitura per un produttore senza fascicolo oltre i 350 kg | Conferma con motivo, registrata nell'audit |
| P-5 | Chi raccoglie destinazione dell'olio e fascicolo | L'ufficio, alla prima pesata della campagna |
| P-6 | Informativa privacy aggiornata per pagamenti e solleciti | Sì |

## Da verificare con i professionisti prima del rilascio
Le domande sono elencate in [fase-2-pagamenti-e-limiti.md](fase-2-pagamenti-e-limiti.md) §4.4.
- **Commercialista:** documenti fiscali di acconti e saldi, IVA della molenda e dell'incasso in olio.
- **Consulente privacy:** solleciti, informativa, retention.
- **ICQRF e SIAN:** soglie 200/350/700 kg, codici operazione, cooperazione applicativa.

## Ordine di grandezza
- Una trentina di pacchetti.
- Ogni ondata richiede da uno a tre giorni di lavoro degli agenti, più l'integrazione.
- Il costo in token è elevato: ogni pacchetto è un agente completo con le sue E2E.
- Per questo si procede un'ondata alla volta, con un resoconto e un punto di controllo dopo ognuna.

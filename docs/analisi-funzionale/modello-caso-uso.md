# Modello di un caso d'uso (per chi scrive)

Questa pagina è per chi scrive o aggiorna i casi d'uso. Chi li revisiona legge il [README](README.md).

## A cosa serve un caso d'uso

Ogni caso d'uso descrive **un lavoro concreto del frantoio** e **come lo fa oggi il gestionale**: chi lo fa, in che ordine, che cosa il sistema calcola, impedisce o segnala, e che cosa resta registrato.

Ha due lettori:
- **le persone del frantoio** (titolare, ufficio, pesatore, operatore della molitura), che confermano o correggono ogni regola;
- **chi sviluppa**, che parte dalle regole marcate "da cambiare" per modificare il programma.

Descrive il comportamento **del codice**, non quello delle specifiche: dove le due cose differiscono vale il codice, e la differenza va scritta nelle domande.

## Regole di scrittura

1. **Italiano semplice**, frasi brevi, una informazione per frase. Si scrive per chi lavora in frantoio, non per un programmatore.
2. **Nessun termine tecnico** nella parte per gli utenti: niente nomi di campi, tabelle, endpoint, codici di errore, file, classi, "API", "backend", "serializer", "lock", "409". Si dice "il sistema non lo permette e mostra il messaggio …".
3. **Parole del frantoio**, quelle del [glossario](glossario.md): pesata, partita, molitura, botte, ritiro, molenda, campagna, conto terzi, SIAN.
4. **Etichette dell'interfaccia** tra virgolette basse, come compaiono oggi in italiano (file `apps/web-ui/src/locales/it/<area>.json`): «Valida», «Annulla validazione». L'interfaccia è in rifacimento: si nominano pagine e azioni, **non** la disposizione dello schermo (colonne, colori, posizione dei pulsanti).
5. **Numeri veri**: valori di default, limiti, finestre di tempo, con un esempio calcolato quando c'è un calcolo.
6. **Ogni regola è verificabile**: una persona del frantoio deve poter rispondere "sì, è così" oppure "no, da noi funziona così".
7. **Una regola, un comportamento.** Se una regola contiene "e inoltre", sono due regole.
8. **Gli ID non cambiano mai.** Una regola eliminata resta con la dicitura "(eliminata il gg/mm/aaaa: motivo)"; una regola nuova prende il numero successivo. Le revisioni citano gli ID.
9. **Le scelte provvisorie** (decisioni prese dagli sviluppatori in attesa del titolare, elencate in [piano-ripresa §4](../piano-ripresa.md)) si marcano nella colonna "Tipo" con `· scelta provvisoria` e hanno sempre una domanda collegata.
   - Dal 30/12/2026 il titolare ha chiesto di risolvere le domande aperte nel modo migliore, e le decide l'integratore (piano-ripresa §4.3). Una scelta decisa così si marca `· decisa dall'integratore il gg/mm/aaaa`.
   - La sua domanda resta, con l'ID di sempre, ma il «Perché la chiediamo» comincia con «Decisa dall'integratore il gg/mm/aaaa (scelta N del piano di ripresa): il titolare può cambiarla.». I fascicoli e `domande-aperte.md` la mettono tra le «già decise».
   - Una regola che il programma applica perché lo chiede una norma si marca `· obbligo di legge`. La sua domanda comincia con «Obbligo di legge (<fonte>): il programma lo blocca, non è un'impostazione e il titolare non può cambiarla.» e va tra le «già decise».
   - Restano `· scelta provvisoria` solo le scelte che aspettano una domanda in pausa o un dato del frantoio (piano-ripresa §8). La loro domanda dice dove aspetta, per esempio «In pausa con il commercialista (piano di ripresa §8.1, n. 44).».
10. **Niente dati personali** negli esempi: clienti "Rossi Mario" o "cliente n. 123", mai nomi reali dal database.

## Tipi di regola

La colonna "Tipo" della tabella delle regole usa solo queste parole:

| Tipo | Significato |
|---|---|
| Blocco | il sistema non permette l'operazione |
| Conferma | il sistema chiede una conferma esplicita (a volte con un motivo) e poi lascia fare |
| Avviso | il sistema segnala, ma lascia fare senza chiedere nulla |
| Calcolo | il sistema calcola un valore |
| Automatico | il sistema fa qualcosa da solo, senza che nessuno lo chieda |
| Permesso | chi può fare l'operazione |
| Registro | che cosa resta scritto e consultabile dopo |

Si può aggiungere `· configurabile` quando un'impostazione cambia il comportamento, `· scelta provvisoria` quando il titolare deve ancora confermarlo, e `· decisa dall'integratore il gg/mm/aaaa` quando l'ha deciso l'integratore su delega del titolare, `· obbligo di legge` quando lo chiede una norma.

Quando il programma cambia una regola già scritta, si aggiunge `· cambiata il gg/mm/aaaa`. Nei fascicoli la regola compare evidenziata, così chi l'aveva già confermata la rilegge.

## Aggiornare un caso d'uso dopo una modifica del programma

1. Si riscrive la regola **nello stesso ID**, descrivendo il comportamento nuovo, e si aggiunge `· cambiata il gg/mm/aaaa` nella colonna «Tipo». Una regola nuova prende il numero successivo.
2. Nella riga X corrispondente la «Differenza» resta com'era e si aggiunge «**Risolta in <commit> il gg/mm/aaaa.**». Se la correzione è parziale, si scrive «**In parte risolta in <commit>**: resta …».
3. Se la correzione si discosta dalla «Proposta» (uno *scarto*), lo si scrive nella riga X e si aggiunge una domanda per chi deve rileggerla: «Il programma ora fa così (R…): va bene?».
4. Una domanda a cui la modifica ha già risposto non si cancella: si riscrive come domanda di conferma.
5. Nell'intestazione: `versione` +1, `aggiornato` con la data, `codice` con il commit descritto.

## Struttura del file

Nome: `casi-uso/<area>/UC-<AREA>-<NN>-<titolo-breve>.md`, per esempio `casi-uso/conferimento/UC-CON-01-registrare-pesata.md`.

```markdown
---
id: UC-CON-01
titolo: Registrare la pesata delle olive
area: Conferimento e pesate
attori: [Pesatore, Mulettista, Ufficio]
revisori: [Pesatore, Ufficio, Titolare]
stato: da revisionare
versione: 1
aggiornato: 2026-12-28
codice: 3d385a0
---

# UC-CON-01 · Registrare la pesata delle olive

## In breve
Due o tre frasi: che cosa si fa e perché serve.

## Chi lo fa e quando
Ruoli e momento della giornata o della campagna.

## Prima di iniziare
Che cosa deve già esistere (cliente in anagrafica, campagna aperta, bilancia collegata…).

## Come si svolge
1. Passi numerati del percorso normale, dal punto di vista di chi lavora.
2. …

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | … | … |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | … | Calcolo · configurabile |

## Esempio
Un caso numerico completo, se c'è un calcolo.

## Che cosa resta registrato
Che cosa si vede dopo, nel registro attività, nei documenti, nelle statistiche.

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|

## Casi d'uso collegati
- [UC-CON-02 · …](…): perché è collegato.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | … | Titolare | … |

<!-- tecnico -->
## Riferimenti tecnici
Solo per chi sviluppa: servizi, viste, modelli, test, specifiche, codici di errore. Il fascicolo di revisione non mostra questa sezione.

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R20 | Il codice fa una cosa diversa dalla specifica, o sembra un errore. | Che cosa cambiare, da decidere con la domanda collegata. |
```

Le sezioni "Varianti", "Esempio", "Impostazioni", "Domande" e "Differenze trovate" si omettono se vuote.

**Per chi** è uno o più tra: Titolare, Ufficio, Amministrazione, Pesatore, Mulettista, Molitura (chi usa il tablet della coda), Banco, Socio. Le domande per consulenti esterni (commercialista, ICQRF, privacy, ambiente, HACCP) non vanno qui: sono già raccolte in [piano-ripresa §7](../piano-ripresa.md); se un caso d'uso ne dipende, si cita nella sezione tecnica.

**Differenze trovate** è il posto per ciò che l'analisi scopre: il codice che non fa quello che dice la specifica, un comportamento che sembra un errore, una regola che manca. Ogni differenza rimanda alla regola (`R…`) e, se serve una decisione, alla domanda (`D…`). Le tabelle di regole, varianti e domande sono quelle che il [fascicolo di revisione](README.md#come-si-revisiona) trasforma in caselle da spuntare: la prima colonna deve essere sempre l'ID (`R1`, `V1`, `D1`).

La riga `<!-- tecnico -->` separa la parte per gli utenti da quella per gli sviluppatori: va lasciata esattamente così, subito prima di "Riferimenti tecnici".

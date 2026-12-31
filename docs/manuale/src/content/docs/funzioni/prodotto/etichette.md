---
title: Etichette
description: Articoli del prodotto finito, testi di categoria e di origine, modelli e stampa delle etichette dai lotti, con le regole di legge che il programma controlla.
sidebar:
  order: 3
---
<!-- uc: UC-PRO-03 -->


Le etichette dell'olio confezionato si preparano nella pagina **Prodotto finito**, in tre schede:
- **Articoli**: il prodotto venduto (formato, marchio, diciture);
- **Testi e modelli**: le diciture di categoria e di origine e l'impaginazione;
- **Stampe**: l'anteprima e il PDF delle etichette di un lotto.

Il programma compone l'etichetta dai dati del lotto e dell'articolo. Rifiuta una dicitura che i dati del lotto non giustificano, per esempio "a freddo", biologico o DOP.
Nessun testo di legge è precaricato: le diciture obbligatorie le inserisce il titolare con il consulente.

Dal menu, in **Cantina e produzione**, apri **Prodotto finito**.

Il magazzino dei lotti del frantoio è descritto in [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/).

## Chi può fare cosa

La pagina è del personale d'ufficio: **Tablet**, **Mulettista** e **Visualizzatore** non la vedono.

| Azione | Superuser | Amministratore | Ufficio |
|---|---|---|---|
| Creare e modificare articoli, caricare il logo biologico | sì | sì | sì |
| Inserire e modificare testi di categoria e di origine | sì | sì | sì |
| Confermare un testo (da **Da verificare** a **Verificato**) | sì | sì | no |
| Creare e modificare modelli di etichetta | sì | sì | sì |
| Inserire la TMC e i valori massimi alla TMC di un lotto | sì | sì | sì |
| Vedere l'anteprima, stampare e ristampare | sì | sì | sì |
| Cambiare le regole delle etichette (scheda **Etichette** delle Regole amministrative) | sì | sì | no |

## Prima della prima stampa

Per comporre un'etichetta completa servono:
1. i dati del frantoio (ragione sociale, sede legale, indirizzo dello stabilimento) in [Impostazioni](/manuale/amministrazione/impostazioni/), inseriti da un amministratore;
2. un testo attivo per la categoria dell'articolo e uno per l'origine del lotto, nella scheda **Testi e modelli**;
3. un modello di etichetta;
4. un articolo dello stesso formato e della stessa categoria del lotto;
5. un lotto: del frantoio (scheda **Magazzino**) o di un cliente ([Confezionamento](/manuale/funzioni/prodotto/confezionamento/)).

Per dichiarare l'acidità o i termini organolettici serve anche un'analisi del lotto o della sua botte, registrata in [Qualità](/manuale/funzioni/molitura/qualita/).

## Inserire i testi di categoria e di origine

Il testo della categoria è la denominazione di vendita stampata sul fronte, per esempio quella dell'olio extra vergine. Il testo dell'origine dipende dalla macro-area SIAN di origine del lotto (da 1, Italia, a 14, DOP/IGP estero).

1. Apri la scheda **Testi e modelli**.
2. In **Testi delle categorie** o **Testi dell'origine** scegli **Nuovo testo**.
3. In **Categoria** o **Origine (macro-area SIAN)** scegli il codice.
4. In **Testo** scrivi la dicitura concordata con il consulente, al massimo 1000 caratteri.
5. In **Fonte** indica la norma o il parere del consulente.
6. Lascia acceso **Attivo** e scegli **Salva**.

Il testo nasce **Da verificare**. Ogni codice ha un solo testo attivo: per sostituirlo modificalo, oppure disattivalo e creane un altro.

<!-- screenshot: products-testi | /products?tab=texts | admin | Testi delle categorie e dell'origine con lo stato della verifica -->

![Testi delle categorie e dell'origine con lo stato della verifica](../../../../assets/screenshot/products-testi.png)

### Confermare un testo

Un amministratore rilegge il testo e sceglie **Conferma** sulla sua riga. Il testo diventa **Verificato**.

Se qualcuno cambia il testo, la verifica si toglie e serve una nuova conferma. Un testo non verificato si stampa lo stesso, con l'avviso "Testi da verificare".

## Creare un modello di etichetta

Il modello fissa le misure dell'etichetta e, per ogni campo, il pannello e il corpo del carattere.

1. Nella scheda **Testi e modelli**, in **Modelli di etichetta**, scegli **Nuovo modello**.
2. Compila **Codice** (lettere maiuscole, cifre, `-`, `_`, `.`) e **Nome**.
3. In **Pagina** scegli **Foglio A4** (più etichette per foglio) o **Rotolo** (un'etichetta per pagina).
4. Compila **Larghezza** (da 10 a 200 mm), **Altezza** (da 10 a 287 mm) e **Margine** del foglio (da 0 a 30 mm).
5. In **Campi**, per ogni campo, scegli il **Pannello** (**Fronte** o **Retro**) e, se vuoi, il **Corpo** in punti (da 3 a 72). Vuoto: il corpo predefinito.
6. Scegli **Salva**.

In cima al modulo compare il corpo minimo dell'origine, per esempio "Corpo minimo dell'origine: 6,55 pt". I corpi più piccoli hanno il segno **Sotto il minimo**.

**Nome e marchio**, **Denominazione di vendita** e **Quantità** stanno sempre sul fronte. Metti sul fronte anche **Origine**: sul retro la stampa è rifiutata.

La colonna **Etichette per foglio** mostra quante etichette entrano in un foglio A4 (colonne × righe). Se l'etichetta non entra nel foglio con quei margini, il modello è rifiutato.

:::note
Un modello già usato in una stampa non cambia più. Se ne modifichi misure o campi, il programma crea una nuova versione (v2, v3...): la vecchia si disattiva e gli articoli passano alla nuova. Le stampe fatte restano identiche.
:::

## Creare un articolo

1. Apri la scheda **Articoli** e scegli **Nuovo articolo**.
2. Compila **Codice** e **Nome**.
3. In **Categoria** scegli **Olio extra vergine di oliva** o **Olio di oliva vergine**.
4. In **Formato** scegli il formato della confezione. I formati si creano in [Confezionamento](/manuale/funzioni/prodotto/confezionamento/).
5. Compila **Marchio** e, se lo hai, **EAN (facoltativo)**: 8, 12, 13 o 14 cifre con la cifra di controllo.
6. In **Modalità di conservazione** scrivi le condizioni di conservazione. Sono obbligatorie in etichetta.
7. In **Responsabile** scegli chi risponde dell'alimento: **Il frantoio**, **Il cliente** oppure **Confezionato dal frantoio per il cliente**.
8. Accendi le **Diciture facoltative** che vuoi stampare (sezione successiva).
9. Compila la **Dichiarazione nutrizionale per 100 ml** (sotto).
10. Scegli **Salva**. Compare **Articolo ... salvato.**

**Modello predefinito** registra il modello abituale dell'articolo: in stampa il programma lo propone appena scegli l'articolo, se il modello è ancora attivo.

Un articolo non si cancella: per toglierlo dalle stampe spegni **Attivo**.

Nell'elenco, la colonna **Avvisi** mostra cosa l'etichetta segnalerà con qualunque lotto: per esempio la dichiarazione nutrizionale assente o le condizioni di conservazione mancanti.

<!-- screenshot: products-articolo | /products?tab=articles | office | Scheda di un articolo con le diciture facoltative -->

![Scheda di un articolo con le diciture facoltative](../../../../assets/screenshot/products-articolo.png)

### Diciture facoltative

| Dicitura | Cosa stampa | Quando il lotto la permette |
|---|---|---|
| **«Estratto a freddo» o «Prima spremitura a freddo»** | "Estratto a freddo", oppure "Prima spremitura a freddo" secondo il sistema della linea | il lotto ha la qualifica "a freddo" |
| **Campagna di raccolta come dicitura** | "Raccolta 2026/2027" | il lotto ha la campagna di raccolta |
| **Acidità con perossidi, cere e K232/K270** | i valori massimi alla TMC di acidità, perossidi, cere, K232 e K270 | il lotto ha i valori massimi e un'analisi completa |
| **Logo biologico** | logo UE, codice dell'organismo di controllo e luogo di coltivazione | il lotto è biologico |
| **Denominazione DOP/IGP** | la denominazione del lotto | il lotto DOP/IGP ha la certificazione C9 |
| **Termini organolettici** (testo libero) | i termini scritti | esiste un'analisi con il panel |

Con **Logo biologico** compila anche **Codice dell'organismo di controllo**.

### Caricare il logo biologico UE

1. Salva l'articolo con **Logo biologico** acceso.
2. Riapri l'articolo con **Modifica**.
3. In **Logo biologico UE** scegli **Scegli l'immagine** e seleziona il file PNG o JPEG del logo dell'Unione, al massimo 4096 pixel per lato.
4. Scegli **Carica il logo**. Compare **Logo caricato (... KB).**

Il logo si stampa alto 9 mm, con il codice dell'organismo e il luogo di coltivazione nello stesso blocco.

### Dichiarazione nutrizionale

In **Base dei valori** scegli da dove vengono i valori:
- **Analisi**, **Calcolo** o **Dati generalmente accettati**: compaiono i campi per 100 ml (energia in kJ e kcal, grassi, di cui saturi, carboidrati, di cui zuccheri, proteine, sale);
- **Esenzione**: compila **Motivo dell'esenzione**;
- **Non dichiarata**: l'etichetta esce senza dichiarazione, con un avviso.

Il programma non propone mai valori predefiniti.

## Stampare le etichette di un lotto

1. Apri la scheda **Stampe** e scegli **Nuova stampa**. Si apre **Stampa di etichette**.
2. In **Lotto** scegli il lotto. Ogni lotto indica se è del **frantoio** o di un **cliente**, con il numero del cliente.
3. In **Articolo** scegli l'articolo. L'elenco mostra solo gli articoli attivi di un formato del lotto. Per un lotto di un cliente con le regole su **Solo lotto, campagna e TMC** l'articolo non serve.
4. Controlla il riquadro **Dati del lotto …**: la **TMC del lotto** e, se l'articolo dichiara l'acidità, i **Valori massimi alla TMC**. Se mancano o sono sbagliati, correggili e salvali (vedi [La TMC e i valori massimi del lotto](#la-tmc-e-i-valori-massimi-del-lotto)).
5. Controlla **Modello**: il programma propone il **Modello predefinito** dell'articolo, se è attivo. Scegline un altro se serve: un modello scelto a mano resta anche se poi cambi articolo.
6. In **Confezioni** scrivi quante etichette servono. Vuoto: tutte le confezioni del formato nel lotto.
7. In **Di scorta** aggiungi le etichette in più.
8. In **Formato della TMC**, sotto **Confezioni** e **Di scorta**, scegli come stampare il termine: **entro il gg/mm/aaaa** o **entro fine mm/aaaa**. Il campo cambia solo la stampa, non la data del lotto.
9. Scegli **Anteprima**. Compaiono il numero di etichette e la griglia del foglio, gli **Avvisi** e i pannelli **Fronte** e **Retro** come verranno stampati.
10. Controlla gli avvisi e scegli **Stampa**. Il programma registra la stampa e apre il PDF.

Una stampa ha al massimo 5000 etichette. **Stampa** si attiva solo dopo l'anteprima: se cambi un campo, rifai l'anteprima.

Nel PDF ogni etichetta occupa una cella per il fronte e, se il retro ha dei campi, una seconda cella per il retro. Su foglio A4 le celle sono affiancate; su rotolo c'è una cella per pagina. Con il retro, quindi, un foglio contiene la metà delle etichette indicate da **Etichette per foglio**.

Il testo che non entra nella cella viene tagliato: l'anteprima lo segnala con "Il pannello ... non entra nell'etichetta".

Per un lotto di un cliente con più formati, l'etichetta di sola lotto e TMC prende il primo formato del lotto. Indica in **Confezioni** il numero totale che ti serve.

<!-- screenshot: products-stampa | /products?tab=prints | office | Anteprima di una stampa con i pannelli fronte e retro e gli avvisi -->

![Anteprima di una stampa con i pannelli fronte e retro e gli avvisi](../../../../assets/screenshot/products-stampa.png)

### La TMC e i valori massimi del lotto

Scelto il lotto, il modulo della stampa mostra il riquadro **Dati del lotto …** con il numero del lotto. Lì aggiungi o correggi la TMC del lotto, per esempio quella di un lotto di un cliente confezionato senza TMC. L'etichetta con l'acidità dichiara anche i valori massimi previsti alla data della TMC, non quelli dell'analisi: i loro campi compaiono solo se l'articolo scelto dichiara l'acidità.

1. In **TMC del lotto** indica la data. Sotto il campo compare "Si cambia fino alla prima stampa del lotto.".
2. Se l'articolo dichiara l'acidità, in **Valori massimi alla TMC** compila **Acidità (%)**, **Perossidi (meq O2/kg)**, **Cere (mg/kg)**, **K232** e **K270**. Sotto ogni campo compare il valore dell'analisi del lotto: il massimo non può essere più basso.
3. Scegli **Salva i dati del lotto**. Il pulsante si attiva solo dopo una modifica e richiede la rete.
4. Rifai l'anteprima: il salvataggio toglie quella di prima.

TMC e valori restano sul lotto e valgono per le stampe successive. Se svuoti **TMC del lotto** e salvi, il lotto tiene la TMC di prima: il programma non la toglie mai.

Dopo la prima stampa del lotto la TMC non cambia più: **TMC del lotto** è in sola lettura e sotto il campo compare "Stampata con le prime etichette del lotto: non cambia più.". Se qualcuno stampa il lotto mentre hai il modulo aperto, il salvataggio è rifiutato e sotto il campo compare "Il lotto … ha già etichette stampate: la TMC non cambia più.". Anche una data che non segue il giorno del confezionamento compare sotto il campo, per esempio "La TMC non può precedere il confezionamento.". I valori massimi si cambiano anche dopo la prima stampa.

### Ristampare

Nella riga della stampa scegli **Ristampa**. Il PDF è identico alla prima stampa, anche se nel frattempo sono cambiati articolo, testi o modello. La colonna **PDF prodotti** conta quante volte è stato generato.

Per stampare con i dati nuovi, fai una **Nuova stampa**.

## Regole e controlli

### Dati obbligatori

La stampa è rifiutata con "Mancano dati obbligatori dell'etichetta: ..." quando manca uno di questi dati:
- **Campagna e TMC**: il lotto non ha la TMC. Indicala in **TMC del lotto**, nel riquadro **Dati del lotto …** del modulo della stampa, e salvala (vedi [La TMC e i valori massimi del lotto](#la-tmc-e-i-valori-massimi-del-lotto));
- **Categoria del lotto**: il lotto è "in attesa di classificazione". Prende la categoria quando classifichi l'olio della sua botte, se è stato confezionato dopo l'ultimo carico della botte e non oltre il giorno della classificazione, e torna in attesa se quella classificazione viene stornata (vedi [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/#regole-e-controlli) e [Confezionamento](/manuale/funzioni/prodotto/confezionamento/#categoria-dellolio));
- **Testo della categoria** o **Testo dell'origine**: nessun testo attivo per quel codice;
- **Responsabile**: mancano ragione sociale e indirizzo del frantoio, oppure nome e indirizzo del cliente. Un lotto del frantoio non ha un cliente da indicare: usa **Il frantoio**;
- **Condizioni di conservazione**: l'articolo non le ha (Reg. UE 2022/2104 art. 5 par. 1 e art. 7);
- **Codice dell'organismo di controllo**, **Logo biologico UE**, **Luogo di coltivazione (dall'origine del lotto)**: per un articolo biologico (Reg. UE 2018/848 art. 32);
- i valori massimi alla TMC: per un articolo con l'acidità.

Sono rifiutati anche:
- un lotto stornato;
- un articolo non attivo;
- un articolo di un formato che il lotto non ha;
- un articolo di categoria diversa dal lotto;
- un lotto di olio lampante, che non si confeziona.

Il lotto stampato è il numero assegnato al confezionamento. Il formato predefinito, `L{yy}-{nnnn}`, inizia con la «L» richiesta dal D.Lgs. 231/2017 art. 17.

### Diciture che il lotto deve giustificare

Una dicitura non sostenuta dai dati sarebbe una dichiarazione falsa: il programma la blocca.
- **"A freddo"**: solo se il lotto ha la qualifica, calcolata dalle temperature di estrazione registrate in [Qualità](/manuale/funzioni/molitura/qualita/) (Reg. UE 2022/2104 art. 10 lett. a e b). Altrimenti: "Il lotto non ha la qualifica «a freddo»."
- **Campagna di raccolta**: solo se il lotto ha la campagna, cioè se viene al 100 % da quella raccolta (L. 9/2013 art. 7 c. 3).
- **Acidità con perossidi, cere e K232/K270**: i cinque valori stanno nello stesso campo visivo, con i valori massimi previsti alla TMC (Reg. UE 2022/2104 art. 10 lett. d). Serve un'analisi del lotto, o della botte prima del confezionamento, con tutti e cinque i parametri: resta la prova dei massimi. Un massimo sotto il valore dell'analisi è rifiutato.
- **Termini organolettici**: solo con un'analisi con il panel (Reg. UE 2022/2104 art. 10 lett. c, metodo del Reg. UE 2022/2105). L'allegato II del regolamento non è ancora verificato: la stampa riporta sempre l'avviso.
- **Biologico**: solo se il lotto è biologico. Il logo UE è obbligatorio sui preimballati (Reg. UE 2018/848 art. 32 par. 1 lett. b). Il luogo di coltivazione va nello stesso campo visivo (par. 2) e il programma lo ricava dall'origine del lotto: "Agricoltura Italia" per le origini 1, 12 e 13, "Agricoltura UE" per 2, 3, 5 e 6, "Agricoltura non UE" per 4, 7 e 8, "Agricoltura UE/non UE" per 9 e 10. Con le origini 11 e 14 l'etichetta biologica è rifiutata.
- **DOP/IGP**: solo per l'olio certificato. Serve la C9 della botte, registrata dopo l'ultimo carico e prima del confezionamento, nella scheda **Certificazioni DOP/IGP** del [registro SIAN](/manuale/funzioni/sian/registro/). L'olio "atto a divenire" non porta la denominazione (guida SIAN v6, p. 104): "Il lotto non ha la certificazione DOP/IGP registrata (C9)."

### Origine e leggibilità

- L'origine va nel campo visivo anteriore, distinta dalle altre indicazioni (L. 9/2013 art. 1 c. 1): il campo **Origine** deve stare sul **Fronte**.
- I caratteri dell'origine hanno la parte mediana (x-height) di almeno 1,2 mm (art. 1 c. 2). Il programma calcola il corpo minimo dalla metrica del carattere di stampa: corpo ≥ 1,2 mm / (x-height × 0,3528). Sotto il minimo la stampa è rifiutata: "L'origine a ... pt è sotto il minimo di ... pt."
- Un'origine sotto il minimo è accettata se ha almeno il corpo della denominazione di vendita, sul fronte (art. 1 c. 3).
- La soglia di 1,2 mm è una soglia di legge con la sua data di validità ([Soglie normative](/manuale/amministrazione/soglie-normative/)). Senza una soglia in vigore la stampa è rifiutata: "Manca la soglia di leggibilità in vigore."
- Le altre diciture obbligatorie sotto lo stesso minimo danno solo un avviso: il Reg. UE 1169/2011 art. 13 non è stato riletto.

### TMC e campagna di raccolta

- La TMC si stampa come "Da consumarsi preferibilmente entro il gg/mm/aaaa", oppure "entro fine mm/aaaa", secondo il **Formato della TMC** della stampa (L. 9/2013 art. 7 c. 1).
- La TMC la stabilisce il confezionatore sotto la propria responsabilità (art. 7 c. 3). Per i lotti del frantoio il programma propone la data di confezionamento più 18 mesi: è una prassi, non un limite di legge. Per i lotti dei clienti il campo parte vuoto.
- Oltre i mesi di avviso delle regole (il valore predefinito è 24) la stampa segnala "TMC a ... mesi". La legge non fissa un massimo, quindi non blocca.
- La TMC deve seguire il giorno del confezionamento: una TMC precedente o dello stesso giorno è rifiutata.
- La TMC di un lotto si aggiunge o si cambia in **TMC del lotto** fino alla prima stampa del lotto: le etichette stampate la riportano, quindi dopo resta quella.
- Prima della TMC si stampa "Campagna di raccolta 2026/2027", solo se il lotto ha la campagna (art. 7 c. 3).

:::caution
La campagna di raccolta dell'etichetta è l'annata dell'olio. Non è la campagna SIAN (dal 1/7 al 30/6) che numera partite e registri.
:::

### Lotti dei clienti

Per un lotto confezionato per un cliente decide la regola **Lotti conto terzi**:
- **Solo lotto, campagna e TMC** (predefinita): un'etichetta adesiva con lotto, campagna di raccolta e TMC, senza articolo;
- **Etichetta completa**: l'etichetta intera, con il **Responsabile** dell'articolo.

Chi sia il responsabile dell'etichetta per l'olio dei clienti è una domanda aperta all'ICQRF. Con **Il cliente** o **Confezionato dal frantoio per il cliente** l'etichetta riporta nome e indirizzo del cliente e la stampa segnala "Il responsabile dell'etichetta è il cliente: da verificare con l'ICQRF".

### Avvisi che non bloccano

| Avviso | Cosa significa |
|---|---|
| Testi da verificare | un testo di categoria o di origine non è ancora confermato da un amministratore |
| Diciture sotto il corpo minimo | una dicitura obbligatoria ha un corpo più piccolo del minimo dell'origine (Reg. UE 1169/2011 art. 13, non riletto) |
| Le cifre della quantità ... sotto i ... mm delle regole | l'altezza delle cifre della quantità è sotto la soglia delle regole (L. 690/1978 art. 6 c. 2 e Dir. 76/211/CEE allegato I punto 3.1: minimi non verificati, li inserisci con il consulente) |
| Manca l'indirizzo dello stabilimento | l'etichetta indica la sede legale; completa i dati del frantoio (D.Lgs. 145/2017, non riletto) |
| Dichiarazione nutrizionale assente | l'articolo non ha valori né esenzione |
| Esenzione dalla dichiarazione nutrizionale dichiarata | l'articolo dichiara l'esenzione (Reg. UE 1169/2011 allegato V punto 19, da verificare) |
| Etichetta ambientale del formato assente | il formato non ha i componenti dell'etichetta ambientale degli imballaggi (D.Lgs. 152/2006 art. 219 c. 5; se l'obbligo sia del frantoio è da verificare): compilali in **Etichetta ambientale** del formato |
| Formato per la ristorazione senza chiusura antirabbocco | nei pubblici esercizi l'olio per la tavola va in confezioni con chiusura antimanomissione e antirabbocco (L. 9/2013 art. 7 c. 2): se la confezione ce l'ha, spunta **Chiusura antirabbocco** nel formato |
| Termini organolettici: l'allegato II non è verificato | i termini si stampano, ma il loro elenco non è verificato |
| Il pannello ... non entra nell'etichetta | il testo di un pannello è più alto dell'etichetta: allarga il modello o riduci i corpi |

Etichetta ambientale e chiusura antirabbocco sono dati del formato: si compilano nella scheda **Formati** di Confezionamento (vedi [Gestire i formati](/manuale/funzioni/prodotto/confezionamento/#gestire-i-formati)). L'etichetta stampa i componenti dell'etichetta ambientale così come li hai scritti.

### Le regole del pannello Etichette

Nella scheda **Etichette** delle [Regole amministrative](/manuale/amministrazione/regole-amministrative/) gli amministratori impostano:
- **TMC proposta**: mesi dalla data di confezionamento, da 1 a 120 (il valore predefinito è 18);
- **Avviso oltre**: mesi oltre i quali la TMC dà l'avviso, mai meno della TMC proposta (il valore predefinito è 24);
- **Lotti conto terzi**: **Solo lotto, campagna e TMC** o **Etichetta completa**;
- **Altezza minima delle cifre della quantità**: da 0,50 a 20,00 mm. Vuoto: nessun controllo.

## Problemi frequenti

**L'articolo non compare in Articolo.** L'articolo non è attivo, oppure il suo formato non è tra quelli del lotto.

**"Mancano dati obbligatori dell'etichetta: Testo della categoria, Testo dell'origine".** Inserisci i testi nella scheda **Testi e modelli** per la categoria dell'articolo e per l'origine del lotto.

**"Mancano dati obbligatori dell'etichetta: Responsabile".** Mancano i dati del frantoio in [Impostazioni](/manuale/amministrazione/impostazioni/), oppure l'articolo indica il cliente su un lotto del frantoio.

**"L'origine va sul fronte dell'etichetta."** Nel modello sposta **Origine** sul **Fronte**.

**"Questa versione del modello non è più attiva."** Il modello è stato modificato dopo una stampa: scegli l'ultima versione.

**"L'acidità va dichiarata con perossidi, cere, K232 e K270 di un'analisi".** L'analisi del lotto o della botte non ha tutti i parametri. Completala in [Qualità](/manuale/funzioni/molitura/qualita/), oppure spegni la dicitura sull'acidità.

**"Un valore massimo alla TMC è sotto quello dell'analisi del lotto".** Alza il valore massimo indicato: non può essere migliore di quello misurato.

**"Il lotto … ha già etichette stampate: la TMC non cambia più."** Compare sotto **TMC del lotto** al salvataggio: il lotto è stato stampato dopo che hai aperto il modulo. Riaprilo: il campo è in sola lettura con "Stampata con le prime etichette del lotto: non cambia più.". La TMC resta quella stampata. Se è sbagliata, il lotto va stornato e confezionato di nuovo (vedi [Stornare un confezionamento](/manuale/funzioni/prodotto/confezionamento/#stornare-un-confezionamento) e [Stornare un lotto del frantoio](/manuale/funzioni/prodotto/prodotto-finito/#stornare-un-lotto-del-frantoio)).

**La colonna Prezzo (non soci) dice "Nessun prezzo nel listino".** Il prezzo dell'articolo viene da una voce di tipo **Prodotto finito** del listino in vigore, con l'articolo scelto in **Articolo del prodotto finito**. Chiedi a un amministratore di aggiungerla (vedi [Listino](/manuale/funzioni/clienti-e-pagamenti/listino/#prodotto-finito)).

## Vedi anche

- [Prodotto finito](/manuale/funzioni/prodotto/prodotto-finito/): lotti del frantoio, magazzino, vendite con DDT.
- [Confezionamento](/manuale/funzioni/prodotto/confezionamento/): formati e lotti dei clienti.
- [Qualità](/manuale/funzioni/molitura/qualita/): analisi, panel e qualifica "a freddo".
- [Registro SIAN](/manuale/funzioni/sian/registro/): certificazione C9.
- [Soglie normative](/manuale/amministrazione/soglie-normative/).
- [Glossario](/manuale/riferimento/glossario/).

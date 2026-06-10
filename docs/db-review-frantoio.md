# Revisione schema DB legacy frantoio

## Obiettivo operativo
Per la parte amministrativa e registrazione clienti, il flusso reale di un frantoio richiede:
- anagrafica conferitore/cliente robusta,
- acquisizione pesate in ingresso,
- passaggio in coda molitura,
- avanzamento stato fino a chiusura,
- visibilita pubblica della coda con dati anonimizzati.

## Tabelle legacy rilevanti

### Core anagrafica e processo
- `TB1`: anagrafica clienti (fonte principale per registrazione)
- `TB3`: movimenti/operazioni di lavorazione (timeline operativa)
- `PAGAMENTI`: gestione acconti/saldi e chiusura contabile
- `Scontrini`: documento rapido di consegna/ritiro
- `Registro`: tracciatura amministrativa/adempimenti
- `ISTAT`: supporto per codici comune/provincia/stato

### Core magazzino olio
- `Silos`: stato serbatoi e capienze
- `Lotti`: lotti prodotto finito
- `MovimentiLotti`: carico/scarico lotti

### Core documenti
- `DDT`: trasporto/documento movimentazione

## Tabelle da trattare come secondarie o da chiarire
- `AGEA`: probabilmente reporting o rendicontazione esterna, non blocca la registrazione clienti
- `Bianco`: placeholder
- `TB2`: placeholder
- `TB4`..`TB9`: sembrano tabelle tecniche/di supporto non auto-descrittive; utili solo dopo mappatura funzionale completa

## Decisione adottata in questa iterazione
- Lato applicazione, la registrazione cliente e stata allineata ai campi TB1 principali.
- Le tabelle non auto-descrittive (`TB2`, `Bianco`, gran parte `TB4..TB9`) non sono state usate per bloccare il flusso amministrativo.
- I campi non coperti da modello esplicito restano in `Customer.extra` per conservare compatibilita con ingestion legacy.

## Note pratiche
- Se emergono requisiti normativi AGEA, va introdotto un modulo dedicato separato dal flusso di front-office.
- Per i `TBx` tecnici conviene fare reverse mapping da codice legacy e report utente prima di fissare schema definitivo.

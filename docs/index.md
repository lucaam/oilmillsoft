# OilMillSoft

Gestionale on-prem per frantoio oleario: pesate dalla bilancia e dal muletto, coda delle partite e molitura, clienti e soci, olio e botti, pagamenti e documenti fiscali, registro SIAN, confezionamento, sottoprodotti e schermi pubblici della coda. Funziona nella rete del frantoio, anche senza internet.

- **[Manuale utente](manuale/)**: come si usa il gestionale, con una guida per ogni ruolo, le funzioni, l'amministrazione e l'installazione.
- **[Messa in produzione](go-live.md)**: installazione con Docker Compose su un server del frantoio, HTTPS, backup e aggiornamenti; le variabili sono in [Variabili d'ambiente](../ENV_CONFIG.md).
- **[Deploy su Kubernetes](deploy/kubernetes.md)**: le immagini e il chart Helm pubblicati su `ghcr.io/lucaam`.
- **[Sviluppo](development-guidelines.md)**: regole per modelli, backend, frontend e test.
- **[Roadmap](ROADMAP.md)**, **[specifiche](specs/fase-2-piano.md)** e **[analisi funzionale](analisi-funzionale/README.md)**: le fasi del progetto, le funzioni progettate e le regole che il gestionale applica, un caso d'uso alla volta.

Il codice è su [GitHub](https://github.com/lucaam/oilmillsoft).

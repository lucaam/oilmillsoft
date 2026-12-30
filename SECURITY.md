# Sicurezza

## Segnalare una vulnerabilità

Non aprire una issue pubblica. Usa la segnalazione privata di GitHub: **Security → Report a vulnerability**, oppure direttamente <https://github.com/lucaam/oilmillsoft/security/advisories/new>.

Nella segnalazione indica:
- la versione (tag `v*`, immagine o commit);
- il componente: backend, web-ui e PWA, ingestion, chart Helm, immagini;
- i passi per riprodurla e l'impatto che ti aspetti.

Non allegare dati reali di clienti, dump del database o credenziali: bastano dati inventati.

Il progetto è mantenuto da una persona sola, nel tempo libero: le segnalazioni si leggono e si correggono appena possibile, senza tempi garantiti. La correzione esce in una release patch, con un advisory GitHub che riporta il tuo nome se lo desideri. Fino alla release, tieni riservati i dettagli.

## Versioni supportate

Le release escono di continuo da `main` ([RELEASE.md](RELEASE.md)). Le correzioni di sicurezza vanno solo nella release successiva all'ultima pubblicata: aggiorna a quella.

## Ambito

Sono compresi il codice di questo repository e gli artefatti pubblicati: le immagini `ghcr.io/lucaam/oilmillsoft-*` e il chart Helm, firmati con cosign ([RELEASE.md](RELEASE.md)).

Sono esclusi:
- gli strumenti di sviluppo e di test, che non finiscono nelle immagini: `dev/`, `apps/backend/oilmill_dev/`, `tests/`, `docs/analisi-funzionale/strumenti/`;
- le vulnerabilità delle dipendenze di terzi, da segnalare al loro progetto. Segnala qui solo il modo in cui colpiscono OilMillSoft.

## English

Please do not open a public issue. Report privately through GitHub: **Security → Report a vulnerability** (<https://github.com/lucaam/oilmillsoft/security/advisories/new>). Reports in English or Italian are both welcome. Leave out real customer data. The project is maintained by one person in their spare time: reports are handled on a best-effort basis, with no guaranteed response time. Fixes ship in the next patch release with a GitHub security advisory.

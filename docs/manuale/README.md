# Manuale di OilMillSoft

Sito statico (Astro Starlight) con i manuali per ruolo, l'amministrazione e l'installazione.
In produzione l'immagine web lo compila (stage `docs` di `apps/web-ui/Dockerfile`) e nginx lo
serve su `/manuale/`; la UI lo apre dal link **Guida**. Funziona senza internet: nessuna
risorsa esterna, ricerca offline con Pagefind.

È un progetto npm a sé, fuori dal workspace della root, con il proprio `package-lock.json`.

```sh
cd docs/manuale
npm ci
npm run dev       # http://localhost:4321/manuale/ , si ricarica a ogni modifica
npm run build     # dist/; fallisce sui link interni rotti
npm run preview   # serve dist/ come in produzione
```

In sviluppo la UI trova il manuale con `VITE_MANUAL_URL=http://localhost:4321/manuale/`.

- Le pagine sono in `src/content/docs/`, una cartella per sezione; la barra laterale è in
  `astro.config.mjs`.
- Le regole di scrittura sono in [STILE.md](STILE.md).
- Gli screenshot (`src/assets/screenshot/`) si generano dallo stack E2E: vedi STILE.md §8.

// Manuali di OilMillSoft: sito statico servito su /manuale/ dal nginx dell'immagine web
// (apps/web-ui/Dockerfile, stage "docs"). Funziona in LAN senza internet: nessuna risorsa
// esterna, ricerca offline (Pagefind). Sorgenti in src/content/docs/, regole in STILE.md.
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import starlightLinksValidator from 'starlight-links-validator'

export default defineConfig({
  base: '/manuale',
  trailingSlash: 'always',
  // Niente telemetria né richieste esterne in fase di build.
  telemetry: false,
  integrations: [
    starlight({
      title: 'Manuale OilMillSoft',
      defaultLocale: 'root',
      locales: { root: { label: 'Italiano', lang: 'it' } },
      customCss: ['./src/styles/custom.css'],
      // Il build fallisce su un link interno rotto o su un'ancora che non esiste.
      plugins: [starlightLinksValidator({ errorOnRelativeLinks: false })],
      lastUpdated: false,
      pagination: true,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      sidebar: [
        { label: 'Per iniziare', items: [{ autogenerate: { directory: 'per-iniziare' } }] },
        { label: 'Guide per ruolo', items: [{ autogenerate: { directory: 'ruoli' } }] },
        {
          label: 'Funzioni',
          items: [
            { label: 'Conferimento e coda', items: [{ autogenerate: { directory: 'funzioni/conferimento' } }] },
            { label: 'Molitura, olio e qualità', items: [{ autogenerate: { directory: 'funzioni/molitura' } }] },
            { label: 'Clienti, prezzi e pagamenti', items: [{ autogenerate: { directory: 'funzioni/clienti-e-pagamenti' } }] },
            { label: 'Documenti fiscali e vendite', items: [{ autogenerate: { directory: 'funzioni/vendite' } }] },
            { label: 'Confezionamento e prodotto finito', items: [{ autogenerate: { directory: 'funzioni/prodotto' } }] },
            { label: 'Sottoprodotti e HACCP', items: [{ autogenerate: { directory: 'funzioni/sottoprodotti' } }] },
            { label: 'Registro SIAN', items: [{ autogenerate: { directory: 'funzioni/sian' } }] },
            { label: 'Conto proprio e cooperativa', items: [{ autogenerate: { directory: 'funzioni/conto-proprio' } }] },
            { label: 'Controllo e statistiche', items: [{ autogenerate: { directory: 'funzioni/controllo' } }] },
          ],
        },
        { label: 'Amministrazione', items: [{ autogenerate: { directory: 'amministrazione' } }] },
        { label: 'Installazione ed esercizio', items: [{ autogenerate: { directory: 'installazione' } }] },
        { label: 'Riferimento', items: [{ autogenerate: { directory: 'riferimento' } }] },
      ],
    }),
  ],
})

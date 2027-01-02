// Manuali di OilMillSoft: sito statico servito su /manuale/ dal nginx dell'immagine web
// (apps/web-ui/Dockerfile, stage "docs"). Funziona in LAN senza internet: nessuna risorsa
// esterna, ricerca offline (Pagefind). Sorgenti in src/content/docs/, regole in STILE.md.
//
// MANUALE_BASE cambia il percorso, per esempio /oilmillsoft/manuale per GitHub Pages. Le pagine
// si collegano con /manuale/...: scripts/build-docs-site.sh le porta sul percorso nuovo prima
// del build, e il validatore dei link fa fallire un build con un link rimasto fuori.
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import starlightLinksValidator from 'starlight-links-validator'
import cspInlineHashes from './src/integrations/csp-inline-hashes.mjs'

export default defineConfig({
  base: process.env.MANUALE_BASE || '/manuale',
  trailingSlash: 'always',
  // Niente telemetria né richieste esterne in fase di build.
  telemetry: false,
  // CSP nella pagina: gli script e gli elementi <style> inline passano solo con il loro hash,
  // calcolato a ogni build da Astro e, per gli script is:inline di Starlight, da cspInlineHashes
  // ('unsafe-inline' resta solo per gli attributi style di Starlight, come --depth della barra
  // laterale). 'wasm-unsafe-eval' serve a Pagefind. Il browser applica anche la CSP dell'header
  // di nginx: vale la più stretta.
  security: {
    csp: {
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      styleDirective: { resources: ["'self'", { resource: "'unsafe-inline'", kind: 'attribute' }] },
    },
  },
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
        // generata al deploy della documentazione (version.py novita), qui un segnaposto
        { label: 'Novità', slug: 'novita' },
      ],
    }),
    cspInlineHashes(),
  ],
})

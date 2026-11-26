import { describe, expect, it } from 'vitest'
import itLocale from '../locales/it/translation.json'
import enLocale from '../locales/en/translation.json'

const keysOf = (tree, prefix = '') => Object.entries(tree).flatMap(([key, value]) => (
  value && typeof value === 'object' ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`]
))

// Namespaces created empty for the Phase 2 packages (fase-2-ux-offline.md §5.2,
// fase-2-funzioni-competitor.md §5.1 and §5.3). Every package adds its keys right after the
// block's opening line, so `_owner` stays the last key and parallel merges never touch the
// same lines.
// Wave E (amministrazione-sian-pacchetti.md §2 E0, §11.3) hands portal, molenda, notices,
// credits and compliance to its packages and adds its own namespaces after compliance; wave F
// (§2 F0) adds bottling, sian and byproducts after admin_policies; wave G (parere-ondata-g.md §0)
// adds quality, pomace, einvoicing and haccp after byproducts; wave H (parere-ondata-h.md §0) adds
// purchases, cooperative, booking, labels and retail after haccp.
const PHASE_2_NAMESPACES = {
  offline: 'WP3',
  oil: 'WP-OLIO',
  provenance: 'WP-PROV',
  price_list: 'WP-LIST',
  receipts: 'WP-RIC',
  portal: 'F5',
  molenda: 'F6+ADM-2',
  campaign_stats: 'WP-STAT',
  notices: 'WP-NOT',
  fase2: 'WP0-FE',
  // fase-2-pagamenti-e-limiti.md §2.8, then wave E
  credits: 'WP-PAG+ADM-5',
  compliance: 'ADM-1',
  // wave E
  stock: 'F6+ADM-2',
  reconciliation: 'WP-PAG+ADM-5',
  staff_alerts: 'WP-NOT',
  admin_policies: 'E0',
  // wave F (amministrazione-sian-pacchetti.md §2 F0, §11.2)
  bottling: 'ADM-3',
  sian: 'ADM-4',
  byproducts: 'ADM-6',
  // wave G (parere-ondata-g.md §0, §6): the pomace block holds the vegetation water and the
  // spreading too (WG-S)
  quality: 'WG-Q',
  pomace: 'WG-S',
  einvoicing: 'WG-F',
  haccp: 'WG-H',
  // wave H (parere-ondata-h.md §0, §8): the labels block holds the finished product too (WH-E)
  purchases: 'WH-P',
  cooperative: 'WH-C',
  booking: 'WH-B',
  labels: 'WH-E',
  retail: 'WH-R',
}

describe('translations', () => {
  it('have the same keys in Italian and English', () => {
    expect(keysOf(enLocale).sort()).toEqual(keysOf(itLocale).sort())
  })

  it.each(Object.entries(PHASE_2_NAMESPACES))('%s is owned by %s, with _owner as its last key', (namespace, owner) => {
    for (const locale of [itLocale, enLocale]) {
      const block = locale[namespace]
      expect(block?._owner).toBe(owner)
      expect(Object.keys(block).at(-1)).toBe('_owner')
    }
  })

  it('put the offline namespace right after notifications_panel, then the competitor, payments, wave E, F, G and H ones', () => {
    const expected = Object.keys(PHASE_2_NAMESPACES)
    for (const locale of [itLocale, enLocale]) {
      const namespaces = Object.keys(locale)
      const start = namespaces.indexOf('notifications_panel')
      expect(namespaces.slice(start + 1, start + 1 + expected.length)).toEqual(expected)
    }
  })
})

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
const PHASE_2_NAMESPACES = {
  offline: 'WP3',
  oil: 'WP-OLIO',
  provenance: 'WP-PROV',
  price_list: 'WP-LIST',
  receipts: 'WP-RIC',
  portal: 'WP-PORT',
  molenda: 'WP-MOL',
  campaign_stats: 'WP-STAT',
  notices: 'WP-AVV',
  fase2: 'WP0-FE',
  // fase-2-pagamenti-e-limiti.md §2.8
  credits: 'WP-PAG',
  compliance: 'WP-LIM',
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

  it('put the offline namespace right after notifications_panel, then the competitor and payments ones', () => {
    const expected = Object.keys(PHASE_2_NAMESPACES)
    for (const locale of [itLocale, enLocale]) {
      const namespaces = Object.keys(locale)
      const start = namespaces.indexOf('notifications_panel')
      expect(namespaces.slice(start + 1, start + 1 + expected.length)).toEqual(expected)
    }
  })
})

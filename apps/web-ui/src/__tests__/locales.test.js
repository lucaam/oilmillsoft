import { describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { messages } from '../locales'

const itLocale = messages('it')
const enLocale = messages('en')
const files = import.meta.glob('../locales/*/*.json', { eager: true, import: 'default' })

const keysOf = (tree, prefix = '') => Object.entries(tree).flatMap(([key, value]) => (
  value && typeof value === 'object' ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`]
))

describe('translations', () => {
  it('have the same keys in Italian and English', () => {
    expect(keysOf(enLocale).sort()).toEqual(keysOf(itLocale).sort())
  })

  it('keep each namespace in its own file, the top-level strings in _root.json', () => {
    for (const [path, data] of Object.entries(files)) {
      const name = path.split('/').at(-1).replace('.json', '')
      if (name === '_root') expect(Object.values(data).every((value) => typeof value === 'string')).toBe(true)
      else expect(Object.keys(data)).toEqual([name])
    }
  })

  it('hold only texts, no bookkeeping keys', () => {
    const bookkeeping = ['_owner', '_note', '_comment', '_todo']
    expect(keysOf(itLocale).filter((key) => key.split('.').some((part) => bookkeeping.includes(part)))).toEqual([])
  })

  it('agree with a count of one', () => {
    const it1 = (key, values = {}) => i18n.t(key, { lng: 'it', count: 1, ...values })
    expect(it1('dashboard.metrics.active_tanks')).toBe('1 botte attiva')
    expect(it1('weighings_lifecycle.summary', { time: '15:04' })).toBe('1 pesata · aggiornato alle 15:04')
    expect(it1('bottling.ddt.total', { liters: '5 L' })).toBe('Totale: 5 L in 1 riga.')
    expect(it1('notices.bulk_summary', { queued: 1, skipped: 0 })).toBe('1 partita · avvisi in invio: 1, saltati: 0')
    expect(i18n.t('customers.count', { lng: 'en', count: 1 })).toBe('1 customer')
    expect(i18n.t('customers.count', { lng: 'it', count: 2 })).toBe('2 clienti')
  })
})

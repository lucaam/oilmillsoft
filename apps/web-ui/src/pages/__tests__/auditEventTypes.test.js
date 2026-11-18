// The audit page's fixed list of event types (AuditPage.AUDIT_EVENT_TYPES) against the set the
// backend writes, kept in fixtures/backend-audit-event-types.json. When the backend sources are
// next to the web UI (the repository, not a web-ui-only image) the fixture is checked against
// them too: a new event type in the backend, or one that is no longer written, fails here.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { AUDIT_EVENT_TYPES } from '../AuditPage'
import fixture from './fixtures/backend-audit-event-types.json'

// apps/backend/oilmill, from apps/web-ui/src/pages/__tests__
const BACKEND = resolve(import.meta.dirname, '../../../../backend/oilmill')
const sorted = (values) => [...values].sort()

// the backend's Python sources, without its tests and migrations
function pythonSources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return ['tests', 'migrations', '__pycache__'].includes(entry.name) ? [] : pythonSources(join(dir, entry.name))
    return entry.name.endsWith('.py') ? [join(dir, entry.name)] : []
  })
}

// a dotted lower-case literal: "weighing.validated", 'queue.undo.removed'
const TYPE_LITERAL = /["']([a-z_]+(?:\.[a-z_]+)+)["']/g
// the first argument of an audit write: audit(...), record(...), audit.record(...),
// _record_audit_event(...) (not oil.record(batch, ...): a method of another service)
const AUDIT_CALL = /(?<![\w.])(?:audit\.record|audit|record|_record_audit_event)\(\s*([^,)]*)/g
const literals = (text) => Array.from(text.matchAll(TYPE_LITERAL), (match) => match[1])

describe('audit event types', () => {
  it('lists every type the backend writes, and the older ones, once each', () => {
    expect(new Set(AUDIT_EVENT_TYPES).size).toBe(AUDIT_EVENT_TYPES.length)
    expect(sorted(AUDIT_EVENT_TYPES)).toEqual(sorted([...fixture.current, ...fixture.legacy]))
    expect(fixture.current.filter((type) => fixture.legacy.includes(type))).toEqual([])
  })

  it('has a label for every type in Italian and in English', () => {
    for (const language of ['it', 'en']) {
      const types = i18n.getResource(language, 'translation', 'audit.types')
      for (const eventType of AUDIT_EVENT_TYPES) {
        const label = types?.[eventType.replace(/\./g, '_')]
        expect(typeof label === 'string' && label.length > 0, `${language} ${eventType}`).toBe(true)
      }
    }
    // a key per type, and the labels of two types are never the same text
    const italian = AUDIT_EVENT_TYPES.map((eventType) => i18n.getResource('it', 'translation', `audit.types.${eventType.replace(/\./g, '_')}`))
    expect(new Set(italian).size).toBe(italian.length)
  })

  describe.skipIf(!existsSync(BACKEND))('against the backend sources', () => {
    const sources = existsSync(BACKEND) ? pythonSources(BACKEND).map((file) => ({ file, text: readFileSync(file, 'utf8') })) : []

    it('every literal type of an audit write is in the fixture', () => {
      const written = new Map()
      for (const { file, text } of sources) {
        for (const match of text.matchAll(AUDIT_CALL)) {
          for (const type of literals(match[1])) if (!written.has(type)) written.set(type, relative(BACKEND, file))
        }
      }
      expect(written.size).toBeGreaterThan(40) // the scan found the audit writes at all
      const unknown = [...written].filter(([type]) => !fixture.current.includes(type)).map(([type, file]) => `${type} (${file})`)
      expect(unknown, 'new audit event types: add them to AUDIT_EVENT_TYPES, the fixture and the labels').toEqual([])
    })

    it('every type of the fixture is still in the backend (else it belongs to `legacy`)', () => {
      const everywhere = new Set(sources.flatMap(({ text }) => literals(text)))
      expect(fixture.current.filter((type) => !everywhere.has(type))).toEqual([])
      expect(fixture.legacy.filter((type) => everywhere.has(type))).toEqual([])
    })
  })
})

import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { operationObject, operationText } from '../labels'
import { OPERATIONS } from '../operations'

const t = i18n.getFixedT('it')
const labelOf = (type, params) => ({ label: OPERATIONS[type].label(params) })

describe('outbox labels', () => {
  it('shows oil in kilos with the kilos formatter, never as litres', () => {
    const completion = labelOf('queue.set_status', { ticketId: 7, status: 'completed', queueNumber: 12, oilKg: '48.1' })
    expect(completion.label.params).toMatchObject({ oil: '48.1', oilUnit: 'kg' })
    const text = operationText(t, completion)
    expect(text).toMatch(/Partita n. 12 → Pronta, 48,1\s?kg$/)
    expect(text).not.toMatch(/\bL\b/)

    const correction = operationText(t, labelOf('batch.record_oil', { ticketId: 7, batchId: 4, queueNumber: 12, oilKg: '12345.5' }))
    expect(correction).toMatch(/olio 12\.345,5\s?kg/)
  })

  it('shows oil in litres with the litres formatter', () => {
    expect(operationText(t, labelOf('queue.set_status', { ticketId: 7, status: 'completed', queueNumber: 12, oilLiters: '52.4' }))).toMatch(/Pronta, 52,4\s?L$/)
    expect(operationText(t, labelOf('batch.record_oil', { ticketId: 7, batchId: 4, queueNumber: 12, oilLiters: '52.4' }))).toMatch(/olio 52,4\s?L/)
  })

  it('reads the labels stored before the unit existed (`liters`) as litres', () => {
    expect(operationText(t, { label: { key: 'offline.ops.record_oil', params: { number: 3, liters: '10.5' } } })).toMatch(/olio 10,5\s?L/)
  })

  it('a transition without oil adds nothing, the object is numbers and codes', () => {
    const item = labelOf('queue.set_status', { ticketId: 7, status: 'milling', queueNumber: 12 })
    expect(operationText(t, item)).toBe('Partita n. 12 → In molitura')
    expect(operationObject(item)).toBe('#12')
    expect(operationText(t, labelOf('weighing.create_manual', { fields: { customer_id: 3, gross_kg: '400' }, customerNumber: 'C0003' }))).toMatch(/400\s?kg/)
  })

  it('carries the extra fields of a guard (the override reason) in the set-status body', () => {
    const request = OPERATIONS['queue.set_status'].request(
      { ticketId: 7, status: 'milling', expectStatus: 'queued', extra: { override_reason: 'fascicolo in arrivo', status: 'collected' } },
      { occurredAt: '2026-11-13T10:00:00.000+01:00' },
    )
    expect(request.body).toEqual({ override_reason: 'fascicolo in arrivo', status: 'milling', expect_status: 'queued', occurred_at: '2026-11-13T10:00:00.000+01:00' })
  })
})

import { describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../../lib/api'
import { objectStore } from '../db'
import { PROJECTIONS, maskName, project, scrubPersonal } from '../projections'
import {
  addToCustomerIndex,
  bindReadCacheUser,
  clearUserSnapshots,
  getStaleSince,
  loadSessionSnapshot,
  loadSnapshot,
  purgeExpiredSnapshots,
  readThrough,
  saveSessionSnapshot,
  saveSnapshot,
} from '../readCache'

// A customer as the API returns it: every personal field of the seed (seeding.py C0001).
const MARIO = {
  id: 1,
  customer_number: 'C0001',
  first_name: 'Mario',
  last_name: 'Rossi',
  full_name: 'Mario Rossi',
  tax_code: 'RSSMRA80A01H501U',
  vat_number: '12345678903',
  birth_date: '1980-01-01',
  mobile: '+393331234567',
  phone: '0801234567',
  email: 'mario.rossi@example.com',
  address: 'Via Roma 1',
  city: 'Bari',
  is_member: true,
}
const PERSONAL = /Mario|Rossi|RSSMRA|12345678903|1980-01-01|3331234567|0801234567|example\.com|Via Roma/

const TICKET = {
  id: 10,
  customer: MARIO,
  weighings: [3, 4],
  batch: { id: 5, version: 2, started_at: '2026-11-12T09:00:00+01:00', completed_at: null, oil_kg: '48.100', oil_liters: '52.5', oil_density_kg_per_l: '0.916', oil_measured_unit: 'l', yield_percent: '14.4', oil_yield_l_per_kg: '0.157', notes: 'chiamare Mario al 3331234567' },
  customer_id: 1,
  status: 'milling',
  allowed_transitions: ['completed', 'queued'],
  queue_number: 12,
  position: 1,
  campaign: '2026/2027',
  olives_kg: '333.500',
  milling_due_date: '2026-11-14',
  provenance: { cultivar: 'Coratina' },
  charges_closed_at: null,
  settlement: { amount_due_cash: '40.00' },
  created_at: '2026-11-12T08:00:00+01:00',
  updated_at: '2026-11-12T09:00:00+01:00',
}
const WEIGHING = {
  id: 182, customer: MARIO, customer_id: 1, source: 'manual', source_ref: '', occurred_at: '2026-11-12T08:00:00+01:00', gross_kg: '400.000', box_count: 5,
  net_kg: '383.500', applied_price_per_kg: '0.1500', tare_kg: '16.500', movement_type: 1, raw: { operator: 'Mario' }, is_validated: true,
  validated_at: '2026-11-12T08:05:00+01:00', validated_by_username: 'e2e.office', queue_ticket_id: 10, queue_ticket_number: 12, queue_ticket_status: 'milling',
  provenance: {}, receipt_number: 4, public_token: 'secret-token', created_at: '2026-11-12T08:00:00+01:00', version: 3,
}

describe('projections (fase-2-ux-offline.md §3.8)', () => {
  it('mask names like public_payloads.mask_customer_name', () => {
    expect(maskName(MARIO)).toBe('M*** R***')
    expect(maskName({ full_name: 'Zoë Ünal' })).toBe('Z*** Ü***')
    expect(maskName({ full_name: '  Anna  Maria De Luca ' })).toBe('A*** L***')
    expect(maskName({ first_name: 'Giuseppe', last_name: '' })).toBe('G***')
    expect(maskName({ customer_number: 'C0004' })).toBe('C***')
    expect(maskName(null)).toBe('Cliente')
  })

  it('queue: the closed list of keys, the customer masked, no notes, money or provenance', () => {
    const [ticket] = project('queue', [TICKET])
    expect(Object.keys(ticket).sort()).toEqual(['allowed_transitions', 'batch', 'customer', 'id', 'milling_due_date', 'olives_kg', 'position', 'queue_number', 'status', 'updated_at'].sort())
    expect(ticket.customer).toEqual({ id: 1, customer_number: 'C0001', masked: 'M*** R***' })
    expect(Object.keys(ticket.batch).sort()).toEqual(['completed_at', 'id', 'oil_density_kg_per_l', 'oil_kg', 'oil_liters', 'oil_measured_unit', 'oil_yield_l_per_kg', 'started_at', 'version', 'yield_percent'].sort())
    expect(JSON.stringify(ticket)).not.toMatch(PERSONAL)
    expect(project('queue', { results: [TICKET] })).toEqual([ticket])
  })

  it('weighings: weights, state, version and partita, without price, token or raw data, at most 50', () => {
    const [weighing] = project('weighings', [WEIGHING])
    expect(Object.keys(weighing).sort()).toEqual(['box_count', 'created_at', 'customer', 'gross_kg', 'id', 'is_validated', 'movement_type', 'net_kg', 'occurred_at', 'queue_ticket_id', 'queue_ticket_number', 'queue_ticket_status', 'source', 'tare_kg', 'validated_at', 'version'].sort())
    expect(JSON.stringify(weighing)).not.toMatch(PERSONAL)
    expect(JSON.stringify(weighing)).not.toMatch(/secret-token|0\.1500|e2e\.office/)
    expect(project('weighings', Array.from({ length: 80 }, (_, index) => ({ ...WEIGHING, id: index })))).toHaveLength(50)
  })

  it('suggestions, insights, customer index, settings and session keep only their keys', () => {
    const [suggestion] = project('suggestions', [{ customer_id: 1, customer_number: 'C0001', full_name: 'Mario Rossi', total_kg: '499.750', first_validated: 'x', weighing_id: 3, weighings_count: 2, due_date: '2026-11-14', is_overdue: false, group: { is_organic: true, certification: '', certification_name: '', parcel: 'Mario' } }])
    expect(suggestion).toEqual({ customer_id: 1, customer_number: 'C0001', total_kg: '499.750', weighings_count: 2, weighing_ids: null, due_date: '2026-11-14', is_overdue: false, masked: 'M*** R***', group: { is_organic: true, certification: '', certification_name: '' } })

    const insights = project('insights', { kpis: { avg_milling_minutes: 40, revenue: 100 }, queue_snapshot: { queued: 2, milling: 1, milling_capacity: 1, free_milling_slots: 0, predicted_next_start_in_minutes: 12, names: ['Mario'] }, predictions: [{ ticket_id: 10, queue_number: 12, status: 'queued', customer_name: 'Mario Rossi', estimated_wait_minutes: 5, estimated_start_at: 'a', estimated_end_at: 'b' }], charts: { x: 1 } })
    expect(Object.keys(insights).sort()).toEqual(['kpis', 'predictions', 'queue_snapshot'])
    expect(JSON.stringify(insights)).not.toMatch(PERSONAL)
    expect(Object.keys(insights.predictions[0]).sort()).toEqual(['estimated_end_at', 'estimated_start_at', 'estimated_wait_minutes', 'queue_number', 'status', 'ticket_id'])

    expect(project('customer_index', [MARIO, { id: null }])).toEqual([{ id: 1, customer_number: 'C0001' }])
    expect(project('settings', { box_tare_kg: '3.300', single_box_weight_limit_kg: '25', mill_name: 'Frantoio', smtp_password: 'x', member_price_per_kg: '0.15' })).toEqual({ box_tare_kg: '3.300', single_box_weight_limit_kg: '25', mill_name: 'Frantoio' })
    expect(project('session', { id: 7, username: 'e2e.tablet', role: 'tablet', first_name: 'Ugo', last_name: 'Neri', email: 'u@n.it', is_superuser: false, auto_close_fullscreen_views: true, notification_preferences: [] }))
      .toEqual({ id: 7, username: 'e2e.tablet', role: 'tablet', is_superuser: false, auto_close_fullscreen_views: true })
  })

  it('every projection leaves the personal data of the seed behind', () => {
    const inputs = { queue: [TICKET], insights: {}, suggestions: [{ ...MARIO, customer_id: 1 }], weighings: [WEIGHING], customer_index: [MARIO], settings: MARIO, session: MARIO }
    for (const name of Object.keys(PROJECTIONS)) expect(JSON.stringify(project(name, inputs[name]))).not.toMatch(PERSONAL)
  })

  it('scrubs the personal keys of a public payload at any depth', () => {
    expect(scrubPersonal({ queue: [{ id: 1, customer: { full_name: 'Mario Rossi', masked: 'M*** R***', phone: '1' } }], branding: { mill_name: 'Frantoio' } }))
      .toEqual({ queue: [{ id: 1, customer: { masked: 'M*** R***' } }], branding: { mill_name: 'Frantoio' } })
    expect(() => project('nothing', {})).toThrow(/No projection/)
  })
})

describe('read cache', () => {
  it('stores the projection of the bound user only, and reads it back marking the page stale', async () => {
    expect(await saveSnapshot('queue', [TICKET])).toBeNull() // nobody signed in
    bindReadCacheUser(7)
    const saved = await saveSnapshot('queue', [TICKET])
    expect(saved.savedAt).toMatch(/^\d{4}-/)
    const records = await objectStore('snapshots').getAll()
    expect(records.map((record) => record.key)).toEqual(['7:queue'])
    expect(JSON.stringify(records)).not.toMatch(PERSONAL)

    expect(getStaleSince()).toBeNull()
    const loaded = await loadSnapshot('queue')
    expect(loaded.data[0].customer.masked).toBe('M*** R***')
    expect(getStaleSince()).toBe(loaded.savedAt) // "Dati del 10:42"
    await saveSnapshot('queue', [TICKET])
    expect(getStaleSince()).toBeNull()

    bindReadCacheUser(8)
    expect(await loadSnapshot('queue')).toBeNull() // another user's cache is not theirs
  })

  it('refuses a name without a projection', async () => {
    bindReadCacheUser(7)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await saveSnapshot('customers', [MARIO])).toBeNull()
    expect(await objectStore('snapshots').getAll()).toEqual([])
    expect(warn).toHaveBeenCalled()
  })

  it('expires after 24 hours and is purged at start-up', async () => {
    bindReadCacheUser(7)
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(Date.parse('2026-11-12T08:00:00Z'))
    await saveSnapshot('weighings', [WEIGHING])
    await saveSnapshot('suggestions', [])
    now.mockReturnValue(Date.parse('2026-11-13T08:00:01Z'))
    expect(await loadSnapshot('weighings')).toBeNull()
    expect((await objectStore('snapshots').getAll()).map((record) => record.key)).toEqual(['7:suggestions'])
    await purgeExpiredSnapshots()
    expect(await objectStore('snapshots').getAll()).toEqual([])
  })

  it('merges the settings of two endpoints, keeps the TV payload per device', async () => {
    bindReadCacheUser(7)
    await saveSnapshot('settings', { box_tare_kg: '3.300' })
    await saveSnapshot('settings', { milling_capacity: 2 })
    expect((await loadSnapshot('settings')).data).toEqual({ box_tare_kg: '3.300', milling_capacity: 2 })

    await saveSnapshot('public:queue', { queue: [{ id: 1, customer: { full_name: null, masked: 'M*** R***' } }] })
    bindReadCacheUser(null) // the kiosk without a session still finds it
    expect((await loadSnapshot('public:queue')).data).toEqual({ queue: [{ id: 1, customer: { masked: 'M*** R***' } }] })
  })

  it("clears one user's snapshots at logout, not the others' nor the TV's", async () => {
    bindReadCacheUser(7)
    await saveSnapshot('queue', [TICKET])
    await saveSnapshot('public:queue', { queue: [] })
    bindReadCacheUser(8)
    await saveSnapshot('queue', [TICKET])
    await clearUserSnapshots(7)
    expect((await objectStore('snapshots').getAll()).map((record) => record.key).sort()).toEqual(['8:queue', 'public:queue'])
  })

  it('keeps the session of an offline start without names or e-mail', async () => {
    await saveSessionSnapshot({ id: 7, username: 'e2e.tablet', role: 'tablet', first_name: 'Ugo', last_name: 'Neri', email: 'ugo@example.com' })
    const session = await loadSessionSnapshot()
    expect(session.data).toEqual({ id: 7, username: 'e2e.tablet', role: 'tablet', is_superuser: null, auto_close_fullscreen_views: null })
    expect(JSON.stringify(await objectStore('snapshots').getAll())).not.toMatch(/Ugo|Neri|example\.com/)
  })

  it('adds the customers met online to the index, by id and number only', async () => {
    bindReadCacheUser(7)
    await addToCustomerIndex([MARIO])
    await addToCustomerIndex([{ ...MARIO, id: 2, customer_number: 'C0002', full_name: 'Anna De Luca' }, { ...MARIO, customer_number: 'C0001' }])
    expect((await loadSnapshot('customer_index', { markStale: false })).data).toEqual([{ id: 1, customer_number: 'C0001' }, { id: 2, customer_number: 'C0002' }])
    expect(getStaleSince()).toBeNull()
    expect(JSON.stringify(await objectStore('snapshots').getAll())).not.toMatch(PERSONAL)
  })

  it('reads through the cache: fresh data saved, the snapshot only when the server cannot be reached', async () => {
    bindReadCacheUser(7)
    const fresh = await readThrough('queue', async () => [TICKET])
    expect(fresh).toEqual({ data: [TICKET], fromCache: false, savedAt: null })
    // stored before readThrough resolves: a logout right after finds it and deletes it
    expect(await objectStore('snapshots').get('7:queue')).not.toBeNull()

    const cached = await readThrough('queue', async () => { throw new NetworkError('network') })
    expect(cached.fromCache).toBe(true)
    expect(cached.data[0].customer).toEqual({ id: 1, customer_number: 'C0001', masked: 'M*** R***' })
    await expect(readThrough('queue', async () => { throw new ApiError('Errore 502', 502, null) })).resolves.toMatchObject({ fromCache: true })
    // a refusal is not "offline": the page shows its error
    await expect(readThrough('queue', async () => { throw new ApiError('Vietato', 403, {}) })).rejects.toMatchObject({ status: 403 })
    await expect(readThrough('suggestions', async () => { throw new NetworkError('network') })).rejects.toBeInstanceOf(NetworkError)
  })

  it('drops a save still in flight when the user is cleaned up (logout, another user)', async () => {
    bindReadCacheUser(7)
    await saveSnapshot('settings', { box_tare_kg: '3.300' })
    // a merged snapshot reads before it writes: the logout's clean-up lands in between
    const late = saveSnapshot('settings', { milling_capacity: 2 })
    const index = addToCustomerIndex([MARIO])
    await clearUserSnapshots(7)
    expect(await late).toBeNull()
    expect(await index).toBeNull()
    expect(await objectStore('snapshots').getAll()).toEqual([])
    expect(await saveSnapshot('queue', [TICKET])).toBeNull() // unbound: nothing for nobody
  })
})

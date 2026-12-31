import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import undoStore from '../../../lib/undoStore'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import { renderUi } from '../../../test/renderUi'
import { typeInto } from '../../../test/type'
import ProvenanceFlyout from '../ProvenanceFlyout'
import QueueProvenanceBadges from '../QueueProvenanceBadges'
import useProvenanceActions from '../useProvenanceActions'
import {
  formFromApi,
  freshSuggestions,
  isProvenanceMissing,
  parcelLabel,
  payloadFromForm,
  validateForm,
  warningsFor,
} from '../provenanceModel'

const show = (ui) => renderUi(ui, { router: false })
const parcel = (foglio, particella, extra = {}) => ({ comune_code: '072006', comune_name: 'Bari', sezione: '', foglio, particella, ...extra })

describe('provenance model', () => {
  it('builds the whole PUT body from the API body, trimmed and normalized', () => {
    const form = formFromApi({
      cultivar_id: 3, cultivar: 'Coratina', harvest_date: '2026-11-10', harvest_method: 'hand', is_organic: true,
      certification: '', certification_name: 'stray', parcels: [parcel(' 12 ', '345', { sezione: 'a ' })],
    })
    expect(payloadFromForm(form)).toEqual({
      cultivar_id: 3, harvest_date: '2026-11-10', harvest_method: 'hand', is_organic: true, certification: '',
      certification_name: '', parcels: [{ comune_code: '072006', sezione: 'A', foglio: '12', particella: '345' }],
    })
    expect(payloadFromForm(formFromApi({}))).toEqual({
      cultivar_id: null, harvest_date: null, harvest_method: '', is_organic: false, certification: '', certification_name: '', parcels: [],
    })
  })

  it('checks the parcels as the server does', () => {
    const form = formFromApi({ parcels: [parcel('12', ''), parcel('', '1', { comune_code: '' }), parcel('12', '345'), parcel('12', '345')] })
    expect(validateForm(form)).toEqual({
      'parcels[0].particella': 'provenance.error_required',
      'parcels[1].comune_code': 'provenance.error_comune_required',
      'parcels[1].foglio': 'provenance.error_required',
      'parcels[3]': 'provenance.error_duplicate_parcel',
    })
    const many = formFromApi({ parcels: Array.from({ length: 21 }, (_v, i) => parcel('1', String(i))) })
    expect(validateForm(many).parcels).toBe('provenance.error_too_many_parcels')
    expect(validateForm(formFromApi({ parcels: [parcel('123456789', '1')] }))['parcels[0].foglio']).toBe('provenance.error_too_long')
    expect(validateForm(formFromApi({ parcels: [parcel('12', '345')] }))).toEqual({})
  })

  it('warns, without blocking, about certified olives from the ground and old harvests', () => {
    const form = formFromApi({ certification: 'dop', harvest_method: 'ground', harvest_date: '2026-11-07' })
    expect(warningsFor(form, '2026-11-10')).toEqual(['provenance.warning_ground_certified', 'provenance.warning_harvest_old'])
    expect(warningsFor(formFromApi({ harvest_date: '2026-11-08', harvest_method: 'ground' }), '2026-11-10')).toEqual([])
    expect(warningsFor(formFromApi({ harvest_date: '2026-11-11' }), '2026-11-10')).toEqual(['provenance.warning_harvest_after_weighing'])
  })

  it('tells a weighing without provenance and offers only the parcels not taken yet', () => {
    expect(isProvenanceMissing(undefined)).toBe(true)
    expect(isProvenanceMissing({ cultivar: null, is_organic: false, certification: '', harvest_method: '', parcels_count: 0 })).toBe(true)
    expect(isProvenanceMissing({ cultivar: null, is_organic: false, certification: '', parcels_count: 1 })).toBe(false)
    expect(isProvenanceMissing({ cultivar: 'Coratina' })).toBe(false)
    const suggestions = [parcel('12', '345'), parcel('7', '8', { sezione: 'B' })]
    expect(freshSuggestions(suggestions, [parcel('12', '345')])).toEqual([suggestions[1]])
    expect(parcelLabel(suggestions[1])).toBe('Bari (B) 7/8')
  })
})

describe('QueueProvenanceBadges', () => {
  it('shows organic and DOP on a partita or a suggestion group, nothing for conventional olives', () => {
    show(
      <>
        <QueueProvenanceBadges provenance={{ is_organic: true, certification: 'dop', certification_name: 'Terra di Bari', cultivars: ['Coratina'] }} />
        <QueueProvenanceBadges provenance={{ is_organic: false, certification: '', certification_name: '' }} />
        <QueueProvenanceBadges provenance={undefined} />
      </>,
    )
    expect(screen.getAllByTestId('prov-badge-organic')).toHaveLength(1)
    expect(screen.getByTestId('prov-badge-organic')).toHaveTextContent('BIO')
    expect(screen.getByTestId('prov-badge-cert')).toHaveTextContent('DOP Terra di Bari')
    expect(screen.queryByTestId('prov-badge-cultivar')).toBeNull() // the queue cards show the group only
  })
})

describe('useProvenanceActions', () => {
  it('gives intake roles the row action, the others nothing', () => {
    const forklift = renderHook(() => useProvenanceActions({ user: { role: 'forklift' }, onChanged: vi.fn() }))
    expect(forklift.result.current.actions.map((a) => a['data-test-subj'])).toEqual(['prov-open'])
    const [action] = forklift.result.current.actions
    expect(action.available({ id: 4 })).toBe(true)
    expect(action.available({ id: 'tmp-1', provisional: true })).toBe(false)

    const viewer = renderHook(() => useProvenanceActions({ user: { role: 'viewer' } }))
    expect(viewer.result.current.actions).toEqual([])
    expect(viewer.result.current.onWeighingCreated({ id: 9 })).toBeUndefined()
    expect(viewer.result.current.element).toBeNull()
  })

  it('shows the badges of the row, or that the provenance is missing', () => {
    const { result } = renderHook(() => useProvenanceActions({ user: { role: 'office' } }))
    const [action] = result.current.actions
    const { unmount } = show(action.name({ id: 1, provenance: { cultivar: 'Coratina', is_organic: true, certification: '' } }))
    expect(screen.getByTestId('prov-badge-organic')).toBeInTheDocument()
    expect(screen.getByTestId('prov-badge-cultivar')).toHaveTextContent('Coratina')
    unmount()
    show(action.name({ id: 2, provenance: { cultivar: null, is_organic: false, certification: '', parcels_count: 0 } }))
    expect(screen.getByTestId('prov-badge-missing')).toBeInTheDocument()
  })

  it('opens the flyout on the weighing just created and settles when it closes', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const onChanged = vi.fn()
    const { result } = renderHook(() => useProvenanceActions({ user: { role: 'forklift' }, onChanged }))
    let settled
    act(() => {
      settled = result.current.onWeighingCreated({ id: 7, occurred_at: '2026-11-10T09:00:00Z' })
    })
    expect(settled).toBeInstanceOf(Promise)
    expect(result.current.element).not.toBeNull()
    act(() => {
      result.current.element.props.onClose(false)
    })
    await expect(settled).resolves.toBe(false)
    expect(result.current.element).toBeNull()
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe('ProvenanceFlyout', () => {
  const body = {
    weighing_id: 7, version: 3, customer_id: 11, is_validated: false, queue_ticket_id: null, queue_ticket_status: null,
    can_edit: true, cultivar_id: null, cultivar: null, harvest_date: null, harvest_method: '', is_organic: false,
    certification: '', certification_name: '', parcels: [],
  }
  let calls
  const respond = (data, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))

  beforeEach(() => {
    calls = []
    undoStore.clearLastAction()
    vi.stubGlobal('fetch', vi.fn((url, init = {}) => {
      calls.push({ url: String(url), init })
      const path = String(url)
      if (path.includes('/weighings/7/provenance/') && init.method === 'PUT') {
        return respond({ ...body, ...JSON.parse(init.body), version: 4, changed: true, cultivar: 'Coratina' })
      }
      if (path.includes('/weighings/7/provenance/')) return respond(body)
      if (path.includes('/cultivars/')) return respond([{ id: 1, name: 'Coratina', is_active: true }, { id: 2, name: 'Leccino', is_active: true }])
      if (path.includes('/provenance/customer-parcels/')) return respond([{ ...parcel('12', '345'), last_used: '2026-11-01T08:00:00+01:00' }])
      return respond({}, 404)
    }))
  })
  afterEach(() => undoStore.clearLastAction())

  it('says the customer\'s parcels could not be read, and the form still works', async () => {
    const plain = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn((url, init = {}) => (String(url).includes('/provenance/customer-parcels/')
      ? respond({ detail: 'Errore interno.' }, 500)
      : plain(url, init))))
    show(<ProvenanceFlyout weighing={{ id: 7, occurred_at: '2026-11-10T09:00:00Z' }} user={{ role: 'forklift' }} onClose={vi.fn()} />)
    expect(await screen.findByTestId('prov-parcel-suggestions-failed')).toHaveTextContent('inseriscile a mano')
    expect(screen.getByTestId('prov-organic')).toBeInTheDocument()
  })

  it('says the cultivars could not be read, with its retry, instead of offering none', async () => {
    let cultivarsDown = true
    const plain = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn((url, init = {}) => (String(url).includes('/cultivars/') && cultivarsDown
      ? respond({ detail: 'Errore interno.' }, 500)
      : plain(url, init))))
    show(<ProvenanceFlyout weighing={{ id: 7, occurred_at: '2026-11-10T09:00:00Z' }} user={{ role: 'forklift' }} onClose={vi.fn()} />)
    expect(await screen.findByTestId('prov-load-error')).toBeInTheDocument()
    expect(screen.queryByTestId('prov-organic')).toBeNull()
    cultivarsDown = false
    fireEvent.click(screen.getByTestId('prov-retry'))
    expect(await screen.findByTestId('prov-organic')).toBeInTheDocument()
  })

  it('adds a suggested parcel, turns organic on, saves with If-Match and registers the undo after ok', async () => {
    const onClose = vi.fn()
    show(<ProvenanceFlyout weighing={{ id: 7, occurred_at: '2026-11-10T09:00:00Z' }} user={{ role: 'forklift' }} onClose={onClose} />)
    await screen.findByTestId('prov-organic')
    expect(calls.map((c) => c.url).some((u) => u.includes('customer_id=11'))).toBe(true)

    fireEvent.click(await screen.findByText('Bari 12/345'))
    expect(screen.getByTestId('prov-parcel-particella-0')).toHaveValue('345')
    fireEvent.click(screen.getByTestId('prov-organic'))
    fireEvent.click(screen.getByTestId('prov-save'))

    await waitFor(() => expect(onClose).toHaveBeenCalledWith(true))
    const put = calls.find((c) => c.init.method === 'PUT')
    expect(new Headers(put.init.headers).get('If-Match')).toBe('"3"')
    expect(JSON.parse(put.init.body)).toMatchObject({ is_organic: true, parcels: [{ comune_code: '072006', sezione: '', foglio: '12', particella: '345' }] })
    const action = undoStore.getLastAction()
    expect(action.undo).toEqual({
      endpoint: '/weighings/7/provenance/', method: 'PUT', ifMatch: 4,
      body: { cultivar_id: null, harvest_date: null, harvest_method: '', is_organic: false, certification: '', certification_name: '', parcels: [] },
    })
  })

  it('hides the undo before while the provenance is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    const reads = fetch.getMockImplementation()
    fetch.mockImplementation((url, init = {}) => (String(url).includes('/weighings/7/provenance/') && init.method === 'PUT' ? answer.promise : reads(url, init)))
    registerEarlierUndo()
    show(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'office' }} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByTestId('prov-organic'))
    fireEvent.click(screen.getByTestId('prov-save'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(new Response(JSON.stringify({ detail: 'Provenienza non valida.', code: 'invalid_provenance' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
    await waitFor(() => expect(earlierUndoIsBack()).toBe(true))
  })

  it('refuses locally a parcel without particella and never sends it', async () => {
    const onClose = vi.fn()
    show(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'office' }} onClose={onClose} />)
    fireEvent.click(await screen.findByTestId('prov-parcel-add'))
    fireEvent.change(screen.getByTestId('prov-parcel-foglio-0'), { target: { value: '12' } })
    fireEvent.click(screen.getByTestId('prov-save'))
    expect(await screen.findByTestId('prov-parcel-errors')).toBeInTheDocument()
    expect(calls.some((c) => c.init.method === 'PUT')).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('removes a parcel row: the rows after it move up with what was typed in them, and the PUT has the rest', async () => {
    const onClose = vi.fn()
    fetch.mockImplementation((url, init = {}) => {
      const path = String(url)
      calls.push({ url: path, init })
      if (path.includes('/weighings/7/provenance/') && init.method === 'PUT') return respond({ ...body, ...JSON.parse(init.body), version: 4, changed: true })
      if (path.includes('/weighings/7/provenance/')) return respond({ ...body, parcels: [parcel('12', '345'), parcel('13', '346', { comune_code: '072004', comune_name: 'Altamura' })] })
      if (path.includes('/cultivars/')) return respond([])
      return respond([])
    })
    show(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'office' }} onClose={onClose} />)
    expect(await screen.findByTestId('prov-parcel-foglio-1')).toHaveValue('13')
    fireEvent.change(screen.getByTestId('prov-parcel-sezione-1'), { target: { value: 'b' } })
    fireEvent.click(screen.getByTestId('prov-parcel-remove-0'))
    expect(screen.queryByTestId('prov-parcel-row-1')).toBeNull()
    expect(screen.getByTestId('prov-parcel-foglio-0')).toHaveValue('13')
    expect(screen.getByTestId('prov-parcel-sezione-0')).toHaveValue('b')
    expect(screen.getByTestId('prov-parcel-comune-0')).toHaveValue('Altamura')
    fireEvent.click(screen.getByTestId('prov-save'))
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(true))
    expect(JSON.parse(calls.find((c) => c.init.method === 'PUT').init.body).parcels).toEqual([{ comune_code: '072004', sezione: 'B', foglio: '13', particella: '346' }])
  })

  it("lets the harvest date go up to the mill's tomorrow, also in the first hour of the 25-hour day", async () => {
    // 00:30 in Rome on 25 October 2026, the day the clocks go back: 24 hours later it is still the 25th
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-24T22:30:00Z'))
    try {
      show(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'office' }} onClose={vi.fn()} />)
      expect(await screen.findByTestId('prov-harvest-date')).toHaveAttribute('max', '2026-10-26')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the commune suggestions of a parcel with it when a row before it is removed', async () => {
    fetch.mockImplementation((url) => {
      const path = String(url)
      if (path.includes('/istat/communes/?search=Bar')) return respond([{ code: '072006', name: 'Bari', province: 'BA' }, { code: '110001', name: 'Barletta', province: 'BT' }])
      if (path.includes('/weighings/7/provenance/')) return respond({ ...body, parcels: [parcel('12', '345'), parcel('13', '346', { comune_code: '072004', comune_name: 'Altamura' })] })
      return respond([])
    })
    // the open list scrolls to its option: jsdom has no scrollIntoView
    Element.prototype.scrollIntoView = vi.fn()
    try {
      show(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'office' }} onClose={vi.fn()} />)
      typeInto(await screen.findByTestId('prov-parcel-comune-0'), 'Bar')
      expect(await screen.findByTestId('prov-comune-option-110001')).toBeInTheDocument()
      fireEvent.click(screen.getByTestId('prov-parcel-remove-0'))
      // Altamura's row, now the first: its own list, not the communes searched in the removed row
      fireEvent.click(screen.getByTestId('prov-parcel-comune-0'))
      expect(await screen.findByTestId('prov-comune-option-072004')).toBeInTheDocument()
      expect(screen.queryByTestId('prov-comune-option-110001')).toBeNull()
      expect(screen.queryByTestId('prov-comune-option-072006')).toBeNull()
    } finally {
      delete Element.prototype.scrollIntoView
    }
  })

  it('is read-only when the server says the role can no longer edit', async () => {
    fetch.mockImplementation((url) => {
      const path = String(url)
      if (path.includes('/weighings/7/provenance/')) return respond({ ...body, is_validated: true, can_edit: false })
      return respond([])
    })
    show(<ProvenanceFlyout weighing={{ id: 7 }} user={{ role: 'forklift' }} onClose={vi.fn()} />)
    expect(await screen.findByTestId('prov-read-only')).toHaveTextContent(/ufficio/)
    expect(screen.queryByTestId('prov-save')).toBeNull()
  })
})

import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { cleanNotifications, notificationsStore } from '@mantine/notifications'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UiProvider from '../../../ui/UiProvider'

// the toasts shown so far (every mount of the harness has its own toast list on screen)
const toasts = () => {
  const { notifications, queue } = notificationsStore.getState()
  return [...notifications, ...queue]
}
const openPdf = vi.fn()
vi.mock('../../../lib/print', () => ({ openPdf: (...args) => openPdf(...args) }))

import useReceiptActions from '../useReceiptActions'
import {
  RECEIPT_PREFS_KEY,
  canPrintReceipt,
  readReceiptPrefs,
  receiptFilename,
  receiptFromHeaders,
  receiptLang,
  writeReceiptPrefs,
} from '../receiptPrefs'

const office = { role: 'office', username: 'e2e.office' }
const weighing = { id: 7, net_kg: '250.000', customer: { id: 3, customer_number: 'F2RIC01', preferred_language: 'en' } }

function Harness({ user = office, onChanged = () => {}, onReady }) {
  const receipt = useReceiptActions({ user, onChanged })
  onReady(receipt)
  return <UiProvider env="test">{receipt.element}</UiProvider>
}

function mount(props = {}) {
  let current = null
  const utils = render(<Harness {...props} onReady={(value) => { current = value }} />)
  return { ...utils, receipt: () => current }
}

const pdfResponse = (headers) => ({
  ok: true,
  status: 200,
  headers: new Headers({ 'Content-Type': 'application/pdf', ...headers }),
  blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
})

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  cleanNotifications()
  openPdf.mockReset()
  vi.unstubAllGlobals()
})

describe('receipt helpers', () => {
  it('remember only the format and the auto-open of the device', () => {
    expect(readReceiptPrefs()).toEqual({ format: 't80', autoOpen: false })
    writeReceiptPrefs({ format: 'a4', autoOpen: true, pin: '123456' })
    expect(JSON.parse(window.localStorage.getItem(RECEIPT_PREFS_KEY))).toEqual({ format: 'a4', autoOpen: true })
    writeReceiptPrefs({ format: 'a5' })
    expect(readReceiptPrefs()).toEqual({ format: 'a4', autoOpen: true })
    window.localStorage.setItem(RECEIPT_PREFS_KEY, '{broken')
    expect(readReceiptPrefs()).toEqual({ format: 't80', autoOpen: false })
  })

  it('read the number, the campaign and a 6-digit PIN from the headers', () => {
    const headers = new Headers({ 'X-Receipt-Number': '12', 'X-Receipt-Campaign': '2026/27', 'X-Receipt-Pin': '004211' })
    expect(receiptFromHeaders(headers)).toEqual({ number: 12, campaign: '2026/27', pin: '004211' })
    expect(receiptFromHeaders(new Headers({ 'X-Receipt-Number': '3', 'X-Receipt-Pin': 'abc' })).pin).toBeNull()
    expect(receiptFilename({ number: 12, campaign: '2026/27' })).toBe('ricevuta-2026-27-12.pdf')
  })

  it('print for listed weighings with a customer, in the customer language', () => {
    expect(canPrintReceipt(weighing)).toBe(true)
    expect(canPrintReceipt({ ...weighing, customer: null })).toBe(false)
    expect(canPrintReceipt({ ...weighing, provisional: true })).toBe(false)
    expect(canPrintReceipt({ ...weighing, pending_customer: 'C1' })).toBe(false)
    expect(receiptLang({ preferred_language: 'en' })).toBe('en')
    expect(receiptLang(null)).toBe('it')
  })
})

describe('useReceiptActions', () => {
  it('gives the row action to intake roles only', () => {
    expect(renderHook(() => useReceiptActions({ user: { role: 'tablet' } })).result.current.actions).toEqual([])
    expect(renderHook(() => useReceiptActions({ user: { role: 'viewer' } })).result.current.actions).toEqual([])
    const [action] = renderHook(() => useReceiptActions({ user: { role: 'forklift' } })).result.current.actions
    expect(action['data-test-subj']).toBe('receipt-open')
    expect(action.available(weighing)).toBe(true)
    expect(action.available({ ...weighing, customer: null })).toBe(false)
  })

  it('prints the customer copy, shows number and PIN and reloads the page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(pdfResponse({ 'X-Receipt-Number': '4', 'X-Receipt-Campaign': '2026/27', 'X-Receipt-Pin': '123456' }))
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    const view = mount({ onChanged })
    act(() => view.receipt().actions[0].onClick(weighing))
    expect(await screen.findByTestId('receipt-modal')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('receipt-format-t58'))
    fireEvent.click(screen.getByTestId('receipt-print'))

    expect(await screen.findByTestId('receipt-pin-value')).toHaveTextContent('123456')
    expect(screen.getByTestId('receipt-number')).toHaveAttribute('data-number', '4')
    // the number once, in the title
    expect(screen.getByTestId('receipt-number')).toHaveTextContent(/^Ricevuta n\. 4 – campagna 2026\/27$/)
    expect(screen.getByTestId('receipt-pin')).not.toHaveTextContent('Numero')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/weighings\/7\/receipt\/$/)
    expect(JSON.parse(init.body)).toEqual({ format: 't58', copy: 'customer', lang: 'en' })
    expect(openPdf).toHaveBeenCalledWith(expect.any(Blob), { filename: 'ricevuta-2026-27-4.pdf' })
    expect(onChanged).toHaveBeenCalledWith({ quiet: true })
    expect(readReceiptPrefs().format).toBe('t58')
    expect(window.localStorage.getItem(RECEIPT_PREFS_KEY)).not.toContain('123456')

    fireEvent.click(screen.getByTestId('receipt-close'))
    await waitFor(() => expect(screen.queryByTestId('receipt-modal')).not.toBeInTheDocument())
  })

  it('says the PIN is unchanged for the mill copy and shows a refusal', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(pdfResponse({ 'X-Receipt-Number': '4', 'X-Receipt-Campaign': '2026/27' }))
      .mockResolvedValueOnce({ ok: false, status: 409, headers: new Headers(), json: async () => ({ detail: 'Assegna un cliente', code: 'customer_required' }) })
    vi.stubGlobal('fetch', fetchMock)
    const view = mount()
    act(() => view.receipt().actions[0].onClick(weighing))
    await screen.findByTestId('receipt-modal')
    fireEvent.click(screen.getByLabelText('Copia frantoio (senza PIN)'))
    fireEvent.click(screen.getByTestId('receipt-print'))
    expect(await screen.findByTestId('receipt-pin')).toBeInTheDocument()
    expect(screen.queryByTestId('receipt-pin-value')).not.toBeInTheDocument()
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).copy).toBe('mill')

    fireEvent.click(screen.getByTestId('receipt-print'))
    expect(await screen.findByTestId('receipt-error')).toBeInTheDocument()
  })

  it("never shows an answer in the modal of another weighing", async () => {
    let answer
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise((resolve) => { answer = resolve })))
    const view = mount()
    act(() => view.receipt().actions[0].onClick(weighing))
    fireEvent.click(await screen.findByTestId('receipt-print'))
    act(() => view.receipt().actions[0].onClick({ ...weighing, id: 8 })) // another weighing, the answer still on its way
    await act(async () => answer(pdfResponse({ 'X-Receipt-Number': '4', 'X-Receipt-Campaign': '2026/27', 'X-Receipt-Pin': '123456' })))
    await waitFor(() => expect(openPdf).toHaveBeenCalled()) // the PDF of the first one still opens
    expect(screen.queryByTestId('receipt-pin')).not.toBeInTheDocument()
  })

  it('after a manual weighing offers a toast, or opens the modal with auto-open', async () => {
    const view = mount()
    act(() => view.receipt().onWeighingCreated(weighing))
    expect(toasts()).toHaveLength(1)
    expect(toasts()[0].title).toBe('Pesata registrata: vuoi la ricevuta?')
    expect(screen.queryByTestId('receipt-modal')).not.toBeInTheDocument()

    writeReceiptPrefs({ autoOpen: true })
    const auto = mount()
    act(() => auto.receipt().onWeighingCreated(weighing))
    expect(await screen.findByTestId('receipt-modal')).toBeInTheDocument()
    expect(toasts()).toHaveLength(1)

    const viewer = mount({ user: { role: 'viewer' } })
    act(() => viewer.receipt().onWeighingCreated(weighing))
    expect(toasts()).toHaveLength(1)
  })

  it('after a change of customer a toast that stays offers the new customer\'s copy, even with auto-open', async () => {
    writeReceiptPrefs({ autoOpen: true })
    const view = mount()
    act(() => view.receipt().onCustomerChanged(weighing))
    expect(toasts()).toHaveLength(1)
    expect(toasts()[0].title).toBe('Cliente cambiato: il QR della ricevuta già stampata non funziona più.')
    expect(toasts()[0].autoClose).toBe(false)
    expect(screen.queryByTestId('receipt-modal')).not.toBeInTheDocument()

    const viewer = mount({ user: { role: 'viewer' } })
    act(() => viewer.receipt().onCustomerChanged(weighing))
    act(() => view.receipt().onCustomerChanged({ ...weighing, customer: null }))
    expect(toasts()).toHaveLength(1)
  })
})

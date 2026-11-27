import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import { TABS } from '../../../pages/SianRegistryPage'
import SianCertificationsTab from '../SianCertificationsTab'
import { CHECK_CODES, DOCUMENT_TYPES, paths } from '../sianApi'

// The domain fix of wave H: the certifications of the mill's DOP/IGP oil (the C9, A-2) in the SIAN
// registry and the fixed check `operation_in_future` (M-4).
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const wrap = (node) => render(<EuiProvider colorMode="light"><MemoryRouter initialEntries={['/sian_registry?tab=certifications']}>{node}</MemoryRouter></EuiProvider>)

function server(routes) {
  const writes = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const path = full.split('?')[0]
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path, body: init.body ? JSON.parse(init.body) : null, headers: init.headers })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? method === 'GET' && path.startsWith(pattern) : pattern.test(`${method} ${path}`)) {
        return Array.isArray(answer) && typeof answer[1] === 'number' ? response(answer[0], answer[1]) : response(answer)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { writes }
}

const TANK = { id: 5, code: 'D1', name: 'Botte DOP', sian_code: 'IT-D1', retired_at: null, capacity_liters: '1000.00' }
const CERTIFICATION = {
  id: 2, tank: { id: 5, code: 'D1', name: 'Botte DOP', sian_code: 'IT-D1' }, certified_at: '2026-11-25T10:00:00+01:00', kg: '500.00',
  certification: 'dop', certification_name: 'Terra di Bari', certificate_number: 'CERT-118', certificate_date: '2026-11-24',
  certifying_body: 'OdC Prova', in_force: true, voided: false, operation: { id: 40, code: 'C9', status: 'draft', revision: 0, action: 'insert' },
}

afterEach(() => {
  toasts.length = 0
  vi.unstubAllGlobals()
})

describe('the vocabulary of the registry', () => {
  it('has the tab, the check and the document of the certification', () => {
    expect(TABS).toContain('certifications')
    expect(CHECK_CODES.slice(0, 3)).toEqual(['code_valid', 'campaign_from_date', 'operation_in_future'])
    expect(DOCUMENT_TYPES).toContain('certificate')
    expect([paths.certifications, paths.certificationVoid(2)]).toEqual(['/sian/certifications/', '/sian/certifications/2/void/'])
  })
})

describe('SianCertificationsTab', () => {
  it('lists the certifications with their C9 and records a new one', async () => {
    const opened = vi.fn()
    const { writes } = server([
      [/^POST \/sian\/certifications\/$/, [{ ...CERTIFICATION, id: 3 }, 201]],
      ['/sian/certifications/', page([CERTIFICATION])],
      ['/storage-tanks/', page([TANK])],
    ])
    wrap(<SianCertificationsTab user={office} onOpenOperation={opened} />)
    const row = await screen.findByTestId('sian-certification-row-2')
    expect(within(row).getByTestId('sian-certification-denomination-2')).toHaveTextContent('DOP Terra di Bari')
    expect(within(row).getByTestId('sian-certification-in-force-2')).toHaveTextContent('In vigore')
    expect(within(row).queryByTestId('sian-certification-void-2')).toBeNull()  // the office does not void
    fireEvent.click(within(row).getByTestId('sian-certification-line-2'))
    expect(opened).toHaveBeenCalledWith(40)
    fireEvent.click(screen.getByTestId('sian-certify-open'))
    const flyout = await screen.findByTestId('sian-certify-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('sian-certify-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    expect(within(flyout).getByTestId('sian-certify-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('sian-certify-tank'), { target: { value: '5' } })
    fireEvent.change(within(flyout).getByTestId('sian-certify-kg'), { target: { value: '500,00' } })
    fireEvent.change(within(flyout).getByTestId('sian-certify-certificate_number'), { target: { value: 'CERT-118' } })
    fireEvent.change(within(flyout).getByTestId('sian-certify-certificate_date'), { target: { value: '2026-11-24' } })
    fireEvent.change(within(flyout).getByTestId('sian-certify-certifying_body'), { target: { value: 'OdC Prova' } })
    fireEvent.click(within(flyout).getByTestId('sian-certify-save'))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/sian/certifications/', body: { tank_id: 5, kg: '500.00',
      certificate_number: 'CERT-118', certificate_date: '2026-11-24', certifying_body: 'OdC Prova' } })
    expect(String(writes[0].headers['Idempotency-Key'] ?? '')).toHaveLength(36)
    await waitFor(() => expect(toasts.some((toast) => toast.color === 'success')).toBe(true))
  })

  it('shows the refusal of a tank without DOP oil and lets an administrator void one', async () => {
    const { writes } = server([
      [/^POST \/sian\/certifications\/$/, [{ code: 'certification_not_dop', detail: 'La botte non contiene olio DOP/IGP del frantoio.' }, 409]],
      [/^POST \/sian\/certifications\/2\/void\/$/, { ...CERTIFICATION, voided: true, in_force: false }],
      ['/sian/certifications/', page([CERTIFICATION])],
      ['/storage-tanks/', page([TANK])],
    ])
    wrap(<SianCertificationsTab user={admin} />)
    fireEvent.click(await screen.findByTestId('sian-certification-void-2'))
    const modal = await screen.findByTestId('sian-certification-void-modal')
    fireEvent.change(within(modal).getByTestId('sian-certification-void-reason'), { target: { value: 'Certificato registrato per errore' } })
    fireEvent.click(within(modal).getByTestId('sian-certification-void-confirm'))
    await waitFor(() => expect(writes).toEqual([expect.objectContaining({ path: '/sian/certifications/2/void/',
      body: { reason: 'Certificato registrato per errore' } })]))
  })
})

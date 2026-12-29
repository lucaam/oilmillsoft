import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'


import i18n from '../../../i18n'
import OwnAccountPolicyPanel from '../OwnAccountPolicyPanel'
import { POLICY_CHOICES, warningText } from '../purchasesApi'

// The oil awaiting classification is never sold with a confirmation; the warning of a short contract.
const admin = { id: 1, role: 'admin', policy_roles: { supplier_payment_void_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const POLICY = {
  own_milling_pooling: 'per_supplier', own_milling_codes: 'b3', a1_aggregation: 'per_weighing', purchase_contract_required: 'confirm',
  perishable_olives: true, bulk_sale_unclassified: 'block', bulk_sale_invoice_mode: 'ask', self_invoice_deferred: 'off',
  einvoice_ali_comp: 'off', supplier_payment_due_warning_days: 5, supplier_payment_void_roles: 'admins', updated_at: null,
  updated_by_username: null,
}

afterEach(() => vi.unstubAllGlobals())

describe('the bulk sale of unclassified oil and the short contract', () => {
  it('offers only the block for the oil in attesa di classificazione', async () => {
    expect(POLICY_CHOICES.bulk_sale_unclassified).toEqual(['block'])
    vi.stubGlobal('fetch', vi.fn(async () => response(POLICY)))
    renderUi(<OwnAccountPolicyPanel user={admin} />)
    const select = await screen.findByTestId('policy-own-account-bulk_sale_unclassified')
    expect(Array.from(select.querySelectorAll('option')).map((option) => option.value)).toEqual(['block'])
  })

  it('tells the short contract without promising what the derogation changes', async () => {
    await i18n.changeLanguage('it')
    expect(warningText({ code: 'contract_duration_below_minimum', days: 123, minimum_months: 12 }))
      .toBe('Durata di 123 giorni, sotto i 12 mesi di legge.')
  })
})

// Saving a customer, from the form and from a cell: the same operations online and offline,
// through the outbox.
//   const { create, update, busy } = useCustomerSave(user)
//   await create(payload)                   -> customer.create (Idempotency-Key: a lost answer is
//                                              never a second customer)
//   await update(original, changes, base)   -> customer.update, If-Match: original.version
// Each resolves with the outcome of submit() (null while another save of this hook runs):
//   { ok }       saved: the undo is registered now, and only now (the single header undo)
//   { queued }   kept on this device (at most 24 h) and sent when the network is back: no undo
//   { conflict } the customer changed meanwhile on the same fields: the ConflictModal opens by
//                itself (offline/ConnectivityProvider)
// and rejects with the error of a refusal (an ApiError 400 with the fields, OfflineError, ...).
// The outbox stores only the changed fields of an edit and the filled fields of a new
// customer; its labels carry the customer number, never the name.
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import undoStore, { withUndo } from '../../lib/undoStore'
import { useOfflineOperation } from '../../offline/useOfflineOperation'
import { notify } from '../../ui'

export default function useCustomerSave(user) {
  const { t } = useTranslation()
  const { submit, busy } = useOfflineOperation()

  const create = useCallback((fields) => withUndo(async () => {
    const result = await submit('customer.create', { fields }, { user })
    if (!result) return null
    if (result.ok) {
      const created = result.data || {}
      if (created.id) {
        undoStore.setLastAction({
          type: 'customer_create',
          page: 'customers',
          customerId: created.id,
          description: t('customers.undo_create', { number: created.customer_number }),
          undo: { endpoint: `/customers/${created.id}/`, method: 'DELETE' },
        })
      }
      notify.success(t('customers.saved.created', { number: created.customer_number ?? '' }))
    } else if (result.queued) {
      notify.warning(t('customers.sync.queued_create'), t('customers.sync.queued_text'))
    }
    return result
  }), [submit, user, t])

  const update = useCallback((original, changes, base) => withUndo(async () => {
    const number = original.customer_number || '—'
    const result = await submit('customer.update', {
      customerId: original.id,
      changes,
      version: original.version ?? null,
      base,
      customerNumber: number,
    }, { user })
    if (!result) return null
    if (result.ok) {
      // the starting values of the changed fields, back as they were, only if nobody changed
      // the customer since this save (If-Match: the version the save left)
      undoStore.setLastAction({
        type: 'customer_edit',
        page: 'customers',
        customerId: original.id,
        description: t('customers.undo_edit', { number }),
        undo: { endpoint: `/customers/${original.id}/`, method: 'PATCH', body: { ...base }, ifMatch: result.data?.version ?? null },
      })
      notify.success(t('customers.saved.updated', { number }))
    } else if (result.queued) {
      notify.warning(t('customers.sync.queued_update', { number }), t('customers.sync.queued_text'))
    } else if (result.conflict) {
      notify.warning(t('customers.sync.conflict', { number }))
    }
    return result
  }), [submit, user, t])

  return { create, update, busy }
}

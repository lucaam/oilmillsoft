// Saving a customer, from the form and from a cell (docs/specs/fase-2-ux-offline.md §3.1,
// §3.3, §3.8): the same operations online and offline, through the outbox.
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
import undoStore from '../../lib/undoStore'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOfflineOperation } from '../../offline/useOfflineOperation'

export default function useCustomerSave(user) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { submit, busy } = useOfflineOperation()

  const create = useCallback(async (fields) => {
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
      addToast({ title: t('customers.saved.created', { number: created.customer_number ?? '' }), color: 'success' })
    } else if (result.queued) {
      addToast({ title: t('customers.sync.queued_create'), text: t('customers.sync.queued_text'), color: 'warning' })
    }
    return result
  }, [submit, user, t, addToast])

  const update = useCallback(async (original, changes, base) => {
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
      addToast({ title: t('customers.saved.updated', { number }), color: 'success' })
    } else if (result.queued) {
      addToast({ title: t('customers.sync.queued_update', { number }), text: t('customers.sync.queued_text'), color: 'warning' })
    } else if (result.conflict) {
      addToast({ title: t('customers.sync.conflict', { number }), color: 'warning' })
    }
    return result
  }, [submit, user, t, addToast])

  return { create, update, busy }
}

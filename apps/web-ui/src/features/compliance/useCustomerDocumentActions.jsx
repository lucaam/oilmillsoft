import { useCallback, useMemo, useState } from 'react'
import { Alert, Button, Group, Modal, Stack, TextInput } from '@mantine/core'
import { IconAlertTriangle, IconFileText } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiRequest } from '../../lib/api'
import { millToday } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DateField, ErrorAlert } from '../../ui'
import { complianceErrorText } from './complianceModel'

const MAX_NUMBER = 40
const NO_CREATION_STEP = async () => {}
// a function component: the Mantine DataTable draws it at its size, and an EUI table still takes it
const DocumentIcon = (props) => <IconFileText {...props} />

const documentOf = (weighing) => ({
  number: weighing?.customer_document?.number ?? '',
  date: weighing?.customer_document?.date ?? null,
})

const DAY_MS = 86_400_000
const MAX_AGE_DAYS = 365

// The days the document may have: at most a year old, never after today nor the weighing's day.
const dayRange = (weighing) => {
  const today = millToday()
  const weighed = weighing?.occurred_at ? millToday(new Date(weighing.occurred_at)) : null
  return { min: millToday(new Date(Date.now() - MAX_AGE_DAYS * DAY_MS)), max: weighed && weighed < today ? weighed : today }
}

// The customer's transport document of one weighing: number and date (not in the future, at most
// 365 days old, never after the weighing's day: the server checks), PUT with If-Match on the
// weighing's version. A date more than 3 days before the weighing is saved with the warning
// `document_date_early`: the modal stays open on it (`custdoc-warning-early`) until "Chiudi".
function CustomerDocumentModal({ weighing, onClose }) {
  const { t } = useTranslation()
  const [early, setEarly] = useState(null)
  const original = documentOf(weighing)
  const [form, setForm] = useState(original)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const number = form.number.trim()
    if (number.length > MAX_NUMBER) {
      setErrors({ number: t('compliance.document.number_too_long', { max: MAX_NUMBER }) })
      return
    }
    if (form.date && !number) {
      setErrors({ number: t('compliance.document.number_required') })
      return
    }
    setSaving(true)
    setError('')
    setErrors({})
    try {
      const { data } = await apiRequest(`/weighings/${weighing.id}/customer-document/`, {
        method: 'PUT', body: { number, date: form.date || null }, ifMatch: weighing.version,
      })
      if (data?.changed) {
        // only after the server said ok: the header's undo puts the previous document back
        undoStore.setLastAction({
          type: 'customer_document_put',
          page: 'weighings',
          description: t('compliance.document.undo', { id: weighing.id }),
          undo: { endpoint: `/weighings/${weighing.id}/customer-document/`, method: 'PUT', body: original, ifMatch: data.version },
        })
      }
      const warning = (data?.warnings || []).find((item) => item.code === 'document_date_early')
      if (warning) setEarly(warning)
      else onClose(true)
    } catch (saveError) {
      if (saveError?.code === 'invalid_document' && saveError.data?.errors) setErrors(saveError.data.errors)
      setError(complianceErrorText(t, saveError, 'compliance.document.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      opened
      onClose={() => onClose(false)}
      title={t('compliance.document.title', { id: weighing.id })}
      attributes={{ content: { 'data-test-subj': 'custdoc-modal' } }}
    >
      <Stack gap="md">
        <ErrorAlert error={error} data-test-subj="custdoc-error" />
        {early && (
          <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} title={t('compliance.document.date_early', { days: early.days })}
            data-test-subj="custdoc-warning-early" />
        )}
        <TextInput
          label={t('compliance.document.number')}
          value={form.number}
          maxLength={MAX_NUMBER + 10}
          error={errors.number}
          onChange={(event) => {
            const number = event.currentTarget.value
            setForm((previous) => ({ ...previous, number }))
          }}
          data-test-subj="custdoc-number"
        />
        <DateField
          label={t('compliance.document.date')}
          description={t('compliance.document.date_help')}
          value={form.date || ''}
          {...dayRange(weighing)}
          error={errors.date}
          onChange={(date) => setForm((previous) => ({ ...previous, date: date || null }))}
          data-test-subj="custdoc-date"
        />
        <Group justify="flex-end" gap="sm">
          {early ? (
            <Button onClick={() => onClose(true)} data-test-subj="custdoc-close">{t('compliance.guard.close')}</Button>
          ) : (
            <>
              <Button variant="default" onClick={() => onClose(false)} data-test-subj="custdoc-cancel">{t('compliance.document.cancel')}</Button>
              <Button loading={saving} onClick={save} data-test-subj="custdoc-save">{t('compliance.document.save')}</Button>
            </>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}

// The customer's transport document (DDT) of a weighing: the row action `custdoc-open` and its
// modal, for can(user, 'customer_document.edit') on the weighings the server knows (the server
// narrows it by the weighing's state: 403 weighing_validated, 409 partita_milling). Disabled
// offline. ({ user, onChanged }) -> { actions, element, onWeighingCreated }
//   actions   the row actions of the weighings (also the labelled buttons of the detail)
//   element   the modal, rendered at the end of the page (or null)
// The undo (the PUT with the previous values) only after an `ok` that changed something.
export default function useCustomerDocumentActions({ user, onChanged } = {}) {
  const { t } = useTranslation()
  const { disabled: offline } = useOnlineOnly()
  const [target, setTarget] = useState(null)
  const allowed = can(user, 'customer_document.edit')

  const close = useCallback((saved) => {
    setTarget(null)
    if (saved) onChanged?.({ quiet: true })
  }, [onChanged])

  const actions = useMemo(() => {
    if (!allowed) return []
    return [{
      name: (weighing) => {
        const number = weighing?.customer_document?.number
        return number ? t('compliance.document.action_with', { number }) : t('compliance.document.action')
      },
      description: t('compliance.document.action_description'),
      type: 'button',
      icon: DocumentIcon,
      'data-test-subj': 'custdoc-open',
      // the server says when the document can no longer change (customer_document_editable, OPS-B)
      available: (weighing) => Number.isInteger(weighing?.id) && !weighing.provisional && weighing.customer_document_editable !== false,
      enabled: () => !offline,
      onClick: (weighing) => setTarget(weighing),
    }]
  }, [allowed, offline, t])

  const element = useMemo(() => (target ? <CustomerDocumentModal weighing={target} onClose={close} /> : null), [target, close])
  return useMemo(() => ({ actions, element, onWeighingCreated: NO_CREATION_STEP }), [actions, element])
}

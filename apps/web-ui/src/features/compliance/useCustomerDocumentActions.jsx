import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import moment from 'moment'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDatePicker,
  EuiFieldText,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiRequest } from '../../lib/api'
import undoStore from '../../lib/undoStore'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { complianceErrorText } from './complianceModel'

const DATE_FORMAT = 'YYYY-MM-DD'
const MAX_NUMBER = 40
const NO_CREATION_STEP = async () => {}

const documentOf = (weighing) => ({
  number: weighing?.customer_document?.number ?? '',
  date: weighing?.customer_document?.date ?? null,
})

// The modal of the customer's transport document of one weighing: number and date (not in the
// future, at most 365 days old, never after the weighing's day: the server checks, domain review
// A10), PUT with If-Match on the weighing's version. A date more than 3 days before the weighing
// is saved with the warning `document_date_early`: the modal stays open on it
// (`custdoc-warning-early`) until "Chiudi".
function CustomerDocumentModal({ weighing, onClose }) {
  const { t } = useTranslation()
  const [early, setEarly] = useState(null)
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    <EuiModal onClose={() => onClose(false)} aria-labelledby="custdoc-title" data-test-subj="custdoc-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle id="custdoc-title">{t('compliance.document.title', { id: weighing.id })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="custdoc-error" />
            <EuiSpacer size="m" />
          </>
        )}
        {early && (
          <>
            <EuiCallOut color="warning" iconType="warning" size="s" title={t('compliance.document.date_early', { days: early.days })}
              data-test-subj="custdoc-warning-early" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiFormRow label={t('compliance.document.number')} isInvalid={Boolean(errors.number)} error={errors.number} fullWidth>
          <EuiFieldText value={form.number} maxLength={MAX_NUMBER + 10} isInvalid={Boolean(errors.number)} fullWidth
            onChange={(event) => setForm((previous) => ({ ...previous, number: event.target.value }))} data-test-subj="custdoc-number" />
        </EuiFormRow>
        <EuiFormRow label={t('compliance.document.date')} isInvalid={Boolean(errors.date)} error={errors.date}
          helpText={t('compliance.document.date_help')} fullWidth>
          <EuiDatePicker
            selected={form.date ? moment(form.date, DATE_FORMAT) : null}
            onChange={(date) => setForm((previous) => ({ ...previous, date: date ? date.format(DATE_FORMAT) : null }))}
            onClear={() => setForm((previous) => ({ ...previous, date: null }))}
            dateFormat="DD/MM/YYYY"
            maxDate={weighing.occurred_at ? moment.min(moment(), moment(weighing.occurred_at)) : moment()}
            minDate={moment().subtract(365, 'days')}
            isInvalid={Boolean(errors.date)}
            data-test-subj="custdoc-date"
          />
        </EuiFormRow>
      </EuiModalBody>
      <EuiModalFooter>
        {early ? (
          <EuiButton fill onClick={() => onClose(true)} css={target} data-test-subj="custdoc-close">{t('compliance.guard.close')}</EuiButton>
        ) : (
          <>
            <EuiButtonEmpty onClick={() => onClose(false)} css={target} data-test-subj="custdoc-cancel">{t('compliance.document.cancel')}</EuiButtonEmpty>
            <EuiButton fill isLoading={saving} onClick={save} css={target} data-test-subj="custdoc-save">{t('compliance.document.save')}</EuiButton>
          </>
        )}
      </EuiModalFooter>
    </EuiModal>
  )
}

// The customer's transport document (DDT) on a weighing (docs/specs/amministrazione-sian-
// pacchetti.md §3.3 R12, §3.5): the row action `custdoc-open` and its EuiModal (`custdoc-number`,
// `custdoc-date`, `custdoc-save`) in WeighingsPage, as useProvenanceActions. Owner: ADM-1.
// Contract: ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing) }
//   actions            EuiTableAction[] appended to the weighing row actions (⋯) and shown in
//                      the detail flyout as labelled buttons: `custdoc-open` for
//                      can(user, 'customer_document.edit') on the weighings the server knows (the
//                      server narrows it by the weighing's state, as the F2 provenance: 403
//                      weighing_validated, 409 partita_milling). Disabled offline.
//   element            the modal, rendered at the end of the page (or null)
//   onWeighingCreated  nothing: the document is typed from the row, never in an automatic modal
// PUT /weighings/{id}/customer-document/ through lib/api.js; the undo (the PUT with the previous
// values) only after an `ok` answer that changed something.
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
      icon: 'document',
      'data-test-subj': 'custdoc-open',
      available: (weighing) => Number.isInteger(weighing?.id) && !weighing.provisional,
      enabled: () => !offline,
      onClick: (weighing) => setTarget(weighing),
    }]
  }, [allowed, offline, t])

  const element = useMemo(() => (target ? <CustomerDocumentModal weighing={target} onClose={close} /> : null), [target, close])
  return useMemo(() => ({ actions, element, onWeighingCreated: NO_CREATION_STEP }), [actions, element])
}

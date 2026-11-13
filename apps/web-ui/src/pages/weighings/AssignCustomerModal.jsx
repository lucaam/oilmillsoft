import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiFieldText,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { recall } from '../../offline/sessionCache'
import { useOfflineOperation } from '../../offline/useOfflineOperation'

// The customer of a weighing (docs/specs/fase-2-ux-offline.md §2.3: out of the table cell, into
// a modal), chosen from the registry or created on the spot with first and last name only
// (the office completes the record later: "Da correggere"). Both go through
// submit('weighing.assign_customer') with If-Match on the version the operator saw, online and
// offline alike.
// The office's quick creation is the exception, online only: the outbox body carries the two
// names alone (§3.8) and the server takes that as a quick creation only for the intake roles;
// for the office it asks for a full address (contract gap reported to WP1/WP3).
//   onDone({ ok, queued, conflict, data, customerNumber }) after the server or the outbox took it.
export default function AssignCustomerModal({ weighing, user, onClose, onDone }) {
  const { t } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const { submit, busy: submitting } = useOfflineOperation()
  const [mode, setMode] = useState('existing')
  const [customerId, setCustomerId] = useState(weighing.customer?.id ? String(weighing.customer.id) : '')
  const [names, setNames] = useState({ first: '', last: '' })
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const busy = submitting || sending
  const big = touch || layout === 'phone'
  const touchCss = big ? TOUCH_TARGET : undefined
  // the office's quick creation needs the server (see above)
  const quickOnline = can(user, 'weighings.price')
  const weighingRef = weighing.provisional
    ? { weighingOpId: weighing.opId }
    : { weighingId: weighing.id, version: weighing.version ?? null }

  const assignExisting = async () => {
    if (!customerId) {
      setError(t('weighings.select_customer'))
      return
    }
    const customerNumber = recall('customers', customerId)?.customer_number ?? null
    const result = await submit('weighing.assign_customer', { ...weighingRef, customerId: Number(customerId), customerNumber })
    if (result) onDone?.({ ...result, customerNumber })
  }

  const assignNew = async () => {
    const first = names.first.trim()
    const last = names.last.trim()
    if (!first || !last) {
      setError(t('weighings.quick_customer_names_required'))
      return
    }
    if (!quickOnline) {
      const result = await submit('weighing.assign_customer', { ...weighingRef, createCustomer: { first_name: first, last_name: last } })
      if (result) onDone?.({ ...result, customerNumber: null })
      return
    }
    setSending(true)
    try {
      const data = await apiFetch(`/weighings/${weighing.id}/assign-customer/`, {
        method: 'POST',
        body: { create_customer: { first_name: first, last_name: last, quick_create: true } },
        ifMatch: weighing.version ?? null,
      })
      onDone?.({ ok: true, data, customerNumber: data?.customer?.customer_number ?? null })
    } finally {
      setSending(false)
    }
  }

  const save = async (event) => {
    event?.preventDefault()
    if (busy) return
    setError('')
    try {
      if (mode === 'existing') await assignExisting()
      else await assignNew()
    } catch (saveError) {
      setError(describeError(saveError, t(mode === 'existing' ? 'weighings.assign_failed' : 'weighings.quick_customer_failed')))
    }
  }

  const submitButton = (
    <EuiButton
      type="submit"
      form="assign-customer-form"
      fill
      size={big ? 'm' : 's'}
      isLoading={busy}
      data-test-subj={mode === 'existing' ? 'weighing-assign-submit' : 'quick-customer-submit'}
      css={touchCss}
    >
      {mode === 'existing' ? t('weighings.assign_customer') : t('weighings.quick_customer_submit')}
    </EuiButton>
  )

  return (
    <EuiModal
      onClose={onClose}
      maxWidth={520}
      // a button, not a field: the keyboard of a tablet opens only when the operator asks
      initialFocus="[data-test-subj=assign-customer-cancel]"
      aria-labelledby="assign-customer-title"
      data-test-subj="assign-customer-modal"
    >
      <EuiModalHeader>
        <EuiModalHeaderTitle id="assign-customer-title">
          {weighing.customer ? t('weighings.change_customer') : t('weighings.assign_customer')}
        </EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s" color="subdued">
          <p>{weighing.provisional ? t('weighings_lifecycle.provisional_number') : t('weighings.weighing_number', { id: weighing.id })}</p>
        </EuiText>
        <EuiSpacer size="s" />
        <EuiButtonGroup
          legend={t('weighings_lifecycle.assign_mode')}
          isFullWidth
          buttonSize={big ? 'm' : 's'}
          idSelected={mode}
          onChange={(id) => {
            setMode(id)
            setError('')
          }}
          options={[
            { id: 'existing', label: t('weighings_lifecycle.assign_existing'), 'data-test-subj': 'assign-customer-mode-existing' },
            { id: 'quick', label: t('weighings.quick_customer'), 'data-test-subj': 'weighing-quick-customer' },
          ]}
          css={big ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
        />
        <EuiSpacer size="m" />
        <EuiForm component="form" id="assign-customer-form" onSubmit={save} isInvalid={Boolean(error)} error={error}>
          {mode === 'existing' ? (
            <EuiFormRow label={t('weighings.customer')} fullWidth>
              <CustomerComboBox
                value={customerId}
                onChange={(id) => {
                  setCustomerId(id ? String(id) : '')
                  setError('')
                }}
                aria-label={t('weighings.customer')}
                data-test-subj="weighing-assign-customer"
                css={big ? { '.euiComboBox__inputWrap': { minHeight: 48 } } : undefined}
              />
            </EuiFormRow>
          ) : (
            <>
              <EuiText size="xs" color="subdued"><p>{t('weighings_lifecycle.quick_customer_hint')}</p></EuiText>
              <EuiSpacer size="s" />
              <EuiFormRow label={t('users.first_name')} fullWidth>
                <EuiFieldText fullWidth value={names.first} onChange={(event) => setNames({ ...names, first: event.target.value })} data-test-subj="quick-customer-first-name" css={touchCss} />
              </EuiFormRow>
              <EuiFormRow label={t('users.last_name')} fullWidth>
                <EuiFieldText fullWidth value={names.last} onChange={(event) => setNames({ ...names, last: event.target.value })} data-test-subj="quick-customer-last-name" css={touchCss} />
              </EuiFormRow>
            </>
          )}
        </EuiForm>
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty size={big ? 'm' : 's'} onClick={onClose} data-test-subj="assign-customer-cancel" css={touchCss}>{t('common.cancel')}</EuiButtonEmpty>
        {mode === 'quick' && quickOnline ? <OnlineOnly>{submitButton}</OnlineOnly> : submitButton}
      </EuiModalFooter>
    </EuiModal>
  )
}

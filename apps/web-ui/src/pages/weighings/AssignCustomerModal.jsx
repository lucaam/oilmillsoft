import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core'
import { describeError } from '../../lib/api'
import { recall } from '../../offline/sessionCache'
import { useOfflineOperation } from '../../offline/useOfflineOperation'
import { CustomerPicker, ErrorAlert } from '../../ui'

const MODES = ['existing', 'quick']

// The customer of a weighing, from the registry or created on the spot with first and last name
// only (the office completes the record later). Both go through submit('weighing.assign_customer')
// with If-Match on the version the operator saw, online and offline alike, for every role.
//   onDone({ ok, queued, conflict, data, customerNumber }) after the server or the outbox took it.
export default function AssignCustomerModal({ weighing, onClose, onDone }) {
  const { t } = useTranslation()
  const { submit, busy } = useOfflineOperation()
  const [mode, setMode] = useState('existing')
  const [customerId, setCustomerId] = useState(weighing.customer?.id ? String(weighing.customer.id) : '')
  const [names, setNames] = useState({ first: '', last: '' })
  const [fieldError, setFieldError] = useState(null) // { field, message }
  const [error, setError] = useState(null)
  const weighingRef = weighing.provisional
    ? { weighingOpId: weighing.opId }
    : { weighingId: weighing.id, version: weighing.version ?? null }

  const assignExisting = async () => {
    if (!customerId) {
      setFieldError({ field: 'customer', message: t('weighings.select_customer') })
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
      setFieldError({ field: first ? 'last' : 'first', message: t('weighings.quick_customer_names_required') })
      return
    }
    // a name-only quick creation for every role: it also works offline for the office
    const result = await submit('weighing.assign_customer', { ...weighingRef, createCustomer: { first_name: first, last_name: last } })
    if (result) onDone?.({ ...result, customerNumber: result.data?.customer?.customer_number ?? null })
  }

  const save = async (event) => {
    event?.preventDefault()
    if (busy) return
    setFieldError(null)
    setError(null)
    try {
      if (mode === 'existing') await assignExisting()
      else await assignNew()
    } catch (saveError) {
      setError(describeError(saveError, t(mode === 'existing' ? 'weighings.assign_failed' : 'weighings.quick_customer_failed')))
    }
  }

  const errorOf = (field) => (fieldError?.field === field ? fieldError.message : null)
  const changeMode = (next) => {
    setMode(next)
    setFieldError(null)
    setError(null)
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title={weighing.customer ? t('weighings.change_customer') : t('weighings.assign_customer')}
      attributes={{ content: { 'data-test-subj': 'assign-customer-modal' } }}
    >
      <form onSubmit={save} noValidate>
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {weighing.provisional ? t('weighings_lifecycle.provisional_number') : t('weighings.weighing_number', { id: weighing.id })}
          </Text>
          {!weighing.customer && weighing.raw?.unmatched_customer_code && (
            <Text size="sm" data-test-subj="assign-customer-unmatched-code">
              {t('weighings_lifecycle.unmatched_code', { code: weighing.raw.unmatched_customer_code })}
            </Text>
          )}
          <Button.Group role="group" aria-label={t('weighings_lifecycle.assign_mode')}>
            {MODES.map((id) => (
              <Button
                key={id}
                flex={1}
                variant={mode === id ? 'light' : 'default'}
                aria-pressed={mode === id}
                onClick={() => changeMode(id)}
                data-test-subj={id === 'existing' ? 'assign-customer-mode-existing' : 'weighing-quick-customer'}
              >
                {id === 'existing' ? t('weighings_lifecycle.assign_existing') : t('weighings.quick_customer')}
              </Button>
            ))}
          </Button.Group>
          {mode === 'existing' ? (
            <CustomerPicker
              label={t('weighings.customer')}
              value={customerId}
              onChange={(id) => {
                setCustomerId(id ? String(id) : '')
                setFieldError(null)
              }}
              error={errorOf('customer')}
              withAsterisk
              data-test-subj="weighing-assign-customer"
            />
          ) : (
            <>
              <Text size="xs" c="dimmed">{t('weighings_lifecycle.quick_customer_hint')}</Text>
              <TextInput
                label={t('users.first_name')}
                withAsterisk
                value={names.first}
                onChange={(event) => setNames({ ...names, first: event.currentTarget.value })}
                error={errorOf('first')}
                data-test-subj="quick-customer-first-name"
              />
              <TextInput
                label={t('users.last_name')}
                withAsterisk
                value={names.last}
                onChange={(event) => setNames({ ...names, last: event.currentTarget.value })}
                error={errorOf('last')}
                data-test-subj="quick-customer-last-name"
              />
            </>
          )}
          <ErrorAlert error={error} data-test-subj="assign-customer-error" />
          <Group justify="flex-end" gap="sm">
            {/* the focus on a button, not a field: a tablet's keyboard opens only when asked */}
            <Button variant="default" onClick={onClose} data-autofocus data-test-subj="assign-customer-cancel">{t('common.cancel')}</Button>
            <Button variant="filled" type="submit" loading={busy} data-test-subj={mode === 'existing' ? 'weighing-assign-submit' : 'quick-customer-submit'}>
              {mode === 'existing' ? t('weighings.assign_customer') : t('weighings.quick_customer_submit')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

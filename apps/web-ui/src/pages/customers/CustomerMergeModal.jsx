import { useEffect, useState } from 'react'
import { Button, Group, List, Loader, Modal, Stack, Text } from '@mantine/core'
import { IconArrowMerge } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { ApiError, apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, ErrorAlert, Notice, notify } from '../../ui'
import { customerErrorText } from './customerErrors'

// what a merge moves to the kept customer, in the order of the server's summary
const MOVED = ['weighings', 'partite', 'credits', 'campaign_profiles', 'bookings']

// A duplicate merged into this customer (ADMINS): POST /customers/{id}/merge/ { duplicate_id }.
// Its weighings, partite, all its credits, compliance profiles and bookings move here, then the
// duplicate is deleted. The dry run (`dry_run: true`) says first what moves, what blocks the
// merge (SIAN rows, documents, payments, tanks, the members' book) and which registry data only
// the duplicate has.
// Props: { customer: { id, customer_number }, onClose, onMerged }
export default function CustomerMergeModal({ customer, onClose, onMerged }) {
  const { t } = useTranslation()
  const [duplicateId, setDuplicateId] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewError, setPreviewError] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const same = duplicateId !== '' && String(duplicateId) === String(customer.id)

  const merge = (dryRun, signal) => apiFetch(`/customers/${customer.id}/merge/`, {
    method: 'POST', body: { duplicate_id: Number(duplicateId), ...(dryRun ? { dry_run: true } : {}) }, signal,
  })

  useEffect(() => {
    setPreview(null)
    setPreviewError('')
    setError('')
    if (!duplicateId || same) return undefined
    const controller = new AbortController()
    setChecking(true)
    merge(true, controller.signal)
      .then(setPreview)
      .catch((err) => { if (err?.name !== 'AbortError') setPreviewError(customerErrorText(err, 'customers.merge.check_failed')) })
      .finally(() => setChecking(false))
    return () => controller.abort()
    // the dry run follows the duplicate chosen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duplicateId, same])

  const blockers = preview?.blockers ?? []
  const confirm = async () => {
    if (busy || !preview || blockers.length) return
    setBusy(true)
    setError('')
    try {
      await merge(false)
      notify.success(t('customers.merge.done', { duplicate: preview.merged_customer_number, number: customer.customer_number }))
      onMerged()
    } catch (err) {
      // a record written meanwhile: the answer names what blocks now
      if (err instanceof ApiError && err.code === 'merge_blocked') setPreview((previous) => ({ ...previous, blockers: err.data?.blockers ?? [] }))
      setError(customerErrorText(err, 'customers.merge.failed'))
    } finally {
      setBusy(false)
    }
  }

  const moved = MOVED.map((code) => [code, preview?.moved?.[code] ?? 0]).filter(([, count]) => count > 0)
  const onlyOnDuplicate = preview?.fields_only_on_duplicate ?? []
  const fieldLabel = (field) => t(`customers.fields.${field}`, { defaultValue: t(`customers.merge.fields.${field}`, { defaultValue: field }) })

  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={t('customers.merge.title', { number: customer.customer_number })} size="lg"
      attributes={{ content: { 'data-test-subj': 'customer-merge-modal' } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t('customers.merge.help', { number: customer.customer_number })}</Text>
        <CustomerPicker label={t('customers.merge.duplicate')} value={duplicateId} onChange={setDuplicateId} data-test-subj="customer-merge-duplicate" />
        {same && <ErrorAlert error={t('customers.errors.merge_same_customer')} data-test-subj="customer-merge-same" />}
        {checking && <Loader size="sm" />}
        <ErrorAlert error={previewError} data-test-subj="customer-merge-preview-error" />
        {preview && (
          <Stack gap="xs" data-test-subj="customer-merge-preview">
            <Text size="sm" fw={500}>{t('customers.merge.moves', { duplicate: preview.merged_customer_number, number: customer.customer_number })}</Text>
            {moved.length > 0 ? (
              <List size="sm">
                {moved.map(([code, count]) => <List.Item key={code}>{t(`customers.merge.moved.${code}`, { count })}</List.Item>)}
              </List>
            ) : (
              <Text size="sm">{t('customers.merge.nothing_moves')}</Text>
            )}
            {blockers.length > 0 && (
              <Notice tone="warning" title={t('customers.merge.blocked_title')} data-test-subj="customer-merge-blockers">
                {customerErrorText(new ApiError('', 409, { code: 'merge_blocked', blockers }), 'customers.merge.failed')}
              </Notice>
            )}
            {onlyOnDuplicate.length > 0 && (
              <Notice tone="info" title={t('customers.merge.fields_title')} data-test-subj="customer-merge-fields">
                {t('customers.merge.fields_help', { fields: onlyOnDuplicate.map(fieldLabel).join(', ') })}
              </Notice>
            )}
          </Stack>
        )}
        <ErrorAlert error={error} data-test-subj="customer-merge-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="customer-merge-cancel">{t('customers.form.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" color="red" leftSection={<IconArrowMerge size={16} />} loading={busy} disabled={!preview || blockers.length > 0}
              onClick={confirm} data-test-subj="customer-merge-confirm">
              {preview ? t('customers.merge.confirm', { duplicate: preview.merged_customer_number }) : t('customers.merge.confirm_empty')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

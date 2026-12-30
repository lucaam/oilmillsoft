import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, FileInput, Group, NativeSelect, SimpleGrid, Skeleton, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconDownload, IconPlus, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatDate, millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, ReasonModal, StatusBadge, notify } from '../../ui'
import { WarningsCallout } from './Warnings'
import {
  DOCUMENT_TYPES, REASON_MAX, SHORT_REASON_MIN, downloadDocumentFile, errorText, loadDocuments, loadIntakes, loadMissingDocuments, loadOilPurchases, paths,
  recordDocument, voidDocument,
} from './purchasesApi'
import { amountOfCents, centsOf, euroText, intakeKgText, kgText, partyText, supplierSortValue, supplierText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const EMPTY = Object.freeze({
  supplier_id: '', document_type: 'TD01', number: '', issued_on: '', received_on: '', taxable_amount: '', vat_amount: '', total_amount: '', notes: '',
})

// A supplier's document received: its type, number and dates, the amounts (the total is taxable plus
// VAT, checked here as the server does), the intakes and oil purchases of the supplier it bills, its
// file (multipart).
function DocumentFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [form, setForm] = useState(EMPTY)
  const [file, setFile] = useState(null)
  const [targets, setTargets] = useState(null) // { intakes, purchases } of the supplier
  const [intakeIds, setIntakeIds] = useState([])
  const [purchaseIds, setPurchaseIds] = useState([])
  const [error, setError] = useState(null)
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }

  useEffect(() => {
    setTargets(null)
    setIntakeIds([])
    setPurchaseIds([])
    if (!form.supplier_id) return undefined
    const request = new AbortController()
    Promise.all([
      loadIntakes({ supplier_id: form.supplier_id }, { signal: request.signal }),
      loadOilPurchases({ supplier_id: form.supplier_id }, { signal: request.signal }),
    ]).then(([intakes, purchases]) => setTargets({ intakes, purchases })).catch((failure) => {
      if (failure?.name !== 'AbortError') setTargets({ intakes: [], purchases: [], error: errorText(failure, 'purchases.documents.targets_failed') })
    })
    return () => request.abort()
  }, [form.supplier_id])

  const taxable = centsOf(form.taxable_amount)
  const vat = form.vat_amount.trim() === '' ? 0 : centsOf(form.vat_amount)
  const total = centsOf(form.total_amount)
  const mismatch = taxable !== null && vat !== null && total !== null && taxable + vat !== total
  const valid = form.supplier_id && form.number.trim() && form.issued_on && taxable !== null && vat !== null && total !== null && total > 0 && !mismatch

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    const body = {
      supplier_id: Number(form.supplier_id), document_type: form.document_type, number: form.number.trim(), issued_on: form.issued_on,
      taxable_amount: amountOfCents(taxable), vat_amount: amountOfCents(vat), total_amount: amountOfCents(total),
      ...(form.received_on ? { received_on: form.received_on } : {}), ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(intakeIds.length ? { intake_ids: intakeIds } : {}), ...(purchaseIds.length ? { oil_purchase_ids: purchaseIds } : {}),
    }
    const result = await write.run(paths.documents, { ...body, file: file?.name ?? null }, (idempotencyKey) => recordDocument(body, file, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.documents.failed'))
      return
    }
    onSaved(result.data)
    onClose()
  }

  const toggle = (setter) => (id) => setter((previous) => (previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id].sort((a, b) => a - b)))
  const amount = (key, { invalid, error: message } = {}) => (
    <DecimalInput label={t(`purchases.documents.fields.${key}`)} unit="€" value={form[key]} onChange={set(key)} disabled={write.busy}
      error={message ?? (invalid ? t('purchases.common.invalid_value') : null)} data-test-subj={`document-${key.replace(/_/g, '-')}`} />
  )

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="document-cancel">{t('purchases.common.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" type="submit" form="document-form" loading={write.busy} disabled={!valid} data-test-subj="document-save">{t('purchases.common.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer opened title={t('purchases.documents.new_title')} onClose={onClose} busy={write.busy} footer={footer} data-test-subj="document-flyout">
      <form id="document-form" onSubmit={submit} noValidate>
        <Stack gap="md">
          <CustomerPicker label={t('purchases.common.supplier')} withAsterisk value={form.supplier_id}
            onChange={(id) => set('supplier_id')(id ? String(id) : '')} data-test-subj="document-supplier" />
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
            <NativeSelect label={t('purchases.documents.fields.document_type')} value={form.document_type} onChange={(event) => set('document_type')(event.currentTarget.value)}
              data-test-subj="document-type" data={DOCUMENT_TYPES.map((value) => ({ value, label: t(`purchases.document_types.${value}`) }))} />
            <TextInput label={t('purchases.documents.fields.number')} withAsterisk value={form.number} onChange={(event) => set('number')(event.currentTarget.value)}
              disabled={write.busy} data-test-subj="document-number" />
            <DateField label={t('purchases.documents.fields.issued_on')} withAsterisk max={millToday()} value={form.issued_on} onChange={set('issued_on')}
              disabled={write.busy} data-test-subj="document-issued-on" />
            <DateField label={t('purchases.documents.fields.received_on')} max={millToday()} value={form.received_on} onChange={set('received_on')}
              disabled={write.busy} data-test-subj="document-received-on" />
          </SimpleGrid>
          <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
            {amount('taxable_amount', { invalid: form.taxable_amount !== '' && taxable === null })}
            {amount('vat_amount', { invalid: vat === null })}
            {amount('total_amount', {
              invalid: form.total_amount !== '' && total === null,
              error: mismatch ? t('purchases.documents.total_mismatch', { total: euroText(amountOfCents(taxable + vat)) }) : undefined,
            })}
          </SimpleGrid>
          {form.supplier_id && (
            <Stack gap="xs">
              <Title order={3} size="h6">{t('purchases.documents.links')}</Title>
              {!targets && <Skeleton height={40} />}
              <ErrorAlert error={targets?.error} data-test-subj="document-targets-error" />
              {targets && !targets.error && targets.intakes.length === 0 && targets.purchases.length === 0 && (
                <Text size="xs" c="dimmed">{t('purchases.documents.no_targets')}</Text>
              )}
              {targets?.intakes.map((intake) => (
                <Checkbox key={`i${intake.id}`} checked={intakeIds.includes(intake.id)} onChange={() => toggle(setIntakeIds)(intake.id)}
                  label={t('purchases.documents.intake_label', { id: intake.id, day: formatDate(intake.received_at), kg: intakeKgText(intake.kg), amount: euroText(intake.amount) })}
                  data-test-subj={`document-intake-${intake.id}`} />
              ))}
              {targets?.purchases.map((purchase) => (
                <Checkbox key={`p${purchase.id}`} checked={purchaseIds.includes(purchase.id)} onChange={() => toggle(setPurchaseIds)(purchase.id)}
                  label={t('purchases.documents.oil_label', { id: purchase.id, day: formatDate(purchase.purchased_at), kg: kgText(purchase.kg), amount: euroText(purchase.amount) })}
                  data-test-subj={`document-oil-${purchase.id}`} />
              ))}
            </Stack>
          )}
          <FileInput label={t('purchases.documents.file')} description={t('purchases.documents.file_help')} placeholder={t('purchases.documents.file_prompt')}
            value={file} onChange={setFile} clearable accept="application/pdf,application/xml,text/xml,image/png,image/jpeg" data-test-subj="document-file" />
          <Textarea label={t('purchases.common.notes')} autosize minRows={2} value={form.notes} onChange={(event) => set('notes')(event.currentTarget.value)}
            data-test-subj="document-notes" />
          <ErrorAlert error={error} data-test-subj="document-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

// "Documenti dei fornitori": the invoices received with their type, number, dates, amounts, links and
// file, voided with a reason; the deliveries still without their document from the 16th of the month
// after (PURCHASE_DOCUMENT_MISSING).
export default function DocumentsTab({ user }) {
  const { t } = useTranslation()
  const write = useWrite()
  const offline = useOnlineOnly()
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [includeVoided, setIncludeVoided] = useState(false)
  const canWrite = can(user, 'purchases.write')
  const load = useCallback((signal) => loadDocuments({ include_voided: includeVoided }, { signal }), [includeVoided])
  const loadMissing = useCallback((signal) => loadMissingDocuments({}, { signal }), [])
  const list = useList(load)
  const missing = useList(loadMissing)
  const missingItems = useMemo(() => missing.items.map((item) => ({ ...item, key: `${item.intake_id ? 'intake' : 'oil'}-${item.intake_id ?? item.oil_purchase_id}` })),
    [missing.items])

  // the supplier's file is always saved to disk, never opened in a tab of the app (lib/download.js)
  const [downloadingId, setDownloadingId] = useState(null)
  const download = async (document) => {
    if (downloadingId !== null) return
    setDownloadingId(document.id)
    try {
      await downloadDocumentFile(document.id, document.file?.filename || `documento-${document.id}`)
    } catch (failure) {
      notify.error(errorText(failure, 'purchases.documents.download_failed'))
    } finally {
      setDownloadingId(null)
    }
  }

  const voidIt = async (reason) => {
    const result = await write.run(paths.documentVoid(voiding.id), { reason }, (idempotencyKey) => voidDocument(voiding.id, reason, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) throw errorText(result.error, 'purchases.documents.void_failed')
    setVoiding(null)
    notify.success(t('purchases.documents.voided', { number: voiding.number }))
    list.reload()
    missing.reload()
  }

  const columns = [
    { field: 'issued_on', name: t('purchases.documents.fields.issued_on'), render: (day) => formatDate(day) },
    { field: 'supplier', name: t('purchases.common.supplier'), render: partyText, sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'document_type', name: t('purchases.documents.fields.document_type'), render: (value) => value },
    { field: 'number', name: t('purchases.documents.fields.number'), render: (number, item) => (
      <Group gap={6} wrap="nowrap">
        <span>{number}</span>
        {item.voided_at && <StatusBadge tone="danger">{t('purchases.common.voided')}</StatusBadge>}
      </Group>
    ) },
    { field: 'taxable_amount', name: t('purchases.documents.fields.taxable_amount'), align: 'right', render: euroText, defaultHidden: true },
    { field: 'total_amount', name: t('purchases.documents.fields.total_amount'), align: 'right', render: euroText },
    {
      field: 'intake_ids', name: t('purchases.documents.links'), sortable: false,
      render: (ids, item) => [...(ids || []).map((id) => t('purchases.documents.intake_ref', { id })), ...(item.oil_purchase_ids || []).map((id) => t('purchases.documents.oil_ref', { id }))].join(', ') || '—',
    },
  ]
  const actions = [
    {
      name: t('purchases.common.download'), icon: IconDownload, isPrimary: true, type: 'button', available: (item) => Boolean(item.file),
      enabled: (item) => downloadingId === null || downloadingId === item.id, onClick: download,
      'data-test-subj': (item) => `document-download-${item.id}`,
    },
    ...(canWrite ? [{
      name: t('purchases.common.void'), icon: IconX, color: 'danger', isPrimary: true, type: 'button', available: (item) => !item.voided_at,
      enabled: () => !offline.disabled, onClick: (item) => setVoiding(item), 'data-test-subj': (item) => `document-void-${item.id}`,
    }] : []),
  ]
  const missingColumns = [
    { field: 'since', name: t('purchases.documents.missing_since'), render: (day) => formatDate(day) },
    { field: 'delivered_on', name: t('purchases.documents.delivered_on'), render: (day) => formatDate(day) },
    {
      field: 'intake_id', name: t('purchases.documents.missing_target'),
      render: (id, item) => (id ? t('purchases.documents.intake_ref', { id }) : t('purchases.documents.oil_ref', { id: item.oil_purchase_id })),
    },
    { field: 'supplier_id', name: t('purchases.common.supplier'), render: (_id, row) => supplierText(row), sortable: supplierSortValue },
  ]

  return (
    <Stack gap="md">
      <Group justify="flex-end" align="center" wrap="wrap">
        <Checkbox label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
          data-test-subj="document-include-voided" />
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="document-new">{t('purchases.documents.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <WarningsCallout warnings={warnings} testSubj="document-warnings" />
      <Box data-test-subj="document-table">
        <DataTable
          tableId="purchases-documents"
          loading={list.loading && !list.loaded}
          error={list.error && list.items.length === 0 ? errorText(list.error, 'purchases.documents.load_failed') : undefined}
          onRetry={list.reload}
          items={list.items}
          columns={columns}
          rowHeader="number"
          caption={t('purchases.documents.caption')}
          searchProps={{ placeholder: t('purchases.documents.search') }}
          noItemsMessage={t('purchases.documents.empty')}
          actions={actions}
          rowProps={(item) => ({ 'data-test-subj': `document-row-${item.id}` })}
        />
      </Box>
      <Stack gap="xs">
        <Title order={3} size="h5">{t('purchases.documents.missing_title')}</Title>
        <Text size="xs" c="dimmed">{t('purchases.documents.missing_help')}</Text>
        <Box data-test-subj="document-missing">
          <DataTable
            tableId="purchases-documents-missing"
            loading={missing.loading && !missing.loaded}
            error={missing.error && missingItems.length === 0 ? errorText(missing.error, 'purchases.documents.missing_failed') : undefined}
            onRetry={missing.reload}
            items={missingItems}
            itemId="key"
            columns={missingColumns}
            searchable={false}
            caption={t('purchases.documents.missing_title')}
            noItemsMessage={t('purchases.documents.missing_empty')}
            rowProps={(item) => ({ 'data-test-subj': `document-missing-${item.key}` })}
          />
        </Box>
      </Stack>
      {creating && (
        <DocumentFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setWarnings(saved?.result_warnings ?? [])
            notify.success(t('purchases.documents.saved', { number: saved?.number ?? '' }))
            list.reload()
            missing.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal testSubj="document-void" title={t('purchases.documents.void_title', { number: voiding.number })} description={t('purchases.documents.void_help')}
          label={t('purchases.common.reason')} confirmLabel={t('purchases.common.void')} minLength={SHORT_REASON_MIN} maxLength={REASON_MAX}
          onClose={() => setVoiding(null)} onConfirm={voidIt} />
      )}
    </Stack>
  )
}

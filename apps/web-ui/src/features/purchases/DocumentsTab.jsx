import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import DataTable from '../../components/DataTable'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { ReasonModal, WarningsCallout } from './PurchaseModals'
import {
  DOCUMENT_TYPES, SHORT_REASON_MIN, downloadDocumentFile, errorText, loadDocuments, loadIntakes, loadMissingDocuments, loadOilPurchases, paths,
  recordDocument, voidDocument,
} from './purchasesApi'
import { amountOfCents, centsOf, dayText, euroText, intakeKgText, kgText, partyText, supplierSortValue, supplierText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const EMPTY = Object.freeze({
  supplier_id: '', document_type: 'TD01', number: '', issued_on: '', received_on: '', taxable_amount: '', vat_amount: '', total_amount: '', notes: '',
})

// A supplier's document received (`document-flyout`, fields `document-<field>`): its type, number
// and dates, the amounts (the total is taxable plus VAT, checked here as the server does), the
// intakes and oil purchases of the supplier it bills (`document-intake-<id>`,
// `document-oil-<id>`), its file (`document-file`, multipart). `document-save`.
function DocumentFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
  const text = (key, props = {}) => (
    <EuiFormRow label={t(`purchases.documents.fields.${key}`)} isInvalid={props.isInvalid} error={props.error} helpText={props.help}>
      <EuiFieldText value={form[key]} type={props.type} inputMode={props.inputMode} append={props.append} max={props.max}
        onChange={(event) => set(key)(event.target.value)} disabled={write.busy} data-test-subj={`document-${key.replace(/_/g, '-')}`} />
    </EuiFormRow>
  )

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="document-title" data-test-subj="document-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="m"><h2 id="document-title">{t('purchases.documents.new_title')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="document-form" onSubmit={submit} noValidate>
          <EuiFormRow fullWidth label={t('purchases.common.supplier')}>
            <CustomerComboBox value={form.supplier_id} onChange={(id) => set('supplier_id')(id ? String(id) : '')} data-test-subj="document-supplier" />
          </EuiFormRow>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem style={{ minWidth: 160 }}>
              <EuiFormRow label={t('purchases.documents.fields.document_type')}>
                <EuiSelect value={form.document_type} onChange={(event) => set('document_type')(event.target.value)} data-test-subj="document-type"
                  options={DOCUMENT_TYPES.map((value) => ({ value, text: t(`purchases.document_types.${value}`) }))} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 140 }}>{text('number')}</EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem style={{ minWidth: 140 }}>{text('issued_on', { type: 'date', max: millToday() })}</EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 140 }}>{text('received_on', { type: 'date', max: millToday() })}</EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem style={{ minWidth: 120 }}>{text('taxable_amount', { inputMode: 'decimal', append: '€', isInvalid: form.taxable_amount !== '' && taxable === null })}</EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 120 }}>{text('vat_amount', { inputMode: 'decimal', append: '€', isInvalid: vat === null })}</EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 120 }}>
              {text('total_amount', {
                inputMode: 'decimal', append: '€', isInvalid: mismatch || (form.total_amount !== '' && total === null),
                error: mismatch ? t('purchases.documents.total_mismatch', { total: euroText(amountOfCents(taxable + vat)) }) : undefined,
              })}
            </EuiFlexItem>
          </EuiFlexGroup>
          {form.supplier_id && (
            <>
              <EuiSpacer size="s" />
              <EuiTitle size="xxs"><h3>{t('purchases.documents.links')}</h3></EuiTitle>
              {!targets && <EuiSkeletonText lines={2} />}
              {targets?.error && <EuiCallOut size="s" color="danger" iconType="error" title={targets.error} data-test-subj="document-targets-error" />}
              {targets && !targets.error && targets.intakes.length === 0 && targets.purchases.length === 0 && (
                <EuiText size="xs" color="subdued"><p>{t('purchases.documents.no_targets')}</p></EuiText>
              )}
              {targets?.intakes.map((intake) => (
                <EuiCheckbox key={`i${intake.id}`} id={`document-intake-${intake.id}`} checked={intakeIds.includes(intake.id)} onChange={() => toggle(setIntakeIds)(intake.id)}
                  label={t('purchases.documents.intake_label', { id: intake.id, day: dayText(intake.received_at), kg: intakeKgText(intake.kg), amount: euroText(intake.amount) })}
                  css={target} data-test-subj={`document-intake-${intake.id}`} />
              ))}
              {targets?.purchases.map((purchase) => (
                <EuiCheckbox key={`p${purchase.id}`} id={`document-oil-${purchase.id}`} checked={purchaseIds.includes(purchase.id)} onChange={() => toggle(setPurchaseIds)(purchase.id)}
                  label={t('purchases.documents.oil_label', { id: purchase.id, day: dayText(purchase.purchased_at), kg: kgText(purchase.kg), amount: euroText(purchase.amount) })}
                  css={target} data-test-subj={`document-oil-${purchase.id}`} />
              ))}
            </>
          )}
          <EuiSpacer size="s" />
          <EuiFormRow fullWidth label={t('purchases.documents.file')} helpText={t('purchases.documents.file_help')}>
            <EuiFilePicker fullWidth initialPromptText={t('purchases.documents.file_prompt')} onChange={(files) => setFile(files?.[0] ?? null)}
              accept="application/pdf,application/xml,text/xml,image/png,image/jpeg" data-test-subj="document-file" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('purchases.common.notes')}>
            <EuiTextArea fullWidth rows={2} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="document-notes" />
          </EuiFormRow>
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="document-error" /></>}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="document-cancel">{t('purchases.common.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="document-form" fill isLoading={write.busy} isDisabled={!valid} css={target} data-test-subj="document-save">{t('purchases.common.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Documenti dei fornitori" (`purchases-tab-documents`): the invoices received (`document-table`,
// rows `document-row-<id>`) with their type, number, dates, amounts, links and file
// (`document-download-<id>`), voided with a reason (`document-void-<id>`); the deliveries still
// without their document from the 16th of the month after (`document-missing`, rows
// `document-missing-<kind>-<id>`: PURCHASE_DOCUMENT_MISSING). New with `document-new`.
export default function DocumentsTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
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
      addToast({ title: errorText(failure, 'purchases.documents.download_failed'), color: 'danger' })
    } finally {
      setDownloadingId(null)
    }
  }

  const columns = [
    { field: 'issued_on', name: t('purchases.documents.fields.issued_on'), render: dayText },
    { field: 'supplier', name: t('purchases.common.supplier'), render: partyText, sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'document_type', name: t('purchases.documents.fields.document_type'), render: (value) => value },
    { field: 'number', name: t('purchases.documents.fields.number') },
    { field: 'taxable_amount', name: t('purchases.documents.fields.taxable_amount'), render: euroText },
    { field: 'total_amount', name: t('purchases.documents.fields.total_amount'), render: euroText },
    {
      field: 'intake_ids', name: t('purchases.documents.links'), sortable: false,
      render: (ids, item) => [...(ids || []).map((id) => t('purchases.documents.intake_ref', { id })), ...(item.oil_purchase_ids || []).map((id) => t('purchases.documents.oil_ref', { id }))].join(', ') || '—',
    },
    {
      field: 'actions', name: t('purchases.common.actions'), sortable: false,
      render: (_value, item) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {item.file && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" iconType="download" onClick={() => download(item)} isLoading={downloadingId === item.id}
                isDisabled={downloadingId !== null && downloadingId !== item.id} css={target} data-test-subj={`document-download-${item.id}`}>{t('purchases.common.download')}</EuiButtonEmpty>
            </EuiFlexItem>
          )}
          {item.voided_at ? <EuiFlexItem grow={false}><EuiBadge color="danger">{t('purchases.common.voided')}</EuiBadge></EuiFlexItem> : canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => setVoiding(item)} css={target} data-test-subj={`document-void-${item.id}`}>{t('purchases.common.void')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
  ]
  const missingColumns = [
    { field: 'since', name: t('purchases.documents.missing_since'), render: dayText },
    { field: 'delivered_on', name: t('purchases.documents.delivered_on'), render: dayText },
    {
      field: 'intake_id', name: t('purchases.documents.missing_target'),
      render: (id, item) => (id ? t('purchases.documents.intake_ref', { id }) : t('purchases.documents.oil_ref', { id: item.oil_purchase_id })),
    },
    { field: 'supplier_id', name: t('purchases.common.supplier'), render: (_id, row) => supplierText(row), sortable: supplierSortValue },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('purchases.documents.description')}</p></EuiText></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="document-include-voided" />
        </EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setCreating(true)} css={target} data-test-subj="document-new">{t('purchases.documents.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <WarningsCallout warnings={warnings} testSubj="document-warnings" />
      <div data-test-subj="document-table">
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
          rowProps={(item) => ({ 'data-test-subj': `document-row-${item.id}` })}
        />
      </div>
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('purchases.documents.missing_title')}</h3></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('purchases.documents.missing_help')}</p></EuiText>
      <EuiSpacer size="s" />
      <div data-test-subj="document-missing">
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
      </div>
      {creating && (
        <DocumentFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setWarnings(saved?.result_warnings ?? [])
            addToast({ title: t('purchases.documents.saved', { number: saved?.number ?? '' }), color: 'success' })
            list.reload()
            missing.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal danger minLength={SHORT_REASON_MIN} testSubj="document-void" title={t('purchases.documents.void_title', { number: voiding.number })}
          description={t('purchases.documents.void_help')} confirmText={t('purchases.common.void')} onCancel={() => setVoiding(null)}
          onConfirm={async (reason) => {
            const result = await write.run(paths.documentVoid(voiding.id), { reason }, (idempotencyKey) => voidDocument(voiding.id, reason, { idempotencyKey }))
            if (result.skipped) return
            if (!result.ok) throw new Error(errorText(result.error, 'purchases.documents.void_failed'))
            setVoiding(null)
            addToast({ title: t('purchases.documents.voided', { number: voiding.number }), color: 'success' })
            list.reload()
            missing.reload()
          }} />
      )}
    </>
  )
}

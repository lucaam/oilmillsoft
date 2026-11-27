import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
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
  EuiHorizontalRule,
  EuiSelect,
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
  CERTIFICATIONS, HARVEST_METHODS, MODES_OF, PREMIUMS, PRICED_CATEGORIES, PRICE_KINDS, SUBJECTS, YIELD_BASES, addContractPrice,
  createContract, downloadContractFile, errorText, loadContracts, paths, updateContract, uploadContractFile, voidContract, warningText,
} from './purchasesApi'
import { dayText, decimalInput, kgText, partyText, percentText, priceText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const EMPTY = Object.freeze({
  counterparty_id: '', subject: 'olives', price_mode: 'per_kg_olives', start_date: '', end_date: '', expected_kg: '', max_kg: '',
  is_organic: false, certification: '', certification_name: '', harvest_method: '', max_days_harvest_to_delivery: '', yield_basis: 'industrial',
  conventional_yield_percent: '', price_criterion: '', price_fixing_date: '', payment_terms_days: '', payment_terms: '', delivery_terms: '',
  signed_on: '', derogation_reason: '', notes: '', first_price: '', first_category: 'evo',
})
// what a PATCH may change (services.purchases CONTRACT_EDITABLE)
const EDITABLE = Object.freeze([
  'end_date', 'expected_kg', 'max_kg', 'payment_terms_days', 'payment_terms', 'delivery_terms', 'signed_on', 'derogation_reason', 'notes',
  'price_criterion', 'price_fixing_date', 'conventional_yield_percent',
])
const KG_FIELDS = new Set(['expected_kg', 'max_kg'])
const INTEGER_FIELDS = new Set(['payment_terms_days', 'max_days_harvest_to_delivery'])
const DATE_FIELDS = new Set(['start_date', 'end_date', 'signed_on', 'price_fixing_date'])

const formOf = (contract) => (contract ? Object.fromEntries(Object.keys(EMPTY).map((key) => {
  const value = contract[key]
  if (key === 'counterparty_id') return [key, contract.counterparty?.id ? String(contract.counterparty.id) : '']
  if (typeof EMPTY[key] === 'boolean') return [key, Boolean(value)]
  return [key, value === null || value === undefined ? EMPTY[key] : String(value)]
})) : { ...EMPTY })

// the API value of a field of the form: dates and texts as typed, kg with 3 decimals, days as
// integers, the yield with 2; null clears an optional value; undefined: not valid
function apiValue(key, value) {
  const text = String(value ?? '').trim()
  if (KG_FIELDS.has(key)) return text === '' ? null : (decimalInput(text, 3) ?? undefined)
  if (INTEGER_FIELDS.has(key)) return text === '' ? null : (/^\d{1,3}$/.test(text) ? Number(text) : undefined)
  if (key === 'conventional_yield_percent') return text === '' ? null : (decimalInput(text, 2) ?? undefined)
  if (DATE_FIELDS.has(key)) return text === '' ? null : text
  return text
}

// A contract (`contract-flyout`, fields `contract-<field>`, `contract-save`): new with its first
// price (purchases.prices), or the editable fields of an existing one, its prices by date
// (`contract-price-*`), the signed copy (`contract-file-upload`, `contract-file-download`) and the
// void with a reason (`contract-void`). A duration below the legal minimum without the reason of a
// derogation asks a confirmation (409 confirmation_required, `contract-confirm-duration`): by law the
// contract lasts the minimum anyway, until its conventional end (D.Lgs. 198/2021 art. 3 c. 4; domain fix
// B-6), sent again with `acknowledge`.
function ContractFlyout({ contract, user, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const editing = Boolean(contract)
  const canWrite = can(user, 'purchases.prices') && !contract?.voided_at
  const [form, setForm] = useState(() => formOf(contract))
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [warnings, setWarnings] = useState(contract?.duration_warning ? [contract.duration_warning] : [])
  const [confirming, setConfirming] = useState([])
  const [price, setPrice] = useState({ valid_from: millToday(), kind: 'base', category: 'evo', premium: 'organic', unit_price: '' })
  const [priceError, setPriceError] = useState(null)
  const [file, setFile] = useState(null)
  const [fileError, setFileError] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [voiding, setVoiding] = useState(false)
  const write = useWrite()
  const set = (key) => (value) => {
    setForm((previous) => {
      const next = { ...previous, [key]: value }
      // a subject changes the modes it admits
      if (key === 'subject' && !MODES_OF[value].includes(next.price_mode)) next.price_mode = MODES_OF[value][0]
      return next
    })
    setError(null)
    setConfirming([])
    setFieldErrors((previous) => ({ ...previous, [key]: undefined }))
  }

  const fields = editing ? EDITABLE : Object.keys(EMPTY).filter((key) => !['first_price', 'first_category'].includes(key))
  const original = formOf(contract)
  const changed = editing ? fields.filter((key) => String(form[key]) !== String(original[key])) : fields
  const invalid = fields.filter((key) => apiValue(key, form[key]) === undefined)
  const firstPrice = form.first_price.trim() === '' ? null : decimalInput(form.first_price, 4, { zero: true })
  const required = editing || (form.counterparty_id && form.start_date && form.end_date)
  const valid = invalid.length === 0 && required && (form.first_price.trim() === '' || firstPrice !== null)
    && (form.price_mode !== 'to_be_fixed' || form.price_criterion.trim() !== '')

  const submit = async (event, acknowledge = []) => {
    event?.preventDefault?.()
    if (!valid || !canWrite || (editing && changed.length === 0)) return
    const body = Object.fromEntries(changed.map((key) => {
      if (key === 'counterparty_id') return [key, Number(form.counterparty_id)]
      if (typeof EMPTY[key] === 'boolean') return [key, Boolean(form[key])]
      return [key, apiValue(key, form[key])]
    }))
    if (!editing) {
      for (const key of Object.keys(body)) if (body[key] === null || body[key] === '') delete body[key]
      body.is_organic = Boolean(form.is_organic)
      if (firstPrice !== null) body.prices = [{ unit_price: firstPrice, ...(form.price_mode === 'per_quality' ? { category: form.first_category } : {}) }]
    }
    if (acknowledge.length) body.acknowledge = acknowledge
    const path = editing ? paths.contract(contract.id) : paths.contracts
    const result = await write.run(path, body, (idempotencyKey) => (editing ? updateContract(contract.id, body, { idempotencyKey }) : createContract(body, { idempotencyKey })))
    if (result.skipped) return
    if (!result.ok) {
      if (result.error?.code === 'confirmation_required' && result.error?.data?.warnings?.length) {
        setConfirming(result.error.data.warnings)
        return
      }
      setError(errorText(result.error, 'purchases.contracts.failed'))
      const field = result.error?.data?.field
      if (field) setFieldErrors({ [field]: errorText(result.error, 'purchases.contracts.failed') })
      return
    }
    setConfirming([])
    setWarnings(result.data?.warnings ?? [])
    addToast({ title: t('purchases.contracts.saved', { number: result.data?.number_text ?? '' }), color: 'success',
      ...(result.data?.warnings?.length ? { text: result.data.warnings.map(warningText).join(' · ') } : {}) })
    onSaved(result.data)
    if (!editing) onClose()
  }

  const savePrice = async () => {
    const unitPrice = decimalInput(price.unit_price, 4, { zero: true })
    if (unitPrice === null) {
      setPriceError(t('purchases.common.invalid_price'))
      return
    }
    const body = {
      valid_from: price.valid_from || millToday(), kind: price.kind, unit_price: unitPrice,
      ...(price.kind === 'base' && contract.price_mode === 'per_quality' ? { category: price.category } : {}),
      ...(price.kind === 'premium' ? { premium: price.premium } : {}),
    }
    const result = await write.run(paths.contractPrices(contract.id), body, (idempotencyKey) => addContractPrice(contract.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setPriceError(errorText(result.error, 'purchases.contracts.price_failed'))
      return
    }
    setPriceError(null)
    setPrice((previous) => ({ ...previous, unit_price: '' }))
    addToast({ title: t('purchases.contracts.price_saved'), color: 'success' })
    onSaved(result.data)
  }

  const upload = async () => {
    if (!file) return
    const result = await write.run(paths.contractFile(contract.id), { name: file.name, size: file.size }, () => uploadContractFile(contract.id, file))
    if (result.skipped) return
    if (!result.ok) {
      setFileError(errorText(result.error, 'purchases.contracts.file_failed'))
      return
    }
    setFileError(null)
    setFile(null)
    addToast({ title: t('purchases.contracts.file_saved'), color: 'success' })
    onSaved(result.data)
  }

  // the signed file is always saved to disk, never opened in a tab of the app (lib/download.js)
  const download = async () => {
    if (downloading) return
    setDownloading(true)
    try {
      await downloadContractFile(contract.id, contract.signed_file?.filename || `contratto-${contract.number_text}`)
      setFileError(null)
    } catch (failure) {
      setFileError(errorText(failure, 'purchases.contracts.download_failed'))
    } finally {
      setDownloading(false)
    }
  }

  const text = (key, { area = false, type = 'text', disabled = false, help } = {}) => (
    <EuiFormRow key={key} label={t(`purchases.contracts.fields.${key}`)} fullWidth={area} helpText={help}
      isInvalid={Boolean(fieldErrors[key]) || (form[key] !== '' && apiValue(key, form[key]) === undefined)}
      error={fieldErrors[key] || (form[key] !== '' && apiValue(key, form[key]) === undefined ? t('purchases.common.invalid_value') : undefined)}>
      {area ? (
        <EuiTextArea fullWidth rows={2} value={form[key]} disabled={disabled || !canWrite || write.busy} onChange={(event) => set(key)(event.target.value)}
          data-test-subj={`contract-${key}`} />
      ) : (
        <EuiFieldText type={type} value={form[key]} inputMode={KG_FIELDS.has(key) || INTEGER_FIELDS.has(key) ? 'decimal' : undefined}
          disabled={disabled || !canWrite || write.busy} onChange={(event) => set(key)(event.target.value)} data-test-subj={`contract-${key}`} />
      )}
    </EuiFormRow>
  )
  const select = (key, options, { disabled = false } = {}) => (
    <EuiFormRow key={key} label={t(`purchases.contracts.fields.${key}`)} isInvalid={Boolean(fieldErrors[key])} error={fieldErrors[key]}>
      <EuiSelect value={form[key]} disabled={disabled || !canWrite || write.busy} onChange={(event) => set(key)(event.target.value)}
        options={options} data-test-subj={`contract-${key}`} />
    </EuiFormRow>
  )
  const row = (...children) => <EuiFlexGroup gutterSize="m" wrap>{children.map((child, index) => <EuiFlexItem key={index} style={{ minWidth: 180 }}>{child}</EuiFlexItem>)}</EuiFlexGroup>

  const priceColumns = [
    { field: 'valid_from', name: t('purchases.contracts.price_valid_from'), render: dayText },
    { field: 'kind', name: t('purchases.contracts.price_kind'), render: (kind, item) => (kind === 'premium' ? t(`purchases.premiums.${item.premium}`) : t('purchases.price_kinds.base')) },
    { field: 'category', name: t('purchases.contracts.price_category'), render: (category) => (category ? t(`purchases.categories.${category}`) : '—') },
    { field: 'unit_price', name: t('purchases.contracts.unit_price'), render: priceText },
  ]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="contract-flyout-title" data-test-subj="contract-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m">
          <h2 id="contract-flyout-title">{editing ? t('purchases.contracts.edit_title', { number: contract.number_text }) : t('purchases.contracts.new_title')}</h2>
        </EuiTitle>
        {editing && (
          <EuiText size="s" color="subdued"><p>{`${partyText(contract.counterparty)} · ${t(`purchases.subjects.${contract.subject}`)} · ${t(`purchases.price_modes.${contract.price_mode}`)}`}</p></EuiText>
        )}
        {contract?.voided_at && <EuiBadge color="danger" data-test-subj="contract-voided">{t('purchases.common.voided')}</EuiBadge>}
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {!can(user, 'purchases.prices') && (
          <><EuiCallOut size="s" iconType="lock" title={t('purchases.contracts.read_only')} data-test-subj="contract-read-only" /><EuiSpacer size="m" /></>
        )}
        <WarningsCallout warnings={warnings} testSubj="contract-warnings" />
        <EuiForm component="form" id="contract-form" onSubmit={submit} noValidate>
          {!editing && (
            <>
              <EuiFormRow label={t('purchases.contracts.fields.counterparty_id')} fullWidth>
                <CustomerComboBox value={form.counterparty_id} onChange={(id) => set('counterparty_id')(id ? String(id) : '')} data-test-subj="contract-counterparty" />
              </EuiFormRow>
              {row(
                select('subject', SUBJECTS.map((value) => ({ value, text: t(`purchases.subjects.${value}`) }))),
                select('price_mode', MODES_OF[form.subject].map((value) => ({ value, text: t(`purchases.price_modes.${value}`) }))),
              )}
            </>
          )}
          {row(text('start_date', { type: 'date', disabled: editing }), text('end_date', { type: 'date' }))}
          {row(text('expected_kg'), text('max_kg'))}
          {!editing && (
            <>
              {row(
                select('certification', CERTIFICATIONS.map((value) => ({ value, text: value ? value.toUpperCase() : t('purchases.common.none') }))),
                text('certification_name', { disabled: !form.certification }),
              )}
              {row(
                select('harvest_method', HARVEST_METHODS.map((value) => ({ value, text: value ? t(`purchases.harvest_methods.${value}`) : t('purchases.common.none') }))),
                text('max_days_harvest_to_delivery'),
              )}
              <EuiFormRow>
                <EuiSwitch label={t('purchases.contracts.fields.is_organic')} checked={form.is_organic} disabled={!canWrite} onChange={(event) => set('is_organic')(event.target.checked)}
                  data-test-subj="contract-is_organic" />
              </EuiFormRow>
              {select('yield_basis', YIELD_BASES.map((value) => ({ value, text: t(`purchases.yield_bases.${value}`) })))}
            </>
          )}
          {row(text('conventional_yield_percent', { help: t('purchases.contracts.conventional_help') }), text('payment_terms_days', { help: t('purchases.contracts.terms_help') }))}
          {(form.price_mode === 'to_be_fixed' || contract?.price_mode === 'to_be_fixed') && row(text('price_criterion'), text('price_fixing_date', { type: 'date' }))}
          {text('payment_terms', { area: true })}
          {text('delivery_terms', { area: true })}
          {row(text('signed_on', { type: 'date', help: t('purchases.contracts.signed_help') }))}
          {text('derogation_reason', { area: true, help: t('purchases.contracts.derogation_help') })}
          {text('notes', { area: true })}
          {!editing && (
            <>
              <EuiHorizontalRule margin="s" />
              {row(
                <EuiFormRow label={t('purchases.contracts.first_price')} helpText={t('purchases.contracts.first_price_help')}
                  isInvalid={form.first_price.trim() !== '' && firstPrice === null}>
                  <EuiFieldText inputMode="decimal" append="€/kg" value={form.first_price} onChange={(event) => set('first_price')(event.target.value)}
                    data-test-subj="contract-first_price" />
                </EuiFormRow>,
                form.price_mode === 'per_quality' ? select('first_category', PRICED_CATEGORIES.map((value) => ({ value, text: t(`purchases.categories.${value}`) }))) : null,
              )}
            </>
          )}
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="contract-error" /></>}
          {confirming.length > 0 && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="warning" iconType="warning" title={t('purchases.contracts.confirm_duration_title')} data-test-subj="contract-duration-confirm">
                <ul>
                  {confirming.map((warning) => <li key={warning.code} data-test-subj={`contract-duration-confirm-${warning.code}`}>{warningText(warning)}</li>)}
                </ul>
                <EuiText size="xs">
                  <p data-test-subj="contract-duration-conventional-end">
                    {t('purchases.contracts.confirm_duration_help', { months: confirming[0].minimum_months, date: dayText(confirming[0].conventional_end_date) })}
                  </p>
                </EuiText>
                <EuiSpacer size="s" />
                <OnlineOnly>
                  <EuiButton size="s" color="warning" isLoading={write.busy} css={target}
                    onClick={() => submit(null, confirming.map((warning) => warning.code))} data-test-subj="contract-confirm-duration">
                    {t('purchases.contracts.confirm_duration')}
                  </EuiButton>
                </OnlineOnly>
              </EuiCallOut>
            </>
          )}
        </EuiForm>
        {editing && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xs"><h3>{t('purchases.contracts.prices')}</h3></EuiTitle>
            <EuiBasicTable items={contract.prices ?? []} columns={priceColumns} noItemsMessage={t('purchases.contracts.no_prices')}
              tableCaption={t('purchases.contracts.prices')} data-test-subj="contract-prices" />
            {canWrite && (
              <>
                <EuiSpacer size="s" />
                <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd">
                  <EuiFlexItem style={{ minWidth: 140 }}>
                    <EuiFormRow label={t('purchases.contracts.price_valid_from')}>
                      <EuiFieldText type="date" value={price.valid_from} onChange={(event) => setPrice({ ...price, valid_from: event.target.value })} data-test-subj="contract-price-valid_from" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem style={{ minWidth: 120 }}>
                    <EuiFormRow label={t('purchases.contracts.price_kind')}>
                      <EuiSelect value={price.kind} onChange={(event) => setPrice({ ...price, kind: event.target.value })}
                        options={PRICE_KINDS.map((value) => ({ value, text: t(`purchases.price_kinds.${value}`) }))} data-test-subj="contract-price-kind" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  {price.kind === 'base' && contract.price_mode === 'per_quality' && (
                    <EuiFlexItem style={{ minWidth: 140 }}>
                      <EuiFormRow label={t('purchases.contracts.price_category')}>
                        <EuiSelect value={price.category} onChange={(event) => setPrice({ ...price, category: event.target.value })}
                          options={PRICED_CATEGORIES.map((value) => ({ value, text: t(`purchases.categories.${value}`) }))} data-test-subj="contract-price-category" />
                      </EuiFormRow>
                    </EuiFlexItem>
                  )}
                  {price.kind === 'premium' && (
                    <EuiFlexItem style={{ minWidth: 140 }}>
                      <EuiFormRow label={t('purchases.contracts.price_premium')}>
                        <EuiSelect value={price.premium} onChange={(event) => setPrice({ ...price, premium: event.target.value })}
                          options={PREMIUMS.filter((value) => value !== 'cultivar').map((value) => ({ value, text: t(`purchases.premiums.${value}`) }))}
                          data-test-subj="contract-price-premium" />
                      </EuiFormRow>
                    </EuiFlexItem>
                  )}
                  <EuiFlexItem style={{ minWidth: 120 }}>
                    <EuiFormRow label={t('purchases.contracts.unit_price')}>
                      <EuiFieldText inputMode="decimal" append="€/kg" value={price.unit_price} onChange={(event) => setPrice({ ...price, unit_price: event.target.value })}
                        data-test-subj="contract-price-unit_price" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <OnlineOnly>
                      <EuiButton size="s" iconType="plus" onClick={savePrice} isLoading={write.busy} css={target} data-test-subj="contract-price-add">{t('purchases.contracts.price_add')}</EuiButton>
                    </OnlineOnly>
                  </EuiFlexItem>
                </EuiFlexGroup>
                {priceError && <EuiCallOut size="s" color="danger" iconType="error" title={priceError} data-test-subj="contract-price-error" />}
              </>
            )}
            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xs"><h3>{t('purchases.contracts.signed_file')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {contract.signed_file ? (
              <EuiButtonEmpty iconType="download" onClick={download} isLoading={downloading} css={target} data-test-subj="contract-file-download">
                {contract.signed_file.filename || t('purchases.contracts.signed_file')}
              </EuiButtonEmpty>
            ) : <EuiText size="s" color="subdued"><p data-test-subj="contract-file-none">{t('purchases.contracts.no_file')}</p></EuiText>}
            {canWrite && (
              <EuiFlexGroup gutterSize="s" alignItems="center" wrap>
                <EuiFlexItem>
                  <EuiFilePicker initialPromptText={t('purchases.contracts.file_prompt')} onChange={(files) => setFile(files?.[0] ?? null)}
                    accept="application/pdf,image/png,image/jpeg" data-test-subj="contract-file-picker" />
                </EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton size="s" iconType="exportAction" onClick={upload} isDisabled={!file} isLoading={write.busy} css={target} data-test-subj="contract-file-upload">
                      {t('purchases.contracts.file_upload')}
                    </EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              </EuiFlexGroup>
            )}
            {fileError && <EuiCallOut size="s" color="danger" iconType="error" title={fileError} data-test-subj="contract-file-error" />}
            {contract.voided_at && (
              <><EuiSpacer size="m" /><EuiDescriptionList compressed listItems={[{ title: t('purchases.common.void_reason'), description: contract.void_reason || '—' }]} /></>
            )}
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="contract-cancel">{t('purchases.common.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <EuiFlexGroup gutterSize="s" responsive={false}>
                {editing && (
                  <EuiFlexItem grow={false}>
                    <OnlineOnly>
                      <EuiButton color="danger" onClick={() => setVoiding(true)} isDisabled={write.busy} css={target} data-test-subj="contract-void">{t('purchases.common.void')}</EuiButton>
                    </OnlineOnly>
                  </EuiFlexItem>
                )}
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton type="submit" form="contract-form" fill isLoading={write.busy} isDisabled={!valid || (editing && changed.length === 0)} css={target}
                      data-test-subj="contract-save">{t('purchases.common.save')}</EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              </EuiFlexGroup>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
      {voiding && (
        <ReasonModal danger testSubj="contract-void" title={t('purchases.contracts.void_title', { number: contract.number_text })}
          description={t('purchases.contracts.void_help')} confirmText={t('purchases.common.void')}
          onCancel={() => setVoiding(false)}
          onConfirm={async (reason) => {
            const result = await write.run(paths.contractVoid(contract.id), { reason }, (idempotencyKey) => voidContract(contract.id, reason, { idempotencyKey }))
            if (result.skipped) return
            if (!result.ok) throw new Error(errorText(result.error, 'purchases.contracts.void_failed'))
            setVoiding(false)
            addToast({ title: t('purchases.contracts.voided', { number: contract.number_text }), color: 'success' })
            onSaved(result.data)
            onClose()
          }} />
      )}
    </EuiFlyout>
  )
}

// "Contratti" (`purchases-tab-contracts`): the purchase contracts (`contract-table`, rows
// `contract-row-<id>`), with their counterparty, subject, dates, price mode, signature and the
// warning of a duration below the minimum; new (`contract-new`) and edited with
// can(user, 'purchases.prices') (ADMINS), read by the office.
export default function ContractsTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [includeVoided, setIncludeVoided] = useState(false)
  const [open, setOpen] = useState(null)
  const load = useCallback((signal) => loadContracts({ include_voided: includeVoided }, { signal }), [includeVoided])
  const list = useList(load)
  const contracts = list.items
  // the flyout follows the list (a price added, a file attached): the same contract, newer
  const current = useMemo(() => (open && open !== 'new' ? contracts.find((item) => item.id === open.id) ?? open : open), [open, contracts])

  const columns = [
    { field: 'number_text', name: t('purchases.contracts.number') },
    { field: 'counterparty', name: t('purchases.common.counterparty'), render: partyText, sortable: (item) => item.counterparty?.customer_number ?? '' },
    { field: 'subject', name: t('purchases.contracts.fields.subject'), render: (value) => t(`purchases.subjects.${value}`) },
    { field: 'start_date', name: t('purchases.contracts.period'), render: (_value, item) => `${dayText(item.start_date)} – ${dayText(item.end_date)}` },
    { field: 'price_mode', name: t('purchases.contracts.fields.price_mode'), render: (value) => t(`purchases.price_modes.${value}`) },
    { field: 'max_kg', name: t('purchases.contracts.fields.max_kg'), render: (value) => kgText(value) },
    {
      field: 'signed_on', name: t('purchases.contracts.fields.signed_on'), sortable: false,
      render: (value, item) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          <EuiFlexItem grow={false}>{value ? dayText(value) : <EuiBadge color="warning">{t('purchases.contracts.unsigned')}</EuiBadge>}</EuiFlexItem>
          {item.duration_warning && <EuiFlexItem grow={false}><EuiBadge color="hollow" title={warningText(item.duration_warning)}>{t('purchases.contracts.short')}</EuiBadge></EuiFlexItem>}
          {item.voided_at && <EuiFlexItem grow={false}><EuiBadge color="danger">{t('purchases.common.voided')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    { field: 'conventional_yield_percent', name: t('purchases.contracts.fields.conventional_yield_percent'), render: percentText, defaultHidden: true },
    {
      field: 'id', name: t('purchases.common.actions'), sortable: false,
      render: (_id, item) => (
        <EuiButtonEmpty size="s" iconType="eye" onClick={() => setOpen(item)} css={target} data-test-subj={`contract-open-${item.id}`}>{t('purchases.common.open')}</EuiButtonEmpty>
      ),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('purchases.contracts.description')}</p></EuiText></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="contract-include-voided" />
        </EuiFlexItem>
        {can(user, 'purchases.prices') && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setOpen('new')} css={target} data-test-subj="contract-new">{t('purchases.contracts.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {list.error && contracts.length > 0 && (
        <><EuiCallOut size="s" color="warning" iconType="warning" title={errorText(list.error, 'purchases.contracts.load_failed')} data-test-subj="contract-stale" /><EuiSpacer size="s" /></>
      )}
      <div data-test-subj="contract-table">
        <DataTable
          tableId="purchases-contracts"
          loading={list.loading && !list.loaded}
          error={list.error && contracts.length === 0 ? errorText(list.error, 'purchases.contracts.load_failed') : undefined}
          onRetry={list.reload}
          items={contracts}
          columns={columns}
          rowHeader="number_text"
          caption={t('purchases.contracts.caption')}
          searchProps={{ placeholder: t('purchases.contracts.search') }}
          noItemsMessage={t('purchases.contracts.empty')}
          rowProps={(item) => ({ 'data-test-subj': `contract-row-${item.id}` })}
        />
      </div>
      {open && (
        <ContractFlyout key={open === 'new' ? 'new' : open.id} contract={open === 'new' ? null : current} user={user} onClose={() => setOpen(null)}
          onSaved={(saved) => {
            if (open !== 'new' && saved?.id) setOpen(saved)
            list.reload()
          }} />
      )}
    </>
  )
}

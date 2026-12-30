import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Divider, FileInput, Group, List, NativeSelect, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconDownload, IconEye, IconLock, IconPlus, IconUpload } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatDate, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, DetailList, ErrorAlert, FormDrawer, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import { WarningsCallout } from './Warnings'
import {
  CERTIFICATIONS, HARVEST_METHODS, MODES_OF, PREMIUMS, PRICED_CATEGORIES, PRICE_KINDS, REASON_MAX, REASON_MIN, SUBJECTS, YIELD_BASES,
  addContractPrice, createContract, downloadContractFile, errorText, loadContracts, loadCultivars, paths, updateContract, uploadContractFile, voidContract,
  warningText,
} from './purchasesApi'
import { decimalInput, kgText, partyText, percentText, priceText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

const EMPTY = Object.freeze({
  counterparty_id: '', subject: 'olives', price_mode: 'per_kg_olives', start_date: '', end_date: '', expected_kg: '', max_kg: '',
  cultivar_id: '', is_organic: false, certification: '', certification_name: '', harvest_method: '', max_days_harvest_to_delivery: '', yield_basis: 'industrial',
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
const ID_FIELDS = new Set(['cultivar_id'])
const DATE_FIELDS = new Set(['start_date', 'end_date', 'signed_on', 'price_fixing_date'])
const AREA_FIELDS = new Set(['payment_terms', 'delivery_terms', 'derogation_reason', 'notes'])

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
  if (ID_FIELDS.has(key)) return text === '' ? null : Number(text)
  if (key === 'conventional_yield_percent') return text === '' ? null : (decimalInput(text, 2) ?? undefined)
  if (DATE_FIELDS.has(key)) return text === '' ? null : text
  return text
}

// A contract: new with its first price (purchases.prices), or the editable fields of an existing one,
// its prices by date, the signed copy and the void with a reason. A duration below the legal minimum
// without a derogation asks a confirmation (409 confirmation_required): by law the contract lasts the
// minimum anyway, until its conventional end (D.Lgs. 198/2021 art. 3 c. 4); sent again with `acknowledge`.
function ContractFlyout({ contract, user, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = Boolean(contract)
  const canWrite = can(user, 'purchases.prices') && !contract?.voided_at
  const [form, setForm] = useState(() => formOf(contract))
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [warnings, setWarnings] = useState(contract?.duration_warning ? [contract.duration_warning] : [])
  const [confirming, setConfirming] = useState([])
  const [price, setPrice] = useState({ valid_from: millToday(), kind: 'base', category: 'evo', premium: 'organic', cultivar_id: '', unit_price: '' })
  const [cultivars, setCultivars] = useState(null)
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
  const setPriceField = (key) => (value) => setPrice((previous) => ({ ...previous, [key]: value }))

  // the cultivars of the contract and of its premium, for whoever writes them
  useEffect(() => {
    if (!canWrite) return undefined
    const request = new AbortController()
    loadCultivars({ signal: request.signal })
      .then((rows) => setCultivars(Array.isArray(rows) ? rows : rows?.results ?? []))
      .catch((failure) => {
        if (failure?.name !== 'AbortError') setCultivars({ error: errorText(failure, 'purchases.contracts.cultivars_failed') })
      })
    return () => request.abort()
  }, [canWrite])
  const cultivarList = Array.isArray(cultivars) ? cultivars : []
  const cultivarName = (id) => cultivarList.find((item) => item.id === id)?.name ?? (id === contract?.cultivar_id ? contract?.cultivar : null) ?? `#${id}`
  const cultivarOptions = (empty) => [{ value: '', label: empty }, ...cultivarList.map((item) => ({ value: String(item.id), label: item.name }))]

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
    notify.success(t('purchases.contracts.saved', { number: result.data?.number_text ?? '' }),
      result.data?.warnings?.length ? result.data.warnings.map(warningText).join(' · ') : null)
    onSaved(result.data)
    if (!editing) onClose()
  }

  const savePrice = async () => {
    const unitPrice = decimalInput(price.unit_price, 4, { zero: true })
    if (unitPrice === null) {
      setPriceError(t('purchases.common.invalid_price'))
      return
    }
    if (price.kind === 'premium' && price.premium === 'cultivar' && !price.cultivar_id) {
      setPriceError(t('purchases.contracts.cultivar_required'))
      return
    }
    const body = {
      valid_from: price.valid_from || millToday(), kind: price.kind, unit_price: unitPrice,
      ...(price.kind === 'base' && contract.price_mode === 'per_quality' ? { category: price.category } : {}),
      ...(price.kind === 'premium' ? { premium: price.premium } : {}),
      ...(price.kind === 'premium' && price.premium === 'cultivar' ? { cultivar_id: Number(price.cultivar_id) } : {}),
    }
    const result = await write.run(paths.contractPrices(contract.id), body, (idempotencyKey) => addContractPrice(contract.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setPriceError(errorText(result.error, 'purchases.contracts.price_failed'))
      return
    }
    setPriceError(null)
    setPrice((previous) => ({ ...previous, unit_price: '' }))
    notify.success(t('purchases.contracts.price_saved'))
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
    notify.success(t('purchases.contracts.file_saved'))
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

  const voidIt = async (reason) => {
    const result = await write.run(paths.contractVoid(contract.id), { reason }, (idempotencyKey) => voidContract(contract.id, reason, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) throw errorText(result.error, 'purchases.contracts.void_failed')
    setVoiding(false)
    notify.success(t('purchases.contracts.voided', { number: contract.number_text }))
    onSaved(result.data)
    onClose()
  }

  const fieldError = (key) => fieldErrors[key] || (form[key] !== '' && apiValue(key, form[key]) === undefined ? t('purchases.common.invalid_value') : null)
  const text = (key, { disabled = false, help } = {}) => {
    const common = {
      label: t(`purchases.contracts.fields.${key}`), description: help, error: fieldError(key),
      disabled: disabled || !canWrite || write.busy, 'data-test-subj': `contract-${key}`,
    }
    if (AREA_FIELDS.has(key)) return <Textarea key={key} {...common} autosize minRows={2} value={form[key]} onChange={(event) => set(key)(event.currentTarget.value)} />
    if (DATE_FIELDS.has(key)) return <DateField key={key} {...common} value={form[key]} onChange={set(key)} />
    if (KG_FIELDS.has(key)) return <DecimalInput key={key} {...common} unit="kg" value={form[key]} onChange={set(key)} />
    if (key === 'conventional_yield_percent') return <DecimalInput key={key} {...common} unit="%" value={form[key]} onChange={set(key)} />
    return <TextInput key={key} {...common} inputMode={INTEGER_FIELDS.has(key) ? 'numeric' : undefined} value={form[key]} onChange={(event) => set(key)(event.currentTarget.value)} />
  }
  const select = (key, options, { disabled = false } = {}) => (
    <NativeSelect key={key} label={t(`purchases.contracts.fields.${key}`)} error={fieldErrors[key] ?? null} value={form[key]}
      disabled={disabled || !canWrite || write.busy} onChange={(event) => set(key)(event.currentTarget.value)} data={options} data-test-subj={`contract-${key}`} />
  )
  const row = (...children) => <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">{children.filter(Boolean)}</SimpleGrid>

  const priceColumns = [
    { field: 'valid_from', name: t('purchases.contracts.price_valid_from'), render: (day) => formatDate(day) },
    {
      field: 'kind', name: t('purchases.contracts.price_kind'),
      render: (kind, item) => {
        if (kind !== 'premium') return t('purchases.price_kinds.base')
        const premium = t(`purchases.premiums.${item.premium}`)
        return item.premium === 'cultivar' && item.cultivar_id ? `${premium} · ${cultivarName(item.cultivar_id)}` : premium
      },
    },
    { field: 'category', name: t('purchases.contracts.price_category'), render: (category) => (category ? t(`purchases.categories.${category}`) : '—') },
    { field: 'unit_price', name: t('purchases.contracts.unit_price'), align: 'right', render: priceText },
  ]

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="contract-cancel">{t('purchases.common.close')}</Button>
      {canWrite && (
        <Group gap="sm">
          {editing && (
            <OnlineOnly>
              <Button variant="light" color="red" onClick={() => setVoiding(true)} disabled={write.busy} data-test-subj="contract-void">{t('purchases.common.void')}</Button>
            </OnlineOnly>
          )}
          <OnlineOnly>
            <Button variant="filled" type="submit" form="contract-form" loading={write.busy} disabled={!valid || (editing && changed.length === 0)} data-test-subj="contract-save">
              {t('purchases.common.save')}
            </Button>
          </OnlineOnly>
        </Group>
      )}
    </Group>
  )

  return (
    <FormDrawer opened size="lg" onClose={onClose} busy={write.busy} footer={footer} data-test-subj="contract-flyout"
      title={editing ? t('purchases.contracts.edit_title', { number: contract.number_text }) : t('purchases.contracts.new_title')}
      subtitle={editing ? `${partyText(contract.counterparty)} · ${t(`purchases.subjects.${contract.subject}`)} · ${t(`purchases.price_modes.${contract.price_mode}`)}${contract.cultivar ? ` · ${contract.cultivar}` : ''}` : undefined}>
      {contract?.voided_at && <Group><StatusBadge tone="danger" data-test-subj="contract-voided">{t('purchases.common.voided')}</StatusBadge></Group>}
      {!can(user, 'purchases.prices') && (
        <Group gap="xs" data-test-subj="contract-read-only">
          <IconLock size={16} aria-hidden />
          <Text size="sm">{t('purchases.contracts.read_only')}</Text>
        </Group>
      )}
      <WarningsCallout warnings={warnings} testSubj="contract-warnings" />
      <form id="contract-form" onSubmit={submit} noValidate>
        <Stack gap="md">
          {!editing && (
            <>
              <CustomerPicker label={t('purchases.contracts.fields.counterparty_id')} withAsterisk value={form.counterparty_id}
                onChange={(id) => set('counterparty_id')(id ? String(id) : '')} data-test-subj="contract-counterparty" />
              {row(
                select('subject', SUBJECTS.map((value) => ({ value, label: t(`purchases.subjects.${value}`) }))),
                select('price_mode', MODES_OF[form.subject].map((value) => ({ value, label: t(`purchases.price_modes.${value}`) }))),
              )}
            </>
          )}
          {row(text('start_date', { disabled: editing }), text('end_date'))}
          {row(text('expected_kg'), text('max_kg'))}
          {!editing && (
            <>
              {row(
                select('certification', CERTIFICATIONS.map((value) => ({ value, label: value ? value.toUpperCase() : t('purchases.common.none') }))),
                text('certification_name', { disabled: !form.certification }),
              )}
              <NativeSelect label={t('purchases.contracts.fields.cultivar_id')} value={form.cultivar_id} disabled={!canWrite || write.busy}
                description={cultivars?.error ?? undefined} onChange={(event) => set('cultivar_id')(event.currentTarget.value)}
                data={cultivarOptions(t('purchases.common.none'))} data-test-subj="contract-cultivar_id" />
              {row(
                select('harvest_method', HARVEST_METHODS.map((value) => ({ value, label: value ? t(`purchases.harvest_methods.${value}`) : t('purchases.common.none') }))),
                text('max_days_harvest_to_delivery'),
              )}
              <Checkbox label={t('purchases.contracts.fields.is_organic')} checked={form.is_organic} disabled={!canWrite}
                onChange={(event) => set('is_organic')(event.currentTarget.checked)} data-test-subj="contract-is_organic" />
              {select('yield_basis', YIELD_BASES.map((value) => ({ value, label: t(`purchases.yield_bases.${value}`) })))}
            </>
          )}
          {row(text('conventional_yield_percent', { help: t('purchases.contracts.conventional_help') }), text('payment_terms_days', { help: t('purchases.contracts.terms_help') }))}
          {(form.price_mode === 'to_be_fixed' || contract?.price_mode === 'to_be_fixed') && row(text('price_criterion'), text('price_fixing_date'))}
          {text('payment_terms')}
          {text('delivery_terms')}
          {row(text('signed_on', { help: t('purchases.contracts.signed_help') }))}
          {text('derogation_reason', { help: t('purchases.contracts.derogation_help') })}
          {text('notes')}
          {!editing && (
            <>
              <Divider />
              {row(
                <DecimalInput key="first_price" label={t('purchases.contracts.first_price')} description={t('purchases.contracts.first_price_help')} unit="€/kg"
                  error={form.first_price.trim() !== '' && firstPrice === null ? t('purchases.common.invalid_price') : null}
                  value={form.first_price} onChange={set('first_price')} data-test-subj="contract-first_price" />,
                form.price_mode === 'per_quality' ? select('first_category', PRICED_CATEGORIES.map((value) => ({ value, label: t(`purchases.categories.${value}`) }))) : null,
              )}
            </>
          )}
          <ErrorAlert error={error} data-test-subj="contract-error" />
          {confirming.length > 0 && (
            <Notice tone="warning" title={t('purchases.contracts.confirm_duration_title')} data-test-subj="contract-duration-confirm">
              <Stack gap="xs">
                <List size="sm">
                  {confirming.map((warning) => <List.Item key={warning.code} data-test-subj={`contract-duration-confirm-${warning.code}`}>{warningText(warning)}</List.Item>)}
                </List>
                <Text size="xs" data-test-subj="contract-duration-conventional-end">
                  {t('purchases.contracts.confirm_duration_help', { months: confirming[0].minimum_months, date: formatDate(confirming[0].conventional_end_date) })}
                </Text>
                <Group>
                  <OnlineOnly>
                    <Button color="yellow" loading={write.busy} onClick={() => submit(null, confirming.map((warning) => warning.code))} data-test-subj="contract-confirm-duration">
                      {t('purchases.contracts.confirm_duration')}
                    </Button>
                  </OnlineOnly>
                </Group>
              </Stack>
            </Notice>
          )}
        </Stack>
      </form>
      {editing && (
        <>
          <Divider />
          <Title order={3} size="h5">{t('purchases.contracts.prices')}</Title>
          <DataTable items={contract.prices ?? []} columns={priceColumns} searchable={false} noItemsMessage={t('purchases.contracts.no_prices')}
            caption={t('purchases.contracts.prices')} data-test-subj="contract-prices" />
          {canWrite && (
            <Group gap="sm" align="flex-end" wrap="wrap">
              <DateField w={160} label={t('purchases.contracts.price_valid_from')} value={price.valid_from} onChange={setPriceField('valid_from')} data-test-subj="contract-price-valid_from" />
              <NativeSelect w={140} label={t('purchases.contracts.price_kind')} value={price.kind} onChange={(event) => setPriceField('kind')(event.currentTarget.value)}
                data={PRICE_KINDS.map((value) => ({ value, label: t(`purchases.price_kinds.${value}`) }))} data-test-subj="contract-price-kind" />
              {price.kind === 'base' && contract.price_mode === 'per_quality' && (
                <NativeSelect w={160} label={t('purchases.contracts.price_category')} value={price.category} onChange={(event) => setPriceField('category')(event.currentTarget.value)}
                  data={PRICED_CATEGORIES.map((value) => ({ value, label: t(`purchases.categories.${value}`) }))} data-test-subj="contract-price-category" />
              )}
              {price.kind === 'premium' && (
                <NativeSelect w={160} label={t('purchases.contracts.price_premium')} value={price.premium} onChange={(event) => setPriceField('premium')(event.currentTarget.value)}
                  data={PREMIUMS.map((value) => ({ value, label: t(`purchases.premiums.${value}`) }))}
                  data-test-subj="contract-price-premium" />
              )}
              {price.kind === 'premium' && price.premium === 'cultivar' && (
                <NativeSelect w={180} label={t('purchases.contracts.fields.cultivar_id')} value={price.cultivar_id} description={cultivars?.error ?? undefined}
                  onChange={(event) => setPriceField('cultivar_id')(event.currentTarget.value)} data={cultivarOptions(t('purchases.contracts.choose_cultivar'))}
                  data-test-subj="contract-price-cultivar" />
              )}
              <DecimalInput w={140} label={t('purchases.contracts.unit_price')} unit="€/kg" value={price.unit_price} onChange={setPriceField('unit_price')}
                data-test-subj="contract-price-unit_price" />
              <OnlineOnly>
                <Button variant="default" leftSection={<IconPlus size={16} />} onClick={savePrice} loading={write.busy} data-test-subj="contract-price-add">
                  {t('purchases.contracts.price_add')}
                </Button>
              </OnlineOnly>
            </Group>
          )}
          <ErrorAlert error={priceError} data-test-subj="contract-price-error" />
          <Divider />
          <Title order={3} size="h5">{t('purchases.contracts.signed_file')}</Title>
          {contract.signed_file ? (
            <Group>
              <Button variant="subtle" leftSection={<IconDownload size={16} />} onClick={download} loading={downloading} data-test-subj="contract-file-download">
                {contract.signed_file.filename || t('purchases.contracts.signed_file')}
              </Button>
            </Group>
          ) : <Text size="sm" c="dimmed" data-test-subj="contract-file-none">{t('purchases.contracts.no_file')}</Text>}
          {canWrite && (
            <Group gap="sm" align="flex-end" wrap="wrap">
              <FileInput flex={1} miw={220} placeholder={t('purchases.contracts.file_prompt')} value={file} onChange={setFile} clearable
                accept="application/pdf,image/png,image/jpeg" aria-label={t('purchases.contracts.signed_file')} data-test-subj="contract-file-picker" />
              <OnlineOnly>
                <Button variant="default" leftSection={<IconUpload size={16} />} onClick={upload} disabled={!file} loading={write.busy} data-test-subj="contract-file-upload">
                  {t('purchases.contracts.file_upload')}
                </Button>
              </OnlineOnly>
            </Group>
          )}
          <ErrorAlert error={fileError} data-test-subj="contract-file-error" />
          {contract.voided_at && <DetailList items={[{ title: t('purchases.common.void_reason'), description: contract.void_reason || '—' }]} />}
        </>
      )}
      {voiding && (
        <ReasonModal testSubj="contract-void" title={t('purchases.contracts.void_title', { number: contract.number_text })}
          description={t('purchases.contracts.void_help')} label={t('purchases.common.reason')} confirmLabel={t('purchases.common.void')}
          minLength={REASON_MIN} maxLength={REASON_MAX} onClose={() => setVoiding(false)} onConfirm={voidIt} />
      )}
    </FormDrawer>
  )
}

// "Contratti": the purchase contracts with their counterparty, subject, dates, price mode, signature
// and the warning of a short duration; written by the ADMINS (purchases.prices), read by the office.
export default function ContractsTab({ user }) {
  const { t } = useTranslation()
  const [includeVoided, setIncludeVoided] = useState(false)
  const [open, setOpen] = useState(null)
  const load = useCallback((signal) => loadContracts({ include_voided: includeVoided }, { signal }), [includeVoided])
  const list = useList(load)
  const contracts = list.items
  // the flags the chips filter on
  const rows = useMemo(() => contracts.map((item) => ({ ...item, unsigned: !item.signed_on })), [contracts])
  // the flyout follows the list (a price added, a file attached): the same contract, newer
  const current = useMemo(() => (open && open !== 'new' ? contracts.find((item) => item.id === open.id) ?? open : open), [open, contracts])

  const columns = [
    { field: 'number_text', name: t('purchases.contracts.number') },
    { field: 'counterparty', name: t('purchases.common.counterparty'), render: partyText, sortable: (item) => item.counterparty?.customer_number ?? '' },
    { field: 'subject', name: t('purchases.contracts.fields.subject'), render: (value) => t(`purchases.subjects.${value}`) },
    { field: 'start_date', name: t('purchases.contracts.period'), render: (_value, item) => `${formatDate(item.start_date)} – ${formatDate(item.end_date)}` },
    { field: 'price_mode', name: t('purchases.contracts.fields.price_mode'), render: (value) => t(`purchases.price_modes.${value}`) },
    { field: 'max_kg', name: t('purchases.contracts.fields.max_kg'), align: 'right', render: (value) => kgText(value) },
    {
      field: 'signed_on', name: t('purchases.contracts.fields.signed_on'), sortable: false,
      render: (value, item) => (
        <Group gap={4} wrap="wrap">
          {value ? formatDate(value) : <StatusBadge tone="warning">{t('purchases.contracts.unsigned')}</StatusBadge>}
          {item.duration_warning && <StatusBadge variant="outline" title={warningText(item.duration_warning)}>{t('purchases.contracts.short')}</StatusBadge>}
          {item.voided_at && <StatusBadge tone="danger">{t('purchases.common.voided')}</StatusBadge>}
        </Group>
      ),
    },
    { field: 'conventional_yield_percent', name: t('purchases.contracts.fields.conventional_yield_percent'), align: 'right', render: percentText, defaultHidden: true },
  ]

  return (
    <Stack gap="md">
      <Group justify="flex-end" align="center" wrap="wrap">
        <Checkbox label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
          data-test-subj="contract-include-voided" />
        {can(user, 'purchases.prices') && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setOpen('new')} data-test-subj="contract-new">{t('purchases.contracts.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      {list.error && contracts.length > 0 && <ErrorAlert error={errorText(list.error, 'purchases.contracts.load_failed')} data-test-subj="contract-stale" />}
      <Box data-test-subj="contract-table">
        <DataTable
          tableId="purchases-contracts"
          loading={list.loading && !list.loaded}
          error={list.error && contracts.length === 0 ? errorText(list.error, 'purchases.contracts.load_failed') : undefined}
          onRetry={list.reload}
          items={rows}
          columns={columns}
          rowHeader="number_text"
          quickFilters={[
            { id: 'unsigned', label: t('purchases.contracts.unsigned'), clause: 'is:unsigned' },
            { id: 'short', label: t('purchases.contracts.short'), clause: 'is:duration_warning' },
          ]}
          caption={t('purchases.contracts.caption')}
          searchProps={{ placeholder: t('purchases.contracts.search') }}
          noItemsMessage={t('purchases.contracts.empty')}
          primaryAction={(item) => ({ name: t('purchases.common.open'), icon: <IconEye size={16} />, onClick: () => setOpen(item), 'data-test-subj': `contract-open-${item.id}` })}
          rowProps={(item) => ({ 'data-test-subj': `contract-row-${item.id}` })}
        />
      </Box>
      {open && (
        <ContractFlyout key={open === 'new' ? 'new' : open.id} contract={open === 'new' ? null : current} user={user} onClose={() => setOpen(null)}
          onSaved={(saved) => {
            if (open !== 'new' && saved?.id) setOpen(saved)
            list.reload()
          }} />
      )}
    </Stack>
  )
}

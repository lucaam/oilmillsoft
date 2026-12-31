import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Group, Loader, Modal, NativeSelect, Paper, Radio, Skeleton, Stack, Switch, Text, TextInput, Title, Tooltip } from '@mantine/core'
import { IconCopy, IconInfoCircle, IconPencil, IconPlus, IconTag, IconTrash } from '@tabler/icons-react'
import { can } from '../capabilities'
import { loadArticles } from '../features/labels/labelsApi'
import { AUTO_UNITS, KINDS, MILLING_UNITS, UNITS, parsePrice, unitPriceText } from '../features/pricing/pricingFormat'
import { apiFetch, describeError } from '../lib/api'
import { apiDecimal, formatDate, formatNumber, millToday } from '../lib/format'
import { useOnlineOnly } from '../offline/OnlineOnly'
import { ConfirmModal, DataTable, DateField, DecimalInput, EmptyState, ErrorAlert, FormDrawer, Notice, Page, StatusBadge, notify } from '../ui'

// The services price list: dated lists of the milling (per kg or per quintal, member and
// non-member, with a minimum), the services, the by-products, plus the molenda parameters used at
// the oil delivery. Read by the STAFF, written by the ADMINS (can(user, 'price_list.write')). A
// list used by closed charges is frozen: duplicate it. Whether the prices include VAT is the
// administrative policy; every item has its VAT rate, empty for the list's default. Online only.
// A by-product item prices an article of the by-products, a finished product item an article of
// the packaged oil (the counter sells at it): per piece, never automatic, with their own VAT rate.

const BY_PRODUCT = 'by_product'
// an article of the packaged oil, sold at the counter at this price
const FINISHED_PRODUCT = 'finished_product'
const ITEM_KINDS = Object.freeze([...KINDS, BY_PRODUCT, FINISHED_PRODUCT])
// the kinds no charge of a partita prices: still changed on a list that closed charges use
const OUTSIDE_CHARGES = Object.freeze([BY_PRODUCT, FINISHED_PRODUCT])
const kindLabel = (kind, t) => (kind === BY_PRODUCT ? t('price_list.kind_by_product') : t(`price_list.kinds.${kind}`))


const EMPTY_ITEM = {
  kind: 'container',
  code: '',
  name: '',
  unit: 'piece',
  price_member: '',
  price_non_member: '',
  minimum_quantity: '',
  minimum_amount: '',
  auto_apply: false,
  is_active: true,
  position: 0,
  vat_rate: '',
  by_product: '',
  product_article: '',
}

// a VAT rate typed in the form ("4", "22,5"): the API string with 2 decimals, null for empty,
// undefined when invalid (0 to 100)
const vatRateValue = (value) => {
  const text = apiDecimal(value)
  if (!text) return null
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text)
  if (!match || Number(match[1]) > 100 || (Number(match[1]) === 100 && /[1-9]/.test(match[2] ?? ''))) return undefined
  // the rate as the API's string with 2 places, never through a float
  return `${Number(match[1])}.${(match[2] ?? '').padEnd(2, '0')}`
}

const vatRateText = (rate, defaultRate, t) => {
  if (rate !== null && rate !== undefined && rate !== '') return `${formatNumber(rate, { maximumFractionDigits: 2 })}\u00a0%`
  return defaultRate ? t('price_list.page.vat_default', { rate: formatNumber(defaultRate, { maximumFractionDigits: 2 }) }) : '—'
}

// form text of an API decimal ("13.5000" -> "13.5"), '' for null
const decimalText = (value) => {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text
}

function ListFormModal({ source, onClose, onSaved }) {
  const { t } = useTranslation()
  const [name, setName] = useState(source ? `${source.name}` : '')
  const [validFrom, setValidFrom] = useState(millToday())
  const [notes, setNotes] = useState(source?.notes || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const body = { name: name.trim(), valid_from: validFrom, notes }
      if (source) body.copy_from = source.id
      const data = await apiFetch('/price-lists/', { method: 'POST', body })
      notify.success(t('price_list.page.created'))
      onSaved(data)
    } catch (err) {
      setError(describeError(err, t('price_list.page.save_failed')))
    } finally {
      setBusy(false)
    }
  }

  const valid = Boolean(name.trim() && validFrom)
  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={source ? t('price_list.page.form_copy', { name: source.name }) : t('price_list.page.form_new')}
      attributes={{ content: { 'data-test-subj': 'price-list-form' } }}>
      <form onSubmit={(event) => { event.preventDefault(); if (!busy && valid) save() }} noValidate>
        <Stack gap="md">
          <ErrorAlert error={error} data-test-subj="price-list-form-error" />
          <TextInput label={t('price_list.page.name')} required value={name} maxLength={80} onChange={(event) => setName(event.currentTarget.value)}
            data-test-subj="price-list-form-name" />
          <DateField label={t('price_list.page.valid_from')} required value={validFrom} onChange={setValidFrom} data-test-subj="price-list-form-valid-from" />
          <TextInput label={t('price_list.page.notes')} value={notes} onChange={(event) => setNotes(event.currentTarget.value)} data-test-subj="price-list-form-notes" />
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="price-list-form-cancel">{t('price_list.page.cancel')}</Button>
            <Button variant="filled" type="submit" loading={busy} disabled={!valid} data-test-subj="price-list-form-save">{t('price_list.page.save')}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

function ItemFlyout({ priceList, item, onClose, onSaved }) {
  const kinds = priceList.in_use ? OUTSIDE_CHARGES : ITEM_KINDS
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const [form, setForm] = useState(() => (item ? {
    ...item,
    price_member: decimalText(item.price_member),
    price_non_member: decimalText(item.price_non_member),
    minimum_quantity: decimalText(item.minimum_quantity),
    minimum_amount: decimalText(item.minimum_amount),
    vat_rate: decimalText(item.vat_rate),
    by_product: item.by_product ? String(item.by_product) : '',
    product_article: item.product_article ? String(item.product_article) : '',
  } : { ...EMPTY_ITEM, ...(priceList.in_use ? { kind: BY_PRODUCT } : {}), position: (priceList.items?.length || 0) }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key, value) => setForm((previous) => ({ ...previous, [key]: value }))

  const milling = form.kind === 'milling'
  const byProduct = form.kind === BY_PRODUCT
  const finished = form.kind === FINISHED_PRODUCT
  // a by-product or a finished product: per piece, never automatic, with its own VAT rate
  const sold = byProduct || finished
  const units = milling ? MILLING_UNITS : sold ? ['piece'] : UNITS
  const autoAllowed = !milling && !sold && AUTO_UNITS.includes(form.unit)
  const [byProducts, setByProducts] = useState(null)
  const [byProductsError, setByProductsError] = useState('')
  useEffect(() => {
    if (!byProduct || byProducts) return undefined
    let cancelled = false
    apiFetch('/byproducts/')
      .then((rows) => { if (!cancelled) setByProducts(rows) })
      .catch((err) => { if (!cancelled) setByProductsError(describeError(err, t('price_list.by_product_load_failed'))) })
    return () => { cancelled = true }
  }, [byProduct, byProducts, t])
  const [articles, setArticles] = useState(null)
  const [articlesError, setArticlesError] = useState('')
  useEffect(() => {
    if (!finished || articles) return undefined
    const request = new AbortController()
    loadArticles({ signal: request.signal })
      .then(setArticles)
      .catch((err) => { if (err?.name !== 'AbortError') setArticlesError(describeError(err, t('price_list.article_load_failed'))) })
    return () => request.abort()
  }, [finished, articles, t])
  const priceAppend = t(`price_list.per_unit.${form.unit}`)
  const invalid = {
    price_member: parsePrice(form.price_member) === null,
    price_non_member: parsePrice(form.price_non_member) === null,
    minimum_quantity: form.minimum_quantity !== '' && parsePrice(form.minimum_quantity, 3) === null,
    minimum_amount: form.minimum_amount !== '' && parsePrice(form.minimum_amount, 2) === null,
    vat_rate: vatRateValue(form.vat_rate) === undefined || (sold && vatRateValue(form.vat_rate) === null),
    by_product: byProduct && !form.by_product,
    product_article: finished && !form.product_article,
  }
  const valid = form.code.trim() && form.name.trim() && !Object.values(invalid).some(Boolean)

  const changeKind = (kind) => setForm((previous) => ({
    ...previous,
    kind,
    unit: kind === BY_PRODUCT || kind === FINISHED_PRODUCT ? 'piece' : kind === 'milling' && !MILLING_UNITS.includes(previous.unit) ? 'quintal' : previous.unit,
    auto_apply: kind === 'milling' || kind === BY_PRODUCT || kind === FINISHED_PRODUCT ? false : previous.auto_apply,
  }))
  const changeUnit = (unit) => setForm((previous) => ({ ...previous, unit, auto_apply: AUTO_UNITS.includes(unit) ? previous.auto_apply : false }))

  const save = async () => {
    setBusy(true)
    setError('')
    const body = {
      kind: form.kind,
      code: form.code.trim(),
      name: form.name.trim(),
      unit: form.unit,
      price_member: parsePrice(form.price_member),
      price_non_member: parsePrice(form.price_non_member),
      minimum_quantity: milling && form.minimum_quantity !== '' ? parsePrice(form.minimum_quantity, 3) : null,
      minimum_amount: milling && form.minimum_amount !== '' ? parsePrice(form.minimum_amount, 2) : null,
      auto_apply: autoAllowed && Boolean(form.auto_apply),
      is_active: Boolean(form.is_active),
      position: Number(form.position) || 0,
      vat_rate: vatRateValue(form.vat_rate),
      by_product: byProduct ? Number(form.by_product) : null,
      // an item that is no longer a finished product leaves its article
      ...(finished ? { product_article: Number(form.product_article) } : item?.product_article ? { product_article: null } : {}),
    }
    try {
      const path = item ? `/price-lists/${priceList.id}/items/${item.id}/` : `/price-lists/${priceList.id}/items/`
      await apiFetch(path, { method: item ? 'PATCH' : 'POST', body })
      notify.success(t('price_list.page.item_saved'))
      onSaved()
    } catch (err) {
      // the rules of a by-product or a finished product item have their own texts
      const byProductError = err?.code ? t(`price_list.by_product_errors.${err.code}`, { defaultValue: '' }) : ''
      setError(byProductError || describeError(err, t('price_list.page.save_failed')))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await apiFetch(`/price-lists/${priceList.id}/items/${item.id}/`, { method: 'DELETE' })
      notify.success(t('price_list.page.item_deleted'))
      onSaved()
    } catch (err) {
      setError(describeError(err, t('price_list.page.delete_failed')))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="space-between">
      {item ? (
        <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => setConfirming(true)} disabled={busy} data-test-subj="price-item-delete">
          {t('price_list.page.item_delete')}
        </Button>
      ) : (
        <Button variant="default" onClick={onClose} data-test-subj="price-item-cancel">{t('price_list.page.cancel')}</Button>
      )}
      <Button variant="filled" type="submit" form="price-item-form" loading={busy} disabled={!valid} data-test-subj="price-item-save">{t('price_list.page.save')}</Button>
    </Group>
  )
  const priceField = (field, label) => (
    <DecimalInput label={label} unit={priceAppend} value={form[field]} error={form[field] !== '' && invalid[field]}
      onChange={(value) => set(field, value)} data-test-subj={field === 'price_member' ? 'price-item-price-member' : 'price-item-price-non-member'} />
  )

  return (
    <>
      <FormDrawer title={item ? t('price_list.page.item_edit_title', { code: item.code }) : t('price_list.page.item_new_title')} size="sm" onClose={onClose}
        footer={footer} data-test-subj="price-item-flyout">
        <form id="price-item-form" onSubmit={(event) => { event.preventDefault(); if (valid && !busy) save() }} noValidate>
          <Stack gap="sm">
            <ErrorAlert error={error} data-test-subj="price-item-error" />
            <NativeSelect label={t('price_list.page.field_kind')} data={kinds.map((kind) => ({ value: kind, label: kindLabel(kind, t) }))} value={form.kind}
              onChange={(event) => changeKind(event.currentTarget.value)} data-test-subj="price-item-kind" />
            {byProduct && (
              <NativeSelect label={t('price_list.field_by_product')} description={t('price_list.by_product_help')} error={byProductsError || null}
                value={form.by_product} onChange={(event) => set('by_product', event.currentTarget.value)}
                rightSection={byProducts === null && !byProductsError ? <Loader size="xs" /> : undefined} data-test-subj="price-item-byproduct">
                <option value="" disabled hidden>—</option>
                {(byProducts ?? []).map((product) => <option key={product.id} value={String(product.id)}>{`${product.code} · ${product.name}`}</option>)}
              </NativeSelect>
            )}
            {finished && (
              <NativeSelect label={t('price_list.field_article')} description={t('price_list.article_help')} error={articlesError || null}
                value={form.product_article} onChange={(event) => set('product_article', event.currentTarget.value)}
                rightSection={articles === null && !articlesError ? <Loader size="xs" /> : undefined} data-test-subj="price-item-article">
                <option value="" disabled hidden>—</option>
                {(articles ?? []).filter((article) => article.is_active !== false || String(article.id) === form.product_article)
                  .map((article) => <option key={article.id} value={String(article.id)}>{`${article.code} · ${article.name}`}</option>)}
              </NativeSelect>
            )}
            <TextInput label={t('price_list.page.field_code')} value={form.code} maxLength={32} onChange={(event) => set('code', event.currentTarget.value)}
              data-test-subj="price-item-code" />
            <TextInput label={t('price_list.page.field_name')} value={form.name} maxLength={120} onChange={(event) => set('name', event.currentTarget.value)}
              data-test-subj="price-item-name" />
            <NativeSelect label={t('price_list.page.field_unit')} data={units.map((unit) => ({ value: unit, label: t(`price_list.unit_names.${unit}`) }))} value={form.unit}
              onChange={(event) => changeUnit(event.currentTarget.value)} data-test-subj="price-item-unit" />
            {priceField('price_member', t('price_list.page.field_price_member'))}
            {priceField('price_non_member', t('price_list.page.field_price_non_member'))}
            <DecimalInput
              label={t('price_list.page.field_vat_rate')}
              description={byProduct ? t('price_list.by_product_vat_required') : finished ? t('price_list.article_vat_required') : priceList.default_vat_rate
                ? t('price_list.page.field_vat_rate_help', { rate: formatNumber(priceList.default_vat_rate, { maximumFractionDigits: 2 }) })
                : t('price_list.page.field_vat_rate_no_default')}
              unit="%"
              value={form.vat_rate ?? ''}
              error={form.vat_rate !== '' && invalid.vat_rate}
              placeholder={!sold && priceList.default_vat_rate ? formatNumber(priceList.default_vat_rate, { maximumFractionDigits: 2 }) : ''}
              onChange={(value) => set('vat_rate', value)}
              data-test-subj="price-item-vat-rate"
            />
            {milling && (
              <>
                <DecimalInput label={t('price_list.page.field_min_qty')} description={t('price_list.page.field_min_qty_help')} unit={t(`price_list.units.${form.unit}`)}
                  value={form.minimum_quantity} error={invalid.minimum_quantity} onChange={(value) => set('minimum_quantity', value)} data-test-subj="price-item-min-qty" />
                <DecimalInput label={t('price_list.page.field_min_amount')} description={t('price_list.page.field_min_amount_help')} unit="€"
                  value={form.minimum_amount} error={invalid.minimum_amount} onChange={(value) => set('minimum_amount', value)} data-test-subj="price-item-min-amount" />
              </>
            )}
            {autoAllowed && (
              <Switch label={t('price_list.page.field_auto')} description={t('price_list.page.field_auto_help')} checked={Boolean(form.auto_apply)}
                onChange={(event) => set('auto_apply', event.currentTarget.checked)} data-test-subj="price-item-auto" />
            )}
            <Switch label={t('price_list.page.field_active')} checked={Boolean(form.is_active)} onChange={(event) => set('is_active', event.currentTarget.checked)}
              data-test-subj="price-item-active" />
            <TextInput type="number" min={0} step={1} label={t('price_list.page.field_position')} value={form.position}
              onChange={(event) => set('position', event.currentTarget.value)} data-test-subj="price-item-position" />
          </Stack>
        </form>
      </FormDrawer>
      {confirming && (
        <ConfirmModal title={t('price_list.page.item_delete')} confirmLabel={t('price_list.page.item_delete')} danger onClose={() => setConfirming(false)}
          onConfirm={() => { setConfirming(false); remove() }}>
          {t('price_list.page.item_delete_confirm', { code: item.code })}
        </ConfirmModal>
      )}
    </>
  )
}

function MolendaPanel({ priceList, writable, onSaved }) {
  const { t } = useTranslation()
  const [mode, setMode] = useState(priceList.molenda_mode || '')
  const [percent, setPercent] = useState(decimalText(priceList.molenda_percent))
  const [oilValue, setOilValue] = useState(decimalText(priceList.oil_value_per_kg))
  // kg of oil per quintal (100 kg) of olives, at most 60 (the server's bound)
  const [perQuintal, setPerQuintal] = useState(decimalText(priceList.molenda_kg_per_quintal))
  const [busy, setBusy] = useState(false)
  const percentInvalid = percent !== '' && (parsePrice(percent, 2) === null || Number(percent) > 100)
  const valueInvalid = oilValue !== '' && parsePrice(oilValue, 2) === null
  const quintalInvalid = perQuintal !== '' && (parsePrice(perQuintal, 2) === null || Number(perQuintal) > 60)

  const save = async () => {
    setBusy(true)
    try {
      await apiFetch(`/price-lists/${priceList.id}/`, {
        method: 'PATCH',
        body: {
          molenda_mode: mode,
          molenda_percent: percent === '' ? null : parsePrice(percent, 2),
          oil_value_per_kg: oilValue === '' ? null : parsePrice(oilValue, 2),
          molenda_kg_per_quintal: perQuintal === '' ? null : parsePrice(perQuintal, 2),
        },
      })
      notify.success(t('price_list.page.saved'))
      onSaved()
    } catch (err) {
      notify.error(err, t('price_list.page.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  const modes = [['none', 'molenda_none'], ['percent', 'molenda_percent'], ['value', 'molenda_value'], ['quintal', 'molenda_quintal']]
  return (
    <Paper withBorder p="md" data-test-subj="price-molenda-panel">
      <Stack gap="sm">
        <div>
          <Title order={3} size="h5">{t('price_list.page.molenda_title')}</Title>
          <Text size="sm" c="dimmed">{t('price_list.page.molenda_help')}</Text>
        </div>
        <Radio.Group value={mode || 'none'} onChange={(value) => setMode(value === 'none' ? '' : value)} data-test-subj="price-molenda-mode">
          <Stack gap={6}>
            {modes.map(([value, key]) => (
              <Radio key={value} value={value} label={t(`price_list.page.${key}`)} disabled={!writable} wrapperProps={{ 'data-test-subj': `price-molenda-mode-${value}` }} />
            ))}
          </Stack>
        </Radio.Group>
        <Group gap="md" align="flex-start" wrap="wrap">
          <DecimalInput w={160} label={t('price_list.page.molenda_percent_field')} unit="%" value={percent} readOnly={!writable} error={percentInvalid}
            onChange={setPercent} data-test-subj="price-molenda-percent" />
          <DecimalInput w={180} label={t('price_list.page.molenda_oil_value_field')} unit="€/kg" value={oilValue} readOnly={!writable} error={valueInvalid}
            onChange={setOilValue} data-test-subj="price-molenda-oil-value" />
          <DecimalInput w={200} label={t('price_list.page.molenda_quintal_field')} unit={t('price_list.page.kg_per_quintal')} value={perQuintal} readOnly={!writable}
            error={quintalInvalid} onChange={setPerQuintal} data-test-subj="price-molenda-quintal" />
        </Group>
        {writable && (
          <Group>
            <Button variant="default" onClick={save} loading={busy} disabled={percentInvalid || valueInvalid || quintalInvalid} data-test-subj="price-molenda-save">
              {t('price_list.page.molenda_save')}
            </Button>
          </Group>
        )}
      </Stack>
    </Paper>
  )
}

export default function PriceListPage({ user }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [lists, setLists] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [listForm, setListForm] = useState(null) // { source } | null
  const [itemForm, setItemForm] = useState(null) // { item } | null
  const [deleting, setDeleting] = useState(false)
  const canWrite = can(user, 'price_list.write') && !offline.disabled

  const loadLists = useCallback(async (preferId) => {
    try {
      const data = await apiFetch('/price-lists/')
      setLists(data)
      setError('')
      setSelectedId((current) => {
        const wanted = preferId ?? current
        if (wanted && data.some((entry) => entry.id === wanted)) return wanted
        return (data.find((entry) => entry.is_current) || data[0])?.id ?? null
      })
    } catch (err) {
      setError(describeError(err, t('price_list.page.load_failed')))
    }
  }, [t])

  const wantedDetail = useRef(null)
  const loadDetail = useCallback(async (id) => {
    wantedDetail.current = id
    if (!id) { setDetail(null); return }
    try {
      const data = await apiFetch(`/price-lists/${id}/`)
      if (wantedDetail.current === id) setDetail(data) // a later selection wins over a slow answer
    } catch (err) {
      if (wantedDetail.current === id) setError(describeError(err, t('price_list.page.load_failed')))
    }
  }, [t])

  useEffect(() => { loadLists() }, [loadLists])
  useEffect(() => { loadDetail(selectedId) }, [loadDetail, selectedId])

  const refresh = () => { loadLists(selectedId); loadDetail(selectedId) }

  const deleteList = async () => {
    try {
      await apiFetch(`/price-lists/${detail.id}/`, { method: 'DELETE' })
      notify.success(t('price_list.page.deleted'))
      setSelectedId(null)
      loadLists(null)
    } catch (err) {
      notify.error(err, t('price_list.page.delete_failed'))
    }
  }

  // a list that closed charges use keeps its milling and services: by-products and finished products still change
  const editable = canWrite && detail
  const itemEditable = (item) => !detail.in_use || OUTSIDE_CHARGES.includes(item.kind)
  const minimumText = (item) => {
    const parts = []
    if (item.minimum_quantity) parts.push(`${formatNumber(item.minimum_quantity, { maximumFractionDigits: 3 })} ${t(`price_list.units.${item.unit}`)}`)
    if (item.minimum_amount) parts.push(`${formatNumber(item.minimum_amount, { minimumFractionDigits: 2 })} €`)
    return parts.join(' · ') || '—'
  }
  const columns = [
    { field: 'code', name: t('price_list.page.col_code') },
    { field: 'name', name: t('price_list.page.col_name'), render: (name, item) => (
      <Group gap={6} wrap="wrap">
        <span>{name}</span>
        {item.auto_apply && <StatusBadge size="sm" variant="outline">{t('price_list.page.col_auto')}</StatusBadge>}
        {!item.is_active && <StatusBadge size="sm">{t('price_list.page.inactive')}</StatusBadge>}
      </Group>
    ) },
    { field: 'kind', name: t('price_list.page.col_kind'), render: (kind) => kindLabel(kind, t) },
    { field: 'price_member', name: t('price_list.page.col_member'), align: 'right', render: (value, item) => unitPriceText(value, item.unit, t) },
    { field: 'price_non_member', name: t('price_list.page.col_non_member'), align: 'right', render: (value, item) => unitPriceText(value, item.unit, t) },
    {
      field: 'vat_rate',
      name: t('price_list.page.col_vat'),
      align: 'right',
      render: (value) => <span data-test-subj="price-item-vat">{vatRateText(value, detail?.default_vat_rate, t)}</span>,
    },
    { id: 'minimum', name: t('price_list.page.col_minimum'), render: (item) => (item.kind === 'milling' ? minimumText(item) : '—') },
  ]
  const rowActions = editable ? [{
    name: t('price_list.page.item_edit'),
    icon: IconPencil,
    isPrimary: true,
    available: itemEditable,
    onClick: (item) => setItemForm({ item }),
    'data-test-subj': 'price-item-edit',
  }] : undefined

  const actions = canWrite ? (
    <>
      {detail && (
        <Button variant="default" leftSection={<IconCopy size={16} />} onClick={() => setListForm({ source: detail })} data-test-subj="price-list-copy">
          {t('price_list.page.copy')}
        </Button>
      )}
      <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setListForm({ source: null })} data-test-subj="price-list-new">{t('price_list.page.new')}</Button>
    </>
  ) : null

  return (
    <Page title={t('nav.price_list')} description={t('price_list.page.description')} help="price_list" actions={actions}>
      <Group gap={6} wrap="nowrap" data-test-subj="price-vat-callout" data-prices-include-vat={detail ? String(detail.prices_include_vat !== false) : undefined}>
        <Text size="sm" fw={600}>
          {detail?.prices_include_vat === false ? t('price_list.page.vat_excluded') : t('price_list.page.vat_included')}
          {detail?.default_vat_rate ? ` · ${t('price_list.page.vat_default_text', { rate: formatNumber(detail.default_vat_rate, { maximumFractionDigits: 2 }) })}` : ''}
        </Text>
        <Tooltip label={`${detail?.prices_include_vat === false ? t('price_list.page.vat_excluded_text') : t('price_list.page.vat_included_text')} ${t('price_list.page.vat_mode_help')}`}>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('price_list.page.vat_mode_help')} data-test-subj="price-vat-mode-help">
            <IconInfoCircle size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {!can(user, 'price_list.write') && <Text size="sm" c="dimmed" data-test-subj="price-list-read-only">{t('price_list.page.read_only')}</Text>}
      {offline.reason && <Text size="xs" c="dimmed">{offline.reason}</Text>}
      <ErrorAlert error={error} data-test-subj="price-list-error" />
      {lists === null && !error && <Stack gap="xs">{[0, 1, 2, 3, 4].map((row) => <Skeleton key={row} height={14} />)}</Stack>}
      {lists !== null && lists.length === 0 && (
        <EmptyState icon={<IconTag size={40} stroke={1.5} />} title={t('price_list.page.none_title')} description={t('price_list.page.none_text')} data-test-subj="price-list-empty" />
      )}
      {lists !== null && lists.length > 0 && (
        <>
          <Group gap="md" align="flex-end" wrap="wrap">
            <NativeSelect miw={320} label={t('price_list.page.select')} value={selectedId ? String(selectedId) : ''}
              onChange={(event) => setSelectedId(Number(event.currentTarget.value))} data-test-subj="price-list-select">
              {lists.map((entry) => (
                <option key={entry.id} value={String(entry.id)} data-test-subj={`price-list-option-${entry.id}`}>
                  {`${t('price_list.page.option', { name: entry.name, date: formatDate(entry.valid_from, { dateStyle: 'medium' }) })}${entry.is_current ? ` · ${t('price_list.page.current')}` : ''}`}
                </option>
              ))}
            </NativeSelect>
            {detail?.is_current && <StatusBadge tone="success" mb={8} data-test-subj="price-list-current">{t('price_list.page.current')}</StatusBadge>}
            {canWrite && detail && !detail.in_use && (
              <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={() => setDeleting(true)} data-test-subj="price-list-delete">
                {t('price_list.page.delete')}
              </Button>
            )}
          </Group>
          {detail?.in_use && (
            <Notice tone="warning" title={t('price_list.page.in_use_title')} data-test-subj="price-in-use-callout">
              {t('price_list.page.in_use_text')}
            </Notice>
          )}
          {detail && (
            <>
              <Group justify="space-between" align="center">
                <Title order={2} size="h4">{t('price_list.page.items')}</Title>
                {editable && (
                  <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setItemForm({ item: null })} data-test-subj="price-item-new">
                    {t('price_list.page.item_new')}
                  </Button>
                )}
              </Group>
              <Box data-test-subj="price-items">
                <DataTable
                  items={detail.items || []}
                  columns={columns}
                  actions={rowActions}
                  searchable={false}
                  caption={t('price_list.page.items')}
                  rowProps={(item) => ({ 'data-test-subj': `price-item-row-${item.code}` })}
                  noItemsMessage={t('price_list.page.no_items')}
                />
              </Box>
              <MolendaPanel key={`${detail.id}:${detail.molenda_mode}:${detail.molenda_percent}:${detail.oil_value_per_kg}:${detail.molenda_kg_per_quintal}`}
                priceList={detail} writable={canWrite} onSaved={refresh} />
            </>
          )}
        </>
      )}
      {listForm && (
        <ListFormModal
          source={listForm.source}
          onClose={() => setListForm(null)}
          onSaved={(data) => { setListForm(null); setSelectedId(data.id); loadLists(data.id) }}
        />
      )}
      {itemForm && detail && (
        <ItemFlyout
          priceList={detail}
          item={itemForm.item}
          onClose={() => setItemForm(null)}
          onSaved={() => { setItemForm(null); refresh() }}
        />
      )}
      {deleting && (
        <ConfirmModal title={t('price_list.page.delete')} confirmLabel={t('price_list.page.delete')} danger onClose={() => setDeleting(false)}
          onConfirm={() => { setDeleting(false); deleteList() }}>
          {t('price_list.page.delete_confirm', { name: detail?.name })}
        </ConfirmModal>
      )}
    </Page>
  )
}

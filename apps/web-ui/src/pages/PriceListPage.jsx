import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPageTemplate,
  EuiPanel,
  EuiRadioGroup,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSuperSelect,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../capabilities'
import { AUTO_UNITS, KINDS, MILLING_UNITS, UNITS, parsePrice, unitPriceText } from '../features/pricing/pricingFormat'
import useDialog from '../hooks/useDialog'
import { apiFetch, describeError } from '../lib/api'
import { formatDateTime, formatNumber, millToday } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useOnlineOnly } from '../offline/OnlineOnly'

// The services price list (docs/specs/fase-2-funzioni-competitor.md F3): dated lists of the
// milling (per kg or per quintal, member and non-member, with a minimum) and the services,
// plus the molenda parameters used at the oil delivery (F6). Read by the STAFF; written by the
// ADMINS (can(user, 'price_list.write')). A list used by closed charges is frozen: duplicate
// it. Whether the prices include VAT is the administrative policy `price_list_vat_mode`
// (review C2, amministrazione-revisione-ondata-e.md); every item has its VAT rate, empty for
// the default rate (`default_vat_rate` of the list). Online only.
// Wave F (ADM-6, amministrazione-sian-pacchetti.md §10.5): the kind "Sottoprodotto" (`by_product`)
// prices an article of the by-products (`price-item-byproduct`, GET /byproducts/), per piece, never
// automatic, with its own VAT rate: the default rate is the oil's (400 vat_rate_required).

const BY_PRODUCT = 'by_product'
const ITEM_KINDS = Object.freeze([...KINDS, BY_PRODUCT])
const kindLabel = (kind, t) => (kind === BY_PRODUCT ? t('price_list.kind_by_product') : t(`price_list.kinds.${kind}`))

const formatDay = (value) => formatDateTime(`${value}T12:00:00`, { dateStyle: 'medium' })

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
}

// a VAT rate typed in the form ("4", "22,5"): the API string with 2 decimals, null for empty,
// undefined when invalid (0 to 100)
const vatRateValue = (value) => {
  const text = String(value ?? '').trim().replace(',', '.')
  if (!text) return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text) || Number(text) > 100) return undefined
  return Number(text).toFixed(2)
}

const vatRateText = (rate, defaultRate, t) => {
  if (rate !== null && rate !== undefined && rate !== '') return `${formatNumber(rate, { maximumFractionDigits: 2 })} %`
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
  const { addToast } = useNotificationContext()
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
      addToast({ title: t('price_list.page.created'), color: 'success' })
      onSaved(data)
    } catch (err) {
      setError(describeError(err, t('price_list.page.save_failed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} data-test-subj="price-list-form">
      <EuiModalHeader>
        <EuiModalHeaderTitle>{source ? t('price_list.page.form_copy', { name: source.name }) : t('price_list.page.form_new')}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiForm component="form" id="price-list-form" onSubmit={(event) => { event.preventDefault(); if (!busy && name.trim() && validFrom) save() }}>
          {error && <><EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="price-list-form-error" /><EuiSpacer size="s" /></>}
          <EuiFormRow label={t('price_list.page.name')}>
            <EuiFieldText value={name} maxLength={80} onChange={(event) => setName(event.target.value)} data-test-subj="price-list-form-name" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.valid_from')}>
            <EuiFieldText type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} data-test-subj="price-list-form-valid-from" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.notes')}>
            <EuiFieldText value={notes} onChange={(event) => setNotes(event.target.value)} data-test-subj="price-list-form-notes" />
          </EuiFormRow>
        </EuiForm>
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="price-list-form-cancel">{t('price_list.page.cancel')}</EuiButtonEmpty>
        <EuiButton fill type="submit" form="price-list-form" isLoading={busy} isDisabled={!name.trim() || !validFrom}
          data-test-subj="price-list-form-save">
          {t('price_list.page.save')}
        </EuiButton>
      </EuiModalFooter>
    </EuiModal>
  )
}

function ItemFlyout({ priceList, item, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const [form, setForm] = useState(() => (item ? {
    ...item,
    price_member: decimalText(item.price_member),
    price_non_member: decimalText(item.price_non_member),
    minimum_quantity: decimalText(item.minimum_quantity),
    minimum_amount: decimalText(item.minimum_amount),
    vat_rate: decimalText(item.vat_rate),
    by_product: item.by_product ? String(item.by_product) : '',
  } : { ...EMPTY_ITEM, position: (priceList.items?.length || 0) }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key, value) => setForm((previous) => ({ ...previous, [key]: value }))

  const milling = form.kind === 'milling'
  const byProduct = form.kind === BY_PRODUCT
  const units = milling ? MILLING_UNITS : byProduct ? ['piece'] : UNITS
  const autoAllowed = !milling && !byProduct && AUTO_UNITS.includes(form.unit)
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
  const priceAppend = t(`price_list.per_unit.${form.unit}`)
  const invalid = {
    price_member: parsePrice(form.price_member) === null,
    price_non_member: parsePrice(form.price_non_member) === null,
    minimum_quantity: form.minimum_quantity !== '' && parsePrice(form.minimum_quantity, 3) === null,
    minimum_amount: form.minimum_amount !== '' && parsePrice(form.minimum_amount, 2) === null,
    vat_rate: vatRateValue(form.vat_rate) === undefined || (byProduct && vatRateValue(form.vat_rate) === null),
    by_product: byProduct && !form.by_product,
  }
  const valid = form.code.trim() && form.name.trim() && !Object.values(invalid).some(Boolean)

  const changeKind = (kind) => setForm((previous) => ({
    ...previous,
    kind,
    unit: kind === BY_PRODUCT ? 'piece' : kind === 'milling' && !MILLING_UNITS.includes(previous.unit) ? 'quintal' : previous.unit,
    auto_apply: kind === 'milling' || kind === BY_PRODUCT ? false : previous.auto_apply,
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
    }
    try {
      const path = item ? `/price-lists/${priceList.id}/items/${item.id}/` : `/price-lists/${priceList.id}/items/`
      await apiFetch(path, { method: item ? 'PATCH' : 'POST', body })
      addToast({ title: t('price_list.page.item_saved'), color: 'success' })
      onSaved()
    } catch (err) {
      // the by-product rules of an item (ADM-6) have their own texts; any other refusal as before
      const byProductError = err?.code ? t(`price_list.by_product_errors.${err.code}`, { defaultValue: '' }) : ''
      setError(byProductError || describeError(err, t('price_list.page.save_failed')))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!(await confirm(t('price_list.page.item_delete_confirm', { code: item.code }), { title: t('price_list.page.item_delete'), danger: true }))) return
    setBusy(true)
    try {
      await apiFetch(`/price-lists/${priceList.id}/items/${item.id}/`, { method: 'DELETE' })
      addToast({ title: t('price_list.page.item_deleted'), color: 'success' })
      onSaved()
    } catch (err) {
      setError(describeError(err, t('price_list.page.delete_failed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="price-item-title" data-test-subj="price-item-flyout">
      {dialog}
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="price-item-title">{item ? t('price_list.page.item_edit_title', { code: item.code }) : t('price_list.page.item_new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="price-item-form" onSubmit={(event) => { event.preventDefault(); if (valid && !busy) save() }}>
          {error && <><EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="price-item-error" /><EuiSpacer size="s" /></>}
          <EuiFormRow label={t('price_list.page.field_kind')}>
            <EuiSelect options={ITEM_KINDS.map((kind) => ({ value: kind, text: kindLabel(kind, t) }))} value={form.kind}
              onChange={(event) => changeKind(event.target.value)} data-test-subj="price-item-kind" />
          </EuiFormRow>
          {byProduct && (
            <EuiFormRow label={t('price_list.field_by_product')} helpText={t('price_list.by_product_help')}
              isInvalid={Boolean(byProductsError)} error={byProductsError || undefined}>
              <EuiSelect hasNoInitialSelection isLoading={byProducts === null && !byProductsError}
                options={(byProducts ?? []).map((product) => ({ value: String(product.id), text: `${product.code} · ${product.name}` }))}
                value={form.by_product} onChange={(event) => set('by_product', event.target.value)} data-test-subj="price-item-byproduct" />
            </EuiFormRow>
          )}
          <EuiFormRow label={t('price_list.page.field_code')}>
            <EuiFieldText value={form.code} maxLength={32} onChange={(event) => set('code', event.target.value)} data-test-subj="price-item-code" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.field_name')}>
            <EuiFieldText value={form.name} maxLength={120} onChange={(event) => set('name', event.target.value)} data-test-subj="price-item-name" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.field_unit')}>
            <EuiSelect options={units.map((unit) => ({ value: unit, text: t(`price_list.unit_names.${unit}`) }))} value={form.unit}
              onChange={(event) => changeUnit(event.target.value)} data-test-subj="price-item-unit" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.field_price_member')} isInvalid={form.price_member !== '' && invalid.price_member}>
            <EuiFieldNumber min={0} step={0.0001} value={form.price_member} append={priceAppend}
              isInvalid={form.price_member !== '' && invalid.price_member}
              onChange={(event) => set('price_member', event.target.value)} data-test-subj="price-item-price-member" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.field_price_non_member')} isInvalid={form.price_non_member !== '' && invalid.price_non_member}>
            <EuiFieldNumber min={0} step={0.0001} value={form.price_non_member} append={priceAppend}
              isInvalid={form.price_non_member !== '' && invalid.price_non_member}
              onChange={(event) => set('price_non_member', event.target.value)} data-test-subj="price-item-price-non-member" />
          </EuiFormRow>
          <EuiFormRow
            label={t('price_list.page.field_vat_rate')}
            helpText={byProduct ? t('price_list.by_product_vat_required') : priceList.default_vat_rate
              ? t('price_list.page.field_vat_rate_help', { rate: formatNumber(priceList.default_vat_rate, { maximumFractionDigits: 2 }) })
              : t('price_list.page.field_vat_rate_no_default')}
            isInvalid={form.vat_rate !== '' && invalid.vat_rate}
          >
            <EuiFieldText value={form.vat_rate ?? ''} inputMode="decimal" append="%" isInvalid={form.vat_rate !== '' && invalid.vat_rate}
              placeholder={!byProduct && priceList.default_vat_rate ? formatNumber(priceList.default_vat_rate, { maximumFractionDigits: 2 }) : ''}
              onChange={(event) => set('vat_rate', event.target.value)} data-test-subj="price-item-vat-rate" />
          </EuiFormRow>
          {milling && (
            <>
              <EuiFormRow label={t('price_list.page.field_min_qty')} helpText={t('price_list.page.field_min_qty_help')} isInvalid={invalid.minimum_quantity}>
                <EuiFieldNumber min={0} step={0.001} value={form.minimum_quantity} append={t(`price_list.units.${form.unit}`)}
                  isInvalid={invalid.minimum_quantity} onChange={(event) => set('minimum_quantity', event.target.value)}
                  data-test-subj="price-item-min-qty" />
              </EuiFormRow>
              <EuiFormRow label={t('price_list.page.field_min_amount')} helpText={t('price_list.page.field_min_amount_help')} isInvalid={invalid.minimum_amount}>
                <EuiFieldNumber min={0} step={0.01} value={form.minimum_amount} append="€"
                  isInvalid={invalid.minimum_amount} onChange={(event) => set('minimum_amount', event.target.value)}
                  data-test-subj="price-item-min-amount" />
              </EuiFormRow>
            </>
          )}
          {autoAllowed && (
            <EuiFormRow helpText={t('price_list.page.field_auto_help')}>
              <EuiSwitch label={t('price_list.page.field_auto')} checked={Boolean(form.auto_apply)}
                onChange={(event) => set('auto_apply', event.target.checked)} data-test-subj="price-item-auto" />
            </EuiFormRow>
          )}
          <EuiFormRow>
            <EuiSwitch label={t('price_list.page.field_active')} checked={Boolean(form.is_active)}
              onChange={(event) => set('is_active', event.target.checked)} data-test-subj="price-item-active" />
          </EuiFormRow>
          <EuiFormRow label={t('price_list.page.field_position')}>
            <EuiFieldNumber min={0} step={1} value={form.position} onChange={(event) => set('position', event.target.value)} data-test-subj="price-item-position" />
          </EuiFormRow>
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            {item ? (
              <EuiButtonEmpty color="danger" iconType="trash" onClick={remove} isDisabled={busy} data-test-subj="price-item-delete">
                {t('price_list.page.item_delete')}
              </EuiButtonEmpty>
            ) : (
              <EuiButtonEmpty onClick={onClose} data-test-subj="price-item-cancel">{t('price_list.page.cancel')}</EuiButtonEmpty>
            )}
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton fill type="submit" form="price-item-form" isLoading={busy} isDisabled={!valid} data-test-subj="price-item-save">
              {t('price_list.page.save')}
            </EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

function MolendaPanel({ priceList, writable, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [mode, setMode] = useState(priceList.molenda_mode || '')
  const [percent, setPercent] = useState(decimalText(priceList.molenda_percent))
  const [oilValue, setOilValue] = useState(decimalText(priceList.oil_value_per_kg))
  // domain review B7: kg of oil per quintal (100 kg) of olives, at most 60 (the server's bound)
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
      addToast({ title: t('price_list.page.saved'), color: 'success' })
      onSaved()
    } catch (err) {
      addToast({ title: describeError(err, t('price_list.page.save_failed')), color: 'danger' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiPanel hasBorder data-test-subj="price-molenda-panel">
      <EuiTitle size="xs"><h3>{t('price_list.page.molenda_title')}</h3></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('price_list.page.molenda_help')}</p></EuiText>
      <EuiSpacer size="s" />
      <EuiRadioGroup
        idSelected={`price-molenda-${mode || 'none'}`}
        onChange={(id) => setMode(id.replace('price-molenda-', '').replace('none', ''))}
        disabled={!writable}
        options={[
          { id: 'price-molenda-none', label: t('price_list.page.molenda_none'), 'data-test-subj': 'price-molenda-mode-none' },
          { id: 'price-molenda-percent', label: t('price_list.page.molenda_percent'), 'data-test-subj': 'price-molenda-mode-percent' },
          { id: 'price-molenda-value', label: t('price_list.page.molenda_value'), 'data-test-subj': 'price-molenda-mode-value' },
          { id: 'price-molenda-quintal', label: t('price_list.page.molenda_quintal'), 'data-test-subj': 'price-molenda-mode-quintal' },
        ]}
        data-test-subj="price-molenda-mode"
      />
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="m" wrap>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('price_list.page.molenda_percent_field')} isInvalid={percentInvalid}>
            <EuiFieldNumber min={0} max={100} step={0.01} value={percent} append="%" readOnly={!writable} isInvalid={percentInvalid}
              onChange={(event) => setPercent(event.target.value)} data-test-subj="price-molenda-percent" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('price_list.page.molenda_oil_value_field')} isInvalid={valueInvalid}>
            <EuiFieldNumber min={0} step={0.01} value={oilValue} append="€/kg" readOnly={!writable} isInvalid={valueInvalid}
              onChange={(event) => setOilValue(event.target.value)} data-test-subj="price-molenda-oil-value" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('price_list.page.molenda_quintal_field')} isInvalid={quintalInvalid}>
            <EuiFieldNumber min={0} max={60} step={0.01} value={perQuintal} append={t('price_list.page.kg_per_quintal')} readOnly={!writable}
              isInvalid={quintalInvalid} onChange={(event) => setPerQuintal(event.target.value)} data-test-subj="price-molenda-quintal" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      {writable && (
        <EuiButton size="s" onClick={save} isLoading={busy} isDisabled={percentInvalid || valueInvalid || quintalInvalid}
          data-test-subj="price-molenda-save">
          {t('price_list.page.molenda_save')}
        </EuiButton>
      )}
    </EuiPanel>
  )
}

export default function PriceListPage({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const offline = useOnlineOnly()
  const [lists, setLists] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [listForm, setListForm] = useState(null) // { source } | null
  const [itemForm, setItemForm] = useState(null) // { item } | null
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
    if (!(await confirm(t('price_list.page.delete_confirm', { name: detail.name }), { title: t('price_list.page.delete'), danger: true }))) return
    try {
      await apiFetch(`/price-lists/${detail.id}/`, { method: 'DELETE' })
      addToast({ title: t('price_list.page.deleted'), color: 'success' })
      setSelectedId(null)
      loadLists(null)
    } catch (err) {
      addToast({ title: describeError(err, t('price_list.page.delete_failed')), color: 'danger' })
    }
  }

  const editable = canWrite && detail && !detail.in_use
  const minimumText = (item) => {
    const parts = []
    if (item.minimum_quantity) parts.push(`${formatNumber(item.minimum_quantity, { maximumFractionDigits: 3 })} ${t(`price_list.units.${item.unit}`)}`)
    if (item.minimum_amount) parts.push(`${formatNumber(item.minimum_amount, { minimumFractionDigits: 2 })} €`)
    return parts.join(' · ') || '—'
  }
  const columns = [
    { field: 'code', name: t('price_list.page.col_code') },
    { field: 'name', name: t('price_list.page.col_name') },
    { field: 'kind', name: t('price_list.page.col_kind'), render: (kind) => kindLabel(kind, t) },
    { field: 'unit', name: t('price_list.page.col_unit'), render: (unit) => t(`price_list.unit_names.${unit}`) },
    { field: 'price_member', name: t('price_list.page.col_member'), align: 'right', render: (value, item) => unitPriceText(value, item.unit, t) },
    { field: 'price_non_member', name: t('price_list.page.col_non_member'), align: 'right', render: (value, item) => unitPriceText(value, item.unit, t) },
    { name: t('price_list.page.col_minimum'), render: (item) => (item.kind === 'milling' ? minimumText(item) : '—') },
    {
      field: 'vat_rate',
      name: t('price_list.page.col_vat'),
      align: 'right',
      render: (value) => <span data-test-subj="price-item-vat">{vatRateText(value, detail?.default_vat_rate, t)}</span>,
    },
    { field: 'auto_apply', name: t('price_list.page.col_auto'), render: (value) => (value ? <EuiBadge color="hollow">{t('price_list.page.yes')}</EuiBadge> : '—') },
    { field: 'is_active', name: t('price_list.page.col_active'), render: (value) => (value ? t('price_list.page.yes') : <EuiBadge color="default">{t('price_list.page.no')}</EuiBadge>) },
    ...(editable ? [{
      name: t('price_list.page.col_actions'),
      actions: [{
        name: t('price_list.page.item_edit'),
        description: t('price_list.page.item_edit'),
        icon: 'pencil',
        type: 'icon',
        onClick: (item) => setItemForm({ item }),
        'data-test-subj': 'price-item-edit',
      }],
    }] : []),
  ]

  const options = (lists || []).map((entry) => ({
    value: String(entry.id),
    inputDisplay: t('price_list.page.option', { name: entry.name, date: formatDay(entry.valid_from) }),
    dropdownDisplay: (
      <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} data-test-subj={`price-list-option-${entry.id}`}>
        <EuiFlexItem grow={false}>{t('price_list.page.option', { name: entry.name, date: formatDay(entry.valid_from) })}</EuiFlexItem>
        {entry.is_current && <EuiFlexItem grow={false}><EuiBadge color="success">{t('price_list.page.current')}</EuiBadge></EuiFlexItem>}
      </EuiFlexGroup>
    ),
  }))

  const headerActions = canWrite ? [
    <EuiButton key="new" iconType="plusInCircle" onClick={() => setListForm({ source: null })} data-test-subj="price-list-new">
      {t('price_list.page.new')}
    </EuiButton>,
    ...(detail ? [
      <EuiButton key="copy" iconType="copy" onClick={() => setListForm({ source: detail })} data-test-subj="price-list-copy">
        {t('price_list.page.copy')}
      </EuiButton>,
    ] : []),
  ] : []

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header pageTitle={t('nav.price_list')} description={t('price_list.page.description')} rightSideItems={headerActions} />
      <EuiPageTemplate.Section>
        {/* review C2: how the prices read follows the policy (Regole amministrative > Crediti) */}
        <EuiCallOut
          size="s"
          iconType="iInCircle"
          title={detail?.prices_include_vat === false ? t('price_list.page.vat_excluded') : t('price_list.page.vat_included')}
          data-test-subj="price-vat-callout"
          data-prices-include-vat={detail ? String(detail.prices_include_vat !== false) : undefined}
        >
          <p>
            {detail?.prices_include_vat === false ? t('price_list.page.vat_excluded_text') : t('price_list.page.vat_included_text')}
            {detail?.default_vat_rate ? ` ${t('price_list.page.vat_default_text', { rate: formatNumber(detail.default_vat_rate, { maximumFractionDigits: 2 }) })}` : ''}
          </p>
        </EuiCallOut>
        <EuiSpacer size="m" />
        {!can(user, 'price_list.write') && (
          <>
            <EuiText size="s" color="subdued" data-test-subj="price-list-read-only"><p>{t('price_list.page.read_only')}</p></EuiText>
            <EuiSpacer size="s" />
          </>
        )}
        {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
        {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="price-list-error" /><EuiSpacer size="m" /></>}
        {lists === null && !error && <EuiSkeletonText lines={5} />}
        {lists !== null && lists.length === 0 && (
          <EuiEmptyPrompt iconType="tag" title={<h2>{t('price_list.page.none_title')}</h2>} body={<p>{t('price_list.page.none_text')}</p>}
            data-test-subj="price-list-empty" />
        )}
        {lists !== null && lists.length > 0 && (
          <>
            <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap>
              <EuiFlexItem grow={false} style={{ minWidth: 320 }}>
                <EuiFormRow label={t('price_list.page.select')}>
                  <EuiSuperSelect options={options} valueOfSelected={selectedId ? String(selectedId) : ''}
                    onChange={(value) => setSelectedId(Number(value))} data-test-subj="price-list-select" />
                </EuiFormRow>
              </EuiFlexItem>
              {detail?.is_current && (
                <EuiFlexItem grow={false}><EuiBadge color="success" data-test-subj="price-list-current">{t('price_list.page.current')}</EuiBadge></EuiFlexItem>
              )}
              {canWrite && detail && !detail.in_use && (
                <EuiFlexItem grow={false}>
                  <EuiButtonEmpty color="danger" iconType="trash" onClick={deleteList} data-test-subj="price-list-delete">{t('price_list.page.delete')}</EuiButtonEmpty>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
            <EuiSpacer size="m" />
            {detail?.in_use && (
              <>
                <EuiCallOut color="warning" iconType="lock" title={t('price_list.page.in_use_title')} data-test-subj="price-in-use-callout">
                  <p>{t('price_list.page.in_use_text')}</p>
                </EuiCallOut>
                <EuiSpacer size="m" />
              </>
            )}
            {detail && (
              <>
                <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" responsive={false}>
                  <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('price_list.page.items')}</h3></EuiTitle></EuiFlexItem>
                  {editable && (
                    <EuiFlexItem grow={false}>
                      <EuiButton size="s" iconType="plusInCircle" onClick={() => setItemForm({ item: null })} data-test-subj="price-item-new">
                        {t('price_list.page.item_new')}
                      </EuiButton>
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
                <EuiSpacer size="s" />
                <EuiBasicTable
                  tableCaption={t('price_list.page.items')}
                  items={detail.items || []}
                  columns={columns}
                  rowProps={(item) => ({ 'data-test-subj': `price-item-row-${item.code}` })}
                  noItemsMessage={t('price_list.page.no_items')}
                  data-test-subj="price-items"
                />
                <EuiSpacer size="l" />
                <MolendaPanel key={`${detail.id}:${detail.molenda_mode}:${detail.molenda_percent}:${detail.oil_value_per_kg}:${detail.molenda_kg_per_quintal}`}
                  priceList={detail} writable={canWrite} onSaved={refresh} />
              </>
            )}
          </>
        )}
      </EuiPageTemplate.Section>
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
    </>
  )
}

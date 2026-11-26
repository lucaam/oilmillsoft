import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { apiFetch } from '../../lib/api'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { divideDecimal, errorText, isZeroRate, parsePrice, parseQuantity, parseRate, trimDecimal } from './einvoicingApi'

let nextKey = 1
export const emptyLine = () => ({
  key: `line-${nextKey++}`, description: '', quantity: '', unit: '', unit_price: '', vat_rate: '', vat_nature: '', delivery_note_id: '',
})

// The form's lines of a free draft from its API lines (the stamp duty's line is the server's):
// net lines keep their unit price; gross ones keep the gross amount, so their unit price is the
// gross amount over the quantity (at 8 decimals, the API recomputes the same cents).
export function linesFromDraft(einvoice) {
  return (einvoice?.lines ?? []).filter((line) => line.kind === 'free').map((line) => {
    const quantity = trimDecimal(line.quantity)
    let price = ''
    if (einvoice.prices_include_vat) price = quantity ? divideDecimal(line.amount_gross, line.quantity) ?? '' : trimDecimal(line.amount_gross)
    else price = trimDecimal(line.unit_price)
    return {
      ...emptyLine(),
      description: line.description, quantity, unit: line.unit_of_measure || '', unit_price: price, vat_rate: trimDecimal(line.vat_rate),
      vat_nature: line.vat_nature || '', delivery_note_id: line.delivery_note_id ? String(line.delivery_note_id) : '',
    }
  })
}

// The errors of the lines ({ key: { field: message } }) and their API body, or null with errors.
export function validateLines(lines, t) {
  const errors = {}
  const body = []
  if (!lines.length) return { errors: { _lines: t('einvoicing.lines.required') }, body: null }
  for (const line of lines) {
    const own = {}
    const description = line.description.trim()
    if (!description) own.description = t('einvoicing.lines.description_required')
    const quantity = line.quantity.trim() ? parseQuantity(line.quantity) : null
    if (line.quantity.trim() && quantity === null) own.quantity = t('einvoicing.lines.invalid_quantity')
    const price = parsePrice(line.unit_price)
    if (price === null) own.unit_price = t('einvoicing.lines.invalid_price')
    const rate = parseRate(line.vat_rate)
    if (rate === null) own.vat_rate = t('einvoicing.lines.invalid_rate')
    const zero = rate !== null && isZeroRate(rate)
    if (zero && !line.vat_nature) own.vat_nature = t('einvoicing.lines.nature_required')
    if (Object.keys(own).length) errors[line.key] = own
    body.push({
      description,
      ...(quantity !== null ? { quantity } : {}),
      ...(line.unit.trim() && quantity !== null ? { unit: line.unit.trim() } : {}),
      unit_price: price,
      vat_rate: rate,
      ...(zero ? { vat_nature: line.vat_nature } : {}),
      ...(line.delivery_note_id ? { delivery_note_id: Number(line.delivery_note_id) } : {}),
    })
  }
  return Object.keys(errors).length ? { errors, body: null } : { errors: {}, body }
}

// The lines of a free e-invoice (`einvoice-line-<index>-<field>`, `einvoice-line-add`,
// `einvoice-line-remove-<index>`): description, quantity and unit, unit price (gross or net per
// `pricesIncludeVat`, up to 8 decimals), VAT rate, the nature of a zero rate (the code tables in
// force at the date) and the customer's DDT of a deferred invoice of goods. Decimal strings only.
// A list that could not be read says so (`einvoice-lines-ddt-error`, `naturesError`): it never looks
// like "no DDT" or "no nature".
// Props: { lines, onChange, pricesIncludeVat, natures, naturesError?, customerId, errors, disabled }
export default function FreeLinesEditor({ lines, onChange, pricesIncludeVat, natures = [], naturesError = '', customerId, errors = {}, disabled = false }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [notes, setNotes] = useState([])
  const [notesError, setNotesError] = useState('')

  // the customer's DDT still issued: a line of goods of a deferred invoice names its own
  useEffect(() => {
    setNotes([])
    setNotesError('')
    if (!customerId) return undefined
    const request = new AbortController()
    apiFetch(`/delivery-notes/?customer_id=${customerId}&status=issued&page_size=100`, { signal: request.signal })
      .then((data) => setNotes(data?.results ?? (Array.isArray(data) ? data : [])))
      .catch((err) => {
        if (err?.name === 'AbortError') return
        setNotes([])
        setNotesError(errorText(err, 'einvoicing.lines.ddt_failed'))
      })
    return () => request.abort()
  }, [customerId])

  const update = (key, field, value) => onChange(lines.map((line) => (line.key === key ? { ...line, [field]: value } : line)))
  const remove = (key) => onChange(lines.filter((line) => line.key !== key))
  const natureOptions = [{ value: '', text: '—' }, ...natures.map((row) => ({ value: row.code, text: `${row.code} · ${row.description}` }))]
  const noteOptions = [{ value: '', text: t('einvoicing.lines.no_ddt') }, ...notes.map((note) => ({ value: String(note.id), text: `${note.label} · ${note.issued_on}` }))]

  return (
    <div data-test-subj="einvoice-lines-editor">
      {lines.map((line, index) => {
        const own = errors[line.key] || {}
        const subj = (field) => `einvoice-line-${index}-${field}`
        const zero = isZeroRate(line.vat_rate)
        return (
          <EuiPanel key={line.key} hasBorder paddingSize="s" data-test-subj={`einvoice-line-${index}`}>
            <EuiFlexGroup gutterSize="s" alignItems="flexStart" responsive={false}>
              <EuiFlexItem>
                <EuiFormRow fullWidth label={t('einvoicing.lines.description')} isInvalid={Boolean(own.description)} error={own.description}>
                  <EuiFieldText fullWidth maxLength={1000} value={line.description} disabled={disabled} isInvalid={Boolean(own.description)}
                    onChange={(event) => update(line.key, 'description', event.target.value)} data-test-subj={subj('description')} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiFormRow hasEmptyLabelSpace>
                  <EuiButtonIcon iconType="trash" color="danger" display="base" size={touch ? 'm' : 's'} isDisabled={disabled}
                    aria-label={t('einvoicing.lines.remove')} onClick={() => remove(line.key)} css={target} data-test-subj={`einvoice-line-remove-${index}`} />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFlexGroup gutterSize="s" wrap responsive={false}>
              <EuiFlexItem style={{ minWidth: 110 }}>
                <EuiFormRow label={t('einvoicing.lines.quantity')} isInvalid={Boolean(own.quantity)} error={own.quantity}>
                  <EuiFieldText inputMode="decimal" value={line.quantity} disabled={disabled} isInvalid={Boolean(own.quantity)}
                    onChange={(event) => update(line.key, 'quantity', event.target.value)} data-test-subj={subj('quantity')} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem style={{ minWidth: 80 }}>
                <EuiFormRow label={t('einvoicing.lines.unit')}>
                  <EuiFieldText maxLength={10} value={line.unit} disabled={disabled || !line.quantity.trim()}
                    onChange={(event) => update(line.key, 'unit', event.target.value)} data-test-subj={subj('unit')} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem style={{ minWidth: 150 }}>
                <EuiFormRow label={pricesIncludeVat ? t('einvoicing.lines.price_gross') : t('einvoicing.lines.price_net')}
                  isInvalid={Boolean(own.unit_price)} error={own.unit_price}>
                  <EuiFieldText inputMode="decimal" append="€" value={line.unit_price} disabled={disabled} isInvalid={Boolean(own.unit_price)}
                    onChange={(event) => update(line.key, 'unit_price', event.target.value)} data-test-subj={subj('price')} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem style={{ minWidth: 100 }}>
                <EuiFormRow label={t('einvoicing.lines.vat_rate')} isInvalid={Boolean(own.vat_rate)} error={own.vat_rate}>
                  <EuiFieldText inputMode="decimal" append="%" value={line.vat_rate} disabled={disabled} isInvalid={Boolean(own.vat_rate)}
                    onChange={(event) => update(line.key, 'vat_rate', event.target.value)} data-test-subj={subj('rate')} />
                </EuiFormRow>
              </EuiFlexItem>
              {zero && (
                <EuiFlexItem style={{ minWidth: 200 }}>
                  <EuiFormRow label={t('einvoicing.lines.vat_nature')} isInvalid={Boolean(own.vat_nature || naturesError)}
                    error={own.vat_nature || naturesError || undefined}>
                    <EuiSelect options={natureOptions} value={line.vat_nature} disabled={disabled} isInvalid={Boolean(own.vat_nature)}
                      onChange={(event) => update(line.key, 'vat_nature', event.target.value)} data-test-subj={subj('nature')} />
                  </EuiFormRow>
                </EuiFlexItem>
              )}
              {notes.length > 0 && (
                <EuiFlexItem style={{ minWidth: 180 }}>
                  <EuiFormRow label={t('einvoicing.lines.ddt')}>
                    <EuiSelect options={noteOptions} value={line.delivery_note_id} disabled={disabled}
                      onChange={(event) => update(line.key, 'delivery_note_id', event.target.value)} data-test-subj={subj('ddt')} />
                  </EuiFormRow>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
          </EuiPanel>
        )
      })}
      {notesError && <EuiText size="xs" color="danger"><p data-test-subj="einvoice-lines-ddt-error">{notesError}</p></EuiText>}
      {errors._lines && <EuiText size="s" color="danger"><p data-test-subj="einvoice-lines-error">{errors._lines}</p></EuiText>}
      <EuiSpacer size="s" />
      <EuiButtonEmpty iconType="plusInCircle" size="s" isDisabled={disabled} onClick={() => onChange([...lines, emptyLine()])} css={target}
        data-test-subj="einvoice-line-add">
        {t('einvoicing.lines.add')}
      </EuiButtonEmpty>
      <EuiText size="xs" color="subdued">
        <p>{pricesIncludeVat ? t('einvoicing.lines.gross_help') : t('einvoicing.lines.net_help')}</p>
      </EuiText>
    </div>
  )
}

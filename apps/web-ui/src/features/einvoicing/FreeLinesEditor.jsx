import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Group, NativeSelect, Paper, Stack, Text, TextInput } from '@mantine/core'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { apiFetch } from '../../lib/api'
import { DecimalInput } from '../../ui'
import { divideDecimal, errorText, isZeroRate, parsePrice, parseQuantity, parseRate, trimDecimal } from './einvoicingApi'
import { formatDate } from '../../lib/format'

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
    let price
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

// The lines of a free e-invoice: description, quantity and unit, unit price (gross or net per
// `pricesIncludeVat`, up to 8 decimals), VAT rate, the nature of a zero rate (the code tables in
// force at the date) and the customer's DDT of a deferred invoice of goods. Decimal strings only.
// A list that could not be read says so: it never looks like "no DDT" or "no nature".
export default function FreeLinesEditor({ lines, onChange, pricesIncludeVat, natures = [], naturesError = '', customerId, errors = {}, disabled = false }) {
  const { t } = useTranslation()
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
  const natureOptions = [{ value: '', label: '—' }, ...natures.map((row) => ({ value: row.code, label: `${row.code} · ${row.description}` }))]
  const noteOptions = [{ value: '', label: t('einvoicing.lines.no_ddt') }, ...notes.map((note) => ({ value: String(note.id), label: `${note.label} · ${formatDate(note.issued_on)}` }))]

  return (
    <Stack gap="sm" data-test-subj="einvoice-lines-editor">
      {lines.map((line, index) => {
        const own = errors[line.key] || {}
        const subj = (field) => `einvoice-line-${index}-${field}`
        const zero = isZeroRate(line.vat_rate)
        return (
          <Paper key={line.key} withBorder p="sm" data-test-subj={`einvoice-line-${index}`}>
            <Stack gap="xs">
              <Group gap="xs" align="flex-end" wrap="nowrap">
                <TextInput flex={1} label={t('einvoicing.lines.description')} maxLength={1000} value={line.description} disabled={disabled}
                  error={own.description} onChange={(event) => update(line.key, 'description', event.currentTarget.value)} data-test-subj={subj('description')} />
                <ActionIcon variant="light" color="red" size="input-sm" disabled={disabled} aria-label={t('einvoicing.lines.remove')}
                  onClick={() => remove(line.key)} data-test-subj={`einvoice-line-remove-${index}`}>
                  <IconTrash size={18} />
                </ActionIcon>
              </Group>
              <Group gap="xs" align="flex-start" wrap="wrap">
                <DecimalInput w={110} label={t('einvoicing.lines.quantity')} value={line.quantity} disabled={disabled} error={own.quantity}
                  onChange={(value) => update(line.key, 'quantity', value)} data-test-subj={subj('quantity')} />
                <TextInput w={90} label={t('einvoicing.lines.unit')} maxLength={10} value={line.unit} disabled={disabled || !line.quantity.trim()}
                  onChange={(event) => update(line.key, 'unit', event.currentTarget.value)} data-test-subj={subj('unit')} />
                {/* «Prezzo unitario IVA inclusa» on one line: a label on two lowers its field */}
                <DecimalInput w={210} label={pricesIncludeVat ? t('einvoicing.lines.price_gross') : t('einvoicing.lines.price_net')} unit="€"
                  value={line.unit_price} disabled={disabled} error={own.unit_price}
                  onChange={(value) => update(line.key, 'unit_price', value)} data-test-subj={subj('price')} />
                <DecimalInput w={100} label={t('einvoicing.lines.vat_rate')} unit="%" value={line.vat_rate} disabled={disabled} error={own.vat_rate}
                  onChange={(value) => update(line.key, 'vat_rate', value)} data-test-subj={subj('rate')} />
                {zero && (
                  <NativeSelect miw={200} label={t('einvoicing.lines.vat_nature')} data={natureOptions} value={line.vat_nature} disabled={disabled}
                    error={own.vat_nature || naturesError || undefined}
                    onChange={(event) => update(line.key, 'vat_nature', event.currentTarget.value)} data-test-subj={subj('nature')} />
                )}
                {notes.length > 0 && (
                  <NativeSelect miw={180} label={t('einvoicing.lines.ddt')} data={noteOptions} value={line.delivery_note_id} disabled={disabled}
                    onChange={(event) => update(line.key, 'delivery_note_id', event.currentTarget.value)} data-test-subj={subj('ddt')} />
                )}
              </Group>
            </Stack>
          </Paper>
        )
      })}
      {notesError && <Text size="xs" c="red" data-test-subj="einvoice-lines-ddt-error">{notesError}</Text>}
      {errors._lines && <Text size="sm" c="red" data-test-subj="einvoice-lines-error">{errors._lines}</Text>}
      <Group justify="space-between" align="center" wrap="wrap">
        <Button variant="subtle" leftSection={<IconPlus size={16} />} disabled={disabled} onClick={() => onChange([...lines, emptyLine()])}
          data-test-subj="einvoice-line-add">
          {t('einvoicing.lines.add')}
        </Button>
        <Text size="xs" c="dimmed">{pricesIncludeVat ? t('einvoicing.lines.gross_help') : t('einvoicing.lines.net_help')}</Text>
      </Group>
    </Stack>
  )
}

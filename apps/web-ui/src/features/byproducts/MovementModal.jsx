import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NativeSelect, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { ApiError, apiFetch } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import { DateField } from '../../ui'
import { newIdempotencyKey } from '../credits/creditsApi'
import { ADJUSTMENT_KINDS, REASON_MIN, errorText, kgOf, movementsPath, parseUnits } from './byproductsApi'
import FormPanel from './FormPanel'

// A production of bags (byproducts.write) or an adjustment in or out (stock.adjust), with a reason
// for the adjustments and an optional past day. Movements are immutable: a mistake is reversed.
export default function MovementModal({ product, kind: initialKind = 'production', canAdjust = false, onClose, onSaved }) {
  const { t } = useTranslation()
  const kinds = canAdjust ? ['production', ...ADJUSTMENT_KINDS] : ['production']
  const [kind, setKind] = useState(kinds.includes(initialKind) ? initialKind : 'production')
  const [units, setUnits] = useState('')
  const [day, setDay] = useState(millToday())
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const unitsValue = parseUnits(units)
  const adjustment = ADJUSTMENT_KINDS.includes(kind)
  const reasonShort = adjustment && reason.trim().length < REASON_MIN
  const kg = unitsValue ? kgOf(unitsValue, product.unit_weight_kg) : null

  // The key survives only a retry of the same body after a network failure: a changed field is
  // another request, or the server would answer it with the stored answer of the previous one.
  const changed = (setter) => (value) => {
    setter(value)
    keyRef.current = null
  }

  const save = async () => {
    if (busy) return
    if (!unitsValue || reasonShort) {
      setError(!unitsValue ? t('byproducts.movement.invalid_units') : t('byproducts.reason_short', { min: REASON_MIN }))
      return
    }
    const body = { kind, units: unitsValue, ...(day !== millToday() ? { occurred_at: day } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    setError('')
    try {
      const movement = await apiFetch(movementsPath(product.id), { method: 'POST', body, idempotencyKey: keyRef.current })
      keyRef.current = null
      onSaved?.(movement)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      setError(errorText(err, 'byproducts.movement.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormPanel
      title={t('byproducts.movement.title', { code: product.code })}
      testSubj="byprod-movement"
      busy={busy}
      disabled={!unitsValue || reasonShort}
      error={error}
      saveLabel={t('byproducts.movement.save')}
      onSave={save}
      onClose={onClose}
    >
      <Stack gap="sm">
        <NativeSelect label={t('byproducts.movement.kind')} value={kind} onChange={(event) => changed(setKind)(event.currentTarget.value)}
          data={kinds.map((value) => ({ value, label: t(`byproducts.movement_kinds.${value}`) }))} data-test-subj="byprod-movement-kind" />
        <TextInput label={t('byproducts.movement.units')} required inputMode="numeric" autoComplete="off" value={units}
          description={kg ? formatKg(kg) : t('byproducts.movement.units_help', { kg: formatKg(product.unit_weight_kg, 3) })}
          error={units !== '' && !unitsValue} rightSection={t('byproducts.units_label')} rightSectionWidth={64}
          onChange={(event) => changed(setUnits)(event.currentTarget.value)} data-test-subj="byprod-movement-units" />
        <DateField label={t('byproducts.movement.date')} value={day} max={millToday()} onChange={changed(setDay)} data-test-subj="byprod-movement-date" />
        <Textarea label={t('byproducts.movement.reason')} required={adjustment} autosize minRows={2} maxLength={200} value={reason}
          description={`${adjustment ? t('byproducts.reason_min', { min: REASON_MIN }) : t('byproducts.optional')} ${t('credits.no_personal_data')}`}
          onChange={(event) => changed(setReason)(event.currentTarget.value)} data-test-subj="byprod-movement-reason" />
        {kind === 'adjustment_out' && <Text size="xs" c="dimmed">{t('byproducts.movement.available', { count: product.stock_units })}</Text>}
      </Stack>
    </FormPanel>
  )
}

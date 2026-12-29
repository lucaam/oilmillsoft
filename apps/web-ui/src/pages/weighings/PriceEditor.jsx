import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Stack } from '@mantine/core'
import { IconDeviceFloppy } from '@tabler/icons-react'
import { apiFetch, describeError, errorCodeMessage } from '../../lib/api'
import { lineAmount, priceText } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { decimalInput, isDecimal, pricePerKgFromTotal } from './weighingMath'
import { priceSourceOf } from './weighingModel'

// The price of a weighing, in the detail drawer. The price per kg and the total move together,
// in decimal strings: the total is price × net at the cent, half up (format.js lineAmount, the
// backend's rounding); a typed total gives the price with 4 decimals. Saving is online only,
// with If-Match on the version the operator saw: a weighing changed meanwhile answers 412 and
// nothing is overwritten.
// A new version from the server (a save, another device, the live refresh) moves an untouched
// editor to the server's price; an edit in progress stays, with the version it was typed on, so
// its save answers 412 instead of the refresh throwing the typed price away.
// `onConflict(message)`: who shows the 412 (the drawer, so the message outlives the reload);
// without it the editor shows it (`weighing-price-error`). After a 412 it starts from the server.
export default function PriceEditor({ weighing, onSaved, onConflict }) {
  const { t } = useTranslation()
  const { disabled: offline } = useOnlineOnly()
  const netKg = weighing.net_kg
  const hasNet = isDecimal(netKg, 3, { positive: true })
  const initialPrice = priceText(weighing.applied_price_per_kg)
  const [price, setPrice] = useState(initialPrice)
  const [total, setTotal] = useState(initialPrice !== '' && hasNet ? lineAmount(initialPrice, netKg) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // what the edit started from: the server's price and version when the editor last synced
  const [base, setBase] = useState({ price: initialPrice, version: weighing.version ?? null })
  const dirty = price !== base.price
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const latest = useRef(weighing)
  latest.current = weighing

  const startFromServer = useCallback((current) => {
    const serverPrice = priceText(current.applied_price_per_kg)
    const serverHasNet = isDecimal(current.net_kg, 3, { positive: true })
    setBase({ price: serverPrice, version: current.version ?? null })
    setPrice(serverPrice)
    setTotal(serverPrice !== '' && serverHasNet ? lineAmount(serverPrice, current.net_kg) : '')
  }, [])

  // a new version: an untouched editor follows the server, an edit in progress is left alone
  useEffect(() => {
    if (!dirtyRef.current) startFromServer(latest.current)
  }, [weighing.version, weighing.applied_price_per_kg, weighing.net_kg, startFromServer])

  const priceValid = isDecimal(price, 4)
  // where the price in the field comes from: the saved one's source, or typed by hand
  let source = priceSourceOf(weighing)
  if (dirty) source = price === '' ? null : 'manual'
  const totalValid = total === '' || isDecimal(total, 2)

  const onPrice = (value) => {
    setPrice(value)
    setError('')
    setTotal(isDecimal(value, 4) && hasNet ? lineAmount(decimalInput(value), netKg) : '')
  }

  const onTotal = (value) => {
    setTotal(value)
    setError('')
    if (isDecimal(value, 2) && hasNet) setPrice(priceText(pricePerKgFromTotal(value, netKg)))
    else if (value === '') setPrice('')
  }

  const save = async () => {
    if (saving || !priceValid) return
    setSaving(true)
    setError('')
    try {
      const saved = await apiFetch(`/weighings/${weighing.id}/`, {
        method: 'PATCH',
        body: { applied_price_per_kg: decimalInput(price) },
        ifMatch: base.version,
      })
      // the saved price is the new base: the reload that follows starts the editor from it. Without
      // a version in the answer, the last one known: at worst a 412, never a save without If-Match
      setBase({ price, version: saved?.version ?? latest.current.version ?? base.version })
      notify.success(t('weighings.price_saved'))
      onConflict?.(null)
      onSaved?.()
    } catch (saveError) {
      // 412: someone else changed the weighing; the page reloads it, the operator decides again
      const changed = saveError?.code === 'version_mismatch'
      if (changed && onConflict) onConflict(errorCodeMessage('version_mismatch') ?? describeError(saveError, t('weighings.price_save_failed')))
      else setError(changed ? errorCodeMessage('version_mismatch') : describeError(saveError, t('weighings.price_save_failed')))
      if (changed) {
        startFromServer(latest.current) // the edit was on an old version: the server's again
        onSaved?.({ conflict: true })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Stack gap="sm" data-test-subj="weighing-price-editor">
      <Group gap="sm" align="flex-start" wrap="wrap">
        <DecimalInput
          miw="10rem"
          flex={1}
          label={t('weighings.price_per_kg')}
          unit="€/kg"
          description={source ? t(`weighings_lifecycle.price_source_${source}`) : undefined}
          descriptionProps={{ 'data-test-subj': 'weighing-price-source' }}
          value={price}
          error={price !== '' && !priceValid ? t('weighings_lifecycle.price_invalid') : null}
          disabled={offline}
          onChange={onPrice}
          data-test-subj="weighing-price"
        />
        <DecimalInput
          miw="10rem"
          flex={1}
          label={t('weighings.total')}
          description={hasNet ? undefined : t('weighings_lifecycle.total_needs_net')}
          unit="€"
          value={total}
          error={totalValid ? null : t('weighings_lifecycle.total_invalid')}
          disabled={offline || !hasNet}
          placeholder={t('weighings.total_placeholder')}
          onChange={onTotal}
          data-test-subj="weighing-total"
        />
      </Group>
      <ErrorAlert error={error} data-test-subj="weighing-price-error" />
      <div>
        <OnlineOnly>
          <Button
            leftSection={<IconDeviceFloppy size={16} />}
            onClick={save}
            loading={saving}
            disabled={!priceValid || saving}
            data-test-subj="weighing-price-save"
          >
            {t('weighings_lifecycle.price_save')}
          </Button>
        </OnlineOnly>
      </div>
    </Stack>
  )
}

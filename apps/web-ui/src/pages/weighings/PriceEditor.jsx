import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Stack } from '@mantine/core'
import { IconArrowBackUp, IconDeviceFloppy } from '@tabler/icons-react'
import { apiFetch, describeError, errorCodeMessage } from '../../lib/api'
import { formatPricePerKg, lineAmount, priceText } from '../../lib/format'
import undoStore, { withUndo } from '../../lib/undoStore'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import ReasonField, { reasonBody, reasonRefusal } from './ReasonField'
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
// A price typed by hand goes back to the customer's list of the day weighed (PATCH null), with
// the undo that types it again on the version that answer left.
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
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(null)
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

  // the PATCH of `price` (null: the list's) with the reason typed, If-Match on the version the
  // edit started from; `onOk(saved)` with the answer
  const send = async (value, fallbackKey, onOk) => {
    setSaving(true)
    setError('')
    setReasonError(null)
    try {
      const saved = await apiFetch(`/weighings/${weighing.id}/`, {
        method: 'PATCH',
        body: { applied_price_per_kg: value, ...reasonBody(reason) },
        ifMatch: base.version,
      })
      onOk(saved)
      setReason('')
      onConflict?.(null)
      onSaved?.()
    } catch (saveError) {
      // 412: someone else changed the weighing; the page reloads it, the operator decides again
      const changed = saveError?.code === 'version_mismatch'
      const onReason = reasonRefusal(t, saveError)
      if (onReason) setReasonError(onReason)
      else if (changed && onConflict) onConflict(errorCodeMessage('version_mismatch') ?? describeError(saveError, t(fallbackKey)))
      else setError(changed ? errorCodeMessage('version_mismatch') : describeError(saveError, t(fallbackKey)))
      if (changed) {
        startFromServer(latest.current) // the edit was on an old version: the server's again
        onSaved?.({ conflict: true })
      }
    } finally {
      setSaving(false)
    }
  }

  // a saved price emptied: the server applies the list again (PATCH null), as «Torna al prezzo del listino»
  const clearing = price === '' && base.price !== ''
  const save = () => {
    if (saving) return undefined
    if (clearing) return restoreList()
    if (!priceValid) return undefined
    return send(decimalInput(price), 'weighings.price_save_failed', (saved) => {
      // the saved price is the new base: the reload that follows starts the editor from it. Without
      // a version in the answer, the last one known: at worst a 412, never a save without If-Match
      setBase({ price, version: saved?.version ?? latest.current.version ?? base.version })
      notify.success(t('weighings.price_saved'))
    })
  }

  // the mill charges no milling of its own olives: an own delivery has no list to go back to
  const listed = !dirty && priceSourceOf(weighing) === 'manual' && weighing.account !== 'own'
  const restoreList = () => {
    if (saving) return undefined
    const manual = weighing.applied_price_per_kg
    // only a price typed by hand comes back typed: an automatic one is the list's anyway
    const typed = priceSourceOf(weighing) === 'manual'
    return withUndo(() => send(null, 'weighings_lifecycle.list_price_failed', (saved) => {
      startFromServer({ ...latest.current, ...saved })
      notify.success(saved?.applied_price_per_kg == null
        ? t('weighings.price_saved')
        : t('weighings_lifecycle.list_price_done', { id: weighing.id, price: formatPricePerKg(saved.applied_price_per_kg) }))
      if (!typed || saved?.version == null) return
      undoStore.setLastAction({
        type: 'weighing_list_price',
        page: 'weighings',
        weighingId: weighing.id,
        description: t('weighings_lifecycle.undo_list_price', { id: weighing.id, price: formatPricePerKg(manual) }),
        undo: { endpoint: `/weighings/${weighing.id}/`, method: 'PATCH', body: { applied_price_per_kg: manual }, ifMatch: saved.version },
      })
    }))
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
      <ReasonField value={reason} error={reasonError} disabled={offline || saving} onChange={(value) => { setReason(value); setReasonError(null) }}
        data-test-subj="weighing-price-reason" />
      <ErrorAlert error={error} data-test-subj="weighing-price-error" />
      <Group gap="sm">
        <OnlineOnly>
          <Button
            variant="light"
            leftSection={<IconDeviceFloppy size={16} />}
            onClick={save}
            loading={saving}
            disabled={!(priceValid || clearing) || saving}
            data-test-subj="weighing-price-save"
          >
            {t('weighings_lifecycle.price_save')}
          </Button>
        </OnlineOnly>
        {listed && (
          <OnlineOnly showReason={false}>
            <Button variant="default" leftSection={<IconArrowBackUp size={16} />} onClick={restoreList} disabled={saving}
              data-test-subj="weighing-price-list">
              {t('weighings_lifecycle.list_price')}
            </Button>
          </OnlineOnly>
        )}
      </Group>
    </Stack>
  )
}

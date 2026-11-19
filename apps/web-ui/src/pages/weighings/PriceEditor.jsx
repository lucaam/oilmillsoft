import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiFieldText, EuiFlexGroup, EuiFlexItem, EuiFormRow, EuiText } from '@elastic/eui'
import { apiFetch, describeError, errorCodeMessage } from '../../lib/api'
import { lineAmount, priceText } from '../../lib/format'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { decimalInput, isDecimal, pricePerKgFromTotal } from './weighingMath'

// The price of a weighing (docs/specs/fase-2-ux-offline.md §2.3, §3.1, §3.4), in the detail
// flyout: out of the table cell, where it squeezed the row. The price per kg and the total move
// together, in decimal strings: the total is price × net at the cent, half up (format.js
// lineAmount, the backend's rounding); a typed total gives the price with 4 decimals.
// Saving is online only (prices reflect the server's state), with If-Match on the version the
// operator saw: a weighing changed meanwhile answers 412 and nothing is overwritten.
// A new version from the server (a save, another device, the live refresh) starts an untouched
// editor again from the server's price; an edit in progress stays, with the version it was typed
// on, so its save answers 412 instead of the refresh silently throwing the typed price away.
// `onConflict(message)`: who shows the 412. The flyout does, above the editor, so the message
// stays while the reload that follows brings the new version. Without it the editor shows the
// message itself (`weighing-price-error`). After a 412 the editor starts again from the server.
export default function PriceEditor({ weighing, onSaved, onConflict }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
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
      addToast({ title: t('weighings.price_saved'), color: 'success' })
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

  const field = touch ? TOUCH_TARGET : undefined
  return (
    <EuiFlexGroup direction="column" gutterSize="s" data-test-subj="weighing-price-editor">
      <EuiFlexItem>
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          <EuiFlexItem css={{ minWidth: '10rem' }}>
            <EuiFormRow label={t('weighings.price_per_kg')} isInvalid={price !== '' && !priceValid} error={t('weighings_lifecycle.price_invalid')}>
              <EuiFieldText
                inputMode="decimal"
                append="€/kg"
                value={price}
                isInvalid={price !== '' && !priceValid}
                disabled={offline}
                onChange={(event) => onPrice(event.target.value)}
                data-test-subj="weighing-price"
                css={field}
              />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem css={{ minWidth: '10rem' }}>
            <EuiFormRow label={t('weighings.total')} helpText={hasNet ? undefined : t('weighings_lifecycle.total_needs_net')} isInvalid={!totalValid} error={t('weighings_lifecycle.total_invalid')}>
              <EuiFieldText
                inputMode="decimal"
                append="€"
                value={total}
                isInvalid={!totalValid}
                disabled={offline || !hasNet}
                placeholder={t('weighings.total_placeholder')}
                onChange={(event) => onTotal(event.target.value)}
                data-test-subj="weighing-total"
                css={field}
              />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlexItem>
      {error && (
        <EuiFlexItem>
          <EuiText size="s" color="danger" data-test-subj="weighing-price-error"><p>{error}</p></EuiText>
        </EuiFlexItem>
      )}
      <EuiFlexItem grow={false}>
        <OnlineOnly>
          <EuiButton
            size={touch ? 'm' : 's'}
            fill
            iconType="save"
            onClick={save}
            isLoading={saving}
            isDisabled={!priceValid || saving}
            data-test-subj="weighing-price-save"
            css={field}
          >
            {t('weighings_lifecycle.price_save')}
          </EuiButton>
        </OnlineOnly>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

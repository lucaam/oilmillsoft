import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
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
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, fetchAll } from '../../lib/api'
import undoStore from '../../lib/undoStore'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys, kgText, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import { bottlingErrorText, bottlingWarningText, capacityText, lineLiters, litersText, parseUnits, sumLiters } from './bottlingModel'

// A bottling request (docs/specs/amministrazione-sian-pacchetti.md §8.3 "Richiesta", §8.5): the
// customer (fixed when it comes from the deposit), formats x quantities of the active packaged
// formats (`bottling-order-qty-<formatCode>`), the expected litres (`bottling-form-expected`),
// the preferred tank (`bottling-order-tank`) and notes. New: POST /bottling/orders/ with its
// Idempotency-Key; `no_stock` is only a warning (the stock is checked at the TL). Edit (an open
// request without TL): PATCH, and the undo of the previous lines is registered after the ok.
// Props: { customer?, balances?, order?, onClose, onSaved(order, warnings) }.
export default function OrderFormFlyout({ customer = null, balances = null, order = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editing = Boolean(order)
  const fixedCustomer = order?.customer ?? customer
  const tanks = useStockTanks({ enabled: !balances })
  const [formats, setFormats] = useState(null)
  const [formatsError, setFormatsError] = useState(null)
  const [customerId, setCustomerId] = useState(fixedCustomer?.id ? String(fixedCustomer.id) : '')
  const [quantities, setQuantities] = useState(() => Object.fromEntries((order?.lines || []).map((line) => [line.format.id, String(line.quantity)])))
  const [tankId, setTankId] = useState(() => {
    if (order?.preferred_tank) return String(order.preferred_tank.id)
    const stocked = (balances || []).filter((line) => Number(line.balance_kg) > 0)
    return stocked.length === 1 ? String(stocked[0].tank_id) : ''
  })
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())

  // the formats of the request's lines stay offered even if no longer packaged (they can be removed)
  const kept = useMemo(() => (order?.lines || []).map((line) => line.format.id).join(','), [order])
  useEffect(() => {
    const controller = new AbortController()
    const keep = new Set(kept ? kept.split(',').map(Number) : [])
    fetchAll('/packaging-formats/?active=1', { signal: controller.signal })
      .then((list) => setFormats(list.filter((fmt) => fmt.packaged || keep.has(fmt.id))))
      .catch((failure) => {
        if (failure?.name === 'AbortError') return
        setFormatsError(bottlingErrorText(t, failure, 'bottling.form.formats_failed'))
      })
    return () => controller.abort()
  }, [kept, t])

  const lines = useMemo(() => (formats || []).map((fmt) => ({ fmt, quantity: parseUnits(quantities[fmt.id]) }))
    .filter((line) => line.quantity), [formats, quantities])
  const invalid = Object.entries(quantities).some(([, text]) => String(text).trim() !== '' && parseUnits(text) === null)
  const expected = sumLiters(lines.map((line) => lineLiters(line.fmt.capacity_liters, line.quantity)))
  const valid = Boolean(customerId) && lines.length > 0 && !invalid

  const tankOptions = balances
    ? balances.map((line) => ({ value: String(line.tank_id), text: `${tankLabel(line)} · ${kgText(line.balance_kg)}` }))
    : tanks.tanks.map((item) => ({ value: String(item.id), text: [tankLabel(item), item.name].filter(Boolean).join(' · ') }))

  const save = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (busyRef.current || !valid) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const body = {
      lines: lines.map((line) => ({ format_id: line.fmt.id, quantity: line.quantity })),
      preferred_tank_id: tankId ? Number(tankId) : null,
      notes: notes.trim(),
    }
    try {
      if (editing) {
        const previous = {
          lines: order.lines.map((line) => ({ format_id: line.format.id, quantity: line.quantity })),
          preferred_tank_id: order.preferred_tank?.id ?? null,
          notes: order.notes ?? '',
        }
        const answer = await apiFetch(`/bottling/orders/${order.id}/`, { method: 'PATCH', body })
        undoStore.setLastAction({
          type: 'bottling_order_lines', page: 'bottling', description: t('bottling.form.undo', { id: order.id }),
          undo: { endpoint: `/bottling/orders/${order.id}/`, method: 'PATCH', body: previous },
        })
        onSaved?.(answer, answer?.warnings || [])
      } else {
        const payload = { customer_id: Number(customerId), ...body }
        const answer = await apiFetch('/bottling/orders/', { method: 'POST', body: payload, idempotencyKey: keys.current.keyFor(payload) })
        keys.current.settle()
        onSaved?.(answer?.order, answer?.warnings || [])
      }
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      setError(bottlingErrorText(t, failure, 'bottling.form.failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="bottling-form-title" data-test-subj="bottling-order-form">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="bottling-form-title">{editing ? t('bottling.form.title_edit', { id: order.id }) : t('bottling.form.title_new')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="bottling-order-form-form" onSubmit={save} noValidate>
          <EuiFormRow label={t('bottling.form.customer')} fullWidth isInvalid={submitted && !customerId}
            error={submitted && !customerId ? t('bottling.form.customer_required') : undefined}>
            {fixedCustomer ? (
              <EuiFieldText fullWidth readOnly value={fixedCustomer.customer_number || String(fixedCustomer.id)} data-test-subj="bottling-order-customer" />
            ) : (
              <CustomerComboBox value={customerId} onChange={(value) => setCustomerId(String(value || ''))} isDisabled={busy} data-test-subj="bottling-order-customer" />
            )}
          </EuiFormRow>
          <EuiSpacer size="m" />
          <EuiText size="s"><h4>{t('bottling.form.formats')}</h4></EuiText>
          <EuiSpacer size="xs" />
          {formatsError && <EuiCallOut size="s" color="danger" iconType="error" title={formatsError} data-test-subj="bottling-order-formats-error" />}
          {!formats && !formatsError && <EuiSkeletonText lines={3} />}
          {formats && formats.length === 0 && <EuiText size="s" color="subdued"><p>{t('bottling.form.no_formats')}</p></EuiText>}
          {(formats || []).map((fmt) => {
            const typed = quantities[fmt.id] ?? ''
            const bad = typed.trim() !== '' && parseUnits(typed) === null
            return (
              <EuiFormRow key={fmt.id} label={`${fmt.name} (${capacityText(fmt.capacity_liters)})`} fullWidth display="columnCompressed"
                isInvalid={bad} error={bad ? t('bottling.form.quantity_invalid') : undefined}>
                <EuiFieldNumber compressed={!touch} min={0} step={1} inputMode="numeric" value={typed} isInvalid={bad}
                  onChange={(event) => { setQuantities((previous) => ({ ...previous, [fmt.id]: event.target.value })); setError(null) }}
                  disabled={busy} data-test-subj={`bottling-order-qty-${fmt.code}`} />
              </EuiFormRow>
            )
          })}
          {submitted && lines.length === 0 && !invalid && (
            <EuiText size="s" color="danger" data-test-subj="bottling-order-lines-required"><p>{t('bottling.form.lines_required')}</p></EuiText>
          )}
          <EuiSpacer size="m" />
          <EuiStat title={litersText(expected)} description={t('bottling.form.expected')} titleSize="s" data-test-subj="bottling-form-expected" />
          <EuiSpacer size="m" />
          <EuiFormRow label={t('bottling.form.tank')} fullWidth helpText={t('bottling.form.tank_help')}>
            <EuiSelect fullWidth value={tankId} onChange={(event) => setTankId(event.target.value)} disabled={busy}
              options={[{ value: '', text: t('bottling.form.tank_none') }, ...tankOptions]} data-test-subj="bottling-order-tank" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.form.notes')} fullWidth helpText={t('bottling.reason.help')}>
            <EuiFieldText fullWidth maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={busy}
              data-test-subj="bottling-order-notes" />
          </EuiFormRow>
          {error && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="bottling-order-error" />
            </>
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="bottling-order-form-cancel">{t('bottling.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="bottling-order-form-form" fill isLoading={busy} css={target} data-test-subj="bottling-order-save">
                {editing ? t('bottling.form.save_edit') : t('bottling.form.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// The toast texts of a saved request: its warnings (no_stock), joined.
export const warningsText = (t, warnings) => (warnings || []).map((warning) => bottlingWarningText(t, warning)).join(' · ')

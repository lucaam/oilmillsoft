import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiPanel,
  EuiProgress,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys, tankLabel } from '../stock/stockFormat'
import { bottlingErrorText, capacityText, customerLabel, densityText, kgText, litersText } from './bottlingModel'
import DdtFlyout from './DdtFlyout'
import { printSign } from './ddtPrint'
import LabelledModal from './LabelledModal'
import OrderFormFlyout, { warningsText } from './OrderFormFlyout'
import ReasonModal from './ReasonModal'
import RunFlyout from './RunFlyout'

export const STATUS_COLORS = Object.freeze({ open: 'primary', closed: 'success', cancelled: 'default' })

// The flyout of a request (`bottling-order-flyout`, docs/specs/amministrazione-sian-pacchetti.md
// §8.5): its lines (`bottling-order-line-<formatCode>`) and expected litres
// (`bottling-expected-liters`), the litres given back (`bottling-order-progress`), its lots
// (`bottling-lot-row-<lotCode>`) with the balance per format, the reversal of a TL
// (`bottling-run-reverse`, can(user, 'stock.adjust')), the sign of a TL1 (`bottling-run-sign`)
// until its TL2, "etichettato il" of a TL1 (`bottling-run-labelled`, can(user, 'bottling.write'),
// the lot then shows `bottling-lot-labelled`);
// "Registra confezionamento" (`bottling-run-new`), "Emetti DDT" (`ddt-new`), close
// (`bottling-order-close`: 409 liters_mismatch with the lots left), cancel
// (`bottling-order-cancel`, with a reason) and the edit of the lines without TL
// (`bottling-order-edit`). Props: { orderId, user, onClose, onChanged }.
export default function OrderFlyout({ orderId, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [order, setOrder] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [mode, setMode] = useState('detail')
  const [modal, setModal] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [closing, setClosing] = useState(false)
  const controller = useRef(null)
  const keys = useRef(attemptKeys())

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    try {
      const data = await apiFetch(`/bottling/orders/${orderId}/`, { signal: request.signal })
      setOrder(data)
      setLoadError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setLoadError(bottlingErrorText(t, failure, 'bottling.order.load_failed'))
    }
  }, [orderId, t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['bottling.', 'stock.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const changed = () => {
    load()
    onChanged?.()
  }

  // a write with its Idempotency-Key (a new one after any answer); a refusal becomes its text
  const post = async (path, body, fallback) => {
    try {
      const answer = await apiFetch(path, { method: 'POST', body, idempotencyKey: keys.current.keyFor({ path, body }) })
      keys.current.settle()
      return answer
    } catch (failure) {
      keys.current.settle(failure)
      throw bottlingErrorText(t, failure, fallback)
    }
  }

  const close = async () => {
    setClosing(true)
    setActionError(null)
    try {
      await post(`/bottling/orders/${orderId}/close/`, {}, 'bottling.order.close_failed')
      addToast({ title: t('bottling.order.closed_ok', { id: orderId }), color: 'success' })
      changed()
    } catch (message) {
      setActionError(message)
    } finally {
      setClosing(false)
    }
  }

  const sign = async (run) => {
    try {
      await printSign(run)
    } catch (failure) {
      addToast({ title: bottlingErrorText(t, failure, 'bottling.lots.sign_failed'), color: 'danger' })
    }
  }

  if (mode === 'run' && order) {
    return <RunFlyout order={order} onClose={() => setMode('detail')} onSaved={changed} />
  }
  if (mode === 'ddt' && order) {
    return <DdtFlyout order={order} onClose={() => setMode('detail')} onIssued={changed} />
  }
  if (mode === 'edit' && order) {
    return (
      <OrderFormFlyout order={order} onClose={() => setMode('detail')} onSaved={(_saved, warnings) => {
        addToast({ title: t('bottling.form.saved_edit', { id: order.id }), text: warningsText(t, warnings) || undefined, color: 'success' })
        changed()
      }} />
    )
  }

  const open = order?.status === 'open'
  const live = (order?.runs || []).filter((run) => !run.reversed_at)
  const openLots = live.filter((run) => run.open)
  const expected = Number(order?.expected_liters || 0)
  const returned = Number(order?.returned_liters || 0)
  const lineColumns = [
    { field: 'format', name: t('bottling.order.format'), render: (fmt) => `${fmt.name} (${capacityText(fmt.capacity_liters)})` },
    { field: 'quantity', name: t('bottling.order.quantity'), align: 'right' },
    { field: 'liters', name: t('bottling.order.liters'), align: 'right', render: (value) => litersText(value) },
  ]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="bottling-order-title" data-test-subj="bottling-order-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiTitle size="m"><h2 id="bottling-order-title">{t('bottling.order.title', { id: orderId })}</h2></EuiTitle>
          </EuiFlexItem>
          {order && (
            <EuiFlexItem grow={false}>
              <EuiBadge color={STATUS_COLORS[order.status] ?? 'default'} data-test-subj="bottling-order-status">{t(`bottling.status.${order.status}`)}</EuiBadge>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
        {order && <EuiText size="s" color="subdued"><p>{customerLabel(order.customer)} · {formatDateTime(order.requested_at, { dateStyle: 'short' })}</p></EuiText>}
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && (
          <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="bottling-order-load-error">
            <EuiButton size="s" color="danger" iconType="refresh" onClick={load} css={target} data-test-subj="bottling-order-retry">{t('bottling.retry')}</EuiButton>
          </EuiCallOut>
        )}
        {!order && !loadError && <EuiSkeletonText lines={6} />}
        {order && (
          <>
            <EuiBasicTable
              tableCaption={t('bottling.order.lines')}
              items={order.lines}
              columns={lineColumns}
              rowProps={(line) => ({ 'data-test-subj': `bottling-order-line-${line.format.code}` })}
              responsiveBreakpoint="s"
            />
            <EuiSpacer size="s" />
            <EuiDescriptionList type="column" compressed listItems={[
              { title: t('bottling.order.expected_liters'), description: <span data-test-subj="bottling-expected-liters">{litersText(order.expected_liters)}</span> },
              { title: t('bottling.order.bottled_liters'), description: litersText(order.bottled_liters) },
              { title: t('bottling.order.returned_liters'), description: <span data-test-subj="bottling-returned-liters">{litersText(order.returned_liters)}</span> },
              { title: t('bottling.order.preferred_tank'), description: order.preferred_tank ? tankLabel(order.preferred_tank) : '—' },
              ...(order.notes ? [{ title: t('bottling.form.notes'), description: order.notes }] : []),
              ...(order.cancel_reason ? [{ title: t('bottling.order.cancel_reason'), description: order.cancel_reason }] : []),
            ]} />
            <EuiSpacer size="s" />
            <EuiProgress value={Math.min(returned, expected || returned)} max={expected || returned || 1} size="m" color="success"
              label={t('bottling.order.progress')} valueText={`${litersText(order.returned_liters)} / ${litersText(order.expected_liters)}`}
              data-test-subj="bottling-order-progress" />
            <EuiSpacer size="l" />
            <EuiTitle size="xs"><h3>{t('bottling.lots.title')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {order.runs.length === 0 && <EuiText size="s" color="subdued" data-test-subj="bottling-lots-empty"><p>{t('bottling.lots.empty')}</p></EuiText>}
            {order.runs.map((run) => (
              <EuiPanel key={run.id} hasBorder paddingSize="s" data-test-subj={`bottling-lot-row-${run.lot_code}`}>
                <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false}>
                  <EuiFlexItem grow={false}><strong data-test-subj="bottling-lot-code">{run.lot_code}</strong></EuiFlexItem>
                  <EuiFlexItem grow={false}><EuiBadge color="hollow">{run.operation}</EuiBadge></EuiFlexItem>
                  {run.is_organic && <EuiFlexItem grow={false}><EuiBadge color="success">{t('bottling.lots.organic')}</EuiBadge></EuiFlexItem>}
                  {run.certification && (
                    <EuiFlexItem grow={false}>
                      <EuiBadge color="accent" data-test-subj="bottling-lot-certification">
                        {t('bottling.lots.certified', { certification: run.certification.toUpperCase(), name: run.certification_name || '' }).trim()}
                      </EuiBadge>
                    </EuiFlexItem>
                  )}
                  {run.labelled_at && (
                    <EuiFlexItem grow={false}>
                      <EuiBadge color="success" iconType="tag" data-test-subj="bottling-lot-labelled">
                        {t('bottling.lots.labelled_on', { date: formatDateTime(run.labelled_at, { dateStyle: 'short' }) })}
                      </EuiBadge>
                    </EuiFlexItem>
                  )}
                  {run.reversed_at && <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="bottling-lot-reversed">{t('bottling.lots.reversed')}</EuiBadge></EuiFlexItem>}
                  {!run.reversed_at && !run.open && <EuiFlexItem grow={false}><EuiBadge color="success">{t('bottling.lots.returned')}</EuiBadge></EuiFlexItem>}
                </EuiFlexGroup>
                <EuiText size="xs" color="subdued">
                  <p>{t('bottling.lots.summary', {
                    date: formatDateTime(run.performed_at, { dateStyle: 'short' }), tank: tankLabel(run.tank), kg: kgText(run.bulk_kg),
                    liters: litersText(run.liters_obtained), density: densityText(run.density_implied), category: t(`bottling.categories.${run.category}`, { defaultValue: run.category }),
                  })}</p>
                </EuiText>
                <EuiSpacer size="xs" />
                <EuiText size="s">
                  <ul>
                    {run.lines.map((line) => (
                      <li key={line.format.id} data-test-subj={`bottling-lot-line-${run.lot_code}-${line.format.code}`}>
                        {t('bottling.lots.line', { format: line.format.name, units: line.units, available: line.available_units, liters: litersText(line.liters) })}
                      </li>
                    ))}
                  </ul>
                </EuiText>
                <EuiText size="xs"><p data-test-subj="bottling-lot-residual">{t('bottling.lots.residual', { liters: litersText(run.residual_liters) })}</p></EuiText>
                <EuiFlexGroup gutterSize="s" responsive={false} wrap>
                  {run.sign_available && (
                    <EuiFlexItem grow={false}>
                      <EuiButtonEmpty size="s" iconType="document" onClick={() => sign(run)} css={target} data-test-subj="bottling-run-sign">{t('bottling.lots.sign')}</EuiButtonEmpty>
                    </EuiFlexItem>
                  )}
                  {run.labellable && can(user, 'bottling.write') && (
                    <EuiFlexItem grow={false}>
                      <OnlineOnly>
                        <EuiButtonEmpty size="s" iconType="tag" onClick={() => setModal({ kind: 'labelled', run })} css={target}
                          data-test-subj="bottling-run-labelled">
                          {t('bottling.lots.label')}
                        </EuiButtonEmpty>
                      </OnlineOnly>
                    </EuiFlexItem>
                  )}
                  {run.reversible && can(user, 'stock.adjust') && (
                    <EuiFlexItem grow={false}>
                      <OnlineOnly>
                        <EuiButtonEmpty size="s" color="danger" iconType="editorUndo" onClick={() => setModal({ kind: 'reverse', run })} css={target}
                          data-test-subj="bottling-run-reverse">
                          {t('bottling.lots.reverse')}
                        </EuiButtonEmpty>
                      </OnlineOnly>
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
              </EuiPanel>
            ))}
            {actionError && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="danger" iconType="error" title={actionError} data-test-subj="bottling-order-action-error" />
              </>
            )}
          </>
        )}
      </EuiFlyoutBody>
      {order && (
        <EuiFlyoutFooter>
          <EuiFlexGroup gutterSize="s" wrap responsive={false} justifyContent="flexEnd">
            {open && order.can_edit_lines && can(user, 'bottling.write') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly><EuiButtonEmpty iconType="pencil" onClick={() => setMode('edit')} css={target} data-test-subj="bottling-order-edit">{t('bottling.order.edit')}</EuiButtonEmpty></OnlineOnly>
              </EuiFlexItem>
            )}
            {open && live.length === 0 && can(user, 'bottling.write') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly><EuiButtonEmpty color="danger" onClick={() => setModal({ kind: 'cancel' })} css={target} data-test-subj="bottling-order-cancel">{t('bottling.order.cancel')}</EuiButtonEmpty></OnlineOnly>
              </EuiFlexItem>
            )}
            {open && live.length > 0 && can(user, 'bottling.write') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly><EuiButton onClick={close} isLoading={closing} css={target} data-test-subj="bottling-order-close">{t('bottling.order.close')}</EuiButton></OnlineOnly>
              </EuiFlexItem>
            )}
            {openLots.length > 0 && can(user, 'ddt.issue') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly><EuiButton iconType="exportAction" onClick={() => setMode('ddt')} css={target} data-test-subj="ddt-new">{t('bottling.ddt.new')}</EuiButton></OnlineOnly>
              </EuiFlexItem>
            )}
            {open && can(user, 'bottling.write') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly><EuiButton fill iconType="plusInCircle" onClick={() => setMode('run')} css={target} data-test-subj="bottling-run-new">{t('bottling.run.new')}</EuiButton></OnlineOnly>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        </EuiFlyoutFooter>
      )}
      {modal?.kind === 'cancel' && (
        <ReasonModal subject="bottling-order-cancel" title={t('bottling.order.cancel_title', { id: orderId })} message={t('bottling.order.cancel_text')}
          confirmText={t('bottling.order.cancel')} onClose={() => setModal(null)}
          onConfirm={async (reason) => {
            await post(`/bottling/orders/${orderId}/cancel/`, { reason }, 'bottling.order.cancel_failed')
            setModal(null)
            addToast({ title: t('bottling.order.cancelled_ok', { id: orderId }), color: 'success' })
            changed()
          }} />
      )}
      {modal?.kind === 'labelled' && (
        <LabelledModal run={modal.run} onClose={() => setModal(null)} onDone={() => {
          addToast({ title: t('bottling.lots.labelled_ok', { lot: modal.run.lot_code }), color: 'success' })
          setModal(null)
          changed()
        }} />
      )}
      {modal?.kind === 'reverse' && (
        <ReasonModal subject="bottling-run-reverse" title={t('bottling.lots.reverse_title', { lot: modal.run.lot_code })} message={t('bottling.lots.reverse_text')}
          confirmText={t('bottling.lots.reverse')} onClose={() => setModal(null)}
          onConfirm={async (reason) => {
            await post(`/bottling/runs/${modal.run.id}/reverse/`, { reason }, 'bottling.lots.reverse_failed')
            addToast({ title: t('bottling.lots.reversed_ok', { lot: modal.run.lot_code }), color: 'success' })
            setModal(null)
            changed()
          }} />
      )}
    </EuiFlyout>
  )
}

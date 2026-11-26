import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiDescriptionList,
  EuiFieldNumber,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatDateTime, formatKg, formatLiters, formatNumber, formatPercent, toNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { partitaOwnerText } from '../purchases/purchasesModel'
import { CORRECTION_REASON, batchKg, complianceErrorText, correctionPreview, reasonState } from './complianceModel'
import { reloadPendingCorrections } from './pendingCorrections'

const STATUS_COLOR = { pending: 'warning', applied: 'success', rejected: 'danger', cancelled: 'default' }

// The correction of the measured oil of one milling (docs/specs/amministrazione-sian-pacchetti.md
// §3.3 "Correzione dell'olio misurato", §3.5): the current values, the corrected value in L or kg
// with a reason, the deviation previewed here (the server computes the real one with the batch's
// density), the pending correction with its approval, rejection or cancellation, and the history.
// Online only, no undo: a correction is corrected by another correction. `onClose(changed)`.
// Domain review of wave E: the four eyes look at the step and at the deviation from the oil
// measured at the completion (A2, `cumulative_deviation_percent` from the first applied
// correction's `baseline_kg`), and a correction across the fascicolo threshold of a producer
// without one always waits for them (A3, `crosses_fascicolo_threshold`, shown on the pending one).
// `initial` ({ unit, value }): the oil typed in the queue's edit, refused because the oil is
// locked after the completion (A4), carried over here.
export default function OilCorrectionFlyout({ ticket, user, onClose, initial = null }) {
  const { t } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const big = touch || layout === 'phone'
  const target = big ? TOUCH_TARGET : undefined
  const batch = ticket.batch || {}
  const canCorrect = can(user, 'oil.correct')

  const [history, setHistory] = useState(null)
  const [fourEyes, setFourEyes] = useState(undefined)
  const [loadError, setLoadError] = useState('')
  const [unit, setUnit] = useState(initial?.unit === 'kg' || (!initial && batch.oil_measured_unit === 'kg') ? 'kg' : 'l')
  const [value, setValue] = useState(initial?.value ?? '')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(null) // { color, text }
  const [rejecting, setRejecting] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [changed, setChanged] = useState(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(`/oil-corrections/?batch_id=${batch.id}&page_size=50`)
      setHistory(Array.isArray(data) ? data : (data?.results ?? []))
    } catch (loadFailure) {
      setLoadError(complianceErrorText(t, loadFailure, 'compliance.correction.load_failed'))
    }
  }, [batch.id, t])

  useEffect(() => {
    load()
    apiFetch('/admin-policy/compliance/')
      .then((policy) => setFourEyes(policy?.oil_correction_four_eyes_percent ?? null))
      .catch(() => setFourEyes(undefined))
  }, [load])

  const pending = history?.find((item) => item.status === 'pending') ?? null
  const density = toNumber(batch.oil_density_kg_per_l) || 0.916
  const beforeKg = batchKg(batch, density)
  const preview = correctionPreview({ value, unit, density, beforeKg })
  // A2: the oil measured at the completion, from the first applied correction (else the oil now)
  const firstApplied = (history || []).filter((item) => item.status === 'applied').sort((a, b) => a.id - b.id)[0]
  const baselineKg = toNumber(firstApplied?.baseline_kg ?? firstApplied?.before_kg) || beforeKg
  const cumulative = preview && baselineKg > 0 ? correctionPreview({ value, unit, density, beforeKg: baselineKg })?.deviation : null
  const reasonCheck = reasonState(reason, CORRECTION_REASON)
  const reasonInvalid = touched && reasonCheck !== 'ok'
  const valueInvalid = touched && !preview
  const worst = Math.max(preview?.deviation ?? 0, cumulative ?? 0)
  const needsSecond = preview && fourEyes != null && worst > toNumber(fourEyes)

  const done = (text, color = 'success') => {
    setNotice({ text, color })
    setChanged(true)
    reloadPendingCorrections()
    load()
  }

  const submit = async () => {
    setTouched(true)
    if (!preview || reasonCheck !== 'ok') return
    setBusy(true)
    setError('')
    try {
      const body = { reason: reason.trim(), ...(unit === 'kg' ? { oil_kg: String(value).replace(',', '.') } : { oil_liters: String(value).replace(',', '.') }) }
      const data = await apiFetch(`/milling-batches/${batch.id}/oil-corrections/`, { method: 'POST', body })
      setValue('')
      setReason('')
      setTouched(false)
      if (data?.applied) {
        reloadPendingCorrections()
        onClose(true, data)
        return
      }
      done(t('compliance.correction.requested'), 'warning')
    } catch (submitError) {
      setError(complianceErrorText(t, submitError, 'compliance.correction.failed'))
    } finally {
      setBusy(false)
    }
  }

  const decide = async (action, body) => {
    setBusy(true)
    setError('')
    try {
      const data = await apiFetch(`/oil-corrections/${pending.id}/${action}/`, { method: 'POST', body: body || {} })
      if (action === 'approve') {
        reloadPendingCorrections()
        onClose(true, data)
        return
      }
      setRejecting(false)
      setRejectReason('')
      done(t(`compliance.correction.${action === 'reject' ? 'rejected' : 'cancelled'}`), 'primary')
    } catch (decideError) {
      setError(complianceErrorText(t, decideError, 'compliance.correction.failed'))
    } finally {
      setBusy(false)
    }
  }

  const amount = (kg, liters) => `${formatLiters(liters)} · ${formatKg(kg)}`
  const rejectCheck = reasonState(rejectReason, CORRECTION_REASON)
  const columns = [
    { field: 'requested_at', name: t('compliance.correction.when'), render: (when) => formatDateTime(when) },
    { field: 'before_liters', name: t('compliance.correction.before'), render: (_v, item) => amount(item.before_kg, item.before_liters) },
    { field: 'after_liters', name: t('compliance.correction.after'), render: (_v, item) => amount(item.after_kg, item.after_liters) },
    { field: 'deviation_percent', name: t('compliance.correction.deviation'), render: (deviation) => formatPercent(deviation, 2) },
    {
      field: 'cumulative_deviation_percent',
      name: t('compliance.correction.cumulative_short'),
      render: (deviation, item) => (
        <span data-test-subj={`oilcorr-history-cumulative-${item.id}`}>
          {deviation != null ? formatPercent(deviation, 2) : '—'}
          {item.crosses_fascicolo_threshold ? ` · ${t('compliance.correction.crosses_short')}` : ''}
        </span>
      ),
    },
    {
      field: 'status',
      name: t('compliance.correction.status_label'),
      render: (state, item) => <EuiBadge color={STATUS_COLOR[state] ?? 'default'} data-test-subj={`oilcorr-history-status-${item.id}`}>{t(`compliance.correction.status.${state}`)}</EuiBadge>,
    },
    {
      field: 'requested_by_username',
      name: t('compliance.correction.by'),
      render: (requester, item) => (item.decided_by_username && item.decided_by_username !== requester ? `${requester} → ${item.decided_by_username}` : requester),
    },
    { field: 'reason', name: t('compliance.correction.reason'), truncateText: true },
  ]

  return (
    <EuiFlyout onClose={() => onClose(changed)} size={big ? '100%' : 'm'} maxWidth={big ? false : undefined} ownFocus
      aria-labelledby="oilcorr-flyout-title" data-test-subj="oilcorr-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="oilcorr-flyout-title">{t('compliance.correction.title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued">
          {t('compliance.correction.subtitle', { number: ticket.queue_number, customer: partitaOwnerText(t, ticket, '') })}
        </EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiDescriptionList type="column" compressed data-test-subj="oilcorr-current" listItems={[
          { title: t('compliance.correction.current'), description: amount(beforeKg, batch.oil_liters) },
          { title: t('compliance.correction.measured_unit'), description: batch.oil_measured_unit === 'kg' ? 'kg' : 'L' },
          { title: t('compliance.correction.density'), description: formatNumber(density, { minimumFractionDigits: 4, maximumFractionDigits: 4 }) },
        ]} />
        <EuiSpacer size="m" />
        {notice && (
          <>
            <EuiCallOut color={notice.color} iconType="check" title={notice.text} size="s" data-test-subj="oilcorr-notice" />
            <EuiSpacer size="m" />
          </>
        )}
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" title={error} size="s" data-test-subj="oilcorr-error" />
            <EuiSpacer size="m" />
          </>
        )}
        {loadError && <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="oilcorr-load-error" />}
        {!loadError && history === null && <EuiLoadingSpinner size="l" data-test-subj="oilcorr-loading" />}

        {pending && (
          <>
            <EuiCallOut color="warning" iconType="clock" title={t('compliance.correction.pending_title')} data-test-subj="oilcorr-pending">
              <p>
                {t('compliance.correction.pending_body', {
                  before: amount(pending.before_kg, pending.before_liters), after: amount(pending.after_kg, pending.after_liters),
                  deviation: formatPercent(pending.deviation_percent, 2), user: pending.requested_by_username,
                })}
              </p>
              <p><em>{pending.reason}</em></p>
              {pending.cumulative_deviation_percent != null && pending.cumulative_deviation_percent !== pending.deviation_percent && (
                <p data-test-subj="oilcorr-pending-cumulative">
                  {t('compliance.correction.cumulative', { deviation: formatPercent(pending.cumulative_deviation_percent, 2) })}
                </p>
              )}
              {pending.crosses_fascicolo_threshold && (
                <p data-test-subj="oilcorr-crosses-threshold"><strong>{t('compliance.correction.crosses_threshold')}</strong></p>
              )}
              {rejecting ? (
                <>
                  <EuiFormRow label={t('compliance.correction.reject_reason')} helpText={t('compliance.no_personal_data')}
                    isInvalid={rejectReason !== '' && rejectCheck !== 'ok'}
                    error={rejectReason !== '' && rejectCheck !== 'ok' ? t(`compliance.reason_${rejectCheck === 'empty' ? 'short' : rejectCheck}`, CORRECTION_REASON) : undefined}
                    fullWidth>
                    <EuiTextArea value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} rows={2} fullWidth
                      data-test-subj="oilcorr-reject-reason" />
                  </EuiFormRow>
                  <EuiSpacer size="s" />
                  <EuiFlexGroup gutterSize="s" responsive={false} wrap>
                    <EuiFlexItem grow={false}>
                      <EuiButton color="danger" size="s" isLoading={busy} isDisabled={rejectCheck !== 'ok'} css={target}
                        onClick={() => decide('reject', { reason: rejectReason.trim() })} data-test-subj="oilcorr-reject-confirm">
                        {t('compliance.correction.reject')}
                      </EuiButton>
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <EuiButtonEmpty size="s" onClick={() => setRejecting(false)} css={target} data-test-subj="oilcorr-reject-cancel">
                        {t('compliance.correction.back')}
                      </EuiButtonEmpty>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                </>
              ) : (
                <EuiFlexGroup gutterSize="s" responsive={false} wrap>
                  {pending.can_approve && (
                    <EuiFlexItem grow={false}>
                      <OnlineOnly>
                        <EuiButton fill size="s" isLoading={busy} onClick={() => decide('approve')} css={target} data-test-subj="oilcorr-approve">
                          {t('compliance.correction.approve')}
                        </EuiButton>
                      </OnlineOnly>
                    </EuiFlexItem>
                  )}
                  {pending.can_approve && (
                    <EuiFlexItem grow={false}>
                      <EuiButton color="danger" size="s" isDisabled={busy} onClick={() => setRejecting(true)} css={target} data-test-subj="oilcorr-reject">
                        {t('compliance.correction.reject')}
                      </EuiButton>
                    </EuiFlexItem>
                  )}
                  {pending.can_cancel && (
                    <EuiFlexItem grow={false}>
                      <EuiButtonEmpty size="s" isDisabled={busy} onClick={() => decide('cancel')} css={target} data-test-subj="oilcorr-cancel">
                        {t('compliance.correction.cancel')}
                      </EuiButtonEmpty>
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
              )}
              {!pending.can_approve && !pending.can_cancel && (
                <EuiText size="xs" color="subdued"><p>{t('compliance.correction.pending_other')}</p></EuiText>
              )}
            </EuiCallOut>
            <EuiSpacer size="m" />
          </>
        )}

        {history !== null && !pending && canCorrect && (
          <>
            <EuiFormRow label={t('compliance.correction.unit')} fullWidth>
              <EuiButtonGroup
                legend={t('compliance.correction.unit')}
                options={[
                  { id: 'l', label: 'L', 'data-test-subj': 'oilcorr-unit-l' },
                  { id: 'kg', label: 'kg', 'data-test-subj': 'oilcorr-unit-kg' },
                ]}
                idSelected={unit}
                onChange={(id) => setUnit(id)}
                buttonSize={big ? 'm' : 's'}
                data-test-subj="oilcorr-unit"
              />
            </EuiFormRow>
            <EuiFormRow label={t('compliance.correction.value', { unit: unit === 'kg' ? 'kg' : 'L' })} isInvalid={valueInvalid}
              error={valueInvalid ? t('compliance.correction.value_invalid') : undefined} fullWidth>
              <EuiFieldNumber value={value} min={0} step={0.01} onChange={(event) => setValue(event.target.value)} isInvalid={valueInvalid}
                fullWidth data-test-subj="oilcorr-value" />
            </EuiFormRow>
            <EuiText size="s" data-test-subj="oilcorr-deviation">
              <p>
                {preview
                  ? t('compliance.correction.preview', {
                    amount: amount(preview.kg, preview.liters),
                    deviation: preview.deviation != null ? formatPercent(preview.deviation, 2) : '—',
                  })
                  : t('compliance.correction.preview_empty')}
                {preview && cumulative != null && firstApplied
                  ? ` ${t('compliance.correction.cumulative', { deviation: formatPercent(cumulative, 2) })}`
                  : ''}
                {needsSecond ? ` ${t('compliance.correction.needs_second', { threshold: formatPercent(fourEyes, 2) })}` : ''}
              </p>
            </EuiText>
            <EuiSpacer size="s" />
            <EuiFormRow label={t('compliance.correction.reason')} helpText={t('compliance.no_personal_data')} isInvalid={reasonInvalid}
              error={reasonInvalid ? t(`compliance.reason_${reasonCheck === 'empty' ? 'short' : reasonCheck}`, CORRECTION_REASON) : undefined} fullWidth>
              <EuiTextArea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} fullWidth isInvalid={reasonInvalid}
                data-test-subj="oilcorr-reason" />
            </EuiFormRow>
            <EuiSpacer size="s" />
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={submit} css={target} data-test-subj="oilcorr-submit">
                {t('compliance.correction.submit')}
              </EuiButton>
            </OnlineOnly>
            <EuiSpacer size="l" />
          </>
        )}

        {history !== null && (
          <>
            <EuiTitle size="xs"><h3>{t('compliance.correction.history')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            <div data-test-subj="oilcorr-history">
              <EuiBasicTable
                items={history}
                columns={columns}
                rowProps={(item) => ({ 'data-test-subj': `oilcorr-history-row-${item.id}` })}
                noItemsMessage={t('compliance.correction.history_empty')}
                tableCaption={t('compliance.correction.history')}
              />
            </div>
          </>
        )}
      </EuiFlyoutBody>
    </EuiFlyout>
  )
}

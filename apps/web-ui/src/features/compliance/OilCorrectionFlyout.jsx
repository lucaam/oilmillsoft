import { useCallback, useEffect, useState } from 'react'
import { Button, Group, Loader, Paper, SimpleGrid, Stack, Text, Textarea, Title } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { apiDecimal, formatDateTime, formatNumber, formatPercent, toNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import { partitaOwnerText } from '../purchases/purchasesModel'
import { kgText, litersText } from '../stock/stockFormat'
import { CORRECTION_REASON, batchKg, complianceErrorText, correctionPreview, reasonState } from './complianceModel'
import { reloadPendingCorrections } from './pendingCorrections'

const STATUS_TONE = { pending: 'warning', applied: 'success', rejected: 'danger', cancelled: 'neutral' }

// The correction of the measured oil of one milling: the current values, the corrected value in
// L or kg with a reason, the deviation previewed here (the server computes the real one with the
// batch's density), the pending correction with its approval, rejection or cancellation, and the
// history. Online only, no undo: a correction is corrected by another one. `onClose(changed)`.
// The four eyes look at the step and at the deviation from the oil measured at the completion
// (`cumulative_deviation_percent`, from the first applied correction's `baseline_kg`).
// `initial` ({ unit, value }): the oil typed in the queue's edit, refused because the oil is
// locked after the completion, carried over here.
export default function OilCorrectionFlyout({ ticket, user, onClose, initial = null }) {
  const { t } = useTranslation()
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
    // without the policy the preview does not say whether a second approval is needed
    apiFetch('/admin-policy/compliance/')
      .then((policy) => setFourEyes(policy?.oil_correction_four_eyes_percent ?? null))
      .catch(() => setFourEyes(undefined))
  }, [load])

  const pending = history?.find((item) => item.status === 'pending') ?? null
  const density = toNumber(batch.oil_density_kg_per_l) || 0.916
  const beforeKg = batchKg(batch, density)
  const preview = correctionPreview({ value, unit, density, beforeKg })
  // the oil measured at the completion, from the first applied correction (else the oil now)
  const firstApplied = (history || []).filter((item) => item.status === 'applied').sort((a, b) => a.id - b.id)[0]
  const baselineKg = toNumber(firstApplied?.baseline_kg ?? firstApplied?.before_kg) || beforeKg
  const cumulative = preview && baselineKg > 0 ? correctionPreview({ value, unit, density, beforeKg: baselineKg })?.deviation : null
  const reasonCheck = reasonState(reason, CORRECTION_REASON)
  const reasonInvalid = touched && reasonCheck !== 'ok'
  const valueInvalid = touched && !preview
  const worst = Math.max(preview?.deviation ?? 0, cumulative ?? 0)
  const needsSecond = preview && fourEyes != null && worst > toNumber(fourEyes)
  const reasonError = (check) => t(`compliance.reason_${check === 'empty' ? 'short' : check}`, CORRECTION_REASON)

  const done = (show, text) => {
    show(text, null, { 'data-test-subj': 'oilcorr-notice' })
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
      const body = { reason: reason.trim(), ...(unit === 'kg' ? { oil_kg: apiDecimal(value) } : { oil_liters: apiDecimal(value) }) }
      const data = await apiFetch(`/milling-batches/${batch.id}/oil-corrections/`, { method: 'POST', body })
      setValue('')
      setReason('')
      setTouched(false)
      if (data?.applied) {
        reloadPendingCorrections()
        onClose(true, data)
        return
      }
      done(notify.warning, t('compliance.correction.requested'))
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
      done(notify.info, t(`compliance.correction.${action === 'reject' ? 'rejected' : 'cancelled'}`))
    } catch (decideError) {
      setError(complianceErrorText(t, decideError, 'compliance.correction.failed'))
    } finally {
      setBusy(false)
    }
  }

  // two decimals, as the queue card and the tanks write the oil
  const amount = (kg, liters) => `${litersText(liters)} · ${kgText(kg)}`
  // in the history the kg go under the litres, each on one line: the table fits the drawer
  const amountCell = (kg, liters) => (
    <Stack gap={0} align="flex-end">
      <span>{litersText(liters)}</span>
      <Text component="span" size="xs" c="dimmed">{kgText(kg)}</Text>
    </Stack>
  )
  const rejectCheck = reasonState(rejectReason, CORRECTION_REASON)
  const columns = [
    { field: 'requested_at', name: t('compliance.correction.when'), dataType: 'date', render: (when) => formatDateTime(when) },
    { field: 'before_liters', name: t('compliance.correction.before'), align: 'right', render: (_v, item) => amountCell(item.before_kg, item.before_liters) },
    { field: 'after_liters', name: t('compliance.correction.after'), align: 'right', render: (_v, item) => amountCell(item.after_kg, item.after_liters) },
    { field: 'deviation_percent', name: t('compliance.correction.deviation'), align: 'right', render: (deviation) => formatPercent(deviation, 2) },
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
      render: (state, item) => (
        <StatusBadge tone={STATUS_TONE[state] ?? 'neutral'} data-test-subj={`oilcorr-history-status-${item.id}`}>{t(`compliance.correction.status.${state}`)}</StatusBadge>
      ),
    },
    {
      field: 'requested_by_username',
      name: t('compliance.correction.by'),
      render: (requester, item) => (item.decided_by_username && item.decided_by_username !== requester ? `${requester} → ${item.decided_by_username}` : requester),
    },
    { field: 'reason', name: t('compliance.correction.reason') }, // wraps: read whole, up to 300 characters
  ]
  const current = [
    [t('compliance.correction.current'), amount(beforeKg, batch.oil_liters)],
    [t('compliance.correction.measured_unit'), batch.oil_measured_unit === 'kg' ? 'kg' : 'L'],
    [t('compliance.correction.density'), formatNumber(density, { minimumFractionDigits: 4, maximumFractionDigits: 4 })],
  ]

  return (
    <FormDrawer
      title={t('compliance.correction.title')}
      subtitle={t('compliance.correction.subtitle', { number: ticket.queue_number, customer: partitaOwnerText(t, ticket, '') })}
      size="xl"
      onClose={() => onClose(changed)}
      data-test-subj="oilcorr-flyout"
    >
      <SimpleGrid component="dl" cols={3} spacing="sm" m={0} data-test-subj="oilcorr-current">
        {current.map(([label, text]) => (
          <div key={label}>
            <Text component="dt" size="xs" c="dimmed">{label}</Text>
            <Text component="dd" size="sm" fw={500} m={0}>{text}</Text>
          </div>
        ))}
      </SimpleGrid>
      <ErrorAlert error={error} data-test-subj="oilcorr-error" />
      <ErrorAlert error={loadError} data-test-subj="oilcorr-load-error" />
      {!loadError && history === null && <Loader size="md" data-test-subj="oilcorr-loading" />}

      {pending && (
        <Paper withBorder p="md" data-test-subj="oilcorr-pending">
          <Stack gap="sm">
            <Group gap="xs">
              <StatusBadge tone="warning">{t('compliance.correction.status.pending')}</StatusBadge>
              <Text fw={600}>{t('compliance.correction.pending_title')}</Text>
            </Group>
            <Text size="sm">
              {t('compliance.correction.pending_body', {
                before: amount(pending.before_kg, pending.before_liters), after: amount(pending.after_kg, pending.after_liters),
                deviation: formatPercent(pending.deviation_percent, 2), user: pending.requested_by_username,
              })}
            </Text>
            <Text size="sm" fs="italic">{pending.reason}</Text>
            {pending.cumulative_deviation_percent != null && pending.cumulative_deviation_percent !== pending.deviation_percent && (
              <Text size="sm" data-test-subj="oilcorr-pending-cumulative">
                {t('compliance.correction.cumulative', { deviation: formatPercent(pending.cumulative_deviation_percent, 2) })}
              </Text>
            )}
            {pending.crosses_fascicolo_threshold && (
              <Text size="sm" fw={700} data-test-subj="oilcorr-crosses-threshold">{t('compliance.correction.crosses_threshold')}</Text>
            )}
            {rejecting ? (
              <>
                <Textarea
                  label={t('compliance.correction.reject_reason')}
                  description={t('compliance.no_personal_data')}
                  value={rejectReason}
                  onChange={(event) => setRejectReason(event.currentTarget.value)}
                  error={rejectReason !== '' && rejectCheck !== 'ok' ? reasonError(rejectCheck) : undefined}
                  autosize
                  minRows={2}
                  data-test-subj="oilcorr-reject-reason"
                />
                <Group gap="sm">
                  <Button variant="filled" color="red" loading={busy} disabled={rejectCheck !== 'ok'}
                    onClick={() => decide('reject', { reason: rejectReason.trim() })} data-test-subj="oilcorr-reject-confirm">
                    {t('compliance.correction.reject')}
                  </Button>
                  <Button variant="default" onClick={() => setRejecting(false)} data-test-subj="oilcorr-reject-cancel">
                    {t('compliance.correction.back')}
                  </Button>
                </Group>
              </>
            ) : (
              <Group gap="sm">
                {pending.can_approve && (
                  <OnlineOnly>
                    <Button variant="filled" loading={busy} onClick={() => decide('approve')} data-test-subj="oilcorr-approve">
                      {t('compliance.correction.approve')}
                    </Button>
                  </OnlineOnly>
                )}
                {pending.can_approve && (
                  <Button color="red" variant="light" disabled={busy} onClick={() => setRejecting(true)} data-test-subj="oilcorr-reject">
                    {t('compliance.correction.reject')}
                  </Button>
                )}
                {pending.can_cancel && (
                  <Button variant="default" disabled={busy} onClick={() => decide('cancel')} data-test-subj="oilcorr-cancel">
                    {t('compliance.correction.cancel')}
                  </Button>
                )}
              </Group>
            )}
            {!pending.can_approve && !pending.can_cancel && (
              <Text size="xs" c="dimmed">{t('compliance.correction.pending_other')}</Text>
            )}
          </Stack>
        </Paper>
      )}

      {history !== null && !pending && canCorrect && (
        <Stack gap="sm">
          <div>
            <Text component="div" size="sm" fw={500} mb={4}>{t('compliance.correction.unit')}</Text>
            <Button.Group data-test-subj="oilcorr-unit">
              {[['l', 'L'], ['kg', 'kg']].map(([id, label]) => (
                <Button key={id} variant={unit === id ? 'light' : 'default'} aria-pressed={unit === id} onClick={() => setUnit(id)} data-test-subj={`oilcorr-unit-${id}`}>
                  {label}
                </Button>
              ))}
            </Button.Group>
          </div>
          <DecimalInput
            label={t('compliance.correction.value', { unit: unit === 'kg' ? 'kg' : 'L' })}
            value={value}
            onChange={setValue}
            unit={unit === 'kg' ? 'kg' : 'L'}
            error={valueInvalid ? t('compliance.correction.value_invalid') : undefined}
            data-test-subj="oilcorr-value"
          />
          <Text size="sm" data-test-subj="oilcorr-deviation">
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
          </Text>
          <Textarea
            label={t('compliance.correction.reason')}
            description={t('compliance.no_personal_data')}
            value={reason}
            onChange={(event) => setReason(event.currentTarget.value)}
            error={reasonInvalid ? reasonError(reasonCheck) : undefined}
            autosize
            minRows={3}
            data-test-subj="oilcorr-reason"
          />
          <Group>
            <OnlineOnly>
              <Button variant="filled" loading={busy} onClick={submit} data-test-subj="oilcorr-submit">
                {t('compliance.correction.submit')}
              </Button>
            </OnlineOnly>
          </Group>
        </Stack>
      )}

      {history !== null && (
        <Stack gap="xs" data-test-subj="oilcorr-history">
          <Title order={3} size="h5">{t('compliance.correction.history')}</Title>
          <DataTable
            items={history}
            columns={columns}
            searchable={false}
            caption={t('compliance.correction.history')}
            rowProps={(item) => ({ 'data-test-subj': `oilcorr-history-row-${item.id}` })}
            noItemsMessage={t('compliance.correction.history_empty')}
          />
        </Stack>
      )}
    </FormDrawer>
  )
}

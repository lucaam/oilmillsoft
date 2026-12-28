import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Checkbox, Loader, NativeSelect, Stack, Text, Textarea } from '@mantine/core'
import { IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react'
import { fetchAll } from '../../lib/api'
import { ErrorAlert } from '../../ui'
import { REASON_MAX, REASON_MIN, analysisHint, categoryLabel, codeText, paths, reasonState } from './qualityApi'

export const EMPTY_QUALITY = Object.freeze({ analysisId: '', acknowledge: [], overrideReason: '' })

// The analyses a classification of (tank, owner) may rest on: not voided, of a sample of that tank
// and owner (the mill: owner=mill).
export function analysesQuery(tankId, customerId) {
  const query = new URLSearchParams({ tank_id: String(tankId), usable: 'true' })
  if (customerId) query.set('customer_id', String(customerId))
  else query.set('owner', 'mill')
  return query
}

// The warnings of a 409 confirmation_required still to confirm with `value`: a code not
// acknowledged, or a reason missing where one requires it. [] when the request may go again.
export function pendingConfirmations(warnings, value) {
  const missing = (warnings ?? []).filter((warning) => !value.acknowledge.includes(warning.code))
  const needsReason = (warnings ?? []).some((warning) => warning.reason_required)
  return needsReason && reasonState(value.overrideReason) !== 'ok' ? [...missing, { code: 'override_reason' }] : missing
}

// The quality part of "Classifica olio" (SianClassifyFlyout): the analysis the classification
// rests on (its reference fills the classification's and its test report is the document of the
// T10/O0), a hint when the analysis does not prove the category chosen (the server refuses it),
// when only chemical parameters are missing (a confirmation with a reason) or when it is below the
// proposal; after a 409 confirmation_required the warnings to confirm and, when one asks it, the
// reason of the confirmation (10-300 characters, in the audit).
// Props: { tankId, customerId (null: the mill), categoryTo, value: {analysisId, acknowledge,
//          overrideReason}, onChange(value), confirmation: [warnings] | null, error }
export default function ClassificationQualitySection({ tankId, customerId, categoryTo, value, onChange, confirmation = null, error = '' }) {
  const { t } = useTranslation()
  const [analyses, setAnalyses] = useState([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const ready = Boolean(tankId) && customerId !== undefined

  useEffect(() => {
    if (!ready) {
      setAnalyses([])
      return undefined
    }
    const controller = new AbortController()
    setLoading(true)
    fetchAll(`${paths.analyses}?${analysesQuery(tankId, customerId)}`, { signal: controller.signal, pageSize: 50 })
      .then((items) => {
        setAnalyses(Array.isArray(items) ? items : [])
        setLoadError('')
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') setLoadError(t('quality.classification.load_failed'))
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [ready, tankId, customerId, t])

  const selected = useMemo(() => analyses.find((item) => String(item.id) === String(value.analysisId)) ?? null, [analyses, value.analysisId])
  const proposed = selected?.proposed_category ?? null
  const hint = analysisHint(selected, categoryTo)
  const needsReason = (confirmation ?? []).some((warning) => warning.reason_required)
  const reasonInvalid = value.overrideReason.length > 0 && reasonState(value.overrideReason) !== 'ok'
  const toggle = (code) => (event) => onChange({
    ...value, acknowledge: event.currentTarget.checked ? [...new Set([...value.acknowledge, code])] : value.acknowledge.filter((item) => item !== code),
  })

  return (
    <Stack gap="sm" data-test-subj="sian-classify-quality">
      <NativeSelect
        label={t('quality.classification.analysis')}
        description={t('quality.classification.analysis_help')}
        value={value.analysisId}
        disabled={!ready}
        rightSection={loading ? <Loader size="xs" /> : undefined}
        onChange={(event) => onChange({ ...EMPTY_QUALITY, analysisId: event.currentTarget.value })}
        data={[{ value: '', label: t('quality.classification.no_analysis') }, ...analyses.map((item) => ({
          value: String(item.id),
          label: t('quality.classification.analysis_option', { number: item.report_number, day: item.report_date, sample: item.sample.code,
            category: categoryLabel(item.proposed_category, t) }),
        }))]}
        error={error || loadError || null}
        data-test-subj="sian-classify-analysis-id"
      />
      {hint === 'refused' && (
        <ErrorAlert error={t('quality.classification.above', { category: categoryLabel(proposed, t) })} data-test-subj="sian-classify-analysis-above" />
      )}
      {hint === 'parameters' && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />} data-test-subj="sian-classify-analysis-parameters"
          title={t('quality.classification.parameters_missing', { category: categoryLabel(categoryTo, t) })} />
      )}
      {hint === 'below' && (
        <Alert color="blue" icon={<IconInfoCircle size={18} />} data-test-subj="sian-classify-analysis-below"
          title={t('quality.classification.below', { category: categoryLabel(proposed, t) })} />
      )}
      {confirmation && confirmation.length > 0 && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />} title={t('quality.classification.confirm_title')} data-test-subj="sian-classify-confirmation">
          <Stack gap="xs">
            <Text size="sm">{t('quality.classification.confirm_help')}</Text>
            {confirmation.map((warning) => (
              <Checkbox key={warning.code} label={codeText(warning.code, warning)} checked={value.acknowledge.includes(warning.code)}
                onChange={toggle(warning.code)} data-test-subj={`sian-classify-ack-${warning.code}`} />
            ))}
            {needsReason && (
              <Textarea
                label={t('quality.classification.override_reason')}
                description={t('quality.classification.override_help', { min: REASON_MIN, max: REASON_MAX })}
                autosize
                minRows={2}
                maxLength={REASON_MAX}
                value={value.overrideReason}
                error={reasonInvalid}
                onChange={(event) => onChange({ ...value, overrideReason: event.currentTarget.value })}
                data-test-subj="sian-classify-override-reason"
              />
            )}
          </Stack>
        </Alert>
      )}
    </Stack>
  )
}

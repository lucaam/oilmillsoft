import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiCallOut,
  EuiCheckbox,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { fetchAll } from '../../lib/api'
import { REASON_MAX, REASON_MIN, categoryLabel, codeText, paths, reasonState } from './qualityApi'

const RANK = Object.freeze({ lampante: 1, virgin: 2, evo: 3 })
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

// The quality part of "Classifica olio" (SianClassifyFlyout; parere-ondata-g.md §1.2-§1.4, owner
// WG-Q): the analysis the classification rests on (`sian-classify-analysis-id`, the usable analyses
// of the tank and owner with the category each proposes; its reference fills the classification's
// and its test report is the document of the T10/O0), a hint when the category chosen is above the
// proposal (`sian-classify-analysis-above`: the server refuses it, analysis_does_not_support) or
// below it; after a 409 confirmation_required the warnings to confirm (`sian-classify-ack-<code>`)
// and, when one asks it, the reason of the confirmation (`sian-classify-override-reason`, 10-300
// characters, in the audit `quality.override`).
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
  const above = selected && (!proposed || RANK[categoryTo] > RANK[proposed])
  const below = selected && proposed && RANK[categoryTo] < RANK[proposed]
  const needsReason = (confirmation ?? []).some((warning) => warning.reason_required)
  const reasonInvalid = value.overrideReason.length > 0 && reasonState(value.overrideReason) !== 'ok'
  const toggle = (code) => (event) => onChange({
    ...value, acknowledge: event.target.checked ? [...new Set([...value.acknowledge, code])] : value.acknowledge.filter((item) => item !== code),
  })

  return (
    <div data-test-subj="sian-classify-quality">
      <EuiFormRow fullWidth label={t('quality.classification.analysis')} helpText={t('quality.classification.analysis_help')}
        isInvalid={Boolean(error) || Boolean(loadError)} error={error || loadError || undefined}>
        <EuiSelect fullWidth value={value.analysisId} isLoading={loading} isDisabled={!ready}
          onChange={(event) => onChange({ ...EMPTY_QUALITY, analysisId: event.target.value })}
          options={[{ value: '', text: t('quality.classification.no_analysis') }, ...analyses.map((item) => ({
            value: String(item.id),
            text: t('quality.classification.analysis_option', { number: item.report_number, day: item.report_date, sample: item.sample.code,
              category: categoryLabel(item.proposed_category, t) }),
          }))]}
          data-test-subj="sian-classify-analysis-id" />
      </EuiFormRow>
      {above && (
        <EuiCallOut size="s" color="danger" iconType="error" data-test-subj="sian-classify-analysis-above"
          title={t('quality.classification.above', { category: categoryLabel(proposed, t) })} />
      )}
      {below && (
        <EuiCallOut size="s" color="primary" iconType="iInCircle" data-test-subj="sian-classify-analysis-below"
          title={t('quality.classification.below', { category: categoryLabel(proposed, t) })} />
      )}
      {confirmation && confirmation.length > 0 && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut size="s" color="warning" iconType="warning" title={t('quality.classification.confirm_title')} data-test-subj="sian-classify-confirmation">
            <EuiText size="s"><p>{t('quality.classification.confirm_help')}</p></EuiText>
            <EuiSpacer size="s" />
            {confirmation.map((warning) => (
              <EuiCheckbox key={warning.code} id={`sian-classify-ack-${warning.code}`} label={codeText(warning.code, warning)}
                checked={value.acknowledge.includes(warning.code)} onChange={toggle(warning.code)} data-test-subj={`sian-classify-ack-${warning.code}`} />
            ))}
            {needsReason && (
              <>
                <EuiSpacer size="s" />
                <EuiFormRow fullWidth label={t('quality.classification.override_reason')}
                  helpText={t('quality.classification.override_help', { min: REASON_MIN, max: REASON_MAX })} isInvalid={reasonInvalid}>
                  <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={value.overrideReason} isInvalid={reasonInvalid}
                    onChange={(event) => onChange({ ...value, overrideReason: event.target.value })} data-test-subj="sian-classify-override-reason" />
                </EuiFormRow>
              </>
            )}
          </EuiCallOut>
        </>
      )}
    </div>
  )
}

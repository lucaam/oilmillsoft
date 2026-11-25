import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatNumber } from '../../lib/format'
import { paths, sianErrorText } from './sianApi'

// The registry's route (`sian_registry`): a literal path, as in features/notifications/
// staffEvents.js, since importing routes.jsx from a feature is a cycle.
const REGISTRY = '/sian_registry'
// the lines each count names (the list's ?due_state=, the same rule as /sian/deadlines/)
export const DUE_SOON_LINK = `${REGISTRY}?tab=all&due=soon`
export const OVERDUE_LINK = `${REGISTRY}?tab=all&due=overdue`

// The SIAN deadlines on the dashboard (docs/specs/amministrazione-sian-pacchetti.md §9.3
// "Scadenzario", §9.5): GET /sian/deadlines/ -> { due_soon, overdue, due_warning_days, day }, as
// the EuiStat `sian-deadlines-due-soon` and `sian-deadlines-overdue`, each with its link to the
// registry (`sian-deadlines-open-due-soon`, `sian-deadlines-open-overdue`). Owner: ADM-4.
// Contract: { user }
//   mounted by Dashboard.jsx for can(user, 'sian.read') only; it brings its own leading EuiSpacer
//   (size m). Its own loading and error states (a failed read is never "no deadline"), reloaded
//   on onDataChanged(['sian.']) and after a resync; it does not follow the dashboard's period.
export default function SianDeadlinesPanel() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async (signal) => {
    try {
      setData(await apiFetch(paths.deadlines, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(sianErrorText(err, 'sian.deadlines.load_failed'))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['sian.'], () => load()), [load])

  return (
    <>
      <EuiSpacer size="m" />
      <EuiPanel paddingSize="m" hasBorder data-test-subj="sian-deadlines">
        <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('sian.deadlines.title')}</h3></EuiTitle></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" iconType="documents" onClick={() => navigate(REGISTRY)} data-test-subj="sian-deadlines-open">{t('sian.deadlines.open')}</EuiButtonEmpty>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiSpacer size="s" />
        {error && (
          <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-deadlines-error">
            <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-deadlines-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
        )}
        {!data && !error && <EuiSkeletonText lines={2} data-test-subj="sian-deadlines-loading" />}
        {data && (
          <>
            <EuiFlexGroup gutterSize="l" responsive={false} wrap>
              <EuiFlexItem grow={false}>
                <EuiStat
                  title={formatNumber(data.due_soon ?? 0)}
                  description={t('sian.deadlines.due_soon', { days: data.due_warning_days ?? 0 })}
                  titleColor={data.due_soon > 0 ? 'warning' : 'default'}
                  titleSize="m"
                  data-test-subj="sian-deadlines-due-soon"
                />
                <EuiButtonEmpty size="xs" flush="left" onClick={() => navigate(DUE_SOON_LINK)} data-test-subj="sian-deadlines-open-due-soon">{t('sian.deadlines.show')}</EuiButtonEmpty>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiStat
                  title={formatNumber(data.overdue ?? 0)}
                  description={t('sian.deadlines.overdue')}
                  titleColor={data.overdue > 0 ? 'danger' : 'default'}
                  titleSize="m"
                  data-test-subj="sian-deadlines-overdue"
                />
                <EuiButtonEmpty size="xs" flush="left" onClick={() => navigate(OVERDUE_LINK)} data-test-subj="sian-deadlines-open-overdue">{t('sian.deadlines.show')}</EuiButtonEmpty>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiText size="xs" color="subdued"><p>{t('sian.deadlines.help')}</p></EuiText>
          </>
        )}
      </EuiPanel>
    </>
  )
}

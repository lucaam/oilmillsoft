import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiDescriptionList,
  EuiFlexGrid,
  EuiFlexItem,
  EuiPageTemplate,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch, describeError } from '../lib/api'
import { formatDateTime, formatKg } from '../lib/format'
import CustomerPortal from '../features/portal/CustomerPortal'

const QUEUE_STATUSES = ['queued', 'milling', 'completed', 'collected']
// Weighing sources: manual, scale_device, forklift.log/forklift.backup, legacy imports
// (excel.*, csv.*, accdb).
function sourceKey(source) {
  if (!source) return null
  if (source === 'manual') return 'manual'
  if (source.startsWith('scale')) return 'scale'
  if (source.startsWith('forklift')) return 'forklift'
  return 'import'
}

export default function PublicWeighingPage() {
  const { t } = useTranslation()
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  // Unguessable link token from the QR code (?t=...); sequential ids are no longer accepted.
  const token = params.get('t')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      if (!token) {
        setError(t('public_unlock.missing_token'))
        setLoading(false)
        return
      }
      try {
        setData(await apiFetch(`/public/links/${encodeURIComponent(token)}/`))
      } catch (loadError) {
        // the backend explains expired or revoked links; anything else gets the page's message
        setError(describeError(loadError, t('public_weighing.load_failed')))
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [token, t])

  if (error) {
    return (
      <EuiPageTemplate.Section restrictWidth={760}>
        <EuiCallOut color="danger" iconType="error" title={error} />
      </EuiPageTemplate.Section>
    )
  }

  const branding = data?.branding || {}
  const weighing = data?.weighing || {}
  const prediction = data?.prediction || null
  let status = weighing.is_validated ? t('public_weighing.validated') : t('public_weighing.to_validate')
  if (weighing.queue_status) {
    status = QUEUE_STATUSES.includes(weighing.queue_status) ? t(`public_weighing.status_${weighing.queue_status}`) : weighing.queue_status
  }
  const source = sourceKey(weighing.source) ? t(`public_weighing.source_${sourceKey(weighing.source)}`) : '-'

  const details = [
    { title: t('public_weighing.occurred_at'), description: formatDateTime(weighing.occurred_at) },
    { title: t('public_weighing.source'), description: source },
    { title: t('public_queue.customer_code'), description: weighing.customer_number || '-' },
    ...(prediction?.estimated_start_at ? [{ title: t('public_queue.estimated_start'), description: formatDateTime(prediction.estimated_start_at) }] : []),
    ...(prediction?.estimated_end_at ? [{ title: t('public_queue.expected_end'), description: formatDateTime(prediction.estimated_end_at) }] : []),
  ]

  return (
    <>
      <EuiPageTemplate.Header
        restrictWidth={960}
        pageTitle={branding.mill_name || t('brand')}
        iconType={branding.mill_logo_url || 'logoElastic'}
        description={t('public_weighing.subtitle')}
      />
      <EuiPageTemplate.Section restrictWidth={960}>
        <EuiFlexGrid columns={3} gutterSize="m">
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={`#${weighing.id ?? ''}`} description={t('public_weighing.weighing')} isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={status} titleColor="primary" titleSize="m" description={t('public_weighing.status')} isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={weighing.queue_number ? `#${weighing.queue_number}` : '-'} description={t('public_weighing.queue_number')} isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={formatKg(weighing.net_kg, 3)} description={t('public_weighing.net')} isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={formatKg(weighing.tare_kg, 3)} description={t('public_weighing.tare')} isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat titleSize="s" title={weighing.customer_masked || weighing.customer_number || t('public_weighing.no_customer')} description={t('public_queue.customer')} isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
        </EuiFlexGrid>

        <EuiSpacer size="l" />

        <EuiPanel hasBorder paddingSize="m">
          <EuiTitle size="s"><h2>{t('public_weighing.details')}</h2></EuiTitle>
          <EuiSpacer size="m" />
          <EuiSkeletonText lines={3} isLoading={loading}>
            <EuiDescriptionList type="responsiveColumn" compressed listItems={details} />
          </EuiSkeletonText>
          {weighing.public_unlock_url && (
            <>
              <EuiSpacer size="m" />
              <EuiButton iconType="external" href={weighing.public_unlock_url} target="_blank" data-test-subj="public-weighing-unlock">
                {t('public_weighing.open_unlock')}
              </EuiButton>
            </>
          )}
        </EuiPanel>

        {/* F5: the receipt's PIN opens the customer portal of the partita (features/portal) */}
        {data && (
          <>
            <EuiSpacer size="l" />
            <CustomerPortal token={token} />
          </>
        )}
      </EuiPageTemplate.Section>
    </>
  )
}

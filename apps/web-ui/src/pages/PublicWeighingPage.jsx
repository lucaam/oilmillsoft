import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig } from '../config'
import { EuiPanel, EuiFlexGroup, EuiFlexItem, EuiStat, EuiText, EuiButton, EuiCallOut, EuiSpacer, EuiTitle } from '@elastic/eui'

const STATUS_LABEL = {
  queued: 'In attesa',
  milling: 'In molitura',
  completed: 'Pronto',
  collected: 'Ritirato',
}

export default function PublicWeighingPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const weighingId = params.get('weighing_id')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      if (!weighingId) {
        setError('weighing_id mancante nella URL')
        setLoading(false)
        return
      }
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/public-weighings/${weighingId}/`, { credentials: 'include' })
        const payload = await response.json().catch(() => null)
        if (!response.ok) {
          setError(payload?.detail || 'Impossibile caricare la pesata pubblica.')
          return
        }
        setData(payload)
      } catch (loadError) {
        console.error(loadError)
        setError('Errore durante il caricamento della pesata pubblica.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [weighingId])

  if (loading) {
    return <EuiText textAlign="center"><p>Caricamento...</p></EuiText>
  }

  if (error) {
    return (
      <EuiCallOut color="danger" title={error} css={{ maxWidth: '760px', margin: '2rem auto' }} />
    )
  }

  const branding = data?.branding || {}
  const weighing = data?.weighing || {}
  const prediction = data?.prediction || null

  return (
    <EuiFlexGroup direction="column" gutterSize="m" css={{ maxWidth: '960px', margin: '0 auto' }}>
      <EuiFlexItem>
        <EuiPanel paddingSize="m" hasBorder>
          <EuiFlexGroup alignItems="center" gutterSize="m">
            {branding.mill_logo_url && (
              <EuiFlexItem grow={false}>
                <img src={branding.mill_logo_url} alt={branding.mill_name || 'OilMill'} style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: '#fff' }} />
              </EuiFlexItem>
            )}
            <EuiFlexItem>
              <EuiTitle size="m"><h1>{branding.mill_name || 'OilMill'}</h1></EuiTitle>
              <EuiText color="subdued">Scheda pubblica pesata</EuiText>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiPanel>
      </EuiFlexItem>

      <EuiFlexItem>
        <EuiPanel paddingSize="m" hasBorder>
          <EuiFlexGroup justifyContent="spaceBetween" wrap>
            <EuiFlexItem grow={false}>
              <EuiStat titleSize="l" title={`#${weighing.id}`} description="Pesata" />
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiStat
                titleSize="m"
                titleColor="primary"
                textAlign="right"
                title={weighing.queue_status ? (STATUS_LABEL[weighing.queue_status] || weighing.queue_status) : (weighing.is_validated ? 'Validata' : 'Da validare')}
                description="Stato"
              />
            </EuiFlexItem>
          </EuiFlexGroup>

          <EuiSpacer size="m" />

          <EuiFlexGroup wrap gutterSize="m">
            <EuiFlexItem css={{ minWidth: 180 }}>
              <EuiPanel color="subdued" paddingSize="m"><EuiStat title={`${Number(weighing.net_kg || 0).toFixed(3)} kg`} description="Netto" /></EuiPanel>
            </EuiFlexItem>
            <EuiFlexItem css={{ minWidth: 180 }}>
              <EuiPanel color="subdued" paddingSize="m"><EuiStat title={`${Number(weighing.tare_kg || 0).toFixed(3)} kg`} description="Tara" /></EuiPanel>
            </EuiFlexItem>
            <EuiFlexItem css={{ minWidth: 180 }}>
              <EuiPanel color="subdued" paddingSize="m"><EuiStat titleSize="s" title={weighing.customer_masked || weighing.customer_number || 'Non associato'} description="Cliente" /></EuiPanel>
            </EuiFlexItem>
            <EuiFlexItem css={{ minWidth: 180 }}>
              <EuiPanel color="subdued" paddingSize="m"><EuiStat title={weighing.queue_number ? `#${weighing.queue_number}` : '-'} description="Numero coda" /></EuiPanel>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiPanel>
      </EuiFlexItem>

      <EuiFlexItem>
        <EuiPanel paddingSize="m" hasBorder>
          <EuiTitle size="s"><h2>Dettagli</h2></EuiTitle>
          <EuiSpacer size="s" />
          <EuiText size="s">
            <p><strong>Data/Ora:</strong> {weighing.occurred_at ? new Date(weighing.occurred_at).toLocaleString('it-IT') : '-'}</p>
            <p><strong>Fonte:</strong> {weighing.source || '-'}</p>
            <p><strong>Codice cliente:</strong> {weighing.customer_number || '-'}</p>
            {prediction?.estimated_start_at ? <p><strong>Inizio stimato:</strong> {new Date(prediction.estimated_start_at).toLocaleString('it-IT')}</p> : null}
            {prediction?.estimated_end_at ? <p><strong>Fine stimata:</strong> {new Date(prediction.estimated_end_at).toLocaleString('it-IT')}</p> : null}
          </EuiText>
          {weighing.public_unlock_url ? (
            <>
              <EuiSpacer size="m" />
              <EuiButton onClick={() => window.open(weighing.public_unlock_url, '_blank')}>
                Apri sblocco nome cliente
              </EuiButton>
            </>
          ) : null}
        </EuiPanel>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

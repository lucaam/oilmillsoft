import React, { useEffect, useMemo, useState } from 'react'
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
import { getApiConfig } from '../config'

const STATUS_LABEL = {
  queued: 'In attesa',
  milling: 'In molitura',
  completed: 'Pronto',
  collected: 'Ritirato',
}

export default function PublicWeighingPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  // Unguessable link token from the QR code (?t=...); sequential ids are no longer accepted.
  const token = params.get('t')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      if (!token) {
        setError('Link non valido: manca il codice del QR.')
        setLoading(false)
        return
      }
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/public/links/${encodeURIComponent(token)}/`, { credentials: 'include' })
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
  }, [token])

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
  const status = weighing.queue_status ? (STATUS_LABEL[weighing.queue_status] || weighing.queue_status) : (weighing.is_validated ? 'Validata' : 'Da validare')

  const details = [
    { title: 'Data/Ora', description: weighing.occurred_at ? new Date(weighing.occurred_at).toLocaleString('it-IT') : '-' },
    { title: 'Fonte', description: weighing.source || '-' },
    { title: 'Codice cliente', description: weighing.customer_number || '-' },
    ...(prediction?.estimated_start_at ? [{ title: 'Inizio stimato', description: new Date(prediction.estimated_start_at).toLocaleString('it-IT') }] : []),
    ...(prediction?.estimated_end_at ? [{ title: 'Fine stimata', description: new Date(prediction.estimated_end_at).toLocaleString('it-IT') }] : []),
  ]

  return (
    <>
      <EuiPageTemplate.Header
        restrictWidth={960}
        pageTitle={branding.mill_name || 'OilMill'}
        iconType={branding.mill_logo_url || 'logoElastic'}
        description="Scheda pubblica pesata"
      />
      <EuiPageTemplate.Section restrictWidth={960}>
        <EuiFlexGrid columns={3} gutterSize="m">
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={`#${weighing.id ?? ''}`} description="Pesata" isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={status} titleColor="primary" titleSize="m" description="Stato" isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={weighing.queue_number ? `#${weighing.queue_number}` : '-'} description="Numero coda" isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={`${Number(weighing.net_kg || 0).toFixed(3)} kg`} description="Netto" isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat title={`${Number(weighing.tare_kg || 0).toFixed(3)} kg`} description="Tara" isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel hasBorder paddingSize="m"><EuiStat titleSize="s" title={weighing.customer_masked || weighing.customer_number || 'Non associato'} description="Cliente" isLoading={loading} /></EuiPanel>
          </EuiFlexItem>
        </EuiFlexGrid>

        <EuiSpacer size="l" />

        <EuiPanel hasBorder paddingSize="m">
          <EuiTitle size="s"><h2>Dettagli</h2></EuiTitle>
          <EuiSpacer size="m" />
          <EuiSkeletonText lines={3} isLoading={loading}>
            <EuiDescriptionList type="responsiveColumn" compressed listItems={details} />
          </EuiSkeletonText>
          {weighing.public_unlock_url && (
            <>
              <EuiSpacer size="m" />
              <EuiButton iconType="external" href={weighing.public_unlock_url} target="_blank">
                Apri sblocco nome cliente
              </EuiButton>
            </>
          )}
        </EuiPanel>
      </EuiPageTemplate.Section>
    </>
  )
}

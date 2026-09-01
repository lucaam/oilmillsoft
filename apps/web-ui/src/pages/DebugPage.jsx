import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'
import { EuiPanel, EuiTitle, EuiText, EuiButton, EuiCallOut, EuiSpacer, EuiCodeBlock } from '@elastic/eui'

import { useTranslation } from 'react-i18next';


export default function DebugPage({ user }) {
  const { t } = useTranslation()
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [activeAction, setActiveAction] = useState('')

  const runAction = async (endpoint, actionName) => {
    if (!confirm('Sei SICURO? Questa operazione modificherà in modo massivo il database.')) return
    if (!confirm('Conferma finale?')) return

    setLoading(true)
    setActiveAction(actionName)
    setError(null)
    setResult(null)

    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })

      if (response.ok) {
        const data = await response.json()
        setResult(data)
      } else {
        const payload = await response.json().catch(() => ({}))
        setError(payload.detail || `Errore: ${response.status}`)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
      setActiveAction('')
    }
  }

  const handleResetProduction = async () => runAction('/debug/reset-production-clean/', 'reset-production')
  const handleSeedExtended = async () => runAction('/debug/seed-test-data/', 'seed-extended')

  return (
    <div>
      <PageSectionHeader title="Debug Panel" subtitle="Solo i superuser possono accedere a questa sezione." />

      <EuiSpacer size="m" />

      <EuiPanel color="danger" paddingSize="m" hasBorder>
        <EuiTitle size="s"><h2>Opzione 1: Pulisci DB production</h2></EuiTitle>
        <EuiSpacer size="s" />
        <EuiText size="s">
          <p>
            Cancella tutti i dati operativi (clienti, pesate, coda, batch, botti, movimenti, audit).
            Il sistema rimane vuoto e pronto per uso production.
          </p>
        </EuiText>
        <EuiSpacer size="m" />
        <EuiButton color="danger" fill isLoading={loading && activeAction === 'reset-production'} onClick={handleResetProduction}>
          Pulisci DB production
        </EuiButton>
      </EuiPanel>

      <EuiSpacer size="m" />

      <EuiPanel color="primary" paddingSize="m" hasBorder>
        <EuiTitle size="s"><h2>Opzione 2: Seed DB test esteso</h2></EuiTitle>
        <EuiSpacer size="s" />
        <EuiText size="s">
          <p>Ricrea un dataset ricco per test funzionali e statistiche storiche, con pesate validate retroattive.</p>
          <p>Include: molti clienti, molte pesate validate su mesi storici, ticket coda recenti, batch, botti e movimenti.</p>
        </EuiText>
        <EuiSpacer size="m" />
        <EuiButton fill isLoading={loading && activeAction === 'seed-extended'} onClick={handleSeedExtended}>
          Seed DB test esteso
        </EuiButton>
      </EuiPanel>

      {error && (
        <>
          <EuiSpacer size="m" />
          <EuiCallOut color="danger" title="Errore" iconType="alert">{error}</EuiCallOut>
        </>
      )}

      {result && (
        <>
          <EuiSpacer size="m" />
          <EuiCallOut color="success" title={t('debug.reset_complete')} iconType="check">
            <EuiCodeBlock language="json" isCopyable overflowHeight={300}>
              {JSON.stringify(result, null, 2)}
            </EuiCodeBlock>
          </EuiCallOut>
        </>
      )}
    </div>
  )
}

import React, { useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import {
  EuiPanel,
  EuiTitle,
  EuiText,
  EuiForm,
  EuiFormRow,
  EuiFieldNumber,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiSpacer,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPageTemplate,
} from '@elastic/eui'

export default function PublicUnlockPage() {
  const params = new URLSearchParams(window.location.search)
  const ticketIdParam = params.get('ticket_id')
  const [birthYear, setBirthYear] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  const submit = async (e) => {
    e && e.preventDefault()
    setError(null)
    setResult(null)
    if (!ticketIdParam) {
      setError('ticket_id mancante nella URL')
      return
    }
    if (!birthYear) {
      setError('Inserisci l\'anno di nascita (AAAA)')
      return
    }
    try {
      setLoading(true)
      const config = getApiConfig()
      const res = await fetch(`${config.api.base}/public-queue/unlock/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ ticket_id: Number(ticketIdParam), birth_year: Number(birthYear) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.detail || 'Anno non corretto')
        return
      }
      setResult(data.unlocked_name || 'Nome sbloccato')
    } catch (err) {
      console.error(err)
      setError('Errore durante la richiesta')
    } finally {
      setLoading(false)
    }
  }

  return (
    <EuiPageTemplate.Section restrictWidth={600}>
    <EuiPanel paddingSize="l" hasBorder>
      <EuiTitle size="m"><h1>Sblocco nome pubblico</h1></EuiTitle>
      <EuiSpacer size="s" />
      <EuiText color="subdued"><p>Inserisci l'anno di nascita associato al ticket per visualizzare il nome completo.</p></EuiText>
      {!ticketIdParam && (
        <>
          <EuiSpacer size="m" />
          <EuiCallOut color="danger" title="URL invalida" size="s">
            <p>Manca il parametro <strong>ticket_id</strong>.</p>
          </EuiCallOut>
        </>
      )}
      {ticketIdParam && (
        <EuiForm component="form" onSubmit={submit}>
          <EuiSpacer size="m" />
          <EuiDescriptionList type="inline" compressed listItems={[{ title: 'Ticket', description: `#${ticketIdParam}` }]} />
          <EuiSpacer size="s" />
          <EuiFormRow label="Anno di nascita (AAAA)">
            <EuiFieldNumber value={birthYear} onChange={(e) => setBirthYear(e.target.value)} />
          </EuiFormRow>
          <EuiSpacer size="m" />
          <EuiFlexGroup gutterSize="s">
            <EuiFlexItem grow={false}>
              <EuiButton type="submit" fill isLoading={loading}>Verifica e sblocca</EuiButton>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty iconType="external" href="/public_queue" target="_blank">
                Apri coda pubblica
              </EuiButtonEmpty>
            </EuiFlexItem>
          </EuiFlexGroup>
          {error && (
            <>
              <EuiSpacer size="m" />
              <EuiCallOut color="danger" size="s" title={error} />
            </>
          )}
          {result && (
            <>
              <EuiSpacer size="m" />
              <EuiCallOut color="success" size="s" title={<>Nome: <strong>{result}</strong></>} />
            </>
          )}
        </EuiForm>
      )}
    </EuiPanel>
    </EuiPageTemplate.Section>
  )
}

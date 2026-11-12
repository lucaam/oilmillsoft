import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiPanel,
  EuiTitle,
  EuiText,
  EuiForm,
  EuiFormRow,
  EuiFieldText,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiSpacer,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPageTemplate,
} from '@elastic/eui'
import { ApiError, apiFetch } from '../lib/api'

// The link comes from the QR code, which the public TV shows to everybody: the full date of
// birth (not the year alone) is what keeps the full name private.
export default function PublicUnlockPage() {
  const { t } = useTranslation()
  const token = new URLSearchParams(window.location.search).get('t')
  const [birthDate, setBirthDate] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  const submit = async (event) => {
    event?.preventDefault()
    setError(null)
    setResult(null)
    if (!token) {
      setError(t('public_unlock.missing_token'))
      return
    }
    if (!birthDate) {
      setError(t('public_unlock.missing_date'))
      return
    }
    setLoading(true)
    try {
      const data = await apiFetch(`/public/links/${encodeURIComponent(token)}/unlock/`, { method: 'POST', body: { birth_date: birthDate } })
      setResult(data?.unlocked_name || t('public_unlock.unlocked'))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('public_unlock.request_error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <EuiPageTemplate.Section restrictWidth={600}>
      <EuiPanel paddingSize="l" hasBorder>
        <EuiTitle size="m"><h1>{t('public_unlock.title')}</h1></EuiTitle>
        <EuiSpacer size="s" />
        <EuiText color="subdued"><p>{t('public_unlock.intro')}</p></EuiText>
        {!token && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" title={t('public_unlock.invalid_link_title')} size="s">
              <p>{t('public_unlock.invalid_link_body')}</p>
            </EuiCallOut>
          </>
        )}
        {token && (
          <EuiForm component="form" onSubmit={submit}>
            <EuiSpacer size="m" />
            <EuiFormRow label={t('public_unlock.birth_date_label')}>
              <EuiFieldText
                type="date"
                value={birthDate}
                onChange={(event) => setBirthDate(event.target.value)}
                data-test-subj="public-unlock-birth-date"
              />
            </EuiFormRow>
            <EuiSpacer size="m" />
            <EuiFlexGroup gutterSize="s">
              <EuiFlexItem grow={false}>
                <EuiButton type="submit" fill isLoading={loading} data-test-subj="public-unlock-submit">
                  {t('public_unlock.submit')}
                </EuiButton>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty iconType="external" href="/public_queue" target="_blank" data-test-subj="public-unlock-open-queue">
                  {t('public_unlock.open_queue')}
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
                <EuiCallOut color="success" size="s" title={<>{t('public_unlock.name_label')}: <strong>{result}</strong></>} />
              </>
            )}
          </EuiForm>
        )}
      </EuiPanel>
    </EuiPageTemplate.Section>
  )
}

import React, { useState } from 'react'
import { apiFetch, describeError } from '../lib/api'
import useDialog from '../hooks/useDialog'
import { EuiPanel, EuiTitle, EuiText, EuiButton, EuiCallOut, EuiSpacer, EuiCodeBlock, EuiPageTemplate } from '@elastic/eui'
import { useTranslation } from 'react-i18next'

export default function DebugPage() {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [activeAction, setActiveAction] = useState('')

  const runAction = async (endpoint, actionName) => {
    if (!(await confirm(t('debug.confirm_destructive'), { title: t('debug.confirm_destructive_title'), confirmText: t('debug.continue'), danger: true }))) return
    if (!(await confirm(t('debug.final_confirm'), { title: t('debug.final_confirm_title'), confirmText: t('debug.run'), danger: true }))) return

    setLoading(true)
    setActiveAction(actionName)
    setError(null)
    setResult(null)
    try {
      setResult(await apiFetch(endpoint, { method: 'POST' }))
    } catch (err) {
      setError(describeError(err, t('debug.failed')))
    } finally {
      setLoading(false)
      setActiveAction('')
    }
  }

  const handleResetProduction = async () => runAction('/debug/reset-production-clean/', 'reset-production')
  const handleSeedExtended = async () => runAction('/debug/seed-test-data/', 'seed-extended')

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header pageTitle={t('debug.title')} description={t('debug.description')} />
      <EuiPageTemplate.Section>
        <EuiPanel color="danger" paddingSize="m" hasBorder>
          <EuiTitle size="s"><h2>{t('debug.reset_title')}</h2></EuiTitle>
          <EuiSpacer size="s" />
          <EuiText size="s">
            <p>{t('debug.reset_body')}</p>
          </EuiText>
          <EuiSpacer size="m" />
          <EuiButton color="danger" fill isLoading={loading && activeAction === 'reset-production'} data-test-subj="debug-reset-production" onClick={handleResetProduction}>
            {t('debug.reset_button')}
          </EuiButton>
        </EuiPanel>

        <EuiSpacer size="m" />

        <EuiPanel color="primary" paddingSize="m" hasBorder>
          <EuiTitle size="s"><h2>{t('debug.seed_title')}</h2></EuiTitle>
          <EuiSpacer size="s" />
          <EuiText size="s">
            <p>{t('debug.seed_body')}</p>
            <p>{t('debug.seed_includes')}</p>
          </EuiText>
          <EuiSpacer size="m" />
          <EuiButton fill isLoading={loading && activeAction === 'seed-extended'} data-test-subj="debug-seed-extended" onClick={handleSeedExtended}>
            {t('debug.seed_button')}
          </EuiButton>
        </EuiPanel>

        {error && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" title={t('debug.error')} iconType="error">{error}</EuiCallOut>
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
      </EuiPageTemplate.Section>
    </>
  )
}

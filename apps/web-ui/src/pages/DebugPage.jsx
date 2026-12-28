import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Code, Paper, ScrollArea, Stack, Text, Title } from '@mantine/core'
import { apiFetch } from '../lib/api'
import { ConfirmModal, ErrorAlert, Notice, Page } from '../ui'

const ACTIONS = Object.freeze({
  'reset-production': '/debug/reset-production-clean/',
  'seed-extended': '/debug/seed-test-data/',
})

// The destructive tools of the development and E2E stacks: each one asks twice before it runs.
export default function DebugPage() {
  const { t } = useTranslation()
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [running, setRunning] = useState('')
  // { action, step: 1 | 2 } while asking
  const [asking, setAsking] = useState(null)

  const run = async (action) => {
    setAsking(null)
    setRunning(action)
    setError(null)
    setResult(null)
    try {
      setResult(await apiFetch(ACTIONS[action], { method: 'POST' }))
    } catch (err) {
      setError(err)
    } finally {
      setRunning('')
    }
  }

  const ask = (action) => setAsking({ action, step: 1 })
  const confirmStep = () => (asking.step === 1 ? setAsking({ ...asking, step: 2 }) : run(asking.action))

  return (
    <Page title={t('debug.title')} description={t('debug.description')}>
      <Paper withBorder p="md">
        <Stack gap="sm" align="flex-start">
          <Title order={2} size="h4">{t('debug.reset_title')}</Title>
          <Text size="sm">{t('debug.reset_body')}</Text>
          <Button color="red" loading={running === 'reset-production'} onClick={() => ask('reset-production')} data-test-subj="debug-reset-production">
            {t('debug.reset_button')}
          </Button>
        </Stack>
      </Paper>

      <Paper withBorder p="md">
        <Stack gap="sm" align="flex-start">
          <Title order={2} size="h4">{t('debug.seed_title')}</Title>
          <Text size="sm">{t('debug.seed_body')}</Text>
          <Text size="sm">{t('debug.seed_includes')}</Text>
          <Button loading={running === 'seed-extended'} onClick={() => ask('seed-extended')} data-test-subj="debug-seed-extended">
            {t('debug.seed_button')}
          </Button>
        </Stack>
      </Paper>

      <ErrorAlert error={error} title={t('debug.error')} fallback={t('debug.failed')} data-test-subj="debug-error" />

      {result && (
        <Notice tone="success" title={t('debug.reset_complete')} data-test-subj="debug-result">
          <ScrollArea.Autosize mah={300}>
            <Code block>{JSON.stringify(result, null, 2)}</Code>
          </ScrollArea.Autosize>
        </Notice>
      )}

      {asking && (
        <ConfirmModal
          key={asking.step}
          danger
          title={asking.step === 1 ? t('debug.confirm_destructive_title') : t('debug.final_confirm_title')}
          confirmLabel={asking.step === 1 ? t('debug.continue') : t('debug.run')}
          onConfirm={confirmStep}
          onClose={() => setAsking(null)}
        >
          {asking.step === 1 ? t('debug.confirm_destructive') : t('debug.final_confirm')}
        </ConfirmModal>
      )}
    </Page>
  )
}

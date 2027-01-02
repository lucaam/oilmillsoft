import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { IconAlertTriangle, IconExternalLink, IconPencil, IconRefresh } from '@tabler/icons-react'
import { can } from '../capabilities'
import { apiFetch } from '../lib/api'
import { helpUrlFor } from '../helpLinks'
import { millToday } from '../lib/format'
import OnlineOnly from '../offline/OnlineOnly'
import { DateField, ErrorAlert, Page, notify } from '../ui'
import SianCertificationsTab from '../features/sian/SianCertificationsTab'
import SianClassificationsTab, { CLASSIFICATION_KEYS } from '../features/sian/SianClassificationsTab'
import SianCodesTab from '../features/sian/SianCodesTab'
import SianFactsTab from '../features/sian/SianFactsTab'
import SianManualModal from '../features/sian/SianManualModal'
import SianOperationFlyout from '../features/sian/SianOperationFlyout'
import SianOperationsTab from '../features/sian/SianOperationsTab'
import SianSubmissionsTab from '../features/sian/SianSubmissionsTab'
import { loadCodes, loadPolicy, manualDoneText, paths, sianErrorText } from '../features/sian/sianApi'

export const TABS = Object.freeze(['drafts', 'confirmed', 'sent', 'submissions', 'all', 'facts', 'classifications', 'certifications', 'codes'])
// the filters of "Tutte"; the partita and the customer (?ticket_id=, ?customer_id=) scope every tab
const FILTER_KEYS = ['status', 'code', 'campaign', 'submission_id', 'due', 'heads']

// "Ricrea bozze" (can(user, 'sian.rebuild'), ADMINS): the drafts missing for the facts since a
// date (none: all of them), idempotent; a discarded draft never comes back.
function RebuildModal({ onClose, onDone }) {
  const { t } = useTranslation()
  const [since, setSince] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onDone(await apiFetch(paths.rebuild, { method: 'POST', body: since ? { since } : {} }))
    } catch (err) {
      setError(sianErrorText(err, 'sian.rebuild.failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened onClose={onClose} title={t('sian.rebuild.title')} attributes={{ content: { 'data-test-subj': 'sian-rebuild-modal' } }}>
      <Stack gap="sm">
        <Text size="sm">{t('sian.rebuild.description')}</Text>
        <DateField label={t('sian.rebuild.since')} description={t('sian.rebuild.since_help')} max={millToday()} value={since} onChange={setSince} data-test-subj="sian-rebuild-since" />
        <ErrorAlert error={error} data-test-subj="sian-rebuild-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-test-subj="sian-rebuild-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={busy} onClick={run} data-test-subj="sian-rebuild-confirm">{t('sian.rebuild.run')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// The SIAN registry, route /sian_registry for the STAFF (can(user, 'sian.read')). Every fact of
// the system that goes in the oil register is a draft that an administrator selects, reviews and
// confirms with their name before anything is sent; nothing is sent automatically; the facts with
// no line to record from are listed apart («Fatti senza riga»). The tab is in
// the address (?tab=); ?ticket_id= and ?customer_id= scope every tab of lines to a partita or a
// customer; ?operation=<id> opens the line's flyout. No undo: a confirmation is withdrawn, a line
// sent is corrected with a revision. The tabs reload on the staff websocket's events and after a
// change made here.
export default function SianRegistryPage({ user }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'drafts'
  const operationId = Number(params.get('operation')) || null
  const [codes, setCodes] = useState(null)
  const [codesError, setCodesError] = useState('')
  const [policy, setPolicy] = useState(null)
  const [campaigns, setCampaigns] = useState([])
  const [rebuilding, setRebuilding] = useState(false)
  const [recording, setRecording] = useState(false)
  const [focusSubmission, setFocusSubmission] = useState(null)
  // the flyout's and the rebuild's changes reload the tab at once (the websocket may be late or down)
  const [refreshKey, setRefreshKey] = useState(0)
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), [])

  const reloadCodes = useCallback(async (signal) => {
    try {
      setCodes(await loadCodes(signal))
      setCodesError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setCodesError(sianErrorText(err, 'sian.codes.load_failed'))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    reloadCodes(controller.signal)
    // the policy and the campaigns only add information (four eyes, warning days, the filter):
    // without them the registry still works, and says nothing wrong
    loadPolicy(controller.signal).then(setPolicy).catch((err) => {
      if (err?.name !== 'AbortError') console.warn('[SianRegistryPage] policy not loaded', err)
    })
    apiFetch('/campaigns/', { signal: controller.signal }).then((data) => setCampaigns(data?.results ?? [])).catch((err) => {
      if (err?.name !== 'AbortError') console.warn('[SianRegistryPage] campaigns not loaded', err)
    })
    return () => controller.abort()
  }, [reloadCodes])

  const update = useCallback((changes) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === undefined || value === '') next.delete(key)
      else next.set(key, String(value))
    }
    return next
  }, { replace: true }), [setParams])

  const selectTab = (next) => {
    const changes = { tab: next }
    // the filters of "Tutte" belong to it, those of the classifications to theirs
    if (next !== 'all') for (const key of FILTER_KEYS) changes[key] = null
    if (next !== 'classifications') for (const key of CLASSIFICATION_KEYS) changes[key] = null
    update(changes)
  }
  const openOperation = (id) => update({ operation: id })
  const closeOperation = () => update({ operation: null })
  const showSubmission = (id) => {
    setFocusSubmission(id)
    update({ tab: 'submissions', operation: null })
  }
  const showSubmissionLines = (id) => update({ tab: 'all', submission_id: id, status: null, code: null, due: null })

  let content
  if (tab === 'submissions') {
    content = <SianSubmissionsTab user={user} focusId={focusSubmission} refreshKey={refreshKey} onShowLines={showSubmissionLines} />
  } else if (tab === 'classifications') {
    content = <SianClassificationsTab user={user} policy={policy} params={params} setParams={update} refreshKey={refreshKey} onOpenOperation={openOperation} />
  } else if (tab === 'certifications') {
    content = <SianCertificationsTab user={user} refreshKey={refreshKey} onOpenOperation={openOperation} />
  } else if (tab === 'facts') {
    content = <SianFactsTab user={user} policy={policy} refreshKey={refreshKey} onChanged={refresh} />
  } else if (tab === 'codes') {
    content = <SianCodesTab user={user} codes={codes} loading={codes === null && !codesError} error={codesError} onRetry={() => reloadCodes()} onChanged={() => reloadCodes()} />
  } else {
    content = (
      <SianOperationsTab
        key={tab}
        tab={tab}
        user={user}
        policy={policy}
        codes={codes}
        campaigns={campaigns}
        refreshKey={refreshKey}
        params={params}
        setParam={(key, value) => update({ [key]: value })}
        onOpen={openOperation}
        onExported={(submission) => showSubmission(submission?.id ?? null)}
      />
    )
  }

  const provisionalHelp = helpUrlFor('sian_registry', 'submissions')
  const actions = (
    <>
      {can(user, 'sian.rebuild') && (
        <OnlineOnly showReason={false}>
          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => setRebuilding(true)} data-test-subj="sian-rebuild">{t('sian.rebuild.open')}</Button>
        </OnlineOnly>
      )}
      {can(user, 'sian.confirm') && (
        <OnlineOnly showReason={false}>
          <Button variant="default" leftSection={<IconPencil size={16} />} onClick={() => setRecording(true)} data-test-subj="sian-manual-open">{t('sian.manual.open')}</Button>
        </OnlineOnly>
      )}
    </>
  )

  return (
    <Page
      title={t('nav.sian_registry')}
      description={t('sian.description')}
      actions={actions}
      tabs={TABS.map((id) => ({ value: id, label: t(`sian.tabs.${id}`), 'data-test-subj': `sian-tab-${id}` }))}
      tab={tab}
      onTabChange={selectTab}
      help="sian_registry"
      data-test-subj="sian-page"
    >
      {/* the export layout is provisional until the official one (S-AGE-ABAA-C3-11002) exists */}
      <Group gap="xs" wrap="nowrap" c="var(--app-text-warning)" data-test-subj="sian-provisional-notice">
        <IconAlertTriangle size={16} aria-hidden />
        <Text size="sm">{t('sian.provisional.notice')}</Text>
        {/* a button of the theme, not a link in the sentence: 48 px to tap in touch mode */}
        {provisionalHelp && (
          <Button component="a" href={provisionalHelp} target="_blank" rel="noopener" variant="subtle" flex="none" rightSection={<IconExternalLink size={14} aria-hidden />}
            data-test-subj="sian-provisional-help">
            {t('sian.provisional.how')}
          </Button>
        )}
      </Group>
      {content}
      {operationId && (
        <SianOperationFlyout
          operationId={operationId}
          user={user}
          policy={policy}
          codes={codes ?? []}
          onClose={closeOperation}
          onChanged={refresh}
          onOpenOperation={openOperation}
          onShowSubmission={showSubmission}
        />
      )}
      {recording && (
        <SianManualModal
          allowWithoutFact
          initialMode="without_fact"
          chooseFact
          policy={policy}
          onCancel={() => setRecording(false)}
          onDone={(line) => {
            setRecording(false)
            refresh()
            notify.success(manualDoneText(t, line))
            if (line?.id) openOperation(line.id)
          }}
        />
      )}
      {rebuilding && (
        <RebuildModal
          onClose={() => setRebuilding(false)}
          onDone={(counts) => {
            setRebuilding(false)
            refresh()
            notify.success(t('sian.rebuild.done', { created: counts?.created ?? 0, existing: counts?.existing ?? 0, skipped: counts?.skipped ?? 0 }))
          }}
        />
      )}
    </Page>
  )
}

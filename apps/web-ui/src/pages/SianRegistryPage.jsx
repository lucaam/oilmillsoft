import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPageTemplate,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { apiFetch } from '../lib/api'
import { millToday } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import OnlineOnly from '../offline/OnlineOnly'
import SianCertificationsTab from '../features/sian/SianCertificationsTab'
import SianClassificationsTab, { CLASSIFICATION_KEYS } from '../features/sian/SianClassificationsTab'
import SianCodesTab from '../features/sian/SianCodesTab'
import SianManualModal from '../features/sian/SianManualModal'
import SianOperationFlyout from '../features/sian/SianOperationFlyout'
import SianOperationsTab from '../features/sian/SianOperationsTab'
import SianSubmissionsTab from '../features/sian/SianSubmissionsTab'
import { loadCodes, loadPolicy, paths, sianErrorText } from '../features/sian/sianApi'

export const TABS = Object.freeze(['drafts', 'confirmed', 'sent', 'submissions', 'all', 'classifications', 'certifications', 'codes'])
// the filters of "Tutte"; the partita and the customer (?ticket_id=, ?customer_id=) scope every tab
const FILTER_KEYS = ['status', 'code', 'campaign', 'submission_id', 'due', 'heads']

// "Ricrea bozze" (§9.3 "Rigenerazione", can(user, 'sian.rebuild'), ADMINS): the drafts missing for
// the facts since a date (none: all of them), idempotent; a discarded draft never comes back.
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
    <EuiModal onClose={onClose} data-test-subj="sian-rebuild-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.rebuild.title')}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('sian.rebuild.description')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow label={t('sian.rebuild.since')} helpText={t('sian.rebuild.since_help')}>
          <EuiFieldText type="date" max={millToday()} value={since} onChange={(event) => setSince(event.target.value)} data-test-subj="sian-rebuild-since" />
        </EuiFormRow>
        {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-rebuild-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="sian-rebuild-cancel">{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={busy} onClick={run} data-test-subj="sian-rebuild-confirm">{t('sian.rebuild.run')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// The SIAN registry (ADM-4, docs/specs/amministrazione-sian-pacchetti.md §9.3, §9.5; domain
// opinion of wave F §2), route /sian_registry for the STAFF (can(user, 'sian.read')). Every fact
// of the system that goes in the oil register is a draft that an administrator selects, reviews
// and confirms with their name before anything is sent; nothing is sent automatically. Tabs
// (`?tab=`): "Da rivedere" (`sian-tab-drafts`), "Confermate" (`sian-tab-confirmed`), "Inviate"
// (`sian-tab-sent`), "Invii ed esiti" (`sian-tab-submissions`), "Tutte" (`sian-tab-all`, with
// the filters of the address and ?due= of the dashboard's links), "Codici" (`sian-tab-codes`).
// ?ticket_id= (the reconciliation's links) and ?customer_id= scope every tab of lines to a
// partita or a customer. `?operation=<id>` opens the line's flyout. The
// notice `sian-provisional-notice` says the export layout is provisional. "Ricrea bozze"
// (`sian-rebuild`) for can(user, 'sian.rebuild'). No undo: a confirmation is withdrawn, a line
// sent is corrected with a revision. The tabs reload on onDataChanged(['sian.', 'stock.',
// 'queue.', 'bottling.']) (the staff websocket's `sian.updated`) and after a resync.
// "Classificazioni" (`sian-tab-classifications`, ?tank_id= from the tank view): the classifications
// of the oil (T10/O0, T11/O1) with "Classifica olio". "Certificazioni DOP/IGP" (`sian-tab-certifications`,
// domain fix of wave H A-2): the certifications of the mill's DOP/IGP oil (C9). "Registra a mano" (`sian-manual-open`,
// can(user, 'sian.confirm')): a registration entered on the portal, on a fact or without one
// (T10, O0, T11, O1, Z); the line it records opens in its flyout.
export default function SianRegistryPage({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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

  return (
    <div data-test-subj="sian-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.sian_registry')}
        description={t('sian.description')}
        rightSideItems={[
          ...(can(user, 'sian.rebuild') ? [
            <OnlineOnly key="rebuild" showReason={false}>
              <EuiButton iconType="refresh" size={touch ? 'm' : 's'} css={target} onClick={() => setRebuilding(true)} data-test-subj="sian-rebuild">{t('sian.rebuild.open')}</EuiButton>
            </OnlineOnly>,
          ] : []),
          ...(can(user, 'sian.confirm') ? [
            <OnlineOnly key="manual" showReason={false}>
              <EuiButton iconType="pencil" size={touch ? 'm' : 's'} css={target} onClick={() => setRecording(true)} data-test-subj="sian-manual-open">{t('sian.manual.open')}</EuiButton>
            </OnlineOnly>,
          ] : []),
        ]}
        tabs={TABS.map((id) => ({
          label: t(`sian.tabs.${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `sian-tab-${id}`,
          css: target,
        }))}
      />
      <EuiPageTemplate.Section>
        <EuiCallOut size="s" color="warning" iconType="warning" title={t('sian.provisional.title')} data-test-subj="sian-provisional-notice">
          <p>{t('sian.provisional.notice')}</p>
        </EuiCallOut>
        <EuiSpacer size="m" />
        {content}
      </EuiPageTemplate.Section>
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
          editableKey
          policy={policy}
          onCancel={() => setRecording(false)}
          onDone={(line) => {
            setRecording(false)
            refresh()
            addToast({ title: t('sian.manual.done'), color: 'success' })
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
            addToast({ title: t('sian.rebuild.done', { created: counts?.created ?? 0, existing: counts?.existing ?? 0, skipped: counts?.skipped ?? 0 }), color: 'success' })
          }}
        />
      )}
    </div>
  )
}

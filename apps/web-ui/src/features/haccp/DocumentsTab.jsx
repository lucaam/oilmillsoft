import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiHorizontalRule,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import DocumentFlyout from './DocumentFlyout'
import VoidModal from './VoidModal'
import { DOCUMENTS_PATH, DOCUMENT_STATUS_COLORS, TRAINING_PATH, dayText, documentPath, downloadFile, errorText } from './haccpApi'

// The tab "Documenti" (parere-ondata-g.md §4.2-§4.3): the compliance documents with their validity
// (`haccp-documents-table`, rows `haccp-document-row-<id>`, the state `haccp-document-status`:
// valid, expiring within the policy's days, expired, without expiry, voided, superseded by a newer
// one, H-1, named in `haccp-document-superseded-by`; the history switch
// `haccp-documents-include-voided` shows the voided and the superseded ones), the file
// (`haccp-document-download`), the void with a reason (`haccp-document-void`) and a new one
// (`haccp-document-new`, haccp.write). The training certificates name a person
// (`haccp-training-section`): the ADMINS (haccp.training) see and record them
// (`haccp-training-table`, `haccp-training-new`), the office only their counts
// (`haccp-training-restricted`).
// Props: { user }
export default function DocumentsTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const canWrite = can(user, 'haccp.write')
  const canTraining = can(user, 'haccp.training')
  const [data, setData] = useState(null)
  const [training, setTraining] = useState(null)
  const [error, setError] = useState('')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [creating, setCreating] = useState(null) // { personal }
  const [voiding, setVoiding] = useState(null) // { document, personal }
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      // the history: the voided documents and the superseded ones (H-1)
      const query = `?include_voided=${includeVoided}&include_superseded=${includeVoided}`
      const [documents, certificates] = await Promise.all([
        apiFetch(`${DOCUMENTS_PATH}${query}`),
        canTraining ? apiFetch(`${TRAINING_PATH}${query}`) : Promise.resolve(null),
      ])
      if (!mounted.current) return
      setData(documents)
      setTraining(certificates)
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.documents.load_failed'))
    }
  }, [includeVoided, canTraining])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['haccp.'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  const download = async (document, personal) => {
    try {
      await downloadFile(`${documentPath(document, personal)}file/`, `documento-${document.id}`)
    } catch (err) {
      addToast?.({ title: errorText(err, 'haccp.download_failed'), color: 'danger' })
    }
  }

  const status = (document) => (
    <EuiBadge color={DOCUMENT_STATUS_COLORS[document.status] ?? 'hollow'} data-test-subj="haccp-document-status">
      {t(`haccp.document_status.${document.status}`, { count: Math.abs(document.days_left ?? 0) })}
    </EuiBadge>
  )
  const actions = (personal) => ({
    name: t('haccp.documents.columns.actions'),
    render: (document) => (
      <EuiFlexGroup gutterSize="xs" responsive={false}>
        {document.file && (
          <EuiFlexItem grow={false}>
            <EuiButtonIcon iconType="download" aria-label={t('haccp.entries.download')} onClick={() => download(document, personal)}
              data-test-subj="haccp-document-download" />
          </EuiFlexItem>
        )}
        {(personal ? canTraining : canWrite) && !document.voided_at && (
          <EuiFlexItem grow={false}>
            <OnlineOnly showReason={false}>
              <EuiButtonEmpty size="xs" color="danger" onClick={() => setVoiding({ document, personal })} data-test-subj="haccp-document-void">
                {t('haccp.entries.void')}
              </EuiButtonEmpty>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    ),
  })
  const validity = {
    name: t('haccp.documents.columns.validity'),
    render: (document) => `${dayText(document.valid_from)} → ${document.valid_to ? dayText(document.valid_to) : t('haccp.documents.no_end')}`,
  }

  const columns = [
    { field: 'kind', name: t('haccp.documents.columns.kind'), render: (kind) => t(`haccp.document_kinds.${kind}`) },
    {
      field: 'title',
      name: t('haccp.documents.columns.title'),
      render: (title, document) => (
        <EuiText size="s">
          <strong>{title}</strong>{document.version ? ` · ${t('haccp.documents.version', { version: document.version })}` : ''}
          {(document.supplier || document.issuer) && <div><small>{[document.supplier, document.material, document.issuer].filter(Boolean).join(' · ')}</small></div>}
          {document.superseded_by_id && (
            <div data-test-subj="haccp-document-superseded-by">
              <small>{t('haccp.documents.superseded_by', { id: document.superseded_by_id, date: dayText(document.superseded_at?.slice(0, 10)) })}</small>
            </div>
          )}
        </EuiText>
      ),
    },
    validity,
    { name: t('haccp.documents.columns.status'), render: status },
    actions(false),
  ]
  const trainingColumns = [
    { field: 'person_name', name: t('haccp.documents.fields.person_name') },
    { field: 'course', name: t('haccp.documents.fields.course') },
    { field: 'hours', name: t('haccp.documents.fields.hours'), render: (hours) => hours ?? '—' },
    validity,
    { name: t('haccp.documents.columns.status'), render: status },
    actions(true),
  ]

  if (error && !data) {
    return (
      <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="haccp-documents-error">
        <EuiButton size="s" onClick={load} data-test-subj="haccp-documents-retry">{t('haccp.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!data) return <EuiSkeletonText lines={6} />

  const counts = data.training ?? { count: 0, expired: 0, expiring: 0 }
  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiText size="s" color="subdued"><p>{t('haccp.documents.description', { days: data.warning_days })}</p></EuiText>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFlexGroup gutterSize="m" alignItems="center" responsive={false}>
            <EuiFlexItem grow={false}>
              <EuiSwitch label={t('haccp.documents.include_history')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
                data-test-subj="haccp-documents-include-voided" />
            </EuiFlexItem>
            {canWrite && (
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton iconType="plusInCircle" onClick={() => setCreating({ personal: false })} data-test-subj="haccp-document-new">
                    {t('haccp.documents.new')}
                  </EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <EuiBasicTable
        items={data.results}
        columns={columns}
        noItemsMessage={t('haccp.documents.empty')}
        rowProps={(document) => ({ 'data-test-subj': `haccp-document-row-${document.id}` })}
        data-test-subj="haccp-documents-table"
      />
      <EuiHorizontalRule margin="l" />
      <div data-test-subj="haccp-training-section">
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false}>
          <EuiFlexItem><EuiTitle size="xs"><h3>{t('haccp.training.title')}</h3></EuiTitle></EuiFlexItem>
          {canTraining && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton size="s" iconType="plusInCircle" onClick={() => setCreating({ personal: true })} data-test-subj="haccp-training-new">
                  {t('haccp.training.new')}
                </EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
        <EuiSpacer size="s" />
        {canTraining && training ? (
          <EuiBasicTable
            items={training.results}
            columns={trainingColumns}
            noItemsMessage={t('haccp.training.empty')}
            rowProps={(document) => ({ 'data-test-subj': `haccp-training-row-${document.id}` })}
            data-test-subj="haccp-training-table"
          />
        ) : (
          <EuiCallOut size="s" iconType="lock" title={t('haccp.training.restricted')} data-test-subj="haccp-training-restricted">
            <p data-test-subj="haccp-training-counts">{t('haccp.training.counts', counts)}</p>
          </EuiCallOut>
        )}
      </div>
      {creating && (
        <DocumentFlyout
          personal={creating.personal}
          documents={creating.personal ? training?.results ?? [] : data.results}
          onClose={() => setCreating(null)}
          onSaved={(document) => {
            setCreating(null)
            addToast?.({ title: t('haccp.documents.saved', { title: document.title }), color: 'success' })
            load()
          }}
        />
      )}
      {voiding && (
        <VoidModal
          title={t('haccp.documents.void_title')}
          message={t('haccp.documents.void_message')}
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            await apiFetch(`${documentPath(voiding.document, voiding.personal)}void/`, { method: 'POST', body: { reason } })
            setVoiding(null)
            addToast?.({ title: t('haccp.documents.voided_toast'), color: 'success' })
            load()
          }}
        />
      )}
    </>
  )
}

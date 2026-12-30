import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Checkbox, Divider, Group, Pagination, Skeleton, Stack, Text, Title, Tooltip } from '@mantine/core'
import { IconDownload, IconPlus, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchPage, onDataChanged } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import DocumentFlyout from './DocumentFlyout'
import { DOCUMENTS_PATH, DOCUMENT_STATUS_TONES, REASON_MAX, TRAINING_PATH, VOID_REASON_MIN, documentPath, downloadFile, errorText } from './haccpApi'
import { formatDate } from '../../lib/format'

// The compliance documents with their validity (valid, expiring within the policy's days, expired,
// without expiry, voided, superseded by a newer one), the file, the void with a reason and a new
// one (haccp.write). The training certificates name a person: the ADMINS (haccp.training) see and
// record them, the office only their counts. Props: { user }
const PAGE_SIZE = 25
// the pages of a list the server pages (`next`, `previous`); an older server answers the whole list
const pagesOf = (answer) => (answer?.next || answer?.previous ? Math.ceil(answer.count / PAGE_SIZE) : 1)

export default function DocumentsTab({ user }) {
  const { t } = useTranslation()
  const canWrite = can(user, 'haccp.write')
  const canTraining = can(user, 'haccp.training')
  const [data, setData] = useState(null)
  const [training, setTraining] = useState(null)
  const [error, setError] = useState('')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [page, setPage] = useState(0)
  const [trainingPage, setTrainingPage] = useState(0)
  const [creating, setCreating] = useState(null) // { personal }
  const [voiding, setVoiding] = useState(null) // { document, personal }
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      // the history: the voided documents and the superseded ones
      const query = `?include_voided=${includeVoided}&include_superseded=${includeVoided}`
      const [documents, certificates] = await Promise.all([
        fetchPage(`${DOCUMENTS_PATH}${query}`, { page: page + 1, pageSize: PAGE_SIZE }),
        canTraining ? fetchPage(`${TRAINING_PATH}${query}`, { page: trainingPage + 1, pageSize: PAGE_SIZE }) : Promise.resolve(null),
      ])
      if (!mounted.current) return
      setData(documents)
      setTraining(certificates)
      setError('')
      // the page asked is gone: the first came
      if (documents.page !== page + 1) setPage(documents.page - 1)
      if (certificates && certificates.page !== trainingPage + 1) setTrainingPage(certificates.page - 1)
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.documents.load_failed'))
    }
  }, [includeVoided, canTraining, page, trainingPage])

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
      notify.error(errorText(err, 'haccp.download_failed'))
    }
  }

  const status = (document) => (
    <StatusBadge tone={DOCUMENT_STATUS_TONES[document.status] ?? 'neutral'} data-test-subj="haccp-document-status">
      {t(`haccp.document_status.${document.status}`, { count: Math.abs(document.days_left ?? 0) })}
    </StatusBadge>
  )
  const actions = (personal) => [
    {
      name: t('haccp.entries.download'),
      available: (document) => Boolean(document.file),
      render: (document) => (
        <Tooltip label={t('haccp.entries.download')}>
          <ActionIcon variant="subtle" aria-label={t('haccp.entries.download')} onClick={() => download(document, personal)} data-test-subj="haccp-document-download">
            <IconDownload size={18} />
          </ActionIcon>
        </Tooltip>
      ),
    },
    {
      name: t('haccp.entries.void'),
      available: (document) => (personal ? canTraining : canWrite) && !document.voided_at,
      render: (document) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setVoiding({ document, personal })} data-test-subj="haccp-document-void">
            {t('haccp.entries.void')}
          </Button>
        </OnlineOnly>
      ),
    },
  ]
  const validity = {
    name: t('haccp.documents.columns.validity'),
    render: (document) => `${formatDate(document.valid_from)} → ${document.valid_to ? formatDate(document.valid_to) : t('haccp.documents.no_end')}`,
  }

  const columns = [
    { field: 'kind', name: t('haccp.documents.columns.kind'), render: (kind) => t(`haccp.document_kinds.${kind}`) },
    {
      field: 'title',
      name: t('haccp.documents.columns.title'),
      render: (title, document) => (
        <Stack gap={0}>
          <Text size="sm"><Text span fw={700}>{title}</Text>{document.version ? ` · ${t('haccp.documents.version', { version: document.version })}` : ''}</Text>
          {(document.supplier || document.issuer) && <Text size="xs" c="dimmed">{[document.supplier, document.material, document.issuer].filter(Boolean).join(' · ')}</Text>}
          {document.superseded_by_id && (
            <Text size="xs" c="dimmed" data-test-subj="haccp-document-superseded-by">
              {t('haccp.documents.superseded_by', { id: document.superseded_by_id, date: formatDate(document.superseded_at?.slice(0, 10)) })}
            </Text>
          )}
        </Stack>
      ),
    },
    validity,
    { name: t('haccp.documents.columns.status'), render: status },
  ]
  const trainingColumns = [
    { field: 'person_name', name: t('haccp.documents.fields.person_name') },
    { field: 'course', name: t('haccp.documents.fields.course') },
    { field: 'hours', name: t('haccp.documents.fields.hours'), align: 'right', render: (hours) => hours ?? '—' },
    validity,
    { name: t('haccp.documents.columns.status'), render: status },
  ]

  if (error && !data) {
    return (
      <ErrorAlert error={error} data-test-subj="haccp-documents-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="haccp-documents-retry">
          {t('haccp.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!data) return <Stack gap="xs">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>

  const counts = data.training ?? { count: 0, expired: 0, expiring: 0 }
  return (
    <Stack gap="md">
      <Group justify="space-between" align="center" wrap="wrap">
        <Text size="sm" c="dimmed">{t('haccp.documents.description', { days: data.warning_days })}</Text>
        <Group gap="md" align="center" wrap="wrap">
          <Checkbox label={t('haccp.documents.include_history')} checked={includeVoided}
            onChange={(event) => { setIncludeVoided(event.currentTarget.checked); setPage(0); setTrainingPage(0) }}
            data-test-subj="haccp-documents-include-voided" />
          {canWrite && (
            <OnlineOnly>
              <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating({ personal: false })} data-test-subj="haccp-document-new">{t('haccp.documents.new')}</Button>
            </OnlineOnly>
          )}
        </Group>
      </Group>
      <Box data-test-subj="haccp-documents-table">
        <DataTable items={data.results} columns={columns} actions={actions(false)} searchable={false} stickyHeader={false} caption={t('haccp.page.tab_documents')}
          noItemsMessage={t('haccp.documents.empty')} rowProps={(document) => ({ 'data-test-subj': `haccp-document-row-${document.id}` })} />
      </Box>
      {pagesOf(data) > 1 && (
        <Group justify="flex-end">
          <Pagination total={pagesOf(data)} value={page + 1} onChange={(next) => setPage(next - 1)} data-test-subj="haccp-documents-pages" />
        </Group>
      )}
      <Divider />
      <Stack gap="sm" data-test-subj="haccp-training-section">
        <Group justify="space-between" align="center" wrap="nowrap">
          <Title order={3} size="h4">{t('haccp.training.title')}</Title>
          {canTraining && (
            <OnlineOnly>
              <Button size="sm" leftSection={<IconPlus size={16} />} onClick={() => setCreating({ personal: true })} data-test-subj="haccp-training-new">
                {t('haccp.training.new')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
        {canTraining && training ? (
          <Box data-test-subj="haccp-training-table">
            <DataTable items={training.results} columns={trainingColumns} actions={actions(true)} searchable={false} stickyHeader={false}
              caption={t('haccp.training.title')} noItemsMessage={t('haccp.training.empty')}
              rowProps={(document) => ({ 'data-test-subj': `haccp-training-row-${document.id}` })} />
            {pagesOf(training) > 1 && (
              <Group justify="flex-end" mt="xs">
                <Pagination total={pagesOf(training)} value={trainingPage + 1} onChange={(next) => setTrainingPage(next - 1)} data-test-subj="haccp-training-pages" />
              </Group>
            )}
          </Box>
        ) : (
          <Notice tone="info" title={t('haccp.training.restricted')} data-test-subj="haccp-training-restricted">
            <Text size="sm" data-test-subj="haccp-training-counts">{t('haccp.training.counts', counts)}</Text>
          </Notice>
        )}
      </Stack>
      {creating && (
        <DocumentFlyout
          personal={creating.personal}
          onClose={() => setCreating(null)}
          onSaved={(document) => {
            setCreating(null)
            notify.success(t('haccp.documents.saved', { title: document.title }))
            load()
          }}
        />
      )}
      {voiding && (
        <ReasonModal
          title={t('haccp.documents.void_title')}
          description={t('haccp.documents.void_message')}
          label={t('haccp.void.reason')}
          confirmLabel={t('haccp.void.confirm')}
          minLength={VOID_REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="haccp-void"
          onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            try {
              await apiFetch(`${documentPath(voiding.document, voiding.personal)}void/`, { method: 'POST', body: { reason } })
            } catch (err) {
              throw errorText(err, 'haccp.void.failed')
            }
            setVoiding(null)
            notify.success(t('haccp.documents.voided_toast'))
            load()
          }}
        />
      )}
    </Stack>
  )
}

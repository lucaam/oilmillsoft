import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, FileButton, Group, Modal, NativeSelect, Stack, Text, Tooltip } from '@mantine/core'
import { IconDownload, IconPaperclip, IconPlus, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchAll, onDataChanged } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, EmptyState, ErrorAlert, ReasonModal, StatusBadge, notify } from '../../ui'
import { useIdempotentSend } from '../sian/sianApi'
import AnalysisFlyout from './AnalysisFlyout'
import { CATEGORIES, PAGE_SIZE, REASON_MAX, REASON_MIN, categoryLabel, codeText, listQuery, ownerLabel, paths, qualityErrorText } from './qualityApi'
import { formatDate } from '../../lib/format'

const CATEGORY_TONES = Object.freeze({ evo: 'success', virgin: 'info', lampante: 'danger' })
const ACCEPT = '.pdf,.p7m,.png,.jpg,.jpeg,.xml'

// The certificate of an analysis: one file, kept in the protected archive. `onUpload(analysis,
// file)` returns a Promise: its error shows here and the modal stays open.
function CertificateModal({ analysis, onUpload, onCancel }) {
  const { t } = useTranslation()
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirm = async () => {
    if (busy || !file) return
    setBusy(true)
    setError('')
    try {
      await onUpload(analysis, file)
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal opened onClose={busy ? () => {} : onCancel} title={t('quality.analyses.attach_title', { number: analysis.report_number })}
      attributes={{ content: { 'data-test-subj': 'quality-analysis-certificate-modal' } }}>
      <Stack gap="md">
        <Text size="sm">{t('quality.analyses.attach_help')}</Text>
        <FileButton onChange={setFile} accept={ACCEPT} inputProps={{ 'data-test-subj': 'quality-analysis-file' }}>
          {(props) => (
            <Button {...props} variant="default" fullWidth leftSection={<IconPaperclip size={16} />}>
              {file ? file.name : t('quality.analyses.file_prompt')}
            </Button>
          )}
        </FileButton>
        <ErrorAlert error={error} data-test-subj="quality-analysis-certificate-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} disabled={busy} data-test-subj="quality-analysis-certificate-cancel">{t('quality.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={!file} onClick={confirm} data-test-subj="quality-analysis-certificate-confirm">
              {t('quality.analyses.attach')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// The tab "Analisi": the test reports, newest first, each with the category the limits of
// table A propose (the values out of range in its tooltip) next to the laboratory's, the
// certificate (download, STAFF; attach once) and the classifications resting on it. "Nuova
// analisi" (can(user, 'quality.write')) opens the AnalysisFlyout; "Storna" with a reason (409
// analysis_in_use while a classification rests on it). Filter by proposal.
export default function AnalysesTab({ user, laboratories = [], panels = [] }) {
  const { t } = useTranslation()
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [samples, setSamples] = useState([])
  const [voiding, setVoiding] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [attaching, setAttaching] = useState(null)
  const sender = useIdempotentSend()
  const canWrite = can(user, 'quality.write')

  const load = useCallback(async (signal) => {
    setLoading(true)
    try {
      setData(await apiFetch(`${paths.analyses}?${listQuery({ proposed_category: category }, { page, pageSize })}`, { signal }))
      setError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setError(qualityErrorText(err, 'quality.analyses.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [category, page, pageSize])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['quality.', 'sian.'], () => load()), [load])

  const openNew = async () => {
    try {
      setSamples(await fetchAll(`${paths.samples}?voided=false`))
      setCreating(true)
    } catch (err) {
      notify.error(qualityErrorText(err, 'quality.samples.load_failed'))
    }
  }

  const voidAnalysis = async (reason) => {
    const analysis = voiding
    try {
      await sender.send(`void-analysis:${analysis.id}`, (idempotencyKey) => apiFetch(paths.analysisVoid(analysis.id), { method: 'POST', body: { reason }, idempotencyKey }))
    } catch (err) {
      throw qualityErrorText(err, 'quality.analyses.void_failed')
    }
    setVoiding(null)
    notify.success(t('quality.analyses.void_done', { number: analysis.report_number }))
    load()
  }

  const upload = async (analysis, file) => {
    const form = new FormData()
    form.append('file', file)
    try {
      await apiFetch(paths.certificate(analysis.id), { method: 'POST', body: form })
    } catch (err) {
      throw new Error(qualityErrorText(err, 'quality.analyses.attach_failed'))
    }
    setAttaching(null)
    notify.success(t('quality.analyses.attached', { number: analysis.report_number }))
    load()
  }

  const fetchCertificate = async (analysis) => {
    setBusyId(analysis.id)
    try {
      // the certificate of the protected archive: saved with the server's name, never opened in a tab
      await downloadApiFile(paths.certificate(analysis.id), `rapporto-${analysis.report_number.replace(/[^\w.-]+/g, '_')}`)
    } catch (err) {
      notify.error(qualityErrorText(err, 'quality.analyses.download_failed'))
    } finally {
      setBusyId(null)
    }
  }

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    {
      field: 'report_number', name: t('quality.analyses.columns.report'), width: '170px',
      render: (number, analysis) => (
        <div>
          <Text size="sm" fw={600}>{number}</Text>
          <Text size="xs" c="dimmed">{formatDate(analysis.report_date)}</Text>
        </div>
      ),
    },
    {
      field: 'sample', name: t('quality.analyses.columns.sample'),
      render: (sample) => (
        <div>
          <Text size="sm">{sample.code}</Text>
          <Text size="xs" c="dimmed">{sample.tank ? `${sample.tank.code} · ${ownerLabel(sample.owner, sample.is_mill, t)}` : ownerLabel(sample.owner, false, t)}</Text>
        </div>
      ),
    },
    {
      field: 'proposed_category', name: t('quality.analyses.columns.proposed'), width: '170px',
      render: (proposed, analysis) => {
        const details = [
          ...analysis.proposal.out_of_range.map((item) => t('quality.analyses.out_of_range', {
            parameter: t(`quality.parameters.${item.parameter}`), value: item.value, category: categoryLabel(item.category, t),
            comparison: t(`quality.comparisons.${item.comparison}`), limit: item.limit,
          })),
          ...analysis.proposal_reasons.map((code) => codeText(code)),
        ]
        return (
          <Tooltip label={details.length ? details.join(' · ') : t('quality.analyses.within_limits')}>
            <Box component="span" display="inline-flex">
              <StatusBadge tone={CATEGORY_TONES[proposed] ?? 'warning'} data-test-subj={`quality-analysis-proposed-${analysis.id}`}>
                {categoryLabel(proposed, t)}
              </StatusBadge>
            </Box>
          </Tooltip>
        )
      },
    },
    {
      field: 'lab_category', name: t('quality.analyses.columns.lab_category'), width: '140px',
      render: (value, analysis) => <span data-test-subj={`quality-analysis-lab-${analysis.id}`}>{value ? categoryLabel(value, t) : '—'}</span>,
    },
    {
      field: 'laboratory', name: t('quality.analyses.columns.laboratory'),
      render: (laboratory, analysis) => (
        <div>
          <Group gap={4} wrap="wrap">
            <Text size="sm">{laboratory ? laboratory.name : '—'}</Text>
            {laboratory && laboratory.state !== 'accredited' && <StatusBadge tone="warning">{t(`quality.lab_states.${laboratory.state}`)}</StatusBadge>}
          </Group>
          {analysis.panel && (
            <Text size="xs" c="dimmed">{analysis.panel.name}{analysis.panel.state !== 'recognized' ? ` · ${t(`quality.panel_states.${analysis.panel.state}`)}` : ''}</Text>
          )}
        </div>
      ),
    },
    {
      field: 'certificate', name: t('quality.analyses.columns.certificate'), width: '150px',
      render: (certificate, analysis) => (certificate ? (
        <Button variant="subtle" size="xs" leftSection={<IconDownload size={14} />} loading={busyId === analysis.id} onClick={() => fetchCertificate(analysis)}
          data-test-subj={`quality-analysis-certificate-${analysis.id}`}>{t('quality.analyses.download')}</Button>
      ) : (canWrite && !analysis.voided ? (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconPaperclip size={14} />} loading={busyId === analysis.id} onClick={() => setAttaching(analysis)}
            data-test-subj={`quality-analysis-attach-${analysis.id}`}>{t('quality.analyses.attach')}</Button>
        </OnlineOnly>
      ) : '—')),
    },
    {
      name: t('quality.actions'), hideable: false, width: '150px',
      render: (analysis) => {
        if (analysis.voided) return <StatusBadge data-test-subj={`quality-analysis-voided-${analysis.id}`}>{t('quality.voided')}</StatusBadge>
        if (analysis.classification_ids.length) {
          return <StatusBadge variant="outline" data-test-subj={`quality-analysis-in-use-${analysis.id}`}>{t('quality.analyses.in_use', { count: analysis.classification_ids.length })}</StatusBadge>
        }
        return canWrite ? (
          <OnlineOnly showReason={false}>
            <Button variant="subtle" size="xs" color="red" leftSection={<IconX size={14} />} onClick={() => setVoiding(analysis)}
              data-test-subj={`quality-analysis-void-${analysis.id}`}>{t('quality.void')}</Button>
          </OnlineOnly>
        ) : null
      },
    },
  ]

  return (
    <Stack gap="md" data-test-subj="quality-analyses">
      <Group gap="md" align="flex-end" wrap="wrap">
        <NativeSelect
          label={t('quality.analyses.filters.proposed')}
          miw={220}
          value={category}
          onChange={(event) => { setCategory(event.currentTarget.value); setPage(0) }}
          data={[{ value: '', label: t('quality.analyses.filters.any') }, ...CATEGORIES.map((value) => ({ value, label: categoryLabel(value, t) })),
            { value: 'none', label: t('quality.categories.none') }]}
          data-test-subj="quality-analyses-category"
        />
        <Box flex={1} />
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={openNew} data-test-subj="quality-analysis-new">{t('quality.analyses.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      {error && (
        <ErrorAlert error={error} data-test-subj="quality-analyses-error">
          <Button mt="xs" size="xs" variant="outline" color="red" onClick={() => load()} data-test-subj="quality-analyses-retry">{t('quality.retry')}</Button>
        </ErrorAlert>
      )}
      {!(error && items.length === 0) && (
        <Box data-test-subj="quality-analyses-table">
          <DataTable
            tableId="quality-analyses"
            items={items}
            columns={columns}
            loading={loading}
            searchable={false}
            caption={t('quality.analyses.caption')}
            noItemsMessage={<EmptyState title={t('quality.analyses.empty')} data-test-subj="quality-analyses-empty" />}
            rowProps={(analysis) => ({ 'data-test-subj': `quality-analysis-row-${analysis.id}` })}
            pagination={{ total: data?.count ?? 0, pageIndex: page, pageSize, onChange: (next) => { setPage(next.pageIndex); setPageSize(next.pageSize) } }}
          />
        </Box>
      )}
      {creating && (
        <AnalysisFlyout samples={samples} laboratories={laboratories} panels={panels} onClose={() => setCreating(false)} onDone={({ analysis, warnings }) => {
          setCreating(false)
          notify.success(
            t('quality.analyses.done', { number: analysis.report_number, category: categoryLabel(analysis.proposed_category, t) }),
            warnings.map((warning) => codeText(warning.code, warning)).join(' · ') || undefined,
          )
          load()
        }} />
      )}
      {attaching && <CertificateModal analysis={attaching} onUpload={upload} onCancel={() => setAttaching(null)} />}
      {voiding && (
        <ReasonModal
          title={t('quality.analyses.void_title', { number: voiding.report_number })}
          description={t('quality.analyses.void_help')}
          confirmLabel={t('quality.analyses.void_confirm')}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="quality-analysis-void"
          onConfirm={voidAnalysis}
          onClose={() => setVoiding(null)}
        />
      )}
    </Stack>
  )
}

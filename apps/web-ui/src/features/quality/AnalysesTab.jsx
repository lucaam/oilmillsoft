import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, apiFetchBlob, fetchAll, onDataChanged } from '../../lib/api'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import SianReasonModal from '../sian/SianReasonModal'
import { useIdempotentSend } from '../sian/sianApi'
import AnalysisFlyout from './AnalysisFlyout'
import { CATEGORIES, PAGE_SIZE, categoryLabel, codeText, listQuery, ownerLabel, paths, qualityErrorText } from './qualityApi'

const CATEGORY_COLORS = Object.freeze({ evo: 'success', virgin: 'primary', lampante: 'danger' })

// The browser's download of a file the API serves (the certificate: an attachment, no-store)
function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// The certificate of an analysis attached (`quality-analysis-certificate-modal`): one file
// (`quality-analysis-file`), kept in the protected archive. `onUpload(analysis, file)` returns a
// Promise: its error shows here and the modal stays open.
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
    <EuiModal onClose={onCancel} data-test-subj="quality-analysis-certificate-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('quality.analyses.attach_title', { number: analysis.report_number })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t('quality.analyses.attach_help')}</p></EuiText>
        <EuiSpacer size="s" />
        <EuiFilePicker fullWidth accept=".pdf,.p7m,.png,.jpg,.jpeg,.xml" initialPromptText={t('quality.analyses.file_prompt')}
          onChange={(files) => setFile(files?.[0] ?? null)} data-test-subj="quality-analysis-file" />
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="quality-analysis-certificate-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj="quality-analysis-certificate-cancel">{t('quality.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={!file} onClick={confirm} data-test-subj="quality-analysis-certificate-confirm">
            {t('quality.analyses.attach')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// The tab "Analisi" (`quality-tab-analyses`; §1.2, Q-01…Q-06, Q-18, Q-19): the test reports,
// newest first (`quality-analyses-table`, rows `quality-analysis-row-<id>`), each with the
// category the limits of table A propose (`quality-analysis-proposed-<id>`, the values out of range
// in its tooltip) next to the laboratory's (`quality-analysis-lab-<id>`), the certificate
// (`quality-analysis-certificate-<id>`: download, STAFF, never under MEDIA; attach
// `quality-analysis-attach-<id>` once) and the classifications resting on it. "Nuova analisi"
// (`quality-analysis-new`, can(user, 'quality.write')) opens the AnalysisFlyout; "Storna"
// (`quality-analysis-void-<id>`) with a reason (409 analysis_in_use while a classification rests on
// it). Filter by proposal (`quality-analyses-category`).
// Props: { user, laboratories, panels }
export default function AnalysesTab({ user, laboratories = [], panels = [] }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
      addToast({ title: qualityErrorText(err, 'quality.samples.load_failed'), color: 'danger' })
    }
  }

  const voidAnalysis = async ({ reason }) => {
    const analysis = voiding
    try {
      await sender.send(`void-analysis:${analysis.id}`, (idempotencyKey) => apiFetch(paths.analysisVoid(analysis.id), { method: 'POST', body: { reason }, idempotencyKey }))
    } catch (err) {
      throw new Error(qualityErrorText(err, 'quality.analyses.void_failed'))
    }
    setVoiding(null)
    addToast({ title: t('quality.analyses.void_done', { number: analysis.report_number }), color: 'success' })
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
    addToast({ title: t('quality.analyses.attached', { number: analysis.report_number }), color: 'success' })
    load()
  }

  const fetchCertificate = async (analysis) => {
    setBusyId(analysis.id)
    try {
      const { blob } = await apiFetchBlob(paths.certificate(analysis.id))
      download(blob, `rapporto-${analysis.report_number.replace(/[^\w.-]+/g, '_')}`)
    } catch (err) {
      addToast({ title: qualityErrorText(err, 'quality.analyses.download_failed'), color: 'danger' })
    } finally {
      setBusyId(null)
    }
  }

  const items = useMemo(() => data?.results ?? [], [data])
  const columns = [
    {
      field: 'report_number', name: t('quality.analyses.columns.report'), width: '170px',
      render: (number, analysis) => (
        <EuiText size="s"><strong>{number}</strong><div><small>{analysis.report_date}</small></div></EuiText>
      ),
    },
    {
      field: 'sample', name: t('quality.analyses.columns.sample'),
      render: (sample) => (
        <EuiText size="s">
          {sample.code}
          <div><small>{sample.tank ? `${sample.tank.code} · ${ownerLabel(sample.owner, sample.is_mill, t)}` : ownerLabel(sample.owner, false, t)}</small></div>
        </EuiText>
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
          <EuiToolTip content={details.length ? details.join(' · ') : t('quality.analyses.within_limits')}>
            <EuiBadge color={CATEGORY_COLORS[proposed] ?? 'warning'} data-test-subj={`quality-analysis-proposed-${analysis.id}`}>
              {categoryLabel(proposed, t)}
            </EuiBadge>
          </EuiToolTip>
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
        <EuiText size="s">
          {laboratory ? laboratory.name : '—'}
          {laboratory && laboratory.state !== 'accredited' && <EuiBadge color="warning">{t(`quality.lab_states.${laboratory.state}`)}</EuiBadge>}
          {analysis.panel && <div><small>{analysis.panel.name}{analysis.panel.state !== 'recognized' ? ` · ${t(`quality.panel_states.${analysis.panel.state}`)}` : ''}</small></div>}
        </EuiText>
      ),
    },
    {
      field: 'certificate', name: t('quality.analyses.columns.certificate'), width: '150px',
      render: (certificate, analysis) => (certificate ? (
        <EuiButtonEmpty size="s" iconType="download" isLoading={busyId === analysis.id} onClick={() => fetchCertificate(analysis)} css={target}
          data-test-subj={`quality-analysis-certificate-${analysis.id}`}>{t('quality.analyses.download')}</EuiButtonEmpty>
      ) : (canWrite && !analysis.voided ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" iconType="paperClip" isLoading={busyId === analysis.id} onClick={() => setAttaching(analysis)} css={target}
            data-test-subj={`quality-analysis-attach-${analysis.id}`}>{t('quality.analyses.attach')}</EuiButtonEmpty>
        </OnlineOnly>
      ) : '—')),
    },
    {
      name: t('quality.actions'), width: '150px',
      render: (analysis) => {
        if (analysis.voided) return <EuiBadge color="default" data-test-subj={`quality-analysis-voided-${analysis.id}`}>{t('quality.voided')}</EuiBadge>
        if (analysis.classification_ids.length) {
          return <EuiBadge color="hollow" data-test-subj={`quality-analysis-in-use-${analysis.id}`}>{t('quality.analyses.in_use', { count: analysis.classification_ids.length })}</EuiBadge>
        }
        return canWrite ? (
          <OnlineOnly showReason={false}>
            <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => setVoiding(analysis)} css={target}
              data-test-subj={`quality-analysis-void-${analysis.id}`}>{t('quality.void')}</EuiButtonEmpty>
          </OnlineOnly>
        ) : null
      },
    },
  ]

  return (
    <div data-test-subj="quality-analyses">
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem grow={false} style={{ minWidth: 220 }}>
          <EuiFormRow label={t('quality.analyses.filters.proposed')}>
            <EuiSelect value={category} onChange={(event) => { setCategory(event.target.value); setPage(0) }} css={target}
              options={[{ value: '', text: t('quality.analyses.filters.any') }, ...CATEGORIES.map((value) => ({ value, text: categoryLabel(value, t) })),
                { value: 'none', text: t('quality.categories.none') }]}
              data-test-subj="quality-analyses-category" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem />
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plusInCircle" onClick={openNew} css={target} data-test-subj="quality-analysis-new">{t('quality.analyses.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="quality-analyses-error">
            <EuiButton size="s" color="danger" onClick={() => load()} css={target} data-test-subj="quality-analyses-retry">{t('quality.retry')}</EuiButton>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {!error && data && items.length === 0 ? (
        <EuiEmptyPrompt iconType="visBarVertical" title={<h3>{t('quality.analyses.empty')}</h3>} data-test-subj="quality-analyses-empty" />
      ) : (
        <EuiBasicTable
          tableCaption={t('quality.analyses.caption')}
          items={items}
          columns={columns}
          loading={loading}
          rowProps={(analysis) => ({ 'data-test-subj': `quality-analysis-row-${analysis.id}` })}
          pagination={{ pageIndex: page, pageSize, totalItemCount: data?.count ?? 0, pageSizeOptions: [25, 50, 100] }}
          onChange={({ page: next }) => {
            if (next) {
              setPage(next.index)
              setPageSize(next.size)
            }
          }}
          data-test-subj="quality-analyses-table"
        />
      )}
      {creating && (
        <AnalysisFlyout samples={samples} laboratories={laboratories} panels={panels} onClose={() => setCreating(false)} onDone={({ analysis, warnings }) => {
          setCreating(false)
          addToast({ title: t('quality.analyses.done', { number: analysis.report_number, category: categoryLabel(analysis.proposed_category, t) }), color: 'success',
            text: warnings.map((warning) => codeText(warning.code, warning)).join(' · ') || undefined })
          load()
        }} />
      )}
      {attaching && <CertificateModal analysis={attaching} onUpload={upload} onCancel={() => setAttaching(null)} />}
      {voiding && (
        <SianReasonModal title={t('quality.analyses.void_title', { number: voiding.report_number })} description={t('quality.analyses.void_help')}
          confirmText={t('quality.void')} danger testSubj="quality-analysis-void" onConfirm={voidAnalysis} onCancel={() => setVoiding(null)} />
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { fetchAll, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys } from '../stock/stockFormat'
import { createPrint, loadArticles, loadLotLabelData, loadPrints, loadTemplates, previewPrint, printLabels, saveLotLabelData } from './labelsApi'
import { labelsErrorText, labelsWarningText, parseCount } from './labelsModel'

// The composed label: its panels as the PDF prints them (`label-preview`, panels
// `label-preview-front` and `label-preview-back`, one block per field `label-preview-<field>`).
export function LabelPreview({ content }) {
  const { t } = useTranslation()
  if (!content) return null
  return (
    <EuiFlexGroup gutterSize="m" wrap data-test-subj="label-preview">
      {['front', 'back'].filter((panel) => content.panels?.[panel]?.length).map((panel) => (
        <EuiFlexItem key={panel} style={{ minWidth: '14rem' }}>
          <EuiPanel hasBorder paddingSize="s" data-test-subj={`label-preview-${panel}`}>
            <EuiText size="xs" color="subdued"><h5>{t(`labels.templates.panel_${panel}`)}</h5></EuiText>
            {content.panels[panel].map((block) => (
              <div key={block.field} data-test-subj={`label-preview-${block.field}`}>
                {block.image && <EuiBadge color="success" data-test-subj={`label-preview-${block.field}-image`}>{t('labels.prints.organic_logo')}</EuiBadge>}
                {block.lines.map((line, index) => (
                  <EuiText key={index} size="xs" style={{ fontWeight: block.bold ? 700 : 400 }}><p>{line}</p></EuiText>
                ))}
              </div>
            ))}
          </EuiPanel>
        </EuiFlexItem>
      ))}
    </EuiFlexGroup>
  )
}

function WarningList({ warnings, testSubj }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <EuiCallOut size="s" color="warning" iconType="warning" title={t('labels.warnings_title')} data-test-subj={testSubj}>
      <ul>{warnings.map((warning, index) => <li key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{labelsWarningText(t, warning)}</li>)}</ul>
    </EuiCallOut>
  )
}

// the maximum values at the TMC of a lot (Reg. UE 2022/2104 art. 10 lett. d), their decimals
const TMC_MAXIMA = Object.freeze([
  { field: 'tmc_max_acidity', analysis: 'free_acidity', places: 2 },
  { field: 'tmc_max_peroxides', analysis: 'peroxide_value', places: 1 },
  { field: 'tmc_max_waxes', analysis: 'waxes', places: 0 },
  { field: 'tmc_max_k232', analysis: 'k232', places: 2 },
  { field: 'tmc_max_k270', analysis: 'k_ext', places: 2 },
])
const maximumOk = (text, places) => {
  const value = String(text ?? '').trim().replace(',', '.')
  if (value === '') return true
  const pattern = places > 0 ? new RegExp(`^\\d{1,5}(\\.\\d{1,${places}})?$`) : /^\d{1,6}$/
  return pattern.test(value)
}

// The maximum values foreseen at the TMC of a lot (`label-lot-tmc`, fields `label-lot-tmc-<field>`,
// `label-lot-tmc-save`): what a label declaring the acidity prints as one block with peroxides, waxes and
// UV (domain fix A-5); each never below the lot's analysis (shown next to it), which stays the evidence.
// Props: { runId, onSaved() }
export function TmcMaximaPanel({ runId, onSaved }) {
  const { t } = useTranslation()
  const [data, setData] = useState(null)
  const [form, setForm] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    const request = new AbortController()
    loadLotLabelData(runId, { signal: request.signal })
      .then((answer) => {
        setData(answer)
        setForm(Object.fromEntries(TMC_MAXIMA.map(({ field }) => [field, answer[field] ?? ''])))
      })
      .catch((failure) => { if (failure?.name !== 'AbortError') setError(labelsErrorText(t, failure, 'labels.prints.tmc_load_failed')) })
    return () => request.abort()
  }, [runId, t])
  if (!data) return error ? <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="label-lot-tmc-error" /> : null
  const valid = TMC_MAXIMA.every(({ field, places }) => maximumOk(form[field], places))
  const changes = Object.fromEntries(TMC_MAXIMA.filter(({ field }) => String(form[field] ?? '') !== String(data[field] ?? ''))
    .map(({ field }) => [field, String(form[field]).trim() === '' ? null : String(form[field]).trim().replace(',', '.')]))
  const save = async () => {
    if (busy || !valid || Object.keys(changes).length === 0) return
    setBusy(true)
    setError(null)
    try {
      const answer = await saveLotLabelData(runId, changes)
      setData(answer)
      setForm(Object.fromEntries(TMC_MAXIMA.map(({ field }) => [field, answer[field] ?? ''])))
      onSaved?.()
    } catch (failure) {
      setError(labelsErrorText(t, failure, 'labels.prints.tmc_failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <EuiPanel hasBorder paddingSize="s" data-test-subj="label-lot-tmc">
      <EuiText size="s"><h4>{t('labels.prints.tmc_title')}</h4></EuiText>
      <EuiText size="xs" color="subdued"><p>{t('labels.prints.tmc_help')}</p></EuiText>
      <EuiFlexGroup gutterSize="s" wrap>
        {TMC_MAXIMA.map(({ field, analysis, places }) => (
          <EuiFlexItem key={field} style={{ minWidth: '9rem' }}>
            <EuiFormRow label={t(`labels.prints.${field}`)} isInvalid={!maximumOk(form[field], places)}
              helpText={data.analysis?.[analysis] != null ? t('labels.prints.tmc_analysis', { value: data.analysis[analysis] }) : undefined}>
              <EuiFieldNumber value={form[field] ?? ''} step={places > 0 ? 1 / 10 ** places : 1} min={0} disabled={busy}
                onChange={(event) => setForm({ ...form, [field]: event.target.value })} data-test-subj={`label-lot-tmc-${field}`} />
            </EuiFormRow>
          </EuiFlexItem>
        ))}
      </EuiFlexGroup>
      {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="label-lot-tmc-error" />}
      <EuiSpacer size="s" />
      <OnlineOnly>
        <EuiButton size="s" onClick={save} isLoading={busy} isDisabled={!valid || Object.keys(changes).length === 0}
          data-test-subj="label-lot-tmc-save">{t('labels.prints.tmc_save')}</EuiButton>
      </OnlineOnly>
    </EuiPanel>
  )
}

// A print from a lot (`label-print-flyout`, `label-print-<field>`): the lot (of the mill, or of a
// customer: its label follows the policy `third_party_label_mode`), the article and the template,
// the units of the format plus the spare ones; the preview (`label-print-preview`) shows the label
// and its warnings; the print (`label-print-save`, can(user, 'labels.print')) freezes it and opens
// the PDF.
function PrintFlyout({ onClose, onPrinted }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [lots, setLots] = useState([])
  const [articles, setArticles] = useState([])
  const [templates, setTemplates] = useState([])
  const [form, setForm] = useState({ run_id: '', article_id: '', template_id: '', units: '', spare: '0', best_before_style: 'day' })
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const keys = useRef(attemptKeys())

  useEffect(() => {
    const request = new AbortController()
    Promise.all([fetchAll('/bottling/lots/?open=1', { signal: request.signal }), loadArticles({ signal: request.signal }), loadTemplates({ signal: request.signal })])
      .then(([lotList, articleList, templateList]) => {
        setLots(lotList.filter((lot) => !lot.reversed_at))
        setArticles(articleList.filter((article) => article.is_active))
        setTemplates(templateList.filter((template) => template.is_active))
      })
      .catch((failure) => { if (failure?.name !== 'AbortError') setError(labelsErrorText(t, failure, 'labels.prints.load_failed')) })
    return () => request.abort()
  }, [t])

  const lot = lots.find((item) => String(item.id) === form.run_id)
  const chosen = articles.find((article) => String(article.id) === form.article_id)
  const formatIds = new Set((lot?.lines || []).map((line) => line.format?.id))
  const fitting = articles.filter((article) => !lot || formatIds.has(article.format?.id))
  const units = parseCount(form.units, { optional: true })
  const spare = parseCount(form.spare, { zero: true })
  const valid = form.run_id !== '' && form.template_id !== '' && units !== null && spare !== null
  const body = () => ({
    run_id: Number(form.run_id), template_id: Number(form.template_id), best_before_style: form.best_before_style, spare,
    ...(form.article_id ? { article_id: Number(form.article_id) } : {}), ...(units !== undefined ? { units } : {}),
  })
  const change = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value })
    setPreview(null)
    setError(null)
  }

  const show = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      setPreview(await previewPrint(body()))
    } catch (failure) {
      setPreview(null)
      setError(labelsErrorText(t, failure, 'labels.prints.preview_failed'))
    } finally {
      setBusy(false)
    }
  }

  const print = async (event) => {
    event?.preventDefault?.()
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    const payload = body()
    try {
      const answer = await createPrint(payload, { idempotencyKey: keys.current.keyFor(payload) })
      keys.current.settle()
      await printLabels(answer.print)
      onPrinted(answer)
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      setError(labelsErrorText(t, failure, 'labels.prints.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="label-print-title" data-test-subj="label-print-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="label-print-title">{t('labels.prints.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="label-print-form" onSubmit={print} noValidate>
          <EuiFormRow label={t('labels.prints.lot')} fullWidth>
            <EuiSelect fullWidth value={form.run_id} hasNoInitialSelection disabled={busy} onChange={change('run_id')} data-test-subj="label-print-lot"
              options={lots.map((item) => ({ value: String(item.id), text: `${item.lot_code} · ${item.mill_lot ? t('labels.prints.mill_lot') : t('labels.prints.customer_lot', { number: item.customer?.customer_number ?? '' })}` }))} />
          </EuiFormRow>
          {lot && !lot.mill_lot && <EuiText size="xs" color="subdued" data-test-subj="label-print-third-party"><p>{t('labels.prints.third_party_help')}</p></EuiText>}
          <EuiFormRow label={t('labels.prints.article')} fullWidth helpText={lot && !lot.mill_lot ? t('labels.prints.article_optional') : undefined}>
            <EuiSelect fullWidth value={form.article_id} disabled={busy} onChange={change('article_id')} data-test-subj="label-print-article"
              options={[{ value: '', text: t('labels.prints.no_article') }, ...fitting.map((article) => ({ value: String(article.id), text: `${article.code} - ${article.name}` }))]} />
          </EuiFormRow>
          {lot && chosen?.claim_acidity && (
            <>
              <TmcMaximaPanel key={lot.id} runId={lot.id} onSaved={() => setPreview(null)} />
              <EuiSpacer size="s" />
            </>
          )}
          <EuiFormRow label={t('labels.prints.template')} fullWidth>
            <EuiSelect fullWidth value={form.template_id} hasNoInitialSelection disabled={busy} onChange={change('template_id')} data-test-subj="label-print-template"
              options={templates.map((template) => ({ value: String(template.id), text: `${template.code} v${template.version} - ${template.name}` }))} />
          </EuiFormRow>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.prints.units')} helpText={t('labels.prints.units_help')} isInvalid={units === null}>
                <EuiFieldNumber min={1} step={1} value={form.units} disabled={busy} onChange={change('units')} data-test-subj="label-print-units" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.prints.spare')} isInvalid={spare === null}>
                <EuiFieldNumber min={0} step={1} value={form.spare} disabled={busy} onChange={change('spare')} data-test-subj="label-print-spare" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.prints.best_before_style')}>
                <EuiSelect value={form.best_before_style} disabled={busy} onChange={change('best_before_style')} data-test-subj="label-print-style"
                  options={['day', 'month'].map((style) => ({ value: style, text: t(`labels.prints.style_${style}`) }))} />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="label-print-error" /></>}
          {preview && (
            <>
              <EuiSpacer size="m" />
              <EuiText size="s" data-test-subj="label-print-counts"><p>{t('labels.prints.counts', { labels: preview.counts.labels, columns: preview.counts.grid[0], rows: preview.counts.grid[1] })}</p></EuiText>
              <WarningList warnings={preview.warnings} testSubj="label-print-warnings" />
              <EuiSpacer size="s" />
              <LabelPreview content={preview.content} />
            </>
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="label-print-cancel">{t('labels.close')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFlexGroup gutterSize="s" responsive={false}>
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton isLoading={busy} isDisabled={!valid} onClick={show} css={target} data-test-subj="label-print-preview">{t('labels.prints.preview')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton type="submit" form="label-print-form" fill isLoading={busy} isDisabled={!valid || !preview} css={target} data-test-subj="label-print-save">{t('labels.prints.print')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Stampe" (`products-tab-prints`): the prints of labels (`label-print-table`, rows
// `label-print-row-<id>`) with their lot, article, template version, counts and warnings; a new
// print (`label-print-new`) and a reprint of the frozen snapshot (`label-print-reprint`), both with
// can(user, 'labels.print').
export default function PrintsTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const printer = can(user, 'labels.print')
  const [prints, setPrints] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [creating, setCreating] = useState(false)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setPrints(await loadPrints({ signal: request.signal }))
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(labelsErrorText(t, failure, 'labels.prints.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['labels.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const reprint = async (row) => {
    try {
      await printLabels(row)
      load()
    } catch (failure) {
      addToast({ title: labelsErrorText(t, failure, 'labels.prints.failed'), color: 'danger' })
    }
  }

  const columns = [
    { field: 'printed_at', name: t('labels.prints.when'), render: (value) => formatDateTime(value) },
    { field: 'lot_code', name: t('labels.prints.lot') },
    { field: 'article', name: t('labels.prints.article'), render: (article, row) => (article ? article.code : t(`labels.prints.mode_${row.mode}`)) },
    { field: 'template', name: t('labels.prints.template'), render: (template) => (template ? `${template.code} v${template.version}` : '—') },
    { field: 'labels', name: t('labels.prints.labels'), render: (labels, row) => t('labels.prints.labels_count', { labels, units: row.units, spare: row.spare }) },
    { field: 'print_count', name: t('labels.prints.print_count') },
    {
      field: 'warnings', name: t('labels.articles.warnings'), sortable: false,
      render: (warnings) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          {(warnings || []).map((warning) => <EuiFlexItem grow={false} key={warning.code}><EuiBadge color="warning">{labelsWarningText(t, warning)}</EuiBadge></EuiFlexItem>)}
        </EuiFlexGroup>
      ),
    },
    ...(printer ? [{
      field: 'id', name: t('labels.actions'), sortable: false,
      render: (_id, row) => (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" iconType="document" onClick={() => reprint(row)} css={target} data-test-subj="label-print-reprint">{t('labels.prints.reprint')}</EuiButtonEmpty>
        </OnlineOnly>
      ),
    }] : []),
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('labels.prints.description')}</p></EuiText></EuiFlexItem>
        {printer && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="document" onClick={() => setCreating(true)} css={target} data-test-subj="label-print-new">{t('labels.prints.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <div data-test-subj="label-print-table">
        <DataTable
          tableId="labels-prints"
          loading={loading && prints.length === 0}
          error={error && prints.length === 0 ? error : undefined}
          onRetry={load}
          items={prints}
          columns={columns}
          rowHeader="lot_code"
          caption={t('labels.prints.caption')}
          searchProps={{ placeholder: t('labels.prints.search') }}
          initialSort={{ field: 'printed_at', direction: 'desc' }}
          noItemsMessage={t('labels.prints.empty')}
          rowProps={(row) => ({ 'data-test-subj': `label-print-row-${row.id}` })}
        />
      </div>
      {creating && <PrintFlyout onClose={() => setCreating(false)} onPrinted={(answer) => {
        addToast({ title: t('labels.prints.printed', { lot: answer.print.lot_code }), color: 'success' })
        load()
      }} />}
    </>
  )
}

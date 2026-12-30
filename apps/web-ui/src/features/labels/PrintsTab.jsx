import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, List, NativeSelect, Paper, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { IconPrinter } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { fetchAll, onDataChanged } from '../../lib/api'
import { apiDecimal, formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, StatusBadge, notify } from '../../ui'
import { attemptKeys } from '../stock/stockFormat'
import { createPrint, loadArticles, loadLotLabelData, loadPrints, loadTemplates, previewPrint, printLabels, saveLotLabelData } from './labelsApi'
import { labelsErrorText, labelsWarningText, parseCount } from './labelsModel'

// The composed label: its panels as the PDF prints them, one block per field.
export function LabelPreview({ content }) {
  const { t } = useTranslation()
  if (!content) return null
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md" data-test-subj="label-preview">
      {['front', 'back'].filter((panel) => content.panels?.[panel]?.length).map((panel) => (
        <Paper key={panel} withBorder p="sm" miw="14rem" data-test-subj={`label-preview-${panel}`}>
          <Text size="xs" c="dimmed" fw={600}>{t(`labels.templates.panel_${panel}`)}</Text>
          {content.panels[panel].map((block) => (
            <div key={block.field} data-test-subj={`label-preview-${block.field}`}>
              {block.image && <StatusBadge tone="success" data-test-subj={`label-preview-${block.field}-image`}>{t('labels.prints.organic_logo')}</StatusBadge>}
              {block.lines.map((line, index) => (
                <Text key={index} size="xs" fw={block.bold ? 700 : 400}>{line}</Text>
              ))}
            </div>
          ))}
        </Paper>
      ))}
    </SimpleGrid>
  )
}

function WarningList({ warnings, testSubj }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <Notice tone="warning" title={t('labels.warnings_title')} data-test-subj={testSubj}>
      <List size="sm">
        {warnings.map((warning, index) => <List.Item key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{labelsWarningText(t, warning)}</List.Item>)}
      </List>
    </Notice>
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
const lotForm = (answer) => Object.fromEntries(['best_before', ...TMC_MAXIMA.map(({ field }) => field)].map((field) => [field, answer[field] ?? '']))
const maximumOk = (text, places) => {
  const value = apiDecimal(text)
  if (value === '') return true
  const pattern = places > 0 ? new RegExp(`^\\d{1,5}(\\.\\d{1,${places}})?$`) : /^\d{1,6}$/
  return pattern.test(value)
}

// The label data of a lot: its TMC, which changes only until the lot's first print (409
// lot_has_prints), and, for an article that declares the acidity (`maxima`), the maximum values
// at the TMC that the label prints with it, each never below the lot's analysis (shown next to
// it). Props: { runId, maxima, onSaved() }
export function LotLabelDataPanel({ runId, maxima, onSaved }) {
  const { t } = useTranslation()
  const [data, setData] = useState(null)
  const [form, setForm] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [tmcError, setTmcError] = useState(null)
  useEffect(() => {
    const request = new AbortController()
    loadLotLabelData(runId, { signal: request.signal })
      .then((answer) => {
        setData(answer)
        setForm(lotForm(answer))
      })
      .catch((failure) => { if (failure?.name !== 'AbortError') setError(labelsErrorText(t, failure, 'labels.prints.tmc_load_failed')) })
    return () => request.abort()
  }, [runId, t])
  if (!data) return <ErrorAlert error={error} data-test-subj="label-lot-tmc-error" />
  const valid = !maxima || TMC_MAXIMA.every(({ field, places }) => maximumOk(form[field], places))
  // printed by the lot's first label: read only from then on (409 lot_has_prints)
  const tmcLocked = data.best_before_editable === false
  // a TMC is never taken away (the server wants one): an emptied date sends nothing
  const changes = Object.fromEntries([...(tmcLocked ? [] : ['best_before']), ...(maxima ? TMC_MAXIMA.map(({ field }) => field) : [])]
    .filter((field) => String(form[field] ?? '') !== String(data[field] ?? '') && (field !== 'best_before' || form.best_before))
    .map((field) => [field, field === 'best_before' ? form.best_before : apiDecimal(form[field]) || null]))
  const save = async () => {
    if (busy || !valid || Object.keys(changes).length === 0) return
    setBusy(true)
    setError(null)
    setTmcError(null)
    try {
      const answer = await saveLotLabelData(runId, changes)
      setData(answer)
      setForm(lotForm(answer))
      onSaved?.()
    } catch (failure) {
      const text = labelsErrorText(t, failure, 'labels.prints.tmc_failed')
      // the refusals of the TMC (a printed lot, a day not after the bottling) go under it
      if (failure?.code === 'lot_has_prints' || failure?.data?.field === 'best_before') setTmcError(text)
      else setError(text)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Paper withBorder p="sm" data-test-subj="label-lot-tmc">
      <Stack gap="xs">
        <Text size="sm" fw={600}>{t('labels.prints.lot_data_title', { lot: data.lot_code })}</Text>
        <DateField
          maw="14rem"
          label={t('labels.prints.best_before')}
          description={tmcLocked ? t('labels.prints.best_before_locked') : t('labels.prints.best_before_help')}
          readOnly={tmcLocked}
          value={form.best_before ?? ''}
          onChange={(value) => {
            setForm((previous) => ({ ...previous, best_before: value }))
            setTmcError(null)
          }}
          error={tmcError}
          disabled={busy}
          data-test-subj="label-lot-best_before"
        />
        {maxima && (
          <>
            <Text size="sm" fw={600}>{t('labels.prints.tmc_title')}</Text>
            <Text size="xs" c="dimmed">{t('labels.prints.tmc_help')}</Text>
            <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
              {TMC_MAXIMA.map(({ field, analysis, places }) => (
                <DecimalInput
                  key={field}
                  label={t(`labels.prints.${field}`)}
                  description={data.analysis?.[analysis] != null ? t('labels.prints.tmc_analysis', { value: data.analysis[analysis] }) : undefined}
                  value={form[field] ?? ''}
                  onChange={(value) => setForm((previous) => ({ ...previous, [field]: value }))}
                  error={!maximumOk(form[field], places)}
                  disabled={busy}
                  data-test-subj={`label-lot-tmc-${field}`}
                />
              ))}
            </SimpleGrid>
          </>
        )}
        <ErrorAlert error={error} data-test-subj="label-lot-tmc-error" />
        <Group>
          <OnlineOnly>
            <Button size="xs" variant="default" onClick={save} loading={busy} disabled={!valid || Object.keys(changes).length === 0}
              data-test-subj="label-lot-tmc-save">{t('labels.prints.tmc_save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Paper>
  )
}

// A print from a lot: the lot (of the mill, or of a customer: its label follows the policy
// `third_party_label_mode`), the article and the template, the units of the format plus the spare
// ones; the preview shows the label and its warnings; the print (can(user, 'labels.print'))
// freezes it and opens the PDF.
function PrintFlyout({ onClose, onPrinted }) {
  const { t } = useTranslation()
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
  // the article's own template until one is chosen by hand
  const proposedTemplate = templates.some((template) => template.id === chosen?.template?.id) ? String(chosen.template.id) : ''
  const templateId = form.template_id || proposedTemplate
  const units = parseCount(form.units, { optional: true })
  const spare = parseCount(form.spare, { zero: true })
  const valid = form.run_id !== '' && templateId !== '' && units !== null && spare !== null
  const body = () => ({
    run_id: Number(form.run_id), template_id: Number(templateId), best_before_style: form.best_before_style, spare,
    ...(form.article_id ? { article_id: Number(form.article_id) } : {}), ...(units !== undefined ? { units } : {}),
  })
  const change = (key) => (event) => {
    const { value } = event.currentTarget
    setForm((previous) => ({ ...previous, [key]: value }))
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
    // the label is printed as previewed: Enter in a field does not skip the preview
    if (!valid || busy || !preview) return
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

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="label-print-cancel">{t('labels.close')}</Button>
      <OnlineOnly>
        <Button variant="default" loading={busy} disabled={!valid} onClick={show} data-test-subj="label-print-preview">{t('labels.prints.preview')}</Button>
      </OnlineOnly>
      <OnlineOnly>
        <Button variant="filled" leftSection={<IconPrinter size={16} />} onClick={print} loading={busy} disabled={!valid || !preview} data-test-subj="label-print-save">{t('labels.prints.print')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t('labels.prints.new_title')} onClose={onClose} onSubmit={print} busy={busy} footer={footer} data-test-subj="label-print-flyout">
      <ErrorAlert error={error} data-test-subj="label-print-error" />
      <NativeSelect
        label={t('labels.prints.lot')}
        value={form.run_id}
        onChange={change('run_id')}
        data={[
          ...(form.run_id ? [] : [{ value: '', label: '', disabled: true }]),
          ...lots.map((item) => ({ value: String(item.id), label: `${item.lot_code} · ${item.mill_lot ? t('labels.prints.mill_lot') : t('labels.prints.customer_lot', { number: item.customer?.customer_number ?? '' })}` })),
        ]}
        disabled={busy}
        withAsterisk
        data-test-subj="label-print-lot"
      />
      {lot && !lot.mill_lot && <Text size="xs" c="dimmed" data-test-subj="label-print-third-party">{t('labels.prints.third_party_help')}</Text>}
      <NativeSelect
        label={t('labels.prints.article')}
        description={lot && !lot.mill_lot ? t('labels.prints.article_optional') : undefined}
        value={form.article_id}
        onChange={change('article_id')}
        data={[{ value: '', label: t('labels.prints.no_article') }, ...fitting.map((article) => ({ value: String(article.id), label: `${article.code} - ${article.name}` }))]}
        disabled={busy}
        data-test-subj="label-print-article"
      />
      {lot && <LotLabelDataPanel key={lot.id} runId={lot.id} maxima={Boolean(chosen?.claim_acidity)} onSaved={() => setPreview(null)} />}
      <NativeSelect
        label={t('labels.prints.template')}
        value={templateId}
        onChange={change('template_id')}
        data={[
          ...(templateId ? [] : [{ value: '', label: '', disabled: true }]),
          ...templates.map((template) => ({ value: String(template.id), label: `${template.code} v${template.version} - ${template.name}` })),
        ]}
        disabled={busy}
        withAsterisk
        data-test-subj="label-print-template"
      />
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
        <TextInput type="number" min={1} step={1} label={t('labels.prints.units')} description={t('labels.prints.units_help')} value={form.units}
          onChange={change('units')} error={units === null} disabled={busy} data-test-subj="label-print-units" />
        <TextInput type="number" min={0} step={1} label={t('labels.prints.spare')} value={form.spare} onChange={change('spare')} error={spare === null}
          disabled={busy} data-test-subj="label-print-spare" />
      </SimpleGrid>
      {/* a row of its own: in a third of the drawer «entro il gg/mm/aaaa» was cut off */}
      <NativeSelect
        label={t('labels.prints.best_before_style')}
        value={form.best_before_style}
        onChange={change('best_before_style')}
        data={['day', 'month'].map((style) => ({ value: style, label: t(`labels.prints.style_${style}`) }))}
        disabled={busy}
        data-test-subj="label-print-style"
      />
      {preview && (
        <Stack gap="sm">
          <Text size="sm" data-test-subj="label-print-counts">{t('labels.prints.counts', { count: preview.counts.labels, columns: preview.counts.grid[0], rows: preview.counts.grid[1] })}</Text>
          <WarningList warnings={preview.warnings} testSubj="label-print-warnings" />
          <LabelPreview content={preview.content} />
        </Stack>
      )}
    </FormDrawer>
  )
}

// The prints of labels with their lot, article, template version, counts and warnings; a new
// print and a reprint of the frozen snapshot, both with can(user, 'labels.print').
export default function PrintsTab({ user }) {
  const { t } = useTranslation()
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
      notify.error(labelsErrorText(t, failure, 'labels.prints.failed'))
    }
  }

  const columns = [
    { field: 'printed_at', name: t('labels.prints.when'), dataType: 'date', render: (value) => formatDateTime(value) },
    { field: 'lot_code', name: t('labels.prints.lot') },
    { field: 'article', name: t('labels.prints.article'), sortable: false, render: (article, row) => (article ? article.code : t(`labels.prints.mode_${row.mode}`)) },
    { field: 'template', name: t('labels.prints.template'), sortable: false, render: (template) => (template ? `${template.code} v${template.version}` : '—') },
    { field: 'labels', name: t('labels.prints.labels'), align: 'right', render: (labels, row) => t('labels.prints.labels_count', { labels, units: row.units, spare: row.spare }) },
    { field: 'print_count', name: t('labels.prints.print_count'), align: 'right' },
    {
      field: 'warnings', name: t('labels.articles.warnings'), sortable: false,
      render: (warnings) => (
        <Group gap={4} wrap="wrap">
          {(warnings || []).map((warning) => <StatusBadge key={warning.code} tone="warning">{labelsWarningText(t, warning)}</StatusBadge>)}
        </Group>
      ),
    },
  ]
  const actions = printer ? [{
    name: t('labels.prints.reprint'),
    isPrimary: true,
    render: (row) => (
      <OnlineOnly showReason={false}>
        <Button variant="subtle" size="xs" leftSection={<IconPrinter size={14} />} onClick={() => reprint(row)} data-test-subj="label-print-reprint">{t('labels.prints.reprint')}</Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Stack gap="md">
      <Group justify="flex-end">
        {printer && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPrinter size={16} />} onClick={() => setCreating(true)} data-test-subj="label-print-new">{t('labels.prints.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <Box data-test-subj="label-print-table">
        <DataTable
          tableId="labels-prints"
          loading={loading && prints.length === 0}
          error={error && prints.length === 0 ? error : undefined}
          onRetry={load}
          items={prints}
          columns={columns}
          actions={actions}
          rowHeader="lot_code"
          caption={t('labels.prints.caption')}
          searchProps={{ placeholder: t('labels.prints.search') }}
          initialSort={{ field: 'printed_at', direction: 'desc' }}
          noItemsMessage={t('labels.prints.empty')}
          rowProps={(row) => ({ 'data-test-subj': `label-print-row-${row.id}` })}
        />
      </Box>
      {creating && <PrintFlyout onClose={() => setCreating(false)} onPrinted={(answer) => {
        notify.success(t('labels.prints.printed', { lot: answer.print.lot_code }))
        load()
      }} />}
    </Stack>
  )
}

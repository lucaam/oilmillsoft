import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, List, NativeSelect, SimpleGrid, Text, Textarea, TextInput, Title } from '@mantine/core'
import { IconFlask } from '@tabler/icons-react'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, FormDrawer, Notice, StatusBadge } from '../../ui'
import { useIdempotentSend } from '../sian/sianApi'
import { CATEGORIES, PARAMETERS, categoryLabel, codeText, parameterBody, paths, qualityErrorText } from './qualityApi'
import { subjectText } from './SamplesTab'

const PREVIEW_DELAY_MS = 400
const unchosen = (value, label) => (value ? [] : [{ value: '', label, disabled: true }])

// The body of a new analysis (POST /quality/analyses/) from the form, null while incomplete: the
// sample, the test report's number and date, the received day, the laboratory (default the
// sample's) and the panel, the parameters (strings at the decimals of their columns; K268 or
// K270 named), the laboratory's own category, the notes.
export function analysisBody(form) {
  if (!form.sample_id || !form.report_number.trim() || !form.report_date) return null
  const { body: values, invalid } = parameterBody(form)
  if (invalid.length) return null
  const body = { sample_id: Number(form.sample_id), report_number: form.report_number.trim(), report_date: form.report_date, ...values }
  if (form.received_on) body.received_on = form.received_on
  if (form.laboratory_id) body.laboratory_id = Number(form.laboratory_id)
  if (form.panel_id) body.panel_id = Number(form.panel_id)
  if (form.lab_category) body.lab_category = form.lab_category
  if (form.notes.trim()) body.notes = form.notes.trim()
  return body
}

// "Nuova analisi" (limits of Reg. UE 2022/2104 annex I, table A): the sample, the test report,
// laboratory and panel, the parameters, the laboratory's category. While typing, the category the
// limits in force propose (POST /quality/analyses/preview/) with the values out of range
// explained. POST /quality/analyses/ with an Idempotency-Key; `onDone({analysis, warnings})`.
// No undo: an analysis is voided.
export default function AnalysisFlyout({ samples = [], laboratories = [], panels = [], onClose, onDone }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({
    sample_id: '', report_number: '', report_date: millToday(), received_on: '', laboratory_id: '', panel_id: '', lab_category: '', notes: '',
    k_ext_wavelength: '270', ...Object.fromEntries(PARAMETERS.map(({ field }) => [field, ''])),
  })
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errorOn, setErrorOn] = useState(null)
  const sender = useIdempotentSend()
  const set = (name) => (value) => {
    setForm((previous) => ({ ...previous, [name]: value }))
    setError('')
    setErrorOn(null)
  }
  const fromEvent = (name) => (event) => set(name)(event.currentTarget.value)
  const { body: values, invalid } = useMemo(() => parameterBody(form), [form])
  const valuesKey = JSON.stringify(values)
  const sample = samples.find((item) => String(item.id) === form.sample_id) ?? null

  useEffect(() => {
    if (invalid.length || Object.keys(values).length === 0) {
      setPreview(null)
      return undefined
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const on = sample?.sampled_at?.slice(0, 10)
      // the proposal is a hint while typing: without it the analysis is still recorded, and the
      // server computes the category again
      apiFetch(paths.analysesPreview, { method: 'POST', body: { ...JSON.parse(valuesKey), ...(on ? { on } : {}) }, signal: controller.signal })
        .then(setPreview).catch(() => setPreview(null))
    }, PREVIEW_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [valuesKey, invalid.length, sample?.sampled_at]) // eslint-disable-line react-hooks/exhaustive-deps

  const body = analysisBody(form)
  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !body) return
    setBusy(true)
    try {
      const result = await sender.send(`analysis:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.analyses, { method: 'POST', body, idempotencyKey }))
      onDone?.(result)
    } catch (err) {
      setErrorOn(err?.data?.field ?? null)
      setError(qualityErrorText(err, 'quality.analyses.failed'))
    } finally {
      setBusy(false)
    }
  }

  const rowError = (name) => (errorOn === name ? error : null)
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="quality-analysis-cancel">{t('quality.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" loading={busy} disabled={busy || !body} onClick={submit} data-test-subj="quality-analysis-save">{t('quality.analyses.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t('quality.analyses.new_title')} size="lg" onClose={onClose} onSubmit={submit} busy={busy} footer={footer} data-test-subj="quality-analysis-flyout">
      <NativeSelect label={t('quality.analyses.fields.sample')} value={form.sample_id} onChange={fromEvent('sample_id')}
        data={[...unchosen(form.sample_id, t('quality.choose')), ...samples.map((item) => ({ value: String(item.id), label: `${item.code} · ${subjectText(t, item)}` }))]}
        error={rowError('sample_id')} data-test-subj="quality-analysis-sample" />
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
        <TextInput label={t('quality.analyses.fields.report_number')} maxLength={40} value={form.report_number} onChange={fromEvent('report_number')}
          error={rowError('report_number')} data-test-subj="quality-analysis-number" />
        <DateField label={t('quality.analyses.fields.report_date')} max={millToday()} value={form.report_date} onChange={set('report_date')}
          error={rowError('report_date')} data-test-subj="quality-analysis-date" />
        <DateField label={t('quality.analyses.fields.received_on')} max={millToday()} value={form.received_on} onChange={set('received_on')}
          error={rowError('received_on')} data-test-subj="quality-analysis-received" />
      </SimpleGrid>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
        <NativeSelect label={t('quality.analyses.fields.laboratory')} description={t('quality.analyses.laboratory_help')} value={form.laboratory_id}
          onChange={fromEvent('laboratory_id')}
          data={[{ value: '', label: t('quality.analyses.sample_laboratory') }, ...laboratories.filter((item) => item.is_active).map((item) => ({ value: String(item.id), label: item.name }))]}
          data-test-subj="quality-analysis-laboratory" />
        <NativeSelect label={t('quality.analyses.fields.panel')} description={t('quality.analyses.panel_help')} value={form.panel_id} onChange={fromEvent('panel_id')}
          data={[{ value: '', label: '—' }, ...panels.filter((item) => item.is_active).map((item) => ({ value: String(item.id), label: item.name }))]}
          data-test-subj="quality-analysis-panel" />
      </SimpleGrid>
      <div>
        <Title order={3} size="h6">{t('quality.analyses.parameters')}</Title>
        <Text size="xs" c="dimmed">{t('quality.analyses.parameters_help')}</Text>
      </div>
      <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
        {PARAMETERS.map(({ field, decimals }) => (
          <DecimalInput
            key={field}
            label={t(`quality.parameters.${field}`)}
            description={t('quality.analyses.decimals', { count: decimals })}
            value={form[field]}
            onChange={set(field)}
            error={invalid.includes(field) ? t('quality.analyses.invalid_value', { count: decimals }) : rowError(field)}
            data-test-subj={`quality-analysis-${field.replaceAll('_', '-')}`}
          />
        ))}
        <NativeSelect label={t('quality.analyses.fields.k_ext_wavelength')} value={form.k_ext_wavelength} onChange={fromEvent('k_ext_wavelength')}
          data={[{ value: '270', label: 'K270' }, { value: '268', label: 'K268' }]} data-test-subj="quality-analysis-k-wavelength" />
      </SimpleGrid>
      {preview && (
        <Notice tone={preview.category ? 'info' : 'warning'} icon={<IconFlask size={18} />} data-test-subj="quality-analysis-proposal"
          title={t('quality.analyses.proposal', { category: categoryLabel(preview.category, t) })}>
          {preview.out_of_range.length > 0 && (
            <List size="sm">
              {preview.out_of_range.map((item) => (
                <List.Item key={`${item.parameter}-${item.category}`} data-test-subj={`quality-analysis-out-${item.parameter}-${item.category}`}>
                  {t('quality.analyses.out_of_range', {
                    parameter: t(`quality.parameters.${item.parameter}`), value: item.value, category: categoryLabel(item.category, t),
                    comparison: t(`quality.comparisons.${item.comparison}`), limit: item.limit,
                  })}
                </List.Item>
              ))}
            </List>
          )}
          {preview.reasons.length > 0 && (
            <Group gap={4} mt={4}>
              {preview.reasons.map((code) => <StatusBadge key={code} tone="warning" data-test-subj={`quality-analysis-reason-${code}`}>{codeText(code)}</StatusBadge>)}
            </Group>
          )}
        </Notice>
      )}
      <NativeSelect label={t('quality.analyses.fields.lab_category')} description={t('quality.analyses.lab_category_help')} value={form.lab_category}
        onChange={fromEvent('lab_category')} data={[{ value: '', label: '—' }, ...CATEGORIES.map((value) => ({ value, label: categoryLabel(value, t) }))]}
        data-test-subj="quality-analysis-lab-category" />
      <Textarea label={t('quality.analyses.fields.notes')} autosize minRows={2} maxLength={2000} value={form.notes} onChange={fromEvent('notes')}
        data-test-subj="quality-analysis-notes" />
      {error && !['sample_id', 'report_number', 'report_date', 'received_on', ...PARAMETERS.map(({ field }) => field)].includes(errorOn) && (
        <ErrorAlert error={error} data-test-subj="quality-analysis-error" />
      )}
    </FormDrawer>
  )
}

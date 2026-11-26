import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { useIdempotentSend } from '../sian/sianApi'
import { CATEGORIES, PARAMETERS, categoryLabel, codeText, parameterBody, paths, qualityErrorText } from './qualityApi'
import { subjectText } from './SamplesTab'

const PREVIEW_DELAY_MS = 400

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

// "Nuova analisi" (`quality-analysis-flyout`; §1.2, Reg. UE 2022/2104 annex I table A): the
// sample (`quality-analysis-sample`), the test report (`quality-analysis-number`,
// `quality-analysis-date`, `quality-analysis-received`), laboratory and panel
// (`quality-analysis-laboratory`, `quality-analysis-panel`), the parameters
// (`quality-analysis-<field>`, K268/K270 `quality-analysis-k-wavelength`), the laboratory's category
// (`quality-analysis-lab-category`). While typing, the proposal of the limits in force
// (`quality-analysis-proposal`, POST /quality/analyses/preview/) with the values out of range
// explained (`quality-analysis-out-<parameter>-<category>`). POST /quality/analyses/ (can(user,
// 'quality.write'), Idempotency-Key); `onDone({analysis, warnings})`. No undo: an analysis is voided.
// Props: { samples, laboratories, panels, onClose, onDone }
export default function AnalysisFlyout({ samples = [], laboratories = [], panels = [], onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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

  const rowError = (name) => (errorOn === name ? error : undefined)
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="quality-analysis-title" data-test-subj="quality-analysis-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="quality-analysis-title">{t('quality.analyses.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="s"><p>{t('quality.analyses.new_help')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" onSubmit={submit}>
          <EuiFormRow fullWidth label={t('quality.analyses.fields.sample')} isInvalid={errorOn === 'sample_id'} error={rowError('sample_id')}>
            <EuiSelect fullWidth hasNoInitialSelection={!form.sample_id} value={form.sample_id} onChange={(event) => set('sample_id')(event.target.value)}
              options={samples.map((item) => ({ value: String(item.id), text: `${item.code} · ${subjectText(t, item)}` }))} data-test-subj="quality-analysis-sample" />
          </EuiFormRow>
          <EuiFlexGroup gutterSize="s" responsive={false}>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.analyses.fields.report_number')} isInvalid={errorOn === 'report_number'} error={rowError('report_number')}>
                <EuiFieldText maxLength={40} value={form.report_number} onChange={(event) => set('report_number')(event.target.value)} data-test-subj="quality-analysis-number" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.analyses.fields.report_date')} isInvalid={errorOn === 'report_date'} error={rowError('report_date')}>
                <EuiFieldText type="date" max={millToday()} value={form.report_date} onChange={(event) => set('report_date')(event.target.value)} data-test-subj="quality-analysis-date" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.analyses.fields.received_on')} isInvalid={errorOn === 'received_on'} error={rowError('received_on')}>
                <EuiFieldText type="date" max={millToday()} value={form.received_on} onChange={(event) => set('received_on')(event.target.value)} data-test-subj="quality-analysis-received" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="s" responsive={false}>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.analyses.fields.laboratory')} helpText={t('quality.analyses.laboratory_help')}>
                <EuiSelect value={form.laboratory_id} onChange={(event) => set('laboratory_id')(event.target.value)}
                  options={[{ value: '', text: t('quality.analyses.sample_laboratory') }, ...laboratories.filter((item) => item.is_active).map((item) => ({ value: String(item.id), text: item.name }))]}
                  data-test-subj="quality-analysis-laboratory" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.analyses.fields.panel')} helpText={t('quality.analyses.panel_help')}>
                <EuiSelect value={form.panel_id} onChange={(event) => set('panel_id')(event.target.value)}
                  options={[{ value: '', text: '—' }, ...panels.filter((item) => item.is_active).map((item) => ({ value: String(item.id), text: item.name }))]}
                  data-test-subj="quality-analysis-panel" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiSpacer size="s" />
          <EuiTitle size="xxs"><h3>{t('quality.analyses.parameters')}</h3></EuiTitle>
          <EuiSpacer size="s" />
          <EuiFlexGrid columns={3} gutterSize="s">
            {PARAMETERS.map(({ field, decimals }) => (
              <EuiFlexItem key={field}>
                <EuiFormRow label={t(`quality.parameters.${field}`)} helpText={t('quality.analyses.decimals', { count: decimals })}
                  isInvalid={invalid.includes(field) || errorOn === field} error={invalid.includes(field) ? t('quality.analyses.invalid_value', { count: decimals }) : rowError(field)}>
                  <EuiFieldText value={form[field]} inputMode="decimal" onChange={(event) => set(field)(event.target.value)}
                    isInvalid={invalid.includes(field)} data-test-subj={`quality-analysis-${field.replaceAll('_', '-')}`} />
                </EuiFormRow>
              </EuiFlexItem>
            ))}
            <EuiFlexItem>
              <EuiFormRow label={t('quality.analyses.fields.k_ext_wavelength')}>
                <EuiSelect value={form.k_ext_wavelength} onChange={(event) => set('k_ext_wavelength')(event.target.value)}
                  options={[{ value: '270', text: 'K270' }, { value: '268', text: 'K268' }]} data-test-subj="quality-analysis-k-wavelength" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGrid>
          <EuiSpacer size="m" />
          {preview && (
            <EuiCallOut size="s" color={preview.category ? 'primary' : 'warning'} iconType="inspect" data-test-subj="quality-analysis-proposal"
              title={t('quality.analyses.proposal', { category: categoryLabel(preview.category, t) })}>
              {preview.out_of_range.length > 0 && (
                <EuiText size="s">
                  <ul>
                    {preview.out_of_range.map((item) => (
                      <li key={`${item.parameter}-${item.category}`} data-test-subj={`quality-analysis-out-${item.parameter}-${item.category}`}>
                        {t('quality.analyses.out_of_range', {
                          parameter: t(`quality.parameters.${item.parameter}`), value: item.value, category: categoryLabel(item.category, t),
                          comparison: t(`quality.comparisons.${item.comparison}`), limit: item.limit,
                        })}
                      </li>
                    ))}
                  </ul>
                </EuiText>
              )}
              {preview.reasons.map((code) => <EuiBadge key={code} color="warning" data-test-subj={`quality-analysis-reason-${code}`}>{codeText(code)}</EuiBadge>)}
            </EuiCallOut>
          )}
          <EuiSpacer size="m" />
          <EuiFormRow fullWidth label={t('quality.analyses.fields.lab_category')} helpText={t('quality.analyses.lab_category_help')}>
            <EuiSelect fullWidth value={form.lab_category} onChange={(event) => set('lab_category')(event.target.value)}
              options={[{ value: '', text: '—' }, ...CATEGORIES.map((value) => ({ value, text: categoryLabel(value, t) }))]} data-test-subj="quality-analysis-lab-category" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('quality.analyses.fields.notes')}>
            <EuiTextArea fullWidth rows={2} maxLength={2000} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="quality-analysis-notes" />
          </EuiFormRow>
          {error && !['sample_id', 'report_number', 'report_date', 'received_on', ...PARAMETERS.map(({ field }) => field)].includes(errorOn) && (
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="quality-analysis-error" />
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} css={target} data-test-subj="quality-analysis-cancel">{t('quality.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={busy || !body} onClick={submit} css={target} data-test-subj="quality-analysis-save">
                {t('quality.analyses.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

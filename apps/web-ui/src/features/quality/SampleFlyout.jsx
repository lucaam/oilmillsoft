import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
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
import { apiFetch, fetchAll } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import useStockTanks from '../stock/useStockTanks'
import { useIdempotentSend } from '../sian/sianApi'
import { PURPOSES, decimalText, paths, qualityErrorText } from './qualityApi'

const MILL = 'mill'
const SUBJECTS = Object.freeze(['tank', 'partita', 'lot'])

// The body of a new sample (POST /quality/samples/) from the form, null while incomplete: the
// subject (a tank and its owner, a partita or a lot), when (local day and time), the purpose,
// the laboratory and the shipping day, the method, aliquots and seals, the sampling point, the kg
// represented (empty: the server takes the stock at that moment), where the operator's aliquot is
// kept (required by an official control), the notes.
export function sampleBody(form) {
  const body = { purpose: form.purpose }
  if (form.subject === 'tank') {
    if (!form.tank_id || !form.owner) return null
    body.tank_id = Number(form.tank_id)
    body.customer_id = form.owner === MILL ? null : Number(form.owner)
  } else if (form.subject === 'partita') {
    if (!form.ticket_id) return null
    body.ticket_id = Number(form.ticket_id)
  } else {
    if (!form.bottling_run_id) return null
    body.bottling_run_id = Number(form.bottling_run_id)
  }
  if (!PURPOSES.includes(form.purpose)) return null
  // a day without a time: now when it is today, noon of another day (the server's rule)
  if (form.day && form.time) body.sampled_at = `${form.day}T${form.time}:00`
  else if (form.day && form.day !== millToday()) body.sampled_at = form.day
  const aliquots = Number(form.aliquot_count)
  if (!Number.isInteger(aliquots) || aliquots < 1 || aliquots > 20) return null
  body.aliquot_count = aliquots
  if (form.represented_kg.trim()) {
    const kg = decimalText(form.represented_kg, 2)
    if (!kg || Number(kg) <= 0) return null
    body.represented_kg = kg
  }
  for (const field of ['method', 'seal_numbers', 'sampling_point', 'sampled_by_text', 'operator_aliquot_location', 'notes']) {
    if (form[field].trim()) body[field] = form[field].trim()
  }
  if (form.purpose === 'official_control' && !body.operator_aliquot_location) return null
  if (form.laboratory_id) body.laboratory_id = Number(form.laboratory_id)
  if (form.sent_to_lab_on) {
    if (!body.laboratory_id) return null
    body.sent_to_lab_on = form.sent_to_lab_on
  }
  return body
}

// "Nuovo campione" (`quality-sample-flyout`; §1.2 "Campionamento", good practice of Reg. UE
// 2022/2105 art. 8): the subject (`quality-sample-subject`: tank `quality-sample-tank` with its
// owner `quality-sample-owner`, partita `quality-sample-ticket`, lot `quality-sample-lot`), day and
// time (`quality-sample-day`, `quality-sample-time`), purpose (`quality-sample-purpose`), laboratory
// and shipping day (`quality-sample-laboratory`, `quality-sample-sent`), method, aliquots, seals,
// point, who took it, the operator's aliquot (`quality-sample-aliquot-location`, an official
// control), kg represented, notes. POST /quality/samples/ (can(user, 'quality.write'),
// Idempotency-Key): the code of the campaign comes back (`onDone(sample)`); 400/409 on their field
// or in `quality-sample-error`. No undo: a sample is voided.
// Props: { laboratories, initialTankId?, onClose, onDone }
export default function SampleFlyout({ laboratories = [], initialTankId = '', onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const { tanks, loading: tanksLoading } = useStockTanks()
  const [millings, setMillings] = useState([])
  const [lots, setLots] = useState([])
  const [form, setForm] = useState({
    subject: 'tank', tank_id: initialTankId ? String(initialTankId) : '', owner: '', ticket_id: '', bottling_run_id: '',
    purpose: 'classification', day: millToday(), time: '', laboratory_id: '', sent_to_lab_on: '', method: 'EN ISO 5555',
    aliquot_count: '1', seal_numbers: '', sampling_point: '', sampled_by_text: '', operator_aliquot_location: '', represented_kg: '', notes: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errorOn, setErrorOn] = useState(null)
  const sender = useIdempotentSend()

  useEffect(() => {
    const controller = new AbortController()
    if (form.subject === 'partita' && millings.length === 0) {
      apiFetch(`${paths.millings}?page_size=100`, { signal: controller.signal }).then((data) => setMillings(data?.results ?? [])).catch(() => {})
    }
    if (form.subject === 'lot' && lots.length === 0) {
      fetchAll('/bottling/lots/?open=1', { signal: controller.signal }).then((data) => setLots(Array.isArray(data) ? data : [])).catch(() => {})
    }
    return () => controller.abort()
  }, [form.subject, millings.length, lots.length])

  const set = (name) => (value) => {
    setForm((previous) => ({ ...previous, [name]: value, ...(name === 'tank_id' ? { owner: '' } : {}) }))
    setError('')
    setErrorOn(null)
  }
  const tank = tanks.find((item) => String(item.id) === form.tank_id) ?? null
  const owners = useMemo(() => (tank?.owners ?? []).filter((owner) => Number(owner.kg) > 0), [tank])
  const body = sampleBody(form)

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !body) return
    setBusy(true)
    try {
      const sample = await sender.send(`sample:${JSON.stringify(body)}`, (idempotencyKey) => apiFetch(paths.samples, { method: 'POST', body, idempotencyKey }))
      onDone?.(sample)
    } catch (err) {
      const field = err?.data?.field
      setErrorOn(field ?? (err?.code === 'no_stock' ? 'owner' : null))
      setError(qualityErrorText(err, 'quality.samples.failed'))
    } finally {
      setBusy(false)
    }
  }

  const rowError = (name) => (errorOn === name ? error : undefined)
  const text = (name, max, subj) => (
    <EuiFormRow fullWidth label={t(`quality.samples.fields.${name}`)} isInvalid={errorOn === name} error={rowError(name)}>
      <EuiFieldText fullWidth maxLength={max} value={form[name]} onChange={(event) => set(name)(event.target.value)} data-test-subj={subj} />
    </EuiFormRow>
  )
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="quality-sample-title" data-test-subj="quality-sample-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="quality-sample-title">{t('quality.samples.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="s"><p>{t('quality.samples.new_help')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" onSubmit={submit}>
          <EuiFormRow fullWidth label={t('quality.samples.fields.subject')}>
            <EuiSelect fullWidth value={form.subject} onChange={(event) => set('subject')(event.target.value)}
              options={SUBJECTS.map((value) => ({ value, text: t(`quality.samples.subjects.${value}`) }))} data-test-subj="quality-sample-subject" />
          </EuiFormRow>
          {form.subject === 'tank' && (
            <>
              <EuiFormRow fullWidth label={t('quality.samples.fields.tank')} isInvalid={errorOn === 'tank_id'} error={rowError('tank_id')}>
                <EuiSelect fullWidth hasNoInitialSelection={!form.tank_id} isLoading={tanksLoading} value={form.tank_id}
                  onChange={(event) => set('tank_id')(event.target.value)}
                  options={tanks.map((item) => ({ value: String(item.id), text: `${item.code}${item.name ? ` · ${item.name}` : ''}` }))}
                  data-test-subj="quality-sample-tank" />
              </EuiFormRow>
              <EuiFormRow fullWidth label={t('quality.samples.fields.owner')} helpText={t('quality.samples.owner_help')}
                isInvalid={errorOn === 'owner' || errorOn === 'customer_id'} error={rowError('owner') ?? rowError('customer_id')}>
                <EuiSelect fullWidth value={form.owner} isDisabled={!form.tank_id} onChange={(event) => set('owner')(event.target.value)}
                  options={[{ value: '', text: '—' }, ...owners.map((owner) => ({
                    value: owner.customer_id == null ? MILL : String(owner.customer_id),
                    text: `${owner.customer_id == null ? t('quality.mill') : owner.customer_number} · ${formatKg(owner.kg)}`,
                  }))]}
                  data-test-subj="quality-sample-owner" />
              </EuiFormRow>
            </>
          )}
          {form.subject === 'partita' && (
            <EuiFormRow fullWidth label={t('quality.samples.fields.ticket')} isInvalid={errorOn === 'ticket_id'} error={rowError('ticket_id')}>
              <EuiSelect fullWidth hasNoInitialSelection={!form.ticket_id} value={form.ticket_id} onChange={(event) => set('ticket_id')(event.target.value)}
                options={millings.map((item) => ({ value: String(item.ticket_id), text: t('quality.samples.ticket_option', { number: item.queue_number, customer: item.customer_number ?? '—' }) }))}
                data-test-subj="quality-sample-ticket" />
            </EuiFormRow>
          )}
          {form.subject === 'lot' && (
            <EuiFormRow fullWidth label={t('quality.samples.fields.lot')} isInvalid={errorOn === 'bottling_run_id'} error={rowError('bottling_run_id')}>
              <EuiSelect fullWidth hasNoInitialSelection={!form.bottling_run_id} value={form.bottling_run_id}
                onChange={(event) => set('bottling_run_id')(event.target.value)}
                options={lots.map((item) => ({ value: String(item.id), text: item.lot_code }))} data-test-subj="quality-sample-lot" />
            </EuiFormRow>
          )}
          <EuiFlexGroup gutterSize="s" responsive={false}>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.samples.fields.day')} isInvalid={errorOn === 'sampled_at'} error={rowError('sampled_at')}>
                <EuiFieldText type="date" max={millToday()} value={form.day} onChange={(event) => set('day')(event.target.value)} data-test-subj="quality-sample-day" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.samples.fields.time')} helpText={t('quality.samples.time_help')}>
                <EuiFieldText type="time" value={form.time} onChange={(event) => set('time')(event.target.value)} data-test-subj="quality-sample-time" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFormRow fullWidth label={t('quality.samples.fields.purpose')} isInvalid={errorOn === 'purpose'} error={rowError('purpose')}>
            <EuiSelect fullWidth value={form.purpose} onChange={(event) => set('purpose')(event.target.value)}
              options={PURPOSES.map((value) => ({ value, text: t(`quality.purposes.${value}`) }))} data-test-subj="quality-sample-purpose" />
          </EuiFormRow>
          {form.purpose === 'official_control' && (
            <EuiFormRow fullWidth label={t('quality.samples.fields.operator_aliquot_location')} helpText={t('quality.samples.aliquot_help')}
              isInvalid={errorOn === 'operator_aliquot_location'} error={rowError('operator_aliquot_location')}>
              <EuiFieldText fullWidth maxLength={200} value={form.operator_aliquot_location} onChange={(event) => set('operator_aliquot_location')(event.target.value)}
                data-test-subj="quality-sample-aliquot-location" />
            </EuiFormRow>
          )}
          <EuiFlexGroup gutterSize="s" responsive={false}>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.samples.fields.laboratory')} isInvalid={errorOn === 'laboratory_id'} error={rowError('laboratory_id')}>
                <EuiSelect value={form.laboratory_id} onChange={(event) => set('laboratory_id')(event.target.value)}
                  options={[{ value: '', text: '—' }, ...laboratories.filter((item) => item.is_active).map((item) => ({ value: String(item.id), text: item.name }))]}
                  data-test-subj="quality-sample-laboratory" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.samples.fields.sent_to_lab_on')} isInvalid={errorOn === 'sent_to_lab_on'} error={rowError('sent_to_lab_on')}>
                <EuiFieldText type="date" max={millToday()} value={form.sent_to_lab_on} onChange={(event) => set('sent_to_lab_on')(event.target.value)}
                  data-test-subj="quality-sample-sent" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="s" responsive={false}>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.samples.fields.aliquot_count')} isInvalid={errorOn === 'aliquot_count'} error={rowError('aliquot_count')}>
                <EuiFieldNumber min={1} max={20} value={form.aliquot_count} onChange={(event) => set('aliquot_count')(event.target.value)} data-test-subj="quality-sample-aliquots" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('quality.samples.fields.represented_kg')} helpText={t('quality.samples.kg_help')} isInvalid={errorOn === 'represented_kg'} error={rowError('represented_kg')}>
                <EuiFieldText value={form.represented_kg} onChange={(event) => set('represented_kg')(event.target.value)} data-test-subj="quality-sample-kg" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          {text('method', 60, 'quality-sample-method')}
          {text('seal_numbers', 200, 'quality-sample-seals')}
          {text('sampling_point', 120, 'quality-sample-point')}
          {text('sampled_by_text', 120, 'quality-sample-by')}
          <EuiFormRow fullWidth label={t('quality.samples.fields.notes')}>
            <EuiTextArea fullWidth rows={2} maxLength={2000} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="quality-sample-notes" />
          </EuiFormRow>
          {error && !['tank_id', 'owner', 'customer_id', 'ticket_id', 'bottling_run_id', 'sampled_at', 'purpose', 'operator_aliquot_location', 'laboratory_id',
            'sent_to_lab_on', 'aliquot_count', 'represented_kg', 'method', 'seal_numbers', 'sampling_point', 'sampled_by_text'].includes(errorOn) && (
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="quality-sample-error" />
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} css={target} data-test-subj="quality-sample-cancel">{t('quality.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={busy || !body} onClick={submit} css={target} data-test-subj="quality-sample-save">
                {t('quality.samples.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

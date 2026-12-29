import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Autocomplete, Group, NativeSelect, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { ApiError, apiFetch } from '../../lib/api'
import { apiDecimal, millToday } from '../../lib/format'
import { DateField, DecimalInput } from '../../ui'
import FormPanel from '../byproducts/FormPanel'
import { newIdempotencyKey } from '../credits/creditsApi'
import { REASON_MIN, SPREADING, errorText, regionName } from './pomaceApi'

const LIMITS = Object.freeze(['av_traditional_m3_ha', 'av_continuous_m3_ha', 'av_mixed_m3_ha', 'wet_pomace_traditional_m3_ha', 'wet_pomace_continuous_m3_ha'])
const YEAR_MODES = Object.freeze(['rolling_365', 'fixed'])
const subject = (field) => `policy-spreading-version-${field}`

const formOf = (base, region) => ({
  region: base?.region ?? region ?? '', name: base?.name ?? '', valid_from: '',
  notice_lead_days: base ? String(base.notice_lead_days) : '', storage_max_days: base ? String(base.storage_max_days ?? '') : '',
  ...Object.fromEntries(LIMITS.map((field) => [field, base?.[field] ?? ''])),
  year_mode: base?.year_mode ?? 'rolling_365', year_start_day: base?.year_start_day ? String(base.year_start_day) : '',
  year_start_month: base?.year_start_month ? String(base.year_start_month) : '',
  source_title: base?.source_title ?? '', source_url: base?.source_url ?? '', notes: '', reason: '',
})

// A new dated version of a region's spreading rules (ADMINS, spreading.policy): it starts from the
// region's newest version, and the version in force until then ends the day before. A version
// already in force (a past day) needs a reason. The server's refusal of a field shows under it.
// Props: { ruleSets, region, onClose, onSaved(ruleSet) }
export default function RuleSetFlyout({ ruleSets, region, onClose, onSaved }) {
  const { t } = useTranslation()
  const regions = [...new Set(ruleSets.map((row) => row.region))]
  const newest = (code) => ruleSets.filter((row) => row.region === code).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]
  const [form, setForm] = useState(() => formOf(newest(region || regions[0]), region || regions[0]))
  const [fieldError, setFieldError] = useState({ field: null, message: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)
  const past = Boolean(form.valid_from) && form.valid_from < millToday()
  const fixed = form.year_mode === 'fixed'
  const required = ['region', 'name', 'valid_from', 'notice_lead_days', 'storage_max_days', 'source_title', 'source_url']
  const invalid = required.some((field) => !String(form[field]).trim()) || (past && form.reason.trim().length < REASON_MIN)
    || (fixed && (!form.year_start_day || !form.year_start_month))

  const set = (field) => (value) => {
    keyRef.current = null
    setForm((previous) => ({ ...previous, [field]: value }))
    if (fieldError.field === field) setFieldError({ field: null, message: '' })
  }
  // another existing region: its newest version is the starting point
  const changeRegion = (value) => {
    keyRef.current = null
    const base = newest(value)
    setForm((previous) => (base ? { ...formOf(base, value), valid_from: previous.valid_from, reason: previous.reason } : { ...previous, region: value }))
    setFieldError({ field: null, message: '' })
  }
  const errorOf = (field) => (fieldError.field === field ? fieldError.message : undefined)

  const save = async () => {
    if (invalid || busy) return
    const body = {
      region: form.region.trim(), name: form.name.trim(), valid_from: form.valid_from,
      notice_lead_days: Number(form.notice_lead_days), storage_max_days: Number(form.storage_max_days),
      ...Object.fromEntries(LIMITS.map((field) => [field, form[field] === '' ? null : apiDecimal(form[field])])),
      year_mode: form.year_mode,
      ...(fixed ? { year_start_day: Number(form.year_start_day), year_start_month: Number(form.year_start_month) } : {}),
      source_title: form.source_title.trim(), source_url: form.source_url.trim(), notes: form.notes.trim(),
      ...(past ? { reason: form.reason.trim() } : {}),
    }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    setError('')
    setFieldError({ field: null, message: '' })
    try {
      const ruleSet = await apiFetch(SPREADING.ruleSets, { method: 'POST', body, idempotencyKey: keyRef.current })
      keyRef.current = null
      onSaved?.(ruleSet)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      const message = errorText(err, 'pomace.policy.version.save_failed')
      const field = err instanceof ApiError ? err.data?.field : null
      if (field && (field in form || field === 'year_start_month')) setFieldError({ field, message })
      else setError(message)
    } finally {
      setBusy(false)
    }
  }

  const text = (field, extra = {}) => (
    <TextInput label={t(`pomace.policy.version.${field}`)} required={required.includes(field)} value={form[field]} error={errorOf(field)}
      onChange={(event) => set(field)(event.currentTarget.value)} data-test-subj={subject(field)} {...extra} />
  )
  const days = (field) => text(field, { type: 'number', min: 0, max: 366, step: 1 })

  return (
    <FormPanel title={t('pomace.policy.version.title')} size="md" testSubj="policy-spreading-version" panelTestSubj="policy-spreading-version-flyout"
      busy={busy} disabled={invalid} error={error} saveLabel={t('pomace.policy.version.save')} onSave={save} onClose={onClose}>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">{t('pomace.policy.version.help')}</Text>
        <Group grow align="flex-start" gap="sm">
          <Autocomplete label={t('pomace.policy.version.region')} required data={regions} value={form.region} error={errorOf('region')} maxLength={32}
            description={regions.includes(form.region) ? regionName(t, form.region) : undefined}
            renderOption={({ option }) => regionName(t, option.value)} onChange={changeRegion} data-test-subj={subject('region')} />
          <DateField label={t('pomace.policy.version.valid_from')} required value={form.valid_from} error={errorOf('valid_from')} onChange={set('valid_from')}
            data-test-subj={subject('valid_from')} />
        </Group>
        {text('name', { maxLength: 120 })}
        <Group grow align="flex-start" gap="sm">
          {days('notice_lead_days')}
          {days('storage_max_days')}
        </Group>
        <Title order={4}>{t('pomace.policy.version.limits')}</Title>
        <Text size="xs" c="dimmed">{t('pomace.policy.version.limits_help')}</Text>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          {LIMITS.map((field) => (
            <DecimalInput key={field} label={t(`pomace.policy.version.${field}`)} unit="m³/ha" value={form[field]} error={errorOf(field)} onChange={set(field)}
              data-test-subj={subject(field)} />
          ))}
        </SimpleGrid>
        <NativeSelect label={t('pomace.policy.version.year_mode')} value={form.year_mode} error={errorOf('year_mode')} onChange={(event) => set('year_mode')(event.currentTarget.value)}
          data={YEAR_MODES.map((mode) => ({ value: mode, label: t(`pomace.policy.version.year_modes.${mode}`) }))} data-test-subj={subject('year_mode')} />
        {fixed && (
          <Group grow align="flex-start" gap="sm">
            {text('year_start_day', { type: 'number', min: 1, max: 31, step: 1, required: true })}
            {text('year_start_month', { type: 'number', min: 1, max: 12, step: 1, required: true })}
          </Group>
        )}
        <Title order={4}>{t('pomace.policy.version.source')}</Title>
        {text('source_title', { maxLength: 200 })}
        {text('source_url', { maxLength: 500, type: 'url', placeholder: 'https://' })}
        <Textarea label={t('pomace.policy.version.notes')} autosize minRows={2} maxLength={2000} value={form.notes} error={errorOf('notes')}
          onChange={(event) => set('notes')(event.currentTarget.value)} data-test-subj={subject('notes')} />
        {past && (
          <Textarea label={t('pomace.policy.version.reason')} required description={t('pomace.policy.version.reason_help', { min: REASON_MIN })} autosize minRows={2}
            maxLength={200} value={form.reason} error={errorOf('reason')} onChange={(event) => set('reason')(event.currentTarget.value)} data-test-subj={subject('reason')} />
        )}
      </Stack>
    </FormPanel>
  )
}

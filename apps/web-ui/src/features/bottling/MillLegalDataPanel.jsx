import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Paper, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { can } from '../../capabilities'
import { apiFetch, describeError } from '../../lib/api'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, Notice, notify } from '../../ui'

// The mill's legal data in the settings, the sender of the DDT (DPR 472/1996 art. 1 c. 3): without
// the name, the registered office and the VAT number a DDT is refused (409 mill_data_missing).
// Read and saved through PATCH /app-settings/ (can(user, 'settings.operational')), only these
// five fields; the server validates the VAT number and the tax code. Props: { user }.
export const LEGAL_FIELDS = Object.freeze(['legal_name', 'registered_office', 'plant_address', 'vat_number', 'tax_code'])
export const REQUIRED_FIELDS = Object.freeze(['legal_name', 'registered_office', 'vat_number'])
const LIMITS = { legal_name: 200, registered_office: 255, plant_address: 255, vat_number: 20, tax_code: 20 }
const pick = (data) => Object.fromEntries(LEGAL_FIELDS.map((field) => [field, data?.[field] ?? '']))

export default function MillLegalDataPanel({ user }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const allowed = can(user, 'settings.operational')
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const busyRef = useRef(false)

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch('/app-settings/', { signal })
      setSaved(pick(data))
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(describeError(failure, t('bottling.legal.load_failed')))
    }
  }, [t])

  useEffect(() => {
    if (!allowed) return undefined
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [allowed, load])

  if (!allowed) return null

  const changes = form && saved ? Object.fromEntries(LEGAL_FIELDS.filter((field) => form[field].trim() !== saved[field]).map((field) => [field, form[field].trim()])) : {}
  const dirty = Object.keys(changes).length > 0
  const missing = form ? REQUIRED_FIELDS.filter((field) => !form[field].trim()) : []
  const set = (field) => (event) => {
    const { value } = event.currentTarget
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setError(null)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body: changes })
      setSaved(pick(data))
      setForm(pick(data))
      notify.success(t('bottling.legal.saved'), null, { 'data-test-subj': 'settings-legal-saved' })
    } catch (failure) {
      const data = failure?.data
      if (data && typeof data === 'object') {
        setFieldErrors(Object.fromEntries(LEGAL_FIELDS.filter((field) => data[field]).map((field) => [field, [].concat(data[field]).join(' ')])))
      }
      setError(describeError(failure, t('bottling.legal.save_failed')))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const field = (name, { help } = {}) => (
    <TextInput
      label={t(`bottling.legal.${name}`)}
      description={help}
      maxLength={LIMITS[name]}
      value={form[name]}
      onChange={set(name)}
      error={fieldErrors[name] || null}
      disabled={busy}
      withAsterisk={REQUIRED_FIELDS.includes(name)}
      data-test-subj={`settings-legal-${name}`}
    />
  )

  return (
    <Paper withBorder p="lg" data-test-subj="settings-legal">
      <Stack gap="md">
        <ErrorAlert error={loadError} data-test-subj="settings-legal-error" />
        {!form && !loadError && <Skeleton height={160} />}
        {form && (
          <form onSubmit={save} noValidate>
            <Stack gap="md">
              <div>
                <Title order={2} size="h4">{t('bottling.legal.title')}</Title>
                <Text size="sm" c="dimmed">{t('bottling.legal.description')}</Text>
              </div>
              {missing.length > 0 && (
                <Notice
                  tone="warning"
                  title={t('bottling.legal.missing', { fields: missing.map((name) => t(`bottling.legal.${name}`)).join(', ') })}
                  data-test-subj="settings-legal-missing"
                />
              )}
              {field('legal_name')}
              {field('registered_office')}
              {field('plant_address', { help: t('bottling.legal.plant_address_help') })}
              {field('vat_number', { help: t('bottling.legal.vat_number_help') })}
              {field('tax_code', { help: t('bottling.legal.tax_code_help') })}
              <ErrorAlert error={error} data-test-subj="settings-legal-save-error" />
              <Group justify="flex-end">
                <Button variant="filled" type="submit" loading={busy} disabled={!dirty || offline.disabled} data-test-subj="settings-legal-save">
                  {t('bottling.legal.save')}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Stack>
    </Paper>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Divider, Fieldset, Group, NativeSelect, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, describeError } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, notify } from '../../ui'
import { MemberSeriesSection } from './MemberSeries'
import NumberingDrawer from './NumberingDrawer'
import { FISCAL_REGIME_RE, SDI_CODE_RE, decimalText, isEmail, loadCodeTables } from './einvoicingApi'

// The mill's FatturaPA data (CedentePrestatore) in the settings, next to its legal data: the
// fiscal regime, the seat in the file's own fields, the REA block, the IBAN of the payments and
// the mill's own channel to receive invoices. Read and saved through PATCH /app-settings/
// (can(user, 'settings.operational')), only these fields, the server validating them; never in
// the public settings. Props: { user }
export const MILL_FIELDS = Object.freeze([
  'fiscal_regime_code', 'seat_address', 'seat_street_number', 'seat_postal_code', 'seat_city', 'seat_province', 'seat_country_code',
  'rea_office', 'rea_number', 'share_capital', 'sole_shareholder', 'liquidation_status', 'iban', 'sdi_recipient_code', 'pec',
])
// what the generation needs of the mill besides its legal data (mill_fiscal_data_missing)
const REQUIRED = Object.freeze(['fiscal_regime_code', 'seat_address', 'seat_postal_code', 'seat_city', 'seat_province'])
const LIMITS = Object.freeze({
  seat_address: 60, seat_street_number: 8, seat_postal_code: 5, seat_city: 60, seat_province: 2, seat_country_code: 2, rea_office: 2,
  rea_number: 20, share_capital: 18, iban: 34, sdi_recipient_code: 7, pec: 254,
})
const UPPER = new Set(['seat_province', 'seat_country_code', 'rea_office', 'iban', 'sdi_recipient_code', 'fiscal_regime_code'])
const pick = (data) => Object.fromEntries(MILL_FIELDS.map((field) => [field, data?.[field] === null || data?.[field] === undefined ? '' : String(data[field])]))
const clean = (field, value) => {
  const text = String(value ?? '').trim()
  if (field === 'iban' || field === 'sdi_recipient_code') return text.replace(/\s/g, '').toUpperCase()
  return UPPER.has(field) ? text.toUpperCase() : text
}

// The client's own checks, the same the server applies (a wrong value never leaves the page)
function localError(field, value, t) {
  if (!value) return null
  if (field === 'fiscal_regime_code' && !FISCAL_REGIME_RE.test(value)) return t('einvoicing.mill.invalid_regime')
  if (field === 'seat_postal_code' && !/^\d{5}$/.test(value)) return t('einvoicing.mill.invalid_postal_code')
  if ((field === 'seat_province' || field === 'rea_office') && !/^[A-Z]{2}$/.test(value)) return t('einvoicing.mill.invalid_province')
  if (field === 'seat_country_code' && !/^[A-Z]{2}$/.test(value)) return t('einvoicing.mill.invalid_country')
  if (field === 'sdi_recipient_code' && !SDI_CODE_RE.test(value)) return t('einvoicing.codes.invalid_recipient_code')
  if (field === 'pec' && !isEmail(value)) return t('einvoicing.mill.invalid_pec')
  if (field === 'share_capital' && decimalText(value, 2) === null) return t('einvoicing.mill.invalid_capital')
  return null
}

export default function MillEInvoiceDataPanel({ user }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const allowed = can(user, 'settings.operational')
  // changing where the numbering continues is a rule of the e-invoicing (the ADMINS)
  const canNumber = can(user, 'einvoicing.policy')
  const [numbering, setNumbering] = useState(false)
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [regimes, setRegimes] = useState([])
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
      setLoadError(describeError(failure, t('einvoicing.mill.load_failed')))
    }
  }, [t])

  useEffect(() => {
    if (!allowed) return undefined
    const controller = new AbortController()
    load(controller.signal)
    // the regimes in force today name the select's options; without them the code is typed
    loadCodeTables(millToday(), { signal: controller.signal }).then((tables) => setRegimes(tables?.fiscal_regimes ?? [])).catch((failure) => {
      if (failure?.name !== 'AbortError') setRegimes([])
    })
    return () => controller.abort()
  }, [allowed, load])

  if (!allowed) return null

  const changes = form && saved ? Object.fromEntries(MILL_FIELDS
    .filter((field) => clean(field, form[field]) !== saved[field])
    .map((field) => [field, field === 'share_capital' ? (clean(field, form[field]) ? decimalText(form[field], 2) ?? form[field] : null) : clean(field, form[field])])) : {}
  const local = form ? Object.fromEntries(MILL_FIELDS.map((field) => [field, localError(field, clean(field, form[field]), t)]).filter(([, message]) => message)) : {}
  const dirty = Object.keys(changes).length > 0
  const invalid = Object.keys(local).length > 0
  const missing = form ? REQUIRED.filter((field) => !clean(field, form[field])) : []
  const reaWithoutLiquidation = form && clean('rea_office', form.rea_office) && clean('rea_number', form.rea_number) && !form.liquidation_status
  const set = (field) => (value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setError(null)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty || invalid || offline.disabled) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body: changes })
      setSaved(pick(data))
      setForm(pick(data))
      notify.success(<span data-test-subj="settings-einvoice-saved">{t('einvoicing.mill.saved')}</span>)
    } catch (failure) {
      const data = failure?.data
      if (data && typeof data === 'object') {
        setFieldErrors(Object.fromEntries(MILL_FIELDS.filter((field) => data[field]).map((field) => [field, [].concat(data[field]).join(' ')])))
      }
      setError(describeError(failure, t('einvoicing.mill.save_failed')))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const message = (name) => fieldErrors[name] || local[name] || null
  const text = (name, { help, ...props } = {}) => (
    <TextInput label={t(`einvoicing.mill.${name}`)} description={help} maxLength={LIMITS[name]} value={form[name]}
      onChange={(event) => set(name)(event.currentTarget.value)} error={message(name)} disabled={busy} data-test-subj={`settings-einvoice-${name}`} {...props} />
  )
  const choice = (name, options, help) => (
    <NativeSelect label={t(`einvoicing.mill.${name}`)} description={help} data={options} value={form[name]}
      onChange={(event) => set(name)(event.currentTarget.value)} error={message(name)} disabled={busy} data-test-subj={`settings-einvoice-${name}`} />
  )
  const regimeOptions = [{ value: '', label: '—' }, ...regimes.map((row) => ({ value: row.code, label: `${row.code} · ${row.description}` }))]
  if (form && form.fiscal_regime_code && !regimes.some((row) => row.code === form.fiscal_regime_code)) {
    regimeOptions.push({ value: form.fiscal_regime_code, label: form.fiscal_regime_code })
  }
  const section = (titleKey, descriptionKey, children) => (
    <Fieldset legend={t(titleKey)} variant="unstyled">
      <Stack gap="sm">
        {descriptionKey && <Text size="sm" c="dimmed">{t(descriptionKey)}</Text>}
        {children}
      </Stack>
    </Fieldset>
  )

  return (
    <Paper withBorder p="lg" data-test-subj="settings-einvoice">
      <ErrorAlert error={loadError} data-test-subj="settings-einvoice-error" />
      {!form && !loadError && <Stack gap="xs">{[0, 1, 2, 3].map((row) => <Skeleton key={row} height={14} />)}</Stack>}
      {form && (
        <form onSubmit={save} noValidate>
          <Stack gap="lg">
            <div>
              <Title order={2} size="h4">{t('einvoicing.mill.title')}</Title>
              <Text size="sm" c="dimmed">{t('einvoicing.mill.description')}</Text>
            </div>
            {missing.length > 0 && (
              <Group gap={6} wrap="nowrap" c="var(--app-text-warning)" data-test-subj="settings-einvoice-missing">
                <IconAlertTriangle size={18} aria-hidden />
                <Text size="sm">{t('einvoicing.mill.missing', { fields: missing.map((name) => t(`einvoicing.mill.${name}`)).join(', ') })}</Text>
              </Group>
            )}
            {regimes.length > 0
              ? choice('fiscal_regime_code', regimeOptions, t('einvoicing.mill.fiscal_regime_code_help'))
              : text('fiscal_regime_code', { help: t('einvoicing.mill.fiscal_regime_code_help'), maxLength: 4 })}
            {section('einvoicing.mill.seat_title', 'einvoicing.mill.seat_description', (
              <>
                {text('seat_address')}
                <SimpleGrid cols={2} spacing="sm">
                  {text('seat_street_number')}
                  {text('seat_postal_code', { inputMode: 'numeric' })}
                </SimpleGrid>
                {text('seat_city')}
                <SimpleGrid cols={2} spacing="sm">
                  {text('seat_province')}
                  {text('seat_country_code')}
                </SimpleGrid>
              </>
            ))}
            {section('einvoicing.mill.rea_title', 'einvoicing.mill.rea_description', (
              <>
                <SimpleGrid cols={2} spacing="sm">
                  {text('rea_office')}
                  {text('rea_number')}
                </SimpleGrid>
                <DecimalInput label={t('einvoicing.mill.share_capital')} unit="€" maw={320} maxLength={LIMITS.share_capital} value={form.share_capital}
                  onChange={set('share_capital')} error={message('share_capital')} disabled={busy} data-test-subj="settings-einvoice-share_capital" />
                {choice('sole_shareholder', [
                  { value: '', label: '—' }, { value: 'SU', label: t('einvoicing.mill.sole_shareholder_SU') }, { value: 'SM', label: t('einvoicing.mill.sole_shareholder_SM') },
                ])}
                {choice('liquidation_status', [
                  { value: '', label: '—' }, { value: 'LN', label: t('einvoicing.mill.liquidation_LN') }, { value: 'LS', label: t('einvoicing.mill.liquidation_LS') },
                ], reaWithoutLiquidation ? t('einvoicing.mill.liquidation_required') : undefined)}
              </>
            ))}
            {section('einvoicing.mill.channel_title', 'einvoicing.mill.channel_description', (
              <>
                {text('iban', { help: t('einvoicing.mill.iban_help') })}
                {text('sdi_recipient_code', { help: t('einvoicing.mill.sdi_recipient_code_help') })}
                {text('pec', { type: 'email', inputMode: 'email' })}
              </>
            ))}
            <ErrorAlert error={error} data-test-subj="settings-einvoice-save-error" />
            <Group justify="flex-end">
              <Button variant="filled" type="submit" loading={busy} disabled={!dirty || invalid || offline.disabled} data-test-subj="settings-einvoice-save">
                {t('einvoicing.mill.save')}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
      {canNumber && <Divider my="lg" />}
      {canNumber && (
        <Group justify="space-between" align="center" wrap="wrap" data-test-subj="settings-einvoice-numbering">
          <div>
            <Title order={3} size="h5">{t('einvoicing.numbering.title')}</Title>
            <Text size="sm" c="dimmed">{t('einvoicing.numbering.description')}</Text>
          </div>
          <OnlineOnly>
            <Button variant="default" onClick={() => setNumbering(true)} data-test-subj="settings-einvoice-numbering-open">{t('einvoicing.numbering.open')}</Button>
          </OnlineOnly>
        </Group>
      )}
      {numbering && <NumberingDrawer onClose={() => setNumbering(false)} />}
      <MemberSeriesSection user={user} />
    </Paper>
  )
}

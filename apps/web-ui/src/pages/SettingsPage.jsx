import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, NativeSelect, Paper, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core'
import { can } from '../capabilities'
import { ApiError, apiFetch, describeError } from '../lib/api'
import { apiDecimal } from '../lib/format'
import undoStore, { withUndo } from '../lib/undoStore'
import { notificationLabelKey, notificationTypesFor } from '../notifications/notificationTypes'
import { invalidateOilSettings } from '../features/oil/oilSettings'
import MillLegalDataPanel from '../features/bottling/MillLegalDataPanel'
import MillEInvoiceDataPanel from '../features/einvoicing/MillEInvoiceDataPanel'
import { DecimalInput, ErrorAlert, Page, notify } from '../ui'
import BrandingSection from './settings/BrandingSection'

const defaultSettings = {
  box_tare_kg: '5.500',
  single_box_weight_limit_kg: '150.000',
}

const OPERATIONAL_FIELDS = {
  milling_due_days: '4',
  milling_capacity: '1',
  expected_weighing_to_queue_minutes: '15.0',
  expected_queue_to_milling_minutes: '25.0',
  expected_milling_minutes: '50.0',
  expected_kg_per_hour: '0.00',
  expected_kg_per_day: '0.00',
  member_price_per_kg: '0.00',
  non_member_price_per_kg: '0.00',
  audit_history_days: '400', // the server's default: technical events only
  archived_view_mode: 'days',
  archived_view_limit: '30',
  auto_enqueue_validated_weighings: false,
  partita_join_mode: 'same_day',
  public_queue_carousel_enabled: true,
  public_queue_max_cards_per_page: '12',
  public_queue_carousel_seconds: '15',
  // kg per litre, the expected yield % and the bounds outside which a recorded oil warns (blank: none)
  oil_density_kg_per_l: '0.9160',
  expected_yield_percent: '',
  yield_warning_min_percent: '',
  yield_warning_max_percent: '',
}
// a blank one is a choice (no warning, no bound), not a blank to refuse
const OPTIONAL_DECIMAL_FIELDS = ['expected_yield_percent', 'yield_warning_min_percent', 'yield_warning_max_percent']
const JOIN_MODES = ['same_day', 'ask', 'never']
// Kilos, euros and minutes are decimals: sent as the typed string (never a float), integers
// as numbers. A blank field is sent blank so the server refuses it: it used to become 0
// (e.g. a price of 0 €/kg or a milling capacity of 0).
const DECIMAL_FIELDS = [
  'expected_weighing_to_queue_minutes', 'expected_queue_to_milling_minutes', 'expected_milling_minutes',
  'expected_kg_per_hour', 'expected_kg_per_day', 'member_price_per_kg', 'non_member_price_per_kg',
  'oil_density_kg_per_l',
]
const INTEGER_FIELDS = [
  'milling_due_days', 'milling_capacity', 'audit_history_days', 'archived_view_limit',
  'public_queue_max_cards_per_page', 'public_queue_carousel_seconds',
]

function toPayloadValue(key, value) {
  if (OPTIONAL_DECIMAL_FIELDS.includes(key)) return apiDecimal(value) === '' ? null : apiDecimal(value)
  if (DECIMAL_FIELDS.includes(key)) return apiDecimal(value)
  if (INTEGER_FIELDS.includes(key)) return apiDecimal(value) === '' ? '' : Number(apiDecimal(value))
  return value
}

function toOperationalForm(data) {
  return Object.fromEntries(Object.entries(OPERATIONAL_FIELDS).map(([key, fallback]) => {
    const value = data?.[key]
    if (typeof fallback === 'boolean') return [key, key === 'public_queue_carousel_enabled' ? value !== false : Boolean(value)]
    return [key, value === undefined || value === null ? fallback : String(value)]
  }))
}

// { field: message } of a DRF refusal ({ field: [messages] }), for the fields of this form
function fieldErrorsOf(error, fields) {
  const data = error instanceof ApiError && error.data && typeof error.data === 'object' ? error.data : {}
  return Object.fromEntries(fields.filter((field) => data[field]).map((field) => [field, [].concat(data[field]).join(' ')]))
}

const autoCloseOf = (user) => (typeof user?.auto_close_fullscreen_views === 'boolean'
  ? user.auto_close_fullscreen_views
  : !['superuser', 'admin', 'office'].includes(user?.role))
const prefsOf = (user) => user?.notification_preferences || notificationTypesFor(user?.role)
const prefsKeyOf = (user) => JSON.stringify([user?.role, prefsOf(user), autoCloseOf(user)])

// whether a form differs from the values last loaded or saved
const changed = (form, saved) => Object.keys(saved).some((key) => form[key] !== saved[key])
const sameTypes = (a, b) => a.length === b.length && a.every((type) => b.includes(type))

// A titled group of fields, with its line of description.
function Section({ title, description, children }) {
  return (
    <Stack gap="sm">
      <div>
        <Title order={3} size="h5">{title}</Title>
        {description && <Text size="sm" c="dimmed">{description}</Text>}
      </div>
      {children}
    </Stack>
  )
}

// filled only while its form has unsaved changes: the page stacks several forms
function SaveBar({ loading, disabled = false, dirty, label, testSubj }) {
  return (
    <Group justify="flex-end">
      <Button variant={dirty ? 'filled' : 'default'} type="submit" loading={loading} disabled={disabled} data-test-subj={testSubj}>{label}</Button>
    </Group>
  )
}

export default function SettingsPage({ user, refreshUser }) {
  const { t } = useTranslation()
  // the mill's settings are the administrators' (the server refuses the others' PATCH)
  const isMillSettingsAdmin = can(user, 'settings.operational')

  const [settings, setSettings] = useState(defaultSettings)
  const [savedSettings, setSavedSettings] = useState(defaultSettings)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Save only what was really loaded: until then the form holds placeholders (prices 0.00),
  // and saving them would overwrite the stored values.
  const [weighingLoaded, setWeighingLoaded] = useState(false)
  const [appLoaded, setAppLoaded] = useState(false)

  const [appSettings, setAppSettings] = useState(OPERATIONAL_FIELDS)
  const [savedAppSettings, setSavedAppSettings] = useState(OPERATIONAL_FIELDS)
  const [appData, setAppData] = useState(null) // the GET /app-settings/ as it came: the branding's
  const [appLoading, setAppLoading] = useState(true)
  const [appSaving, setAppSaving] = useState(false)
  const [appError, setAppError] = useState('')
  // the server's refusals of single fields, shown under them: { field: message }
  const [appFieldErrors, setAppFieldErrors] = useState({})

  const [userPrefs, setUserPrefs] = useState(() => prefsOf(user))
  const [prefsSaving, setPrefsSaving] = useState(false)
  const [prefsError, setPrefsError] = useState('')
  const [autoCloseFullscreenViews, setAutoCloseFullscreenViews] = useState(() => autoCloseOf(user))
  const [savedPrefs, setSavedPrefs] = useState(() => ({ types: prefsOf(user), autoClose: autoCloseOf(user) }))
  // the user reloaded with other preferences (after a save, or elsewhere): the form takes them,
  // while rendering (a key would remount the form after each save and lose the focus)
  const [prefsKey, setPrefsKey] = useState(() => prefsKeyOf(user))
  if (prefsKey !== prefsKeyOf(user)) {
    setPrefsKey(prefsKeyOf(user))
    setUserPrefs(prefsOf(user))
    setAutoCloseFullscreenViews(autoCloseOf(user))
    setSavedPrefs({ types: prefsOf(user), autoClose: autoCloseOf(user) })
  }

  const fetchSettings = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiFetch('/weighing-settings/')
      const loaded = {
        box_tare_kg: data?.box_tare_kg?.toString() ?? defaultSettings.box_tare_kg,
        single_box_weight_limit_kg: data?.single_box_weight_limit_kg?.toString() ?? defaultSettings.single_box_weight_limit_kg,
      }
      setSettings(loaded)
      setSavedSettings(loaded)
      setWeighingLoaded(true)
    } catch (err) {
      setError(describeError(err, t('settings.weighing_load_failed')))
    } finally {
      setLoading(false)
    }
  }, [t])

  const fetchAppSettings = useCallback(async () => {
    setAppLoading(true)
    setAppError('')
    try {
      const data = await apiFetch('/app-settings/')
      setAppData(data)
      setAppSettings(toOperationalForm(data))
      setSavedAppSettings(toOperationalForm(data))
      setAppLoaded(true)
    } catch (err) {
      setAppError(describeError(err, t('settings.operational_load_failed')))
    } finally {
      setAppLoading(false)
    }
  }, [t])

  // the mill's settings, read once for the administrators: a language switch keeps the edits
  useEffect(() => {
    if (isMillSettingsAdmin) {
      fetchSettings()
      fetchAppSettings()
    } else {
      setLoading(false)
      setAppLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMillSettingsAdmin])

  const handleSave = async (event) => {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      const data = await withUndo(async () => {
        // the values to go back to, read just before the change (another office may have saved);
        // without them the save goes ahead with no undo
        const prev = await apiFetch('/weighing-settings/').catch(() => null)
        const saved = await apiFetch('/weighing-settings/', {
          method: 'PATCH',
          body: {
            box_tare_kg: apiDecimal(settings.box_tare_kg),
            single_box_weight_limit_kg: apiDecimal(settings.single_box_weight_limit_kg),
          },
        })
        if (prev) {
          undoStore.setLastAction({ type: 'settings_patch', page: 'settings', description: t('settings.undo_weighing'), undo: { endpoint: '/weighing-settings/', method: 'PATCH', body: { box_tare_kg: prev.box_tare_kg, single_box_weight_limit_kg: prev.single_box_weight_limit_kg } } })
        }
        return saved
      })
      const stored = {
        box_tare_kg: data?.box_tare_kg?.toString() ?? settings.box_tare_kg,
        single_box_weight_limit_kg: data?.single_box_weight_limit_kg?.toString() ?? settings.single_box_weight_limit_kg,
      }
      setSettings(stored)
      setSavedSettings(stored)
      notify.success(t('settings.weighing_saved'))
    } catch (err) {
      setError(describeError(err, t('settings.weighing_save_failed')))
    } finally {
      setSaving(false)
    }
  }

  const handleAppSave = async (event) => {
    event.preventDefault()
    setAppError('')
    setAppFieldErrors({})
    setAppSaving(true)
    const payload = Object.fromEntries(Object.entries(appSettings).map(([key, value]) => [key, toPayloadValue(key, value)]))
    try {
      const data = await withUndo(async () => {
        // as for the weighings: the undo needs the values read just before
        const prev = await apiFetch('/app-settings/').catch(() => null)
        const saved = await apiFetch('/app-settings/', { method: 'PATCH', body: payload })
        if (prev) {
          const undoBody = Object.fromEntries(Object.keys(OPERATIONAL_FIELDS).map((key) => [key, prev[key]]))
          undoStore.setLastAction({ type: 'appsettings_patch', page: 'settings', description: t('settings.undo_operational'), undo: { endpoint: '/app-settings/', method: 'PATCH', body: undoBody } })
        }
        return saved
      })
      setAppSettings(toOperationalForm(data))
      setSavedAppSettings(toOperationalForm(data))
      invalidateOilSettings() // the queue's oil fields read the new density
      notify.success(t('settings.operational_saved'))
    } catch (err) {
      const refused = fieldErrorsOf(err, Object.keys(OPERATIONAL_FIELDS))
      setAppFieldErrors(refused)
      // the fields say what is wrong; above the form, that some are, or what has no field
      setAppError(Object.keys(refused).length ? t('settings.fields_invalid') : describeError(err, t('settings.operational_save_failed')))
    } finally {
      setAppSaving(false)
    }
  }

  const handleSaveUserPrefs = async (event) => {
    event.preventDefault()
    setPrefsError('')
    setPrefsSaving(true)
    try {
      await apiFetch('/me/', {
        method: 'PATCH',
        body: { notification_preferences: userPrefs, auto_close_fullscreen_views: autoCloseFullscreenViews },
      })
      setSavedPrefs({ types: userPrefs, autoClose: autoCloseFullscreenViews })
      notify.success(t('settings.prefs_saved'))
      if (typeof refreshUser === 'function') await refreshUser()
    } catch (err) {
      setPrefsError(describeError(err, t('settings.prefs_save_failed')))
    } finally {
      setPrefsSaving(false)
    }
  }

  const setApp = (key, value) => {
    setAppSettings((previous) => ({ ...previous, [key]: value }))
    setAppFieldErrors((previous) => (previous[key] ? { ...previous, [key]: undefined } : previous))
  }
  const decimalField = (key, label, { unit, description, testSubj } = {}) => (
    <DecimalInput label={label} description={description} unit={unit} maw={320} value={appSettings[key]} onChange={(value) => setApp(key, value)} error={appFieldErrors[key] || null} data-test-subj={testSubj ?? `settings-${key}`} />
  )
  const integerField = (key, label, { unit, description, min, max } = {}) => (
    <TextInput
      type="number"
      inputMode="numeric"
      step={1}
      maw={320}
      min={min}
      max={max}
      label={label}
      description={description}
      rightSection={unit ? <Text size="xs" c="dimmed">{unit}</Text> : null}
      rightSectionWidth={unit ? 64 : undefined}
      value={appSettings[key]}
      onChange={(event) => setApp(key, event.currentTarget.value)}
      error={appFieldErrors[key] || null}
      data-test-subj={`settings-${key}`}
    />
  )
  const prefsDirty = !sameTypes(userPrefs, savedPrefs.types) || autoCloseFullscreenViews !== savedPrefs.autoClose
  const togglePref = (type) => setUserPrefs((previous) => (previous.includes(type) ? previous.filter((item) => item !== type) : [...previous, type]))

  return (
    <Page title={t('nav.settings')} help="settings">
      <Paper withBorder p="lg" maw={1100}>
        <form onSubmit={handleSaveUserPrefs} noValidate>
          <Stack gap="md">
            <Section title={t('settings.prefs_title')} description={t('settings.prefs_description')}>
              <Checkbox
                label={t('settings.autoclose')}
                description={t('settings.autoclose_help')}
                checked={autoCloseFullscreenViews}
                onChange={(event) => setAutoCloseFullscreenViews(event.currentTarget.checked)}
                data-test-subj="settings-autoclose"
              />
              <Text size="sm" fw={500}>{t('settings.notifications')}</Text>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
                {notificationTypesFor(user?.role).map((type) => (
                  <Checkbox
                    key={type}
                    label={t(notificationLabelKey(type))}
                    checked={userPrefs.includes(type)}
                    onChange={() => togglePref(type)}
                    data-test-subj={`settings-notify-${type}`}
                  />
                ))}
              </SimpleGrid>
            </Section>
            <ErrorAlert error={prefsError} data-test-subj="settings-prefs-error" />
            <SaveBar loading={prefsSaving} dirty={prefsDirty} label={t('settings.prefs_save')} testSubj="settings-prefs-save" />
          </Stack>
        </form>
      </Paper>

      {isMillSettingsAdmin && (
        <>
          {/* the branding is edited only on the settings as read: without them a save would send
              the default name; the failed read shows under the operational settings, with «Riprova» */}
          {(appData || !appError) && (
            <Paper withBorder p="lg" maw={1100}>
              <BrandingSection settings={appData} onSaved={setAppData} />
            </Paper>
          )}

          <Paper withBorder p="lg" maw={1100}>
            <form onSubmit={handleSave} noValidate>
              <Stack gap="md">
                <ErrorAlert error={error} onRetry={weighingLoaded ? undefined : fetchSettings} data-test-subj="settings-weighing-error" />
                <Section title={t('settings.weighing_title')} description={t('settings.weighing_description')}>
                  <SimpleGrid cols={{ base: 1, sm: 2 }}>
                    <DecimalInput label={t('settings.box_tare')} unit="kg" maw={320} value={settings.box_tare_kg} onChange={(value) => setSettings({ ...settings, box_tare_kg: value })} data-test-subj="settings-box-tare" />
                    <DecimalInput label={t('settings.box_limit')} unit="kg" maw={320} value={settings.single_box_weight_limit_kg} onChange={(value) => setSettings({ ...settings, single_box_weight_limit_kg: value })} data-test-subj="settings-box-limit" />
                  </SimpleGrid>
                </Section>
                <SaveBar loading={saving} disabled={loading || !weighingLoaded} dirty={changed(settings, savedSettings)} label={t('settings.save')} testSubj="settings-weighing-save" />
              </Stack>
            </form>
          </Paper>

          <Paper withBorder p="lg" maw={1100}>
            <form onSubmit={handleAppSave} noValidate>
              <Stack gap="xl">
                <ErrorAlert error={appError} onRetry={appLoaded ? undefined : fetchAppSettings} data-test-subj="settings-operational-error" />
                <Section title={t('settings.milling_title')} description={t('settings.milling_description')}>
                  <SimpleGrid cols={{ base: 1, sm: 2 }}>
                    {integerField('milling_due_days', t('settings.milling_due_days'), { min: 0, description: t('settings.milling_due_days_help') })}
                    {integerField('milling_capacity', t('settings.milling_capacity'), { min: 1 })}
                    {decimalField('expected_milling_minutes', t('settings.expected_milling_minutes'), { unit: 'min' })}
                    {decimalField('expected_weighing_to_queue_minutes', t('settings.expected_weighing_to_queue'), { unit: 'min' })}
                    {decimalField('expected_queue_to_milling_minutes', t('settings.expected_queue_to_milling'), { unit: 'min' })}
                    {decimalField('expected_kg_per_hour', t('settings.expected_kg_per_hour'), { unit: 'kg/h' })}
                    {decimalField('expected_kg_per_day', t('settings.expected_kg_per_day'), { unit: t('settings.kg_per_day_unit') })}
                    {decimalField('oil_density_kg_per_l', t('oil.settings_density'), { unit: 'kg/L', description: t('oil.settings_density_help'), testSubj: 'settings-oil-density' })}
                    {decimalField('expected_yield_percent', t('oil.settings_expected_yield'), { unit: '%', description: t('oil.settings_expected_yield_help'), testSubj: 'settings-expected-yield' })}
                    {decimalField('yield_warning_min_percent', t('settings.yield_warning_min'), { unit: '%', description: t('settings.yield_warning_help'), testSubj: 'settings-yield-warning-min' })}
                    {decimalField('yield_warning_max_percent', t('settings.yield_warning_max'), { unit: '%', testSubj: 'settings-yield-warning-max' })}
                  </SimpleGrid>
                </Section>

                <Section title={t('settings.prices_title')} description={t('settings.prices_description')}>
                  <SimpleGrid cols={{ base: 1, sm: 2 }}>
                    {decimalField('member_price_per_kg', t('settings.member_price'), { unit: '€/kg' })}
                    {decimalField('non_member_price_per_kg', t('settings.non_member_price'), { unit: '€/kg' })}
                  </SimpleGrid>
                </Section>

                <Section title={t('settings.queue_title')} description={t('settings.queue_description')}>
                  <Checkbox
                    label={t('settings.auto_enqueue')}
                    description={t('settings.auto_enqueue_help')}
                    disabled={appLoading}
                    checked={appSettings.auto_enqueue_validated_weighings}
                    onChange={(event) => setApp('auto_enqueue_validated_weighings', event.currentTarget.checked)}
                    data-test-subj="settings-auto-enqueue"
                  />
                  <NativeSelect
                    label={t('settings.partita_join_mode')}
                    description={t('settings.partita_join_mode_help')}
                    value={appSettings.partita_join_mode}
                    onChange={(event) => setApp('partita_join_mode', event.currentTarget.value)}
                    error={appFieldErrors.partita_join_mode || null}
                    data={JOIN_MODES.map((mode) => ({ value: mode, label: t(`settings.partita_join_${mode}`) }))}
                    data-test-subj="settings-partita-join-mode"
                  />
                  <SimpleGrid cols={{ base: 1, sm: 2 }}>
                    <NativeSelect
                      label={t('settings.archived_mode')}
                      value={appSettings.archived_view_mode}
                      onChange={(event) => setApp('archived_view_mode', event.currentTarget.value)}
                      error={appFieldErrors.archived_view_mode || null}
                      data={[
                        { value: 'days', label: t('settings.archived_mode_days') },
                        { value: 'count', label: t('settings.archived_mode_count') },
                      ]}
                      data-test-subj="settings-archived-mode"
                    />
                    {integerField('archived_view_limit', appSettings.archived_view_mode === 'count' ? t('settings.archived_limit_count') : t('settings.archived_limit_days'), { min: 0 })}
                    {integerField('audit_history_days', t('settings.audit_history_days'), { min: 0, unit: t('settings.days_unit'), description: t('settings.audit_history_help') })}
                  </SimpleGrid>
                </Section>

                <Section title={t('settings.public_title')} description={t('settings.public_description')}>
                  <Checkbox
                    label={t('settings.carousel')}
                    description={t('settings.carousel_help')}
                    disabled={appLoading}
                    checked={appSettings.public_queue_carousel_enabled}
                    onChange={(event) => setApp('public_queue_carousel_enabled', event.currentTarget.checked)}
                    data-test-subj="settings-carousel"
                  />
                  <SimpleGrid cols={{ base: 1, sm: 2 }}>
                    {integerField('public_queue_max_cards_per_page', t('settings.max_cards'), { min: 1, max: 100, description: t('settings.max_cards_help') })}
                    {integerField('public_queue_carousel_seconds', t('settings.carousel_seconds'), { min: 1, max: 300, unit: 's' })}
                  </SimpleGrid>
                </Section>
                <SaveBar loading={appSaving} disabled={appLoading || !appLoaded} dirty={changed(appSettings, savedAppSettings)} label={t('settings.operational_save')} testSubj="settings-operational-save" />
              </Stack>
            </form>
          </Paper>

          <MillLegalDataPanel user={user} />
          <MillEInvoiceDataPanel user={user} />
        </>
      )}
    </Page>
  )
}

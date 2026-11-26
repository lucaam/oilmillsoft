import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
} from '@elastic/eui'
import { apiFetch, describeError } from '../lib/api'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
// the one list of the notification types (and their labels in notification_events.titles),
// filtered by role: WP-NOT adds its staff types there, never here
import { notificationLabelKey, notificationTypesFor } from '../notifications/notificationTypes'
import { invalidateOilSettings } from '../features/oil/oilSettings'
// wave F (ADM-3): the mill's legal data, the sender of the DDT
import MillLegalDataPanel from '../features/bottling/MillLegalDataPanel'
// wave G (WG-F): the mill's FatturaPA data (regime, seat, REA, IBAN, its channel)
import MillEInvoiceDataPanel from '../features/einvoicing/MillEInvoiceDataPanel'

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
  audit_history_days: '30',
  archived_view_mode: 'days',
  archived_view_limit: '30',
  auto_enqueue_validated_weighings: false,
  public_queue_carousel_enabled: true,
  public_queue_max_cards_per_page: '12',
  public_queue_carousel_seconds: '15',
  // F1 (fase-2-funzioni-competitor.md): kg per litre and the expected yield % (blank: none)
  oil_density_kg_per_l: '0.9160',
  expected_yield_percent: '',
}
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

const decimalText = (value) => String(value ?? '').trim().replace(',', '.')

function toPayloadValue(key, value) {
  // no expected yield is a choice (no warning), not a blank to refuse
  if (key === 'expected_yield_percent') return decimalText(value) === '' ? null : decimalText(value)
  if (DECIMAL_FIELDS.includes(key)) return decimalText(value)
  if (INTEGER_FIELDS.includes(key)) return decimalText(value) === '' ? '' : Number(decimalText(value))
  return value
}

function toOperationalForm(data) {
  return Object.fromEntries(Object.entries(OPERATIONAL_FIELDS).map(([key, fallback]) => {
    const value = data?.[key]
    if (typeof fallback === 'boolean') return [key, key === 'public_queue_carousel_enabled' ? value !== false : Boolean(value)]
    return [key, value === undefined || value === null ? fallback : String(value)]
  }))
}

function getDefaultAutoCloseFullscreenViewsForRole(role) {
  return !['superuser', 'admin', 'office'].includes(role)
}

function SaveBar({ isLoading, isDisabled = false, label, testSubj }) {
  return (
    <EuiFlexGroup justifyContent="flexEnd">
      <EuiFlexItem grow={false}>
        <EuiButton type="submit" fill isLoading={isLoading} isDisabled={isDisabled} data-test-subj={testSubj}>{label}</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

export default function SettingsPage({ user, refreshUser }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  // Operational settings are saved by the backend only for superuser/admin (office got a 403).
  const isMillSettingsAdmin = ['superuser', 'admin'].includes(user?.role)

  const [settings, setSettings] = useState(defaultSettings)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Save only what was really loaded: until then the form holds placeholders (prices 0.00),
  // and saving them would overwrite the stored values.
  const [weighingLoaded, setWeighingLoaded] = useState(false)
  const [appLoaded, setAppLoaded] = useState(false)

  const [appSettings, setAppSettings] = useState(OPERATIONAL_FIELDS)
  const [appLoading, setAppLoading] = useState(true)
  const [appSaving, setAppSaving] = useState(false)
  const [appError, setAppError] = useState('')

  const [userPrefs, setUserPrefs] = useState(user?.notification_preferences || notificationTypesFor(user?.role))
  const [prefsSaving, setPrefsSaving] = useState(false)
  const [prefsError, setPrefsError] = useState('')
  const [autoCloseFullscreenViews, setAutoCloseFullscreenViews] = useState(
    typeof user?.auto_close_fullscreen_views === 'boolean'
      ? user.auto_close_fullscreen_views
      : getDefaultAutoCloseFullscreenViewsForRole(user?.role),
  )

  useEffect(() => {
    if (isMillSettingsAdmin) {
      fetchSettings()
      fetchAppSettings()
    } else {
      setLoading(false)
      setAppLoading(false)
    }
    setUserPrefs(user?.notification_preferences || notificationTypesFor(user?.role))
    setAutoCloseFullscreenViews(
      typeof user?.auto_close_fullscreen_views === 'boolean'
        ? user.auto_close_fullscreen_views
        : getDefaultAutoCloseFullscreenViewsForRole(user?.role),
    )
  }, [isMillSettingsAdmin, user?.notification_preferences, user?.auto_close_fullscreen_views, user?.role])

  const fetchSettings = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiFetch('/weighing-settings/')
      setSettings({
        box_tare_kg: data?.box_tare_kg?.toString() ?? defaultSettings.box_tare_kg,
        single_box_weight_limit_kg: data?.single_box_weight_limit_kg?.toString() ?? defaultSettings.single_box_weight_limit_kg,
      })
      setWeighingLoaded(true)
    } catch (err) {
      setError(describeError(err, t('settings.weighing_load_failed')))
    } finally {
      setLoading(false)
    }
  }

  const fetchAppSettings = async () => {
    setAppLoading(true)
    setAppError('')
    try {
      setAppSettings(toOperationalForm(await apiFetch('/app-settings/')))
      setAppLoaded(true)
    } catch (err) {
      setAppError(describeError(err, t('settings.operational_load_failed')))
    } finally {
      setAppLoading(false)
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      // the values to go back to, read just before the change (another office may have saved)
      const prev = await apiFetch('/weighing-settings/').catch(() => null)
      const data = await apiFetch('/weighing-settings/', {
        method: 'PATCH',
        body: {
          box_tare_kg: decimalText(settings.box_tare_kg),
          single_box_weight_limit_kg: decimalText(settings.single_box_weight_limit_kg),
        },
      })
      if (prev) {
        undoStore.setLastAction({ type: 'settings_patch', page: 'settings', description: t('settings.undo_weighing'), undo: { endpoint: '/weighing-settings/', method: 'PATCH', body: { box_tare_kg: prev.box_tare_kg, single_box_weight_limit_kg: prev.single_box_weight_limit_kg } } })
      }
      setSettings({
        box_tare_kg: data?.box_tare_kg?.toString() ?? settings.box_tare_kg,
        single_box_weight_limit_kg: data?.single_box_weight_limit_kg?.toString() ?? settings.single_box_weight_limit_kg,
      })
      addToast({ title: t('settings.weighing_saved'), color: 'success' })
    } catch (err) {
      setError(describeError(err, t('settings.weighing_save_failed')))
    } finally {
      setSaving(false)
    }
  }

  const handleAppSave = async (e) => {
    e.preventDefault()
    setAppError('')
    setAppSaving(true)
    const payload = Object.fromEntries(Object.entries(appSettings).map(([key, value]) => [key, toPayloadValue(key, value)]))
    try {
      const prev = await apiFetch('/app-settings/').catch(() => null)
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body: payload })
      if (prev) {
        const undoBody = Object.fromEntries(Object.keys(OPERATIONAL_FIELDS).map((key) => [key, prev[key]]))
        undoStore.setLastAction({ type: 'appsettings_patch', page: 'settings', description: t('settings.undo_operational'), undo: { endpoint: '/app-settings/', method: 'PATCH', body: undoBody } })
      }
      setAppSettings(toOperationalForm(data))
      invalidateOilSettings() // the queue's oil fields read the new density
      addToast({ title: t('settings.operational_saved'), color: 'success' })
    } catch (err) {
      setAppError(describeError(err, t('settings.operational_save_failed')))
    } finally {
      setAppSaving(false)
    }
  }

  const handleSaveUserPrefs = async (e) => {
    e.preventDefault()
    setPrefsError('')
    setPrefsSaving(true)
    try {
      await apiFetch('/me/', {
        method: 'PATCH',
        body: { notification_preferences: userPrefs, auto_close_fullscreen_views: autoCloseFullscreenViews },
      })
      addToast({ title: t('settings.prefs_saved'), color: 'success' })
      if (typeof refreshUser === 'function') await refreshUser()
    } catch (err) {
      setPrefsError(describeError(err, t('settings.prefs_save_failed')))
    } finally {
      setPrefsSaving(false)
    }
  }

  const setApp = (key) => (event) => setAppSettings({ ...appSettings, [key]: event.target.value })
  const numberField = (key, label, { helpText, ...props } = {}) => (
    <EuiFormRow label={label} fullWidth helpText={helpText}>
      <EuiFieldNumber fullWidth data-test-subj={`settings-${key}`} isLoading={appLoading} value={appSettings[key]} onChange={setApp(key)} {...props} />
    </EuiFormRow>
  )

  return (
    <>
      <EuiPageTemplate.Header pageTitle={t('nav.settings')} />
      <EuiPageTemplate.Section restrictWidth={1100}>
        <EuiPanel hasBorder paddingSize="l">
          <EuiForm component="form" onSubmit={handleSaveUserPrefs} isInvalid={Boolean(prefsError)} error={prefsError}>
            <EuiDescribedFormGroup
              fullWidth
              title={<h2>{t('settings.prefs_title')}</h2>}
              description={t('settings.prefs_description')}
            >
              <EuiFormRow fullWidth helpText={t('settings.autoclose_help')}>
                <EuiSwitch
                  data-test-subj="settings-autoclose"
                  label={t('settings.autoclose')}
                  checked={autoCloseFullscreenViews}
                  onChange={(e) => setAutoCloseFullscreenViews(e.target.checked)}
                />
              </EuiFormRow>
              <EuiFormRow label={t('settings.notifications')} fullWidth>
                <EuiFlexGroup direction="column" gutterSize="s">
                  {notificationTypesFor(user?.role).map((type) => (
                    <EuiFlexItem key={type} grow={false}>
                      <EuiSwitch
                        compressed
                        data-test-subj={`settings-notify-${type}`}
                        label={t(notificationLabelKey(type))}
                        checked={userPrefs.includes(type)}
                        onChange={() => setUserPrefs((prev) => (prev.includes(type) ? prev.filter((p) => p !== type) : [...prev, type]))}
                      />
                    </EuiFlexItem>
                  ))}
                </EuiFlexGroup>
              </EuiFormRow>
            </EuiDescribedFormGroup>
            <SaveBar isLoading={prefsSaving} label={t('settings.prefs_save')} testSubj="settings-prefs-save" />
          </EuiForm>
        </EuiPanel>

        {isMillSettingsAdmin && (
          <>
            <EuiSpacer size="l" />
            <EuiPanel hasBorder paddingSize="l">
              <EuiForm component="form" onSubmit={handleSave}>
                {error && <><EuiCallOut color="danger" iconType="error" title={error} /><EuiSpacer size="m" /></>}
                <EuiDescribedFormGroup
                  fullWidth
                  title={<h2>{t('settings.weighing_title')}</h2>}
                  description={t('settings.weighing_description')}
                >
                  <EuiFormRow label={t('settings.box_tare')} fullWidth>
                    <EuiFieldNumber fullWidth append="kg" data-test-subj="settings-box-tare" isLoading={loading} step={0.001} min={0} value={settings.box_tare_kg} onChange={(e) => setSettings({ ...settings, box_tare_kg: e.target.value })} />
                  </EuiFormRow>
                  <EuiFormRow label={t('settings.box_limit')} fullWidth>
                    <EuiFieldNumber fullWidth append="kg" data-test-subj="settings-box-limit" isLoading={loading} step={0.001} min={0} value={settings.single_box_weight_limit_kg} onChange={(e) => setSettings({ ...settings, single_box_weight_limit_kg: e.target.value })} />
                  </EuiFormRow>
                </EuiDescribedFormGroup>
                <SaveBar isLoading={saving} isDisabled={loading || !weighingLoaded} label={t('settings.save')} testSubj="settings-weighing-save" />
              </EuiForm>
            </EuiPanel>

            <EuiSpacer size="l" />
            <EuiPanel hasBorder paddingSize="l">
              <EuiForm component="form" onSubmit={handleAppSave}>
                {appError && <><EuiCallOut color="danger" iconType="error" title={appError} /><EuiSpacer size="m" /></>}
                <EuiDescribedFormGroup
                  fullWidth
                  title={<h2>{t('settings.milling_title')}</h2>}
                  description={t('settings.milling_description')}
                >
                  {numberField('milling_due_days', t('settings.milling_due_days'), { min: 0, helpText: t('settings.milling_due_days_help') })}
                  {numberField('milling_capacity', t('settings.milling_capacity'), { min: 1 })}
                  {numberField('expected_milling_minutes', t('settings.expected_milling_minutes'), { step: 0.1, min: 0, append: 'min' })}
                  {numberField('expected_weighing_to_queue_minutes', t('settings.expected_weighing_to_queue'), { step: 0.1, min: 0, append: 'min' })}
                  {numberField('expected_queue_to_milling_minutes', t('settings.expected_queue_to_milling'), { step: 0.1, min: 0, append: 'min' })}
                  {numberField('expected_kg_per_hour', t('settings.expected_kg_per_hour'), { step: 0.01, min: 0, append: 'kg/h' })}
                  {numberField('expected_kg_per_day', t('settings.expected_kg_per_day'), { step: 0.01, min: 0, append: t('settings.kg_per_day_unit') })}
                  {numberField('oil_density_kg_per_l', t('oil.settings_density'), { step: 0.0001, min: 0.85, max: 0.95, append: 'kg/L', inputMode: 'decimal', 'data-test-subj': 'settings-oil-density', helpText: t('oil.settings_density_help') })}
                  {numberField('expected_yield_percent', t('oil.settings_expected_yield'), { step: 0.01, min: 0, max: 100, append: '%', inputMode: 'decimal', 'data-test-subj': 'settings-expected-yield', helpText: t('oil.settings_expected_yield_help') })}
                </EuiDescribedFormGroup>

                <EuiDescribedFormGroup fullWidth title={<h2>{t('settings.prices_title')}</h2>} description={t('settings.prices_description')}>
                  {numberField('member_price_per_kg', t('settings.member_price'), { step: 0.01, min: 0, append: '€/kg' })}
                  {numberField('non_member_price_per_kg', t('settings.non_member_price'), { step: 0.01, min: 0, append: '€/kg' })}
                </EuiDescribedFormGroup>

                <EuiDescribedFormGroup fullWidth title={<h2>{t('settings.queue_title')}</h2>} description={t('settings.queue_description')}>
                  <EuiFormRow fullWidth helpText={t('settings.auto_enqueue_help')}>
                    <EuiSwitch
                      data-test-subj="settings-auto-enqueue"
                      label={t('settings.auto_enqueue')}
                      disabled={appLoading}
                      checked={appSettings.auto_enqueue_validated_weighings}
                      onChange={(e) => setAppSettings({ ...appSettings, auto_enqueue_validated_weighings: e.target.checked })}
                    />
                  </EuiFormRow>
                  <EuiFormRow label={t('settings.archived_mode')} fullWidth>
                    <EuiSelect
                      fullWidth
                      data-test-subj="settings-archived-mode"
                      isLoading={appLoading}
                      value={appSettings.archived_view_mode}
                      onChange={setApp('archived_view_mode')}
                      options={[
                        { value: 'days', text: t('settings.archived_mode_days') },
                        { value: 'count', text: t('settings.archived_mode_count') },
                      ]}
                    />
                  </EuiFormRow>
                  {numberField('archived_view_limit', appSettings.archived_view_mode === 'count' ? t('settings.archived_limit_count') : t('settings.archived_limit_days'), { step: 1, min: 0 })}
                  {numberField('audit_history_days', t('settings.audit_history_days'), { step: 1, min: 0, append: t('settings.days_unit'), helpText: t('settings.audit_history_help') })}
                </EuiDescribedFormGroup>

                <EuiDescribedFormGroup fullWidth title={<h2>{t('settings.public_title')}</h2>} description={t('settings.public_description')}>
                  <EuiFormRow fullWidth helpText={t('settings.carousel_help')}>
                    <EuiSwitch
                      data-test-subj="settings-carousel"
                      label={t('settings.carousel')}
                      disabled={appLoading}
                      checked={appSettings.public_queue_carousel_enabled}
                      onChange={(e) => setAppSettings({ ...appSettings, public_queue_carousel_enabled: e.target.checked })}
                    />
                  </EuiFormRow>
                  {numberField('public_queue_max_cards_per_page', t('settings.max_cards'), { step: 1, min: 1, max: 100, helpText: t('settings.max_cards_help') })}
                  {numberField('public_queue_carousel_seconds', t('settings.carousel_seconds'), { step: 1, min: 1, max: 300, append: 's' })}
                </EuiDescribedFormGroup>
                <SaveBar isLoading={appSaving} isDisabled={appLoading || !appLoaded} label={t('settings.operational_save')} testSubj="settings-operational-save" />
              </EuiForm>
            </EuiPanel>

            <EuiSpacer size="l" />
            <MillLegalDataPanel user={user} />
            <EuiSpacer size="l" />
            <MillEInvoiceDataPanel user={user} />
          </>
        )}
      </EuiPageTemplate.Section>
    </>
  )
}

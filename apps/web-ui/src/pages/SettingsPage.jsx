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
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'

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
}
const NUMERIC_FIELDS = Object.keys(OPERATIONAL_FIELDS).filter((key) => typeof OPERATIONAL_FIELDS[key] === 'string' && key !== 'archived_view_mode')

const NOTIFICATION_TYPES = {
  'customer.created': 'Nuovo cliente',
  'customer.updated': 'Aggiornamento cliente',
  'weighing.created': 'Nuova pesata',
  'weighing.updated': 'Pesata aggiornata',
  'queue.created': 'Nuovo ticket in coda',
  'queue.updated': 'Aggiornamento ticket coda',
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

function SaveBar({ isLoading, label = 'Salva' }) {
  return (
    <EuiFlexGroup justifyContent="flexEnd">
      <EuiFlexItem grow={false}>
        <EuiButton type="submit" fill isLoading={isLoading}>{label}</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

export default function SettingsPage({ user, refreshUser }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  // Operational settings are saved by the backend only for superuser/admin (office got a 403).
  const isMillSettingsAdmin = ['superuser', 'admin'].includes(user?.role)
  const config = getApiConfig()

  const [settings, setSettings] = useState(defaultSettings)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [appSettings, setAppSettings] = useState(OPERATIONAL_FIELDS)
  const [appLoading, setAppLoading] = useState(true)
  const [appSaving, setAppSaving] = useState(false)
  const [appError, setAppError] = useState('')

  const [userPrefs, setUserPrefs] = useState(user?.notification_preferences || Object.keys(NOTIFICATION_TYPES))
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
    setUserPrefs(user?.notification_preferences || Object.keys(NOTIFICATION_TYPES))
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
      const response = await fetch(`${config.api.base}/weighing-settings/`, { credentials: 'include' })
      if (!response.ok) throw new Error('Impossibile caricare le impostazioni.')
      const data = await response.json()
      setSettings({
        box_tare_kg: data.box_tare_kg?.toString() ?? defaultSettings.box_tare_kg,
        single_box_weight_limit_kg: data.single_box_weight_limit_kg?.toString() ?? defaultSettings.single_box_weight_limit_kg,
      })
    } catch (err) {
      console.error(err)
      setError(err.message || 'Errore durante il caricamento.')
    } finally {
      setLoading(false)
    }
  }

  const fetchAppSettings = async () => {
    setAppLoading(true)
    setAppError('')
    try {
      const response = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      if (!response.ok) throw new Error('Impossibile caricare le impostazioni app.')
      setAppSettings(toOperationalForm(await response.json()))
    } catch (err) {
      console.error(err)
      setAppError(err.message || 'Errore durante il caricamento.')
    } finally {
      setAppLoading(false)
    }
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      const prevResp = await fetch(`${config.api.base}/weighing-settings/`, { credentials: 'include' })
      const prev = prevResp.ok ? await prevResp.json().catch(() => null) : null

      const response = await fetch(`${config.api.base}/weighing-settings/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          box_tare_kg: parseFloat(settings.box_tare_kg),
          single_box_weight_limit_kg: parseFloat(settings.single_box_weight_limit_kg),
        }),
      })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.detail || 'Impossibile salvare le impostazioni.')
      }
      const data = await response.json()
      if (prev) {
        undoStore.setLastAction({ type: 'settings_patch', page: 'settings', description: 'Ripristina impostazioni pesate', undo: { endpoint: '/weighing-settings/', method: 'PATCH', body: { box_tare_kg: prev.box_tare_kg, single_box_weight_limit_kg: prev.single_box_weight_limit_kg } } })
      }
      setSettings({
        box_tare_kg: data.box_tare_kg?.toString() ?? settings.box_tare_kg,
        single_box_weight_limit_kg: data.single_box_weight_limit_kg?.toString() ?? settings.single_box_weight_limit_kg,
      })
      addToast({ title: 'Impostazioni pesate salvate.', color: 'success' })
    } catch (err) {
      console.error(err)
      setError(err.message || 'Errore durante il salvataggio.')
    } finally {
      setSaving(false)
    }
  }

  const handleAppSave = async (e) => {
    e.preventDefault()
    setAppError('')
    setAppSaving(true)
    const payload = Object.fromEntries(Object.entries(appSettings).map(([key, value]) => [key, NUMERIC_FIELDS.includes(key) ? Number(value) : value]))
    try {
      const prevResp = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      const prev = prevResp.ok ? await prevResp.json().catch(() => null) : null

      const response = await fetch(`${config.api.base}/app-settings/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.detail || 'Impossibile salvare le impostazioni app.')
      }
      const data = await response.json()
      if (prev) {
        const undoBody = Object.fromEntries(Object.keys(OPERATIONAL_FIELDS).map((key) => [key, prev[key]]))
        undoStore.setLastAction({ type: 'appsettings_patch', page: 'settings', description: 'Ripristina impostazioni operative', undo: { endpoint: '/app-settings/', method: 'PATCH', body: undoBody } })
      }
      setAppSettings(toOperationalForm(data))
      addToast({ title: 'Impostazioni operative salvate.', color: 'success' })
    } catch (err) {
      console.error(err)
      setAppError(err.message || 'Errore durante il salvataggio.')
    } finally {
      setAppSaving(false)
    }
  }

  const handleSaveUserPrefs = async (e) => {
    e.preventDefault()
    setPrefsError('')
    setPrefsSaving(true)
    try {
      const resp = await fetch(`${config.api.base}/me/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          notification_preferences: userPrefs,
          auto_close_fullscreen_views: autoCloseFullscreenViews,
        }),
      })
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}))
        throw new Error(d.detail || 'Errore salvando preferenze notifiche')
      }
      addToast({ title: 'Preferenze salvate', color: 'success' })
      if (typeof refreshUser === 'function') await refreshUser()
    } catch (err) {
      console.error(err)
      setPrefsError(err.message || 'Errore durante il salvataggio')
    } finally {
      setPrefsSaving(false)
    }
  }

  const setApp = (key) => (event) => setAppSettings({ ...appSettings, [key]: event.target.value })
  const numberField = (key, label, { helpText, ...props } = {}) => (
    <EuiFormRow label={label} fullWidth helpText={helpText}>
      <EuiFieldNumber fullWidth isLoading={appLoading} value={appSettings[key]} onChange={setApp(key)} {...props} />
    </EuiFormRow>
  )

  return (
    <>
      <EuiPageTemplate.Header pageTitle={t('nav.settings', 'Impostazioni')} />
      <EuiPageTemplate.Section restrictWidth={1100}>
        <EuiPanel hasBorder paddingSize="l">
          <EuiForm component="form" onSubmit={handleSaveUserPrefs} isInvalid={Boolean(prefsError)} error={prefsError}>
            <EuiDescribedFormGroup
              fullWidth
              title={<h2>Preferenze personali</h2>}
              description="Valgono solo per il tuo utente: viste a schermo intero e notifiche ricevute."
            >
              <EuiFormRow fullWidth helpText="Aprendo le viste tablet clienti o vista pubblica l'interfaccia passa automaticamente a schermo intero.">
                <EuiSwitch
                  label="Schermo intero automatico su viste tablet/pubbliche"
                  checked={autoCloseFullscreenViews}
                  onChange={(e) => setAutoCloseFullscreenViews(e.target.checked)}
                />
              </EuiFormRow>
              <EuiFormRow label="Notifiche" fullWidth>
                <EuiFlexGroup direction="column" gutterSize="s">
                  {Object.entries(NOTIFICATION_TYPES).map(([type, label]) => (
                    <EuiFlexItem key={type} grow={false}>
                      <EuiSwitch
                        compressed
                        label={label}
                        checked={userPrefs.includes(type)}
                        onChange={() => setUserPrefs((prev) => (prev.includes(type) ? prev.filter((p) => p !== type) : [...prev, type]))}
                      />
                    </EuiFlexItem>
                  ))}
                </EuiFlexGroup>
              </EuiFormRow>
            </EuiDescribedFormGroup>
            <SaveBar isLoading={prefsSaving} label="Salva preferenze" />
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
                  title={<h2>Pesate e tara</h2>}
                  description="Come calcolare la tara quando le pesate arrivano senza tara rimossa: sotto il limite si usa la tara di un solo cassone, oltre viene calcolato il numero di cassoni necessari."
                >
                  <EuiFormRow label="Tara per cassone" fullWidth>
                    <EuiFieldNumber fullWidth append="kg" isLoading={loading} step={0.001} min={0} value={settings.box_tare_kg} onChange={(e) => setSettings({ ...settings, box_tare_kg: e.target.value })} />
                  </EuiFormRow>
                  <EuiFormRow label="Limite peso per un solo cassone" fullWidth>
                    <EuiFieldNumber fullWidth append="kg" isLoading={loading} step={0.001} min={0} value={settings.single_box_weight_limit_kg} onChange={(e) => setSettings({ ...settings, single_box_weight_limit_kg: e.target.value })} />
                  </EuiFormRow>
                </EuiDescribedFormGroup>
                <SaveBar isLoading={saving} />
              </EuiForm>
            </EuiPanel>

            <EuiSpacer size="l" />
            <EuiPanel hasBorder paddingSize="l">
              <EuiForm component="form" onSubmit={handleAppSave}>
                {appError && <><EuiCallOut color="danger" iconType="error" title={appError} /><EuiSpacer size="m" /></>}
                <EuiDescribedFormGroup
                  fullWidth
                  title={<h2>Molitura e tempi attesi</h2>}
                  description="Valori base per le stime operative; possono essere sovrascritti manualmente da amministratori e staff d'ufficio."
                >
                  {numberField('milling_due_days', 'Giorni di scadenza molitura', { min: 0 })}
                  {numberField('milling_capacity', 'Capacità molitura simultanea', { min: 1 })}
                  {numberField('expected_milling_minutes', 'Durata molitura', { step: 0.1, min: 0, append: 'min' })}
                  {numberField('expected_weighing_to_queue_minutes', 'Pesata → coda', { step: 0.1, min: 0, append: 'min' })}
                  {numberField('expected_queue_to_milling_minutes', 'Coda → molitura', { step: 0.1, min: 0, append: 'min' })}
                  {numberField('expected_kg_per_hour', 'Kg moliti all\u2019ora', { step: 0.01, min: 0, append: 'kg/h' })}
                  {numberField('expected_kg_per_day', 'Kg moliti al giorno', { step: 0.01, min: 0, append: 'kg/g' })}
                </EuiDescribedFormGroup>

                <EuiDescribedFormGroup fullWidth title={<h2>Prezzi</h2>} description="Prezzo applicato di default alle pesate in base al tipo di cliente.">
                  {numberField('member_price_per_kg', 'Prezzo socio', { step: 0.01, min: 0, append: '€/kg' })}
                  {numberField('non_member_price_per_kg', 'Prezzo non socio', { step: 0.01, min: 0, append: '€/kg' })}
                </EuiDescribedFormGroup>

                <EuiDescribedFormGroup fullWidth title={<h2>Coda, archivio e storico</h2>} description="Le pesate chiuse da oltre 2 giorni finiscono nell'Archivio della coda.">
                  <EuiFormRow fullWidth helpText="Le pesate validate vengono inserite automaticamente in coda in ordine di validazione.">
                    <EuiSwitch
                      label="Accoda automaticamente le pesate validate"
                      disabled={appLoading}
                      checked={appSettings.auto_enqueue_validated_weighings}
                      onChange={(e) => setAppSettings({ ...appSettings, auto_enqueue_validated_weighings: e.target.checked })}
                    />
                  </EuiFormRow>
                  <EuiFormRow label="Pesate archiviate: criterio" fullWidth>
                    <EuiSelect
                      fullWidth
                      isLoading={appLoading}
                      value={appSettings.archived_view_mode}
                      onChange={setApp('archived_view_mode')}
                      options={[
                        { value: 'days', text: 'Ultimi N giorni' },
                        { value: 'count', text: 'Ultime N pesate' },
                      ]}
                    />
                  </EuiFormRow>
                  {numberField('archived_view_limit', appSettings.archived_view_mode === 'count' ? 'Pesate archiviate da mostrare' : 'Giorni di archivio da mostrare', { step: 1, min: 0 })}
                  {numberField('audit_history_days', 'Conservazione storico azioni', { step: 1, min: 0, append: 'giorni' })}
                </EuiDescribedFormGroup>

                <EuiDescribedFormGroup fullWidth title={<h2>Vista pubblica</h2>} description="Comportamento della schermata pubblica mostrata sui TV.">
                  <EuiFormRow fullWidth helpText="La schermata pubblica ruota automaticamente tra le pagine dei clienti pronti al ritiro.">
                    <EuiSwitch
                      label="Carousel automatico ordini pronti"
                      disabled={appLoading}
                      checked={appSettings.public_queue_carousel_enabled}
                      onChange={(e) => setAppSettings({ ...appSettings, public_queue_carousel_enabled: e.target.checked })}
                    />
                  </EuiFormRow>
                  {numberField('public_queue_max_cards_per_page', 'Max clienti pronti per schermata', { step: 1, min: 1, max: 100, helpText: 'Valore massimo: la griglia si adatta mantenendo i QR leggibili da TV.' })}
                  {numberField('public_queue_carousel_seconds', 'Intervallo scorrimento', { step: 1, min: 1, max: 300, append: 's' })}
                </EuiDescribedFormGroup>
                <SaveBar isLoading={appSaving} label="Salva impostazioni operative" />
              </EuiForm>
            </EuiPanel>
          </>
        )}
      </EuiPageTemplate.Section>
    </>
  )
}

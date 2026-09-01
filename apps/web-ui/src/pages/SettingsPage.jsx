import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import {
  EuiPanel,
  EuiTitle,
  EuiText,
  EuiForm,
  EuiFormRow,
  EuiFieldText,
  EuiFieldNumber,
  EuiFieldPassword,
  EuiTextArea,
  EuiSwitch,
  EuiButton,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSpacer,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next';


const defaultSettings = {
  box_tare_kg: '5.500',
  single_box_weight_limit_kg: '150.000',
}

const defaultAppSettings = {
  mill_name: 'OilMill',
  mill_logo_url: '',
  mill_logo_file: null,
  clear_mill_logo: false,
  oidc_enabled: false,
  oidc_provider_url: '',
  oidc_client_id: '',
  oidc_client_secret: '',
  oidc_callback_url: '',
  oidc_login_redirect_url: '/',
  oidc_group_attribute: 'groups',
  oidc_scopes: 'openid email profile groups',
  oidc_role_map: JSON.stringify({
    superuser: ['superuser', 'super_user', 'platform_admin'],
    admin: ['admin', 'administrator', 'admins'],
    office: ['office', 'office_staff', 'staff'],
    tablet: ['tablet', 'tablet_operator', 'operator'],
    forklift: ['forklift', 'forklift_operator', 'mulettista'],
    viewer: ['viewer', 'read_only', 'readonly'],
  }, null, 2),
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
  auto_enqueue_validated_weighings: false,
  public_queue_carousel_enabled: true,
  public_queue_max_cards_per_page: '12',
  public_queue_carousel_seconds: '15',
  notification_email_enabled: false,
  notification_smtp_host: '',
  notification_smtp_port: '587',
  notification_smtp_username: '',
  notification_smtp_password: '',
  notification_smtp_use_tls: true,
  notification_from_email: '',
  notification_sms_enabled: false,
  notification_sms_webhook_url: '',
  notification_sms_auth_token: '',
  notification_sms_sender: '',
}

function getDefaultAutoCloseFullscreenViewsForRole(role) {
  return !['superuser', 'admin', 'office'].includes(role)
}

export default function SettingsPage({ user, refreshUser }) {
  const { t } = useTranslation()
  const isMillSettingsAdmin = ['superuser', 'admin', 'office'].includes(user?.role)
  const [settings, setSettings] = useState(defaultSettings)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [appSettings, setAppSettings] = useState(defaultAppSettings)
  const [appLoading, setAppLoading] = useState(true)
  const [appSaving, setAppSaving] = useState(false)
  const [appError, setAppError] = useState('')
  const [appSuccess, setAppSuccess] = useState('')
  const config = getApiConfig()

  const NOTIFICATION_TYPES = {
    'customer.created': 'Nuovo cliente',
    'customer.updated': 'Aggiornamento cliente',
    'weighing.created': 'Nuova pesata',
    'weighing.updated': 'Pesata aggiornata',
    'queue.created': 'Nuovo ticket in coda',
    'queue.updated': 'Aggiornamento ticket coda',
  }

  const [userPrefs, setUserPrefs] = useState(user?.notification_preferences || Object.keys(NOTIFICATION_TYPES))
  const [prefsSaving, setPrefsSaving] = useState(false)
  const [prefsError, setPrefsError] = useState('')
  const [prefsSuccess, setPrefsSuccess] = useState('')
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
    // initialize user prefs from server-side user object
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
      const response = await fetch(`${config.api.base}/weighing-settings/`, {
        credentials: 'include',
      })
      if (!response.ok) {
        throw new Error('Impossibile caricare le impostazioni.')
      }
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
      const response = await fetch(`${config.api.base}/app-settings/`, {
        credentials: 'include',
      })
      if (!response.ok) {
        throw new Error('Impossibile caricare le impostazioni app.')
      }
      const data = await response.json()
      setAppSettings({
        mill_name: data.mill_name || 'OilMill',
        mill_logo_url: data.mill_logo_url || '',
        mill_logo_file: null,
        clear_mill_logo: false,
        oidc_enabled: data.oidc_enabled,
        oidc_provider_url: data.oidc_provider_url || '',
        oidc_client_id: data.oidc_client_id || '',
        oidc_client_secret: data.oidc_client_secret || '',
        oidc_callback_url: data.oidc_callback_url || '',
        oidc_login_redirect_url: data.oidc_login_redirect_url || '/',
        oidc_group_attribute: data.oidc_group_attribute || 'groups',
        oidc_scopes: data.oidc_scopes || 'openid email profile groups',
        oidc_role_map: JSON.stringify(data.oidc_role_map || {}, null, 2),
        milling_due_days: data.milling_due_days?.toString() ?? '4',
        milling_capacity: data.milling_capacity?.toString() ?? '1',
        expected_weighing_to_queue_minutes: data.expected_weighing_to_queue_minutes?.toString() ?? '15.0',
        expected_queue_to_milling_minutes: data.expected_queue_to_milling_minutes?.toString() ?? '25.0',
        expected_milling_minutes: data.expected_milling_minutes?.toString() ?? '50.0',
        expected_kg_per_hour: data.expected_kg_per_hour?.toString() ?? '0.00',
        member_price_per_kg: data.member_price_per_kg?.toString() ?? '0.00',
        non_member_price_per_kg: data.non_member_price_per_kg?.toString() ?? '0.00',
        expected_kg_per_day: data.expected_kg_per_day?.toString() ?? '0.00',
        audit_history_days: data.audit_history_days?.toString() ?? '30',
        auto_enqueue_validated_weighings: !!data.auto_enqueue_validated_weighings,
        public_queue_carousel_enabled: data.public_queue_carousel_enabled !== false,
        public_queue_max_cards_per_page: data.public_queue_max_cards_per_page?.toString() ?? '12',
        public_queue_carousel_seconds: data.public_queue_carousel_seconds?.toString() ?? '15',
        notification_email_enabled: !!data.notification_email_enabled,
        notification_smtp_host: data.notification_smtp_host || '',
        notification_smtp_port: data.notification_smtp_port?.toString() ?? '587',
        notification_smtp_username: data.notification_smtp_username || '',
        notification_smtp_password: data.notification_smtp_password || '',
        notification_smtp_use_tls: data.notification_smtp_use_tls !== false,
        notification_from_email: data.notification_from_email || '',
        notification_sms_enabled: !!data.notification_sms_enabled,
        notification_sms_webhook_url: data.notification_sms_webhook_url || '',
        notification_sms_auth_token: data.notification_sms_auth_token || '',
        notification_sms_sender: data.notification_sms_sender || '',
      })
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
    setSuccess('')
    setSaving(true)

    try {
      // capture previous settings for undo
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
      setSuccess('Impostazioni salvate.')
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
    setAppSuccess('')
    setAppSaving(true)

    let parsedRoleMap = {}
    if (user?.role === 'superuser') {
      try {
        parsedRoleMap = JSON.parse(appSettings.oidc_role_map || '{}')
      } catch (err) {
        setAppError('Il campo mappa ruoli deve essere un JSON valido.')
        setAppSaving(false)
        return
      }
    }

    const payload = {
      mill_name: appSettings.mill_name || 'OilMill',
      milling_due_days: Number(appSettings.milling_due_days),
      milling_capacity: Number(appSettings.milling_capacity),
      expected_weighing_to_queue_minutes: Number(appSettings.expected_weighing_to_queue_minutes),
      expected_queue_to_milling_minutes: Number(appSettings.expected_queue_to_milling_minutes),
      expected_milling_minutes: Number(appSettings.expected_milling_minutes),
      expected_kg_per_hour: Number(appSettings.expected_kg_per_hour),
      expected_kg_per_day: Number(appSettings.expected_kg_per_day),
      member_price_per_kg: Number(appSettings.member_price_per_kg),
      non_member_price_per_kg: Number(appSettings.non_member_price_per_kg),
      audit_history_days: Number(appSettings.audit_history_days),
      auto_enqueue_validated_weighings: Boolean(appSettings.auto_enqueue_validated_weighings),
      public_queue_carousel_enabled: Boolean(appSettings.public_queue_carousel_enabled),
      public_queue_max_cards_per_page: Number(appSettings.public_queue_max_cards_per_page),
      public_queue_carousel_seconds: Number(appSettings.public_queue_carousel_seconds),
    }

    if (user?.role === 'superuser') {
      Object.assign(payload, {
        notification_email_enabled: appSettings.notification_email_enabled,
        notification_smtp_host: appSettings.notification_smtp_host,
        notification_smtp_port: Number(appSettings.notification_smtp_port),
        notification_smtp_username: appSettings.notification_smtp_username,
        notification_smtp_password: appSettings.notification_smtp_password,
        notification_smtp_use_tls: appSettings.notification_smtp_use_tls,
        notification_from_email: appSettings.notification_from_email,
        notification_sms_enabled: appSettings.notification_sms_enabled,
        notification_sms_webhook_url: appSettings.notification_sms_webhook_url,
        notification_sms_auth_token: appSettings.notification_sms_auth_token,
        notification_sms_sender: appSettings.notification_sms_sender,
        oidc_enabled: appSettings.oidc_enabled,
        oidc_provider_url: appSettings.oidc_provider_url,
        oidc_client_id: appSettings.oidc_client_id,
        oidc_client_secret: appSettings.oidc_client_secret,
        oidc_callback_url: appSettings.oidc_callback_url,
        oidc_login_redirect_url: appSettings.oidc_login_redirect_url,
        oidc_group_attribute: appSettings.oidc_group_attribute,
        oidc_scopes: appSettings.oidc_scopes,
        oidc_role_map: parsedRoleMap,
      })
    }

    try {
      // capture previous app settings for undo
      const prevResp = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      const prev = prevResp.ok ? await prevResp.json().catch(() => null) : null

      let response
      if (appSettings.mill_logo_file || appSettings.clear_mill_logo) {
        const formData = new FormData()
        Object.entries(payload).forEach(([key, value]) => {
          if (value !== undefined && value !== null) {
            formData.append(key, String(value))
          }
        })
        if (appSettings.mill_logo_file) {
          formData.append('mill_logo', appSettings.mill_logo_file)
        }
        if (appSettings.clear_mill_logo) {
          formData.append('clear_mill_logo', 'true')
        }
        const csrfToken = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1]
        response = await fetch(`${config.api.base}/app-settings/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: csrfToken ? { 'X-CSRFToken': decodeURIComponent(csrfToken) } : undefined,
          body: formData,
        })
      } else {
        response = await fetch(`${config.api.base}/app-settings/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify(payload),
        })
      }
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.detail || 'Impossibile salvare le impostazioni app.')
      }
      const data = await response.json()
      if (prev) {
        const undoBody = {
          milling_due_days: prev.milling_due_days,
          milling_capacity: prev.milling_capacity,
          expected_weighing_to_queue_minutes: prev.expected_weighing_to_queue_minutes,
          expected_queue_to_milling_minutes: prev.expected_queue_to_milling_minutes,
          expected_milling_minutes: prev.expected_milling_minutes,
          expected_kg_per_hour: prev.expected_kg_per_hour,
          expected_kg_per_day: prev.expected_kg_per_day,
          member_price_per_kg: prev.member_price_per_kg,
          non_member_price_per_kg: prev.non_member_price_per_kg,
          audit_history_days: prev.audit_history_days,
          auto_enqueue_validated_weighings: prev.auto_enqueue_validated_weighings,
          public_queue_carousel_enabled: prev.public_queue_carousel_enabled,
          public_queue_max_cards_per_page: prev.public_queue_max_cards_per_page,
          public_queue_carousel_seconds: prev.public_queue_carousel_seconds,
        }
        if (user?.role === 'superuser') {
          undoBody.notification_email_enabled = prev.notification_email_enabled
          undoBody.notification_smtp_host = prev.notification_smtp_host
          undoBody.notification_smtp_port = prev.notification_smtp_port
          undoBody.notification_smtp_username = prev.notification_smtp_username
          undoBody.notification_smtp_password = prev.notification_smtp_password
          undoBody.notification_smtp_use_tls = prev.notification_smtp_use_tls
          undoBody.notification_from_email = prev.notification_from_email
          undoBody.notification_sms_enabled = prev.notification_sms_enabled
          undoBody.notification_sms_webhook_url = prev.notification_sms_webhook_url
          undoBody.notification_sms_auth_token = prev.notification_sms_auth_token
          undoBody.notification_sms_sender = prev.notification_sms_sender
          undoBody.oidc_enabled = prev.oidc_enabled
          undoBody.oidc_provider_url = prev.oidc_provider_url
          undoBody.oidc_client_id = prev.oidc_client_id
          undoBody.oidc_client_secret = prev.oidc_client_secret
          undoBody.oidc_callback_url = prev.oidc_callback_url
          undoBody.oidc_login_redirect_url = prev.oidc_login_redirect_url
          undoBody.oidc_group_attribute = prev.oidc_group_attribute
          undoBody.oidc_scopes = prev.oidc_scopes
          undoBody.oidc_role_map = prev.oidc_role_map
        }
        undoStore.setLastAction({ type: 'appsettings_patch', page: 'settings', description: 'Ripristina impostazioni app', undo: { endpoint: '/app-settings/', method: 'PATCH', body: undoBody } })
      }
      setAppSettings({
        mill_name: data.mill_name || 'OilMill',
        mill_logo_url: data.mill_logo_url || '',
        mill_logo_file: null,
        clear_mill_logo: false,
        oidc_enabled: data.oidc_enabled,
        oidc_provider_url: data.oidc_provider_url || '',
        oidc_client_id: data.oidc_client_id || '',
        oidc_client_secret: data.oidc_client_secret || '',
        oidc_callback_url: data.oidc_callback_url || '/',
        oidc_login_redirect_url: data.oidc_login_redirect_url || '/',
        oidc_group_attribute: data.oidc_group_attribute || 'groups',
        oidc_scopes: data.oidc_scopes || 'openid email profile groups',
        oidc_role_map: JSON.stringify(data.oidc_role_map || {}, null, 2),
        milling_due_days: data.milling_due_days?.toString() ?? '4',
        milling_capacity: data.milling_capacity?.toString() ?? '1',
        expected_weighing_to_queue_minutes: data.expected_weighing_to_queue_minutes?.toString() ?? '15.0',
        expected_queue_to_milling_minutes: data.expected_queue_to_milling_minutes?.toString() ?? '25.0',
        expected_milling_minutes: data.expected_milling_minutes?.toString() ?? '50.0',
        expected_kg_per_hour: data.expected_kg_per_hour?.toString() ?? '0.00',
        member_price_per_kg: data.member_price_per_kg?.toString() ?? '0.00',
        non_member_price_per_kg: data.non_member_price_per_kg?.toString() ?? '0.00',
        expected_kg_per_day: data.expected_kg_per_day?.toString() ?? '0.00',
        audit_history_days: data.audit_history_days?.toString() ?? '30',
        auto_enqueue_validated_weighings: !!data.auto_enqueue_validated_weighings,
        public_queue_carousel_enabled: data.public_queue_carousel_enabled !== false,
        public_queue_max_cards_per_page: data.public_queue_max_cards_per_page?.toString() ?? '12',
        public_queue_carousel_seconds: data.public_queue_carousel_seconds?.toString() ?? '15',
        notification_email_enabled: !!data.notification_email_enabled,
        notification_smtp_host: data.notification_smtp_host || '',
        notification_smtp_port: data.notification_smtp_port?.toString() ?? '587',
        notification_smtp_username: data.notification_smtp_username || '',
        notification_smtp_password: data.notification_smtp_password || '',
        notification_smtp_use_tls: data.notification_smtp_use_tls !== false,
        notification_from_email: data.notification_from_email || '',
        notification_sms_enabled: !!data.notification_sms_enabled,
        notification_sms_webhook_url: data.notification_sms_webhook_url || '',
        notification_sms_auth_token: data.notification_sms_auth_token || '',
        notification_sms_sender: data.notification_sms_sender || '',
      })
      window.dispatchEvent(new CustomEvent('oilmill:refresh-branding'))
      setAppSuccess('Impostazioni app salvate.')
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
    setPrefsSuccess('')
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
      setPrefsSuccess('Preferenze salvate')
      if (typeof refreshUser === 'function') {
        await refreshUser()
      }
    } catch (err) {
      console.error(err)
      setPrefsError(err.message || 'Errore durante il salvataggio')
    } finally {
      setPrefsSaving(false)
    }
  }

  return (
    <div style={{ width: '100%', maxWidth: '1280px', display: 'grid', gap: '2rem' }}>
      {isMillSettingsAdmin && (
        <>
          <EuiTitle size="m"><h1>Impostazioni frantoio (pesate)</h1></EuiTitle>

          {loading ? (
            <EuiText><p>{t('settings.loading')}</p></EuiText>
          ) : (
            <EuiForm component="form" onSubmit={handleSave} style={{ width: '100%' }}>
              {error && (
                <>
                  <EuiCallOut color="danger" title={error} />
                  <EuiSpacer size="m" />
                </>
              )}

              {success && (
                <>
                  <EuiCallOut color="success" title={success} />
                  <EuiSpacer size="m" />
                </>
              )}

              <EuiPanel paddingSize="m" hasBorder>
                <EuiFlexGroup wrap gutterSize="m">
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Tara per cassone (kg)">
                      <EuiFieldNumber
                        step={0.001}
                        min={0}
                        value={settings.box_tare_kg}
                        onChange={(e) => setSettings({ ...settings, box_tare_kg: e.target.value })}
                      />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Limite peso per valutare 1 solo cassone (kg)">
                      <EuiFieldNumber
                        step={0.001}
                        min={0}
                        value={settings.single_box_weight_limit_kg}
                        onChange={(e) => setSettings({ ...settings, single_box_weight_limit_kg: e.target.value })}
                      />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: '100%' }}>
                    <EuiText size="s" color="subdued">
                      <p>
                        Queste impostazioni definiscono come calcolare la tara quando le pesate arrivano senza tara rimossa.
                        Se il peso lordo è inferiore al limite, viene usata una sola tara di cassone. Per pesi maggiori, viene calcolato il numero di cassoni necessari.
                      </p>
                    </EuiText>
                  </EuiFlexItem>
                </EuiFlexGroup>
              </EuiPanel>

              <EuiSpacer size="m" />
              <EuiButton type="submit" fill isLoading={saving}>Salva impostazioni</EuiButton>
            </EuiForm>
          )}
        </>
      )}
      <div style={{ marginTop: '2rem' }}>
        <EuiTitle size="m"><h1>Impostazioni App (per utente)</h1></EuiTitle>
        <EuiSpacer size="m" />
        <EuiForm component="form" onSubmit={handleSaveUserPrefs} style={{ width: '100%' }}>
          {prefsError && (
            <>
              <EuiCallOut color="danger" title={prefsError} />
              <EuiSpacer size="m" />
            </>
          )}
          {prefsSuccess && (
            <>
              <EuiCallOut color="success" title={prefsSuccess} />
              <EuiSpacer size="m" />
            </>
          )}
          <EuiPanel paddingSize="m" hasBorder>
            <EuiFlexGroup wrap gutterSize="l">
              <EuiFlexItem css={{ minWidth: 320 }}>
                <EuiSwitch
                  label="Auto-close su viste tablet/pubbliche"
                  checked={autoCloseFullscreenViews}
                  onChange={(e) => setAutoCloseFullscreenViews(e.target.checked)}
                />
                <EuiSpacer size="xs" />
                <EuiText size="s" color="subdued">
                  Quando attivo, aprendo viste come tablet clienti o vista pubblica l'interfaccia passa automaticamente in modalità fullscreen.
                </EuiText>
              </EuiFlexItem>

              <EuiFlexItem css={{ minWidth: 320 }}>
                <EuiText size="s"><strong>Notifiche utente</strong></EuiText>
                <EuiSpacer size="s" />
                <EuiFlexGroup direction="column" gutterSize="s">
                  {Object.entries(NOTIFICATION_TYPES).map(([type, label]) => (
                    <EuiFlexItem key={type}>
                      <EuiSwitch
                        compressed
                        label={label}
                        checked={userPrefs.includes(type)}
                        onChange={() => setUserPrefs((prev) => prev.includes(type) ? prev.filter((p) => p !== type) : [...prev, type])}
                      />
                    </EuiFlexItem>
                  ))}
                </EuiFlexGroup>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiPanel>
          <EuiSpacer size="m" />
          <EuiButton type="submit" fill isLoading={prefsSaving}>Salva preferenze</EuiButton>
        </EuiForm>
      </div>
      {isMillSettingsAdmin && (
        <div style={{ marginTop: '2rem' }}>
          <EuiTitle size="m"><h1>Impostazioni frantoio operative</h1></EuiTitle>
          <EuiSpacer size="m" />

          {appLoading ? (
            <EuiText><p>{t('settings.op_loading')}</p></EuiText>
          ) : (
            <EuiForm component="form" onSubmit={handleAppSave} style={{ width: '100%' }}>
              {appError && (
                <>
                  <EuiCallOut color="danger" title={appError} />
                  <EuiSpacer size="m" />
                </>
              )}

              {appSuccess && (
                <>
                  <EuiCallOut color="success" title={appSuccess} />
                  <EuiSpacer size="m" />
                </>
              )}

              <EuiPanel paddingSize="m" hasBorder>
                <EuiFlexGroup wrap gutterSize="m">
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Giorni di scadenza molitura">
                      <EuiFieldNumber min={0} value={appSettings.milling_due_days} onChange={(e) => setAppSettings({ ...appSettings, milling_due_days: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Capacità molitura simultanea">
                      <EuiFieldNumber min={1} value={appSettings.milling_capacity} onChange={(e) => setAppSettings({ ...appSettings, milling_capacity: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Atteso: pesata → coda (min)">
                      <EuiFieldNumber step={0.1} min={0} value={appSettings.expected_weighing_to_queue_minutes} onChange={(e) => setAppSettings({ ...appSettings, expected_weighing_to_queue_minutes: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Atteso: coda → molitura (min)">
                      <EuiFieldNumber step={0.1} min={0} value={appSettings.expected_queue_to_milling_minutes} onChange={(e) => setAppSettings({ ...appSettings, expected_queue_to_milling_minutes: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Atteso: durata molitura (min)">
                      <EuiFieldNumber step={0.1} min={0} value={appSettings.expected_milling_minutes} onChange={(e) => setAppSettings({ ...appSettings, expected_milling_minutes: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Atteso: kg/h moliti">
                      <EuiFieldNumber step={0.01} min={0} value={appSettings.expected_kg_per_hour} onChange={(e) => setAppSettings({ ...appSettings, expected_kg_per_hour: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Prezzo membro (€ / kg)">
                      <EuiFieldNumber step={0.01} min={0} value={appSettings.member_price_per_kg} onChange={(e) => setAppSettings({ ...appSettings, member_price_per_kg: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Prezzo non socio (€ / kg)">
                      <EuiFieldNumber step={0.01} min={0} value={appSettings.non_member_price_per_kg} onChange={(e) => setAppSettings({ ...appSettings, non_member_price_per_kg: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Atteso: kg/giorno moliti">
                      <EuiFieldNumber step={0.01} min={0} value={appSettings.expected_kg_per_day} onChange={(e) => setAppSettings({ ...appSettings, expected_kg_per_day: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow label="Giorni di conservazione storico azioni">
                      <EuiFieldNumber step={1} min={0} value={appSettings.audit_history_days} onChange={(e) => setAppSettings({ ...appSettings, audit_history_days: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiSwitch
                      label="Enqueue pesate validate automaticamente"
                      checked={appSettings.auto_enqueue_validated_weighings}
                      onChange={(e) => setAppSettings({ ...appSettings, auto_enqueue_validated_weighings: e.target.checked })}
                    />
                    <EuiSpacer size="xs" />
                    <EuiText size="s" color="subdued">
                      Quando attivo, le pesate validate vengono inserite automaticamente in coda in ordine di validazione.
                    </EuiText>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiSwitch
                      label="Carousel automatico ordini pronti (vista pubblica)"
                      checked={appSettings.public_queue_carousel_enabled}
                      onChange={(e) => setAppSettings({ ...appSettings, public_queue_carousel_enabled: e.target.checked })}
                    />
                    <EuiSpacer size="xs" />
                    <EuiText size="s" color="subdued">
                      La schermata pubblica ruota automaticamente tra le pagine dei clienti pronti al ritiro.
                    </EuiText>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 260 }}>
                    <EuiFormRow
                      label="Max clienti pronti per schermata"
                      helpText="Il layout usa una griglia adattiva: il valore impostato e un massimo, rispettando dimensione minima QR per scansione da TV."
                    >
                      <EuiFieldNumber step={1} min={1} max={100} value={appSettings.public_queue_max_cards_per_page} onChange={(e) => setAppSettings({ ...appSettings, public_queue_max_cards_per_page: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: '100%' }}>
                    <EuiFormRow
                      label="Tempo di scorrimento automatico public view (secondi)"
                      helpText="Disponibile per administrator e superuser: controlla ogni quanti secondi la vista pubblica avanza automaticamente."
                    >
                      <EuiFieldNumber step={1} min={1} max={300} value={appSettings.public_queue_carousel_seconds} onChange={(e) => setAppSettings({ ...appSettings, public_queue_carousel_seconds: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>

                  <EuiFlexItem css={{ minWidth: '100%' }}>
                    <EuiText size="s" color="subdued">
                      <p>Questi valori vengono usati come base per le stime operative e possono essere sovrascritti manualmente da amministratori e staff d'ufficio.</p>
                    </EuiText>
                  </EuiFlexItem>
                </EuiFlexGroup>
              </EuiPanel>

              {user?.role === 'superuser' && (
                <>
                  <EuiSpacer size="m" />
                  <EuiPanel color="primary" paddingSize="m" hasBorder>
                    <EuiTitle size="s"><h2>OAuth / SSO</h2></EuiTitle>
                    <EuiText size="s" color="subdued"><p>Configurazione riservata al superuser. Gli addetti all'ufficio gestiscono solo le impostazioni operative.</p></EuiText>
                    <EuiSpacer size="m" />
                    <EuiFlexGroup wrap gutterSize="m">
                      <EuiFlexItem css={{ minWidth: '100%' }}>
                        <EuiSwitch
                          label="Abilita accesso OAuth / SSO"
                          checked={appSettings.oidc_enabled}
                          onChange={(e) => setAppSettings({ ...appSettings, oidc_enabled: e.target.checked })}
                        />
                      </EuiFlexItem>
                      {[
                        ['oidc_provider_url', 'URL provider'],
                        ['oidc_client_id', 'Client ID'],
                        ['oidc_client_secret', 'Client secret'],
                        ['oidc_callback_url', 'URL callback'],
                        ['oidc_login_redirect_url', 'Redirect dopo login'],
                        ['oidc_group_attribute', 'Attributo gruppi'],
                        ['oidc_scopes', 'Scopes'],
                      ].map(([field, label]) => (
                        <EuiFlexItem key={field} css={{ minWidth: 260 }}>
                          <EuiFormRow label={label}>
                            {field === 'oidc_client_secret' ? (
                              <EuiFieldPassword type="dual" value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} />
                            ) : (
                              <EuiFieldText value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} />
                            )}
                          </EuiFormRow>
                        </EuiFlexItem>
                      ))}
                      <EuiFlexItem css={{ minWidth: '100%' }}>
                        <EuiFormRow label="Mappa ruoli (JSON)">
                          <EuiTextArea rows={7} css={{ fontFamily: 'monospace' }} value={appSettings.oidc_role_map} onChange={(e) => setAppSettings({ ...appSettings, oidc_role_map: e.target.value })} />
                        </EuiFormRow>
                      </EuiFlexItem>
                    </EuiFlexGroup>
                  </EuiPanel>
                </>
              )}

              {user?.role === 'superuser' && (
                <>
                  <EuiSpacer size="m" />
                  <EuiPanel color="success" paddingSize="m" hasBorder>
                    <EuiTitle size="s"><h2>Notifiche cliente</h2></EuiTitle>
                    <EuiText size="s" color="subdued"><p>Configura i canali usati per gli invii manuali dalla coda.</p></EuiText>
                    <EuiSpacer size="m" />
                    <EuiFlexGroup wrap gutterSize="m">
                      <EuiFlexItem css={{ minWidth: 240 }}>
                        <EuiSwitch label="Abilita email" checked={appSettings.notification_email_enabled} onChange={(e) => setAppSettings({ ...appSettings, notification_email_enabled: e.target.checked })} />
                      </EuiFlexItem>
                      <EuiFlexItem css={{ minWidth: 240 }}>
                        <EuiSwitch label="Abilita SMS" checked={appSettings.notification_sms_enabled} onChange={(e) => setAppSettings({ ...appSettings, notification_sms_enabled: e.target.checked })} />
                      </EuiFlexItem>
                      {[
                        ['notification_smtp_host', 'SMTP host'],
                        ['notification_smtp_port', 'SMTP porta'],
                        ['notification_smtp_username', 'SMTP username'],
                        ['notification_smtp_password', 'SMTP password'],
                        ['notification_from_email', 'Email mittente'],
                        ['notification_sms_webhook_url', 'SMS webhook URL'],
                        ['notification_sms_auth_token', 'SMS auth token'],
                        ['notification_sms_sender', 'SMS mittente'],
                      ].map(([field, label]) => {
                        const isSecret = field.includes('password') || field.includes('auth_token')
                        const isPort = field.includes('port')
                        return (
                          <EuiFlexItem key={field} css={{ minWidth: 240 }}>
                            <EuiFormRow label={label}>
                              {isSecret ? (
                                <EuiFieldPassword type="dual" value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} />
                              ) : isPort ? (
                                <EuiFieldNumber value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} />
                              ) : (
                                <EuiFieldText value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} />
                              )}
                            </EuiFormRow>
                          </EuiFlexItem>
                        )
                      })}
                      <EuiFlexItem css={{ minWidth: '100%' }}>
                        <EuiSwitch label="SMTP TLS" checked={appSettings.notification_smtp_use_tls} onChange={(e) => setAppSettings({ ...appSettings, notification_smtp_use_tls: e.target.checked })} />
                      </EuiFlexItem>
                    </EuiFlexGroup>
                  </EuiPanel>
                </>
              )}

              <EuiSpacer size="m" />
              <EuiButton type="submit" fill isLoading={appSaving}>Salva impostazioni</EuiButton>
            </EuiForm>
          )}
        </div>
      )}
    </div>
  )
}

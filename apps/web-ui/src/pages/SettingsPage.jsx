import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'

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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Impostazioni frantoio (pesate)</h1>
          </div>

          {loading ? (
            <div>{t('settings.loading')}</div>
          ) : (
            <form onSubmit={handleSave} style={{ width: '100%', display: 'grid', gap: '1rem' }}>
              {error && (
                <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '10px', padding: '0.9rem' }}>
                  {error}
                </div>
              )}

              {success && (
                <div style={{ backgroundColor: '#d1fae5', color: '#064e3b', borderRadius: '10px', padding: '0.9rem' }}>
                  {success}
                </div>
              )}

              <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Tara per cassone (kg)</label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={settings.box_tare_kg}
                      onChange={(e) => setSettings({ ...settings, box_tare_kg: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>
                      Limite peso per valutare 1 solo cassone (kg)
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={settings.single_box_weight_limit_kg}
                      onChange={(e) => setSettings({ ...settings, single_box_weight_limit_kg: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: '1.6', gridColumn: '1 / -1' }}>
                    Queste impostazioni definiscono come calcolare la tara quando le pesate arrivano senza tara rimossa.
                    Se il peso lordo è inferiore al limite, viene usata una sola tara di cassone. Per pesi maggiori, viene calcolato il numero di cassoni necessari.
                  </p>
                </div>
              </div>

              <button type="submit" disabled={saving}
                style={{ width: 'fit-content', backgroundColor: 'var(--color-terracotta)', color: '#fff', border: 'none', borderRadius: '10px', padding: '0.85rem 1.4rem', cursor: saving ? 'wait' : 'pointer', fontWeight: 700 }}>
                {saving ? 'Salvataggio...' : 'Salva impostazioni'}
              </button>
            </form>
          )}
        </>
      )}
      <div style={{ marginTop: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Impostazioni App (per utente)</h1>
        </div>
        <form onSubmit={handleSaveUserPrefs} style={{ width: '100%' }}>
          {prefsError && (
            <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '10px', padding: '0.9rem' }}>{prefsError}</div>
          )}
          {prefsSuccess && (
            <div style={{ backgroundColor: '#d1fae5', color: '#064e3b', borderRadius: '10px', padding: '0.9rem' }}>{prefsSuccess}</div>
          )}
          <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
            <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
              <div style={{ display: 'grid', gap: '0.35rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontWeight: 700 }}>
                  <input
                    type='checkbox'
                    checked={autoCloseFullscreenViews}
                    onChange={(e) => setAutoCloseFullscreenViews(e.target.checked)}
                  />
                  Auto-close su viste tablet/pubbliche
                </label>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  Quando attivo, aprendo viste come tablet clienti o vista pubblica l'interfaccia passa automaticamente in modalità fullscreen.
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border-soft)', paddingTop: '0.85rem' }}>
                <div style={{ fontWeight: 700, marginBottom: '0.55rem' }}>Notifiche utente</div>
                <div style={{ display: 'grid', gap: '0.5rem' }}>
              {Object.entries(NOTIFICATION_TYPES).map(([type, label]) => (
                <label key={type} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <input type="checkbox" checked={userPrefs.includes(type)} onChange={() => setUserPrefs((prev) => prev.includes(type) ? prev.filter((p) => p !== type) : [...prev, type])} />
                  <span>{label}</span>
                </label>
              ))}
                </div>
              </div>
            </div>
          </div>
          <div style={{ marginTop: '0.75rem' }}>
            <button type="submit" disabled={prefsSaving} style={{ backgroundColor: 'var(--color-terracotta)', color: '#fff', border: 'none', borderRadius: '10px', padding: '0.6rem 1rem', cursor: prefsSaving ? 'wait' : 'pointer' }}>{prefsSaving ? 'Salvataggio...' : 'Salva preferenze'}</button>
          </div>
        </form>
      </div>
      {isMillSettingsAdmin && (
        <div style={{ marginTop: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Impostazioni frantoio operative</h1>
          </div>

          {appLoading ? (
            <div>{t('settings.op_loading')}</div>
          ) : (
            <form onSubmit={handleAppSave} style={{ width: '100%', display: 'grid', gap: '1rem' }}>
              {appError && (
                <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '10px', padding: '0.9rem' }}>
                  {appError}
                </div>
              )}

              {appSuccess && (
                <div style={{ backgroundColor: '#d1fae5', color: '#064e3b', borderRadius: '10px', padding: '0.9rem' }}>
                  {appSuccess}
                </div>
              )}

              <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
                <div style={{ display: 'grid', gap: '1rem' }}>
                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Giorni di scadenza molitura</label>
                      <input
                        type="number"
                        min="0"
                        value={appSettings.milling_due_days}
                        onChange={(e) => setAppSettings({ ...appSettings, milling_due_days: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Capacità molitura simultanea</label>
                      <input
                        type="number"
                        min="1"
                        value={appSettings.milling_capacity}
                        onChange={(e) => setAppSettings({ ...appSettings, milling_capacity: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Atteso: pesata → coda (min)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={appSettings.expected_weighing_to_queue_minutes}
                        onChange={(e) => setAppSettings({ ...appSettings, expected_weighing_to_queue_minutes: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Atteso: coda → molitura (min)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={appSettings.expected_queue_to_milling_minutes}
                        onChange={(e) => setAppSettings({ ...appSettings, expected_queue_to_milling_minutes: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Atteso: durata molitura (min)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={appSettings.expected_milling_minutes}
                        onChange={(e) => setAppSettings({ ...appSettings, expected_milling_minutes: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Atteso: kg/h moliti</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={appSettings.expected_kg_per_hour}
                        onChange={(e) => setAppSettings({ ...appSettings, expected_kg_per_hour: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Prezzo membro (€ / kg)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={appSettings.member_price_per_kg}
                        onChange={(e) => setAppSettings({ ...appSettings, member_price_per_kg: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Prezzo non socio (€ / kg)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={appSettings.non_member_price_per_kg}
                        onChange={(e) => setAppSettings({ ...appSettings, non_member_price_per_kg: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Atteso: kg/giorno moliti</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={appSettings.expected_kg_per_day}
                      onChange={(e) => setAppSettings({ ...appSettings, expected_kg_per_day: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Giorni di conservazione storico azioni</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={appSettings.audit_history_days}
                        onChange={(e) => setAppSettings({ ...appSettings, audit_history_days: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                    <div style={{ display: 'grid', gap: '0.4rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontWeight: 700, marginBottom: '0.35rem' }}>
                        <input
                          type="checkbox"
                          checked={appSettings.auto_enqueue_validated_weighings}
                          onChange={(e) => setAppSettings({ ...appSettings, auto_enqueue_validated_weighings: e.target.checked })}
                        />
                        Enqueue pesate validate automaticamente
                      </label>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Quando attivo, le pesate validate vengono inserite automaticamente in coda in ordine di validazione.
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div style={{ display: 'grid', gap: '0.4rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontWeight: 700, marginBottom: '0.35rem' }}>
                        <input
                          type="checkbox"
                          checked={appSettings.public_queue_carousel_enabled}
                          onChange={(e) => setAppSettings({ ...appSettings, public_queue_carousel_enabled: e.target.checked })}
                        />
                        Carousel automatico ordini pronti (vista pubblica)
                      </label>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        La schermata pubblica ruota automaticamente tra le pagine dei clienti pronti al ritiro.
                      </div>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Max clienti pronti per schermata</label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        max="100"
                        value={appSettings.public_queue_max_cards_per_page}
                        onChange={(e) => setAppSettings({ ...appSettings, public_queue_max_cards_per_page: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
                        Il layout usa una griglia adattiva: il valore impostato e un massimo, rispettando dimensione minima QR per scansione da TV.
                      </div>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Tempo di scorrimento automatico public view (secondi)</label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      max="300"
                      value={appSettings.public_queue_carousel_seconds}
                      onChange={(e) => setAppSettings({ ...appSettings, public_queue_carousel_seconds: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
                      Disponibile per administrator e superuser: controlla ogni quanti secondi la vista pubblica avanza automaticamente.
                    </div>
                  </div>

                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: '1.6' }}>
                    Questi valori vengono usati come base per le stime operative e possono essere sovrascritti manualmente da amministratori e staff d'ufficio.
                  </p>
                </div>
              </div>

              {user?.role === 'superuser' && (
                <section style={{ backgroundColor: '#fffaf0', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.15rem' }}>OAuth / SSO</h2>
                  <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    Configurazione riservata al superuser. Gli addetti all'ufficio gestiscono solo le impostazioni operative.
                  </p>
                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700, gridColumn: '1 / -1' }}>
                      <input type='checkbox' checked={appSettings.oidc_enabled} onChange={(e) => setAppSettings({ ...appSettings, oidc_enabled: e.target.checked })} />
                      Abilita accesso OAuth / SSO
                    </label>
                    {[
                      ['oidc_provider_url', 'URL provider'],
                      ['oidc_client_id', 'Client ID'],
                      ['oidc_client_secret', 'Client secret'],
                      ['oidc_callback_url', 'URL callback'],
                      ['oidc_login_redirect_url', 'Redirect dopo login'],
                      ['oidc_group_attribute', 'Attributo gruppi'],
                      ['oidc_scopes', 'Scopes'],
                    ].map(([field, label]) => (
                      <label key={field} style={{ display: 'grid', gap: '0.3rem', fontWeight: 700 }}>
                        {label}
                        <input type={field === 'oidc_client_secret' ? 'password' : 'text'} value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '0.65rem', borderRadius: '8px', border: '1px solid var(--border-soft)' }} />
                      </label>
                    ))}
                    <label style={{ display: 'grid', gap: '0.3rem', fontWeight: 700, gridColumn: '1 / -1' }}>
                      Mappa ruoli (JSON)
                      <textarea rows='7' value={appSettings.oidc_role_map} onChange={(e) => setAppSettings({ ...appSettings, oidc_role_map: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '0.65rem', borderRadius: '8px', border: '1px solid var(--border-soft)', fontFamily: 'monospace' }} />
                    </label>
                  </div>
                </section>
              )}

              {user?.role === 'superuser' && (
                <section style={{ backgroundColor: '#f0fdf4', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
                  <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.15rem' }}>Notifiche cliente</h2>
                  <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Configura i canali usati per gli invii manuali dalla coda.</p>
                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700 }}><input type='checkbox' checked={appSettings.notification_email_enabled} onChange={(e) => setAppSettings({ ...appSettings, notification_email_enabled: e.target.checked })} /> Abilita email</label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700 }}><input type='checkbox' checked={appSettings.notification_sms_enabled} onChange={(e) => setAppSettings({ ...appSettings, notification_sms_enabled: e.target.checked })} /> Abilita SMS</label>
                    {[
                      ['notification_smtp_host', 'SMTP host'],
                      ['notification_smtp_port', 'SMTP porta'],
                      ['notification_smtp_username', 'SMTP username'],
                      ['notification_smtp_password', 'SMTP password'],
                      ['notification_from_email', 'Email mittente'],
                      ['notification_sms_webhook_url', 'SMS webhook URL'],
                      ['notification_sms_auth_token', 'SMS auth token'],
                      ['notification_sms_sender', 'SMS mittente'],
                    ].map(([field, label]) => (
                      <label key={field} style={{ display: 'grid', gap: '0.3rem', fontWeight: 700 }}>{label}<input type={field.includes('password') || field.includes('auth_token') ? 'password' : field.includes('port') ? 'number' : 'text'} value={appSettings[field]} onChange={(e) => setAppSettings({ ...appSettings, [field]: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '0.65rem', borderRadius: '8px', border: '1px solid var(--border-soft)' }} /></label>
                    ))}
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 700 }}><input type='checkbox' checked={appSettings.notification_smtp_use_tls} onChange={(e) => setAppSettings({ ...appSettings, notification_smtp_use_tls: e.target.checked })} /> SMTP TLS</label>
                  </div>
                </section>
              )}

              <button type="submit" disabled={appSaving}
                style={{ width: 'fit-content', backgroundColor: 'var(--color-marrone)', color: '#fff', border: 'none', borderRadius: '10px', padding: '0.85rem 1.4rem', cursor: appSaving ? 'wait' : 'pointer', fontWeight: 700 }}>
                {appSaving ? 'Salvataggio...' : 'Salva impostazioni'}
              </button>
            </form>
          )}
        </div>
      )}
      <div style={{ height: '1px' }} aria-hidden="true" />
    </div>
  )
}

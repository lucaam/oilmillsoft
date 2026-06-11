import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

const defaultSettings = {
  box_tare_kg: '5.500',
  single_box_weight_limit_kg: '150.000',
}

const defaultAppSettings = {
  oidc_enabled: false,
  oidc_provider_url: '',
  oidc_client_id: '',
  oidc_client_secret: '',
  oidc_callback_url: '',
  oidc_login_redirect_url: '/',
  oidc_group_attribute: 'groups',
  oidc_scopes: 'openid email profile groups',
  oidc_role_map: JSON.stringify({
    admin: ['admin', 'administrator', 'admins'],
    office: ['office', 'office_staff', 'staff'],
    tablet: ['tablet', 'tablet_operator', 'operator'],
    viewer: ['viewer', 'read_only', 'readonly'],
  }, null, 2),
  milling_due_days: '4',
  milling_capacity: '1',
  expected_weighing_to_queue_minutes: '15.0',
  expected_queue_to_milling_minutes: '25.0',
  expected_milling_minutes: '50.0',
  expected_kg_per_hour: '0.00',
  expected_kg_per_day: '0.00',
}

export default function SettingsPage({ user }) {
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

  useEffect(() => {
    fetchSettings()
    fetchAppSettings()
  }, [])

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
        expected_kg_per_day: data.expected_kg_per_day?.toString() ?? '0.00',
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
    if (user?.role === 'admin') {
      try {
        parsedRoleMap = JSON.parse(appSettings.oidc_role_map || '{}')
      } catch (err) {
        setAppError('Il campo mappa ruoli deve essere un JSON valido.')
        setAppSaving(false)
        return
      }
    }

    const payload = {
      milling_due_days: Number(appSettings.milling_due_days),
      milling_capacity: Number(appSettings.milling_capacity),
      expected_weighing_to_queue_minutes: Number(appSettings.expected_weighing_to_queue_minutes),
      expected_queue_to_milling_minutes: Number(appSettings.expected_queue_to_milling_minutes),
      expected_milling_minutes: Number(appSettings.expected_milling_minutes),
      expected_kg_per_hour: Number(appSettings.expected_kg_per_hour),
      expected_kg_per_day: Number(appSettings.expected_kg_per_day),
    }

    if (user?.role === 'admin') {
      Object.assign(payload, {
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
      setAppSettings({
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
        expected_kg_per_day: data.expected_kg_per_day?.toString() ?? '0.00',
      })
      setAppSuccess('Impostazioni app salvate.')
    } catch (err) {
      console.error(err)
      setAppError(err.message || 'Errore durante il salvataggio.')
    } finally {
      setAppSaving(false)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Impostazioni pesate</h1>
      </div>

      {loading ? (
        <div>Caricamento impostazioni...</div>
      ) : (
        <form onSubmit={handleSave} style={{ maxWidth: '600px', display: 'grid', gap: '1rem' }}>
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
            <div style={{ display: 'grid', gap: '0.75rem' }}>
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

              <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: '1.6' }}>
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
      {(user?.role === 'admin' || user?.role === 'office') && (
        <div style={{ marginTop: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Impostazioni operative</h1>
          </div>

          {appLoading ? (
            <div>Caricamento impostazioni operative...</div>
          ) : (
            <form onSubmit={handleAppSave} style={{ maxWidth: '700px', display: 'grid', gap: '1rem' }}>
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

                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: '1.6' }}>
                    Questi valori vengono usati come base per le stime operative e possono essere sovrascritti manualmente da amministratori e staff d'ufficio.
                  </p>
                </div>
              </div>

              <button type="submit" disabled={appSaving}
                style={{ width: 'fit-content', backgroundColor: 'var(--color-marrone)', color: '#fff', border: 'none', borderRadius: '10px', padding: '0.85rem 1.4rem', cursor: appSaving ? 'wait' : 'pointer', fontWeight: 700 }}>
                {appSaving ? 'Salvataggio...' : 'Salva impostazioni'}
              </button>
            </form>
          )}
        </div>
      )}

      {user?.role === 'admin' && (
        <div style={{ marginTop: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
            <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Impostazioni SSO / OAuth</h1>
          </div>

          {appLoading ? (
            <div>Caricamento impostazioni SSO...</div>
          ) : (
            <form onSubmit={handleAppSave} style={{ maxWidth: '700px', display: 'grid', gap: '1rem' }}>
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
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <input
                      type="checkbox"
                      checked={appSettings.oidc_enabled}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_enabled: e.target.checked })}
                    />
                    Abilita login SSO / OAuth
                  </label>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Provider URL (discovery endpoint)</label>
                    <input
                      type="url"
                      value={appSettings.oidc_provider_url}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_provider_url: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Client ID</label>
                      <input
                        value={appSettings.oidc_client_id}
                        onChange={(e) => setAppSettings({ ...appSettings, oidc_client_id: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Client Secret</label>
                      <input
                        type="password"
                        value={appSettings.oidc_client_secret}
                        onChange={(e) => setAppSettings({ ...appSettings, oidc_client_secret: e.target.value })}
                        style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Callback URL</label>
                    <input
                      type="url"
                      value={appSettings.oidc_callback_url}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_callback_url: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Redirect dopo login</label>
                    <input
                      value={appSettings.oidc_login_redirect_url}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_login_redirect_url: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Claim gruppo</label>
                    <input
                      value={appSettings.oidc_group_attribute}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_group_attribute: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Scope</label>
                    <input
                      value={appSettings.oidc_scopes}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_scopes: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontWeight: 700, marginBottom: '0.35rem' }}>Mappa gruppi → ruoli</label>
                    <textarea
                      value={appSettings.oidc_role_map}
                      rows={8}
                      onChange={(e) => setAppSettings({ ...appSettings, oidc_role_map: e.target.value })}
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)', fontFamily: 'monospace' }}
                    />
                  </div>
                </div>
              </div>

              <button type="submit" disabled={appSaving}
                style={{ width: 'fit-content', backgroundColor: 'var(--color-marrone)', color: '#fff', border: 'none', borderRadius: '10px', padding: '0.85rem 1.4rem', cursor: appSaving ? 'wait' : 'pointer', fontWeight: 700 }}>
                {appSaving ? 'Salvataggio...' : 'Salva impostazioni'}
              </button>
              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const resp = await fetch(`${config.api.base}/app-settings/sync/`, {
                        method: 'POST',
                        credentials: 'include',
                        headers: getJsonHeaders({ includeCsrf: true }),
                      })
                      if (!resp.ok) {
                        const err = await resp.json().catch(() => ({}))
                        throw new Error(err.detail || 'Errore avviando la sincronizzazione')
                      }
                      const data = await resp.json()
                      alert('Sincronizzazione avviata: ' + (data.task_id || JSON.stringify(data)))
                    } catch (err) {
                      console.error(err)
                      alert(err.message || 'Errore durante la sincronizzazione')
                    }
                  }}
                  style={{ marginLeft: '0.5rem', backgroundColor: 'var(--surface-panel)', color: 'var(--text-primary)', border: '1px solid var(--border-soft)', borderRadius: '10px', padding: '0.6rem 1rem', cursor: 'pointer' }}
                >
                  Esegui sincronizzazione gruppi ora
                </button>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  )
}

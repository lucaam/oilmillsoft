import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

const TRANSPORT_LABELS = {
  tcp_listen: 'TCP Server — la bilancia si connette al software (push)',
  tcp_connect: 'TCP Client — il software si connette alla bilancia (pull)',
  serial: 'Porta seriale',
}

const defaultScale = {
  transport_mode: 'tcp_listen',
  scale_host: '',
  scale_port: '9001',
  listen_host: '0.0.0.0',
  serial_port: '',
  baudrate: '9600',
  parity: 'N',
  data_bits: '8',
  stop_bits: '1',
  scale_command: 'RALL',
  only_stable: true,
  duplicate_window_seconds: '3',
}

const defaultOidc = {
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
}

const card = {
  backgroundColor: 'var(--surface-panel)',
  border: '1px solid var(--border-soft)',
  borderRadius: '12px',
  padding: '1rem',
}

const labelStyle = { display: 'block', fontWeight: 700, marginBottom: '0.35rem' }
const inputStyle = { width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)', boxSizing: 'border-box' }
const btnPrimary = { backgroundColor: 'var(--color-terracotta)', color: '#fff', border: 'none', borderRadius: '10px', padding: '0.85rem 1.4rem', cursor: 'pointer', fontWeight: 700 }
const btnSecondary = { backgroundColor: 'var(--surface-panel)', color: 'var(--text-primary)', border: '1px solid var(--border-soft)', borderRadius: '10px', padding: '0.6rem 1rem', cursor: 'pointer' }

export default function AdminPage({ user }) {
  const config = getApiConfig()
  const isAdmin = user?.role === 'admin' || user?.is_superuser

  // ── Scale config ──────────────────────────────────────────────────────────
  const [scale, setScale] = useState(defaultScale)
  const [scaleLoading, setScaleLoading] = useState(true)
  const [scaleSaving, setScaleSaving] = useState(false)
  const [scaleError, setScaleError] = useState('')
  const [scaleSuccess, setScaleSuccess] = useState('')

  // ── OIDC config ───────────────────────────────────────────────────────────
  const [oidc, setOidc] = useState(defaultOidc)
  const [oidcLoading, setOidcLoading] = useState(true)
  const [oidcSaving, setOidcSaving] = useState(false)
  const [oidcError, setOidcError] = useState('')
  const [oidcSuccess, setOidcSuccess] = useState('')

  useEffect(() => {
    if (!isAdmin) return
    fetchScale()
    fetchOidc()
  }, [])

  const fetchScale = async () => {
    setScaleLoading(true)
    try {
      const r = await fetch(`${config.api.base}/admin/scale-config/`, { credentials: 'include' })
      if (!r.ok) throw new Error('Impossibile caricare la configurazione bilancia.')
      const d = await r.json()
      setScale({
        transport_mode: d.transport_mode ?? 'tcp_listen',
        scale_host: d.scale_host ?? '',
        scale_port: String(d.scale_port ?? 9001),
        listen_host: d.listen_host ?? '0.0.0.0',
        serial_port: d.serial_port ?? '',
        baudrate: String(d.baudrate ?? 9600),
        parity: d.parity ?? 'N',
        data_bits: String(d.data_bits ?? 8),
        stop_bits: String(d.stop_bits ?? 1),
        scale_command: d.scale_command ?? 'RALL',
        only_stable: d.only_stable !== false,
        duplicate_window_seconds: String(d.duplicate_window_seconds ?? 3),
      })
    } catch (e) { setScaleError(e.message) } finally { setScaleLoading(false) }
  }

  const fetchOidc = async () => {
    setOidcLoading(true)
    try {
      const r = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      if (!r.ok) throw new Error('Impossibile caricare le impostazioni SSO.')
      const d = await r.json()
      setOidc({
        oidc_enabled: !!d.oidc_enabled,
        oidc_provider_url: d.oidc_provider_url ?? '',
        oidc_client_id: d.oidc_client_id ?? '',
        oidc_client_secret: d.oidc_client_secret ?? '',
        oidc_callback_url: d.oidc_callback_url ?? '',
        oidc_login_redirect_url: d.oidc_login_redirect_url ?? '/',
        oidc_group_attribute: d.oidc_group_attribute ?? 'groups',
        oidc_scopes: d.oidc_scopes ?? 'openid email profile groups',
        oidc_role_map: JSON.stringify(d.oidc_role_map ?? {}, null, 2),
      })
    } catch (e) { setOidcError(e.message) } finally { setOidcLoading(false) }
  }

  const handleScaleSave = async (e) => {
    e.preventDefault()
    setScaleError('')
    setScaleSuccess('')
    setScaleSaving(true)
    try {
      const r = await fetch(`${config.api.base}/admin/scale-config/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          transport_mode: scale.transport_mode,
          scale_host: scale.scale_host,
          scale_port: Number(scale.scale_port),
          listen_host: scale.listen_host,
          serial_port: scale.serial_port,
          baudrate: Number(scale.baudrate),
          parity: scale.parity,
          data_bits: Number(scale.data_bits),
          stop_bits: scale.stop_bits,
          scale_command: scale.scale_command,
          only_stable: scale.only_stable,
          duplicate_window_seconds: Number(scale.duplicate_window_seconds),
        }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err.detail || 'Errore salvando la configurazione bilancia.')
      }
      setScaleSuccess('Configurazione bilancia salvata. Riavvia il servizio scale-reader per applicare le modifiche.')
    } catch (e) { setScaleError(e.message) } finally { setScaleSaving(false) }
  }

  const handleOidcSave = async (e) => {
    e.preventDefault()
    setOidcError('')
    setOidcSuccess('')
    setOidcSaving(true)
    let parsedRoleMap = {}
    try {
      parsedRoleMap = JSON.parse(oidc.oidc_role_map || '{}')
    } catch {
      setOidcError('Il campo mappa ruoli deve essere un JSON valido.')
      setOidcSaving(false)
      return
    }
    try {
      const r = await fetch(`${config.api.base}/app-settings/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({
          oidc_enabled: oidc.oidc_enabled,
          oidc_provider_url: oidc.oidc_provider_url,
          oidc_client_id: oidc.oidc_client_id,
          oidc_client_secret: oidc.oidc_client_secret,
          oidc_callback_url: oidc.oidc_callback_url,
          oidc_login_redirect_url: oidc.oidc_login_redirect_url,
          oidc_group_attribute: oidc.oidc_group_attribute,
          oidc_scopes: oidc.oidc_scopes,
          oidc_role_map: parsedRoleMap,
        }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err.detail || 'Errore salvando le impostazioni SSO.')
      }
      setOidcSuccess('Impostazioni SSO salvate.')
    } catch (e) { setOidcError(e.message) } finally { setOidcSaving(false) }
  }

  if (!isAdmin) {
    return (
      <div style={{ padding: '2rem', color: 'var(--text-secondary)' }}>
        Questa pagina è riservata agli amministratori.
      </div>
    )
  }

  return (
    <div style={{ maxWidth: '800px' }}>

      {/* ── Scale Configuration ─────────────────────────────────────────── */}
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
        Configurazione Bilancia
      </h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
        Impostazioni del servizio di lettura dati dalla bilancia EGT/Extrim.
        Le modifiche sono applicate al prossimo avvio del container <code>scale-reader</code>.
      </p>

      {scaleLoading ? (
        <div>Caricamento...</div>
      ) : (
        <form onSubmit={handleScaleSave} style={{ display: 'grid', gap: '1rem' }}>
          {scaleError && <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '10px', padding: '0.9rem' }}>{scaleError}</div>}
          {scaleSuccess && <div style={{ backgroundColor: '#d1fae5', color: '#064e3b', borderRadius: '10px', padding: '0.9rem' }}>{scaleSuccess}</div>}

          <div style={card}>
            <div style={{ display: 'grid', gap: '1rem' }}>

              {/* Transport mode */}
              <div>
                <label style={labelStyle}>Modalità connessione</label>
                {Object.entries(TRANSPORT_LABELS).map(([val, label]) => (
                  <label key={val} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.4rem' }}>
                    <input
                      type="radio"
                      name="transport_mode"
                      value={val}
                      checked={scale.transport_mode === val}
                      onChange={() => setScale({ ...scale, transport_mode: val })}
                      style={{ marginTop: '0.2rem' }}
                    />
                    <span>
                      <strong>{val}</strong> — {label}
                    </span>
                  </label>
                ))}
              </div>

              {/* TCP listen settings */}
              {scale.transport_mode === 'tcp_listen' && (
                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                  <div>
                    <label style={labelStyle}>Interfaccia di ascolto</label>
                    <input style={inputStyle} value={scale.listen_host} onChange={(e) => setScale({ ...scale, listen_host: e.target.value })} placeholder="0.0.0.0" />
                    <small style={{ color: 'var(--text-secondary)' }}>0.0.0.0 = tutte le interfacce</small>
                  </div>
                  <div>
                    <label style={labelStyle}>Porta</label>
                    <input style={inputStyle} type="number" min="1" max="65535" value={scale.scale_port} onChange={(e) => setScale({ ...scale, scale_port: e.target.value })} />
                  </div>
                </div>
              )}

              {/* TCP connect settings */}
              {scale.transport_mode === 'tcp_connect' && (
                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                  <div>
                    <label style={labelStyle}>Indirizzo IP bilancia</label>
                    <input style={inputStyle} value={scale.scale_host} onChange={(e) => setScale({ ...scale, scale_host: e.target.value })} placeholder="192.168.1.50" />
                    <small style={{ color: 'var(--text-secondary)' }}>Indirizzo IP WiFi della bilancia</small>
                  </div>
                  <div>
                    <label style={labelStyle}>Porta</label>
                    <input style={inputStyle} type="number" min="1" max="65535" value={scale.scale_port} onChange={(e) => setScale({ ...scale, scale_port: e.target.value })} />
                  </div>
                </div>
              )}

              {/* Serial settings */}
              {scale.transport_mode === 'serial' && (
                <div style={{ display: 'grid', gap: '0.75rem' }}>
                  <div>
                    <label style={labelStyle}>Porta seriale</label>
                    <input style={inputStyle} value={scale.serial_port} onChange={(e) => setScale({ ...scale, serial_port: e.target.value })} placeholder="/dev/ttyUSB0 oppure COM1" />
                  </div>
                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr 1fr 1fr' }}>
                    <div>
                      <label style={labelStyle}>Baud rate</label>
                      <input style={inputStyle} type="number" value={scale.baudrate} onChange={(e) => setScale({ ...scale, baudrate: e.target.value })} />
                    </div>
                    <div>
                      <label style={labelStyle}>Parità</label>
                      <select style={inputStyle} value={scale.parity} onChange={(e) => setScale({ ...scale, parity: e.target.value })}>
                        <option value="N">N (None)</option>
                        <option value="E">E (Even)</option>
                        <option value="O">O (Odd)</option>
                      </select>
                    </div>
                    <div>
                      <label style={labelStyle}>Data bits</label>
                      <select style={inputStyle} value={scale.data_bits} onChange={(e) => setScale({ ...scale, data_bits: e.target.value })}>
                        <option value="7">7</option>
                        <option value="8">8</option>
                      </select>
                    </div>
                    <div>
                      <label style={labelStyle}>Stop bits</label>
                      <select style={inputStyle} value={scale.stop_bits} onChange={(e) => setScale({ ...scale, stop_bits: e.target.value })}>
                        <option value="1">1</option>
                        <option value="1.5">1.5</option>
                        <option value="2">2</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Parsing */}
              <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr 1fr' }}>
                <div>
                  <label style={labelStyle}>Comando bilancia</label>
                  <select style={inputStyle} value={scale.scale_command} onChange={(e) => setScale({ ...scale, scale_command: e.target.value })}>
                    <option value="RALL">RALL (83 char)</option>
                    <option value="READ">READ (17 char)</option>
                    <option value="PID">PID (48 char)</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Finestra deduplicazione (s)</label>
                  <input style={inputStyle} type="number" min="0" max="60" value={scale.duplicate_window_seconds} onChange={(e) => setScale({ ...scale, duplicate_window_seconds: e.target.value })} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', paddingTop: '1.5rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={scale.only_stable} onChange={(e) => setScale({ ...scale, only_stable: e.target.checked })} />
                    Solo frame stabili (ST)
                  </label>
                </div>
              </div>

              <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                Le modifiche verranno applicate al prossimo riavvio del container <code>socket-reader</code>.
                Per applicarle subito: <code>docker compose restart socket-reader</code>
              </p>
            </div>
          </div>

          <button type="submit" disabled={scaleSaving} style={{ ...btnPrimary, width: 'fit-content', opacity: scaleSaving ? 0.7 : 1 }}>
            {scaleSaving ? 'Salvataggio...' : 'Salva configurazione bilancia'}
          </button>
        </form>
      )}

      {/* ── SSO / OAuth ─────────────────────────────────────────────────── */}
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginTop: '2.5rem', marginBottom: '0.5rem' }}>
        Impostazioni SSO / OAuth
      </h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
        Configurazione del provider OpenID Connect per il login federato.
      </p>

      {oidcLoading ? (
        <div>Caricamento...</div>
      ) : (
        <form onSubmit={handleOidcSave} style={{ display: 'grid', gap: '1rem' }}>
          {oidcError && <div style={{ backgroundColor: '#fee2e2', color: '#991b1b', borderRadius: '10px', padding: '0.9rem' }}>{oidcError}</div>}
          {oidcSuccess && <div style={{ backgroundColor: '#d1fae5', color: '#064e3b', borderRadius: '10px', padding: '0.9rem' }}>{oidcSuccess}</div>}

          <div style={card}>
            <div style={{ display: 'grid', gap: '1rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <input type="checkbox" checked={oidc.oidc_enabled} onChange={(e) => setOidc({ ...oidc, oidc_enabled: e.target.checked })} />
                Abilita login SSO / OAuth
              </label>

              <div>
                <label style={labelStyle}>Provider URL (discovery endpoint)</label>
                <input type="url" style={inputStyle} value={oidc.oidc_provider_url} onChange={(e) => setOidc({ ...oidc, oidc_provider_url: e.target.value })} />
              </div>

              <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                <div>
                  <label style={labelStyle}>Client ID</label>
                  <input style={inputStyle} value={oidc.oidc_client_id} onChange={(e) => setOidc({ ...oidc, oidc_client_id: e.target.value })} />
                </div>
                <div>
                  <label style={labelStyle}>Client Secret</label>
                  <input type="password" style={inputStyle} value={oidc.oidc_client_secret} onChange={(e) => setOidc({ ...oidc, oidc_client_secret: e.target.value })} />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Callback URL</label>
                <input type="url" style={inputStyle} value={oidc.oidc_callback_url} onChange={(e) => setOidc({ ...oidc, oidc_callback_url: e.target.value })} />
              </div>

              <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                <div>
                  <label style={labelStyle}>Redirect dopo login</label>
                  <input style={inputStyle} value={oidc.oidc_login_redirect_url} onChange={(e) => setOidc({ ...oidc, oidc_login_redirect_url: e.target.value })} />
                </div>
                <div>
                  <label style={labelStyle}>Claim gruppo</label>
                  <input style={inputStyle} value={oidc.oidc_group_attribute} onChange={(e) => setOidc({ ...oidc, oidc_group_attribute: e.target.value })} />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Scope</label>
                <input style={inputStyle} value={oidc.oidc_scopes} onChange={(e) => setOidc({ ...oidc, oidc_scopes: e.target.value })} />
              </div>

              <div>
                <label style={labelStyle}>Mappa gruppi → ruoli (JSON)</label>
                <textarea
                  value={oidc.oidc_role_map}
                  rows={8}
                  onChange={(e) => setOidc({ ...oidc, oidc_role_map: e.target.value })}
                  style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="submit" disabled={oidcSaving} style={{ ...btnPrimary, opacity: oidcSaving ? 0.7 : 1 }}>
              {oidcSaving ? 'Salvataggio...' : 'Salva impostazioni SSO'}
            </button>
            <button
              type="button"
              style={btnSecondary}
              onClick={async () => {
                try {
                  const r = await fetch(`${config.api.base}/app-settings/sync/`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: getJsonHeaders({ includeCsrf: true }),
                  })
                  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.detail || 'Errore') }
                  const d = await r.json()
                  alert('Sincronizzazione avviata: ' + (d.task_id || JSON.stringify(d)))
                } catch (e) { alert(e.message) }
              }}
            >
              Sincronizza gruppi ora
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

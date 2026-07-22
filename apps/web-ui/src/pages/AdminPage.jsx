import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'

const TRANSPORT_OPTIONS = [
  {
    value: 'tcp_listen',
    title: 'TCP Server (push)',
    desc: 'Il software apre una porta e aspetta che la bilancia si connetta.',
    hint: 'Modalità più comune. La bilancia deve essere configurata per connettersi all\'IP del server.',
  },
  {
    value: 'tcp_connect',
    title: 'TCP Client (pull)',
    desc: 'Il software si connette all\'IP della bilancia.',
    hint: 'Utile quando la bilancia ha un IP fisso WiFi o LAN e accetta connessioni in entrata.',
  },
  {
    value: 'serial',
    title: 'Porta seriale (RS-232)',
    desc: 'Connessione via cavo seriale o adattatore USB-Serial.',
    hint: 'Richiede che il device /dev/ttyUSB0 (Linux) o COM1 (Windows) sia accessibile nel container.',
  },
]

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
  oidc_allow_local_login: true,
  oidc_auto_create_users: true,
  oidc_existing_user_policy: 'link_confirm',
  oidc_role_map: JSON.stringify({
    superuser: ['superuser', 'super_user', 'platform_admin'],
    admin: ['admin', 'administrator', 'admins'],
    office: ['office', 'office_staff', 'staff'],
    tablet: ['tablet', 'tablet_operator', 'operator'],
    forklift: ['forklift', 'forklift_operator', 'mulettista'],
    viewer: ['viewer', 'read_only', 'readonly'],
  }, null, 2),
}

const defaultBranding = {
  mill_name: 'OilMill',
  mill_logo_url: '',
  mill_logo_file: null,
  clear_mill_logo: false,
}

const S = {
  card: {
    backgroundColor: 'var(--surface-panel)',
    border: '1px solid var(--border-soft)',
    borderRadius: '12px',
    padding: '1.25rem',
  },
  label: { display: 'block', fontWeight: 700, marginBottom: '0.35rem', fontSize: '0.9rem' },
  input: {
    width: '100%',
    padding: '0.65rem 0.75rem',
    borderRadius: '10px',
    border: '1px solid var(--border-soft)',
    boxSizing: 'border-box',
    fontSize: '0.9rem',
    backgroundColor: 'var(--surface-bg)',
    color: 'var(--text-primary)',
  },
  hint: { color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem' },
  divider: { borderTop: '1px solid var(--border-soft)', marginTop: '1rem', paddingTop: '1rem' },
  btnPrimary: {
    backgroundColor: 'var(--color-terracotta)',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    padding: '0.75rem 1.4rem',
    cursor: 'pointer',
    fontWeight: 700,
    fontSize: '0.9rem',
  },
  btnSecondary: {
    backgroundColor: 'transparent',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-soft)',
    borderRadius: '10px',
    padding: '0.65rem 1rem',
    cursor: 'pointer',
    fontSize: '0.9rem',
  },
  sectionTitle: {
    fontSize: '1.3rem',
    fontWeight: 700,
    marginBottom: '0.3rem',
  },
  sectionDesc: {
    color: 'var(--text-secondary)',
    fontSize: '0.9rem',
    marginBottom: '1rem',
  },
  optionCard: {
    border: '1px solid var(--border-soft)',
    borderRadius: '10px',
    padding: '0.65rem 0.75rem',
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
}

function SectionHeader({ title, desc }) {
  return (
    <div style={{ marginBottom: '1rem' }}>
      <h2 style={S.sectionTitle}>{title}</h2>
      {desc && <p style={S.sectionDesc}>{desc}</p>}
    </div>
  )
}

function Alert({ type, children }) {
  const colors = type === 'error'
    ? { bg: '#fee2e2', color: '#991b1b' }
    : { bg: '#d1fae5', color: '#064e3b' }
  return (
    <div style={{ backgroundColor: colors.bg, color: colors.color, borderRadius: '10px', padding: '0.85rem 1rem', fontSize: '0.9rem' }}>
      {children}
    </div>
  )
}

export default function AdminPage({ user }) {
  const config = getApiConfig()
  const isAdmin = user?.role === 'superuser'

  const [scale, setScale] = useState(defaultScale)
  const [scaleLoading, setScaleLoading] = useState(true)
  const [scaleSaving, setScaleSaving] = useState(false)
  const [scaleError, setScaleError] = useState('')
  const [scaleSuccess, setScaleSuccess] = useState('')

  const [oidc, setOidc] = useState(defaultOidc)
  const [oidcLoading, setOidcLoading] = useState(true)
  const [oidcSaving, setOidcSaving] = useState(false)
  const [oidcError, setOidcError] = useState('')
  const [oidcSuccess, setOidcSuccess] = useState('')
  const [oidcDiscovering, setOidcDiscovering] = useState(false)
  const [oidcDiscoveryMessage, setOidcDiscoveryMessage] = useState('')

  const [branding, setBranding] = useState(defaultBranding)
  const [brandingLoading, setBrandingLoading] = useState(true)
  const [brandingSaving, setBrandingSaving] = useState(false)
  const [brandingError, setBrandingError] = useState('')
  const [brandingSuccess, setBrandingSuccess] = useState('')

  useEffect(() => {
    if (!isAdmin) return
    fetchScale()
    fetchBranding()
    fetchOidc()
  }, [])

  const fetchBranding = async () => {
    setBrandingLoading(true)
    try {
      const r = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      if (!r.ok) throw new Error('Impossibile caricare il branding del frantoio.')
      const d = await r.json()
      setBranding({
        mill_name: d.mill_name || 'OilMill',
        mill_logo_url: d.mill_logo_url || '',
        mill_logo_file: null,
        clear_mill_logo: false,
      })
    } catch (e) {
      setBrandingError(e.message)
    } finally {
      setBrandingLoading(false)
    }
  }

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
        oidc_allow_local_login: d.oidc_allow_local_login !== false,
        oidc_auto_create_users: d.oidc_auto_create_users !== false,
        oidc_existing_user_policy: d.oidc_existing_user_policy ?? 'link_confirm',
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
      if (!r.ok) { const err = await r.json().catch(() => ({})); throw new Error(err.detail || 'Errore salvando la configurazione bilancia.') }
      setScaleSuccess('Configurazione salvata. Per applicarla subito: docker compose restart socket-reader')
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
          oidc_allow_local_login: oidc.oidc_allow_local_login,
          oidc_auto_create_users: oidc.oidc_auto_create_users,
          oidc_existing_user_policy: oidc.oidc_existing_user_policy,
          oidc_role_map: parsedRoleMap,
        }),
      })
      if (!r.ok) { const err = await r.json().catch(() => ({})); throw new Error(err.detail || 'Errore salvando le impostazioni SSO.') }
      setOidcSuccess('Impostazioni SSO salvate.')
    } catch (e) { setOidcError(e.message) } finally { setOidcSaving(false) }
  }

  const handleOidcDiscovery = async () => {
    setOidcError('')
    setOidcSuccess('')
    setOidcDiscoveryMessage('')
    if (!oidc.oidc_provider_url?.trim()) {
      setOidcError('Inserisci prima il Provider URL per avviare l\'auto-discovery.')
      return
    }

    setOidcDiscovering(true)
    try {
      const r = await fetch(`${config.api.base}/auth/oidc/discover/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ provider_url: oidc.oidc_provider_url }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        throw new Error(data.detail || 'Auto-discovery OIDC fallita.')
      }

      const suggested = data.suggested || {}
      setOidc((prev) => ({
        ...prev,
        oidc_provider_url: suggested.oidc_provider_url || prev.oidc_provider_url,
        oidc_callback_url: suggested.oidc_callback_url || prev.oidc_callback_url,
        oidc_group_attribute: suggested.oidc_group_attribute || prev.oidc_group_attribute,
        oidc_scopes: suggested.oidc_scopes || prev.oidc_scopes,
      }))

      setOidcDiscoveryMessage(`Discovery completata (${data.issuer || data.resolved_discovery_url || 'provider'}). Verifica i campi e salva.`)
    } catch (err) {
      setOidcError(err.message || 'Errore durante auto-discovery OIDC.')
    } finally {
      setOidcDiscovering(false)
    }
  }

  const handleBrandingSave = async (e) => {
    e.preventDefault()
    setBrandingError('')
    setBrandingSuccess('')
    setBrandingSaving(true)
    try {
      let r
      if (branding.mill_logo_file || branding.clear_mill_logo) {
        const formData = new FormData()
        formData.append('mill_name', branding.mill_name || 'OilMill')
        if (branding.mill_logo_file) {
          formData.append('mill_logo', branding.mill_logo_file)
        }
        if (branding.clear_mill_logo) {
          formData.append('clear_mill_logo', 'true')
        }
        const csrfToken = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1]
        r = await fetch(`${config.api.base}/app-settings/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: csrfToken ? { 'X-CSRFToken': decodeURIComponent(csrfToken) } : undefined,
          body: formData,
        })
      } else {
        r = await fetch(`${config.api.base}/app-settings/`, {
          method: 'PATCH',
          credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
          body: JSON.stringify({ mill_name: branding.mill_name || 'OilMill' }),
        })
      }
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err.detail || 'Errore salvando branding frantoio.')
      }
      const data = await r.json()
      setBranding({
        mill_name: data.mill_name || 'OilMill',
        mill_logo_url: data.mill_logo_url || '',
        mill_logo_file: null,
        clear_mill_logo: false,
      })
      window.dispatchEvent(new CustomEvent('oilmill:refresh-branding'))
      setBrandingSuccess('Branding frantoio aggiornato.')
    } catch (e) {
      setBrandingError(e.message)
    } finally {
      setBrandingSaving(false)
    }
  }

  if (!isAdmin) {
    return (
      <div style={{ padding: '2rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
        Questa pagina è riservata agli amministratori.
      </div>
    )
  }

  return (
    <div style={{ width: '100%', maxWidth: '1280px', display: 'grid', gap: '2rem' }}>

      {/* ══ Branding Frantoio ═══════════════════════════════════════════ */}
      <div>
        <PageSectionHeader
          title='Branding Frantoio'
          subtitle='Imposta nome e logo usati nella navbar, nelle viste pubbliche e nel dashboard.'
        />

        {brandingLoading ? <div style={{ color: 'var(--text-secondary)' }}>Caricamento...</div> : (
          <form onSubmit={handleBrandingSave} style={{ display: 'grid', gap: '1rem' }}>
            {brandingError && <Alert type="error">{brandingError}</Alert>}
            {brandingSuccess && <Alert type="success">{brandingSuccess}</Alert>}

            <div className='ui-card' style={S.card}>
              <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: '1.2fr 1fr' }}>
                <div>
                  <label style={S.label}>Nome frantoio</label>
                  <input
                    style={S.input}
                    value={branding.mill_name}
                    onChange={(e) => setBranding({ ...branding, mill_name: e.target.value })}
                    placeholder='OilMill'
                  />
                </div>
                <div>
                  <label style={S.label}>Logo frantoio</label>
                  <input
                    type='file'
                    accept='image/*'
                    onChange={(e) => setBranding({ ...branding, mill_logo_file: e.target.files?.[0] || null, clear_mill_logo: false })}
                    style={{ ...S.input, padding: '0.5rem', backgroundColor: '#fff' }}
                  />
                  {(branding.mill_logo_url && !branding.clear_mill_logo) && (
                    <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <img src={branding.mill_logo_url} alt='Logo frantoio' style={{ width: '46px', height: '46px', objectFit: 'cover', borderRadius: '8px', border: '1px solid var(--border-soft)' }} />
                      <button
                        type='button'
                        onClick={() => setBranding({ ...branding, clear_mill_logo: true, mill_logo_file: null })}
                        className='ui-btn'
                        style={S.btnSecondary}
                      >
                        Rimuovi logo
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div>
              <button type='submit' disabled={brandingSaving} className='ui-btn ui-btn-primary' style={{ ...S.btnPrimary, opacity: brandingSaving ? 0.7 : 1 }}>
                {brandingSaving ? 'Salvataggio...' : 'Salva branding frantoio'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ══ Scale Configuration ═══════════════════════════════════════════ */}
      <div>
        <PageSectionHeader
          title='Configurazione Bilancia'
          subtitle='Connessione al servizio di lettura dati (EGT / Extrim). Le modifiche si applicano al prossimo avvio del container socket-reader.'
        />

        {scaleLoading ? <div style={{ color: 'var(--text-secondary)' }}>Caricamento...</div> : (
          <form onSubmit={handleScaleSave} style={{ display: 'grid', gap: '1rem' }}>
            {scaleError && <Alert type="error">{scaleError}</Alert>}
            {scaleSuccess && <Alert type="success">{scaleSuccess}</Alert>}

            <div className='ui-card' style={S.card}>

              {/* Transport mode */}
              <SectionHeader title="Modalità connessione" />
              <div style={{ display: 'grid', gap: '0.55rem', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
                {TRANSPORT_OPTIONS.map((opt) => (
                  <label key={opt.value} style={{ ...S.optionCard, display: 'flex', alignItems: 'flex-start', gap: '0.65rem', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="transport_mode"
                      value={opt.value}
                      checked={scale.transport_mode === opt.value}
                      onChange={() => setScale({ ...scale, transport_mode: opt.value })}
                      style={{ marginTop: '0.2rem', width: '18px', height: '18px' }}
                    />
                    <span>
                      <span style={{ fontWeight: 700 }}>{opt.title}</span>
                      <span style={{ color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>— {opt.desc}</span>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.2rem' }}>{opt.hint}</div>
                    </span>
                  </label>
                ))}
              </div>

              {/* Connection parameters */}
              <div style={S.divider}>
                <SectionHeader title="Parametri connessione" />

                {scale.transport_mode === 'tcp_listen' && (
                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '2fr 1fr' }}>
                    <div>
                      <label style={S.label}>Interfaccia di ascolto</label>
                      <input style={S.input} value={scale.listen_host} onChange={(e) => setScale({ ...scale, listen_host: e.target.value })} placeholder="0.0.0.0" />
                      <div style={S.hint}>0.0.0.0 = tutte le interfacce di rete</div>
                    </div>
                    <div>
                      <label style={S.label}>Porta TCP</label>
                      <input style={S.input} type="number" min="1" max="65535" value={scale.scale_port} onChange={(e) => setScale({ ...scale, scale_port: e.target.value })} />
                    </div>
                  </div>
                )}

                {scale.transport_mode === 'tcp_connect' && (
                  <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '2fr 1fr' }}>
                    <div>
                      <label style={S.label}>Indirizzo IP bilancia</label>
                      <input style={S.input} value={scale.scale_host} onChange={(e) => setScale({ ...scale, scale_host: e.target.value })} placeholder="192.168.1.100" />
                      <div style={S.hint}>IP WiFi/LAN della bilancia</div>
                    </div>
                    <div>
                      <label style={S.label}>Porta TCP</label>
                      <input style={S.input} type="number" min="1" max="65535" value={scale.scale_port} onChange={(e) => setScale({ ...scale, scale_port: e.target.value })} />
                    </div>
                  </div>
                )}

                {scale.transport_mode === 'serial' && (
                  <div style={{ display: 'grid', gap: '0.75rem' }}>
                    <div>
                      <label style={S.label}>Porta seriale</label>
                      <input style={S.input} value={scale.serial_port} onChange={(e) => setScale({ ...scale, serial_port: e.target.value })} placeholder="/dev/ttyUSB0  oppure  COM1" />
                    </div>
                    <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr 1fr 1fr' }}>
                      <div>
                        <label style={S.label}>Baud rate</label>
                        <select style={S.input} value={scale.baudrate} onChange={(e) => setScale({ ...scale, baudrate: e.target.value })}>
                          {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map(b => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={S.label}>Parità</label>
                        <select style={S.input} value={scale.parity} onChange={(e) => setScale({ ...scale, parity: e.target.value })}>
                          <option value="N">N — None</option>
                          <option value="E">E — Even</option>
                          <option value="O">O — Odd</option>
                        </select>
                      </div>
                      <div>
                        <label style={S.label}>Data bits</label>
                        <select style={S.input} value={scale.data_bits} onChange={(e) => setScale({ ...scale, data_bits: e.target.value })}>
                          <option value="7">7</option>
                          <option value="8">8</option>
                        </select>
                      </div>
                      <div>
                        <label style={S.label}>Stop bits</label>
                        <select style={S.input} value={scale.stop_bits} onChange={(e) => setScale({ ...scale, stop_bits: e.target.value })}>
                          <option value="1">1</option>
                          <option value="1.5">1.5</option>
                          <option value="2">2</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Parser options */}
              <div style={S.divider}>
                <SectionHeader title="Opzioni parser" desc="Impostazioni per il riconoscimento e il filtraggio dei frame ricevuti dalla bilancia." />
                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                  <div>
                    <label style={S.label}>Formato frame</label>
                    <select style={S.input} value={scale.scale_command} onChange={(e) => setScale({ ...scale, scale_command: e.target.value })}>
                      <option value="RALL">RALL — 83 caratteri (lordo + tara)</option>
                      <option value="READ">READ — 17 caratteri (peso netto)</option>
                      <option value="PID">PID — 48 caratteri (lordo + tara)</option>
                    </select>
                    <div style={S.hint}>Dipende dal modello e dalla configurazione della bilancia.</div>
                  </div>
                  <div>
                    <label style={S.label}>Finestra deduplicazione</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <input
                        style={{ ...S.input, width: '80px' }}
                        type="number" min="0" max="60"
                        value={scale.duplicate_window_seconds}
                        onChange={(e) => setScale({ ...scale, duplicate_window_seconds: e.target.value })}
                      />
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>secondi</span>
                    </div>
                    <div style={S.hint}>Ignora frame identici entro N secondi.</div>
                  </div>
                </div>
                <div style={{ marginTop: '0.75rem' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={scale.only_stable}
                      onChange={(e) => setScale({ ...scale, only_stable: e.target.checked })}
                      style={{ accentColor: 'var(--color-terracotta)', width: '16px', height: '16px' }}
                    />
                    <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Solo frame stabili (stability = ST)</span>
                  </label>
                  <div style={{ ...S.hint, marginLeft: '1.6rem' }}>Scarta le letture instabili o in sovrappeso.</div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <button type="submit" disabled={scaleSaving} className='ui-btn ui-btn-primary' style={{ ...S.btnPrimary, opacity: scaleSaving ? 0.7 : 1 }}>
                {scaleSaving ? 'Salvataggio...' : 'Salva configurazione bilancia'}
              </button>
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                Riavvia il container per applicare: <code>docker compose restart socket-reader</code>
              </span>
            </div>
          </form>
        )}
      </div>

      {/* ══ SSO / OAuth ══════════════════════════════════════════════════════ */}
      <div>
        <PageSectionHeader
          title='Impostazioni SSO / OAuth'
          subtitle='Configurazione del provider OpenID Connect per il login federato.'
        />

        {oidcLoading ? <div style={{ color: 'var(--text-secondary)' }}>Caricamento...</div> : (
          <form onSubmit={handleOidcSave} style={{ display: 'grid', gap: '1rem' }}>
            {oidcError && <Alert type="error">{oidcError}</Alert>}
            {oidcSuccess && <Alert type="success">{oidcSuccess}</Alert>}

            <div className='ui-card' style={S.card}>
              <div style={{ display: 'grid', gap: '1rem' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={oidc.oidc_enabled}
                    onChange={(e) => setOidc({ ...oidc, oidc_enabled: e.target.checked })}
                    style={{ accentColor: 'var(--color-terracotta)', width: '16px', height: '16px' }}
                  />
                  <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>Abilita login SSO / OAuth</span>
                </label>

                <div>
                  <label style={S.label}>Provider URL (discovery endpoint)</label>
                  <input type="url" style={S.input} value={oidc.oidc_provider_url} onChange={(e) => setOidc({ ...oidc, oidc_provider_url: e.target.value })} placeholder="https://sso.example.com/realms/oilmill" />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type='button'
                      className='ui-btn'
                      style={S.btnSecondary}
                      onClick={handleOidcDiscovery}
                      disabled={oidcDiscovering}
                    >
                      {oidcDiscovering ? 'Discovery in corso...' : 'Auto-discovery OIDC'}
                    </button>
                    <span style={{ ...S.hint, marginTop: 0 }}>
                      Recupera automaticamente endpoint, callback consigliata, claim gruppi e scope.
                    </span>
                  </div>
                  {oidcDiscoveryMessage && (
                    <div style={{ marginTop: '0.45rem', color: '#065f46', backgroundColor: '#d1fae5', borderRadius: '8px', padding: '0.45rem 0.6rem', fontSize: '0.84rem' }}>
                      {oidcDiscoveryMessage}
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                  <div>
                    <label style={S.label}>Client ID</label>
                    <input style={S.input} value={oidc.oidc_client_id} onChange={(e) => setOidc({ ...oidc, oidc_client_id: e.target.value })} />
                  </div>
                  <div>
                    <label style={S.label}>Client Secret</label>
                    <input type="password" style={S.input} value={oidc.oidc_client_secret} onChange={(e) => setOidc({ ...oidc, oidc_client_secret: e.target.value })} />
                  </div>
                </div>

                <div>
                  <label style={S.label}>Callback URL</label>
                  <input type="url" style={S.input} value={oidc.oidc_callback_url} onChange={(e) => setOidc({ ...oidc, oidc_callback_url: e.target.value })} />
                </div>

                <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: '1fr 1fr' }}>
                  <div>
                    <label style={S.label}>Redirect dopo login</label>
                    <input style={S.input} value={oidc.oidc_login_redirect_url} onChange={(e) => setOidc({ ...oidc, oidc_login_redirect_url: e.target.value })} />
                  </div>
                  <div>
                    <label style={S.label}>Claim gruppo</label>
                    <input style={S.input} value={oidc.oidc_group_attribute} onChange={(e) => setOidc({ ...oidc, oidc_group_attribute: e.target.value })} />
                  </div>
                </div>

                <div>
                  <label style={S.label}>Scope</label>
                  <input style={S.input} value={oidc.oidc_scopes} onChange={(e) => setOidc({ ...oidc, oidc_scopes: e.target.value })} />
                </div>

                <div>
                  <label style={S.label}>Mappa gruppi → ruoli (JSON)</label>
                  <div style={S.hint}>Chiavi: admin, office, tablet, viewer. Valori: lista di nomi gruppo dal provider.</div>
                  <textarea
                    value={oidc.oidc_role_map}
                    rows={8}
                    onChange={(e) => setOidc({ ...oidc, oidc_role_map: e.target.value })}
                    style={{ ...S.input, fontFamily: 'monospace', resize: 'vertical', marginTop: '0.3rem' }}
                  />
                </div>

                <div style={{ borderTop: '1px solid var(--border-soft)', paddingTop: '1rem', display: 'grid', gap: '0.85rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Policy accesso SSO</div>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={oidc.oidc_allow_local_login}
                      onChange={(e) => setOidc({ ...oidc, oidc_allow_local_login: e.target.checked })}
                      style={{ accentColor: 'var(--color-terracotta)', width: '16px', height: '16px' }}
                    />
                    <span style={{ fontSize: '0.9rem' }}>
                      Consenti login locale (username/password) quando SSO è abilitato
                    </span>
                  </label>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={oidc.oidc_auto_create_users}
                      onChange={(e) => setOidc({ ...oidc, oidc_auto_create_users: e.target.checked })}
                      style={{ accentColor: 'var(--color-terracotta)', width: '16px', height: '16px' }}
                    />
                    <span style={{ fontSize: '0.9rem' }}>
                      Crea automaticamente nuovi utenti SSO (con ruolo <em>viewer</em>)
                    </span>
                  </label>

                  <div>
                    <label style={S.label}>Utente SSO con email corrispondente a un account locale</label>
                    <select
                      value={oidc.oidc_existing_user_policy}
                      onChange={(e) => setOidc({ ...oidc, oidc_existing_user_policy: e.target.value })}
                      style={{ ...S.input, cursor: 'pointer' }}
                    >
                      <option value="link_confirm">Chiedi conferma all'utente per collegare gli account</option>
                      <option value="link_auto">Collega automaticamente per email (senza conferma)</option>
                      <option value="deny">Nega l'accesso SSO</option>
                      <option value="create_separate">Crea un account SSO separato</option>
                    </select>
                    <div style={S.hint}>
                      Determina cosa succede quando l'email del provider SSO corrisponde a un utente locale esistente.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="submit" disabled={oidcSaving} className='ui-btn ui-btn-primary' style={{ ...S.btnPrimary, opacity: oidcSaving ? 0.7 : 1 }}>
                {oidcSaving ? 'Salvataggio...' : 'Salva impostazioni SSO'}
              </button>
              <button
                type="button"
                className='ui-btn'
                style={S.btnSecondary}
                onClick={async () => {
                  try {
                    const r = await fetch(`${config.api.base}/app-settings/sync/`, {
                      method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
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
    </div>
  )
}

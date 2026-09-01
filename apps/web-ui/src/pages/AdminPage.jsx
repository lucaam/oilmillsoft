import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'
import {
  EuiPanel,
  EuiTitle,
  EuiText,
  EuiForm,
  EuiFormRow,
  EuiFieldText,
  EuiFieldNumber,
  EuiFieldPassword,
  EuiFilePicker,
  EuiTextArea,
  EuiSelect,
  EuiRadioGroup,
  EuiSwitch,
  EuiCheckbox,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiSpacer,
  EuiHorizontalRule,
  EuiCode,
} from '@elastic/eui'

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


function SectionHeader({ title, desc }) {
  return (
    <div style={{ marginBottom: '1rem' }}>
      <EuiTitle size="s"><h2>{title}</h2></EuiTitle>
      {desc && <EuiText size="s" color="subdued"><p>{desc}</p></EuiText>}
    </div>
  )
}

function Alert({ type, children }) {
  return <EuiCallOut color={type === 'error' ? 'danger' : 'success'} size="s" title={children} />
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
      <EuiText color="subdued"><p><em>Questa pagina è riservata agli amministratori.</em></p></EuiText>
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
        <EuiSpacer size="m" />

        {brandingLoading ? <EuiText color="subdued"><p>Caricamento...</p></EuiText> : (
          <EuiForm component="form" onSubmit={handleBrandingSave}>
            {brandingError && <><Alert type="error">{brandingError}</Alert><EuiSpacer size="m" /></>}
            {brandingSuccess && <><Alert type="success">{brandingSuccess}</Alert><EuiSpacer size="m" /></>}

            <EuiPanel paddingSize="m" hasBorder>
              <EuiFlexGroup wrap gutterSize="m">
                <EuiFlexItem css={{ minWidth: 280 }}>
                  <EuiFormRow label="Nome frantoio">
                    <EuiFieldText
                      value={branding.mill_name}
                      onChange={(e) => setBranding({ ...branding, mill_name: e.target.value })}
                      placeholder='OilMill'
                    />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem css={{ minWidth: 280 }}>
                  <EuiFormRow label="Logo frantoio">
                    <EuiFilePicker
                      accept="image/*"
                      display="default"
                      onChange={(files) => setBranding({ ...branding, mill_logo_file: files?.[0] || null, clear_mill_logo: false })}
                    />
                  </EuiFormRow>
                  {(branding.mill_logo_url && !branding.clear_mill_logo) && (
                    <>
                      <EuiSpacer size="s" />
                      <EuiFlexGroup alignItems="center" gutterSize="s">
                        <EuiFlexItem grow={false}>
                          <img src={branding.mill_logo_url} alt='Logo frantoio' style={{ width: '46px', height: '46px', objectFit: 'cover', borderRadius: '8px', border: '1px solid var(--border-soft)' }} />
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButtonEmpty size="xs" onClick={() => setBranding({ ...branding, clear_mill_logo: true, mill_logo_file: null })}>
                            Rimuovi logo
                          </EuiButtonEmpty>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </>
                  )}
                </EuiFlexItem>
              </EuiFlexGroup>
            </EuiPanel>

            <EuiSpacer size="m" />
            <EuiButton type='submit' fill isLoading={brandingSaving}>
              Salva branding frantoio
            </EuiButton>
          </EuiForm>
        )}
      </div>

      {/* ══ Scale Configuration ═══════════════════════════════════════════ */}
      <div>
        <PageSectionHeader
          title='Configurazione Bilancia'
          subtitle='Connessione al servizio di lettura dati (EGT / Extrim). Le modifiche si applicano al prossimo avvio del container socket-reader.'
        />
        <EuiSpacer size="m" />

        {scaleLoading ? <EuiText color="subdued"><p>Caricamento...</p></EuiText> : (
          <EuiForm component="form" onSubmit={handleScaleSave}>
            {scaleError && <><Alert type="error">{scaleError}</Alert><EuiSpacer size="m" /></>}
            {scaleSuccess && <><Alert type="success">{scaleSuccess}</Alert><EuiSpacer size="m" /></>}

            <EuiPanel paddingSize="m" hasBorder>

              {/* Transport mode */}
              <SectionHeader title="Modalità connessione" />
              <EuiRadioGroup
                options={TRANSPORT_OPTIONS.map((opt) => ({
                  id: opt.value,
                  label: (
                    <span>
                      <strong>{opt.title}</strong>
                      <span style={{ marginLeft: '0.4rem' }}>— {opt.desc}</span>
                      <EuiText size="xs" color="subdued">{opt.hint}</EuiText>
                    </span>
                  ),
                }))}
                idSelected={scale.transport_mode}
                onChange={(id) => setScale({ ...scale, transport_mode: id })}
              />

              {/* Connection parameters */}
              <EuiHorizontalRule />
              <SectionHeader title="Parametri connessione" />

              {scale.transport_mode === 'tcp_listen' && (
                <EuiFlexGroup gutterSize="m">
                  <EuiFlexItem grow={2}>
                    <EuiFormRow label="Interfaccia di ascolto" helpText="0.0.0.0 = tutte le interfacce di rete">
                      <EuiFieldText value={scale.listen_host} onChange={(e) => setScale({ ...scale, listen_host: e.target.value })} placeholder="0.0.0.0" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem grow={1}>
                    <EuiFormRow label="Porta TCP">
                      <EuiFieldNumber min={1} max={65535} value={scale.scale_port} onChange={(e) => setScale({ ...scale, scale_port: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGroup>
              )}

              {scale.transport_mode === 'tcp_connect' && (
                <EuiFlexGroup gutterSize="m">
                  <EuiFlexItem grow={2}>
                    <EuiFormRow label="Indirizzo IP bilancia" helpText="IP WiFi/LAN della bilancia">
                      <EuiFieldText value={scale.scale_host} onChange={(e) => setScale({ ...scale, scale_host: e.target.value })} placeholder="192.168.1.100" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem grow={1}>
                    <EuiFormRow label="Porta TCP">
                      <EuiFieldNumber min={1} max={65535} value={scale.scale_port} onChange={(e) => setScale({ ...scale, scale_port: e.target.value })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGroup>
              )}

              {scale.transport_mode === 'serial' && (
                <EuiFlexGroup direction="column" gutterSize="m">
                  <EuiFlexItem>
                    <EuiFormRow label="Porta seriale">
                      <EuiFieldText value={scale.serial_port} onChange={(e) => setScale({ ...scale, serial_port: e.target.value })} placeholder="/dev/ttyUSB0  oppure  COM1" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFlexGroup gutterSize="m">
                      <EuiFlexItem>
                        <EuiFormRow label="Baud rate">
                          <EuiSelect value={scale.baudrate} onChange={(e) => setScale({ ...scale, baudrate: e.target.value })} options={[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => ({ value: b, text: String(b) }))} />
                        </EuiFormRow>
                      </EuiFlexItem>
                      <EuiFlexItem>
                        <EuiFormRow label="Parità">
                          <EuiSelect
                            value={scale.parity}
                            onChange={(e) => setScale({ ...scale, parity: e.target.value })}
                            options={[
                              { value: 'N', text: 'N — None' },
                              { value: 'E', text: 'E — Even' },
                              { value: 'O', text: 'O — Odd' },
                            ]}
                          />
                        </EuiFormRow>
                      </EuiFlexItem>
                      <EuiFlexItem>
                        <EuiFormRow label="Data bits">
                          <EuiSelect value={scale.data_bits} onChange={(e) => setScale({ ...scale, data_bits: e.target.value })} options={[{ value: '7', text: '7' }, { value: '8', text: '8' }]} />
                        </EuiFormRow>
                      </EuiFlexItem>
                      <EuiFlexItem>
                        <EuiFormRow label="Stop bits">
                          <EuiSelect
                            value={scale.stop_bits}
                            onChange={(e) => setScale({ ...scale, stop_bits: e.target.value })}
                            options={[{ value: '1', text: '1' }, { value: '1.5', text: '1.5' }, { value: '2', text: '2' }]}
                          />
                        </EuiFormRow>
                      </EuiFlexItem>
                    </EuiFlexGroup>
                  </EuiFlexItem>
                </EuiFlexGroup>
              )}

              {/* Parser options */}
              <EuiHorizontalRule />
              <SectionHeader title="Opzioni parser" desc="Impostazioni per il riconoscimento e il filtraggio dei frame ricevuti dalla bilancia." />
              <EuiFlexGroup gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label="Formato frame" helpText="Dipende dal modello e dalla configurazione della bilancia.">
                    <EuiSelect
                      value={scale.scale_command}
                      onChange={(e) => setScale({ ...scale, scale_command: e.target.value })}
                      options={[
                        { value: 'RALL', text: 'RALL — 83 caratteri (lordo + tara)' },
                        { value: 'READ', text: 'READ — 17 caratteri (peso netto)' },
                        { value: 'PID', text: 'PID — 48 caratteri (lordo + tara)' },
                      ]}
                    />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label="Finestra deduplicazione" helpText="Ignora frame identici entro N secondi.">
                    <EuiFieldNumber
                      min={0} max={60}
                      append="secondi"
                      value={scale.duplicate_window_seconds}
                      onChange={(e) => setScale({ ...scale, duplicate_window_seconds: e.target.value })}
                    />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiSpacer size="m" />
              <EuiCheckbox
                id="only_stable"
                label="Solo frame stabili (stability = ST)"
                checked={scale.only_stable}
                onChange={(e) => setScale({ ...scale, only_stable: e.target.checked })}
              />
              <EuiText size="xs" color="subdued" css={{ marginLeft: '1.6rem' }}>Scarta le letture instabili o in sovrappeso.</EuiText>
            </EuiPanel>

            <EuiSpacer size="m" />
            <EuiFlexGroup alignItems="center" gutterSize="m" wrap>
              <EuiFlexItem grow={false}>
                <EuiButton type="submit" fill isLoading={scaleSaving}>Salva configurazione bilancia</EuiButton>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiText size="s" color="subdued">
                  Riavvia il container per applicare: <EuiCode>docker compose restart socket-reader</EuiCode>
                </EuiText>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
        )}
      </div>

      {/* ══ SSO / OAuth ══════════════════════════════════════════════════════ */}
      <div>
        <PageSectionHeader
          title='Impostazioni SSO / OAuth'
          subtitle='Configurazione del provider OpenID Connect per il login federato.'
        />
        <EuiSpacer size="m" />

        {oidcLoading ? <EuiText color="subdued"><p>Caricamento...</p></EuiText> : (
          <EuiForm component="form" onSubmit={handleOidcSave}>
            {oidcError && <><Alert type="error">{oidcError}</Alert><EuiSpacer size="m" /></>}
            {oidcSuccess && <><Alert type="success">{oidcSuccess}</Alert><EuiSpacer size="m" /></>}

            <EuiPanel paddingSize="m" hasBorder>
              <EuiSwitch
                label="Abilita login SSO / OAuth"
                checked={oidc.oidc_enabled}
                onChange={(e) => setOidc({ ...oidc, oidc_enabled: e.target.checked })}
              />

              <EuiSpacer size="m" />

              <EuiFormRow label="Provider URL (discovery endpoint)">
                <EuiFieldText type="url" value={oidc.oidc_provider_url} onChange={(e) => setOidc({ ...oidc, oidc_provider_url: e.target.value })} placeholder="https://sso.example.com/realms/oilmill" />
              </EuiFormRow>
              <EuiSpacer size="s" />
              <EuiFlexGroup alignItems="center" gutterSize="s" wrap>
                <EuiFlexItem grow={false}>
                  <EuiButton size="s" onClick={handleOidcDiscovery} isLoading={oidcDiscovering}>
                    Auto-discovery OIDC
                  </EuiButton>
                </EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <EuiText size="xs" color="subdued">
                    Recupera automaticamente endpoint, callback consigliata, claim gruppi e scope.
                  </EuiText>
                </EuiFlexItem>
              </EuiFlexGroup>
              {oidcDiscoveryMessage && (
                <>
                  <EuiSpacer size="s" />
                  <EuiCallOut color="success" size="s" title={oidcDiscoveryMessage} />
                </>
              )}

              <EuiSpacer size="m" />
              <EuiFlexGroup gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label="Client ID">
                    <EuiFieldText value={oidc.oidc_client_id} onChange={(e) => setOidc({ ...oidc, oidc_client_id: e.target.value })} />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label="Client Secret">
                    <EuiFieldPassword type="dual" value={oidc.oidc_client_secret} onChange={(e) => setOidc({ ...oidc, oidc_client_secret: e.target.value })} />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>

              <EuiSpacer size="m" />
              <EuiFormRow label="Callback URL">
                <EuiFieldText type="url" value={oidc.oidc_callback_url} onChange={(e) => setOidc({ ...oidc, oidc_callback_url: e.target.value })} />
              </EuiFormRow>

              <EuiSpacer size="m" />
              <EuiFlexGroup gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label="Redirect dopo login">
                    <EuiFieldText value={oidc.oidc_login_redirect_url} onChange={(e) => setOidc({ ...oidc, oidc_login_redirect_url: e.target.value })} />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label="Claim gruppo">
                    <EuiFieldText value={oidc.oidc_group_attribute} onChange={(e) => setOidc({ ...oidc, oidc_group_attribute: e.target.value })} />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>

              <EuiSpacer size="m" />
              <EuiFormRow label="Scope">
                <EuiFieldText value={oidc.oidc_scopes} onChange={(e) => setOidc({ ...oidc, oidc_scopes: e.target.value })} />
              </EuiFormRow>

              <EuiSpacer size="m" />
              <EuiFormRow label="Mappa gruppi → ruoli (JSON)" helpText="Chiavi: admin, office, tablet, viewer. Valori: lista di nomi gruppo dal provider.">
                <EuiTextArea
                  value={oidc.oidc_role_map}
                  rows={8}
                  onChange={(e) => setOidc({ ...oidc, oidc_role_map: e.target.value })}
                  css={{ fontFamily: 'monospace' }}
                />
              </EuiFormRow>

              <EuiHorizontalRule />
              <EuiText size="s"><strong>Policy accesso SSO</strong></EuiText>
              <EuiSpacer size="s" />

              <EuiCheckbox
                id="oidc_allow_local_login"
                label="Consenti login locale (username/password) quando SSO è abilitato"
                checked={oidc.oidc_allow_local_login}
                onChange={(e) => setOidc({ ...oidc, oidc_allow_local_login: e.target.checked })}
              />
              <EuiSpacer size="s" />
              <EuiCheckbox
                id="oidc_auto_create_users"
                label={<>Crea automaticamente nuovi utenti SSO (con ruolo <em>viewer</em>)</>}
                checked={oidc.oidc_auto_create_users}
                onChange={(e) => setOidc({ ...oidc, oidc_auto_create_users: e.target.checked })}
              />

              <EuiSpacer size="m" />
              <EuiFormRow
                label="Utente SSO con email corrispondente a un account locale"
                helpText="Determina cosa succede quando l'email del provider SSO corrisponde a un utente locale esistente."
              >
                <EuiSelect
                  value={oidc.oidc_existing_user_policy}
                  onChange={(e) => setOidc({ ...oidc, oidc_existing_user_policy: e.target.value })}
                  options={[
                    { value: 'link_confirm', text: "Chiedi conferma all'utente per collegare gli account" },
                    { value: 'link_auto', text: 'Collega automaticamente per email (senza conferma)' },
                    { value: 'deny', text: "Nega l'accesso SSO" },
                    { value: 'create_separate', text: 'Crea un account SSO separato' },
                  ]}
                />
              </EuiFormRow>
            </EuiPanel>

            <EuiSpacer size="m" />
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem grow={false}>
                <EuiButton type="submit" fill isLoading={oidcSaving}>Salva impostazioni SSO</EuiButton>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButton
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
                </EuiButton>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
        )}
      </div>
    </div>
  )
}

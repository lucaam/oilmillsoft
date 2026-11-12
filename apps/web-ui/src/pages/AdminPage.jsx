import React, { useState, useEffect } from 'react'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckableCard,
  EuiCode,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFieldPassword,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiImage,
  EuiPageTemplate,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiTabbedContent,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { getApiConfig, getJsonHeaders } from '../config'
import { useNotificationContext } from '../notifications/NotificationProvider'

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

const defaultNotifications = {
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

function SaveBar({ isLoading, label, children }) {
  return (
    <EuiFlexGroup justifyContent="flexEnd" alignItems="center" gutterSize="m" wrap>
      {children && <EuiFlexItem grow={false}>{children}</EuiFlexItem>}
      <EuiFlexItem grow={false}>
        <EuiButton type="submit" fill isLoading={isLoading}>{label}</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

export default function AdminPage({ user }) {
  const config = getApiConfig()
  const { addToast } = useNotificationContext()
  const isAdmin = user?.role === 'superuser'

  const [scale, setScale] = useState(defaultScale)
  const [scaleLoading, setScaleLoading] = useState(true)
  const [scaleSaving, setScaleSaving] = useState(false)
  const [scaleError, setScaleError] = useState('')

  const [oidc, setOidc] = useState(defaultOidc)
  // Stored secrets are never sent back by the API: leaving the field empty keeps them.
  const [secretsSet, setSecretsSet] = useState({})
  const secretPlaceholder = (field) => (secretsSet[field] ? '•••••••• (impostato)' : '')
  const secretHint = (field) => (secretsSet[field] ? 'Valore già salvato: lascia vuoto per non modificarlo.' : undefined)
  const [notifications, setNotifications] = useState(defaultNotifications)
  const [appLoading, setAppLoading] = useState(true)
  const [oidcSaving, setOidcSaving] = useState(false)
  const [oidcError, setOidcError] = useState('')
  const [oidcDiscovering, setOidcDiscovering] = useState(false)
  const [notificationsSaving, setNotificationsSaving] = useState(false)
  const [notificationsError, setNotificationsError] = useState('')

  const [branding, setBranding] = useState(defaultBranding)
  const [brandingSaving, setBrandingSaving] = useState(false)
  const [brandingError, setBrandingError] = useState('')

  useEffect(() => {
    if (!isAdmin) return
    fetchScale()
    fetchAppSettings()
  }, [])

  const fetchAppSettings = async () => {
    setAppLoading(true)
    try {
      const r = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      if (!r.ok) throw new Error('Impossibile caricare le impostazioni applicative.')
      const d = await r.json()
      setBranding({
        mill_name: d.mill_name || 'OilMill',
        mill_logo_url: d.mill_logo_url || '',
        mill_logo_file: null,
        clear_mill_logo: false,
      })
      setSecretsSet({
        oidc_client_secret: Boolean(d.oidc_client_secret_is_set),
        notification_smtp_password: Boolean(d.notification_smtp_password_is_set),
        notification_sms_auth_token: Boolean(d.notification_sms_auth_token_is_set),
      })
      setOidc({
        oidc_enabled: !!d.oidc_enabled,
        oidc_provider_url: d.oidc_provider_url ?? '',
        oidc_client_id: d.oidc_client_id ?? '',
        // secrets are write-only: the API only says whether one is stored
        oidc_client_secret: '',
        oidc_callback_url: d.oidc_callback_url ?? '',
        oidc_login_redirect_url: d.oidc_login_redirect_url ?? '/',
        oidc_group_attribute: d.oidc_group_attribute ?? 'groups',
        oidc_scopes: d.oidc_scopes ?? 'openid email profile groups',
        oidc_allow_local_login: d.oidc_allow_local_login !== false,
        oidc_auto_create_users: d.oidc_auto_create_users !== false,
        oidc_existing_user_policy: d.oidc_existing_user_policy ?? 'link_confirm',
        oidc_role_map: JSON.stringify(d.oidc_role_map ?? {}, null, 2),
      })
      setNotifications({
        notification_email_enabled: !!d.notification_email_enabled,
        notification_smtp_host: d.notification_smtp_host || '',
        notification_smtp_port: d.notification_smtp_port?.toString() ?? '587',
        notification_smtp_username: d.notification_smtp_username || '',
        notification_smtp_password: '',
        notification_smtp_use_tls: d.notification_smtp_use_tls !== false,
        notification_from_email: d.notification_from_email || '',
        notification_sms_enabled: !!d.notification_sms_enabled,
        notification_sms_webhook_url: d.notification_sms_webhook_url || '',
        notification_sms_auth_token: '',
        notification_sms_sender: d.notification_sms_sender || '',
      })
    } catch (e) {
      setBrandingError(e.message)
    } finally {
      setAppLoading(false)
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

  const patchAppSettings = async (body, fallbackError) => {
    const r = await fetch(`${config.api.base}/app-settings/`, {
      method: 'PATCH',
      credentials: 'include',
      headers: getJsonHeaders({ includeCsrf: true }),
      body: JSON.stringify(body),
    })
    if (!r.ok) {
      const err = await r.json().catch(() => ({}))
      throw new Error(err.detail || fallbackError)
    }
    return r.json()
  }

  const handleScaleSave = async (e) => {
    e.preventDefault()
    setScaleError('')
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
      addToast({ title: 'Configurazione bilancia salvata', text: 'Per applicarla subito: docker compose restart socket-reader', color: 'success' })
    } catch (e) { setScaleError(e.message) } finally { setScaleSaving(false) }
  }

  const handleOidcSave = async (e) => {
    e.preventDefault()
    setOidcError('')
    let parsedRoleMap = {}
    try {
      parsedRoleMap = JSON.parse(oidc.oidc_role_map || '{}')
    } catch {
      setOidcError('Il campo mappa ruoli deve essere un JSON valido.')
      return
    }
    setOidcSaving(true)
    try {
      await patchAppSettings({ ...oidc, oidc_role_map: parsedRoleMap }, 'Errore salvando le impostazioni SSO.')
      addToast({ title: 'Impostazioni SSO salvate.', color: 'success' })
    } catch (err) { setOidcError(err.message) } finally { setOidcSaving(false) }
  }

  const handleOidcDiscovery = async () => {
    setOidcError('')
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
      if (!r.ok) throw new Error(data.detail || 'Auto-discovery OIDC fallita.')
      const suggested = data.suggested || {}
      setOidc((prev) => ({
        ...prev,
        oidc_provider_url: suggested.oidc_provider_url || prev.oidc_provider_url,
        oidc_callback_url: suggested.oidc_callback_url || prev.oidc_callback_url,
        oidc_group_attribute: suggested.oidc_group_attribute || prev.oidc_group_attribute,
        oidc_scopes: suggested.oidc_scopes || prev.oidc_scopes,
      }))
      addToast({ title: 'Discovery completata', text: `${data.issuer || data.resolved_discovery_url || 'provider'}: verifica i campi e salva.`, color: 'success' })
    } catch (err) {
      setOidcError(err.message || 'Errore durante auto-discovery OIDC.')
    } finally {
      setOidcDiscovering(false)
    }
  }

  const handleOidcSync = async () => {
    try {
      const r = await fetch(`${config.api.base}/app-settings/sync/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!r.ok) { const err = await r.json().catch(() => ({})); throw new Error(err.detail || 'Errore') }
      const d = await r.json()
      addToast({ title: 'Sincronizzazione avviata', text: d.task_id || JSON.stringify(d), color: 'success' })
    } catch (err) {
      addToast({ title: 'Errore sincronizzazione', text: err.message, color: 'danger' })
    }
  }

  const handleNotificationsSave = async (e) => {
    e.preventDefault()
    setNotificationsError('')
    setNotificationsSaving(true)
    try {
      await patchAppSettings({ ...notifications, notification_smtp_port: Number(notifications.notification_smtp_port) }, 'Errore salvando le notifiche cliente.')
      addToast({ title: 'Notifiche cliente salvate.', color: 'success' })
    } catch (err) { setNotificationsError(err.message) } finally { setNotificationsSaving(false) }
  }

  const handleBrandingSave = async (e) => {
    e.preventDefault()
    setBrandingError('')
    setBrandingSaving(true)
    try {
      let r
      if (branding.mill_logo_file || branding.clear_mill_logo) {
        const formData = new FormData()
        formData.append('mill_name', branding.mill_name || 'OilMill')
        if (branding.mill_logo_file) formData.append('mill_logo', branding.mill_logo_file)
        if (branding.clear_mill_logo) formData.append('clear_mill_logo', 'true')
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
      addToast({ title: 'Branding frantoio aggiornato.', color: 'success' })
    } catch (err) {
      setBrandingError(err.message)
    } finally {
      setBrandingSaving(false)
    }
  }

  if (!isAdmin) {
    return <EuiPageTemplate.EmptyPrompt iconType="lock" title={<h2>Accesso riservato</h2>} body={<p>Questa pagina è riservata agli amministratori.</p>} />
  }

  const setScaleField = (key) => (e) => setScale({ ...scale, [key]: e.target.value })
  const setOidcField = (key) => (e) => setOidc({ ...oidc, [key]: e.target.value })
  const setNotificationField = (key) => (e) => setNotifications({ ...notifications, [key]: e.target.value })
  const errorCallOut = (message) => message && <><EuiCallOut color="danger" iconType="error" title={message} /><EuiSpacer size="m" /></>

  const brandingTab = (
    <EuiForm component="form" onSubmit={handleBrandingSave}>
      {errorCallOut(brandingError)}
      <EuiDescribedFormGroup
        fullWidth
        title={<h2>Branding Frantoio</h2>}
        description="Imposta nome e logo usati nella navbar, nelle viste pubbliche e nel dashboard."
      >
        <EuiFormRow label="Nome frantoio" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={branding.mill_name} onChange={(e) => setBranding({ ...branding, mill_name: e.target.value })} placeholder="OilMill" />
        </EuiFormRow>
        <EuiFormRow label="Logo frantoio" fullWidth>
          <EuiFilePicker
            fullWidth
            accept="image/*"
            display="default"
            isLoading={appLoading}
            onChange={(files) => setBranding({ ...branding, mill_logo_file: files?.[0] || null, clear_mill_logo: false })}
          />
        </EuiFormRow>
        {branding.mill_logo_url && !branding.clear_mill_logo && (
          <EuiFormRow label="Logo attuale" fullWidth>
            <EuiFlexGroup alignItems="center" gutterSize="m" responsive={false}>
              <EuiFlexItem grow={false}><EuiImage src={branding.mill_logo_url} alt="Logo frantoio" size="s" hasShadow /></EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty size="s" color="danger" iconType="trash" onClick={() => setBranding({ ...branding, clear_mill_logo: true, mill_logo_file: null })}>
                  Rimuovi logo
                </EuiButtonEmpty>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFormRow>
        )}
      </EuiDescribedFormGroup>
      <SaveBar isLoading={brandingSaving} label="Salva branding frantoio" />
    </EuiForm>
  )

  const scaleTab = (
    <EuiForm component="form" onSubmit={handleScaleSave}>
      {errorCallOut(scaleError)}
      <EuiDescribedFormGroup
        fullWidth
        title={<h2>Configurazione Bilancia</h2>}
        description="Connessione al servizio di lettura dati (EGT / Extrim). Le modifiche si applicano al prossimo avvio del container socket-reader."
      >
        <EuiFormRow label="Modalità connessione" fullWidth>
          <EuiFlexGroup direction="column" gutterSize="s">
            {TRANSPORT_OPTIONS.map((opt) => (
              <EuiFlexItem key={opt.value}>
                <EuiCheckableCard
                  id={`transport-${opt.value}`}
                  name="transport_mode"
                  label={<strong>{opt.title}</strong>}
                  checked={scale.transport_mode === opt.value}
                  disabled={scaleLoading}
                  onChange={() => setScale({ ...scale, transport_mode: opt.value })}
                >
                  <EuiText size="s"><p>{opt.desc}</p></EuiText>
                  <EuiText size="xs" color="subdued"><p>{opt.hint}</p></EuiText>
                </EuiCheckableCard>
              </EuiFlexItem>
            ))}
          </EuiFlexGroup>
        </EuiFormRow>
      </EuiDescribedFormGroup>

      <EuiDescribedFormGroup fullWidth title={<h3>Parametri connessione</h3>} description="Indirizzi e porte in base alla modalità scelta.">
        {scale.transport_mode === 'tcp_listen' && (
          <>
            <EuiFormRow label="Interfaccia di ascolto" helpText="0.0.0.0 = tutte le interfacce di rete" fullWidth>
              <EuiFieldText fullWidth isLoading={scaleLoading} value={scale.listen_host} onChange={setScaleField('listen_host')} placeholder="0.0.0.0" />
            </EuiFormRow>
            <EuiFormRow label="Porta TCP" fullWidth>
              <EuiFieldNumber fullWidth isLoading={scaleLoading} min={1} max={65535} value={scale.scale_port} onChange={setScaleField('scale_port')} />
            </EuiFormRow>
          </>
        )}
        {scale.transport_mode === 'tcp_connect' && (
          <>
            <EuiFormRow label="Indirizzo IP bilancia" helpText="IP WiFi/LAN della bilancia" fullWidth>
              <EuiFieldText fullWidth isLoading={scaleLoading} value={scale.scale_host} onChange={setScaleField('scale_host')} placeholder="192.168.1.100" />
            </EuiFormRow>
            <EuiFormRow label="Porta TCP" fullWidth>
              <EuiFieldNumber fullWidth isLoading={scaleLoading} min={1} max={65535} value={scale.scale_port} onChange={setScaleField('scale_port')} />
            </EuiFormRow>
          </>
        )}
        {scale.transport_mode === 'serial' && (
          <>
            <EuiFormRow label="Porta seriale" fullWidth>
              <EuiFieldText fullWidth isLoading={scaleLoading} value={scale.serial_port} onChange={setScaleField('serial_port')} placeholder="/dev/ttyUSB0  oppure  COM1" />
            </EuiFormRow>
            <EuiFormRow label="Baud rate" fullWidth>
              <EuiSelect fullWidth isLoading={scaleLoading} value={scale.baudrate} onChange={setScaleField('baudrate')} options={[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => ({ value: b, text: String(b) }))} />
            </EuiFormRow>
            <EuiFormRow label="Parità" fullWidth>
              <EuiSelect
                fullWidth
                isLoading={scaleLoading}
                value={scale.parity}
                onChange={setScaleField('parity')}
                options={[
                  { value: 'N', text: 'N — None' },
                  { value: 'E', text: 'E — Even' },
                  { value: 'O', text: 'O — Odd' },
                ]}
              />
            </EuiFormRow>
            <EuiFormRow label="Data bits" fullWidth>
              <EuiSelect fullWidth isLoading={scaleLoading} value={scale.data_bits} onChange={setScaleField('data_bits')} options={[{ value: '7', text: '7' }, { value: '8', text: '8' }]} />
            </EuiFormRow>
            <EuiFormRow label="Stop bits" fullWidth>
              <EuiSelect fullWidth isLoading={scaleLoading} value={scale.stop_bits} onChange={setScaleField('stop_bits')} options={[{ value: '1', text: '1' }, { value: '1.5', text: '1.5' }, { value: '2', text: '2' }]} />
            </EuiFormRow>
          </>
        )}
      </EuiDescribedFormGroup>

      <EuiDescribedFormGroup fullWidth title={<h3>Opzioni parser</h3>} description="Impostazioni per il riconoscimento e il filtraggio dei frame ricevuti dalla bilancia.">
        <EuiFormRow label="Formato frame" helpText="Dipende dal modello e dalla configurazione della bilancia." fullWidth>
          <EuiSelect
            fullWidth
            isLoading={scaleLoading}
            value={scale.scale_command}
            onChange={setScaleField('scale_command')}
            options={[
              { value: 'RALL', text: 'RALL — 83 caratteri (lordo + tara)' },
              { value: 'READ', text: 'READ — 17 caratteri (peso netto)' },
              { value: 'PID', text: 'PID — 48 caratteri (lordo + tara)' },
            ]}
          />
        </EuiFormRow>
        <EuiFormRow label="Finestra deduplicazione" helpText="Ignora frame identici entro N secondi." fullWidth>
          <EuiFieldNumber fullWidth isLoading={scaleLoading} min={0} max={60} append="secondi" value={scale.duplicate_window_seconds} onChange={setScaleField('duplicate_window_seconds')} />
        </EuiFormRow>
        <EuiFormRow helpText="Scarta le letture instabili o in sovrappeso." fullWidth>
          <EuiSwitch
            label="Solo frame stabili (stability = ST)"
            disabled={scaleLoading}
            checked={scale.only_stable}
            onChange={(e) => setScale({ ...scale, only_stable: e.target.checked })}
          />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <SaveBar isLoading={scaleSaving} label="Salva configurazione bilancia">
        <EuiText size="s" color="subdued">Riavvia il container per applicare: <EuiCode>docker compose restart socket-reader</EuiCode></EuiText>
      </SaveBar>
    </EuiForm>
  )

  const ssoTab = (
    <EuiForm component="form" onSubmit={handleOidcSave}>
      {errorCallOut(oidcError)}
      {!user?.sso_available && (
        <>
          <EuiCallOut
            color="warning"
            iconType="lock"
            data-test-subj="sso-unavailable"
            title="SSO disattivato per questa installazione"
          >
            <p>Il login SSO è spento da <code>OILMILL_OIDC_ENABLED</code>: la configurazione resta salvata ma non viene usata.</p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiDescribedFormGroup
        fullWidth
        title={<h2>Impostazioni SSO / OAuth</h2>}
        description="Configurazione del provider OpenID Connect per il login federato."
      >
        <EuiFormRow fullWidth>
          <EuiSwitch label="Abilita login SSO / OAuth" disabled={appLoading || !user?.sso_available} checked={oidc.oidc_enabled} onChange={(e) => setOidc({ ...oidc, oidc_enabled: e.target.checked })} />
        </EuiFormRow>
        <EuiFormRow
          label="Provider URL (discovery endpoint)"
          helpText="Auto-discovery recupera endpoint, callback consigliata, claim gruppi e scope."
          fullWidth
        >
          <EuiFieldText
            fullWidth
            type="url"
            isLoading={appLoading}
            value={oidc.oidc_provider_url}
            onChange={setOidcField('oidc_provider_url')}
            placeholder="https://sso.example.com/realms/oilmill"
            append={<EuiButtonEmpty size="s" iconType="search" isLoading={oidcDiscovering} onClick={handleOidcDiscovery}>Auto-discovery</EuiButtonEmpty>}
          />
        </EuiFormRow>
        <EuiFormRow label="Client ID" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={oidc.oidc_client_id} onChange={setOidcField('oidc_client_id')} />
        </EuiFormRow>
        <EuiFormRow label="Client Secret" fullWidth helpText={secretHint('oidc_client_secret')}>
          <EuiFieldPassword fullWidth type="dual" isLoading={appLoading} value={oidc.oidc_client_secret} onChange={setOidcField('oidc_client_secret')} placeholder={secretPlaceholder('oidc_client_secret')} />
        </EuiFormRow>
        <EuiFormRow label="Callback URL" fullWidth>
          <EuiFieldText fullWidth type="url" isLoading={appLoading} value={oidc.oidc_callback_url} onChange={setOidcField('oidc_callback_url')} />
        </EuiFormRow>
        <EuiFormRow label="Redirect dopo login" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={oidc.oidc_login_redirect_url} onChange={setOidcField('oidc_login_redirect_url')} />
        </EuiFormRow>
        <EuiFormRow label="Claim gruppo" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={oidc.oidc_group_attribute} onChange={setOidcField('oidc_group_attribute')} />
        </EuiFormRow>
        <EuiFormRow label="Scope" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={oidc.oidc_scopes} onChange={setOidcField('oidc_scopes')} />
        </EuiFormRow>
        <EuiFormRow label="Mappa gruppi → ruoli (JSON)" helpText="Chiavi: superuser, admin, office, tablet, forklift, viewer. Valori: lista di nomi gruppo dal provider." fullWidth>
          <EuiTextArea fullWidth rows={8} isLoading={appLoading} value={oidc.oidc_role_map} onChange={setOidcField('oidc_role_map')} />
        </EuiFormRow>
      </EuiDescribedFormGroup>

      <EuiDescribedFormGroup fullWidth title={<h3>Policy accesso SSO</h3>} description="Regole per utenti locali e nuovi utenti provenienti dal provider.">
        <EuiFormRow fullWidth>
          <EuiSwitch
            label="Consenti login locale (username/password) quando SSO è abilitato"
            disabled={appLoading}
            checked={oidc.oidc_allow_local_login}
            onChange={(e) => setOidc({ ...oidc, oidc_allow_local_login: e.target.checked })}
          />
        </EuiFormRow>
        <EuiFormRow fullWidth>
          <EuiSwitch
            label="Crea automaticamente nuovi utenti SSO (con ruolo viewer)"
            disabled={appLoading}
            checked={oidc.oidc_auto_create_users}
            onChange={(e) => setOidc({ ...oidc, oidc_auto_create_users: e.target.checked })}
          />
        </EuiFormRow>
        <EuiFormRow
          label="Utente SSO con email corrispondente a un account locale"
          helpText="Determina cosa succede quando l'email del provider SSO corrisponde a un utente locale esistente."
          fullWidth
        >
          <EuiSelect
            fullWidth
            isLoading={appLoading}
            value={oidc.oidc_existing_user_policy}
            onChange={setOidcField('oidc_existing_user_policy')}
            options={[
              { value: 'link_confirm', text: "Chiedi conferma all'utente per collegare gli account" },
              { value: 'link_auto', text: 'Collega automaticamente per email (senza conferma)' },
              { value: 'deny', text: "Nega l'accesso SSO" },
              { value: 'create_separate', text: 'Crea un account SSO separato' },
            ]}
          />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <SaveBar isLoading={oidcSaving} label="Salva impostazioni SSO">
        <EuiButton iconType="refresh" onClick={handleOidcSync}>Sincronizza gruppi ora</EuiButton>
      </SaveBar>
    </EuiForm>
  )

  const notificationsTab = (
    <EuiForm component="form" onSubmit={handleNotificationsSave}>
      {errorCallOut(notificationsError)}
      <EuiDescribedFormGroup fullWidth title={<h2>Email (SMTP)</h2>} description="Canale email usato per gli invii manuali dalla coda.">
        <EuiFormRow fullWidth>
          <EuiSwitch label="Abilita email" disabled={appLoading} checked={notifications.notification_email_enabled} onChange={(e) => setNotifications({ ...notifications, notification_email_enabled: e.target.checked })} />
        </EuiFormRow>
        <EuiFormRow label="Host" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={notifications.notification_smtp_host} onChange={setNotificationField('notification_smtp_host')} />
        </EuiFormRow>
        <EuiFormRow label="Porta" fullWidth>
          <EuiFieldNumber fullWidth isLoading={appLoading} value={notifications.notification_smtp_port} onChange={setNotificationField('notification_smtp_port')} />
        </EuiFormRow>
        <EuiFormRow label="Username" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={notifications.notification_smtp_username} onChange={setNotificationField('notification_smtp_username')} />
        </EuiFormRow>
        <EuiFormRow label="Password" fullWidth helpText={secretHint('notification_smtp_password')}>
          <EuiFieldPassword fullWidth type="dual" isLoading={appLoading} value={notifications.notification_smtp_password} onChange={setNotificationField('notification_smtp_password')} placeholder={secretPlaceholder('notification_smtp_password')} />
        </EuiFormRow>
        <EuiFormRow label="Email mittente" fullWidth>
          <EuiFieldText fullWidth type="email" isLoading={appLoading} value={notifications.notification_from_email} onChange={setNotificationField('notification_from_email')} />
        </EuiFormRow>
        <EuiFormRow fullWidth>
          <EuiSwitch label="Usa TLS" disabled={appLoading} checked={notifications.notification_smtp_use_tls} onChange={(e) => setNotifications({ ...notifications, notification_smtp_use_tls: e.target.checked })} />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <EuiDescribedFormGroup fullWidth title={<h2>SMS</h2>} description="Gateway SMS tramite webhook.">
        <EuiFormRow fullWidth>
          <EuiSwitch label="Abilita SMS" disabled={appLoading} checked={notifications.notification_sms_enabled} onChange={(e) => setNotifications({ ...notifications, notification_sms_enabled: e.target.checked })} />
        </EuiFormRow>
        <EuiFormRow label="Webhook URL" fullWidth>
          <EuiFieldText fullWidth type="url" isLoading={appLoading} value={notifications.notification_sms_webhook_url} onChange={setNotificationField('notification_sms_webhook_url')} />
        </EuiFormRow>
        <EuiFormRow label="Auth token" fullWidth helpText={secretHint('notification_sms_auth_token')}>
          <EuiFieldPassword fullWidth type="dual" isLoading={appLoading} value={notifications.notification_sms_auth_token} onChange={setNotificationField('notification_sms_auth_token')} placeholder={secretPlaceholder('notification_sms_auth_token')} />
        </EuiFormRow>
        <EuiFormRow label="Mittente" fullWidth>
          <EuiFieldText fullWidth isLoading={appLoading} value={notifications.notification_sms_sender} onChange={setNotificationField('notification_sms_sender')} />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <SaveBar isLoading={notificationsSaving} label="Salva notifiche cliente" />
    </EuiForm>
  )

  const tabs = [
    { id: 'branding', name: 'Branding', content: brandingTab },
    { id: 'scale', name: 'Configurazione Bilancia', content: scaleTab },
    { id: 'sso', name: 'Impostazioni SSO', content: ssoTab },
    { id: 'notifications', name: 'Notifiche cliente', content: notificationsTab },
  ].map((tab) => ({ ...tab, content: <><EuiSpacer size="l" /><EuiPanel hasBorder paddingSize="l">{tab.content}</EuiPanel></> }))

  return (
    <>
      <EuiPageTemplate.Header pageTitle="Amministrazione" description="Configurazione di sistema riservata al superuser." />
      <EuiPageTemplate.Section restrictWidth={1100}>
        <EuiTabbedContent tabs={tabs} initialSelectedTab={tabs[0]} autoFocus="selected" />
      </EuiPageTemplate.Section>
    </>
  )
}

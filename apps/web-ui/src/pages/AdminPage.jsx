import { useState, useEffect } from 'react'
import { Trans, useTranslation } from 'react-i18next'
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
import { apiFetch, describeError } from '../lib/api'
import { useNotificationContext } from '../notifications/NotificationProvider'

// Labels in admin.scale.transport.<value>.{title,desc,hint}
const TRANSPORT_OPTIONS = ['tcp_listen', 'tcp_connect', 'serial']

// The backend accepts these logo formats only (no SVG: it could carry script).
const LOGO_TYPES = 'image/png,image/jpeg,image/webp,image/gif'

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
  only_stable: true,
}

// A person in no mapped group gets this role, or is refused (''). Never admin or superuser:
// the backend refuses them as defaults (services/sso.py).
const DEFAULT_ROLE_OPTIONS = ['', 'viewer', 'forklift', 'tablet', 'office']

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
  oidc_default_role: '',
  // no built-in map: an empty one gives nobody a role (the old defaults were too permissive)
  oidc_role_map: '{}',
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

function SaveBar({ isLoading, label, testSubj, children }) {
  return (
    <EuiFlexGroup justifyContent="flexEnd" alignItems="center" gutterSize="m" wrap>
      {children && <EuiFlexItem grow={false}>{children}</EuiFlexItem>}
      <EuiFlexItem grow={false}>
        <EuiButton type="submit" fill isLoading={isLoading} data-test-subj={testSubj}>{label}</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

export default function AdminPage({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const isAdmin = user?.role === 'superuser'

  const [scale, setScale] = useState(defaultScale)
  const [scaleLoading, setScaleLoading] = useState(true)
  const [scaleSaving, setScaleSaving] = useState(false)
  const [scaleError, setScaleError] = useState('')

  const [oidc, setOidc] = useState(defaultOidc)
  // OILMILL_OIDC_* set: manage.py configure_sso rewrites the SSO settings at every start
  const [ssoManagedByEnv, setSsoManagedByEnv] = useState(false)
  // Stored secrets are never sent back by the API: leaving the field empty keeps them.
  const [secretsSet, setSecretsSet] = useState({})
  const secretPlaceholder = (field) => (secretsSet[field] ? t('admin.secret_placeholder') : '')
  const secretHint = (field) => (secretsSet[field] ? t('admin.secret_hint') : undefined)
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

  // Loaded once, when the page opens: a language switch (a new `t`) must not reload the forms
  // and discard unsaved edits.
  useEffect(() => {
    if (!isAdmin) return
    fetchScale()
    fetchAppSettings()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fetchAppSettings = async () => {
    setAppLoading(true)
    try {
      const d = await apiFetch('/app-settings/')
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
        oidc_default_role: d.oidc_default_role ?? '',
        oidc_role_map: JSON.stringify(d.oidc_role_map ?? {}, null, 2),
      })
      setSsoManagedByEnv(Boolean(d.sso_managed_by_env))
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
      setBrandingError(describeError(e, t('admin.load_failed')))
    } finally {
      setAppLoading(false)
    }
  }

  const fetchScale = async () => {
    setScaleLoading(true)
    try {
      const d = await apiFetch('/admin/scale-config/')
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
        only_stable: d.only_stable !== false,
      })
    } catch (e) { setScaleError(describeError(e, t('admin.scale.load_failed'))) } finally { setScaleLoading(false) }
  }

  const patchAppSettings = (body) => apiFetch('/app-settings/', { method: 'PATCH', body })

  const handleScaleSave = async (e) => {
    e.preventDefault()
    setScaleError('')
    setScaleSaving(true)
    try {
      await apiFetch('/admin/scale-config/', {
        method: 'PATCH',
        body: {
          transport_mode: scale.transport_mode,
          scale_host: scale.scale_host,
          scale_port: Number(scale.scale_port),
          listen_host: scale.listen_host,
          serial_port: scale.serial_port,
          baudrate: Number(scale.baudrate),
          parity: scale.parity,
          data_bits: Number(scale.data_bits),
          stop_bits: scale.stop_bits,
          only_stable: scale.only_stable,
        },
      })
      addToast({ title: t('admin.scale.saved'), text: t('admin.scale.saved_hint'), color: 'success' })
    } catch (e) { setScaleError(describeError(e, t('admin.scale.save_failed'))) } finally { setScaleSaving(false) }
  }

  const handleOidcSave = async (e) => {
    e.preventDefault()
    setOidcError('')
    let parsedRoleMap = {}
    try {
      parsedRoleMap = JSON.parse(oidc.oidc_role_map || '{}')
    } catch {
      setOidcError(t('admin.sso.role_map_invalid'))
      return
    }
    setOidcSaving(true)
    try {
      await patchAppSettings({ ...oidc, oidc_role_map: parsedRoleMap })
      addToast({ title: t('admin.sso.saved'), color: 'success' })
    } catch (err) { setOidcError(describeError(err, t('admin.sso.save_failed'))) } finally { setOidcSaving(false) }
  }

  const handleOidcDiscovery = async () => {
    setOidcError('')
    if (!oidc.oidc_provider_url?.trim()) {
      setOidcError(t('admin.sso.provider_url_required'))
      return
    }
    setOidcDiscovering(true)
    try {
      const data = await apiFetch('/auth/oidc/discover/', { method: 'POST', body: { provider_url: oidc.oidc_provider_url } })
      const suggested = data.suggested || {}
      setOidc((prev) => ({
        ...prev,
        oidc_provider_url: suggested.oidc_provider_url || prev.oidc_provider_url,
        oidc_callback_url: suggested.oidc_callback_url || prev.oidc_callback_url,
        oidc_group_attribute: suggested.oidc_group_attribute || prev.oidc_group_attribute,
        oidc_scopes: suggested.oidc_scopes || prev.oidc_scopes,
      }))
      addToast({ title: t('admin.sso.discovery_done'), text: t('admin.sso.discovery_check', { provider: data.issuer || data.resolved_discovery_url || 'provider' }), color: 'success' })
    } catch (err) {
      setOidcError(describeError(err, t('admin.sso.discovery_failed')))
    } finally {
      setOidcDiscovering(false)
    }
  }

  const handleNotificationsSave = async (e) => {
    e.preventDefault()
    setNotificationsError('')
    setNotificationsSaving(true)
    try {
      await patchAppSettings({ ...notifications, notification_smtp_port: Number(notifications.notification_smtp_port) })
      addToast({ title: t('admin.notifications.saved'), color: 'success' })
    } catch (err) { setNotificationsError(describeError(err, t('admin.notifications.save_failed'))) } finally { setNotificationsSaving(false) }
  }

  const handleBrandingSave = async (e) => {
    e.preventDefault()
    setBrandingError('')
    setBrandingSaving(true)
    try {
      let body = { mill_name: branding.mill_name || 'OilMill' }
      if (branding.mill_logo_file || branding.clear_mill_logo) {
        body = new FormData()
        body.append('mill_name', branding.mill_name || 'OilMill')
        if (branding.mill_logo_file) body.append('mill_logo', branding.mill_logo_file)
        if (branding.clear_mill_logo) body.append('clear_mill_logo', 'true')
      }
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body })
      setBranding({
        mill_name: data.mill_name || 'OilMill',
        mill_logo_url: data.mill_logo_url || '',
        mill_logo_file: null,
        clear_mill_logo: false,
      })
      window.dispatchEvent(new CustomEvent('oilmill:refresh-branding'))
      addToast({ title: t('admin.branding.saved'), color: 'success' })
    } catch (err) {
      setBrandingError(describeError(err, t('admin.branding.save_failed')))
    } finally {
      setBrandingSaving(false)
    }
  }

  if (!isAdmin) {
    return <EuiPageTemplate.EmptyPrompt iconType="lock" title={<h2>{t('admin.restricted_title')}</h2>} body={<p>{t('admin.restricted_body')}</p>} />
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
        title={<h2>{t('admin.branding.title')}</h2>}
        description={t('admin.branding.description')}
      >
        <EuiFormRow label={t('admin.branding.name')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-mill-name" isLoading={appLoading} value={branding.mill_name} onChange={(e) => setBranding({ ...branding, mill_name: e.target.value })} placeholder="OilMill" />
        </EuiFormRow>
        <EuiFormRow label={t('admin.branding.logo')} helpText={t('admin.branding.logo_help')} fullWidth>
          <EuiFilePicker
            fullWidth
            data-test-subj="admin-mill-logo"
            initialPromptText={t('admin.branding.logo_prompt')}
            accept={LOGO_TYPES}
            display="default"
            isLoading={appLoading}
            onChange={(files) => setBranding({ ...branding, mill_logo_file: files?.[0] || null, clear_mill_logo: false })}
          />
        </EuiFormRow>
        {branding.mill_logo_url && !branding.clear_mill_logo && (
          <EuiFormRow label={t('admin.branding.current_logo')} fullWidth>
            <EuiFlexGroup alignItems="center" gutterSize="m" responsive={false}>
              <EuiFlexItem grow={false}><EuiImage src={branding.mill_logo_url} alt={t('admin.branding.logo')} size="s" hasShadow /></EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty size="s" color="danger" iconType="trash" data-test-subj="admin-remove-logo" onClick={() => setBranding({ ...branding, clear_mill_logo: true, mill_logo_file: null })}>
                  {t('admin.branding.remove_logo')}
                </EuiButtonEmpty>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFormRow>
        )}
      </EuiDescribedFormGroup>
      <SaveBar isLoading={brandingSaving} label={t('admin.branding.save')} testSubj="admin-branding-save" />
    </EuiForm>
  )

  const scaleTab = (
    <EuiForm component="form" onSubmit={handleScaleSave}>
      {errorCallOut(scaleError)}
      <EuiDescribedFormGroup
        fullWidth
        title={<h2>{t('admin.scale.title')}</h2>}
        description={t('admin.scale.description')}
      >
        <EuiFormRow label={t('admin.scale.transport_mode')} fullWidth>
          <EuiFlexGroup direction="column" gutterSize="s">
            {TRANSPORT_OPTIONS.map((mode) => (
              <EuiFlexItem key={mode}>
                <EuiCheckableCard
                  id={`transport-${mode}`}
                  data-test-subj={`admin-transport-${mode}`}
                  name="transport_mode"
                  label={<strong>{t(`admin.scale.transport.${mode}.title`)}</strong>}
                  checked={scale.transport_mode === mode}
                  disabled={scaleLoading}
                  onChange={() => setScale({ ...scale, transport_mode: mode })}
                >
                  <EuiText size="s"><p>{t(`admin.scale.transport.${mode}.desc`)}</p></EuiText>
                  <EuiText size="xs" color="subdued"><p>{t(`admin.scale.transport.${mode}.hint`)}</p></EuiText>
                </EuiCheckableCard>
              </EuiFlexItem>
            ))}
          </EuiFlexGroup>
        </EuiFormRow>
      </EuiDescribedFormGroup>

      <EuiDescribedFormGroup fullWidth title={<h3>{t('admin.scale.connection_title')}</h3>} description={t('admin.scale.connection_description')}>
        {scale.transport_mode === 'tcp_listen' && (
          <>
            <EuiFormRow label={t('admin.scale.listen_host')} helpText={t('admin.scale.listen_host_help')} fullWidth>
              <EuiFieldText fullWidth data-test-subj="admin-scale-listen-host" isLoading={scaleLoading} value={scale.listen_host} onChange={setScaleField('listen_host')} placeholder="0.0.0.0" />
            </EuiFormRow>
            <EuiFormRow label={t('admin.scale.tcp_port')} fullWidth>
              <EuiFieldNumber fullWidth data-test-subj="admin-scale-port" isLoading={scaleLoading} min={1} max={65535} value={scale.scale_port} onChange={setScaleField('scale_port')} />
            </EuiFormRow>
          </>
        )}
        {scale.transport_mode === 'tcp_connect' && (
          <>
            <EuiFormRow label={t('admin.scale.scale_host')} helpText={t('admin.scale.scale_host_help')} fullWidth>
              <EuiFieldText fullWidth data-test-subj="admin-scale-host" isLoading={scaleLoading} value={scale.scale_host} onChange={setScaleField('scale_host')} placeholder="192.168.1.100" />
            </EuiFormRow>
            <EuiFormRow label={t('admin.scale.tcp_port')} fullWidth>
              <EuiFieldNumber fullWidth data-test-subj="admin-scale-port" isLoading={scaleLoading} min={1} max={65535} value={scale.scale_port} onChange={setScaleField('scale_port')} />
            </EuiFormRow>
          </>
        )}
        {scale.transport_mode === 'serial' && (
          <>
            <EuiFormRow label={t('admin.scale.serial_port')} fullWidth>
              <EuiFieldText fullWidth data-test-subj="admin-scale-serial-port" isLoading={scaleLoading} value={scale.serial_port} onChange={setScaleField('serial_port')} placeholder={t('admin.scale.serial_port_placeholder')} />
            </EuiFormRow>
            <EuiFormRow label={t('admin.scale.baudrate')} fullWidth>
              <EuiSelect fullWidth data-test-subj="admin-scale-baudrate" isLoading={scaleLoading} value={scale.baudrate} onChange={setScaleField('baudrate')} options={[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => ({ value: b, text: String(b) }))} />
            </EuiFormRow>
            <EuiFormRow label={t('admin.scale.parity')} fullWidth>
              <EuiSelect
                fullWidth
                data-test-subj="admin-scale-parity"
                isLoading={scaleLoading}
                value={scale.parity}
                onChange={setScaleField('parity')}
                options={[
                  { value: 'N', text: t('admin.scale.parity_none') },
                  { value: 'E', text: t('admin.scale.parity_even') },
                  { value: 'O', text: t('admin.scale.parity_odd') },
                ]}
              />
            </EuiFormRow>
            <EuiFormRow label={t('admin.scale.data_bits')} fullWidth>
              <EuiSelect fullWidth data-test-subj="admin-scale-data-bits" isLoading={scaleLoading} value={scale.data_bits} onChange={setScaleField('data_bits')} options={[{ value: '7', text: '7' }, { value: '8', text: '8' }]} />
            </EuiFormRow>
            <EuiFormRow label={t('admin.scale.stop_bits')} fullWidth>
              <EuiSelect fullWidth data-test-subj="admin-scale-stop-bits" isLoading={scaleLoading} value={scale.stop_bits} onChange={setScaleField('stop_bits')} options={[{ value: '1', text: '1' }, { value: '1.5', text: '1.5' }, { value: '2', text: '2' }]} />
            </EuiFormRow>
          </>
        )}
      </EuiDescribedFormGroup>

      <EuiDescribedFormGroup fullWidth title={<h3>{t('admin.scale.parser_title')}</h3>} description={t('admin.scale.parser_description')}>
        <EuiFormRow helpText={t('admin.scale.only_stable_help')} fullWidth>
          <EuiSwitch
            data-test-subj="admin-scale-only-stable"
            label={t('admin.scale.only_stable')}
            disabled={scaleLoading}
            checked={scale.only_stable}
            onChange={(e) => setScale({ ...scale, only_stable: e.target.checked })}
          />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <SaveBar isLoading={scaleSaving} label={t('admin.scale.save')} testSubj="admin-scale-save">
        <EuiText size="s" color="subdued">{t('admin.scale.restart_hint')} <EuiCode>docker compose restart socket-reader</EuiCode></EuiText>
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
            title={t('admin.sso.disabled_title')}
          >
            <p><Trans i18nKey="admin.sso.disabled_body" components={{ code: <code /> }} /></p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {ssoManagedByEnv && (
        <>
          <EuiCallOut color="primary" iconType="info" data-test-subj="sso-managed-by-env" title={t('admin.sso.managed_title')}>
            <p><Trans i18nKey="admin.sso.managed_body" components={{ code: <code /> }} /></p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiDescribedFormGroup
        fullWidth
        title={<h2>{t('admin.sso.title')}</h2>}
        description={t('admin.sso.description')}
      >
        <EuiFormRow fullWidth>
          <EuiSwitch data-test-subj="admin-sso-enabled" label={t('admin.sso.enable')} disabled={appLoading || !user?.sso_available} checked={oidc.oidc_enabled} onChange={(e) => setOidc({ ...oidc, oidc_enabled: e.target.checked })} />
        </EuiFormRow>
        <EuiFormRow
          label={t('admin.sso.provider_url')}
          helpText={t('admin.sso.provider_url_help')}
          fullWidth
        >
          <EuiFieldText
            fullWidth
            data-test-subj="admin-sso-provider-url"
            type="url"
            isLoading={appLoading}
            value={oidc.oidc_provider_url}
            onChange={setOidcField('oidc_provider_url')}
            placeholder="https://sso.example.com/realms/oilmill"
            append={<EuiButtonEmpty size="s" iconType="search" data-test-subj="admin-sso-discover" isLoading={oidcDiscovering} onClick={handleOidcDiscovery}>{t('admin.sso.discover')}</EuiButtonEmpty>}
          />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.client_id')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sso-client-id" isLoading={appLoading} value={oidc.oidc_client_id} onChange={setOidcField('oidc_client_id')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.client_secret')} fullWidth helpText={secretHint('oidc_client_secret')}>
          <EuiFieldPassword fullWidth data-test-subj="admin-sso-client-secret" type="dual" isLoading={appLoading} value={oidc.oidc_client_secret} onChange={setOidcField('oidc_client_secret')} placeholder={secretPlaceholder('oidc_client_secret')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.callback_url')} helpText={t('admin.sso.callback_url_help')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sso-callback-url" type="url" isLoading={appLoading} value={oidc.oidc_callback_url} onChange={setOidcField('oidc_callback_url')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.login_redirect')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sso-login-redirect" isLoading={appLoading} value={oidc.oidc_login_redirect_url} onChange={setOidcField('oidc_login_redirect_url')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.group_claim')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sso-group-claim" isLoading={appLoading} value={oidc.oidc_group_attribute} onChange={setOidcField('oidc_group_attribute')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.scopes')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sso-scopes" isLoading={appLoading} value={oidc.oidc_scopes} onChange={setOidcField('oidc_scopes')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.role_map')} helpText={t('admin.sso.role_map_help')} fullWidth>
          <EuiTextArea fullWidth data-test-subj="admin-sso-role-map" rows={8} isLoading={appLoading} value={oidc.oidc_role_map} onChange={setOidcField('oidc_role_map')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.sso.default_role')} helpText={t('admin.sso.default_role_help')} fullWidth>
          <EuiSelect
            fullWidth
            data-test-subj="admin-sso-default-role"
            isLoading={appLoading}
            value={oidc.oidc_default_role}
            onChange={setOidcField('oidc_default_role')}
            options={DEFAULT_ROLE_OPTIONS.map((role) => ({ value: role, text: role ? t(`role_${role}`) : t('admin.sso.default_role_none') }))}
          />
        </EuiFormRow>
      </EuiDescribedFormGroup>

      <EuiDescribedFormGroup fullWidth title={<h3>{t('admin.sso.policy_title')}</h3>} description={t('admin.sso.policy_description')}>
        <EuiFormRow fullWidth>
          <EuiSwitch
            data-test-subj="admin-sso-allow-local"
            label={t('admin.sso.allow_local')}
            disabled={appLoading}
            checked={oidc.oidc_allow_local_login}
            onChange={(e) => setOidc({ ...oidc, oidc_allow_local_login: e.target.checked })}
          />
        </EuiFormRow>
        <EuiFormRow fullWidth>
          <EuiSwitch
            data-test-subj="admin-sso-auto-create"
            label={t('admin.sso.auto_create')}
            disabled={appLoading}
            checked={oidc.oidc_auto_create_users}
            onChange={(e) => setOidc({ ...oidc, oidc_auto_create_users: e.target.checked })}
          />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <SaveBar isLoading={oidcSaving} label={t('admin.sso.save')} testSubj="admin-sso-save" />
    </EuiForm>
  )

  const notificationsTab = (
    <EuiForm component="form" onSubmit={handleNotificationsSave}>
      {errorCallOut(notificationsError)}
      <EuiDescribedFormGroup fullWidth title={<h2>{t('admin.notifications.email_title')}</h2>} description={t('admin.notifications.email_description')}>
        <EuiFormRow fullWidth>
          <EuiSwitch data-test-subj="admin-email-enabled" label={t('admin.notifications.email_enable')} disabled={appLoading} checked={notifications.notification_email_enabled} onChange={(e) => setNotifications({ ...notifications, notification_email_enabled: e.target.checked })} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.smtp_host')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-smtp-host" isLoading={appLoading} value={notifications.notification_smtp_host} onChange={setNotificationField('notification_smtp_host')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.smtp_port')} fullWidth>
          <EuiFieldNumber fullWidth data-test-subj="admin-smtp-port" isLoading={appLoading} value={notifications.notification_smtp_port} onChange={setNotificationField('notification_smtp_port')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.smtp_username')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-smtp-username" isLoading={appLoading} value={notifications.notification_smtp_username} onChange={setNotificationField('notification_smtp_username')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.smtp_password')} fullWidth helpText={secretHint('notification_smtp_password')}>
          <EuiFieldPassword fullWidth data-test-subj="admin-smtp-password" type="dual" isLoading={appLoading} value={notifications.notification_smtp_password} onChange={setNotificationField('notification_smtp_password')} placeholder={secretPlaceholder('notification_smtp_password')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.from_email')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-from-email" type="email" isLoading={appLoading} value={notifications.notification_from_email} onChange={setNotificationField('notification_from_email')} />
        </EuiFormRow>
        <EuiFormRow fullWidth>
          <EuiSwitch data-test-subj="admin-smtp-tls" label={t('admin.notifications.use_tls')} disabled={appLoading} checked={notifications.notification_smtp_use_tls} onChange={(e) => setNotifications({ ...notifications, notification_smtp_use_tls: e.target.checked })} />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <EuiDescribedFormGroup fullWidth title={<h2>{t('admin.notifications.sms_title')}</h2>} description={t('admin.notifications.sms_description')}>
        <EuiFormRow fullWidth>
          <EuiSwitch data-test-subj="admin-sms-enabled" label={t('admin.notifications.sms_enable')} disabled={appLoading} checked={notifications.notification_sms_enabled} onChange={(e) => setNotifications({ ...notifications, notification_sms_enabled: e.target.checked })} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.sms_webhook')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sms-webhook" type="url" isLoading={appLoading} value={notifications.notification_sms_webhook_url} onChange={setNotificationField('notification_sms_webhook_url')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.sms_token')} fullWidth helpText={secretHint('notification_sms_auth_token')}>
          <EuiFieldPassword fullWidth data-test-subj="admin-sms-token" type="dual" isLoading={appLoading} value={notifications.notification_sms_auth_token} onChange={setNotificationField('notification_sms_auth_token')} placeholder={secretPlaceholder('notification_sms_auth_token')} />
        </EuiFormRow>
        <EuiFormRow label={t('admin.notifications.sms_sender')} fullWidth>
          <EuiFieldText fullWidth data-test-subj="admin-sms-sender" isLoading={appLoading} value={notifications.notification_sms_sender} onChange={setNotificationField('notification_sms_sender')} />
        </EuiFormRow>
      </EuiDescribedFormGroup>
      <SaveBar isLoading={notificationsSaving} label={t('admin.notifications.save')} testSubj="admin-notifications-save" />
    </EuiForm>
  )

  const tabs = [
    { id: 'branding', name: t('admin.tabs.branding'), content: brandingTab },
    { id: 'scale', name: t('admin.tabs.scale'), content: scaleTab },
    { id: 'sso', name: t('admin.tabs.sso'), content: ssoTab },
    { id: 'notifications', name: t('admin.tabs.notifications'), content: notificationsTab },
  ].map((tab) => ({ ...tab, 'data-test-subj': `admin-tab-${tab.id}`, content: <><EuiSpacer size="l" /><EuiPanel hasBorder paddingSize="l">{tab.content}</EuiPanel></> }))

  return (
    <>
      <EuiPageTemplate.Header pageTitle={t('admin.title')} description={t('admin.description')} />
      <EuiPageTemplate.Section restrictWidth={1100}>
        <EuiTabbedContent tabs={tabs} initialSelectedTab={tabs[0]} autoFocus="selected" />
      </EuiPageTemplate.Section>
    </>
  )
}

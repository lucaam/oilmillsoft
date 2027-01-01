import { useEffect, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Button, Center, Checkbox, Code, Group, Loader, NativeSelect, Paper, PasswordInput, Radio, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconLock, IconSearch } from '@tabler/icons-react'
import { apiFetch, describeError } from '../lib/api'
import { EmptyState, ErrorAlert, Notice, Page, notify, useTabParam } from '../ui'
import BrandingSection from './settings/BrandingSection'

// Labels in admin.scale.transport.<value>.{title,desc,hint}
const TRANSPORT_OPTIONS = ['tcp_listen', 'tcp_connect', 'serial']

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

const TABS = ['branding', 'scale', 'sso', 'notifications']
const BAUDRATES = ['1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200']

// A titled group of fields, with its line of description.
function Section({ title, description, order = 2, children }) {
  return (
    <Stack gap="sm">
      <div>
        <Title order={order} size={order === 2 ? 'h4' : 'h5'}>{title}</Title>
        {description && <Text size="sm" c="dimmed">{description}</Text>}
      </div>
      {children}
    </Stack>
  )
}

function SaveBar({ loading, label, testSubj, children }) {
  return (
    <Group justify="flex-end" align="center" gap="md" wrap="wrap">
      {children}
      <Button variant="filled" type="submit" loading={loading} data-test-subj={testSubj}>{label}</Button>
    </Group>
  )
}

// The superuser's configuration: the mill's name and logo, the scale reader, the SSO provider and
// the channels of the customer notices, one tab each. Read once, when the page opens: a language
// switch must not reload the forms and discard unsaved edits. Stored secrets are never sent back.
export default function AdminPage({ user }) {
  const { t } = useTranslation()
  const isAdmin = user?.role === 'superuser'
  const [tab, setTab] = useTabParam(TABS)

  const [scale, setScale] = useState(defaultScale)
  // the configuration as read, the read's failure
  const [scaleRead, setScaleRead] = useState(false)
  const [scaleLoadError, setScaleLoadError] = useState('')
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
  const [oidcSaving, setOidcSaving] = useState(false)
  const [oidcError, setOidcError] = useState('')
  const [oidcDiscovering, setOidcDiscovering] = useState(false)
  const [notificationsSaving, setNotificationsSaving] = useState(false)
  const [notificationsError, setNotificationsError] = useState('')

  // the GET /app-settings/ as it came, for the branding section; the load's failure
  const [appData, setAppData] = useState(null)
  const [loadError, setLoadError] = useState('')

  // Loaded once, when the page opens: a language switch (a new `t`) must not reload the forms
  // and discard unsaved edits.
  useEffect(() => {
    if (!isAdmin) return
    fetchScale()
    fetchAppSettings()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fetchAppSettings = async () => {
    try {
      const d = await apiFetch('/app-settings/')
      setAppData(d)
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
      setLoadError(describeError(e, t('admin.load_failed')))
    }
  }

  const retryAppSettings = () => {
    setLoadError('')
    fetchAppSettings()
  }

  const fetchScale = async () => {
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
      setScaleRead(true)
    } catch (e) { setScaleLoadError(describeError(e, t('admin.scale.load_failed'))) }
  }

  const retryScale = () => {
    setScaleLoadError('')
    fetchScale()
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
      notify.success(t('admin.scale.saved'), t('admin.scale.saved_hint'))
    } catch (e) { setScaleError(describeError(e, t('admin.scale.save_failed'))) } finally { setScaleSaving(false) }
  }

  const handleOidcSave = async (e) => {
    e.preventDefault()
    setOidcError('')
    let parsedRoleMap
    try {
      parsedRoleMap = JSON.parse(oidc.oidc_role_map || '{}')
    } catch {
      setOidcError(t('admin.sso.role_map_invalid'))
      return
    }
    setOidcSaving(true)
    try {
      await patchAppSettings({ ...oidc, oidc_role_map: parsedRoleMap })
      notify.success(t('admin.sso.saved'))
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
      notify.success(t('admin.sso.discovery_done'), t('admin.sso.discovery_check', { provider: data.issuer || 'provider' }))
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
      notify.success(t('admin.notifications.saved'))
    } catch (err) { setNotificationsError(describeError(err, t('admin.notifications.save_failed'))) } finally { setNotificationsSaving(false) }
  }

  if (!isAdmin) {
    return (
      <Page title={t('nav.admin')}>
        <EmptyState icon={<IconLock size={40} stroke={1.5} />} title={t('admin.restricted_title')} description={t('admin.restricted_body')} />
      </Page>
    )
  }

  const setScaleField = (key) => (event) => setScale({ ...scale, [key]: event.currentTarget.value })
  const setOidcField = (key) => (event) => setOidc({ ...oidc, [key]: event.currentTarget.value })
  const setNotificationField = (key) => (event) => setNotifications({ ...notifications, [key]: event.currentTarget.value })
  const secretProps = (field) => ({ placeholder: secretPlaceholder(field), description: secretHint(field) })

  // The tabs of GET /app-settings/ are edited only on the settings as read: without them a save
  // would send the defaults (no name, SSO off, no email). A failed read leaves the page's error.
  const withSettings = (form) => {
    if (appData) return form
    return loadError ? null : <Center py="md"><Loader size="sm" data-test-subj="admin-settings-loading" /></Center>
  }
  const brandingTab = loadError && !appData ? null : <BrandingSection settings={appData} onSaved={setAppData} />

  // the scale too is edited only on its configuration as read: a save of the defaults would
  // overwrite the reader's real settings
  const scaleTab = !scaleRead ? (
    scaleLoadError
      ? <ErrorAlert error={scaleLoadError} onRetry={retryScale} data-test-subj="admin-scale-error" />
      : <Center py="md"><Loader size="sm" data-test-subj="admin-scale-loading" /></Center>
  ) : (
    <form onSubmit={handleScaleSave} noValidate>
      <Stack gap="xl">
        <ErrorAlert error={scaleError} data-test-subj="admin-scale-error" />
        <Section title={t('admin.scale.title')} description={t('admin.scale.description')}>
          <Radio.Group label={t('admin.scale.transport_mode')} name="transport_mode" value={scale.transport_mode} onChange={(mode) => setScale({ ...scale, transport_mode: mode })}>
            <Stack gap="sm" mt="xs">
              {TRANSPORT_OPTIONS.map((mode) => (
                <Radio
                  key={mode}
                  value={mode}
                  label={<Text fw={600} size="sm" span>{t(`admin.scale.transport.${mode}.title`)}</Text>}
                  description={t(`admin.scale.transport.${mode}.desc`)}
                  wrapperProps={{ 'data-test-subj': `admin-transport-${mode}` }}
                />
              ))}
            </Stack>
          </Radio.Group>
        </Section>

        <Section order={3} title={t('admin.scale.connection_title')} description={t('admin.scale.connection_description')}>
          {scale.transport_mode === 'tcp_listen' && (
            <>
              <TextInput label={t('admin.scale.listen_host')} description={t('admin.scale.listen_host_help')} value={scale.listen_host} onChange={setScaleField('listen_host')} placeholder="0.0.0.0" data-test-subj="admin-scale-listen-host" />
              <TextInput type="number" min={1} max={65535} maw={320} label={t('admin.scale.tcp_port')} value={scale.scale_port} onChange={setScaleField('scale_port')} data-test-subj="admin-scale-port" />
            </>
          )}
          {scale.transport_mode === 'tcp_connect' && (
            <>
              <TextInput label={t('admin.scale.scale_host')} description={t('admin.scale.scale_host_help')} value={scale.scale_host} onChange={setScaleField('scale_host')} placeholder="192.168.1.100" data-test-subj="admin-scale-host" />
              <TextInput type="number" min={1} max={65535} maw={320} label={t('admin.scale.tcp_port')} value={scale.scale_port} onChange={setScaleField('scale_port')} data-test-subj="admin-scale-port" />
            </>
          )}
          {scale.transport_mode === 'serial' && (
            <>
              <TextInput label={t('admin.scale.serial_port')} value={scale.serial_port} onChange={setScaleField('serial_port')} placeholder={t('admin.scale.serial_port_placeholder')} data-test-subj="admin-scale-serial-port" />
              <NativeSelect label={t('admin.scale.baudrate')} value={scale.baudrate} onChange={setScaleField('baudrate')} data={BAUDRATES} data-test-subj="admin-scale-baudrate" />
              <NativeSelect
                label={t('admin.scale.parity')}
                value={scale.parity}
                onChange={setScaleField('parity')}
                data={[
                  { value: 'N', label: t('admin.scale.parity_none') },
                  { value: 'E', label: t('admin.scale.parity_even') },
                  { value: 'O', label: t('admin.scale.parity_odd') },
                ]}
                data-test-subj="admin-scale-parity"
              />
              <NativeSelect label={t('admin.scale.data_bits')} value={scale.data_bits} onChange={setScaleField('data_bits')} data={['7', '8']} data-test-subj="admin-scale-data-bits" />
              <NativeSelect label={t('admin.scale.stop_bits')} value={scale.stop_bits} onChange={setScaleField('stop_bits')} data={['1', '1.5', '2']} data-test-subj="admin-scale-stop-bits" />
            </>
          )}
        </Section>

        <Section order={3} title={t('admin.scale.parser_title')} description={t('admin.scale.parser_description')}>
          <Checkbox
            label={t('admin.scale.only_stable')}
            description={t('admin.scale.only_stable_help')}
            checked={scale.only_stable}
            onChange={(event) => setScale({ ...scale, only_stable: event.currentTarget.checked })}
            data-test-subj="admin-scale-only-stable"
          />
        </Section>
        <SaveBar loading={scaleSaving} label={t('admin.scale.save')} testSubj="admin-scale-save">
          <Text size="sm" c="dimmed">{t('admin.scale.restart_hint')} <Code>docker compose restart socket-reader</Code></Text>
        </SaveBar>
      </Stack>
    </form>
  )

  const ssoTab = withSettings(
    <form onSubmit={handleOidcSave} noValidate>
      <Stack gap="xl">
        <ErrorAlert error={oidcError} data-test-subj="admin-sso-error" />
        {!user?.sso_available && (
          <Notice tone="warning" title={t('admin.sso.disabled_title')} data-test-subj="sso-unavailable">
            <Trans i18nKey="admin.sso.disabled_body" components={{ code: <Code /> }} />
          </Notice>
        )}
        {ssoManagedByEnv && (
          <Notice tone="info" title={t('admin.sso.managed_title')} data-test-subj="sso-managed-by-env">
            <Trans i18nKey="admin.sso.managed_body" components={{ code: <Code /> }} />
          </Notice>
        )}
        <Section title={t('admin.sso.title')} description={t('admin.sso.description')}>
          <Checkbox
            label={t('admin.sso.enable')}
            disabled={!user?.sso_available}
            checked={oidc.oidc_enabled}
            onChange={(event) => setOidc({ ...oidc, oidc_enabled: event.currentTarget.checked })}
            data-test-subj="admin-sso-enabled"
          />
          <TextInput
            type="url"
            label={t('admin.sso.provider_url')}
            description={t('admin.sso.provider_url_help')}
            value={oidc.oidc_provider_url}
            onChange={setOidcField('oidc_provider_url')}
            placeholder="https://sso.example.com/realms/oilmill"
            rightSectionWidth={128}
            rightSection={(
              <Button size="compact-sm" variant="subtle" leftSection={<IconSearch size={14} />} loading={oidcDiscovering} onClick={handleOidcDiscovery} data-test-subj="admin-sso-discover">
                {t('admin.sso.discover')}
              </Button>
            )}
            data-test-subj="admin-sso-provider-url"
          />
          <TextInput label={t('admin.sso.client_id')} value={oidc.oidc_client_id} onChange={setOidcField('oidc_client_id')} data-test-subj="admin-sso-client-id" />
          <PasswordInput label={t('admin.sso.client_secret')} {...secretProps('oidc_client_secret')} value={oidc.oidc_client_secret} onChange={setOidcField('oidc_client_secret')} data-test-subj="admin-sso-client-secret" />
          <TextInput type="url" label={t('admin.sso.callback_url')} description={t('admin.sso.callback_url_help')} value={oidc.oidc_callback_url} onChange={setOidcField('oidc_callback_url')} data-test-subj="admin-sso-callback-url" />
          <TextInput label={t('admin.sso.login_redirect')} value={oidc.oidc_login_redirect_url} onChange={setOidcField('oidc_login_redirect_url')} data-test-subj="admin-sso-login-redirect" />
          <TextInput label={t('admin.sso.group_claim')} value={oidc.oidc_group_attribute} onChange={setOidcField('oidc_group_attribute')} data-test-subj="admin-sso-group-claim" />
          <TextInput label={t('admin.sso.scopes')} value={oidc.oidc_scopes} onChange={setOidcField('oidc_scopes')} data-test-subj="admin-sso-scopes" />
          <Textarea label={t('admin.sso.role_map')} description={t('admin.sso.role_map_help')} autosize minRows={6} styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)' } }} value={oidc.oidc_role_map} onChange={setOidcField('oidc_role_map')} data-test-subj="admin-sso-role-map" />
          <NativeSelect
            label={t('admin.sso.default_role')}
            description={t('admin.sso.default_role_help')}
            value={oidc.oidc_default_role}
            onChange={setOidcField('oidc_default_role')}
            data={DEFAULT_ROLE_OPTIONS.map((role) => ({ value: role, label: role ? t(`role_${role}`) : t('admin.sso.default_role_none') }))}
            data-test-subj="admin-sso-default-role"
          />
        </Section>

        <Section order={3} title={t('admin.sso.policy_title')} description={t('admin.sso.policy_description')}>
          <Checkbox
            label={t('admin.sso.allow_local')}
            checked={oidc.oidc_allow_local_login}
            onChange={(event) => setOidc({ ...oidc, oidc_allow_local_login: event.currentTarget.checked })}
            data-test-subj="admin-sso-allow-local"
          />
          <Checkbox
            label={t('admin.sso.auto_create')}
            checked={oidc.oidc_auto_create_users}
            onChange={(event) => setOidc({ ...oidc, oidc_auto_create_users: event.currentTarget.checked })}
            data-test-subj="admin-sso-auto-create"
          />
        </Section>
        <SaveBar loading={oidcSaving} label={t('admin.sso.save')} testSubj="admin-sso-save" />
      </Stack>
    </form>
  )

  const notificationsTab = withSettings(
    <form onSubmit={handleNotificationsSave} noValidate>
      <Stack gap="xl">
        <ErrorAlert error={notificationsError} data-test-subj="admin-notifications-error" />
        <Section title={t('admin.notifications.email_title')} description={t('admin.notifications.email_description')}>
          <Checkbox label={t('admin.notifications.email_enable')} checked={notifications.notification_email_enabled} onChange={(event) => setNotifications({ ...notifications, notification_email_enabled: event.currentTarget.checked })} data-test-subj="admin-email-enabled" />
          <TextInput label={t('admin.notifications.smtp_host')} value={notifications.notification_smtp_host} onChange={setNotificationField('notification_smtp_host')} data-test-subj="admin-smtp-host" />
          <TextInput type="number" maw={320} label={t('admin.notifications.smtp_port')} value={notifications.notification_smtp_port} onChange={setNotificationField('notification_smtp_port')} data-test-subj="admin-smtp-port" />
          <TextInput label={t('admin.notifications.smtp_username')} value={notifications.notification_smtp_username} onChange={setNotificationField('notification_smtp_username')} data-test-subj="admin-smtp-username" />
          <PasswordInput label={t('admin.notifications.smtp_password')} {...secretProps('notification_smtp_password')} value={notifications.notification_smtp_password} onChange={setNotificationField('notification_smtp_password')} data-test-subj="admin-smtp-password" />
          <TextInput type="email" label={t('admin.notifications.from_email')} value={notifications.notification_from_email} onChange={setNotificationField('notification_from_email')} data-test-subj="admin-from-email" />
          <Checkbox label={t('admin.notifications.use_tls')} checked={notifications.notification_smtp_use_tls} onChange={(event) => setNotifications({ ...notifications, notification_smtp_use_tls: event.currentTarget.checked })} data-test-subj="admin-smtp-tls" />
        </Section>
        <Section title={t('admin.notifications.sms_title')} description={t('admin.notifications.sms_description')}>
          <Checkbox label={t('admin.notifications.sms_enable')} checked={notifications.notification_sms_enabled} onChange={(event) => setNotifications({ ...notifications, notification_sms_enabled: event.currentTarget.checked })} data-test-subj="admin-sms-enabled" />
          <TextInput type="url" label={t('admin.notifications.sms_webhook')} value={notifications.notification_sms_webhook_url} onChange={setNotificationField('notification_sms_webhook_url')} data-test-subj="admin-sms-webhook" />
          <PasswordInput label={t('admin.notifications.sms_token')} {...secretProps('notification_sms_auth_token')} value={notifications.notification_sms_auth_token} onChange={setNotificationField('notification_sms_auth_token')} data-test-subj="admin-sms-token" />
          <TextInput label={t('admin.notifications.sms_sender')} value={notifications.notification_sms_sender} onChange={setNotificationField('notification_sms_sender')} data-test-subj="admin-sms-sender" />
        </Section>
        <SaveBar loading={notificationsSaving} label={t('admin.notifications.save')} testSubj="admin-notifications-save" />
      </Stack>
    </form>
  )

  const content = { branding: brandingTab, scale: scaleTab, sso: ssoTab, notifications: notificationsTab }[tab]
  return (
    <Page
      title={t('nav.admin')}
      description={t('admin.description')}
      help="admin"
      tabs={TABS.map((id) => ({ value: id, label: t(`admin.tabs.${id}`), 'data-test-subj': `admin-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
    >
      <ErrorAlert error={loadError} onRetry={retryAppSettings} data-test-subj="admin-load-error" />
      {content && <Paper withBorder p="lg" maw={1100}>{content}</Paper>}
    </Page>
  )
}

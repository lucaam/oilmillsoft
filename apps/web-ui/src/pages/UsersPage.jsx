import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldPassword,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPageTemplate,
  EuiRadioGroup,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../capabilities'
import DataTable from '../components/DataTable'
import useDialog from '../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { apiFetch, describeError, fetchAll, onResync } from '../lib/api'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import OnlineOnly, { useOnlineOnly } from '../offline/OnlineOnly'

// Roles in the order of the matrix (CLAUDE.md "Ruoli"); the labels are the shared role_* keys.
export const ROLES = ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer']
const roleLabel = (t, role) => t(`role_${role}`, { defaultValue: role })

const emptyCreate = {
  username: '',
  password: '',
  first_name: '',
  last_name: '',
  email: '',
  role: 'viewer',
}

// Users (docs/specs/fase-2-ux-offline.md §2.3, WP8): chips Active / Disabled, filter Role, one
// primary action per row (Change role, in a modal that names the change before applying it),
// the rest in ⋯ (reset password, activate or disable, delete) and the bulk delete. Nothing in a
// row changes an account at the first tap: no select, no clickable badge.
// User management is never offline (§3.1): those actions are disabled with the reason.
export default function UsersPage({ user }) {
  const { t } = useTranslation()
  const { confirm, alert, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  // an administrator neither sees nor grants the superuser role (the server refuses it too)
  const managesSuperusers = can(user, 'users.manage_superusers')
  const grantableRoles = useMemo(() => ROLES.filter((role) => managesSuperusers || role !== 'superuser'), [managesSuperusers])

  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [createForm, setCreateForm] = useState(emptyCreate)
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)
  const [roleTarget, setRoleTarget] = useState(null)
  const [nextRole, setNextRole] = useState('')
  const [roleError, setRoleError] = useState('')
  const [resetTarget, setResetTarget] = useState(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetError, setResetError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  const fetchUsers = useCallback(async () => {
    try {
      setUsers(await fetchAll('/users/'))
      setLoadError('')
    } catch (err) {
      // the list keeps what it had: a failed reload is an error, never "no users"
      setLoadError(describeError(err, t('users.load_failed')))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    fetchUsers()
    return onResync(fetchUsers)
  }, [fetchUsers])

  // one account change at a time (double taps, a second dialog over the first)
  const exclusive = async (work) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await work()
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const isSelf = (target) => target.username === user?.username
  const canManageUser = (target) => managesSuperusers || target.role !== 'superuser'

  const items = useMemo(() => users.map((target) => ({
    ...target,
    full_name: [target.first_name, target.last_name].filter(Boolean).join(' '),
    role_label: roleLabel(t, target.role),
    // chips: precomputed flags (is:active, is:disabled)
    active: Boolean(target.is_active),
    disabled: !target.is_active,
  })), [users, t])

  // `saving` is set inside the exclusive work: when another account change is running,
  // exclusive() does nothing and the form must not stay "loading" forever
  const handleCreate = (event) => {
    event.preventDefault()
    if (saving) return
    exclusive(async () => {
      setSaving(true)
      setCreateError('')
      try {
        const data = await apiFetch('/users/', { method: 'POST', body: createForm })
        // the undo exists only once the account does
        if (data?.id) {
          undoStore.setLastAction({ type: 'user_create', page: 'users', description: t('users.undo_create', { username: data.username }), undo: { endpoint: `/users/${data.id}/delete/`, method: 'DELETE' } })
        }
        setCreateForm(emptyCreate)
        setShowCreate(false)
        addToast({ title: t('users.created'), text: data?.username, color: 'success' })
        await fetchUsers()
      } catch (err) {
        setCreateError(describeError(err, t('users.create_failed')))
      } finally {
        setSaving(false)
      }
    })
  }

  const openRoleChange = (target) => {
    setRoleTarget(target)
    setNextRole(target.role)
    setRoleError('')
  }
  const closeRoleChange = () => {
    setRoleTarget(null)
    setRoleError('')
  }

  const handleRoleChange = () => exclusive(async () => {
    const target = roleTarget
    if (!target || nextRole === target.role) return
    try {
      await apiFetch(`/users/${target.id}/update-role/`, { method: 'PATCH', body: { role: nextRole } })
      undoStore.setLastAction({ type: 'user_role_change', page: 'users', description: t('users.undo_role', { username: target.username, role: roleLabel(t, target.role) }), undo: { endpoint: `/users/${target.id}/update-role/`, method: 'PATCH', body: { role: target.role } } })
      addToast({ title: t('users.role_changed', { username: target.username, role: roleLabel(t, nextRole) }), color: 'success' })
      setRoleTarget(null)
      await fetchUsers()
    } catch (err) {
      // e.g. "you cannot change your own role": the modal stays open with the reason
      setRoleError(describeError(err, t('users.request_failed')))
    }
  })

  const handleToggleActive = (target) => exclusive(async () => {
    const activating = !target.is_active
    if (!activating && !(await confirm(t('users.disable_confirm', { username: target.username }), { title: t('users.disable_title'), confirmText: t('users.disable'), danger: true }))) return
    try {
      await apiFetch(`/users/${target.id}/update-role/`, { method: 'PATCH', body: { is_active: activating } })
      undoStore.setLastAction({ type: 'user_toggle_active', page: 'users', description: t(activating ? 'users.undo_activate' : 'users.undo_disable', { username: target.username }), undo: { endpoint: `/users/${target.id}/update-role/`, method: 'PATCH', body: { is_active: target.is_active } } })
      addToast({ title: t(activating ? 'users.activated' : 'users.disabled', { username: target.username }), color: 'success' })
    } catch (err) {
      addToast({ title: describeError(err, t('users.request_failed')), color: 'danger' })
    } finally {
      await fetchUsers()
    }
  })

  const handleDelete = (target) => exclusive(async () => {
    if (!(await confirm(t('users.delete_confirm', { username: target.username }), { title: t('users.delete_user_title'), confirmText: t('users.delete'), danger: true }))) return
    try {
      // no undo for deletions: a deleted account cannot be recreated without its password
      await apiFetch(`/users/${target.id}/delete/`, { method: 'DELETE' })
      addToast({ title: t('users.deleted', { username: target.username }), color: 'success' })
    } catch (err) {
      addToast({ title: describeError(err, t('users.request_failed')), color: 'danger' })
    } finally {
      await fetchUsers()
    }
  })

  const handleBulkDelete = (selected, clearSelection) => exclusive(async () => {
    if (offline.disabled) {
      addToast({ title: t('users.offline_reason'), color: 'warning' })
      return
    }
    const deletable = selected.filter((target) => !isSelf(target) && canManageUser(target))
    if (deletable.length === 0) {
      await alert(t('users.bulk_none'), { title: t('users.bulk_none_title') })
      return
    }
    if (!(await confirm(t('users.bulk_confirm', { count: deletable.length }), { title: t('users.bulk_title'), confirmText: t('users.delete'), danger: true }))) return
    // every deletion is checked: a refused one (the last superuser, one already gone) is reported
    const results = await Promise.allSettled(deletable.map((target) => apiFetch(`/users/${target.id}/delete/`, { method: 'DELETE' })))
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length > 0) {
      addToast({ title: t('users.bulk_failed', { count: failed.length }), text: describeError(failed[0].reason, t('users.request_failed')), color: 'danger' })
    }
    clearSelection()
    await fetchUsers()
  })

  const handleResetPassword = (event) => {
    event.preventDefault()
    exclusive(async () => {
      setResetError('')
      try {
        await apiFetch(`/users/${resetTarget.id}/reset-password/`, { method: 'POST', body: { password: resetPassword } })
        addToast({ title: t('users.password_updated', { username: resetTarget.username }), color: 'success' })
        setResetTarget(null)
        setResetPassword('')
      } catch (err) {
        setResetError(describeError(err, t('users.reset_failed')))
      }
    })
  }

  const columns = [
    {
      field: 'username',
      name: t('users.username_col'),
      hideable: false,
      mobileOptions: { header: false, enlarge: true },
      render: (username, target) => (
        <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}><strong>{username}</strong></EuiFlexItem>
          {isSelf(target) && <EuiFlexItem grow={false}><EuiBadge color="hollow" data-test-subj="users-you">{t('users.you')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    { id: 'full_name', field: 'full_name', name: t('users.name_col'), render: (value, target) => value || target.email || '—' },
    { id: 'email', field: 'email', name: t('users.email'), defaultHidden: true, render: (value) => value || '—' },
    { id: 'role', field: 'role_label', name: t('users.role_col'), render: (_value, target) => <EuiBadge color="hollow" data-test-subj="users-role">{target.role_label}</EuiBadge> },
    {
      id: 'is_active',
      field: 'is_active',
      name: t('users.active_col'),
      render: (value) => (
        <EuiBadge color={value ? 'success' : 'danger'} data-test-subj="users-status">{value ? t('users.active_label') : t('users.disabled_label')}</EuiBadge>
      ),
    },
  ]

  const offlineText = offline.disabled ? t('users.offline_reason') : null
  const actions = [
    {
      name: t('users.reset_password'),
      description: offlineText ?? t('users.reset_password'),
      icon: 'lock',
      type: 'icon',
      'data-test-subj': 'users-reset-password',
      enabled: (target) => !offline.disabled && !busy && canManageUser(target),
      onClick: (target) => { setResetTarget(target); setResetPassword(''); setResetError('') },
    },
    {
      name: t('users.disable'),
      description: offlineText ?? t('users.disable_hint'),
      icon: 'minusInCircle',
      type: 'icon',
      'data-test-subj': 'users-deactivate',
      available: (target) => Boolean(target.is_active),
      // the server refuses disabling oneself: never offered
      enabled: (target) => !offline.disabled && !busy && !isSelf(target) && canManageUser(target),
      onClick: handleToggleActive,
    },
    {
      name: t('users.activate'),
      description: offlineText ?? t('users.activate_hint'),
      icon: 'checkInCircleFilled',
      type: 'icon',
      'data-test-subj': 'users-activate',
      available: (target) => !target.is_active,
      enabled: (target) => !offline.disabled && !busy && canManageUser(target),
      onClick: handleToggleActive,
    },
    {
      name: t('users.delete_user_title'),
      description: offlineText ?? t('users.delete_user_title'),
      icon: 'trash',
      type: 'icon',
      color: 'danger',
      'data-test-subj': 'users-delete',
      enabled: (target) => !offline.disabled && !busy && !isSelf(target) && canManageUser(target),
      onClick: handleDelete,
    },
  ]

  const primaryAction = (target) => ({
    name: t('users.change_role'),
    icon: 'usersRolesApp',
    color: 'text',
    // oneself (the server refuses it), a superuser for an administrator, or offline
    isDisabled: offline.disabled || busy || isSelf(target) || !canManageUser(target),
    onClick: openRoleChange,
    'data-test-subj': 'users-change-role',
  })

  const closeCreate = () => { setShowCreate(false); setCreateForm(emptyCreate); setCreateError('') }
  const closeReset = () => { setResetTarget(null); setResetPassword(''); setResetError('') }
  const buttonCss = touch ? TOUCH_TARGET : undefined
  const roleChanged = roleTarget && nextRole && nextRole !== roleTarget.role

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('users.title')}
        rightSideItems={[
          <OnlineOnly key="new">
            <EuiButton fill iconType="plus" data-test-subj="users-new" size={touch ? 'm' : 's'} css={buttonCss} onClick={() => { setShowCreate(true); setCreateError('') }}>
              {t('users.new_user')}
            </EuiButton>
          </OnlineOnly>,
        ]}
      />
      <EuiPageTemplate.Section>
        {offlineText && (
          <>
            <EuiText size="s" color="subdued" data-test-subj="users-offline-reason"><p>{offlineText}</p></EuiText>
            <EuiSpacer size="s" />
          </>
        )}
        <DataTable
          tableId="users"
          urlState
          loading={loading}
          error={loadError || undefined}
          onRetry={fetchUsers}
          items={items}
          columns={columns}
          actions={actions}
          primaryAction={primaryAction}
          quickFilters={[
            { id: 'active', label: t('users.chip_active'), clause: 'is:active' },
            { id: 'disabled', label: t('users.chip_disabled'), clause: 'is:disabled' },
          ]}
          filters={[{
            type: 'field_value_selection',
            field: 'role',
            name: t('users.role_col'),
            multiSelect: false,
            options: grantableRoles.map((role) => ({ value: role, name: roleLabel(t, role) })),
          }]}
          rowHeader="username"
          caption={t('users.caption')}
          searchProps={{ placeholder: t('users.search') }}
          noItemsMessage={t('users.none')}
          initialSort={{ field: 'username', direction: 'asc' }}
          rowProps={(target) => ({ 'data-test-subj': `users-row-${target.username}` })}
          bulkActions={[{ name: t('users.delete_selected'), icon: 'trash', color: 'danger', 'data-test-subj': 'users-bulk-delete', onClick: handleBulkDelete, disabled: offline.disabled, disabledReason: offline.reason }]}
        />
      </EuiPageTemplate.Section>

      {showCreate && (
        <EuiFlyout onClose={closeCreate} size="s" ownFocus aria-labelledby="create-user-title" data-test-subj="users-create-flyout">
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="create-user-title">{t('users.create_new')}</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="create-user-form" onSubmit={handleCreate} isInvalid={Boolean(createError)} error={createError}>
              <EuiFormRow label={t('users.username')} fullWidth>
                <EuiFieldText
                  fullWidth
                  required
                  data-test-subj="users-create-username"
                  value={createForm.username}
                  onChange={(e) => setCreateForm({ ...createForm, username: e.target.value.trim() })}
                  placeholder={t('users.username_placeholder')}
                  autoComplete="off"
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.password')} helpText={t('users.password_hint')} fullWidth>
                <EuiFieldPassword
                  fullWidth
                  required
                  data-test-subj="users-create-password"
                  type="dual"
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  autoComplete="new-password"
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.role')} fullWidth>
                <EuiSelect
                  fullWidth
                  data-test-subj="users-create-role"
                  value={createForm.role}
                  onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                  options={grantableRoles.map((role) => ({ value: role, text: roleLabel(t, role) }))}
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.first_name')} fullWidth>
                <EuiFieldText fullWidth data-test-subj="users-create-first-name" value={createForm.first_name} onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.last_name')} fullWidth>
                <EuiFieldText fullWidth data-test-subj="users-create-last-name" value={createForm.last_name} onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.email')} fullWidth>
                <EuiFieldText fullWidth type="email" inputMode="email" data-test-subj="users-create-email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
              </EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
              <EuiFlexItem grow={false}><EuiButtonEmpty data-test-subj="users-create-cancel" css={buttonCss} onClick={closeCreate}>{t('users.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton type="submit" form="create-user-form" fill isLoading={saving} isDisabled={saving} css={buttonCss} data-test-subj="users-create-submit">{t('users.create_user')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      {roleTarget && (
        <EuiModal onClose={closeRoleChange} maxWidth={520} data-test-subj="users-role-modal" aria-labelledby="users-role-title">
          <EuiModalHeader>
            <EuiModalHeaderTitle id="users-role-title">{t('users.change_role_for', { username: roleTarget.username })}</EuiModalHeaderTitle>
          </EuiModalHeader>
          <EuiModalBody>
            <EuiText size="s"><p>{t('users.current_role', { role: roleLabel(t, roleTarget.role) })}</p></EuiText>
            <EuiSpacer size="m" />
            <EuiRadioGroup
              name="users-role"
              legend={{ children: t('users.new_role') }}
              data-test-subj="users-role-options"
              idSelected={`users-role-${nextRole}`}
              onChange={(id) => { setNextRole(id.replace('users-role-', '')); setRoleError('') }}
              options={grantableRoles.map((role) => ({
                id: `users-role-${role}`,
                label: roleLabel(t, role),
                'data-test-subj': `users-role-${role}`,
                css: touch ? { minHeight: 48, alignItems: 'center' } : undefined,
              }))}
            />
            {roleChanged && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut size="s" color="warning" iconType="usersRolesApp" data-test-subj="users-role-summary"
                  title={t('users.role_change_summary', { username: roleTarget.username, from: roleLabel(t, roleTarget.role), to: roleLabel(t, nextRole) })}
                />
              </>
            )}
            {roleError && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut size="s" color="danger" iconType="error" title={roleError} data-test-subj="users-role-error" />
              </>
            )}
          </EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty data-test-subj="users-role-cancel" css={buttonCss} onClick={closeRoleChange}>{t('users.cancel')}</EuiButtonEmpty>
            <OnlineOnly>
              <EuiButton fill css={buttonCss} isDisabled={!roleChanged || busy} isLoading={busy} onClick={handleRoleChange} data-test-subj="users-role-confirm">
                {t('users.confirm_role')}
              </EuiButton>
            </OnlineOnly>
          </EuiModalFooter>
        </EuiModal>
      )}

      {resetTarget && (
        <EuiModal onClose={closeReset} maxWidth={480} data-test-subj="users-reset-modal" aria-labelledby="users-reset-title">
          <EuiModalHeader>
            <EuiModalHeaderTitle id="users-reset-title">{t('users.reset_password_for', { username: resetTarget.username })}</EuiModalHeaderTitle>
          </EuiModalHeader>
          <EuiModalBody>
            <EuiForm component="form" id="reset-password-form" onSubmit={handleResetPassword}>
              <EuiFormRow label={t('users.new_password_placeholder')} helpText={t('users.password_hint')} isInvalid={Boolean(resetError)} error={resetError} fullWidth>
                <EuiFieldPassword
                  fullWidth
                  required
                  type="dual"
                  data-test-subj="users-reset-new-password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </EuiFormRow>
            </EuiForm>
          </EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty data-test-subj="users-reset-cancel" css={buttonCss} onClick={closeReset}>{t('users.cancel')}</EuiButtonEmpty>
            <OnlineOnly>
              <EuiButton type="submit" form="reset-password-form" fill css={buttonCss} isLoading={busy} isDisabled={busy} data-test-subj="users-reset-submit">{t('users.update_password')}</EuiButton>
            </OnlineOnly>
          </EuiModalFooter>
        </EuiModal>
      )}
    </>
  )
}

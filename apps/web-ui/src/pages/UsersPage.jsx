import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, NativeSelect, PasswordInput, Radio, Stack, Text, TextInput } from '@mantine/core'
import { IconCircleCheck, IconCircleMinus, IconLock, IconPlus, IconTrash, IconUserShield } from '@tabler/icons-react'
import { can } from '../capabilities'
import { ApiError, apiFetch, describeError, fetchAll, onResync } from '../lib/api'
import undoStore, { withUndo } from '../lib/undoStore'
import OnlineOnly, { useOnlineOnly } from '../offline/OnlineOnly'
import { ConfirmModal, DataTable, ErrorAlert, FormDrawer, Notice, Page, StatusBadge, notify } from '../ui'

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
const CREATE_FORM_ID = 'create-user-form'
// the server keeps an account with operations to preserve: it offers to disable it instead
const KEPT_FOR_HISTORY = 'user_has_regulatory_history'
const keptForHistory = (error) => error instanceof ApiError && error.code === KEPT_FOR_HISTORY
const RESET_FORM_ID = 'reset-password-form'

// Users: chips Active / Disabled, filter Role, one primary action per row (Change role, in a
// modal that names the change before applying it), the rest in ⋯ (reset password, activate or
// disable, delete) and the bulk delete. Nothing in a row changes an account at the first tap.
// User management is never offline: those actions are disabled with the reason.
export default function UsersPage({ user }) {
  const { t } = useTranslation()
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
  // { kind: 'disable' | 'delete' | 'keep', target } or { kind: 'bulk', targets, clearSelection } while asking
  const [confirming, setConfirming] = useState(null)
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
  const ask = (question) => {
    if (!busyRef.current) setConfirming(question)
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
        const data = await withUndo(async () => {
          const created = await apiFetch('/users/', { method: 'POST', body: createForm })
          // the undo exists only once the account does
          if (created?.id) {
            undoStore.setLastAction({ type: 'user_create', page: 'users', description: t('users.undo_create', { username: created.username }), undo: { endpoint: `/users/${created.id}/delete/`, method: 'DELETE' } })
          }
          return created
        })
        setCreateForm(emptyCreate)
        setShowCreate(false)
        notify.success(t('users.created'), data?.username)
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
      await withUndo(async () => {
        await apiFetch(`/users/${target.id}/update-role/`, { method: 'PATCH', body: { role: nextRole } })
        undoStore.setLastAction({ type: 'user_role_change', page: 'users', description: t('users.undo_role', { username: target.username, role: roleLabel(t, target.role) }), undo: { endpoint: `/users/${target.id}/update-role/`, method: 'PATCH', body: { role: target.role } } })
      })
      notify.success(t('users.role_changed', { username: target.username, role: roleLabel(t, nextRole) }))
      setRoleTarget(null)
      await fetchUsers()
    } catch (err) {
      // e.g. "you cannot change your own role": the modal stays open with the reason
      setRoleError(describeError(err, t('users.request_failed')))
    }
  })

  const toggleActive = (target) => exclusive(async () => {
    const activating = !target.is_active
    try {
      await withUndo(async () => {
        await apiFetch(`/users/${target.id}/update-role/`, { method: 'PATCH', body: { is_active: activating } })
        undoStore.setLastAction({ type: 'user_toggle_active', page: 'users', description: t(activating ? 'users.undo_activate' : 'users.undo_disable', { username: target.username }), undo: { endpoint: `/users/${target.id}/update-role/`, method: 'PATCH', body: { is_active: target.is_active } } })
      })
      notify.success(t(activating ? 'users.activated' : 'users.disabled', { username: target.username }))
    } catch (err) {
      notify.error(err, t('users.request_failed'))
    } finally {
      await fetchUsers()
    }
  })
  const handleToggleActive = (target) => (target.is_active ? ask({ kind: 'disable', target }) : toggleActive(target))

  const deleteUser = (target) => exclusive(async () => {
    try {
      // no undo for deletions: a deleted account cannot be recreated without its password
      await apiFetch(`/users/${target.id}/delete/`, { method: 'DELETE' })
      notify.success(t('users.deleted', { username: target.username }))
    } catch (err) {
      if (keptForHistory(err) && target.is_active) setConfirming({ kind: 'keep', target })
      else if (keptForHistory(err)) notify.info(t('users.codes.user_has_regulatory_history'), target.username)
      else notify.error(err, t('users.request_failed'))
    } finally {
      await fetchUsers()
    }
  })

  const handleBulkDelete = (selected, clearSelection) => {
    if (busyRef.current) return
    if (offline.disabled) {
      notify.warning(t('users.offline_reason'))
      return
    }
    const deletable = selected.filter((target) => !isSelf(target) && canManageUser(target))
    if (deletable.length === 0) {
      notify.warning(t('users.bulk_none_title'), t('users.bulk_none'))
      return
    }
    ask({ kind: 'bulk', targets: deletable, clearSelection })
  }

  const bulkDelete = (deletable, clearSelection) => exclusive(async () => {
    // every deletion is checked: a refused one (the last superuser, one already gone) is reported
    const results = await Promise.allSettled(deletable.map((target) => apiFetch(`/users/${target.id}/delete/`, { method: 'DELETE' })))
    const kept = deletable.filter((_target, index) => results[index].status === 'rejected' && keptForHistory(results[index].reason))
    const failed = results.filter((result) => result.status === 'rejected' && !keptForHistory(result.reason))
    if (kept.length > 0) {
      notify.warning(t('users.bulk_keep', { count: kept.length, usernames: kept.map((target) => target.username).join(', ') }))
    }
    if (failed.length > 0) {
      notify.error(t('users.bulk_failed', { count: failed.length }), null, { message: describeError(failed[0].reason, t('users.request_failed')) })
    }
    clearSelection()
    await fetchUsers()
  })

  const confirmQuestion = () => {
    const question = confirming
    setConfirming(null)
    if (question.kind === 'disable' || question.kind === 'keep') return toggleActive(question.target)
    if (question.kind === 'delete') return deleteUser(question.target)
    return bulkDelete(question.targets, question.clearSelection)
  }

  const handleResetPassword = (event) => {
    event.preventDefault()
    exclusive(async () => {
      setResetError('')
      try {
        await apiFetch(`/users/${resetTarget.id}/reset-password/`, { method: 'POST', body: { password: resetPassword } })
        notify.success(t('users.password_updated', { username: resetTarget.username }))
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
        <Group gap="xs" wrap="wrap">
          <Text fw={600} size="sm">{username}</Text>
          {isSelf(target) && <StatusBadge variant="outline" data-test-subj="users-you">{t('users.you')}</StatusBadge>}
        </Group>
      ),
    },
    { id: 'full_name', field: 'full_name', name: t('users.name_col'), render: (value, target) => value || target.email || '—' },
    { id: 'email', field: 'email', name: t('users.email'), defaultHidden: true, render: (value) => value || '—' },
    { id: 'role', field: 'role_label', name: t('users.role_col'), render: (_value, target) => <Text size="sm" span data-test-subj="users-role">{target.role_label}</Text> },
    {
      id: 'is_active',
      field: 'is_active',
      name: t('users.active_col'),
      render: (value) => (
        <StatusBadge tone={value ? 'success' : 'danger'} data-test-subj="users-status">{value ? t('users.active_label') : t('users.disabled_label')}</StatusBadge>
      ),
    },
  ]

  const offlineText = offline.disabled ? t('users.offline_reason') : null
  const actions = [
    {
      name: t('users.reset_password'),
      description: offlineText ?? t('users.reset_password'),
      icon: IconLock,
      'data-test-subj': 'users-reset-password',
      enabled: (target) => !offline.disabled && !busy && canManageUser(target),
      onClick: (target) => { setResetTarget(target); setResetPassword(''); setResetError('') },
    },
    {
      name: t('users.disable'),
      description: offlineText ?? t('users.disable_hint'),
      icon: IconCircleMinus,
      'data-test-subj': 'users-deactivate',
      available: (target) => Boolean(target.is_active),
      // the server refuses disabling oneself: never offered
      enabled: (target) => !offline.disabled && !busy && !isSelf(target) && canManageUser(target),
      onClick: handleToggleActive,
    },
    {
      name: t('users.activate'),
      description: offlineText ?? t('users.activate_hint'),
      icon: IconCircleCheck,
      'data-test-subj': 'users-activate',
      available: (target) => !target.is_active,
      enabled: (target) => !offline.disabled && !busy && canManageUser(target),
      onClick: handleToggleActive,
    },
    {
      name: t('users.delete_user_title'),
      description: offlineText ?? t('users.delete_user_title'),
      icon: IconTrash,
      color: 'danger',
      'data-test-subj': 'users-delete',
      enabled: (target) => !offline.disabled && !busy && !isSelf(target) && canManageUser(target),
      onClick: (target) => ask({ kind: 'delete', target }),
    },
  ]

  const primaryAction = (target) => ({
    name: t('users.change_role'),
    icon: IconUserShield,
    color: 'text',
    // oneself (the server refuses it), a superuser for an administrator, or offline
    isDisabled: offline.disabled || busy || isSelf(target) || !canManageUser(target),
    onClick: openRoleChange,
    'data-test-subj': 'users-change-role',
  })

  const closeCreate = () => { setShowCreate(false); setCreateForm(emptyCreate); setCreateError('') }
  const closeReset = () => { setResetTarget(null); setResetPassword(''); setResetError('') }
  const roleChanged = roleTarget && nextRole && nextRole !== roleTarget.role
  const setCreate = (field) => (event) => setCreateForm({ ...createForm, [field]: event.currentTarget.value })

  return (
    <Page
      title={t('nav.users')}
      help="users"
      actions={(
        <OnlineOnly>
          <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => { setShowCreate(true); setCreateError('') }} data-test-subj="users-new">
            {t('users.new_user')}
          </Button>
        </OnlineOnly>
      )}
    >
      {offlineText && <Text size="sm" c="dimmed" data-test-subj="users-offline-reason">{offlineText}</Text>}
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
        bulkActions={[{ name: t('users.delete_selected'), icon: IconTrash, color: 'danger', 'data-test-subj': 'users-bulk-delete', onClick: handleBulkDelete, disabled: offline.disabled, disabledReason: offline.reason }]}
      />

      {showCreate && (
        <FormDrawer
          title={t('users.new_user')}
          size="sm"
          onClose={closeCreate}
          busy={saving}
          data-test-subj="users-create-flyout"
          footer={(
            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={closeCreate} disabled={saving} data-test-subj="users-create-cancel">{t('users.cancel')}</Button>
              <OnlineOnly>
                <Button variant="filled" type="submit" form={CREATE_FORM_ID} loading={saving} data-test-subj="users-create-submit">{t('users.create_user')}</Button>
              </OnlineOnly>
            </Group>
          )}
        >
          <form id={CREATE_FORM_ID} onSubmit={handleCreate} noValidate>
            <Stack gap="md">
              <ErrorAlert error={createError} data-test-subj="users-create-error" />
              <TextInput
                label={t('users.username')}
                required
                value={createForm.username}
                onChange={(event) => setCreateForm({ ...createForm, username: event.currentTarget.value.trim() })}
                placeholder={t('users.username_placeholder')}
                autoComplete="off"
                data-test-subj="users-create-username"
              />
              <PasswordInput
                label={t('users.password')}
                description={t('users.password_hint')}
                required
                value={createForm.password}
                onChange={setCreate('password')}
                autoComplete="new-password"
                data-test-subj="users-create-password"
              />
              <NativeSelect
                label={t('users.role')}
                value={createForm.role}
                onChange={setCreate('role')}
                data={grantableRoles.map((role) => ({ value: role, label: roleLabel(t, role) }))}
                data-test-subj="users-create-role"
              />
              <TextInput label={t('users.first_name')} value={createForm.first_name} onChange={setCreate('first_name')} data-test-subj="users-create-first-name" />
              <TextInput label={t('users.last_name')} value={createForm.last_name} onChange={setCreate('last_name')} data-test-subj="users-create-last-name" />
              <TextInput label={t('users.email')} type="email" inputMode="email" value={createForm.email} onChange={setCreate('email')} data-test-subj="users-create-email" />
            </Stack>
          </form>
        </FormDrawer>
      )}

      {roleTarget && (
        <Modal
          opened
          onClose={closeRoleChange}
          title={t('users.change_role_for', { username: roleTarget.username })}
          attributes={{ content: { 'data-test-subj': 'users-role-modal' } }}
        >
          <Stack gap="md">
            <Text size="sm">{t('users.current_role', { role: roleLabel(t, roleTarget.role) })}</Text>
            <Radio.Group
              name="users-role"
              label={t('users.new_role')}
              value={nextRole}
              onChange={(value) => { setNextRole(value); setRoleError('') }}
              data-test-subj="users-role-options"
            >
              <Stack gap="xs" mt="xs">
                {grantableRoles.map((role) => (
                  <Radio key={role} value={role} label={roleLabel(t, role)} wrapperProps={{ 'data-test-subj': `users-role-${role}` }} />
                ))}
              </Stack>
            </Radio.Group>
            {roleChanged && (
              <Notice
                tone="warning"
                title={t('users.role_change_summary', { username: roleTarget.username, from: roleLabel(t, roleTarget.role), to: roleLabel(t, nextRole) })}
                data-test-subj="users-role-summary"
              />
            )}
            <ErrorAlert error={roleError} data-test-subj="users-role-error" />
            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={closeRoleChange} data-test-subj="users-role-cancel">{t('users.cancel')}</Button>
              <OnlineOnly>
                <Button variant="filled" disabled={!roleChanged || busy} loading={busy} onClick={handleRoleChange} data-test-subj="users-role-confirm">
                  {t('users.confirm_role')}
                </Button>
              </OnlineOnly>
            </Group>
          </Stack>
        </Modal>
      )}

      {resetTarget && (
        <Modal
          opened
          onClose={closeReset}
          title={t('users.reset_password_for', { username: resetTarget.username })}
          attributes={{ content: { 'data-test-subj': 'users-reset-modal' } }}
        >
          <form id={RESET_FORM_ID} onSubmit={handleResetPassword} noValidate>
            <Stack gap="md">
              <PasswordInput
                label={t('users.new_password_placeholder')}
                description={t('users.password_hint')}
                required
                error={resetError || null}
                value={resetPassword}
                onChange={(event) => setResetPassword(event.currentTarget.value)}
                autoComplete="new-password"
                data-autofocus
                data-test-subj="users-reset-new-password"
              />
              <Group justify="flex-end" gap="sm">
                <Button variant="default" onClick={closeReset} data-test-subj="users-reset-cancel">{t('users.cancel')}</Button>
                <OnlineOnly>
                  <Button variant="filled" type="submit" loading={busy} data-test-subj="users-reset-submit">{t('users.update_password')}</Button>
                </OnlineOnly>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}

      {confirming && (
        <ConfirmModal
          danger
          title={{ disable: t('users.disable_title'), keep: t('users.keep_title'), delete: t('users.delete_user_title'), bulk: t('users.bulk_title') }[confirming.kind]}
          confirmLabel={['disable', 'keep'].includes(confirming.kind) ? t('users.disable') : t('users.delete')}
          onConfirm={confirmQuestion}
          onClose={() => setConfirming(null)}
        >
          {confirming.kind === 'bulk'
            ? t('users.bulk_confirm', { count: confirming.targets.length })
            : t({ disable: 'users.disable_confirm', keep: 'users.keep_confirm', delete: 'users.delete_confirm' }[confirming.kind], { username: confirming.target.username })}
        </ConfirmModal>
      )}
    </Page>
  )
}

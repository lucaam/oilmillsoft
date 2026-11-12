import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { apiFetch, describeError, fetchAll } from '../lib/api'
import undoStore from '../lib/undoStore'
import useDialog from '../hooks/useDialog'
import DataTable from '../components/DataTable'
import { useNotificationContext } from '../notifications/NotificationProvider'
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
  EuiSelect,
  EuiTitle,
} from '@elastic/eui'

const ROLE_LABEL_KEYS = {
  superuser: 'role_superuser',
  admin: 'role_admin',
  office: 'role_office',
  tablet: 'role_tablet',
  forklift: 'role_forklift',
  viewer: 'role_viewer',
}

const emptyCreate = {
  username: '',
  password: '',
  first_name: '',
  last_name: '',
  email: '',
  role: 'viewer',
}

export default function UsersPage({ user }) {
  const { t } = useTranslation()
  const { confirm, alert, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const isSuperuser = user?.role === 'superuser'
  const manageableRoles = isSuperuser
    ? Object.entries(ROLE_LABEL_KEYS)
    : Object.entries(ROLE_LABEL_KEYS).filter(([value]) => value !== 'superuser')
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [createForm, setCreateForm] = useState(emptyCreate)
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)

  const [resetTarget, setResetTarget] = useState(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetError, setResetError] = useState('')

  const fetchUsers = async () => {
    try {
      setUsers(await fetchAll('/users/'))
    } catch (err) {
      addToast({ title: describeError(err, t('users.load_failed')), color: 'danger' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchUsers()
  }, [])

  const handleCreate = async (e) => {
    e.preventDefault()
    setCreateError('')
    setSaving(true)
    try {
      const data = await apiFetch('/users/', { method: 'POST', body: createForm })
      if (data?.id) {
        undoStore.setLastAction({ type: 'user_create', page: 'users', description: t('users.undo_create', { username: data.username }), undo: { endpoint: `/users/${data.id}/delete/`, method: 'DELETE' } })
      }
      setCreateForm(emptyCreate)
      setShowCreate(false)
      addToast({ title: t('users.create_user'), text: data?.username, color: 'success' })
      await fetchUsers()
    } catch (err) {
      setCreateError(describeError(err, t('users.create_failed')))
    } finally {
      setSaving(false)
    }
  }

  // Send a user-management request; on failure show the backend reason (e.g. "you cannot
  // change your own role", "at least one superuser must stay active").
  const sendUserRequest = async (url, method, body) => {
    try {
      await apiFetch(url, { method, body })
      return true
    } catch (err) {
      addToast({ title: describeError(err, t('users.request_failed')), color: 'danger' })
      return false
    }
  }

  const handleRoleChange = async (profileId, newRole) => {
    const prev = users.find((u) => u.id === profileId)
    try {
      if (!(await sendUserRequest(`/users/${profileId}/update-role/`, 'PATCH', { role: newRole }))) return
      // undo only after the change really happened
      if (prev) undoStore.setLastAction({ type: 'user_role_change', page: 'users', description: t('users.undo_role', { username: prev.username }), undo: { endpoint: `/users/${profileId}/update-role/`, method: 'PATCH', body: { role: prev.role } } })
    } catch (err) {
      addToast({ title: err.message, color: 'danger' })
    } finally {
      await fetchUsers()
    }
  }

  const handleToggleActive = async (profileId, isActive) => {
    const prev = users.find((u) => u.id === profileId)
    try {
      if (!(await sendUserRequest(`/users/${profileId}/update-role/`, 'PATCH', { is_active: !isActive }))) return
      if (prev) undoStore.setLastAction({ type: 'user_toggle_active', page: 'users', description: t('users.undo_active', { username: prev.username }), undo: { endpoint: `/users/${profileId}/update-role/`, method: 'PATCH', body: { is_active: prev.is_active } } })
    } catch (err) {
      addToast({ title: err.message, color: 'danger' })
    } finally {
      await fetchUsers()
    }
  }

  const handleDelete = async (profileId, username) => {
    if (!(await confirm(t('users.delete_confirm', { username }), { title: t('users.delete_user_title'), confirmText: t('users.delete'), danger: true }))) return
    try {
      // No undo for deletions: a deleted account cannot be recreated without its password.
      await sendUserRequest(`/users/${profileId}/delete/`, 'DELETE')
    } catch (err) {
      addToast({ title: err.message, color: 'danger' })
    } finally {
      await fetchUsers()
    }
  }

  const handleBulkDelete = async (selected, clearSelection) => {
    const deletable = selected.filter((target) => target.username !== user?.username && (isSuperuser || target.role !== 'superuser'))
    if (deletable.length === 0) {
      await alert(t('users.bulk_none'), { title: t('users.bulk_none_title') })
      return
    }
    if (!(await confirm(t('users.bulk_confirm', { count: deletable.length }), { title: t('users.bulk_title'), confirmText: t('users.delete'), danger: true }))) return
    // every deletion is checked: a refused one (e.g. the last superuser) is reported
    const results = await Promise.allSettled(deletable.map((target) => apiFetch(`/users/${target.id}/delete/`, { method: 'DELETE' })))
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length > 0) {
      addToast({ title: t('users.bulk_failed', { count: failed.length }), text: describeError(failed[0].reason, t('users.request_failed')), color: 'danger' })
    }
    clearSelection()
    await fetchUsers()
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    setResetError('')
    try {
      await apiFetch(`/users/${resetTarget.id}/reset-password/`, { method: 'POST', body: { password: resetPassword } })
      setResetTarget(null)
      setResetPassword('')
      addToast({ title: t('users.update_password'), color: 'success' })
    } catch (err) {
      setResetError(describeError(err, t('users.reset_failed')))
    }
  }

  const canManageUser = (target) => isSuperuser || target.role !== 'superuser'

  const userColumns = [
    { field: 'username', name: t('users.username_col'), sortable: true, render: (username, target) => (
      <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false}>
        <EuiFlexItem grow={false}>{username}</EuiFlexItem>
        {target.username === user?.username && <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('users.you')}</EuiBadge></EuiFlexItem>}
      </EuiFlexGroup>
    ) },
    { field: 'last_name', name: t('users.name_col'), sortable: true, render: (_value, target) => [target.first_name, target.last_name].filter(Boolean).join(' ') || target.email || '-' },
    { field: 'role', name: t('users.role_col'), sortable: true, render: (_value, target) => <EuiSelect compressed data-test-subj="users-role-select" value={target.role} disabled={!canManageUser(target)} onChange={(event) => handleRoleChange(target.id, event.target.value)} options={manageableRoles.map(([value, key]) => ({ value, text: t(key) }))} /> },
    { field: 'is_active', name: t('users.active_col'), sortable: true, render: (_value, target) => {
      const locked = target.username === user?.username || !canManageUser(target)
      const label = target.is_active ? t('users.active_label') : t('users.disabled_label')
      return locked
        ? <EuiBadge color={target.is_active ? 'success' : 'danger'}>{label}</EuiBadge>
        : <EuiBadge color={target.is_active ? 'success' : 'danger'} data-test-subj="users-toggle-active" onClick={() => handleToggleActive(target.id, target.is_active)} onClickAriaLabel={label}>{label}</EuiBadge>
    } },
    { name: t('users.actions_col'), actions: [
      { name: t('users.reset_password'), description: t('users.reset_password'), type: 'icon', icon: 'lock', 'data-test-subj': 'users-reset-password', enabled: canManageUser, onClick: (target) => setResetTarget(target) },
      { name: t('users.delete_user_title'), description: t('users.delete_user_title'), type: 'icon', icon: 'trash', color: 'danger', 'data-test-subj': 'users-delete', enabled: (target) => target.username !== user?.username && canManageUser(target), onClick: (target) => handleDelete(target.id, target.username) },
    ] },
  ]

  const closeCreate = () => { setShowCreate(false); setCreateForm(emptyCreate); setCreateError('') }
  const closeReset = () => { setResetTarget(null); setResetPassword(''); setResetError('') }

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('users.title')}
        rightSideItems={[
          <EuiButton key="new" fill iconType="plus" data-test-subj="users-new" onClick={() => { setShowCreate(true); setCreateError('') }}>
            {t('users.new_user')}
          </EuiButton>,
        ]}
      />
      <EuiPageTemplate.Section>
        <DataTable
          tableId="users"
          loading={loading}
          items={users}
          columns={userColumns}
          rowHeader="username"
          caption={t('users.caption')}
          searchPlaceholder={t('users.search')}
          noItemsMessage={t('users.none')}
          initialSort={{ field: 'username', direction: 'asc' }}
          bulkActions={[{ name: t('users.delete_selected'), icon: 'trash', color: 'danger', 'data-test-subj': 'users-bulk-delete', onClick: handleBulkDelete }]}
        />
      </EuiPageTemplate.Section>

      {showCreate && (
        <EuiFlyout onClose={closeCreate} size="s" ownFocus aria-labelledby="create-user-title">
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
                  options={manageableRoles.map(([value, key]) => ({ value, text: t(key) }))}
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.first_name')} fullWidth>
                <EuiFieldText fullWidth data-test-subj="users-create-first-name" value={createForm.first_name} onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.last_name')} fullWidth>
                <EuiFieldText fullWidth data-test-subj="users-create-last-name" value={createForm.last_name} onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.email')} fullWidth>
                <EuiFieldText fullWidth type="email" data-test-subj="users-create-email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
              </EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty data-test-subj="users-create-cancel" onClick={closeCreate}>{t('users.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="create-user-form" fill isLoading={saving} data-test-subj="users-create-submit">{t('users.create_user')}</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      {resetTarget && (
        <EuiModal onClose={closeReset} maxWidth={480}>
          <EuiModalHeader>
            <EuiModalHeaderTitle>{t('users.reset_password_for', { username: resetTarget.username })}</EuiModalHeaderTitle>
          </EuiModalHeader>
          <EuiModalBody>
            <EuiForm component="form" id="reset-password-form" onSubmit={handleResetPassword}>
              <EuiFormRow label={t('users.new_password_placeholder')} isInvalid={Boolean(resetError)} error={resetError} fullWidth>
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
            <EuiButtonEmpty data-test-subj="users-reset-cancel" onClick={closeReset}>{t('users.cancel')}</EuiButtonEmpty>
            <EuiButton type="submit" form="reset-password-form" fill data-test-subj="users-reset-submit">{t('users.update_password')}</EuiButton>
          </EuiModalFooter>
        </EuiModal>
      )}
    </>
  )
}

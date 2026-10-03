import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getApiConfig, getJsonHeaders } from '../config'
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
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/users/`, {
        credentials: 'include',
      })
      if (!response.ok) return
      const data = await response.json()
      setUsers(Array.isArray(data) ? data : [])
    } catch (err) {
      console.error('Failed to load users:', err)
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
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/users/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(createForm),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setCreateError(data?.detail || JSON.stringify(data) || 'Errore creazione utente.')
        return
      }
      const data = await response.json().catch(() => null)
      if (data?.id) {
        undoStore.setLastAction({ type: 'user_create', page: 'users', description: `Elimina utente ${data.username}`, undo: { endpoint: `/users/${data.id}/delete/`, method: 'DELETE' } })
      }
      setCreateForm(emptyCreate)
      setShowCreate(false)
      addToast({ title: t('users.create_user'), text: data?.username, color: 'success' })
      await fetchUsers()
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleRoleChange = async (profileId, newRole) => {
    try {
      const config = getApiConfig()
      await fetch(`${config.api.base}/users/${profileId}/update-role/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ role: newRole }),
      })
      // record undo (restore previous role)
      const prev = users.find((u) => u.id === profileId)
      if (prev) undoStore.setLastAction({ type: 'user_role_change', page: 'users', description: `Ripristina ruolo ${prev.username}`, undo: { endpoint: `/users/${profileId}/update-role/`, method: 'PATCH', body: { role: prev.role } } })
      await fetchUsers()
    } catch (err) {
      console.error('Failed to update role:', err)
    }
  }

  const handleToggleActive = async (profileId, isActive) => {
    try {
      const config = getApiConfig()
      await fetch(`${config.api.base}/users/${profileId}/update-role/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ is_active: !isActive }),
      })
      const prev = users.find((u) => u.id === profileId)
      if (prev) undoStore.setLastAction({ type: 'user_toggle_active', page: 'users', description: `Ripristina attivo ${prev.username}`, undo: { endpoint: `/users/${profileId}/update-role/`, method: 'PATCH', body: { is_active: prev.is_active } } })
      await fetchUsers()
    } catch (err) {
      console.error('Failed to toggle active:', err)
    }
  }

  const handleDelete = async (profileId, username) => {
    if (!(await confirm(t('users.delete_confirm', { username }), { title: t('users.delete_user_title'), confirmText: 'Elimina', danger: true }))) return
    try {
      const config = getApiConfig()
      const prev = users.find((u) => u.id === profileId) || null
      if (prev) {
        undoStore.setLastAction({ type: 'user_delete', page: 'users', description: `Ricrea utente ${prev.username}`, undo: { endpoint: '/users/', method: 'POST', body: { username: prev.username, first_name: prev.first_name, last_name: prev.last_name, email: prev.email, role: prev.role } } })
      }
      await fetch(`${config.api.base}/users/${profileId}/delete/`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      await fetchUsers()
    } catch (err) {
      console.error('Failed to delete user:', err)
    }
  }

  const handleBulkDelete = async (selected, clearSelection) => {
    const deletable = selected.filter((target) => target.username !== user?.username && (isSuperuser || target.role !== 'superuser'))
    if (deletable.length === 0) {
      await alert('Nessuno degli utenti selezionati può essere eliminato.', { title: 'Eliminazione non consentita' })
      return
    }
    if (!(await confirm(`Eliminare ${deletable.length} utenti?`, { title: 'Elimina utenti', confirmText: 'Elimina', danger: true }))) return
    try {
      const config = getApiConfig()
      await Promise.all(deletable.map((target) => fetch(`${config.api.base}/users/${target.id}/delete/`, {
        method: 'DELETE', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })))
      clearSelection()
      await fetchUsers()
    } catch (err) {
      console.error('Failed to delete users:', err)
    }
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    setResetError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/users/${resetTarget.id}/reset-password/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ password: resetPassword }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        setResetError(data?.detail || 'Errore reset password.')
        return
      }
      setResetTarget(null)
      setResetPassword('')
      addToast({ title: t('users.update_password'), color: 'success' })
    } catch (err) {
      setResetError(err.message)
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
    { field: 'role', name: t('users.role_col'), sortable: true, render: (_value, target) => <EuiSelect compressed value={target.role} disabled={!canManageUser(target)} onChange={(event) => handleRoleChange(target.id, event.target.value)} options={manageableRoles.map(([value, key]) => ({ value, text: t(key) }))} /> },
    { field: 'is_active', name: t('users.active_col'), sortable: true, render: (_value, target) => {
      const locked = target.username === user?.username || !canManageUser(target)
      const label = target.is_active ? t('users.active_label') : t('users.disabled_label')
      return locked
        ? <EuiBadge color={target.is_active ? 'success' : 'danger'}>{label}</EuiBadge>
        : <EuiBadge color={target.is_active ? 'success' : 'danger'} onClick={() => handleToggleActive(target.id, target.is_active)} onClickAriaLabel={label}>{label}</EuiBadge>
    } },
    { name: t('users.actions_col'), actions: [
      { name: 'Reset password', description: 'Reset password', type: 'icon', icon: 'lock', enabled: canManageUser, onClick: (target) => setResetTarget(target) },
      { name: t('users.delete_user_title'), description: t('users.delete_user_title'), type: 'icon', icon: 'trash', color: 'danger', enabled: (target) => target.username !== user?.username && canManageUser(target), onClick: (target) => handleDelete(target.id, target.username) },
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
          <EuiButton key="new" fill iconType="plus" onClick={() => { setShowCreate(true); setCreateError('') }}>
            {t('users.new_user')}
          </EuiButton>,
        ]}
      />
      <EuiPageTemplate.Section>
        <DataTable
          loading={loading}
          items={users}
          columns={userColumns}
          rowHeader="username"
          caption="Elenco utenti"
          searchPlaceholder="Cerca utenti"
          noItemsMessage="Nessun utente trovato."
          initialSort={{ field: 'username', direction: 'asc' }}
          bulkActions={[{ name: 'Elimina selezionati', icon: 'trash', color: 'danger', onClick: handleBulkDelete }]}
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
                  value={createForm.username}
                  onChange={(e) => setCreateForm({ ...createForm, username: e.target.value.trim() })}
                  placeholder="Es. mario.rossi"
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.password')} helpText="Minimo 8 caratteri" fullWidth>
                <EuiFieldPassword
                  fullWidth
                  required
                  type="dual"
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  autoComplete="new-password"
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.role')} fullWidth>
                <EuiSelect
                  fullWidth
                  value={createForm.role}
                  onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                  options={manageableRoles.map(([value, key]) => ({ value, text: t(key) }))}
                />
              </EuiFormRow>
              <EuiFormRow label={t('users.first_name')} fullWidth>
                <EuiFieldText fullWidth value={createForm.first_name} onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.last_name')} fullWidth>
                <EuiFieldText fullWidth value={createForm.last_name} onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.email')} fullWidth>
                <EuiFieldText fullWidth type="email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
              </EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty onClick={closeCreate}>{t('users.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="create-user-form" fill isLoading={saving}>{t('users.create_user')}</EuiButton></EuiFlexItem>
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
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </EuiFormRow>
            </EuiForm>
          </EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty onClick={closeReset}>{t('users.cancel')}</EuiButtonEmpty>
            <EuiButton type="submit" form="reset-password-form" fill>{t('users.update_password')}</EuiButton>
          </EuiModalFooter>
        </EuiModal>
      )}
    </>
  )
}

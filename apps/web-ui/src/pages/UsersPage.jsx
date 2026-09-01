import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import TableEmptyState from '../components/TableEmptyState'
import {
  EuiButton,
  EuiButtonIcon,
  EuiButtonEmpty,
  EuiFieldText,
  EuiFieldPassword,
  EuiSelect,
  EuiFormRow,
  EuiForm,
  EuiFlexGroup,
  EuiFlexItem,
  EuiBadge,
  EuiCallOut,
  EuiPanel,
  EuiTitle,
  EuiText,
  EuiSpacer,
} from '@elastic/eui'

const ROLE_LABEL_KEYS = {
  superuser: 'role_superuser',
  admin: 'role_admin',
  office: 'role_office',
  tablet: 'role_tablet',
  forklift: 'role_forklift',
  viewer: 'role_viewer',
}

const ROLE_BADGE_COLORS = {
  superuser: '#6d28d9',
  admin: '#a95a18',
  office: '#6b7c2e',
  tablet: '#4a6fa5',
  forklift: '#0f766e',
  viewer: '#8c7760',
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
    if (!confirm(t('users.delete_confirm', { username }))) return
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
    } catch (err) {
      setResetError(err.message)
    }
  }

  return (
    <div>
      <PageSectionHeader
        title={t('users.title')}
        actions={(
          <EuiButton
            size="s"
            fill
            iconType="plus"
            onClick={() => { setShowCreate(!showCreate); setCreateError('') }}
          >
            {t('users.new_user')}
          </EuiButton>
        )}
      />

      <EuiSpacer size="m" />

      {showCreate && (
        <>
        <EuiPanel paddingSize="m" hasBorder>
          <EuiTitle size="s"><h2>{t('users.create_new')}</h2></EuiTitle>
          <EuiSpacer size="m" />
          <EuiForm component="form" onSubmit={handleCreate}>
            <EuiFlexGroup wrap gutterSize="m">
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={`${t('users.username')} *`}>
                  <EuiFieldText
                    required
                    value={createForm.username}
                    onChange={(e) => setCreateForm({ ...createForm, username: e.target.value.trim() })}
                    placeholder='Es. mario.rossi'
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={`${t('users.password')} * (min 8)`}>
                  <EuiFieldPassword
                    required
                    type="dual"
                    value={createForm.password}
                    onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                    autoComplete='new-password'
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={t('users.role')}>
                  <EuiSelect
                    value={createForm.role}
                    onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                    options={manageableRoles.map(([value, key]) => ({ value, text: t(key) }))}
                  />
                </EuiFormRow>
              </EuiFlexItem>

              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={t('users.first_name')}>
                  <EuiFieldText value={createForm.first_name} onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={t('users.last_name')}>
                  <EuiFieldText value={createForm.last_name} onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={t('users.email')}>
                  <EuiFieldText type='email' value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
                </EuiFormRow>
              </EuiFlexItem>

              {createError && (
                <EuiFlexItem css={{ minWidth: '100%' }}>
                  <EuiCallOut color="danger" size="s" title={createError} />
                </EuiFlexItem>
              )}

              <EuiFlexItem css={{ minWidth: '100%' }}>
                <EuiFlexGroup gutterSize="s">
                  <EuiFlexItem grow={false}>
                    <EuiButton type='submit' fill isLoading={saving}>
                      {t('users.create_user')}
                    </EuiButton>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <EuiButtonEmpty onClick={() => { setShowCreate(false); setCreateForm(emptyCreate); setCreateError('') }}>
                      {t('users.cancel')}
                    </EuiButtonEmpty>
                  </EuiFlexItem>
                </EuiFlexGroup>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
        </EuiPanel>
        <EuiSpacer size="m" />
        </>
      )}

      {resetTarget && (
        <>
        <EuiPanel paddingSize="m" hasBorder css={{ maxWidth: 420 }}>
          <EuiForm component="form" onSubmit={handleResetPassword}>
            <EuiTitle size="xs"><h3>{t('users.reset_password_for', { username: resetTarget.username })}</h3></EuiTitle>
            <EuiSpacer size="m" />
            <EuiFormRow label={t('users.new_password_placeholder')}>
              <EuiFieldPassword
                required
                type="dual"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                autoComplete='new-password'
              />
            </EuiFormRow>
            {resetError && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut color="danger" size="s" title={resetError} />
              </>
            )}
            <EuiSpacer size="m" />
            <EuiFlexGroup gutterSize="s">
              <EuiFlexItem grow={false}>
                <EuiButton type='submit' fill>{t('users.update_password')}</EuiButton>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty onClick={() => { setResetTarget(null); setResetPassword(''); setResetError('') }}>
                  {t('users.cancel')}
                </EuiButtonEmpty>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
        </EuiPanel>
        <EuiSpacer size="m" />
        </>
      )}

      {loading ? (
        <EuiText textAlign="center"><p>{t('loading')}</p></EuiText>
      ) : (
        <TableShell>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>{t('users.username_col')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>{t('users.name_col')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>{t('users.role_col')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>{t('users.active_col')}</th>
                <th style={{ textAlign: 'left', padding: '0.5rem' }}>{t('users.actions_col')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isMe = u.username === user?.username
                const isTargetSuperuser = u.role === 'superuser'
                const canManageTarget = isSuperuser || !isTargetSuperuser
                return (
                  <tr key={u.id} style={{ opacity: u.is_active ? 1 : 0.6 }}>
                    <td style={{ padding: '0.5rem', fontWeight: 600 }}>
                      {u.username}
                      {isMe && (
                        <EuiBadge color="#e0b873" css={{ marginLeft: '0.5rem' }}>{t('users.you')}</EuiBadge>
                      )}
                    </td>
                    <td style={{ padding: '0.5rem' }}>
                      {[u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || '-'}
                    </td>
                    <td style={{ padding: '0.5rem' }}>
                      <EuiSelect
                        compressed
                        value={u.role}
                        disabled={!canManageTarget}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        options={manageableRoles.map(([value, key]) => ({ value, text: t(key) }))}
                      />
                    </td>
                    <td style={{ padding: '0.5rem' }}>
                      <EuiBadge
                        color={u.is_active ? 'success' : 'danger'}
                        onClick={() => !isMe && canManageTarget && handleToggleActive(u.id, u.is_active)}
                        onClickAriaLabel={u.is_active ? t('users.active_label') : t('users.disabled_label')}
                        css={{ cursor: (isMe || !canManageTarget) ? 'not-allowed' : 'pointer', opacity: canManageTarget ? 1 : 0.7 }}
                      >
                        {u.is_active ? t('users.active_label') : t('users.disabled_label')}
                      </EuiBadge>
                    </td>
                    <td style={{ padding: '0.5rem' }}>
                      <EuiFlexGroup gutterSize="xs" responsive={false}>
                        <EuiFlexItem grow={false}>
                          <EuiButtonIcon
                            iconType="lock"
                            aria-label="Reset password"
                            title="Reset password"
                            isDisabled={!canManageTarget}
                            onClick={() => canManageTarget && setResetTarget(u)}
                          />
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButtonIcon
                            iconType="trash"
                            color="danger"
                            aria-label={t('users.delete_user_title')}
                            title={t('users.delete_user_title')}
                            isDisabled={isMe || !canManageTarget}
                            onClick={() => handleDelete(u.id, u.username)}
                          />
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </td>
                  </tr>
                )
              })}
              {users.length === 0 && (
                <TableEmptyState colSpan={5} message='Nessun utente trovato.' />
              )}
            </tbody>
          </table>
        </TableShell>
      )}
    </div>
  )
}

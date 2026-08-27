import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getApiConfig, getJsonHeaders } from '../config'
import { Plus, Trash2, KeyRound, ShieldCheck } from 'lucide-react'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import TableEmptyState from '../components/TableEmptyState'

const ROLE_LABEL_KEYS = {
  superuser: 'role_superuser',
  admin: 'role_admin',
  office: 'role_office',
  tablet: 'role_tablet',
  forklift: 'role_forklift',
  viewer: 'role_viewer',
}

const ROLE_BADGE_STYLES = {
  superuser: { background: '#6d28d9', color: '#fff' },
  admin: { background: '#a95a18', color: '#fff' },
  office: { background: '#6b7c2e', color: '#fff' },
  tablet: { background: '#4a6fa5', color: '#fff' },
  forklift: { background: '#0f766e', color: '#fff' },
  viewer: { background: '#8c7760', color: '#fff' },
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
    <div className='users-page'>
      <PageSectionHeader
        title={t('users.title')}
        actions={(
          <button
            type='button'
            className='ui-btn ui-btn-primary'
            onClick={() => { setShowCreate(!showCreate); setCreateError('') }}
          >
            <Plus size={18} /> {t('users.new_user')}
          </button>
        )}
      />

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className='ui-form-card ui-form-grid user-create-form'
        >
          <strong style={{ gridColumn: '1 / -1' }}>{t('users.create_new')}</strong>

          <div className='ui-form-field'>
            <label className='ui-form-label'>{t('users.username')} *</label>
            <input
              required
              value={createForm.username}
              onChange={(e) => setCreateForm({ ...createForm, username: e.target.value.trim() })}
              placeholder='Es. mario.rossi'
            />
          </div>
          <div className='ui-form-field'>
            <label className='ui-form-label'>{t('users.password')} * (min 8)</label>
            <input
              required
              type='password'
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              autoComplete='new-password'
            />
          </div>
          <div className='ui-form-field'>
            <label className='ui-form-label'>{t('users.role')}</label>
            <select value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}>
              {manageableRoles.map(([value, key]) => (
                <option key={value} value={value}>{t(key)}</option>
              ))}
            </select>
          </div>

          <div className='ui-form-field'>
            <label className='ui-form-label'>{t('users.first_name')}</label>
            <input value={createForm.first_name} onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })} />
          </div>
          <div className='ui-form-field'>
            <label className='ui-form-label'>{t('users.last_name')}</label>
            <input value={createForm.last_name} onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })} />
          </div>
          <div className='ui-form-field'>
            <label className='ui-form-label'>{t('users.email')}</label>
            <input type='email' value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
          </div>

          {createError && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--color-terracotta)', fontWeight: 600 }}>{createError}</div>
          )}

          <div className='ui-form-actions'>
            <button
              type='submit' disabled={saving}
              className='ui-btn ui-btn-primary'
            >
              {saving ? t('users.creating') : t('users.create_user')}
            </button>
            <button
              type='button'
              onClick={() => { setShowCreate(false); setCreateForm(emptyCreate); setCreateError('') }}
              className='ui-btn'
            >
              {t('users.cancel')}
            </button>
          </div>
        </form>
      )}

      {resetTarget && (
        <form
          onSubmit={handleResetPassword}
          className='ui-form-card'
          style={{ maxWidth: '420px', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
        >
          <strong>{t('users.reset_password_for', { username: resetTarget.username })}</strong>
          <input
            required
            type='password'
            placeholder={t('users.new_password_placeholder')}
            value={resetPassword}
            onChange={(e) => setResetPassword(e.target.value)}
            autoComplete='new-password'
          />
          {resetError && <div style={{ color: 'var(--color-terracotta)', fontWeight: 600 }}>{resetError}</div>}
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type='submit'
              className='ui-btn ui-btn-primary'
            >
              {t('users.update_password')}
            </button>
            <button
              type='button'
              onClick={() => { setResetTarget(null); setResetPassword(''); setResetError('') }}
              className='ui-btn'
            >
              {t('users.cancel')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>{t('loading')}</div>
      ) : (
        <TableShell>
          <table className='ui-table'>
            <thead>
              <tr>
                <th>{t('users.username_col')}</th>
                <th>{t('users.name_col')}</th>
                <th>{t('users.role_col')}</th>
                <th>{t('users.active_col')}</th>
                <th>{t('users.actions_col')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isMe = u.username === user?.username
                const isTargetSuperuser = u.role === 'superuser'
                const canManageTarget = isSuperuser || !isTargetSuperuser
                const roleBadge = ROLE_BADGE_STYLES[u.role] || ROLE_BADGE_STYLES.viewer
                return (
                  <tr key={u.id} className={u.is_active ? '' : 'ui-table-row-muted'}>
                    <td style={{ fontWeight: 600 }}>
                      {u.username}
                      {isMe && (
                        <span style={{
                          marginLeft: '0.5rem', fontSize: '0.75rem',
                          backgroundColor: 'var(--color-pesca)', color: 'var(--color-marrone)',
                          borderRadius: '999px', padding: '0.1rem 0.5rem', fontWeight: 700,
                        }}>
                          {t('users.you')}
                        </span>
                      )}
                    </td>
                    <td>
                      {[u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || '-'}
                    </td>
                    <td>
                      <select
                        value={u.role}
                        disabled={!canManageTarget}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        style={{
                          borderRadius: '999px', padding: '0.2rem 0.6rem',
                          ...roleBadge,
                          border: 'none', fontSize: '0.85rem', fontWeight: 600, cursor: canManageTarget ? 'pointer' : 'not-allowed',
                          opacity: canManageTarget ? 1 : 0.7,
                        }}
                      >
                        {manageableRoles.map(([value, key]) => (
                          <option key={value} value={value} style={{ color: '#000', background: '#fff' }}>{t(key)}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <button
                        type='button'
                        onClick={() => !isMe && canManageTarget && handleToggleActive(u.id, u.is_active)}
                        disabled={isMe || !canManageTarget}
                        style={{
                          borderRadius: '999px', padding: '0.2rem 0.75rem',
                          backgroundColor: u.is_active ? '#d4edda' : '#f8d7da',
                          color: u.is_active ? '#155724' : '#721c24',
                          border: 'none', fontWeight: 600, fontSize: '0.82rem',
                          cursor: (isMe || !canManageTarget) ? 'not-allowed' : 'pointer',
                          opacity: canManageTarget ? 1 : 0.7,
                        }}
                      >
                        {u.is_active ? t('users.active_label') : t('users.disabled_label')}
                      </button>
                    </td>
                    <td>
                      <div className='ui-row-actions'>
                        <button
                          type='button'
                          title='Reset password'
                          disabled={!canManageTarget}
                          onClick={() => canManageTarget && setResetTarget(u)}
                          className='ui-btn ui-btn-subtle'
                          style={{ padding: '0.3rem 0.55rem', opacity: canManageTarget ? 1 : 0.55 }}
                        >
                          <KeyRound size={15} />
                        </button>
                        <button
                          type='button'
                          title={t('users.delete_user_title')}
                          disabled={isMe || !canManageTarget}
                          onClick={() => handleDelete(u.id, u.username)}
                          className='ui-btn ui-btn-danger'
                          style={{ padding: '0.3rem 0.55rem', backgroundColor: (isMe || !canManageTarget) ? '#efd8c1' : '#c0572c', borderColor: (isMe || !canManageTarget) ? '#efd8c1' : '#c0572c' }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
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

import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getApiConfig, getJsonHeaders } from '../config'
import { Plus, Trash2, KeyRound, ShieldCheck } from 'lucide-react'
import undoStore from '../lib/undoStore'

const ROLE_LABEL_KEYS = {
  admin: 'role_admin',
  office: 'role_office',
  tablet: 'role_tablet',
  viewer: 'role_viewer',
}

const ROLE_BADGE_STYLES = {
  admin: { background: '#a95a18', color: '#fff' },
  office: { background: '#6b7c2e', color: '#fff' },
  tablet: { background: '#4a6fa5', color: '#fff' },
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>{t('users.title')}</h1>
        <button
          onClick={() => { setShowCreate(!showCreate); setCreateError('') }}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            backgroundColor: 'var(--color-terracotta)', color: 'white',
            padding: '0.5rem 1rem', borderRadius: '8px', border: 'none', cursor: 'pointer',
          }}
        >
          <Plus size={18} /> {t('users.new_user')}
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          style={{
            backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)',
            borderRadius: '10px', padding: '1rem', marginBottom: '1.5rem',
            display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem',
          }}
        >
          <strong style={{ gridColumn: '1 / -1' }}>{t('users.create_new')}</strong>

          <div style={{ display: 'grid', gap: '0.3rem' }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t('users.username')} *</label>
            <input
              required
              value={createForm.username}
              onChange={(e) => setCreateForm({ ...createForm, username: e.target.value.trim() })}
              placeholder='Es. mario.rossi'
            />
          </div>
          <div style={{ display: 'grid', gap: '0.3rem' }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t('users.password')} * (min 8)</label>
            <input
              required
              type='password'
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              autoComplete='new-password'
            />
          </div>
          <div style={{ display: 'grid', gap: '0.3rem' }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t('users.role')}</label>
            <select value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}>
              {Object.entries(ROLE_LABEL_KEYS).map(([value, key]) => (
                <option key={value} value={value}>{t(key)}</option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gap: '0.3rem' }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t('users.first_name')}</label>
            <input value={createForm.first_name} onChange={(e) => setCreateForm({ ...createForm, first_name: e.target.value })} />
          </div>
          <div style={{ display: 'grid', gap: '0.3rem' }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t('users.last_name')}</label>
            <input value={createForm.last_name} onChange={(e) => setCreateForm({ ...createForm, last_name: e.target.value })} />
          </div>
          <div style={{ display: 'grid', gap: '0.3rem' }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{t('users.email')}</label>
            <input type='email' value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
          </div>

          {createError && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--color-terracotta)', fontWeight: 600 }}>{createError}</div>
          )}

          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.5rem' }}>
            <button
              type='submit' disabled={saving}
              style={{
                backgroundColor: 'var(--color-terracotta)', color: '#fff',
                padding: '0.55rem 1.25rem', borderRadius: '8px', border: 'none',
                cursor: saving ? 'wait' : 'pointer',
              }}
            >
              {saving ? t('users.creating') : t('users.create_user')}
            </button>
            <button
              type='button'
              onClick={() => { setShowCreate(false); setCreateForm(emptyCreate); setCreateError('') }}
              style={{
                backgroundColor: 'var(--surface-bg)', color: 'var(--text-primary)',
                padding: '0.55rem 1.25rem', borderRadius: '8px',
                border: '1px solid var(--border-soft)', cursor: 'pointer',
              }}
            >
              {t('users.cancel')}
            </button>
          </div>
        </form>
      )}

      {resetTarget && (
        <form
          onSubmit={handleResetPassword}
          style={{
            backgroundColor: '#fff8eb', border: '1px solid var(--color-pesca)',
            borderRadius: '10px', padding: '1rem', marginBottom: '1.5rem',
            display: 'flex', flexDirection: 'column', gap: '0.75rem', maxWidth: '420px',
          }}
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
              style={{
                backgroundColor: 'var(--color-terracotta)', color: '#fff',
                padding: '0.5rem 1rem', borderRadius: '8px', border: 'none', cursor: 'pointer',
              }}
            >
              {t('users.update_password')}
            </button>
            <button
              type='button'
              onClick={() => { setResetTarget(null); setResetPassword(''); setResetError('') }}
              style={{
                backgroundColor: 'var(--surface-bg)', padding: '0.5rem 1rem',
                borderRadius: '8px', border: '1px solid var(--border-soft)', cursor: 'pointer',
              }}
            >
              {t('users.cancel')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>{t('loading')}</div>
      ) : (
        <div className="panel-table">
          <div className="panel-body">
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead style={{ backgroundColor: 'var(--surface-strong)', borderBottom: '1px solid var(--border-soft)' }}>
              <tr>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>{t('users.username_col')}</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>{t('users.name_col')}</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>{t('users.role_col')}</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>{t('users.active_col')}</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>{t('users.actions_col')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isMe = u.username === user?.username
                const roleBadge = ROLE_BADGE_STYLES[u.role] || ROLE_BADGE_STYLES.viewer
                return (
                  <tr key={u.id} style={{ borderTop: '1px solid var(--border-soft)', opacity: u.is_active ? 1 : 0.55 }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>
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
                    <td style={{ padding: '0.75rem 1rem' }}>
                      {[u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || '-'}
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        style={{
                          borderRadius: '999px', padding: '0.2rem 0.6rem',
                          ...roleBadge,
                          border: 'none', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer',
                        }}
                      >
                        {Object.entries(ROLE_LABEL_KEYS).map(([value, key]) => (
                          <option key={value} value={value} style={{ color: '#000', background: '#fff' }}>{t(key)}</option>
                        ))}
                      </select>
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <button
                        type='button'
                        onClick={() => !isMe && handleToggleActive(u.id, u.is_active)}
                        disabled={isMe}
                        style={{
                          borderRadius: '999px', padding: '0.2rem 0.75rem',
                          backgroundColor: u.is_active ? '#d4edda' : '#f8d7da',
                          color: u.is_active ? '#155724' : '#721c24',
                          border: 'none', fontWeight: 600, fontSize: '0.82rem',
                          cursor: isMe ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {u.is_active ? t('users.active_label') : t('users.disabled_label')}
                      </button>
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <div style={{ display: 'flex', gap: '0.45rem' }}>
                        <button
                          type='button'
                          title='Reset password'
                          onClick={() => { setResetTarget(u); setResetPassword(''); setResetError('') }}
                          style={{
                            border: '1px solid var(--border-soft)', borderRadius: '6px',
                            padding: '0.3rem 0.55rem', backgroundColor: 'var(--surface-bg)',
                            cursor: 'pointer', color: 'var(--color-terracotta)',
                          }}
                        >
                          <KeyRound size={15} />
                        </button>
                        <button
                          type='button'
                          title={t('users.delete_user_title')}
                          disabled={isMe}
                          onClick={() => handleDelete(u.id, u.username)}
                          style={{
                            border: '1px solid #c0572c', borderRadius: '6px',
                            padding: '0.3rem 0.55rem',
                            backgroundColor: isMe ? '#efd8c1' : '#c0572c',
                            color: '#fff', cursor: isMe ? 'not-allowed' : 'pointer',
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    Nessun utente trovato.
                  </td>
                </tr>
              )}
            </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

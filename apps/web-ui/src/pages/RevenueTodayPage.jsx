import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

import { useTranslation } from 'react-i18next';


export default function RevenueTodayPage() {
  const { t } = useTranslation()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sortBy, setSortBy] = useState('amount_due')
  const [sortDir, setSortDir] = useState('desc')
  const [quickFilter, setQuickFilter] = useState(null)
  const [editingPriceId, setEditingPriceId] = useState(null)
  const [editPriceValue, setEditPriceValue] = useState('')
  const [groupWeighings, setGroupWeighings] = useState(true)
  const [collapsed, setCollapsed] = useState({})
  const config = getApiConfig()

  const QUICK_FILTERS = [
    { key: 'top10', label: t('revenue_today.quick_filters.top10'), predicate: (rows) => rows.slice().sort((a,b)=> (b.amount_due||0)-(a.amount_due||0)).slice(0,10) },
    { key: 'missing_price', label: t('revenue_today.quick_filters.missing_price'), predicate: (rows) => rows.filter(r => !r.price_per_kg) },
    { key: 'has_weighings', label: t('revenue_today.quick_filters.has_weighings'), predicate: (rows) => rows.filter(r => (r.weighings||[]).length > 0) },
  ]

  useEffect(() => {
    let mounted = true
    fetch(`${config.api.base}/revenue/today-customers/`, { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) {
          const err = await r.json().catch(() => ({}))
          throw new Error(err.detail || 'Impossibile caricare i ricavi')
        }
        return r.json()
      })
      .then(d => { if (mounted) setData(d) })
      .catch((e) => { if (mounted) setError(e.message || 'Errore durante la richiesta') })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  const sortRows = (rows) => {
    if (!rows) return []
    const copy = rows.slice()
    copy.sort((a,b) => {
      const va = a[sortBy] ?? 0
      const vb = b[sortBy] ?? 0
      if (va === vb) return 0
      return (va > vb ? 1 : -1) * (sortDir === 'asc' ? 1 : -1)
    })
    return copy
  }

  const applyQuickFilter = (rows) => {
    if (!quickFilter) return rows
    const q = QUICK_FILTERS.find(x => x.key === quickFilter)
    return q ? q.predicate(rows) : rows
  }

  // `displayed` will be computed after `customers` is derived from `data` below.

  const toggleCollapsed = (id) => setCollapsed(prev => ({ ...prev, [id]: !prev[id] }))

  const startEditPrice = (c) => { setEditingPriceId(c.customer_id); setEditPriceValue(String(c.price_per_kg ?? '')) }
  const cancelEditPrice = () => { setEditingPriceId(null); setEditPriceValue('') }
  const saveEditPrice = async (c) => {
    // attempt to PATCH — if endpoint doesn't exist, still update locally
    try {
      const val = Number(editPriceValue) || 0
      const r = await fetch(`${config.api.base}/revenue/today-customers/${c.customer_id}/`, {
        method: 'PATCH', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }), body: JSON.stringify({ price_per_kg: val })
      })
      if (!r.ok) {
        // fallback: update locally
        setData((prev) => ({ ...prev, customers: (prev.customers || []).map(x => x.customer_id === c.customer_id ? { ...x, price_per_kg: val } : x) }))
        setEditingPriceId(null)
        return
      }
      const updated = await r.json().catch(() => null)
      setData((prev) => ({ ...prev, customers: (prev.customers || []).map(x => x.customer_id === c.customer_id ? ({ ...x, price_per_kg: updated?.price_per_kg ?? val }) : x) }))
      setEditingPriceId(null)
    } catch (e) {
      setData((prev) => ({ ...prev, customers: (prev.customers || []).map(x => x.customer_id === c.customer_id ? { ...x, price_per_kg: Number(editPriceValue) || 0 } : x) }))
      setEditingPriceId(null)
    }
  }

  if (loading) return <div>{t('revenue_today.loading')}</div>
  if (error) return <div style={{ color: 'var(--text-error)' }}>{error}</div>
  if (!data) return <div>{t('common.no_data_available')}</div>
  const customers = Array.isArray(data.customers) ? data.customers : []
  const displayed = (() => {
    let rows = customers.slice()
    rows = applyQuickFilter(rows)
    rows = sortRows(rows)
    return rows
  })()
  const exportCsv = () => {
    const rows = []
    rows.push(["customer_number", "customer_name", "total_kg", "price_per_kg", "amount_due"])
    customers.forEach(c => {
      rows.push([c.customer_number || '', c.customer_name || '', c.total_kg ?? 0, c.price_per_kg ?? 0, c.amount_due ?? 0])
    })
    const csv = rows.map(r => r.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ricavi_${data.date || new Date().toISOString().slice(0,10)}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
        <h2 style={{ margin: 0 }}>{t('revenue_today.title', { date: data.date })}</h2>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            {QUICK_FILTERS.map(q => (
              <button key={q.key} type="button" onClick={() => setQuickFilter((k) => k === q.key ? null : q.key)}
                style={{ border: '1px solid var(--border-soft)', borderRadius: 6, padding: '0.3rem 0.5rem', backgroundColor: quickFilter === q.key ? 'var(--surface-strong)' : 'var(--surface-bg)', cursor: 'pointer' }}>{q.label}</button>
            ))}
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <input type="checkbox" checked={groupWeighings} onChange={(e) => setGroupWeighings(e.target.checked)} /> {t('revenue_today.group_weighings')}
          </label>
          <button onClick={exportCsv} style={{ backgroundColor: 'var(--color-terracotta)', color: '#fff', border: 'none', padding: '0.45rem 0.7rem', borderRadius: 6, cursor: 'pointer', fontWeight: 700 }}>{t('revenue_today.export_csv')}</button>
        </div>
      </div>

      <div className="panel-table" style={{ marginTop: '1rem' }}>
        <div className="panel-body">
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720, fontSize: '0.95rem' }}>
          <thead style={{ backgroundColor: 'var(--surface-strong)', borderBottom: '1px solid var(--border-soft)' }}>
            <tr>
              <th style={{ padding: '0.6rem 0.8rem', textAlign: 'left' }}>{t('revenue_today.customer')}</th>
              <th style={{ padding: '0.6rem 0.8rem', width: 120, textAlign: 'right', cursor: 'pointer' }} onClick={() => { setSortBy('total_kg'); setSortDir(d => d === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.total_kg')} {sortBy === 'total_kg' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th style={{ padding: '0.6rem 0.8rem', width: 120, textAlign: 'right', cursor: 'pointer' }} onClick={() => { setSortBy('price_per_kg'); setSortDir(d => d === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.price_per_kg')} {sortBy === 'price_per_kg' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th style={{ padding: '0.6rem 0.8rem', width: 120, textAlign: 'right', cursor: 'pointer' }} onClick={() => { setSortBy('amount_due'); setSortDir(d => d === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.amount')} {sortBy === 'amount_due' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th style={{ padding: '0.6rem 0.8rem', width: 120, textAlign: 'center' }}>{t('revenue_today.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {displayed.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>{t('revenue_today.none_today')}</td>
              </tr>
            ) : displayed.map(c => (
              <React.Fragment key={c.customer_id}>
                <tr style={{ borderTop: '1px solid var(--border-soft)' }}>
                  <td style={{ padding: '0.6rem 0.8rem' }}>{c.customer_number ? (<strong style={{ marginRight: 6 }}>{c.customer_number}</strong>) : null}{c.customer_name}</td>
                  <td style={{ padding: '0.6rem 0.8rem', textAlign: 'right' }}>{(c.total_kg ?? 0).toFixed(2)}</td>
                  <td style={{ padding: '0.6rem 0.8rem', textAlign: 'right' }}>
                    {editingPriceId === c.customer_id ? (
                      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <input value={editPriceValue} onChange={(e) => setEditPriceValue(e.target.value)} style={{ width: 80, padding: '0.2rem 0.4rem' }} />
                        <button onClick={() => saveEditPrice(c)} style={{ backgroundColor: 'var(--color-terracotta)', color: '#fff', border: 'none', padding: '0.25rem 0.45rem', borderRadius: 6, cursor: 'pointer' }}>{t('revenue_today.save')}</button>
                        <button onClick={cancelEditPrice} style={{ border: '1px solid var(--border-soft)', padding: '0.2rem 0.45rem', borderRadius: 6 }}>{t('revenue_today.cancel')}</button>
                      </span>
                    ) : (
                      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'flex-end' }}>
                        <span>€ {(c.price_per_kg ?? 0).toFixed(2)}</span>
                        <button onClick={() => startEditPrice(c)} style={{ border: '1px solid var(--border-soft)', borderRadius: 6, padding: '0.2rem 0.45rem', background: 'var(--surface-bg)', cursor: 'pointer' }}>{t('revenue_today.edit')}</button>
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '0.6rem 0.8rem', textAlign: 'right' }}><strong>€ {(c.amount_due ?? 0).toFixed(2)}</strong></td>
                  <td style={{ padding: '0.6rem 0.8rem', textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: '0.35rem', justifyContent: 'center' }}>
                      <button onClick={() => toggleCollapsed(c.customer_id)} style={{ border: '1px solid var(--border-soft)', padding: '0.25rem 0.45rem', borderRadius: 6, background: 'var(--surface-bg)', cursor: 'pointer' }}>{groupWeighings ? (collapsed[c.customer_id] ? t('revenue_today.open') : t('revenue_today.close')) : t('revenue_today.details')}</button>
                    </div>
                  </td>
                </tr>
                {groupWeighings && !collapsed[c.customer_id] && (
                  <tr>
                    <td colSpan={5} style={{ padding: '0.5rem 1rem', background: 'var(--surface-plain)' }}>
                      <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{t('revenue_today.weighings')}:</div>
                      <ul style={{ marginTop: 6 }}>
                        {(c.weighings || []).map(w => (
                          <li key={w.id} style={{ marginBottom: 4 }}>{new Date(w.occurred_at).toLocaleTimeString()} — {w.net_kg} kg — € {(w.estimated_price ?? 0).toFixed(2)}</li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  </div>
  )
}

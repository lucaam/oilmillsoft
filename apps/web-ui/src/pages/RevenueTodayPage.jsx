import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import TableEmptyState from '../components/TableEmptyState'
import { useTranslation } from 'react-i18next'

function getSummary(rows) {
  const totalAmount = rows.reduce((sum, row) => sum + Number(row.amount_due || 0), 0)
  const totalKg = rows.reduce((sum, row) => sum + Number(row.total_kg || 0), 0)
  const customersWithPrice = rows.filter((row) => Number(row.price_per_kg || 0) > 0).length
  const avgPrice = customersWithPrice
    ? rows.reduce((sum, row) => sum + Number(row.price_per_kg || 0), 0) / customersWithPrice
    : 0

  return { totalAmount, totalKg, customersWithPrice, avgPrice }
}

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
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const config = getApiConfig()

  const QUICK_FILTERS = [
    { key: 'top10', label: t('revenue_today.quick_filters.top10'), predicate: (rows) => rows.slice().sort((a, b) => (b.amount_due || 0) - (a.amount_due || 0)).slice(0, 10) },
    { key: 'missing_price', label: t('revenue_today.quick_filters.missing_price'), predicate: (rows) => rows.filter((row) => !row.price_per_kg) },
    { key: 'has_weighings', label: t('revenue_today.quick_filters.has_weighings'), predicate: (rows) => rows.filter((row) => (row.weighings || []).length > 0) },
  ]

  useEffect(() => {
    let mounted = true

    fetch(`${config.api.base}/revenue/today-customers/`, { credentials: 'include' })
      .then(async (response) => {
        if (!response.ok) {
          const err = await response.json().catch(() => ({}))
          throw new Error(err.detail || 'Impossibile caricare i ricavi')
        }
        return response.json()
      })
      .then((payload) => { if (mounted) setData(payload) })
      .catch((requestError) => { if (mounted) setError(requestError.message || 'Errore durante la richiesta') })
      .finally(() => { if (mounted) setLoading(false) })

    return () => {
      mounted = false
    }
  }, [])

  const sortRows = (rows) => {
    const copy = rows.slice()
    copy.sort((left, right) => {
      const leftValue = left[sortBy] ?? 0
      const rightValue = right[sortBy] ?? 0
      if (leftValue === rightValue) return 0
      return (leftValue > rightValue ? 1 : -1) * (sortDir === 'asc' ? 1 : -1)
    })
    return copy
  }

  const applyQuickFilter = (rows) => {
    if (!quickFilter) return rows
    const selected = QUICK_FILTERS.find((item) => item.key === quickFilter)
    return selected ? selected.predicate(rows) : rows
  }

  const toggleCollapsed = (id) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))

  const startEditPrice = (customer) => {
    setEditingPriceId(customer.customer_id)
    setEditPriceValue(String(customer.price_per_kg ?? ''))
  }

  const cancelEditPrice = () => {
    setEditingPriceId(null)
    setEditPriceValue('')
  }

  const saveEditPrice = async (customer) => {
    try {
      const nextValue = Number(editPriceValue) || 0
      const response = await fetch(`${config.api.base}/revenue/today-customers/${customer.customer_id}/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ price_per_kg: nextValue }),
      })

      if (!response.ok) {
        setData((prev) => ({
          ...prev,
          customers: (prev.customers || []).map((row) => row.customer_id === customer.customer_id ? { ...row, price_per_kg: nextValue } : row),
        }))
        setEditingPriceId(null)
        return
      }

      const updated = await response.json().catch(() => null)
      setData((prev) => ({
        ...prev,
        customers: (prev.customers || []).map((row) => row.customer_id === customer.customer_id ? { ...row, price_per_kg: updated?.price_per_kg ?? nextValue } : row),
      }))
      setEditingPriceId(null)
    } catch (requestError) {
      setData((prev) => ({
        ...prev,
        customers: (prev.customers || []).map((row) => row.customer_id === customer.customer_id ? { ...row, price_per_kg: Number(editPriceValue) || 0 } : row),
      }))
      setEditingPriceId(null)
    }
  }

  if (loading) return <div>{t('revenue_today.loading')}</div>
  if (error) return <div className='ui-alert ui-alert-danger'>{error}</div>
  if (!data) return <div>{t('common.no_data_available')}</div>

  const customers = Array.isArray(data.customers) ? data.customers : []
  const displayed = sortRows(applyQuickFilter(customers.slice()))
  const pageCount = Math.max(1, Math.ceil(displayed.length / pageSize))
  const displayedPage = displayed.slice((page - 1) * pageSize, page * pageSize)
  const summary = getSummary(displayed)

  const exportCsv = () => {
    const rows = []
    rows.push(['customer_number', 'customer_name', 'total_kg', 'price_per_kg', 'amount_due'])
    customers.forEach((customer) => {
      rows.push([customer.customer_number || '', customer.customer_name || '', customer.total_kg ?? 0, customer.price_per_kg ?? 0, customer.amount_due ?? 0])
    })
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ricavi_${data.date || new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div>
      <PageSectionHeader
        title={t('revenue_today.title', { date: data.date })}
        subtitle={`${displayed.length} clienti • ${summary.totalKg.toFixed(1)} kg complessivi`}
        actions={<button type='button' className='ui-btn ui-btn-primary' onClick={exportCsv}>{t('revenue_today.export_csv')}</button>}
      />

      <div className='ui-stat-grid' style={{ marginBottom: '1rem' }}>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>Totale stimato</div>
          <div className='ui-stat-value'>€ {summary.totalAmount.toFixed(2)}</div>
        </div>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>Olive processate</div>
          <div className='ui-stat-value'>{summary.totalKg.toFixed(1)} kg</div>
        </div>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>Clienti con prezzo</div>
          <div className='ui-stat-value'>{summary.customersWithPrice}</div>
        </div>
        <div className='ui-stat-card'>
          <div className='ui-stat-label'>Prezzo medio</div>
          <div className='ui-stat-value'>€ {summary.avgPrice.toFixed(2)}</div>
        </div>
      </div>

      <TableShell
        controls={(
          <div className='ui-row-wrap'>
            <div className='ui-inline-actions'>
              {QUICK_FILTERS.map((filter) => (
                <button
                  key={filter.key}
                  type='button'
                  className={`ui-segmented-btn${quickFilter === filter.key ? ' active' : ''}`}
                  onClick={() => { setQuickFilter((value) => value === filter.key ? null : filter.key); setPage(1) }}
                  style={{ borderRadius: '999px', border: '1px solid var(--border-soft)', background: quickFilter === filter.key ? 'var(--color-terracotta)' : 'var(--surface-bg)', color: quickFilter === filter.key ? '#fff' : 'var(--text-primary)' }}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <label className='ui-pill-toggle'>
              <input type='checkbox' checked={groupWeighings} onChange={(event) => setGroupWeighings(event.target.checked)} />
              {t('revenue_today.group_weighings')}
            </label>
            <label>Mostra <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }}>{[25, 50, 100, 150].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
            <button type='button' className='ui-btn' onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>Prev</button>
            <span>Pagina {page}/{pageCount}</span>
            <button type='button' className='ui-btn' onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount}>Next</button>
          </div>
        )}
      >
        <table className='ui-table' style={{ minWidth: 840, fontSize: '0.95rem' }}>
          <thead>
            <tr>
              <th>{t('revenue_today.customer')}</th>
              <th className='ui-table-numeric' style={{ cursor: 'pointer' }} onClick={() => { setSortBy('total_kg'); setSortDir((value) => value === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.total_kg')} {sortBy === 'total_kg' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th className='ui-table-numeric' style={{ cursor: 'pointer' }} onClick={() => { setSortBy('price_per_kg'); setSortDir((value) => value === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.price_per_kg')} {sortBy === 'price_per_kg' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th className='ui-table-numeric' style={{ cursor: 'pointer' }} onClick={() => { setSortBy('amount_due'); setSortDir((value) => value === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.amount')} {sortBy === 'amount_due' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th className='ui-table-center'>{t('revenue_today.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {displayed.length === 0 ? (
              <TableEmptyState colSpan={5} message={t('revenue_today.none_today')} />
            ) : displayedPage.map((customer) => (
              <React.Fragment key={customer.customer_id}>
                <tr className='ui-table-row-accent'>
                  <td>
                    <div style={{ display: 'grid', gap: '0.15rem' }}>
                      <div style={{ fontWeight: 800 }}>{customer.customer_name || 'Cliente senza nome'}</div>
                      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                        {customer.customer_number ? `Codice ${customer.customer_number}` : 'Codice non disponibile'}
                      </div>
                    </div>
                  </td>
                  <td className='ui-table-numeric'><strong>{(customer.total_kg ?? 0).toFixed(2)}</strong></td>
                  <td className='ui-table-numeric'>
                    {editingPriceId === customer.customer_id ? (
                      <span className='ui-inline-actions' style={{ justifyContent: 'flex-end' }}>
                        <input value={editPriceValue} onChange={(event) => setEditPriceValue(event.target.value)} style={{ width: 92, padding: '0.35rem 0.5rem' }} />
                        <button type='button' onClick={() => saveEditPrice(customer)} className='ui-btn ui-btn-primary' style={{ padding: '0.35rem 0.6rem' }}>{t('revenue_today.save')}</button>
                        <button type='button' onClick={cancelEditPrice} className='ui-btn' style={{ padding: '0.35rem 0.6rem' }}>{t('revenue_today.cancel')}</button>
                      </span>
                    ) : (
                      <span className='ui-inline-actions' style={{ justifyContent: 'flex-end' }}>
                        <strong>€ {(customer.price_per_kg ?? 0).toFixed(2)}</strong>
                        <button type='button' onClick={() => startEditPrice(customer)} className='ui-btn ui-btn-subtle' style={{ padding: '0.3rem 0.55rem' }}>{t('revenue_today.edit')}</button>
                      </span>
                    )}
                  </td>
                  <td className='ui-table-numeric'><strong>€ {(customer.amount_due ?? 0).toFixed(2)}</strong></td>
                  <td className='ui-table-center'>
                    <button type='button' onClick={() => toggleCollapsed(customer.customer_id)} className='ui-btn' style={{ padding: '0.35rem 0.65rem' }}>
                      {groupWeighings ? (collapsed[customer.customer_id] ? t('revenue_today.open') : t('revenue_today.close')) : t('revenue_today.details')}
                    </button>
                  </td>
                </tr>
                {groupWeighings && !collapsed[customer.customer_id] && (
                  <tr>
                    <td colSpan={5} style={{ background: 'rgba(242, 225, 195, 0.28)' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>{t('revenue_today.weighings')}</div>
                      <div className='ui-list-compact'>
                        {(customer.weighings || []).map((weighing) => (
                          <div key={weighing.id} className='ui-list-row'>
                            <span>{new Date(weighing.occurred_at).toLocaleTimeString()}</span>
                            <span><strong>{weighing.net_kg} kg</strong> • € {(weighing.estimated_price ?? 0).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  )
}

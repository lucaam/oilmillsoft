import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import TableEmptyState from '../components/TableEmptyState'
import { useTranslation } from 'react-i18next'
import {
  EuiPanel,
  EuiStat,
  EuiFlexGroup,
  EuiFlexItem,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiFieldText,
  EuiSwitch,
  EuiSelect,
  EuiCallOut,
  EuiSpacer,
  EuiText,
  useEuiTheme,
} from '@elastic/eui'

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
  const { euiTheme } = useEuiTheme()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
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

      setSaveError('')
      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        setSaveError(err.detail || 'Impossibile aggiornare il prezzo')
        return
      }

      // merge the full recomputed row (price_per_kg, amount_due, weighings) so the total updates immediately
      const updated = await response.json().catch(() => null)
      setData((prev) => ({
        ...prev,
        customers: (prev.customers || []).map((row) => row.customer_id === customer.customer_id ? { ...row, ...updated } : row),
      }))
      setEditingPriceId(null)
    } catch (requestError) {
      setSaveError(requestError.message || 'Errore durante la richiesta')
    }
  }

  if (loading) return <EuiText><p>{t('revenue_today.loading')}</p></EuiText>
  if (error) return <EuiCallOut color="danger" title={error} />
  if (!data) return <EuiText><p>{t('common.no_data_available')}</p></EuiText>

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
        actions={<EuiButton fill size="s" onClick={exportCsv}>{t('revenue_today.export_csv')}</EuiButton>}
      />

      <EuiSpacer size="m" />

      <EuiFlexGroup wrap gutterSize="m" css={{ marginBottom: '1rem' }}>
        <EuiFlexItem css={{ minWidth: 180 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={`€ ${summary.totalAmount.toFixed(2)}`} description="Totale stimato" titleColor="primary" />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem css={{ minWidth: 180 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={`${summary.totalKg.toFixed(1)} kg`} description="Olive processate" titleColor="accent" />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem css={{ minWidth: 180 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={summary.customersWithPrice} description="Clienti con prezzo" titleColor="default" />
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem css={{ minWidth: 180 }}>
          <EuiPanel paddingSize="m" hasBorder>
            <EuiStat title={`€ ${summary.avgPrice.toFixed(2)}`} description="Prezzo medio" titleColor="default" />
          </EuiPanel>
        </EuiFlexItem>
      </EuiFlexGroup>

      {saveError ? <><EuiCallOut color="danger" title={saveError} /><EuiSpacer size="s" /></> : null}

      <TableShell
        controls={(
          <EuiFlexGroup wrap gutterSize="s" alignItems="center">
            <EuiFlexItem grow={false}>
              <EuiButtonGroup
                legend="Filtri rapidi"
                type="multi"
                idToSelectedMap={quickFilter ? { [quickFilter]: true } : {}}
                options={QUICK_FILTERS.map((filter) => ({ id: filter.key, label: filter.label }))}
                onChange={(id) => { setQuickFilter((value) => value === id ? null : id); setPage(1) }}
              />
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiSwitch
                compressed
                label={t('revenue_today.group_weighings')}
                checked={groupWeighings}
                onChange={(event) => setGroupWeighings(event.target.checked)}
              />
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiSelect
                compressed
                value={pageSize}
                onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }}
                options={[25, 50, 100, 150].map((size) => ({ value: size, text: String(size) }))}
              />
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" onClick={() => setPage((value) => Math.max(1, value - 1))} isDisabled={page <= 1}>Prev</EuiButtonEmpty>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiText size="s">Pagina {page}/{pageCount}</EuiText>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} isDisabled={page >= pageCount}>Next</EuiButtonEmpty>
            </EuiFlexItem>
          </EuiFlexGroup>
        )}
      >
        <table style={{ width: '100%', minWidth: 840, fontSize: '0.95rem', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '0.5rem' }}>{t('revenue_today.customer')}</th>
              <th style={{ textAlign: 'right', padding: '0.5rem', cursor: 'pointer' }} onClick={() => { setSortBy('total_kg'); setSortDir((value) => value === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.total_kg')} {sortBy === 'total_kg' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th style={{ textAlign: 'right', padding: '0.5rem', cursor: 'pointer' }} onClick={() => { setSortBy('price_per_kg'); setSortDir((value) => value === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.price_per_kg')} {sortBy === 'price_per_kg' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th style={{ textAlign: 'right', padding: '0.5rem', cursor: 'pointer' }} onClick={() => { setSortBy('amount_due'); setSortDir((value) => value === 'asc' ? 'desc' : 'asc') }}>{t('revenue_today.amount')} {sortBy === 'amount_due' ? (sortDir === 'asc' ? '▴' : '▾') : ''}</th>
              <th style={{ textAlign: 'center', padding: '0.5rem' }}>{t('revenue_today.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {displayed.length === 0 ? (
              <TableEmptyState colSpan={5} message={t('revenue_today.none_today')} />
            ) : displayedPage.map((customer) => (
              <React.Fragment key={customer.customer_id}>
                <tr style={{ backgroundColor: euiTheme.colors.backgroundBaseSubdued }}>
                  <td style={{ padding: '0.5rem' }}>
                    <div style={{ display: 'grid', gap: '0.15rem' }}>
                      <div style={{ fontWeight: 800 }}>{customer.customer_name || 'Cliente senza nome'}</div>
                      <EuiText size="xs" color="subdued">
                        {customer.customer_number ? `Codice ${customer.customer_number}` : 'Codice non disponibile'}
                      </EuiText>
                    </div>
                  </td>
                  <td style={{ textAlign: 'right', padding: '0.5rem' }}><strong>{(customer.total_kg ?? 0).toFixed(2)}</strong></td>
                  <td style={{ textAlign: 'right', padding: '0.5rem' }}>
                    {editingPriceId === customer.customer_id ? (
                      <EuiFlexGroup gutterSize="xs" justifyContent="flexEnd" alignItems="center" responsive={false}>
                        <EuiFlexItem grow={false} css={{ width: 92 }}>
                          <EuiFieldText compressed value={editPriceValue} onChange={(event) => setEditPriceValue(event.target.value)} />
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButton size="s" fill onClick={() => saveEditPrice(customer)}>{t('revenue_today.save')}</EuiButton>
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButtonEmpty size="s" onClick={cancelEditPrice}>{t('revenue_today.cancel')}</EuiButtonEmpty>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    ) : (
                      <EuiFlexGroup gutterSize="xs" justifyContent="flexEnd" alignItems="center" responsive={false}>
                        <EuiFlexItem grow={false}><strong>€ {(customer.price_per_kg ?? 0).toFixed(2)}</strong></EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButtonEmpty size="xs" onClick={() => startEditPrice(customer)}>{t('revenue_today.edit')}</EuiButtonEmpty>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    )}
                  </td>
                  <td style={{ textAlign: 'right', padding: '0.5rem' }}><strong>€ {(customer.amount_due ?? 0).toFixed(2)}</strong></td>
                  <td style={{ textAlign: 'center', padding: '0.5rem' }}>
                    <EuiButtonEmpty size="xs" onClick={() => toggleCollapsed(customer.customer_id)}>
                      {groupWeighings ? (collapsed[customer.customer_id] ? t('revenue_today.open') : t('revenue_today.close')) : t('revenue_today.details')}
                    </EuiButtonEmpty>
                  </td>
                </tr>
                {groupWeighings && !collapsed[customer.customer_id] && (
                  <tr>
                    <td colSpan={5} style={{ background: euiTheme.colors.backgroundBaseSubdued, padding: '0.5rem' }}>
                      <EuiText size="xs"><strong>{t('revenue_today.weighings')}</strong></EuiText>
                      <EuiFlexGroup direction="column" gutterSize="xs">
                        {(customer.weighings || []).map((weighing) => (
                          <EuiFlexItem key={weighing.id}>
                            <EuiFlexGroup justifyContent="spaceBetween" gutterSize="s">
                              <EuiFlexItem grow={false}>{new Date(weighing.occurred_at).toLocaleTimeString()}</EuiFlexItem>
                              <EuiFlexItem grow={false}><strong>{weighing.net_kg} kg</strong> • € {(weighing.estimated_price ?? 0).toFixed(2)}</EuiFlexItem>
                            </EuiFlexGroup>
                          </EuiFlexItem>
                        ))}
                      </EuiFlexGroup>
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

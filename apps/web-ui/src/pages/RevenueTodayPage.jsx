import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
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
  EuiCallOut,
  EuiSpacer,
  EuiText,
  EuiInMemoryTable,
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
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [quickFilter, setQuickFilter] = useState(null)
  const [editingPriceId, setEditingPriceId] = useState(null)
  const [editPriceValue, setEditPriceValue] = useState('')
  const [groupWeighings, setGroupWeighings] = useState(true)
  const [collapsed, setCollapsed] = useState({})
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
  const displayed = applyQuickFilter(customers.slice())
  const isExpanded = (id) => (groupWeighings ? !collapsed[id] : Boolean(collapsed[id]))
  const expandedRowMap = Object.fromEntries(displayed.filter((customer) => isExpanded(customer.customer_id)).map((customer) => [
    customer.customer_id,
    (
      <div style={{ width: '100%' }}>
        <EuiText size="xs"><strong>{t('revenue_today.weighings')}</strong></EuiText>
        <EuiSpacer size="xs" />
        {(customer.weighings || []).length === 0 ? (
          <EuiText size="xs" color="subdued"><p>-</p></EuiText>
        ) : (customer.weighings || []).map((weighing) => (
          <EuiFlexGroup key={weighing.id} justifyContent="spaceBetween" gutterSize="s" responsive={false}>
            <EuiFlexItem grow={false}><EuiText size="xs">{new Date(weighing.occurred_at).toLocaleTimeString('it-IT')}</EuiText></EuiFlexItem>
            <EuiFlexItem grow={false}><EuiText size="xs"><strong>{weighing.net_kg} kg</strong> • € {Number(weighing.estimated_price ?? 0).toFixed(2)}</EuiText></EuiFlexItem>
          </EuiFlexGroup>
        ))}
      </div>
    ),
  ]))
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

  const revenueColumns = [
    { field: 'customer_name', name: t('revenue_today.customer'), sortable: true, render: (_value, customer) => <><strong>{customer.customer_name || 'Cliente senza nome'}</strong><EuiText size="xs" color="subdued">{customer.customer_number ? `Codice ${customer.customer_number}` : 'Codice non disponibile'}</EuiText></> },
    { field: 'total_kg', name: t('revenue_today.total_kg'), align: 'right', sortable: true, render: (value) => Number(value || 0).toFixed(2) },
    { field: 'price_per_kg', name: t('revenue_today.price_per_kg'), align: 'right', sortable: true, render: (_value, customer) => editingPriceId === customer.customer_id ? <EuiFlexGroup gutterSize="xs" justifyContent="flexEnd" alignItems="center" responsive={false}><EuiFlexItem grow={false} css={{ width: 92 }}><EuiFieldText compressed value={editPriceValue} onChange={(event) => setEditPriceValue(event.target.value)} /></EuiFlexItem><EuiFlexItem grow={false}><EuiButton size="s" fill onClick={() => saveEditPrice(customer)}>{t('revenue_today.save')}</EuiButton></EuiFlexItem><EuiFlexItem grow={false}><EuiButtonEmpty size="s" onClick={cancelEditPrice}>{t('revenue_today.cancel')}</EuiButtonEmpty></EuiFlexItem></EuiFlexGroup> : <EuiButtonEmpty size="xs" onClick={() => startEditPrice(customer)}>€ {Number(customer.price_per_kg || 0).toFixed(2)} · {t('revenue_today.edit')}</EuiButtonEmpty> },
    { field: 'amount_due', name: t('revenue_today.amount'), align: 'right', sortable: true, render: (value) => `€ ${Number(value || 0).toFixed(2)}` },
    { name: t('revenue_today.actions'), actions: [{ name: t('revenue_today.details'), description: t('revenue_today.details'), type: 'icon', icon: 'inspect', 'data-test-subj': 'revenue-details', onClick: (customer) => toggleCollapsed(customer.customer_id) }] },
  ]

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
                onChange={(id) => setQuickFilter((value) => value === id ? null : id)}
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
          </EuiFlexGroup>
        )}
      >
        <EuiInMemoryTable
          items={displayed}
          columns={revenueColumns}
          itemId="customer_id"
          itemIdToExpandedRowMap={expandedRowMap}
          tableCaption="Ricavi di oggi"
          sorting={{ sort: { field: 'amount_due', direction: 'desc' } }}
          pagination={{ initialPageSize: 25, pageSizeOptions: [25, 50, 100] }}
          noItemsMessage={t('revenue_today.none_today')}
          responsiveBreakpoint="m"
        />
      </TableShell>
    </div>
  )
}

import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiButtonGroup,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiInlineEditText,
  EuiPageTemplate,
  EuiPanel,
  EuiSpacer,
  EuiStat,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { getApiConfig, getJsonHeaders } from '../config'
import DataTable from '../components/DataTable'
import { useNotificationContext } from '../notifications/NotificationProvider'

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
  const { addToast } = useNotificationContext()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [quickFilter, setQuickFilter] = useState(null)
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

  const savePrice = async (customer, value) => {
    const nextValue = Number(String(value).replace(',', '.'))
    if (Number.isNaN(nextValue) || nextValue < 0) return false
    try {
      const response = await fetch(`${config.api.base}/revenue/today-customers/${customer.customer_id}/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ price_per_kg: nextValue }),
      })
      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        addToast({ title: err.detail || 'Impossibile aggiornare il prezzo', color: 'danger' })
        return false
      }
      // merge the recomputed row (price_per_kg, amount_due, weighings) so totals update immediately
      const updated = await response.json().catch(() => null)
      setData((prev) => ({
        ...prev,
        customers: (prev.customers || []).map((row) => (row.customer_id === customer.customer_id ? { ...row, ...updated } : row)),
      }))
      addToast({ title: 'Prezzo aggiornato', color: 'success' })
      return true
    } catch (requestError) {
      addToast({ title: requestError.message || 'Errore durante la richiesta', color: 'danger' })
      return false
    }
  }

  if (error) {
    return (
      <EuiPageTemplate.Section>
        <EuiCallOut color="danger" iconType="error" title={error} />
      </EuiPageTemplate.Section>
    )
  }
  if (!loading && !data) {
    return <EuiPageTemplate.EmptyPrompt iconType="money" title={<h2>{t('common.no_data_available')}</h2>} />
  }

  const customers = Array.isArray(data?.customers) ? data.customers : []
  const displayed = applyQuickFilter(customers.slice())
  const isExpanded = (id) => (groupWeighings ? !collapsed[id] : Boolean(collapsed[id]))
  const weighingColumns = [
    { field: 'occurred_at', name: t('revenue_today.weighings'), render: (value) => new Date(value).toLocaleTimeString('it-IT') },
    { field: 'net_kg', name: 'kg', align: 'right', render: (value) => `${value} kg` },
    { field: 'estimated_price', name: '€', align: 'right', render: (value) => `€ ${Number(value ?? 0).toFixed(2)}` },
  ]
  const expandedRowMap = Object.fromEntries(displayed.filter((customer) => isExpanded(customer.customer_id)).map((customer) => [
    customer.customer_id,
    <EuiBasicTable
      key={customer.customer_id}
      compressed
      items={customer.weighings || []}
      columns={weighingColumns}
      tableCaption={t('revenue_today.weighings')}
      noItemsMessage="-"
    />,
  ]))
  const summary = getSummary(displayed)

  const exportCsv = (list = customers) => {
    const rows = []
    rows.push(['customer_number', 'customer_name', 'total_kg', 'price_per_kg', 'amount_due'])
    list.forEach((customer) => {
      rows.push([customer.customer_number || '', customer.customer_name || '', customer.total_kg ?? 0, customer.price_per_kg ?? 0, customer.amount_due ?? 0])
    })
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ricavi_${data?.date || new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const revenueColumns = [
    {
      field: 'customer_name',
      name: t('revenue_today.customer'),
      sortable: true,
      render: (_value, customer) => (
        <EuiText size="s">
          <strong>{customer.customer_name || 'Cliente senza nome'}</strong>
          <br />
          <EuiText size="xs" color="subdued" component="span">{customer.customer_number ? `Codice ${customer.customer_number}` : 'Codice non disponibile'}</EuiText>
        </EuiText>
      ),
    },
    { field: 'total_kg', name: t('revenue_today.total_kg'), align: 'right', dataType: 'number', sortable: true, render: (value) => Number(value || 0).toFixed(2) },
    {
      field: 'price_per_kg',
      name: t('revenue_today.price_per_kg'),
      align: 'right',
      dataType: 'number',
      sortable: true,
      render: (value, customer) => (
        <EuiInlineEditText
          size="s"
          inputAriaLabel={t('revenue_today.price_per_kg')}
          defaultValue={Number(value || 0).toFixed(2)}
          readModeProps={{ iconType: 'pencil', iconSide: 'right' }}
          editModeProps={{ inputProps: { prepend: '€', type: 'number', step: 0.01, min: 0 } }}
          onSave={(next) => savePrice(customer, next)}
        />
      ),
    },
    { field: 'amount_due', name: t('revenue_today.amount'), align: 'right', dataType: 'number', sortable: true, render: (value) => `€ ${Number(value || 0).toFixed(2)}` },
  ]
  const revenueActions = [{ name: t('revenue_today.details'), description: t('revenue_today.details'), type: 'icon', icon: 'inspect', 'data-test-subj': 'revenue-details', onClick: (customer) => toggleCollapsed(customer.customer_id) }]

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('revenue_today.title', { date: data?.date ?? '' })}
        description={loading ? undefined : `${displayed.length} clienti • ${summary.totalKg.toFixed(1)} kg complessivi`}
        rightSideItems={[<EuiButton key="csv" fill iconType="export" onClick={() => exportCsv()}>{t('revenue_today.export_csv')}</EuiButton>]}
      />
      <EuiPageTemplate.Section>
        <EuiFlexGrid columns={4} gutterSize="m">
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={`€ ${summary.totalAmount.toFixed(2)}`} description="Totale stimato" titleColor="primary" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={`${summary.totalKg.toFixed(1)} kg`} description="Olive processate" titleColor="accent" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={summary.customersWithPrice} description="Clienti con prezzo" titleColor="default" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={`€ ${summary.avgPrice.toFixed(2)}`} description="Prezzo medio" titleColor="default" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGrid>

        <EuiSpacer size="l" />

        <EuiFlexGroup wrap gutterSize="m" alignItems="center">
          <EuiFlexItem grow={false}>
            <EuiButtonGroup
              legend="Filtri rapidi"
              type="multi"
              idToSelectedMap={quickFilter ? { [quickFilter]: true } : {}}
              options={QUICK_FILTERS.map((filter) => ({ id: filter.key, label: filter.label }))}
              onChange={(id) => setQuickFilter((value) => (value === id ? null : id))}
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

        <EuiSpacer size="m" />

        <DataTable
          loading={loading}
          items={displayed}
          columns={revenueColumns}
          actions={revenueActions}
          bulkActions={[{ name: t('revenue_today.export_csv'), icon: 'export', onClick: (selected) => exportCsv(selected) }]}
          itemId="customer_id"
          rowHeader="customer_name"
          itemIdToExpandedRowMap={expandedRowMap}
          caption="Ricavi di oggi"
          searchPlaceholder="Cerca clienti"
          initialSort={{ field: 'amount_due', direction: 'desc' }}
          noItemsMessage={<EuiEmptyPrompt iconType="money" titleSize="xs" title={<h3>{t('revenue_today.none_today')}</h3>} />}
        />
      </EuiPageTemplate.Section>
    </>
  )
}

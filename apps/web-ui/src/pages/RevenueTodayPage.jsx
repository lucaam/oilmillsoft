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
  EuiFieldText,
  EuiFlexItem,
  EuiFormRow,
  EuiInlineEditText,
  EuiPageTemplate,
  EuiPanel,
  EuiSpacer,
  EuiStat,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import DataTable from '../components/DataTable'
// Phase 2 slot (fase-2-funzioni-competitor.md §5.5): the customer's partita lines (F3)
import RevenuePartitaLines from '../features/pricing/RevenuePartitaLines'
import { apiFetch, describeError } from '../lib/api'
import { formatEuro, formatKg, formatTime, millToday, priceText, sumDecimals, toCsv, toNumber } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'

// The API sends decimal strings; numeric copies are added for sorting and totals.
const withNumbers = (row) => ({
  ...row,
  total_kg_value: toNumber(row.total_kg) ?? 0,
  price_value: toNumber(row.price_per_kg) ?? 0,
  amount_value: toNumber(row.amount_due) ?? 0,
})

function getSummary(rows) {
  const totalAmount = sumDecimals(rows.map((row) => row.amount_due), 2)
  const totalKg = sumDecimals(rows.map((row) => row.total_kg), 3)
  const customersWithPrice = rows.filter((row) => row.price_value > 0).length
  const avgPrice = customersWithPrice ? rows.reduce((sum, row) => sum + row.price_value, 0) / customersWithPrice : 0
  return { totalAmount, totalKg, customersWithPrice, avgPrice }
}


export default function RevenueTodayPage({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [quickFilter, setQuickFilter] = useState(null)
  const [groupWeighings, setGroupWeighings] = useState(true)
  const [collapsed, setCollapsed] = useState({})
  const [dateFrom, setDateFrom] = useState(() => millToday())
  const [dateTo, setDateTo] = useState(() => millToday())
  // repricing changes validated (billed) weighings: administrators only (audited)
  const canReprice = ['superuser', 'admin'].includes(user?.role)

  const QUICK_FILTERS = [
    { key: 'top10', label: t('revenue_today.quick_filters.top10'), predicate: (rows) => rows.slice().sort((a, b) => b.amount_value - a.amount_value).slice(0, 10) },
    { key: 'missing_price', label: t('revenue_today.quick_filters.missing_price'), predicate: (rows) => rows.filter((row) => !row.price_value) },
    { key: 'has_weighings', label: t('revenue_today.quick_filters.has_weighings'), predicate: (rows) => rows.filter((row) => (row.weighings || []).length > 0) },
  ]

  useEffect(() => {
    const controller = new AbortController()
    if (!dateFrom || !dateTo) return undefined
    setLoading(true)
    setError('')
    apiFetch(`/revenue/customers/?date_from=${dateFrom}&date_to=${dateTo}`, { signal: controller.signal })
      .then((payload) => setData(payload))
      .catch((requestError) => { if (requestError.name !== 'AbortError') setError(requestError.message || t('revenue_today.load_error')) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [dateFrom, dateTo])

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
      const updated = await apiFetch(`/revenue/customers/${customer.customer_id}/`, {
        method: 'PATCH',
        body: { price_per_kg: nextValue.toFixed(4), date_from: dateFrom, date_to: dateTo }, // 4 decimals, as stored
      })
      // merge the recomputed row (price_per_kg, amount_due, weighings) so totals update immediately
      setData((prev) => ({
        ...prev,
        customers: (prev.customers || []).map((row) => (row.customer_id === customer.customer_id ? { ...row, ...updated } : row)),
      }))
      addToast({ title: t('revenue_today.price_updated'), color: 'success' })
      return true
    } catch (requestError) {
      addToast({ title: describeError(requestError, t('revenue_today.price_update_failed')), color: 'danger' })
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

  const customers = (Array.isArray(data?.customers) ? data.customers : []).map(withNumbers)
  const displayed = applyQuickFilter(customers.slice())
  const isExpanded = (id) => (groupWeighings ? !collapsed[id] : Boolean(collapsed[id]))
  const weighingColumns = [
    { field: 'occurred_at', name: t('revenue_today.weighings'), render: (value) => formatTime(value, { seconds: true }) },
    { field: 'net_kg', name: 'kg', align: 'right', render: (value) => formatKg(value) },
    { field: 'amount', name: '€', align: 'right', render: (value, line) => formatEuro(value ?? line.estimated_price) },
  ]
  const expandedRowMap = Object.fromEntries(displayed.filter((customer) => isExpanded(customer.customer_id)).map((customer) => [
    customer.customer_id,
    <React.Fragment key={customer.customer_id}>
      <EuiBasicTable
        compressed
        items={customer.weighings || []}
        columns={weighingColumns}
        tableCaption={t('revenue_today.weighings')}
        noItemsMessage="-"
      />
      <RevenuePartitaLines lines={customer.partita_lines} />
    </React.Fragment>,
  ]))
  const summary = getSummary(displayed)

  const exportCsv = (list = customers) => {
    const rows = [[t('revenue_today.csv.customer_number'), t('revenue_today.csv.customer'), t('revenue_today.csv.total_kg'), t('revenue_today.csv.price_per_kg'), t('revenue_today.csv.amount')]]
    list.forEach((customer) => {
      rows.push([customer.customer_number || '', customer.customer_name || '', customer.total_kg_value, customer.price_value, customer.amount_value])
    })
    // ";" and decimal comma with a UTF-8 BOM: Italian Excel opens it in columns
    const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = dateFrom === dateTo ? `ricavi_${dateFrom}.csv` : `ricavi_${dateFrom}_${dateTo}.csv`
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
          <strong>{customer.customer_name || t('revenue_today.unnamed_customer')}</strong>
          <br />
          <EuiText size="xs" color="subdued" component="span">{customer.customer_number ? t('revenue_today.customer_code', { code: customer.customer_number }) : t('revenue_today.no_customer_code')}</EuiText>
        </EuiText>
      ),
    },
    { field: 'total_kg_value', name: t('revenue_today.total_kg'), align: 'right', dataType: 'number', sortable: true, render: (_value, customer) => formatKg(customer.total_kg) },
    {
      field: 'price_value',
      name: t('revenue_today.price_per_kg'),
      align: 'right',
      dataType: 'number',
      sortable: true,
      render: (value, customer) => (canReprice ? (
        <EuiInlineEditText
          size="s"
          inputAriaLabel={t('revenue_today.price_per_kg')}
          defaultValue={priceText(customer.price_per_kg ?? '0.00')}
          readModeProps={{ iconType: 'pencil', iconSide: 'right' }}
          editModeProps={{ inputProps: { prepend: '€', type: 'number', step: 0.0001, min: 0 } }}
          onSave={(next) => savePrice(customer, next)}
          data-test-subj="revenue-price-editor"
        />
      ) : formatEuro(customer.price_per_kg, { maximumFractionDigits: 4 })),
    },
    { field: 'amount_value', name: t('revenue_today.amount'), align: 'right', dataType: 'number', sortable: true, render: (_value, customer) => formatEuro(customer.amount_due) },
  ]
  const revenueActions = [{ name: t('revenue_today.details'), description: t('revenue_today.details'), type: 'icon', icon: 'inspect', 'data-test-subj': 'revenue-details', onClick: (customer) => toggleCollapsed(customer.customer_id) }]

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('revenue_today.title', { date: dateFrom === dateTo ? dateFrom : `${dateFrom} – ${dateTo}` })}
        description={loading ? undefined : t('revenue_today.summary_line', { customers: displayed.length, kg: formatKg(summary.totalKg, 1) })}
        rightSideItems={[<EuiButton key="csv" fill iconType="export" onClick={() => exportCsv()}>{t('revenue_today.export_csv')}</EuiButton>]}
      />
      <EuiPageTemplate.Section>
        <EuiFlexGrid columns={4} gutterSize="m">
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={formatEuro(summary.totalAmount)} description={t('revenue_today.stats.total')} titleColor="primary" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={formatKg(summary.totalKg, 1)} description={t('revenue_today.stats.olives')} titleColor="accent" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={summary.customersWithPrice} description={t('revenue_today.stats.with_price')} titleColor="default" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiPanel paddingSize="m" hasBorder>
              <EuiStat title={formatEuro(summary.avgPrice, { maximumFractionDigits: 4 })} description={t('revenue_today.stats.avg_price')} titleColor="default" isLoading={loading} />
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGrid>

        <EuiSpacer size="l" />

        <EuiFlexGroup wrap gutterSize="m" alignItems="flexEnd">
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('revenue_today.date_from')}>
              <EuiFieldText type="date" value={dateFrom} max={dateTo} onChange={(event) => setDateFrom(event.target.value)} data-test-subj="revenue-date-from" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('revenue_today.date_to')}>
              <EuiFieldText type="date" value={dateTo} min={dateFrom} onChange={(event) => setDateTo(event.target.value)} data-test-subj="revenue-date-to" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonGroup
              legend={t('revenue_today.quick_filters_legend')}
              data-test-subj="revenue-quick-filters"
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
              data-test-subj="revenue-group-weighings"
              checked={groupWeighings}
              onChange={(event) => setGroupWeighings(event.target.checked)}
            />
          </EuiFlexItem>
        </EuiFlexGroup>

        <EuiSpacer size="m" />

        <DataTable

          tableId="revenue"
          loading={loading}
          items={displayed}
          columns={revenueColumns}
          actions={revenueActions}
          bulkActions={[{ name: t('revenue_today.export_csv'), icon: 'export', onClick: (selected) => exportCsv(selected) }]}
          itemId="customer_id"
          rowHeader="customer_name"
          itemIdToExpandedRowMap={expandedRowMap}
          caption={t('revenue_today.caption')}
          searchPlaceholder={t('revenue_today.search')}
          initialSort={{ field: 'amount_value', direction: 'desc' }}
          noItemsMessage={<EuiEmptyPrompt iconType="money" titleSize="xs" title={<h3>{t('revenue_today.none_today')}</h3>} />}
        />
      </EuiPageTemplate.Section>
    </>
  )
}

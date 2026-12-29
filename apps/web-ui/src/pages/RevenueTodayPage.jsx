import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Box, Button, Group, Modal, Paper, SimpleGrid, Skeleton, Stack, Switch, Table, Text, VisuallyHidden } from '@mantine/core'
import { IconChevronDown, IconChevronUp, IconCoin, IconDownload, IconPencil } from '@tabler/icons-react'
import { can } from '../capabilities'
import RevenuePartitaLines from '../features/pricing/RevenuePartitaLines'
import { ApiError, apiFetch, describeError, onDataChanged } from '../lib/api'
import {
  averageDecimal,
  formatDateTime,
  formatEuro,
  formatKg,
  formatPricePerKg,
  formatTime,
  lineAmount,
  millToday,
  priceText,
  sumDecimals,
  toCsv,
  toNumber,
} from '../lib/format'
import OnlineOnly, { useOnlineOnly } from '../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, EmptyState, ErrorAlert, Notice, Page, notify } from '../ui'

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const MAX_RANGE_DAYS = 366 // the server's limit (views/settings_dashboard.py _revenue_range)
const PRICE_INPUT = /^\d{1,6}(?:[.,]\d{1,4})?$/ // €/kg, 4 decimals like the column
const RELOAD_DELAY_MS = 500

// YYYY-MM-DD shifted by whole days (noon UTC: no time zone or daylight saving edge)
export function shiftDay(iso, days) {
  const date = new Date(`${iso}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
// an API decimal string for an Italian spreadsheet: the decimal comma, the places as they are (never a float)
const decimalCell = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','))
const dayCount = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1
const formatDay = (iso) => formatDateTime(`${iso}T12:00:00Z`, { day: '2-digit', month: '2-digit', year: 'numeric' })

// The period presets of the toolbar: today, yesterday, the last 7 days (as on the dashboard).
export function periodRange(period, today = millToday()) {
  if (period === 'yesterday') return [shiftDay(today, -1), shiftDay(today, -1)]
  if (period === 'week') return [shiftDay(today, -6), today]
  return [today, today]
}
const PERIODS = ['today', 'yesterday', 'week']

// One row per customer, with the price the weighings were billed at:
//   - the backend says it (`mixed_prices` in the row): `price_per_kg` is the applied price, or
//     null with `mixed_prices: true` ("prezzi diversi");
//   - an older backend (no `mixed_prices`): the row's price_per_kg is the customer's default
//     price, so the price comes from the lines (a repricing changes only those).
export function revenueRow(row) {
  const lines = Array.isArray(row.weighings) ? row.weighings : []
  const linePrices = [...new Set(lines.map((line) => priceText(line.price_per_kg)).filter((price) => price !== ''))]
  const fromServer = typeof row.mixed_prices === 'boolean'
  const mixed = fromServer ? row.mixed_prices : linePrices.length > 1
  let price
  if (mixed) price = null
  else if (fromServer) price = row.price_per_kg == null ? (linePrices[0] ?? null) : priceText(row.price_per_kg)
  else price = linePrices.length === 1 ? linePrices[0] : priceText(row.price_per_kg)
  const priced = lines.some((line) => (toNumber(line.price_per_kg) ?? 0) > 0)
    || (lines.length === 0 && (mixed || (toNumber(price) ?? 0) > 0))
  return {
    ...row,
    // numeric copies for sorting only (the cells show the API's strings through format.js)
    total_kg_value: toNumber(row.total_kg) ?? 0,
    amount_value: toNumber(row.amount_due) ?? 0,
    price_value: price === null ? null : (toNumber(price) ?? 0),
    price_text: price,
    mixed_prices: mixed,
    missing_price: !priced,
    has_weighings: lines.length > 0,
  }
}

export default function RevenueTodayPage({ user }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = millToday()
  const paramFrom = searchParams.get('date_from')
  const paramTo = searchParams.get('date_to')
  const dateFrom = ISO_DAY.test(paramFrom ?? '') ? paramFrom : today
  const dateTo = ISO_DAY.test(paramTo ?? '') ? paramTo : dateFrom
  const rangeInvalid = dateTo < dateFrom || dayCount(dateFrom, dateTo) > MAX_RANGE_DAYS

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastLoaded, setLastLoaded] = useState(null)
  const [groupWeighings, setGroupWeighings] = useState(true)
  const [toggled, setToggled] = useState({})
  const [priceTarget, setPriceTarget] = useState(null)
  const [priceValue, setPriceValue] = useState('')
  const [priceError, setPriceError] = useState('')
  const [savingPrice, setSavingPrice] = useState(false)
  // a repricing refused for closed charges: { tickets: [{ id, number }], weighingIds }
  const [priceBlocked, setPriceBlocked] = useState(null)
  const controllerRef = useRef(null)
  // repricing changes validated (billed) weighings: administrators only (audited)
  const canReprice = can(user, 'revenue.reprice')

  const setRange = useCallback((from, to) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      next.set('date_from', from)
      next.set('date_to', to)
      return next
    }, { replace: true, preventScrollReset: true })
  }, [setSearchParams])

  const load = useCallback(async () => {
    if (rangeInvalid) {
      // nothing is asked: the warning explains, the table must not spin forever
      controllerRef.current?.abort()
      setLoading(false)
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    try {
      const payload = await apiFetch(`/revenue/customers/?date_from=${dateFrom}&date_to=${dateTo}`, { signal: controller.signal })
      setData({ ...payload, range: `${dateFrom}/${dateTo}` })
      setLastLoaded(new Date())
      setError('')
    } catch (requestError) {
      if (requestError?.name === 'AbortError') return
      setError(describeError(requestError, t('revenue_today.load_error')))
    } finally {
      if (controllerRef.current === controller) setLoading(false)
    }
  }, [dateFrom, dateTo, rangeInvalid, t])

  useEffect(() => {
    load()
    let timer = null
    // a weighing validated, priced or deleted elsewhere (weighing.updated, weighing.deleted,
    // ...) changes the revenue
    const stop = onDataChanged(['weighing.'], () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(load, RELOAD_DELAY_MS)
    })
    return () => {
      stop()
      window.clearTimeout(timer)
      controllerRef.current?.abort()
    }
  }, [load])

  // the rows of another period are never shown under this one's title
  const current = data?.range === `${dateFrom}/${dateTo}` ? data : null
  const rows = useMemo(() => (Array.isArray(current?.customers) ? current.customers.map(revenueRow) : []), [current])
  const totals = current?.totals
  const pricedRows = rows.filter((row) => !row.missing_price && row.price_value !== null && row.price_value > 0)
  // the mean of the customers' prices with scaled integers (format.js), never float maths
  const averagePrice = averageDecimal(pricedRows.map((row) => row.price_text), 4)
  const totalKg = totals?.total_kg ?? sumDecimals(rows.map((row) => row.total_kg), 3)
  const totalAmount = totals?.amount_due ?? sumDecimals(rows.map((row) => row.amount_due), 2)
  const statsLoading = loading && !current

  const oneDay = dateFrom === dateTo
  const isExpanded = (id) => (groupWeighings ? !toggled[id] : Boolean(toggled[id]))
  const toggleDetails = (row) => setToggled((previous) => ({ ...previous, [row.customer_id]: !previous[row.customer_id] }))
  const changeGrouping = (checked) => {
    setGroupWeighings(checked)
    setToggled({})
  }

  const expandedRowMap = Object.fromEntries(rows.filter((row) => isExpanded(row.customer_id)).map((row) => [
    row.customer_id,
    <Box key={row.customer_id} data-test-subj="revenue-details-panel">
      <Table verticalSpacing={4} fz="sm" tabularNums>
        <caption><VisuallyHidden>{t('revenue_today.weighings')}</VisuallyHidden></caption>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{oneDay ? t('revenue_today.weighing_time') : t('revenue_today.weighing_moment')}</Table.Th>
            <Table.Th ta="right">{t('revenue_today.weighing_kg')}</Table.Th>
            <Table.Th ta="right">{t('revenue_today.price_per_kg')}</Table.Th>
            <Table.Th ta="right">{t('revenue_today.amount')}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(row.weighings || []).length === 0 && (
            <Table.Tr><Table.Td colSpan={4}><Text size="sm" c="dimmed">{t('revenue_today.no_weighings')}</Text></Table.Td></Table.Tr>
          )}
          {(row.weighings || []).map((line) => (
            <Table.Tr key={line.id}>
              <Table.Td>{oneDay ? formatTime(line.occurred_at) : formatDateTime(line.occurred_at)}</Table.Td>
              <Table.Td ta="right">{formatKg(line.net_kg, 3)}</Table.Td>
              <Table.Td ta="right">{formatPricePerKg(line.price_per_kg)}</Table.Td>
              <Table.Td ta="right">{formatEuro(line.amount ?? line.estimated_price)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {/* the partita lines (minimum top-ups, services, containers), already in the row's amount_due */}
      <RevenuePartitaLines lines={row.partita_lines} />
    </Box>,
  ]))

  const exportCsv = (list) => {
    const header = [t('revenue_today.csv.customer_number'), t('revenue_today.csv.customer'), t('revenue_today.csv.total_kg'), t('revenue_today.csv.price_per_kg'), t('revenue_today.csv.amount')]
    const lines = list.map((row) => [row.customer_number || '', row.customer_name || '', decimalCell(row.total_kg), decimalCell(row.price_text), decimalCell(row.amount_due)])
    // ";" and decimal comma with a UTF-8 BOM: Italian Excel opens it in columns
    const blob = new Blob([toCsv([header, ...lines])], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = dateFrom === dateTo ? `ricavi_${dateFrom}.csv` : `ricavi_${dateFrom}_${dateTo}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const openPrice = (row) => {
    setPriceTarget(row)
    setPriceValue(row.price_text ?? '')
    setPriceError('')
    setPriceBlocked(null)
  }
  const closePrice = () => {
    if (savingPrice) return
    setPriceTarget(null)
    setPriceError('')
    setPriceBlocked(null)
  }

  // The repricing is all or nothing: a weighing of a partita with closed charges (their
  // prices are a snapshot) refuses it with 409 charges_closed and the weighing_ids and
  // queue_ticket_ids concerned. The partite by their number: from the row's partita lines, else
  // read from the queue (an administrator's page); one that cannot be read is named by its id.
  const blockedBy = async (requestError, target) => {
    if (!(requestError instanceof ApiError) || requestError.code !== 'charges_closed') return null
    const data = requestError.data || {}
    const ids = (list) => (Array.isArray(list) ? list.filter((id) => Number.isInteger(id)) : [])
    const numbers = new Map((target.partita_lines || []).map((line) => [line.ticket_id, line.queue_number]))
    const tickets = await Promise.all(ids(data.queue_ticket_ids).map(async (id) => {
      if (numbers.get(id) != null) return { id, number: numbers.get(id) }
      try {
        return { id, number: (await apiFetch(`/queue-tickets/${id}/`))?.queue_number ?? null }
      } catch {
        return { id, number: null } // only the label: the refusal itself is on screen
      }
    }))
    return { tickets, weighingIds: ids(data.weighing_ids) }
  }
  const priceValid = PRICE_INPUT.test(priceValue.trim())
  const normalizedPrice = priceValue.trim().replace(',', '.')
  const previewAmount = priceTarget && priceValid
    ? sumDecimals((priceTarget.weighings || []).map((line) => lineAmount(normalizedPrice, line.net_kg)), 2)
    : null

  const savePrice = async (event) => {
    event?.preventDefault()
    if (!priceTarget || savingPrice) return
    if (!priceValid) {
      setPriceError(t('revenue_today.price_invalid'))
      return
    }
    setSavingPrice(true)
    setPriceError('')
    setPriceBlocked(null)
    try {
      // the typed decimal as it is (the server quantizes to 4 decimals): never a float
      await apiFetch(`/revenue/customers/${priceTarget.customer_id}/`, {
        method: 'PATCH',
        body: { price_per_kg: normalizedPrice, date_from: dateFrom, date_to: dateTo },
      })
      notify.success(t('revenue_today.price_updated'), priceTarget.customer_number || null)
      setPriceTarget(null)
      await load()
    } catch (requestError) {
      const blocked = await blockedBy(requestError, priceTarget)
      if (blocked) setPriceBlocked(blocked)
      else setPriceError(describeError(requestError, t('revenue_today.price_update_failed')))
    } finally {
      setSavingPrice(false)
    }
  }

  const columns = [
    {
      field: 'customer_name',
      name: t('revenue_today.customer'),
      hideable: false,
      mobileOptions: { header: false, enlarge: true },
      render: (_value, row) => (
        <div>
          <Text size="sm" fw={700}>{row.customer_name || t('revenue_today.unnamed_customer')}</Text>
          <Text size="xs" c="dimmed">{row.customer_number ? t('revenue_today.customer_code', { code: row.customer_number }) : t('revenue_today.no_customer_code')}</Text>
        </div>
      ),
    },
    { id: 'total_kg', field: 'total_kg_value', name: t('revenue_today.total_kg'), align: 'right', dataType: 'number', render: (_value, row) => formatKg(row.total_kg, 3) },
    {
      id: 'price',
      field: 'price_value',
      name: t('revenue_today.price_per_kg'),
      align: 'right',
      dataType: 'number',
      render: (_value, row) => (row.mixed_prices ? t('revenue_today.mixed_prices') : formatPricePerKg(row.price_text)),
    },
    { id: 'amount', field: 'amount_value', name: t('revenue_today.amount'), align: 'right', dataType: 'number', render: (_value, row) => formatEuro(row.amount_due) },
  ]
  // the repricing next to the row's details: administrators reprice often, from the row itself
  const actions = canReprice ? [{
    name: t('revenue_today.edit_price'),
    description: offline.disabled ? t('revenue_today.price_offline') : t('revenue_today.edit_price'),
    icon: IconPencil,
    isPrimary: true,
    'data-test-subj': 'revenue-edit-price',
    enabled: () => !offline.disabled && !savingPrice,
    onClick: openPrice,
  }] : undefined
  const primaryAction = (row) => ({
    name: isExpanded(row.customer_id) ? t('revenue_today.hide_details') : t('revenue_today.details'),
    icon: isExpanded(row.customer_id) ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />,
    color: 'gray',
    onClick: toggleDetails,
    'data-test-subj': 'revenue-details',
  })

  const activePeriod = PERIODS.find((period) => {
    const [from, to] = periodRange(period, today)
    return from === dateFrom && to === dateTo
  })
  const title = dateFrom === dateTo ? formatDay(dateFrom) : `${formatDay(dateFrom)} – ${formatDay(dateTo)}`

  const toolbar = (
    <Group gap="md" align="flex-end" wrap="wrap" data-test-subj="revenue-toolbar">
      <Button.Group aria-label={t('revenue_today.period')} data-test-subj="revenue-periods">
        {PERIODS.map((period) => (
          <Button
            key={period}
            variant={activePeriod === period ? 'filled' : 'default'}
            aria-pressed={activePeriod === period}
            onClick={() => setRange(...periodRange(period, today))}
            data-test-subj={`revenue-period-${period}`}
          >
            {t(`revenue_today.periods.${period}`)}
          </Button>
        ))}
      </Button.Group>
      <Group gap="xs" align="flex-end" wrap="nowrap" data-test-subj="revenue-date-range">
        <DateField aria-label={t('revenue_today.date_from')} value={dateFrom} error={rangeInvalid}
          onChange={(value) => { if (ISO_DAY.test(value)) setRange(value, dateTo) }} data-test-subj="revenue-date-from" />
        <Text c="dimmed" pb={8}>–</Text>
        <DateField aria-label={t('revenue_today.date_to')} value={dateTo} error={rangeInvalid}
          onChange={(value) => { if (ISO_DAY.test(value)) setRange(dateFrom, value) }} data-test-subj="revenue-date-to" />
      </Group>
      <Switch mb={8} label={t('revenue_today.group_weighings')} checked={groupWeighings} onChange={(event) => changeGrouping(event.currentTarget.checked)}
        data-test-subj="revenue-group-weighings" />
    </Group>
  )

  const noData = !current && !loading
  const stat = (key, value, description) => (
    <Paper withBorder p="md" data-test-subj={`revenue-stat-${key}`}>
      {statsLoading ? <Skeleton height={28} width="60%" /> : <Text fz={24} fw={700} lh={1.2}>{value}</Text>}
      <Text size="sm" c="dimmed">{description}</Text>
    </Paper>
  )

  return (
    <Page
      title={t('nav.revenue_today')}
      description={current
        ? t('revenue_today.description', { date: title, customers: rows.length, kg: formatKg(totalKg, 1) })
        : t('revenue_today.title', { date: title })}
      help="revenue_today"
      actions={(
        <Button leftSection={<IconDownload size={16} />} disabled={rows.length === 0} onClick={() => exportCsv(rows)} data-test-subj="revenue-export">
          {t('revenue_today.export_csv')}
        </Button>
      )}
    >
      <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
        {stat('total', noData ? '—' : formatEuro(totalAmount), t('revenue_today.stats.total'))}
        {stat('olives', noData ? '—' : formatKg(totalKg, 1), t('revenue_today.stats.olives'))}
        {stat('with_price', noData ? '—' : String(pricedRows.length), t('revenue_today.stats.with_price'))}
        {stat('avg_price', noData || averagePrice === null ? '—' : formatPricePerKg(averagePrice), t('revenue_today.stats.avg_price'))}
      </SimpleGrid>
      {rangeInvalid && (
        <Notice tone="warning" title={t('revenue_today.range_invalid', { days: MAX_RANGE_DAYS })}
          data-test-subj="revenue-range-invalid" />
      )}
      <DataTable
        tableId="revenue"
        urlState
        toolbar={toolbar}
        loading={loading}
        error={error || undefined}
        onRetry={load}
        stale={error && current ? lastLoaded : undefined}
        items={rows}
        columns={columns}
        actions={actions}
        primaryAction={primaryAction}
        quickFilters={[
          { id: 'missing_price', label: t('revenue_today.quick_filters.missing_price'), clause: 'is:missing_price' },
          { id: 'has_weighings', label: t('revenue_today.quick_filters.has_weighings'), clause: 'is:has_weighings' },
        ]}
        bulkActions={[{ name: t('revenue_today.export_csv'), icon: IconDownload, 'data-test-subj': 'revenue-bulk-export', onClick: (selected) => exportCsv(selected) }]}
        itemId="customer_id"
        rowHeader="customer_name"
        itemIdToExpandedRowMap={expandedRowMap}
        caption={t('revenue_today.caption')}
        searchProps={{ placeholder: t('revenue_today.search') }}
        // the biggest amounts first
        initialSort={{ field: 'amount_value', direction: 'desc' }}
        noItemsMessage={<EmptyState compact icon={<IconCoin size={28} stroke={1.5} />} title={t('revenue_today.none_in_period')} />}
        rowProps={(row) => ({ 'data-test-subj': `revenue-row-${row.customer_number || row.customer_id}` })}
      />

      {priceTarget && (
        <Modal opened onClose={closePrice} title={t('revenue_today.edit_price_for', { customer: priceTarget.customer_number || priceTarget.customer_name || '' })}
          attributes={{ content: { 'data-test-subj': 'revenue-price-modal' } }}>
          <form onSubmit={savePrice} noValidate>
            <Stack gap="md">
              <Text size="sm">{t('revenue_today.edit_price_scope', { count: (priceTarget.weighings || []).length, kg: formatKg(priceTarget.total_kg, 3), period: title })}</Text>
              <DecimalInput
                label={t('revenue_today.price_per_kg')}
                description={t('revenue_today.price_hint')}
                unit="€/kg"
                value={priceValue}
                error={priceError || (priceValue !== '' && !priceValid)}
                onChange={(value) => { setPriceValue(value); setPriceError('') }}
                data-test-subj="revenue-price-input"
              />
              {previewAmount !== null && (
                <Text size="sm" data-test-subj="revenue-price-preview">{t('revenue_today.price_preview', { amount: formatEuro(previewAmount) })}</Text>
              )}
              {priceBlocked && (
                <ErrorAlert error={t('revenue_today.reprice_blocked_title')} data-test-subj="revenue-price-blocked">
                  <Text size="sm">{t('revenue_today.reprice_blocked_text')}</Text>
                  {priceBlocked.tickets.length > 0 && (
                    <Text size="sm" data-test-subj="revenue-price-blocked-partite">
                      {t('revenue_today.reprice_blocked_partite', {
                        list: priceBlocked.tickets.map(({ id, number }) => (number != null
                          ? t('revenue_today.reprice_blocked_partita', { number })
                          : t('revenue_today.reprice_blocked_partita_id', { id }))).join(', '),
                      })}
                    </Text>
                  )}
                  {priceBlocked.weighingIds.length > 0 && (
                    <Text size="sm" data-test-subj="revenue-price-blocked-weighings">
                      {t('revenue_today.reprice_blocked_weighings', { list: priceBlocked.weighingIds.join(', ') })}
                    </Text>
                  )}
                </ErrorAlert>
              )}
              <Group justify="flex-end" gap="sm">
                <Button variant="default" onClick={closePrice} data-test-subj="revenue-price-cancel">{t('revenue_today.cancel')}</Button>
                <OnlineOnly>
                  <Button type="submit" loading={savingPrice} disabled={savingPrice || !priceValid} data-test-subj="revenue-price-save">
                    {t('revenue_today.apply_price')}
                  </Button>
                </OnlineOnly>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}
    </Page>
  )
}

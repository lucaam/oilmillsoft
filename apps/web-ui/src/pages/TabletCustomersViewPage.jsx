import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { EuiPageTemplate, EuiText } from '@elastic/eui'
import { can } from '../capabilities'
import DataTable from '../components/DataTable'
import { describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatTime } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'

const RELOAD_DELAY_MS = 300
const FALLBACK_RELOAD_MS = 60_000

export function normalizeText(value) {
  return (value || '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function scoreField(fieldValue, token, { exact = 0, starts = 0, includes = 0 } = {}) {
  const field = normalizeText(fieldValue)
  if (!field || !token) return 0
  if (field === token) return exact
  if (field.startsWith(token)) return starts
  if (field.includes(token)) return includes
  return 0
}

// Relevance of a customer for the typed words: the code first, then the name, the tax data,
// the phones and the place (a customer matching more words ranks higher).
export function scoreCustomer(customer, tokens) {
  if (tokens.length === 0) return 0
  let score = 0
  for (const token of tokens) {
    score += scoreField(customer.customer_number, token, { exact: 140, starts: 110, includes: 85 })
    score += scoreField(customer.full_name, token, { exact: 120, starts: 95, includes: 70 })
    score += scoreField(customer.tax_code, token, { exact: 100, starts: 85, includes: 60 })
    score += scoreField(customer.vat_number, token, { exact: 100, starts: 85, includes: 60 })
    score += scoreField(customer.phone, token, { exact: 70, starts: 60, includes: 40 })
    score += scoreField(customer.mobile, token, { exact: 70, starts: 60, includes: 40 })
    score += scoreField(customer.city, token, { exact: 55, starts: 45, includes: 30 })
    score += scoreField(customer.province, token, { exact: 45, starts: 40, includes: 25 })
  }
  return score
}

// The customers ordered for the search: by relevance with words, by code (numbers in their
// order: C2 before C10) without.
export function rankCustomers(customers, text) {
  const tokens = normalizeText(text).split(/\s+/).filter(Boolean)
  if (tokens.length === 0) {
    return [...customers].sort((a, b) => String(a.customer_number || '').localeCompare(String(b.customer_number || ''), 'it', { numeric: true }))
  }
  return customers
    .map((customer) => ({ customer, score: scoreCustomer(customer, tokens) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.customer)
}

// The customers on the forklift's and the tablet's screen (docs/specs/fase-2-ux-offline.md
// §2.3, WP8): the shared list with the search inside it (searchMode 'external': the relevance
// stays here), filter Province, sorting from the columns, contacts and tax data hidden by
// default. Whoever records weighings gets "New weighing" on each customer: it opens the manual
// weighing with the customer set (/weighings?new=1&customer_id=<id>, WP6).
export default function TabletCustomersViewPage({ user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [highlightedCustomerId, setHighlightedCustomerId] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const { focusTarget, clearFocusTarget } = useNotificationContext()
  const canWeigh = can(user, 'weighings.manage')

  // Every customer (the list used to stop at the first 25), refreshed when customers change
  // (realtime events carry only ids), after a resync and every minute as a fallback.
  useEffect(() => {
    const controller = new AbortController()
    let reloadTimer = null

    const load = async () => {
      try {
        const items = await fetchAll('/customers/', { signal: controller.signal })
        setCustomers(items)
        setLastUpdated(new Date())
        setError('')
      } catch (loadError) {
        // the tablet kept "loading" forever when the first load failed; a failed reload keeps
        // the list it had, marked with its time
        if (loadError.name !== 'AbortError') setError(describeError(loadError, t('tablet_customers.load_failed')))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    const scheduleReload = () => {
      window.clearTimeout(reloadTimer)
      reloadTimer = window.setTimeout(load, RELOAD_DELAY_MS)
    }

    load()
    const unsubscribe = onDataChanged(['customer.'], scheduleReload)
    const intervalId = window.setInterval(load, FALLBACK_RELOAD_MS)
    return () => {
      controller.abort()
      unsubscribe()
      window.clearTimeout(reloadTimer)
      window.clearInterval(intervalId)
    }
  }, [t, reloadKey])

  // a notification about a customer highlights its row
  useEffect(() => {
    if (!focusTarget || focusTarget.type !== 'customer') return undefined
    const targetId = focusTarget.id
    setHighlightedCustomerId(targetId)
    const scrollTimer = setTimeout(() => {
      const element = document.querySelector(`[data-customer-id="${targetId}"]`)
      if (element && typeof element.scrollIntoView === 'function') element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 100)
    const clearTimer = setTimeout(() => {
      setHighlightedCustomerId(null)
      clearFocusTarget()
    }, 6000)
    return () => {
      clearTimeout(scrollTimer)
      clearTimeout(clearTimer)
    }
  }, [focusTarget, clearFocusTarget])

  const onQueryChange = useCallback(({ text }) => setQuery(text), [])

  const customerItems = useMemo(() => rankCustomers(customers, query).map((customer) => ({
    ...customer,
    contact: customer.mobile || customer.phone || '',
    tax: customer.tax_code || customer.vat_number || '',
    place: [customer.city, customer.province].filter(Boolean).join(' '),
  })), [customers, query])

  const provinceOptions = useMemo(() => (
    [...new Set(customers.map((customer) => customer.province).filter(Boolean))].sort().map((province) => ({ value: province, name: province }))
  ), [customers])

  const columns = [
    { field: 'customer_number', name: t('tablet_customers.headers.code'), hideable: false, mobileOptions: { header: false } },
    { field: 'full_name', name: t('tablet_customers.headers.customer'), hideable: false, mobileOptions: { header: false, enlarge: true } },
    { id: 'place', field: 'place', name: t('tablet_customers.headers.city_province'), render: (value) => value || '—' },
    // personal data off the screen unless asked for (a tablet in the yard is seen by many)
    { id: 'contact', field: 'contact', name: t('tablet_customers.headers.contacts'), defaultHidden: true, render: (value) => value || '—' },
    { id: 'tax', field: 'tax', name: t('tablet_customers.headers.tax'), defaultHidden: true, render: (value) => value || '—' },
  ]

  const primaryAction = canWeigh ? (customer) => ({
    name: t('tablet_customers.new_weighing'),
    icon: 'scale',
    onClick: () => navigate(`/weighings?new=1&customer_id=${encodeURIComponent(customer.id)}`),
    'data-test-subj': 'tablet-customers-new-weighing',
  }) : undefined

  const description = (
    <EuiText size="s" color="subdued" component="span">
      {t('tablet_customers.subtitle')}
      {' · '}
      <span data-test-subj="tablet-customers-updated">
        {lastUpdated
          ? t('tablet_customers.last_updated', { time: formatTime(lastUpdated, { seconds: true }) })
          : t('tablet_customers.initial_loading')}
      </span>
    </EuiText>
  )

  return (
    <>
      <EuiPageTemplate.Header pageTitle={t('tablet_customers.title')} description={description} />
      <EuiPageTemplate.Section>
        <DataTable
          tableId="tablet-customers"
          urlState
          loading={loading}
          error={error ? <span data-test-subj="tablet-customers-error">{error}</span> : undefined}
          onRetry={() => { setLoading(true); setReloadKey((key) => key + 1) }}
          stale={error && customers.length > 0 ? lastUpdated : undefined}
          items={customerItems}
          columns={columns}
          searchMode="external"
          onQueryChange={onQueryChange}
          searchProps={{
            placeholder: t('tablet_customers.search_placeholder'),
            'aria-label': t('tablet_customers.search_label'),
            'data-test-subj': 'tablet-customers-search',
          }}
          filters={[{ type: 'field_value_selection', field: 'province', name: t('tablet_customers.province'), multiSelect: false, searchThreshold: 8, options: provinceOptions }]}
          primaryAction={primaryAction}
          rowHeader="full_name"
          caption={t('tablet_customers.caption')}
          noItemsMessage={t('tablet_customers.none')}
          rowProps={(customer) => ({
            'data-customer-id': customer.id,
            'data-test-subj': `tablet-customers-row-${customer.customer_number}`,
            isSelected: highlightedCustomerId === customer.id,
          })}
        />
      </EuiPageTemplate.Section>
    </>
  )
}

import React, { useEffect, useMemo, useState } from 'react'
import { describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatTime } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import DataTable from '../components/DataTable'
import { EuiCallOut, EuiFieldSearch, EuiFlexGroup, EuiFlexItem, EuiFormRow, EuiPageTemplate, EuiSelect, EuiSpacer } from '@elastic/eui'

import { useTranslation } from 'react-i18next';


function normalizeText(value) {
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

function scoreCustomer(customer, tokens) {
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

export default function TabletCustomersViewPage() {
  const { t } = useTranslation()
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('number')
  const [highlightedCustomerId, setHighlightedCustomerId] = useState(null)
  const { focusTarget, clearFocusTarget } = useNotificationContext()

  // Every customer (the list used to stop at the first 25), refreshed when customers change
  // (realtime events carry only ids) and every minute as a fallback.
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
        // the tablet kept "loading" forever when the first load failed
        if (loadError.name !== 'AbortError') setError(describeError(loadError, t('tablet_customers.load_failed')))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    const scheduleReload = () => {
      window.clearTimeout(reloadTimer)
      reloadTimer = window.setTimeout(load, 300)
    }

    load()
    const unsubscribe = onDataChanged(['customer.'], scheduleReload)
    const intervalId = window.setInterval(load, 60000)
    return () => {
      controller.abort()
      unsubscribe()
      window.clearTimeout(reloadTimer)
      window.clearInterval(intervalId)
    }
  }, [])

  // react to notification focusTarget to highlight a customer
  useEffect(() => {
    if (!focusTarget || focusTarget.type !== 'customer') return
    const targetId = focusTarget.id
    setHighlightedCustomerId(targetId)
    // try to scroll into view
    setTimeout(() => {
      const el = document.querySelector(`[data-customer-id="${targetId}"]`)
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 100)
    // clear focus target after a short delay
    const t = setTimeout(() => {
      setHighlightedCustomerId(null)
      clearFocusTarget()
    }, 6000)
    return () => clearTimeout(t)
  }, [focusTarget, clearFocusTarget])

  const filtered = useMemo(() => {
    const normalized = normalizeText(query)
    const tokens = normalized.split(/\s+/).filter(Boolean)
    let data = customers

    if (normalized) {
      data = data
        .map((customer) => ({ customer, score: scoreCustomer(customer, tokens) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.customer)
    }

    const sorted = [...data]
    if (!normalized && order === 'name') {
      sorted.sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'it'))
    } else if (!normalized) {
      sorted.sort((a, b) => (a.customer_number || '').localeCompare(b.customer_number || '', 'it'))
    }

    return sorted
  }, [customers, query, order])

  const customerItems = filtered.map((customer) => ({
    ...customer,
    contact: customer.phone || customer.mobile || '-',
    tax: customer.tax_code || customer.vat_number || '-',
    place: [customer.city, customer.province].filter(Boolean).join(' ') || '-',
  }))

  const customerColumns = [
    { field: 'customer_number', name: t('tablet_customers.headers.code') },
    { field: 'full_name', name: t('tablet_customers.headers.customer') },
    { field: 'contact', name: t('tablet_customers.headers.contacts') },
    { field: 'tax', name: t('tablet_customers.headers.tax') },
    { field: 'place', name: t('tablet_customers.headers.city_province') },
  ]

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('tablet_customers.title')}
        description={lastUpdated
          ? t('tablet_customers.last_updated', { time: formatTime(lastUpdated, { seconds: true }) })
          : t('tablet_customers.initial_loading')}
      />
      <EuiPageTemplate.Section>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="tablet-customers-error" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiFlexGroup gutterSize="m" alignItems="flexStart" wrap>
          <EuiFlexItem grow={3}>
            <EuiFormRow label={t('tablet_customers.search_label')} helpText={query.trim() ? t('tablet_customers.relevance_hint') : undefined} fullWidth>
              <EuiFieldSearch
                fullWidth
                data-test-subj="tablet-customers-search"
                placeholder={t('tablet_customers.search_placeholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={1}>
            <EuiFormRow label={t('tablet_customers.sort_label')} fullWidth>
              <EuiSelect
                fullWidth
                value={order}
                onChange={(e) => setOrder(e.target.value)}
                options={[
                  { value: 'number', text: t('common.sort_by_code') },
                  { value: 'name', text: t('common.sort_by_name') },
                ]}
              />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>

        <EuiSpacer size="m" />

        <DataTable

          tableId="tablet-customers"
          loading={loading}
          items={customerItems}
          columns={customerColumns}
          searchable={false}
          selectable={false}
          rowHeader="full_name"
          caption={t('tablet_customers.caption')}
          noItemsMessage={t('tablet_customers.none')}
          rowProps={(customer) => ({
            'data-customer-id': customer.id,
            isSelected: highlightedCustomerId === customer.id,
          })}
        />
      </EuiPageTemplate.Section>
    </>
  )
}

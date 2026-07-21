import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig } from '../config'
import { useNotificationContext } from '../notifications/NotificationProvider'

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
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('number')
  const [highlightedCustomerId, setHighlightedCustomerId] = useState(null)
  const { focusTarget, clearFocusTarget } = useNotificationContext()

  useEffect(() => {
    let isMounted = true

    const load = async () => {
      if (!isMounted) return
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/customers/`, { credentials: 'include' })
        if (!response.ok) return
        const data = await response.json()
        if (!isMounted) return
        setCustomers(Array.isArray(data) ? data : data.results || [])
        setLastUpdated(new Date())
      } catch (error) {
        console.error('Failed to load customers view:', error)
      } finally {
        if (isMounted) {
          setLoading(false)
        }
      }
    }

    // initial load
    load()

    // websocket for realtime updates (preferred over polling)
    const config = getApiConfig()
    const wsUrl = config?.websocket?.customers || `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/customers/`
    let socket = null
    try {
      socket = new WebSocket(wsUrl)
      socket.addEventListener('message', (ev) => {
        try {
          const payload = JSON.parse(ev.data)
          // support messages where the real payload is nested under `payload` or `data`
          const data = payload.payload || payload.data || payload
          const eventType = payload.event || data.event
          if (!data || !eventType) return
          switch (eventType) {
            case 'customer.created':
              setCustomers((prev) => {
                if (prev.some((c) => c.id === data.id)) return prev
                return [data, ...prev]
              })
              setLastUpdated(new Date())
              break
            case 'customer.updated':
              setCustomers((prev) => prev.map((c) => (c.id === data.id ? { ...c, ...data } : c)))
              setLastUpdated(new Date())
              break
            default:
              // ignore other events
              break
          }
        } catch (e) {
          console.warn('Invalid customers websocket payload', e)
        }
      })
    } catch (e) {
      // fallback to polling every 15s for environments without websockets
      const intervalId = setInterval(load, 15000)
      return () => {
        isMounted = false
        clearInterval(intervalId)
      }
    }

    return () => {
      isMounted = false
      if (socket) socket.close()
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', height: '100%', minHeight: 0 }}>
      <div>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 700, marginBottom: '0.35rem' }}>{t('tablet_customers.title')}</h1>
        <p style={{ color: 'var(--text-secondary)' }}>{t('tablet_customers.subtitle')}</p>
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
          {lastUpdated
            ? t('tablet_customers.last_updated', { time: lastUpdated.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })
            : t('tablet_customers.initial_loading')}
        </p>
      </div>

      <div style={{ display: 'grid', gap: '0.75rem', backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
          <label style={{ display: 'grid', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('tablet_customers.search_label')}</span>
            <input
              placeholder={t('tablet_customers.search_placeholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-soft)' }}
            />
          </label>

          <label style={{ display: 'grid', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{t('tablet_customers.sort_label')}</span>
            <select value={order} onChange={(e) => setOrder(e.target.value)} style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-soft)' }}>
              <option value='number'>{t('common.sort_by_code')}</option>
              <option value='name'>{t('common.sort_by_name')}</option>
            </select>
          </label>
        </div>

        {query.trim() && <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{t('tablet_customers.relevance_hint')}</p>}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '2rem' }}>{t('loading')}</div>
      ) : (
        <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', overflowX: 'auto', display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: 'var(--surface-strong)' }}>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>{t('tablet_customers.headers.code')}</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>{t('tablet_customers.headers.customer')}</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>{t('tablet_customers.headers.contacts')}</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>{t('tablet_customers.headers.tax')}</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>{t('tablet_customers.headers.city_province')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((customer) => (
                <tr
                  key={customer.id}
                  data-customer-id={customer.id}
                  style={{
                    borderTop: '1px solid var(--border-soft)',
                    backgroundColor: highlightedCustomerId === customer.id ? '#fffbeb' : 'transparent',
                    transition: 'background-color 0.25s ease',
                  }}
                >
                  <td style={{ padding: '0.65rem 0.75rem' }}>{customer.customer_number}</td>
                  <td style={{ padding: '0.65rem 0.75rem' }}>{customer.full_name}</td>
                  <td style={{ padding: '0.65rem 0.75rem' }}>{customer.phone || customer.mobile || '-'}</td>
                  <td style={{ padding: '0.65rem 0.75rem' }}>{customer.tax_code || customer.vat_number || '-'}</td>
                  <td style={{ padding: '0.65rem 0.75rem' }}>{[customer.city, customer.province].filter(Boolean).join(' ') || '-'}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ padding: '0.9rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    {t('tablet_customers.none_found')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

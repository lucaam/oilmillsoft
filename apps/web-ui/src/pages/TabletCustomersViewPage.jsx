import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig } from '../config'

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
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('number')

  useEffect(() => {
    let isMounted = true
    const refreshIntervalMs = 15000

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

    load()
    const intervalId = setInterval(load, refreshIntervalMs)
    return () => {
      isMounted = false
      clearInterval(intervalId)
    }
  }, [])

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
    <div style={{ display: 'grid', gap: '1rem' }}>
      <div>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 700, marginBottom: '0.35rem' }}>Vista Tablet Clienti</h1>
        <p style={{ color: 'var(--text-secondary)' }}>Vista unificata con ricerca intelligente per codice, nominativo, CF/P.IVA e contatti.</p>
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
          {lastUpdated
            ? `Ultimo aggiornamento: ${lastUpdated.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
            : 'Caricamento iniziale in corso...'}
        </p>
      </div>

      <div style={{ display: 'grid', gap: '0.75rem', backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', padding: '1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.75rem' }}>
          <label style={{ display: 'grid', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Ricerca intelligente</span>
            <input
              placeholder="Es. ROSSI C001, CF, telefono, citta'"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-soft)' }}
            />
          </label>

          <label style={{ display: 'grid', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Ordinamento</span>
            <select value={order} onChange={(e) => setOrder(e.target.value)} style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-soft)' }}>
              <option value='number'>Per codice cliente</option>
              <option value='name'>Per nome</option>
            </select>
          </label>
        </div>

        {query.trim() && <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Risultati ordinati per rilevanza semantica dei campi cliente.</p>}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '2rem' }}>Caricamento...</div>
      ) : (
        <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '12px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: 'var(--surface-strong)' }}>
              <tr>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Codice</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Cliente</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Contatti</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Fiscale</th>
                <th style={{ textAlign: 'left', padding: '0.65rem 0.75rem' }}>Comune/Prov.</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((customer) => (
                <tr key={customer.id} style={{ borderTop: '1px solid var(--border-soft)' }}>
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
                    Nessun cliente trovato.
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

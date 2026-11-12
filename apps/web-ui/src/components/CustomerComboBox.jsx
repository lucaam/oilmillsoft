import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiComboBox } from '@elastic/eui'
import { NetworkError, OfflineError, apiFetch } from '../lib/api'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { addToCustomerIndex, loadSnapshot } from '../offline/readCache'
import { recall, rememberCustomers, searchCustomers } from '../offline/sessionCache'

const SEARCH_DELAY_MS = 250
const RESULTS = 20
const label = (customer) => (customer.full_name ? `${customer.customer_number} - ${customer.full_name}` : String(customer.customer_number ?? customer.id))
const option = (customer) => ({ value: customer.id, label: label(customer) })
const normalize = (text) => String(text ?? '').trim().toLowerCase()

// Without a network (docs/specs/fase-2-ux-offline.md §3.8): the customers seen in this session
// (in memory, with their names), then the device's customer index, by number only (ids and
// numbers: no names on disk).
export async function offlineCustomerOptions(query, limit = RESULTS) {
  const seen = searchCustomers(query, { limit })
  const options = seen.map(option)
  const wanted = normalize(query)
  if (options.length < limit) {
    const index = (await loadSnapshot('customer_index', { markStale: false }))?.data || []
    const known = new Set(options.map((item) => item.value))
    for (const entry of index) {
      if (options.length >= limit) break
      if (known.has(entry.id) || !normalize(entry.customer_number).includes(wanted)) continue
      options.push({ value: entry.id, label: String(entry.customer_number ?? entry.id) })
    }
  }
  return options
}

// Customer picker that searches the server (?search=): the pages used to load only the
// first 150 customers, so anyone beyond them could not be selected. Offline it searches the
// session's customers and the index by number, and says so in its placeholder.
export default function CustomerComboBox({ value, onChange, fullWidth = true, ...rest }) {
  const { t } = useTranslation()
  const { online } = useConnectivity()
  const [options, setOptions] = useState([])
  const [selected, setSelected] = useState([])
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  const controller = useRef(null)

  const searchOffline = async (query) => {
    setOptions(await offlineCustomerOptions(query))
  }

  const search = (query) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      controller.current?.abort()
      controller.current = new AbortController()
      setLoading(true)
      try {
        if (!online) {
          await searchOffline(query)
          return
        }
        const data = await apiFetch(`/customers/?search=${encodeURIComponent(query)}&page_size=${RESULTS}`, { signal: controller.current.signal })
        const customers = data?.results || data || []
        rememberCustomers(customers)
        addToCustomerIndex(customers)
        setOptions(customers.map(option))
      } catch (error) {
        if (error.name === 'AbortError') return
        if (error instanceof NetworkError || error instanceof OfflineError) await searchOffline(query)
        else setOptions([])
      } finally {
        setLoading(false)
      }
    }, SEARCH_DELAY_MS)
  }

  useEffect(() => () => {
    window.clearTimeout(timer.current)
    controller.current?.abort()
  }, [])

  useEffect(() => {
    if (!value) {
      setSelected([])
      return undefined
    }
    if (selected[0] && String(selected[0].value) === String(value)) return undefined
    const local = options.find((item) => String(item.value) === String(value))
    if (local) {
      setSelected([local])
      return undefined
    }
    const seen = recall('customers', value)
    if (seen) {
      setSelected([option(seen)])
      return undefined
    }
    const request = new AbortController()
    apiFetch(`/customers/${value}/`, { signal: request.signal })
      .then((customer) => {
        rememberCustomers([customer])
        setSelected([option(customer)])
      })
      .catch(async (error) => {
        if (error.name === 'AbortError') return
        // offline: the number from the index keeps the choice readable
        const entry = ((await loadSnapshot('customer_index', { markStale: false }))?.data || []).find((item) => String(item.id) === String(value))
        if (entry && !request.signal.aborted) setSelected([{ value: entry.id, label: String(entry.customer_number ?? entry.id) }])
      })
    return () => request.abort()
    // only a new value from outside matters (options/selected change while typing)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  return (
    <EuiComboBox
      fullWidth={fullWidth}
      async
      isLoading={loading}
      singleSelection={{ asPlainText: true }}
      placeholder={online ? t('customer_picker.placeholder') : t('customer_picker.offline_placeholder')}
      options={options}
      selectedOptions={selected}
      onSearchChange={search}
      // first suggestions when opened, not on mount (one picker per table row)
      onFocus={() => { if (options.length === 0) search('') }}
      onChange={(next) => {
        setSelected(next)
        onChange(next[0]?.value ?? '')
      }}
      {...rest}
    />
  )
}

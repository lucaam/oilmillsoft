import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader, Select } from '@mantine/core'
import { NetworkError, OfflineError, apiFetch } from '../lib/api'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { addToCustomerIndex, loadSnapshot } from '../offline/readCache'
import { recall, rememberCustomers } from '../offline/sessionCache'
import { offlineCustomerOptions } from '../components/CustomerComboBox'

const SEARCH_DELAY_MS = 250
const RESULTS = 20
const label = (customer) => (customer.full_name ? `${customer.customer_number} - ${customer.full_name}` : String(customer.customer_number ?? customer.id))
const option = (customer) => ({ value: customer.id, label: label(customer) })
// the server already filtered: Mantine must not filter again on the label
const KEEP_ALL = ({ options }) => options

// A customer searched on the server by number or name, as many as there are. Offline: the
// customers seen in this session and the device's index by number (no names on disk).
// `value` and onChange(value) carry the customer id ('' for none).
export default function CustomerPicker({ value, onChange, label: fieldLabel, ...rest }) {
  const { t } = useTranslation()
  const { online } = useConnectivity()
  const [options, setOptions] = useState([])
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  const controller = useRef(null)

  const search = (text) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      controller.current?.abort()
      controller.current = new AbortController()
      setLoading(true)
      try {
        if (!online) {
          setOptions(await offlineCustomerOptions(text))
          return
        }
        const data = await apiFetch(`/customers/?search=${encodeURIComponent(text)}&page_size=${RESULTS}`, { signal: controller.current.signal })
        const customers = data?.results || data || []
        rememberCustomers(customers)
        addToCustomerIndex(customers)
        setOptions(customers.map(option))
      } catch (error) {
        if (error.name === 'AbortError') return
        if (error instanceof NetworkError || error instanceof OfflineError) setOptions(await offlineCustomerOptions(text))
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

  // the label of a value set from outside
  useEffect(() => {
    if (!value) {
      setSelected(null)
      return undefined
    }
    if (selected && String(selected.value) === String(value)) return undefined
    const local = options.find((item) => String(item.value) === String(value))
    if (local) {
      setSelected(local)
      return undefined
    }
    const seen = recall('customers', value)
    if (seen) {
      setSelected(option(seen))
      return undefined
    }
    const request = new AbortController()
    apiFetch(`/customers/${value}/`, { signal: request.signal })
      .then((customer) => {
        rememberCustomers([customer])
        setSelected(option(customer))
      })
      .catch(async (error) => {
        if (error.name === 'AbortError') return
        const entry = ((await loadSnapshot('customer_index', { markStale: false }))?.data || []).find((item) => String(item.id) === String(value))
        if (entry && !request.signal.aborted) setSelected({ value: entry.id, label: String(entry.customer_number ?? entry.id) })
      })
    return () => request.abort()
    // only a new value from outside matters (options and selection change while typing)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const all = selected && !options.some((item) => String(item.value) === String(selected.value)) ? [selected, ...options] : options
  const byKey = new Map(all.map((item) => [String(item.value), item]))

  return (
    <Select
      label={fieldLabel}
      role="combobox"
      searchable
      clearable
      filter={KEEP_ALL}
      data={all.map((item) => ({ value: String(item.value), label: item.label }))}
      value={selected ? String(selected.value) : null}
      searchValue={query}
      onSearchChange={(text) => {
        setQuery(text)
        // typing the selected label back is not a new search
        if (text !== selected?.label) search(text)
      }}
      onDropdownOpen={() => { if (options.length === 0) search('') }}
      onChange={(key) => {
        const item = key ? byKey.get(key) : null
        setSelected(item)
        onChange(item ? item.value : '')
      }}
      placeholder={online ? t('customer_picker.placeholder') : t('customer_picker.offline_placeholder')}
      nothingFoundMessage={loading ? null : t('customer_picker.none')}
      rightSection={loading ? <Loader size="xs" /> : undefined}
      {...rest}
    />
  )
}

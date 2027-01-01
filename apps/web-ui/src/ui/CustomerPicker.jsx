import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader, Select, VisuallyHidden } from '@mantine/core'
import { NetworkError, OfflineError, apiFetch } from '../lib/api'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { addToCustomerIndex, loadSnapshot } from '../offline/readCache'
import { recall, rememberCustomers, searchCustomers } from '../offline/sessionCache'

const SEARCH_DELAY_MS = 250
const RESULTS = 20
const label = (customer) => (customer.full_name ? `${customer.customer_number} - ${customer.full_name}` : String(customer.customer_number ?? customer.id))
const option = (customer) => ({ value: customer.id, label: label(customer) })
const normalize = (text) => String(text ?? '').trim().toLowerCase()
// the server already filtered: Mantine must not filter again on the label
const KEEP_ALL = ({ options }) => options

// Without a network: the customers seen in this session (in memory, with their names), then the
// device's customer index, by number only (ids and numbers: no names on disk).
async function offlineCustomerOptions(query) {
  const options = searchCustomers(query, { limit: RESULTS }).map(option)
  const wanted = normalize(query)
  if (options.length < RESULTS) {
    const index = (await loadSnapshot('customer_index', { markStale: false }))?.data || []
    const known = new Set(options.map((item) => item.value))
    for (const entry of index) {
      if (options.length >= RESULTS) break
      if (known.has(entry.id) || !normalize(entry.customer_number).includes(wanted)) continue
      options.push({ value: entry.id, label: String(entry.customer_number ?? entry.id) })
    }
  }
  return options
}

// A customer searched on the server by number or name, as many as there are. Offline: the
// customers seen in this session and the device's index by number (no names on disk).
// `value` and onChange(value) carry the customer id ('' for none). The list opens on a click, on
// typing and on the arrow keys, not on a focus alone: a page that focuses a refused field keeps
// its error in view.
export default function CustomerPicker({ value, onChange, label: fieldLabel, ...rest }) {
  const { t } = useTranslation()
  const { online } = useConnectivity()
  const [options, setOptions] = useState([])
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  // from the moment a search is asked until its answer, the wait included
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  const controller = useRef(null)
  const latest = useRef(0)
  // what the field holds: Mantine opens the list in the handler of the change, before `query` renders
  const typed = useRef('')

  const search = (text) => {
    window.clearTimeout(timer.current)
    const mine = latest.current + 1
    latest.current = mine
    setLoading(true)
    timer.current = window.setTimeout(async () => {
      controller.current?.abort()
      const request = new AbortController()
      controller.current = request
      let found = []
      try {
        if (online) {
          const data = await apiFetch(`/customers/?search=${encodeURIComponent(text)}&page_size=${RESULTS}`, { signal: request.signal })
          const customers = data?.results || data || []
          rememberCustomers(customers)
          addToCustomerIndex(customers)
          found = customers.map(option)
        } else {
          found = await offlineCustomerOptions(text)
        }
      } catch (error) {
        if (error.name === 'AbortError') return
        if (error instanceof NetworkError || error instanceof OfflineError) found = await offlineCustomerOptions(text)
      }
      // a later search owns the list and its loader
      if (mine !== latest.current) return
      setOptions(found)
      setLoading(false)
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
      openOnFocus={false}
      onSearchChange={(text) => {
        setQuery(text)
        typed.current = text
        // typing the selected label back is not a new search
        if (text !== selected?.label) search(text)
      }}
      onDropdownOpen={() => {
        if (options.length === 0) search(typed.current === selected?.label ? '' : typed.current)
      }}
      onChange={(key) => {
        const item = key ? byKey.get(key) : null
        setSelected(item)
        onChange(item ? item.value : '')
      }}
      placeholder={online ? t('customer_picker.placeholder') : t('customer_picker.offline_placeholder')}
      nothingFoundMessage={loading ? <Loader size="xs" data-test-subj="customer-picker-searching" /> : t('customer_picker.none')}
      rightSection={loading ? <Loader size="xs" /> : undefined}
      // a live region present before it speaks, beside the field: a screen reader hears the wait
      inputContainer={(field) => (
        <>
          {field}
          <VisuallyHidden role="status">{loading ? t('ui.searching') : ''}</VisuallyHidden>
        </>
      )}
      {...rest}
    />
  )
}

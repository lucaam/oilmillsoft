import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiComboBox } from '@elastic/eui'
import { apiFetch } from '../lib/api'

const SEARCH_DELAY_MS = 250
const label = (customer) => `${customer.customer_number} - ${customer.full_name}`

// Customer picker that searches the server (?search=): the pages used to load only the
// first 150 customers, so anyone beyond them could not be selected.
export default function CustomerComboBox({ value, onChange, fullWidth = true, ...rest }) {
  const { t } = useTranslation()
  const [options, setOptions] = useState([])
  const [selected, setSelected] = useState([])
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  const controller = useRef(null)

  const search = (query) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      controller.current?.abort()
      controller.current = new AbortController()
      setLoading(true)
      try {
        const data = await apiFetch(`/customers/?search=${encodeURIComponent(query)}&page_size=20`, { signal: controller.current.signal })
        setOptions((data?.results || data || []).map((customer) => ({ value: customer.id, label: label(customer) })))
      } catch (error) {
        if (error.name !== 'AbortError') setOptions([])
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
    const local = options.find((option) => String(option.value) === String(value))
    if (local) {
      setSelected([local])
      return undefined
    }
    const request = new AbortController()
    apiFetch(`/customers/${value}/`, { signal: request.signal })
      .then((customer) => setSelected([{ value: customer.id, label: label(customer) }]))
      .catch(() => {})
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
      placeholder={t('customer_picker.placeholder')}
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

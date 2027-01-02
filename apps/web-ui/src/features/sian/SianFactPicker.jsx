import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Combobox, InputBase, Loader, ScrollArea, Text, VisuallyHidden, useCombobox } from '@mantine/core'
import { apiFetch } from '../../lib/api'
import { FACT_SEARCH_MAX, factDetails, factText, factsQuery, paths, sianErrorText } from './sianApi'

const SEARCH_DELAY_MS = 300
const PICKER_PAGE = 10
const MORE = '__more__'

// A fact of the system with no line to record from, searched on the server (the list of «Fatti
// senza riga»: code, subject, tank, lot, partita) and read page after page («Altri fatti»), each in
// words with its day, code, subject, quantity and why it has no line. `value` the fact chosen (null:
// none), onChange(fact). `error` a refusal of the server for the field. The list opens on a click,
// on typing and on the arrow keys, never on a focus alone.
export default function SianFactPicker({ value, onChange, error, label, 'data-test-subj': testSubj = 'sian-manual-source-key' }) {
  const { t } = useTranslation()
  const [text, setText] = useState(value ? factText(t, value) : '')
  const [found, setFound] = useState(null) // { query, items, count, page, more }
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState(null)
  // what the server is asked: the text typed since the last choice ('' once a fact is chosen)
  const [query, setQuery] = useState('')
  const timer = useRef(null)
  const controller = useRef(null)
  const latest = useRef(0)

  const load = (wanted, page = 1) => {
    window.clearTimeout(timer.current)
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    const mine = latest.current + 1
    latest.current = mine
    setLoading(true)
    apiFetch(`${paths.facts}?${factsQuery({ q: wanted }, { page: page - 1, pageSize: PICKER_PAGE })}`, { signal: request.signal })
      .then((data) => {
        if (mine !== latest.current) return
        const items = data?.results ?? []
        setFound((previous) => ({
          query: wanted,
          items: page > 1 && previous?.query === wanted ? [...previous.items, ...items] : items,
          count: data?.count ?? items.length,
          page,
          more: Boolean(data?.next),
        }))
        setLoadError(null)
        setLoading(false)
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || mine !== latest.current) return
        setLoadError(err)
        setLoading(false)
      })
  }
  const loadLater = (wanted) => {
    window.clearTimeout(timer.current)
    setLoading(true)
    timer.current = window.setTimeout(() => load(wanted), SEARCH_DELAY_MS)
  }

  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
    // the arrow keys open it too, on what the field asks now
    onDropdownOpen: (source) => {
      if (source === 'keyboard' && (!found || found.query !== query)) load(query)
    },
  })

  useEffect(() => () => {
    window.clearTimeout(timer.current)
    controller.current?.abort()
  }, [])

  const choose = (key) => {
    if (key === MORE) {
      load(found.query, found.page + 1)
      return
    }
    const fact = found?.items.find((item) => item.source_key === key)
    if (!fact) return
    setText(factText(t, fact))
    setQuery('')
    combobox.closeDropdown()
    onChange(fact)
  }

  const items = found?.items ?? []
  const shown = (found?.query ?? '') === query ? items : []
  const waiting = loading && shown.length === 0
  const loadErrorText = loadError ? sianErrorText(loadError, 'sian.facts.load_failed') : null

  return (
    <Combobox store={combobox} withinPortal={false} floatingStrategy="fixed" onOptionSubmit={choose}>
      <Combobox.Target withExpandedAttribute>
        <InputBase
          label={label ?? t('sian.facts.picker.label')}
          description={value ? factDetails(t, value) : t('sian.facts.picker.help')}
          placeholder={t('sian.facts.picker.placeholder')}
          error={error || loadErrorText || undefined}
          value={text}
          maxLength={FACT_SEARCH_MAX}
          autoComplete="off"
          rightSection={loading ? <Loader size="xs" /> : <Combobox.Chevron />}
          rightSectionPointerEvents="none"
          onChange={(event) => {
            const next = event.currentTarget.value
            setText(next)
            setQuery(next.trim())
            combobox.openDropdown()
            combobox.updateSelectedOptionIndex()
            loadLater(next.trim())
          }}
          onClick={() => {
            combobox.openDropdown()
            if (!found || found.query !== query) load(query)
          }}
          onBlur={() => {
            combobox.closeDropdown()
            if (value) {
              setText(factText(t, value))
              setQuery('')
            }
          }}
          inputContainer={(field) => (
            <>
              {field}
              <VisuallyHidden role="status">{loading ? t('ui.searching') : ''}</VisuallyHidden>
            </>
          )}
          data-test-subj={testSubj}
        />
      </Combobox.Target>
      <Combobox.Dropdown data-test-subj="sian-manual-facts">
        <Combobox.Options>
          <ScrollArea.Autosize mah={320} type="scroll">
            {shown.map((fact) => (
              <Combobox.Option key={fact.source_key} value={fact.source_key} active={value?.source_key === fact.source_key}
                data-test-subj={`sian-manual-fact-${fact.source_key}`}>
                <Box>
                  <Text size="sm" fw={600}>{factText(t, fact)}</Text>
                  <Text size="xs" c="dimmed">{factDetails(t, fact)}</Text>
                </Box>
              </Combobox.Option>
            ))}
            {found?.more && shown.length > 0 && (
              <Combobox.Option value={MORE} data-test-subj="sian-manual-facts-more">
                <Text size="sm" c="dimmed">{t('sian.facts.picker.more', { shown: shown.length, count: found.count })}</Text>
              </Combobox.Option>
            )}
            {shown.length === 0 && (
              <Combobox.Empty data-test-subj={waiting ? 'sian-manual-facts-searching' : 'sian-manual-facts-none'}>
                {waiting ? t('ui.searching') : loadErrorText ?? t('sian.facts.picker.none')}
              </Combobox.Empty>
            )}
          </ScrollArea.Autosize>
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  )
}

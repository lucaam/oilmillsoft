import { useState } from 'react'
import { ActionIcon, Badge, Box, Button, Checkbox, CheckIcon, CloseButton, Combobox, Group, Popover, ScrollArea, Stack, TextInput, useCombobox } from '@mantine/core'
import { IconChevronDown, IconLayoutColumns, IconSearch } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { normalizeText } from './query'

const SEARCH_THRESHOLD = 10

export function QuickFilters({ chips, isActive, countOf, onToggle }) {
  const { t } = useTranslation()
  return (
    <Group gap={6} role="group" aria-label={t('table.quick_filters')} data-test-subj="data-table-quick-filters">
      {chips.map((chip) => {
        const active = isActive(chip)
        const count = countOf(chip)
        return (
          <Button
            key={chip.id}
            radius="xl"
            variant={active ? 'light' : 'default'}
            aria-pressed={active}
            onClick={() => onToggle(chip.id)}
            rightSection={count === null || count === undefined ? null : (
              <Badge component="span" size="sm" circle={count < 10} variant={active ? 'filled' : 'light'}>{count}</Badge>
            )}
            data-test-subj={`data-table-chip-${chip.id}`}
          >
            {chip.label}
          </Button>
        )
      })}
    </Group>
  )
}

export function SearchBox({ value, onChange, placeholder, ariaLabel, testSubj }) {
  const { t } = useTranslation()
  return (
    <TextInput
      flex="1 1 10rem"
      miw="8rem"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      inputMode="search"
      enterKeyHint="search"
      autoComplete="off"
      leftSection={<IconSearch size={16} />}
      rightSectionPointerEvents="all"
      rightSection={value ? (
        // the field's size: in touch mode the theme fits it in the field
        <CloseButton size="md" aria-label={t('table.search_clear')} onClick={() => onChange('')} data-test-subj="data-table-search-clear" />
      ) : null}
      data-test-subj={testSubj}
    />
  )
}

const optionLabel = (option) => option.name ?? String(option.value)

// field_value_selection: a button with the filter's name, a list of its values (with a search
// above them when they are many).
export function FilterButton({ filter, values, onToggle }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const options = Array.isArray(filter.options) ? filter.options : []
  const withSearch = options.length > (filter.searchThreshold ?? SEARCH_THRESHOLD)
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption()
      setSearch('')
    },
    onDropdownOpen: () => {
      if (withSearch) combobox.focusSearchInput()
    },
  })
  const needle = normalizeText(search).trim()
  const shown = needle ? options.filter((option) => normalizeText(optionLabel(option)).includes(needle)) : options
  return (
    <Combobox
      store={combobox}
      position="bottom-start"
      shadow="md"
      width={280}
      withinPortal
      onOptionSubmit={(value) => {
        onToggle(value)
        if (!filter.multiSelect) combobox.closeDropdown()
      }}
    >
      <Combobox.Target targetType="button" withExpandedAttribute>
        <Button
          variant={values.length ? 'light' : 'default'}
          rightSection={values.length
            ? <Badge component="span" size="sm" circle>{values.length}</Badge>
            : <IconChevronDown size={14} />}
          onClick={() => combobox.toggleDropdown()}
          // a combobox takes no name from its text: the filter's, with how many values are chosen
          aria-label={typeof filter.name === 'string' ? t('table.filter_label', { name: filter.name, count: values.length }) : undefined}
          data-test-subj={`data-table-filter-${filter.field}`}
        >
          {filter.name}
        </Button>
      </Combobox.Target>
      <Combobox.Dropdown>
        {withSearch && (
          <Combobox.Search
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder={t('table.filter_search')}
            aria-label={t('table.filter_search')}
            data-test-subj={`data-table-filter-search-${filter.field}`}
          />
        )}
        <Combobox.Options aria-label={typeof filter.name === 'string' ? filter.name : undefined}>
          <ScrollArea.Autosize mah={320} type="scroll">
            {shown.length === 0 && <Combobox.Empty>{t('table.filter_none')}</Combobox.Empty>}
            {shown.map((option) => {
              const value = String(option.value)
              const selected = values.includes(value)
              return (
                <Combobox.Option
                  key={value}
                  value={value}
                  active={selected}
                  aria-selected={selected}
                  aria-setsize={options.length}
                  aria-posinset={options.indexOf(option) + 1}
                  data-test-subj={`data-table-filter-option-${filter.field}-${value}`}
                >
                  <Group gap="xs" wrap="nowrap">
                    {selected ? <CheckIcon size={12} aria-hidden /> : <Box w={12} />}
                    <span>{optionLabel(option)}</span>
                  </Group>
                </Combobox.Option>
              )
            })}
          </ScrollArea.Autosize>
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  )
}

// The columns a list can hide, saved per table on this device. `compact`: an icon only (a
// phone, where the toolbar would wrap once more for it).
export function ColumnChooser({ columns, hidden, onToggle, compact = false }) {
  const { t } = useTranslation()
  return (
    <Popover position="bottom-end" shadow="md" withinPortal trapFocus>
      <Popover.Target>
        {compact ? (
          <ActionIcon variant="default" aria-label={t('table.columns')} data-test-subj="data-table-columns">
            <IconLayoutColumns size={18} />
          </ActionIcon>
        ) : (
          <Button variant="default" leftSection={<IconLayoutColumns size={16} />} data-test-subj="data-table-columns">
            {t('table.columns')}
          </Button>
        )}
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs" role="group" aria-label={t('table.choose_columns')} data-test-subj="data-table-columns-list">
          {columns.map(({ key, label }) => (
            <Checkbox
              key={key}
              label={label}
              checked={!hidden.has(key)}
              onChange={() => onToggle(key)}
              data-test-subj={`data-table-column-${key}`}
            />
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}

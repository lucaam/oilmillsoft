// What the user chose in a list, and the rows that match it.
//   query: { text, chips: [chipId], filters: { [field]: [value as text] } }

export const EMPTY_QUERY = Object.freeze({ text: '', chips: Object.freeze([]), filters: Object.freeze({}) })

export const fieldValue = (row, field) => (
  typeof field === 'string' ? field.split('.').reduce((value, key) => (value == null ? value : value[key]), row) : undefined
)

// A chip's clause: null is the "All" chip, 'is:flag' a true field, 'field:value' an exact value.
export function parseClause(clause) {
  if (clause === null || clause === undefined || clause === '') return { type: 'all' }
  const text = String(clause).trim()
  const separator = text.indexOf(':')
  if (separator <= 0) return { type: 'invalid' }
  const field = text.slice(0, separator)
  const value = text.slice(separator + 1).replace(/^"(.*)"$/, '$1')
  if (field === 'is') return value ? { type: 'is', flag: value } : { type: 'invalid' }
  return { type: 'field', field, value }
}

const textOf = (value) => (value === null || value === undefined ? '' : String(value))

const hasValue = (actual, expected) => (
  Array.isArray(actual) ? actual.some((item) => textOf(item) === expected) : textOf(actual) === expected
)

export function chipMatches(parsed, row) {
  if (parsed.type === 'all') return true
  if (parsed.type === 'is') return Boolean(row?.[parsed.flag])
  if (parsed.type === 'field') return hasValue(fieldValue(row, parsed.field), parsed.value)
  return false
}

// multiSelect 'or': any of the values; otherwise every value (on a single value, only one can be chosen).
export function filterMatches(row, field, values, multiSelect) {
  if (!values?.length) return true
  const actual = fieldValue(row, field)
  return multiSelect === 'or'
    ? values.some((value) => hasValue(actual, value))
    : values.every((value) => hasValue(actual, value))
}

export const normalizeText = (value) => textOf(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// Words of the search box: a "quoted phrase" is one word, "-word" excludes the rows with it.
export function parseWords(text) {
  const include = []
  const exclude = []
  for (const token of textOf(text).match(/-?"[^"]*"|\S+/g) || []) {
    const negated = token.length > 1 && token.startsWith('-')
    const word = normalizeText((negated ? token.slice(1) : token).replace(/"/g, '')).trim()
    if (word) (negated ? exclude : include).push(word)
  }
  return { include, exclude }
}

const searchable = (value) => typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint'

// The text a row is searched in. Flags (true/false) are left out: "false" would match every row.
export function haystackOf(row, searchFields, columnFields) {
  const values = []
  const add = (value) => {
    if (Array.isArray(value)) value.filter(searchable).forEach((item) => values.push(item))
    else if (searchable(value)) values.push(value)
  }
  if (searchFields) {
    searchFields.forEach((field) => add(fieldValue(row, field)))
  } else {
    Object.values(row ?? {}).forEach(add)
    columnFields.forEach((field) => { if (field.includes('.')) add(fieldValue(row, field)) })
  }
  return normalizeText(values.join('\n'))
}

export const textMatches = (haystack, { include, exclude }) => (
  include.every((word) => haystack.includes(word)) && !exclude.some((word) => haystack.includes(word))
)

export const activeFilterFields = (filters) => Object.keys(filters ?? {}).filter((field) => filters[field]?.length > 0)

export const isQueryEmpty = (query) => (
  !query.text.trim() && query.chips.length === 0 && activeFilterFields(query.filters).length === 0
)

const withoutField = (filters, field) => {
  if (!filters[field]) return filters
  const next = { ...filters }
  delete next[field]
  return next
}

// Chips are one at a time unless `multi`; a chip on a field replaces a filter or another chip
// on that field (both on at once match nothing); the "All" chip turns the others off.
export function toggleChip(query, chips, id, multi = false) {
  const chip = chips.find((candidate) => candidate.id === id)
  if (!chip) return query
  if (chip.parsed.type === 'all') return { ...query, chips: [] }
  if (query.chips.includes(id)) return { ...query, chips: query.chips.filter((other) => other !== id) }
  const field = chip.parsed.type === 'field' ? chip.parsed.field : null
  const sameField = (otherId) => {
    const other = chips.find((candidate) => candidate.id === otherId)
    return Boolean(field) && other?.parsed.type === 'field' && other.parsed.field === field
  }
  const kept = multi ? query.chips.filter((otherId) => !sameField(otherId)) : []
  return { ...query, chips: [...kept, id], filters: field ? withoutField(query.filters, field) : query.filters }
}

// A single-choice filter takes one value (the same value again clears it); the others add or
// remove it. Choosing a value turns off the chips on the same field.
export function toggleFilterValue(query, chips, filter, value) {
  const current = query.filters[filter.field] ?? []
  let values
  if (current.includes(value)) values = current.filter((other) => other !== value)
  else values = filter.multiSelect ? [...current, value] : [value]
  const filters = values.length ? { ...query.filters, [filter.field]: values } : withoutField(query.filters, filter.field)
  const onField = (chipId) => {
    const chip = chips.find((candidate) => candidate.id === chipId)
    return chip?.parsed.type === 'field' && chip.parsed.field === filter.field
  }
  return { ...query, filters, chips: values.length ? query.chips.filter((chipId) => !onField(chipId)) : query.chips }
}

export const clearFilter = (query, field) => ({ ...query, filters: withoutField(query.filters, field) })

// The same query, whatever the order the chips and values were chosen in.
export function querySignature(query) {
  const fields = activeFilterFields(query.filters).sort()
  return JSON.stringify([query.text, [...query.chips].sort(), fields.map((field) => [field, [...query.filters[field]].sort()])])
}

// Session cache, in memory only (docs/specs/fase-2-ux-offline.md §3.2): the full customers,
// partite and weighings seen since the page loaded, to search and show names without a
// network. It is lost at every reload, by design: names never reach the disk.

const LIMIT = 5000
const kinds = { customers: new Map(), tickets: new Map(), weighings: new Map() }

export function remember(kind, items) {
  const store = kinds[kind]
  if (!store) throw new Error(`Unknown session cache kind "${kind}"`)
  for (const item of Array.isArray(items) ? items : [items]) {
    if (item?.id == null) continue
    store.delete(item.id) // most recent last
    store.set(item.id, item)
  }
  while (store.size > LIMIT) store.delete(store.keys().next().value)
}

export const rememberCustomers = (customers) => remember('customers', customers)

export function recall(kind, id) {
  return kinds[kind]?.get(id) ?? kinds[kind]?.get(Number(id)) ?? null
}

const normalize = (text) => String(text ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim()

// Customers seen in this session whose number or name contains every word of the query.
export function searchCustomers(query, { limit = 20 } = {}) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const results = []
  for (const customer of Array.from(kinds.customers.values()).reverse()) {
    const haystack = normalize([customer.customer_number, customer.full_name, customer.first_name, customer.last_name].join(' '))
    if (words.every((word) => haystack.includes(word))) results.push(customer)
    if (results.length >= limit) break
  }
  return results.sort((a, b) => String(a.customer_number ?? '').localeCompare(String(b.customer_number ?? ''), undefined, { numeric: true }))
}

// Logout and change of user.
export function clearSessionCache() {
  Object.values(kinds).forEach((store) => store.clear())
}

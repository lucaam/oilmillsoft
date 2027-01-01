import i18n from '../../i18n'
import { ApiError, describeError } from '../../lib/api'

// the records of another kind that cite a customer, by the server's relation name
const relations = (names) => (Array.isArray(names) ? names : [])
  .map((name) => i18n.t(`customers.relations.${name}`, { defaultValue: String(name).replace(/_/g, ' ') }))
  .join(', ')

// The text of a refusal about a customer: customers.errors.<code> with its lists (`related` of a
// delete, `blockers` of a merge), else the shared describeError.
export function customerErrorText(error, fallbackKey) {
  if (error instanceof ApiError && error.code) {
    const key = `customers.errors.${error.code}`
    if (i18n.exists(key)) return i18n.t(key, { related: relations(error.data?.related), blockers: relations(error.data?.blockers) })
  }
  return describeError(error, i18n.t(fallbackKey))
}

// the refusals that belong to one field of the form, by their code
export const FIELD_CODES = Object.freeze({ member_book_managed: 'is_member', customer_number_taken: 'customer_number' })

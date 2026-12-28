import { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { LATE_DAYS } from './stockFormat'

// The SIAN registration term in days: `sian_reg_days` of GET /admin-policy/stock/ (the legal
// threshold in force, or the 7 days of a mill without broadband), for the hints of the late
// registrations; 6 days while it is unknown. The server checks it again on every write.
export default function useSianTerm() {
  const [term, setTerm] = useState(LATE_DAYS)
  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/admin-policy/stock/', { signal: controller.signal })
      .then((policy) => {
        const days = Number(policy?.sian_reg_days)
        if (Number.isInteger(days) && days > 0) setTerm(days)
      })
      // unknown (offline, an older server): the hint keeps 6 days, the server decides anyway
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return term
}

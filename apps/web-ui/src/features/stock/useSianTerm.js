import { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { LATE_DAYS } from './stockFormat'

// The SIAN registration term in days (domain review B3): `sian_reg_days` of GET /admin-policy/
// stock/ (the threshold SIAN_REG_DAYS in force, or the 7 days of a mill without broadband), read
// once per mount for the hints of the late registrations; 6 days while it is unknown (offline,
// an older server). The server checks it again on every write.
export default function useSianTerm() {
  const [term, setTerm] = useState(LATE_DAYS)
  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/admin-policy/stock/', { signal: controller.signal })
      .then((policy) => {
        const days = Number(policy?.sian_reg_days)
        if (Number.isInteger(days) && days > 0) setTerm(days)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return term
}

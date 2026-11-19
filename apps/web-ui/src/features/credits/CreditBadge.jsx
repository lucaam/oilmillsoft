import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiToolTip } from '@elastic/eui'
import { can } from '../../capabilities'
import { formatEuro } from '../../lib/format'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import { loadAccount } from './creditsApi'

// The customer's open or overdue credit (docs/specs/fase-2-pagamenti-e-limiti.md §2.8): "Aperto"
// (warning) or "Scaduto da N gg" (danger), with the residual in a tooltip. Owner: WP-PAG.
// Contract: { credit, customer, user, context }
//   credit   `customer_credit` { state, residual, overdue_days } of the weighing or partita
//            serializer (STAFF only: the server omits it for the other roles)
//   customer the customer, in the edit flyout, where no `customer_credit` summary comes along:
//            the badge reads the customer's account (GET /customers/{id}/account/) once
//   context  'weighing' (customer cell of a weighing row: `weighing-credit-badge`), 'queue'
//            (customer of a queue card: `queue-credit-badge`) or 'customer' (title of the
//            customer flyout: `customer-credit-badge`)
// Inline: it renders an EuiBadge or null, and decides its own visibility (can(user, 'credits.read')).
const SUBJECTS = { weighing: 'weighing-credit-badge', queue: 'queue-credit-badge', customer: 'customer-credit-badge' }

// a summary from the account's totals and credits, null without a residual
export function summaryFromAccount(account) {
  if (!account || Number(account.totals?.residual) <= 0) return null
  const days = Math.max(0, ...(account.credits || []).map((credit) => credit.overdue_days || 0))
  return { state: days > 0 ? 'overdue' : 'open', residual: account.totals.residual, overdue_days: days }
}

export default function CreditBadge({ credit, customer, user, context = 'weighing' }) {
  const { t } = useTranslation()
  const { online } = useConnectivity()
  const allowed = can(user, 'credits.read')
  // the customer flyout reads the account only online: credits are never cached on the device
  const fetchOwn = allowed && online && !credit && context === 'customer' && Boolean(customer?.id)
  const [loaded, setLoaded] = useState(null)

  useEffect(() => {
    if (!fetchOwn) return undefined
    let cancelled = false
    loadAccount(customer.id).then((account) => !cancelled && setLoaded(summaryFromAccount(account))).catch(() => {})
    return () => { cancelled = true }
  }, [fetchOwn, customer?.id])

  const summary = credit || (fetchOwn ? loaded : null)
  if (!allowed || !summary || Number(summary.residual) <= 0) return null
  const overdue = summary.state === 'overdue'
  return (
    <EuiToolTip content={t('credits.badge.residual', { amount: formatEuro(summary.residual) })}>
      <EuiBadge color={overdue ? 'danger' : 'warning'} tabIndex={0} data-test-subj={SUBJECTS[context] ?? SUBJECTS.weighing}>
        {overdue ? t('credits.badge.overdue', { count: summary.overdue_days }) : t('credits.badge.open')}
      </EuiBadge>
    </EuiToolTip>
  )
}

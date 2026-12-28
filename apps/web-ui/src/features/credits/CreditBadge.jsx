import { useEffect, useState } from 'react'
import { Box, Tooltip } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { formatEuro } from '../../lib/format'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import { StatusBadge } from '../../ui'
import { loadAccount } from './creditsApi'

// The customer's open or overdue credit: "Aperto" or "Scaduto da N gg", with the residual in a
// tooltip, for can(user, 'credits.read'). Inline: the badge, or null.
//   credit   `customer_credit` { state, residual, overdue_days } of the weighing or partita (STAFF only)
//   customer in the customer flyout, where no summary comes along: the badge reads the account once
//   context  'weighing' (`weighing-credit-badge`), 'queue' (`queue-credit-badge`) or 'customer'
//            (`customer-credit-badge`)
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
    // a hint next to the title: without the account there is simply no badge (the tab shows the error)
    loadAccount(customer.id).then((account) => !cancelled && setLoaded(summaryFromAccount(account))).catch(() => {})
    return () => { cancelled = true }
  }, [fetchOwn, customer?.id])

  const summary = credit || (fetchOwn ? loaded : null)
  if (!allowed || !summary || Number(summary.residual) <= 0) return null
  const overdue = summary.state === 'overdue'
  return (
    // the span takes the tooltip's ref and the keyboard focus
    <Tooltip label={t('credits.badge.residual', { amount: formatEuro(summary.residual) })}>
      <Box component="span" tabIndex={0} display="inline-flex">
        <StatusBadge tone={overdue ? 'danger' : 'warning'} data-test-subj={SUBJECTS[context] ?? SUBJECTS.weighing}>
          {overdue ? t('credits.badge.overdue', { count: summary.overdue_days }) : t('credits.badge.open')}
        </StatusBadge>
      </Box>
    </Tooltip>
  )
}

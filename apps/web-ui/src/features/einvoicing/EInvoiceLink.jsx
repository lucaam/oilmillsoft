import { useHref, useInRouterContext, useNavigate } from 'react-router-dom'
import { Anchor } from '@mantine/core'
import { einvoicePagePath } from './einvoicingApi'

// A link to an e-invoice from the screens outside its page (the charges of a partita, the
// delivery's undo, the fiscal documents, the reconciliation): /einvoices with its drawer open,
// by id, never by name.
// Props: { id, children, onNavigate?, 'data-test-subj' }
export default function EInvoiceLink({ id, children, onNavigate, 'data-test-subj': testSubj }) {
  if (!id) return null
  return <AppLink to={einvoicePagePath(id)} onNavigate={onNavigate} data-test-subj={testSubj}>{children}</AppLink>
}

// A link to a page of the app: inside the router it navigates without reloading (`onNavigate()`
// first: a drawer or a modal closes); outside (a toast), a plain link.
export function AppLink({ to, children, onNavigate, 'data-test-subj': testSubj }) {
  const inRouter = useInRouterContext()
  if (!inRouter) return <Anchor href={to} size="sm" data-test-subj={testSubj}>{children}</Anchor>
  return <RouterLink to={to} onNavigate={onNavigate} testSubj={testSubj}>{children}</RouterLink>
}

function RouterLink({ to, children, onNavigate, testSubj }) {
  const navigate = useNavigate()
  const href = useHref(to)
  const open = (event) => {
    // a new tab or window keeps the browser's own behaviour
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate?.()
    navigate(to)
  }
  return <Anchor href={href} onClick={open} size="sm" data-test-subj={testSubj}>{children}</Anchor>
}

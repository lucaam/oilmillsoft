import { useHref, useInRouterContext, useNavigate } from 'react-router-dom'
import { Anchor } from '@mantine/core'
import { einvoicePagePath } from './einvoicingApi'

// A link to an e-invoice from the screens outside its page (the charges of a partita, the
// delivery's undo, the fiscal documents, the reconciliation): /einvoices with its drawer open,
// by id, never by name. Inside the router it navigates without reloading (`onNavigate()` first:
// a drawer or a modal closes); outside, a plain link.
// Props: { id, children, onNavigate?, 'data-test-subj' }
export default function EInvoiceLink({ id, children, onNavigate, 'data-test-subj': testSubj }) {
  const inRouter = useInRouterContext()
  if (!id) return null
  if (!inRouter) return <Anchor href={einvoicePagePath(id)} size="sm" data-test-subj={testSubj}>{children}</Anchor>
  return <RouterLink id={id} onNavigate={onNavigate} testSubj={testSubj}>{children}</RouterLink>
}

function RouterLink({ id, children, onNavigate, testSubj }) {
  const navigate = useNavigate()
  const path = einvoicePagePath(id)
  const href = useHref(path)
  const open = (event) => {
    // a new tab or window keeps the browser's own behaviour
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onNavigate?.()
    navigate(path)
  }
  return <Anchor href={href} onClick={open} size="sm" data-test-subj={testSubj}>{children}</Anchor>
}

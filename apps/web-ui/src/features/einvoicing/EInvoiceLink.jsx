import { useHref, useInRouterContext, useNavigate } from 'react-router-dom'
import { EuiLink } from '@elastic/eui'
import { einvoicePagePath } from './einvoicingApi'

// A link to an e-invoice (wave G): the page /einvoices with its flyout open (`?einvoice=<id>`,
// an id, never a name), from the screens outside it (the charges of a partita, the delivery's
// undo, the fiscal documents, the reconciliation). Inside the router it navigates without
// reloading the page (`onNavigate()` first: a flyout or a modal closes); outside, a plain link.
// Props: { id, children, onNavigate?, 'data-test-subj' }
export default function EInvoiceLink({ id, children, onNavigate, 'data-test-subj': testSubj }) {
  const inRouter = useInRouterContext()
  if (!id) return null
  if (!inRouter) return <EuiLink href={einvoicePagePath(id)} data-test-subj={testSubj}>{children}</EuiLink>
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
  return <EuiLink href={href} onClick={open} data-test-subj={testSubj}>{children}</EuiLink>
}
